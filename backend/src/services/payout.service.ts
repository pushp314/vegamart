import log from "../config/logger";
import prisma from "../database/prisma";
import { razorpayGateway } from "../payments/razorpay.gateway";
import { settingsService } from "./settings.service";
import { SETTING_KEYS } from "../constants/settings";
import { notificationService } from "./notification.service";
import { ApiError } from "../utils/ApiError";
import { HttpStatus } from "../utils/httpStatus";

/** Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR) and quotes CSV cells safely (M-05). */
function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? "");
  const trimmedLeading = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${trimmedLeading.replace(/"/g, '""')}"`;
}

export interface VendorBankInput {
  bank_account_number?: string | null;
  bank_ifsc?: string | null;
  bank_account_holder_name?: string | null;
  bank_name?: string | null;
  upi_id?: string | null;
}

export const payoutService = {
  /**
   * Synchronizes or creates a Razorpay Route Linked Sub-Merchant Account
   * for a vendor when valid bank credentials are provided.
   */
  async syncVendorLinkedAccount(vendorId: string, bankInput: VendorBankInput) {
    const rawVendor = await prisma.vendorProfile.findUnique({
      where: { id: vendorId },
      include: { user: true },
    });

    if (!rawVendor) return null;
    const vendor = rawVendor as any;

    const accountNumber = bankInput.bank_account_number || vendor.bank_account_number;
    const ifscCode = bankInput.bank_ifsc || vendor.bank_ifsc;
    const beneficiaryName =
      bankInput.bank_account_holder_name ||
      vendor.bank_account_holder_name ||
      vendor.owner_name ||
      vendor.business_name;

    // Only attempt Razorpay Linked Account creation if gateway is configured,
    // mandatory bank fields are present, and account is not already linked.
    if (!razorpayGateway.isConfigured() || !accountNumber || !ifscCode || !beneficiaryName) {
      return null;
    }

    if (vendor.razorpay_account_id) {
      return vendor.razorpay_account_id as string;
    }

    try {
      const linked = await razorpayGateway.createLinkedAccount({
        name: vendor.owner_name || vendor.user?.name || vendor.business_name,
        email: vendor.user?.email || "",
        phone: vendor.phone || vendor.user?.phone || undefined,
        businessName: vendor.business_name,
        accountNumber,
        ifscCode,
        beneficiaryName,
        notes: {
          vendor_id: vendor.id,
          user_id: vendor.user_id,
        },
      });

      if (linked?.id) {
        await prisma.vendorProfile.update({
          where: { id: vendor.id },
          data: { razorpay_account_id: linked.id } as any,
        });

        log.info(`[payout] Created Razorpay Linked Account ${linked.id} for vendor ${vendor.id}`);
        return linked.id;
      }
    } catch (err: any) {
      log.warn(`[payout] Could not create Razorpay linked account for vendor ${vendor.id}: ${err.message}`);
    }

    return null;
  },

  /**
   * Records that an order's earnings exist and are in escrow.
   *
   * FLAW 6 FIX: This method NO LONGER immediately settles earnings or transfers
   * money via Razorpay Route on delivery. Earnings remain in PENDING (escrow)
   * status for the configured hold period (24h). The escrow release cron
   * (`releaseEscrowEarnings`) will transition them to SETTLED, after which they
   * become available for withdrawal. This protects the platform against post-
   * delivery refund claims within the dispute window.
   */
  async settleVendorOrderEarnings(orderId: string, _paymentId?: string | null) {
    // 1. Check Admin Feature Switch
    const settings = await settingsService.getAllSettings();
    const isWalletEnabled = settings[SETTING_KEYS.VENDOR_WALLET_ENABLED] !== false;

    if (!isWalletEnabled) {
      log.info(`[payout] Vendor wallet/payout feature is disabled in Admin Settings. Skipping for order ${orderId}.`);
      return { settled: false, reason: "WALLET_DISABLED_BY_ADMIN" };
    }

    const earning = await prisma.vendorEarning.findFirst({
      where: { order_id: orderId, type: "ORDER_COMMISSION" },
    });

    if (!earning) {
      return { settled: false, reason: "NO_EARNING_FOUND" };
    }

    if (earning.status === "SETTLED") {
      return { settled: true, alreadySettled: true };
    }

    // Earnings stay PENDING — the escrow release cron will settle them after 24h.
    // No immediate Razorpay Route transfer. Transfers happen on withdrawal request.
    log.info(`[payout] Order ${orderId} earning ₹${Number(earning.amount)} is in 24h escrow hold. Will be released by cron.`);
    return { settled: false, reason: "IN_ESCROW_HOLD", escrow_hours: 24 };
  },

  /**
   * Retrieves high-level payout metrics across all vendors for the Admin Payouts Hub.
   */
  async getPayoutSummary() {
    const [pendingAgg, settledAgg, pendingVendorsCount, totalLinkedAccounts] = await Promise.all([
      prisma.vendorEarning.aggregate({
        where: { status: "PENDING" },
        _sum: { amount: true },
        _count: { id: true },
      }),
      prisma.vendorEarning.aggregate({
        where: { status: "SETTLED" },
        _sum: { amount: true },
        _count: { id: true },
      }),
      prisma.vendorEarning.groupBy({
        by: ["vendor_id"],
        where: { status: "PENDING" },
      }),
      prisma.vendorProfile.count({
        where: {
          OR: [
            { bank_account_number: { not: null } },
            { razorpay_account_id: { not: null } },
            { upi_id: { not: null } },
          ],
        } as any,
      }),
    ]);

    return {
      total_pending_amount: Number(pendingAgg._sum.amount ?? 0),
      total_pending_records: pendingAgg._count.id ?? 0,
      total_settled_amount: Number(settledAgg._sum.amount ?? 0),
      total_settled_records: settledAgg._count.id ?? 0,
      vendors_awaiting_payout: pendingVendorsCount.length,
      total_linked_accounts: totalLinkedAccounts,
    };
  },

  /**
   * Lists all vendors with pending payout balances, banking credentials, and eligibility.
   */
  async getVendorsWithPendingPayouts() {
    const pendingEarnings = await prisma.vendorEarning.findMany({
      where: { status: "PENDING" },
      include: {
        vendor: {
          include: {
            user: { select: { name: true, email: true, phone: true } },
          },
        },
      },
    });

    const vendorMap = new Map<string, any>();

    for (const earn of pendingEarnings) {
      const v = (earn as any).vendor;
      if (!v) continue;

      if (!vendorMap.has(v.id)) {
        vendorMap.set(v.id, {
          vendor_id: v.id,
          business_name: v.business_name,
          owner_name: v.owner_name || v.user?.name || "Vendor Owner",
          phone: v.phone || v.user?.phone || "",
          email: v.user?.email || "",
          bank_account_number: v.bank_account_number || null,
          bank_ifsc: v.bank_ifsc || null,
          bank_account_holder_name: v.bank_account_holder_name || null,
          bank_name: v.bank_name || null,
          upi_id: v.upi_id || null,
          razorpay_account_id: v.razorpay_account_id || null,
          payout_enabled: v.payout_enabled !== false,
          has_valid_bank: Boolean(v.bank_account_number && v.bank_ifsc),
          pending_amount: 0,
          unsettled_orders_count: 0,
        });
      }

      const item = vendorMap.get(v.id)!;
      item.pending_amount = Math.round((item.pending_amount + Number(earn.amount)) * 100) / 100;
      item.unsettled_orders_count += 1;
    }

    return Array.from(vendorMap.values()).sort((a, b) => b.pending_amount - a.pending_amount);
  },

  /**
   * Disburses pending earnings for a specific vendor.
   *
   * FLAW 5 FIX: Only settles PENDING earnings that are past the 24h escrow hold
   * window to prevent admin from force-settling earnings still in escrow.
   */
  async disburseVendorPayout(
    vendorId: string,
    options?: {
      mode?: "DIRECT_TRANSFER" | "MANUAL_SETTLE";
      reference?: string;
      adminUserId?: string;
      settle_only?: boolean;
    }
  ) {
    const mode = options?.mode || "MANUAL_SETTLE";
    const settleOnly = Boolean(options?.settle_only);
    const trimmedRef = (options?.reference || "").trim();

    if (!settleOnly && !trimmedRef) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        "A real bank/UTR reference is required to record a completed vendor disbursement. Never fabricate a payout reference.",
        { code: "PAYOUT_REFERENCE_REQUIRED" }
      );
    }

    const vendor = await prisma.vendorProfile.findUnique({
      where: { id: vendorId },
    });

    if (!vendor) {
      throw new ApiError(HttpStatus.NOT_FOUND, "Vendor not found.", { code: "NOT_FOUND" });
    }

    // FLAW 5 + VEGAMART-021 F-05 FIX:
    // Lock vendor row, settle eligible earnings past 24h escrow, and (when recording a real
    // completed bank payment) atomically insert a COMPLETED payoutRequest capped by the
    // vendor's net balance after refunds/deficits and in-flight withdrawals so money cannot
    // be withdrawn a second time.
    const escrowCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const outcome = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM vendor_profiles WHERE id = ${vendorId}::uuid FOR UPDATE
      `;

      const pendingEarnings = await tx.vendorEarning.findMany({
        where: {
          vendor_id: vendorId,
          status: "PENDING",
          type: { not: "REFUND" },
          created_at: { lte: escrowCutoff },
        },
      });

      if (pendingEarnings.length === 0) {
        return { settledCount: 0, settledTotal: 0, disbursedAmount: 0, payoutRequestId: null as string | null };
      }

      const eligibleIds = pendingEarnings.map((e) => e.id);
      const settledTotal = Math.round(
        pendingEarnings.reduce((sum, e) => sum + Number(e.amount), 0) * 100
      ) / 100;

      await tx.vendorEarning.updateMany({
        where: {
          id: { in: eligibleIds },
          status: "PENDING",
        },
        data: {
          status: "SETTLED",
          settled_at: new Date(),
        },
      });

      if (settleOnly) {
        return { settledCount: pendingEarnings.length, settledTotal, disbursedAmount: 0, payoutRequestId: null as string | null };
      }

      const settledAgg = await tx.vendorEarning.aggregate({
        where: { vendor_id: vendorId, status: "SETTLED" },
        _sum: { amount: true },
      });
      const completedAgg = await (tx as any).payoutRequest.aggregate({
        where: { vendor_id: vendorId, status: "COMPLETED" },
        _sum: { amount: true },
      });
      const inFlightAgg = await (tx as any).payoutRequest.aggregate({
        where: { vendor_id: vendorId, status: { in: ["PENDING", "PROCESSING"] } },
        _sum: { amount: true },
      });

      const netAvailable = Math.max(
        0,
        Math.round(
          (Number(settledAgg._sum.amount ?? 0) -
            Number(completedAgg._sum.amount ?? 0) -
            Number(inFlightAgg._sum.amount ?? 0)) * 100
        ) / 100
      );
      const disbursedAmount = Math.min(settledTotal, netAvailable);

      let payoutRequestId: string | null = null;
      if (disbursedAmount > 0) {
        const pr = await (tx as any).payoutRequest.create({
          data: {
            vendor_id: vendorId,
            amount: disbursedAmount,
            payout_mode: vendor.bank_account_number && vendor.bank_ifsc ? "BANK_TRANSFER" : "UPI",
            account_number: vendor.bank_account_number || null,
            ifsc_code: vendor.bank_ifsc || null,
            account_holder: vendor.bank_account_holder_name || vendor.owner_name || vendor.business_name,
            bank_name: vendor.bank_name || null,
            upi_id: vendor.upi_id || null,
            status: "COMPLETED",
            utr_reference: trimmedRef,
            notes: `Recorded via admin ${mode} disbursement`,
            processed_by: options?.adminUserId ?? null,
            processed_at: new Date(),
          },
        });
        payoutRequestId = pr?.id ?? null;
      }

      return {
        settledCount: pendingEarnings.length,
        settledTotal,
        disbursedAmount,
        payoutRequestId,
      };
    });

    if (outcome.settledCount === 0) {
      return { success: true, settled_count: 0, total_amount: 0, message: "No eligible earnings past escrow hold period." };
    }

    log.info(
      `[payout] Admin disbursed ₹${outcome.disbursedAmount} (settled ₹${outcome.settledTotal}) to vendor ${vendorId} via ${mode} (Ref: ${trimmedRef || "settle_only"})`
    );

    return {
      success: true,
      vendor_id: vendorId,
      vendor_name: vendor.business_name,
      settled_count: outcome.settledCount,
      settled_amount: outcome.settledTotal,
      total_amount: outcome.disbursedAmount,
      payout_request_id: outcome.payoutRequestId,
      reference: trimmedRef || null,
      mode,
    };
  },

  /**
   * Batch disburses all pending vendor earnings.
   */
  async disburseAllPendingPayouts(options?: { adminUserId?: string; reference?: string }) {
    const vendors = await this.getVendorsWithPendingPayouts();
    const results = [];

    for (const v of vendors) {
      if (v.pending_amount > 0) {
        const res = await this.disburseVendorPayout(v.vendor_id, {
          mode: "MANUAL_SETTLE",
          reference: options?.reference,
          adminUserId: options?.adminUserId,
        });
        results.push(res);
      }
    }

    const totalDisbursed = results.reduce((sum, r) => sum + r.total_amount, 0);

    return {
      success: true,
      vendors_count: results.length,
      total_disbursed: Math.round(totalDisbursed * 100) / 100,
      details: results,
    };
  },

  /**
   * Generates a CSV file formatted for Bank NEFT/RTGS Batch Payout uploads.
   */
  async exportPayoutsCsv(): Promise<string> {
    const vendors = await this.getVendorsWithPendingPayouts();

    const headers = [
      "Vendor Business Name",
      "Account Holder Name",
      "Bank Account Number",
      "IFSC Code",
      "Bank Name",
      "UPI ID",
      "Pending Amount (INR)",
      "Unsettled Orders",
      "Vendor ID",
    ];

    const rows = vendors.map((v) => [
      sanitizeCsvCell(v.business_name),
      sanitizeCsvCell(v.bank_account_holder_name || v.owner_name),
      sanitizeCsvCell(v.bank_account_number),
      sanitizeCsvCell(v.bank_ifsc),
      sanitizeCsvCell(v.bank_name),
      sanitizeCsvCell(v.upi_id),
      v.pending_amount.toFixed(2),
      v.unsettled_orders_count,
      sanitizeCsvCell(v.vendor_id),
    ]);

    return [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
  },

  /**
   * Retrieves comprehensive wallet overview for a specific vendor.
   */
  async getVendorWalletOverview(vendorId: string) {
    const rawVendor = await prisma.vendorProfile.findUnique({
      where: { id: vendorId },
      include: {
        user: { select: { name: true, email: true, phone: true } },
      },
    });

    if (!rawVendor) {
      throw new Error("Vendor profile not found");
    }
    const vendor = rawVendor as any;

    // 1. Settled Earnings (Gross earned ready for withdrawal)
    const settledAgg = await prisma.vendorEarning.aggregate({
      where: { vendor_id: vendorId, status: "SETTLED" },
      _sum: { amount: true },
    });

    // 2. Pending Escrow (Earnings locked on active/in-transit orders)
    const pendingAgg = await prisma.vendorEarning.aggregate({
      where: { vendor_id: vendorId, status: "PENDING" },
      _sum: { amount: true },
    });

    // 3. Processed / Completed Withdrawals
    const completedWithdrawalsAgg = await (prisma as any).payoutRequest.aggregate({
      where: { vendor_id: vendorId, status: "COMPLETED" },
      _sum: { amount: true },
    });

    // 4. In-flight / Pending Withdrawal Requests
    const inFlightWithdrawalsAgg = await (prisma as any).payoutRequest.aggregate({
      where: {
        vendor_id: vendorId,
        status: { in: ["PENDING", "PROCESSING"] },
      },
      _sum: { amount: true },
    });

    const totalSettledEarnings = Number(settledAgg._sum.amount ?? 0);
    const totalPendingEscrow = Number(pendingAgg._sum.amount ?? 0);
    const totalWithdrawn = Number(completedWithdrawalsAgg._sum.amount ?? 0);
    const inFlightWithdrawing = Number(inFlightWithdrawalsAgg._sum.amount ?? 0);

    // Real net balance (preserves deficit if refunds occurred post-withdrawal)
    const netBalance = Math.round((totalSettledEarnings - totalWithdrawn - inFlightWithdrawing) * 100) / 100;
    const availableBalance = Math.max(0, netBalance);
    const deficitBalance = netBalance < 0 ? Math.abs(netBalance) : 0;

    // 5. Recent Withdrawal Requests
    const recentWithdrawals = await (prisma as any).payoutRequest.findMany({
      where: { vendor_id: vendorId },
      orderBy: { created_at: "desc" },
      take: 10,
    });

    // 6. Recent Line-by-Line Wallet Ledger (Earning credits, reversals, payouts)
    const recentEarnings = await prisma.vendorEarning.findMany({
      where: { vendor_id: vendorId },
      include: {
        order: {
          select: { order_number: true, total: true, status: true, created_at: true },
        },
      },
      orderBy: { created_at: "desc" },
      take: 20,
    });

    return {
      available_balance: availableBalance,
      deficit_balance: deficitBalance,
      net_balance: netBalance,
      pending_escrow: totalPendingEscrow,
      total_withdrawn: totalWithdrawn,
      in_flight_withdrawing: inFlightWithdrawing,
      lifetime_settled: totalSettledEarnings,
      escrow_hold_hours: 24,
      commission_rate: Number(vendor.commission_rate ?? 5),
      bank_configured: Boolean(vendor.bank_account_number && vendor.bank_ifsc),
      bank_details: {
        bank_account_number: vendor.bank_account_number || null,
        bank_ifsc: vendor.bank_ifsc || null,
        bank_account_holder_name: vendor.bank_account_holder_name || null,
        bank_name: vendor.bank_name || null,
        upi_id: vendor.upi_id || null,
        razorpay_account_id: vendor.razorpay_account_id || null,
        payout_enabled: vendor.payout_enabled !== false,
      },
      recent_withdrawals: recentWithdrawals.map((w: any) => ({
        id: w.id,
        amount: Number(w.amount),
        payout_mode: w.payout_mode,
        account_number: w.account_number,
        ifsc_code: w.ifsc_code,
        upi_id: w.upi_id,
        status: w.status,
        utr_reference: w.utr_reference,
        notes: w.notes,
        created_at: w.created_at,
        processed_at: w.processed_at,
      })),
      wallet_ledger: recentEarnings.map((e) => ({
        id: e.id,
        type: e.type,
        status: e.status,
        amount: Number(e.amount),
        order_number: e.order?.order_number || null,
        order_total: e.order ? Number(e.order.total) : null,
        reference_id: e.reference_id,
        created_at: e.created_at,
      })),
    };
  },

  /**
   * Initiates an on-demand vendor payout withdrawal request.
   *
   * FLAW 1 FIX: The balance check and PayoutRequest creation are wrapped in
   * a Prisma interactive transaction with `SELECT ... FOR UPDATE` on the vendor
   * row. This prevents concurrent withdrawal requests from double-spending the
   * same available balance.
   */
  async requestVendorWithdrawal(
    vendorId: string,
    input: { amount: number; payout_mode?: "BANK_TRANSFER" | "UPI"; notes?: string }
  ) {
    const rawVendor = await prisma.vendorProfile.findUnique({
      where: { id: vendorId },
      include: { user: true },
    });

    if (!rawVendor) {
      throw new Error("Vendor profile not found");
    }
    const vendor = rawVendor as any;

    if (vendor.payout_enabled === false) {
      throw new Error("Payouts are disabled for this account. Please contact support.");
    }

    const requestedAmount = Math.round(Number(input.amount) * 100) / 100;
    if (isNaN(requestedAmount) || requestedAmount < 100) {
      throw new Error("Minimum withdrawal amount is ₹100.");
    }

    const mode = input.payout_mode || (vendor.upi_id ? "UPI" : "BANK_TRANSFER");
    if (mode === "BANK_TRANSFER" && (!vendor.bank_account_number || !vendor.bank_ifsc)) {
      throw new Error("Please configure your Bank Account Number and IFSC Code before requesting a bank payout.");
    }
    if (mode === "UPI" && !vendor.upi_id) {
      throw new Error("Please configure your UPI ID before requesting a UPI payout.");
    }

    // FLAW 1 FIX: Atomic balance check + withdrawal creation inside a serializable
    // transaction with row-level lock to prevent concurrent double-spend.
    const request = await prisma.$transaction(async (tx) => {
      // Acquire advisory lock on the vendor row to serialize concurrent withdrawals
      await tx.$queryRawUnsafe(
        `SELECT id FROM vendor_profiles WHERE id = $1 FOR UPDATE`,
        vendorId
      );

      // Compute available balance within the transaction (sees latest committed state)
      const settledAgg = await tx.vendorEarning.aggregate({
        where: { vendor_id: vendorId, status: "SETTLED" },
        _sum: { amount: true },
      });
      const completedWithdrawalsAgg = await (tx as any).payoutRequest.aggregate({
        where: { vendor_id: vendorId, status: "COMPLETED" },
        _sum: { amount: true },
      });
      const inFlightWithdrawalsAgg = await (tx as any).payoutRequest.aggregate({
        where: {
          vendor_id: vendorId,
          status: { in: ["PENDING", "PROCESSING"] },
        },
        _sum: { amount: true },
      });

      const totalSettled = Number(settledAgg._sum.amount ?? 0);
      const totalWithdrawn = Number(completedWithdrawalsAgg._sum.amount ?? 0);
      const inFlight = Number(inFlightWithdrawalsAgg._sum.amount ?? 0);
      const netBalance = Math.round((totalSettled - totalWithdrawn - inFlight) * 100) / 100;
      const availableBalance = Math.max(0, netBalance);

      if (requestedAmount > availableBalance) {
        throw new Error(`Insufficient available wallet balance. Maximum withdrawable: ₹${availableBalance.toFixed(2)}`);
      }

      // Create the payout request inside the same transaction
      return (tx as any).payoutRequest.create({
        data: {
          vendor_id: vendorId,
          amount: requestedAmount,
          payout_mode: mode,
          account_number: vendor.bank_account_number,
          ifsc_code: vendor.bank_ifsc,
          account_holder: vendor.bank_account_holder_name || vendor.owner_name || vendor.business_name,
          bank_name: vendor.bank_name,
          upi_id: vendor.upi_id,
          status: "PENDING",
          notes: input.notes || null,
        },
      });
    });

    // Notify vendor (outside transaction — non-critical)
    if (vendor.user_id) {
      await notificationService.vendor(
        vendor.user_id,
        "Withdrawal Request Submitted 💸",
        `Your request for ₹${requestedAmount.toFixed(2)} via ${mode === "UPI" ? "UPI" : "Bank Transfer"} has been received. Funds will be transferred to your account shortly.`,
        { payout_request_id: request.id, amount: requestedAmount }
      );
    }

    // F-20: Do NOT call transferToLinkedAccount("direct_payout", ...): that endpoint requires
    // a real Razorpay payment ID (`pay_...`), so synthetic IDs can never succeed. Keep withdrawal
    // requests in PENDING state for reviewed manual disbursement / RazorpayX integration.
    const settings = await settingsService.getAllSettings();
    const isWalletEnabled = settings[SETTING_KEYS.VENDOR_WALLET_ENABLED] !== false;
    const payoutMode = (settings[SETTING_KEYS.VENDOR_PAYOUT_MODE] as string) || "manual";
    if (isWalletEnabled && payoutMode === "razorpay_route" && vendor.razorpay_account_id) {
      log.warn(
        `[payout] Skipping auto-transfer for withdrawal ${request.id}: direct transfer requires a real source payment_id or RazorpayX payout configuration (F-20). Leaving PENDING for admin review.`
      );
    }

    return {
      success: true,
      request,
      auto_settled: false,
      message: "Withdrawal request submitted successfully! Admin will process your payout.",
    };
  },

  /**
   * Admin approves or rejects a vendor payout request atomically (F-05).
   */
  async adminProcessPayoutRequest(
    requestId: string,
    adminUserId: string,
    input: { action: "APPROVE" | "REJECT"; utr_reference?: string; admin_notes?: string }
  ) {
    if (input?.action !== "APPROVE" && input?.action !== "REJECT") {
      throw new ApiError(HttpStatus.BAD_REQUEST, "Invalid action. Must be APPROVE or REJECT.", {
        code: "INVALID_ACTION",
      });
    }

    const isApprove = input.action === "APPROVE";
    const ref = (input.utr_reference || "").trim();
    if (isApprove && !ref) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        "A real bank/UTR reference is required to approve a completed payout.",
        { code: "UTR_REFERENCE_REQUIRED" }
      );
    }

    const request = await (prisma as any).payoutRequest.findUnique({
      where: { id: requestId },
      include: {
        vendor: {
          include: { user: true },
        },
      },
    });

    if (!request) {
      throw new ApiError(HttpStatus.NOT_FOUND, "Payout request not found.", { code: "NOT_FOUND" });
    }

    if (request.status === "COMPLETED" || request.status === "REJECTED") {
      throw new ApiError(
        HttpStatus.CONFLICT,
        `This request has already been ${request.status.toLowerCase()}.`,
        { code: "PAYOUT_ALREADY_PROCESSED" }
      );
    }

    let claimed: { count: number } | null = null;
    await prisma.$transaction(async (tx) => {
      if (isApprove) {
        await tx.$queryRaw`
          SELECT id FROM vendor_profiles WHERE id = ${request.vendor_id}::uuid FOR UPDATE
        `;
        const settledAgg = await tx.vendorEarning.aggregate({
          where: { vendor_id: request.vendor_id, status: "SETTLED" },
          _sum: { amount: true },
        });
        const completedAgg = await (tx as any).payoutRequest.aggregate({
          where: { vendor_id: request.vendor_id, status: "COMPLETED" },
          _sum: { amount: true },
        });
        const otherInFlightAgg = await (tx as any).payoutRequest.aggregate({
          where: {
            vendor_id: request.vendor_id,
            status: { in: ["PENDING", "PROCESSING"] },
            id: { not: requestId },
          },
          _sum: { amount: true },
        });
        const netAvailable =
          Math.round(
            (Number(settledAgg._sum.amount ?? 0) -
              Number(completedAgg._sum.amount ?? 0) -
              Number(otherInFlightAgg._sum.amount ?? 0)) *
              100
          ) / 100;
        if (Number(request.amount) > netAvailable + 0.001) {
          throw new ApiError(
            HttpStatus.CONFLICT,
            `Insufficient settled balance (₹${Math.max(0, netAvailable).toFixed(2)} available) to approve payout of ₹${Number(request.amount).toFixed(2)}.`,
            { code: "INSUFFICIENT_BALANCE" }
          );
        }
      }

      claimed = await (tx as any).payoutRequest.updateMany({
        where: {
          id: requestId,
          status: { in: ["PENDING", "PROCESSING"] },
        },
        data: {
          status: isApprove ? "COMPLETED" : "REJECTED",
          utr_reference: isApprove ? ref : null,
          admin_notes: input.admin_notes || null,
          processed_by: adminUserId,
          processed_at: new Date(),
        },
      });
    });

    if (!claimed || (claimed as { count: number }).count === 0) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        "This payout request was already processed by another action.",
        { code: "PAYOUT_ALREADY_PROCESSED" }
      );
    }

    const updated = {
      ...request,
      status: isApprove ? "COMPLETED" : "REJECTED",
      utr_reference: isApprove ? ref : null,
      admin_notes: input.admin_notes || null,
      processed_by: adminUserId,
      processed_at: new Date(),
    };
    const vendor = (request as any).vendor;

    if (vendor?.user_id) {
      if (isApprove) {
        await notificationService
          .vendor(
            vendor.user_id,
            "Payout Credited to Your Bank! 💸",
            `₹${Number(request.amount).toFixed(2)} has been transferred to your account (${request.payout_mode}) with UTR Ref: ${ref}.`,
            { payout_request_id: request.id, amount: Number(request.amount), utr: ref }
          )
          .catch(() => {});
      } else {
        await notificationService
          .vendor(
            vendor.user_id,
            "Withdrawal Request Declined ⚠️",
            `Your withdrawal request for ₹${Number(request.amount).toFixed(2)} was declined. Reason: ${input.admin_notes || "Please verify your bank details."}`,
            { payout_request_id: request.id, amount: Number(request.amount) }
          )
          .catch(() => {});
      }
    }

    return {
      success: true,
      request: updated,
      message: isApprove ? "Payout marked as completed." : "Payout request rejected.",
    };
  },

  /**
   * Admin lists all payout requests with status filter.
   */
  async adminListPayoutRequests(query?: { status?: string; vendorId?: string }) {
    const where: any = {};
    if (query?.status && query.status !== "ALL") {
      where.status = query.status;
    }
    if (query?.vendorId) {
      where.vendor_id = query.vendorId;
    }

    const requests = await (prisma as any).payoutRequest.findMany({
      where,
      include: {
        vendor: {
          include: {
            user: { select: { name: true, email: true, phone: true } },
          },
        },
      },
      orderBy: { created_at: "desc" },
    });

    return requests.map((r: any) => ({
      id: r.id,
      vendor_id: r.vendor_id,
      vendor_name: r.vendor?.business_name || "Unknown Store",
      owner_name: r.vendor?.owner_name || r.vendor?.user?.name || "",
      amount: Number(r.amount),
      payout_mode: r.payout_mode,
      account_number: r.account_number,
      ifsc_code: r.ifsc_code,
      account_holder: r.account_holder,
      bank_name: r.bank_name,
      upi_id: r.upi_id,
      status: r.status,
      utr_reference: r.utr_reference,
      notes: r.notes,
      admin_notes: r.admin_notes,
      created_at: r.created_at,
      processed_at: r.processed_at,
    }));
  },

  /**
   * Exports line-by-line wallet statement CSV for vendor accounting.
   */
  async exportVendorWalletStatementCsv(vendorId: string): Promise<string> {
    const earnings = await prisma.vendorEarning.findMany({
      where: { vendor_id: vendorId },
      include: {
        order: { select: { order_number: true, total: true, status: true } },
      },
      orderBy: { created_at: "desc" },
    });

    const headers = ["Date", "Order Number", "Transaction Type", "Order Value (INR)", "Net Earning (INR)", "Status", "Reference"];
    const rows = earnings.map((e) => [
      sanitizeCsvCell(new Date(e.created_at).toISOString()),
      sanitizeCsvCell(e.order?.order_number),
      sanitizeCsvCell(e.type),
      e.order ? Number(e.order.total).toFixed(2) : "0.00",
      Number(e.amount).toFixed(2),
      sanitizeCsvCell(e.status),
      sanitizeCsvCell(e.reference_id),
    ]);

    return [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
  },

  /**
   * Live real-time UPI ID verification for vendors.
   */
  async verifyVendorUpi(upiId: string) {
    const result = await razorpayGateway.validateVpa(upiId);
    return result;
  },

  /**
   * Live real-time Bank Account & IFSC verification for vendors.
   */
  async verifyVendorBank(input: { accountNumber: string; ifsc: string; name?: string }) {
    const result = await razorpayGateway.validateBankAccount({
      accountNumber: input.accountNumber,
      ifsc: input.ifsc,
      name: input.name,
    });
    return result;
  },

  /**
   * Generates a comprehensive Monthly Tax Invoice & Settlement Statement.
   * Calculates Gross GMV, Platform Commission, 18% GST (SAC 998311), TDS u/s 194-O (0.1%),
   * Net Earnings, and Bank Disbursements with UTR references.
   */
  async getMonthlySettlementStatement(vendorId: string, monthStr?: string) {
    const vendor = await prisma.vendorProfile.findUnique({
      where: { id: vendorId },
      include: { user: true },
    });

    if (!vendor) throw new Error("Vendor profile not found");

    // Parse month (YYYY-MM)
    const targetMonth = monthStr || new Date().toISOString().slice(0, 7);
    const [yearStr, mStr] = targetMonth.split("-");
    const year = parseInt(yearStr || "2026", 10);
    const month = parseInt(mStr || "8", 10);

    const startDate = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
    const endDate = new Date(Date.UTC(year, month, 1, 0, 0, 0));

    // 1. Fetch delivered orders for the vendor in that calendar month
    const orders = await prisma.order.findMany({
      where: {
        vendor_id: vendorId,
        status: "DELIVERED",
        created_at: { gte: startDate, lt: endDate },
      },
      select: {
        id: true,
        order_number: true,
        total: true,
        items_subtotal: true,
        discount: true,
        delivery_fee: true,
        created_at: true,
      },
    });

    // 2. Fetch vendor earnings in that month
    const earnings = await prisma.vendorEarning.findMany({
      where: {
        vendor_id: vendorId,
        created_at: { gte: startDate, lt: endDate },
      },
      include: {
        order: { select: { order_number: true, total: true } },
      },
      orderBy: { created_at: "asc" },
    });

    // 3. Fetch completed withdrawals disbursed in that month
    const withdrawals = await (prisma as any).payoutRequest.findMany({
      where: {
        vendor_id: vendorId,
        status: "COMPLETED",
        processed_at: { gte: startDate, lt: endDate },
      },
      orderBy: { processed_at: "asc" },
    });

    const grossGmv = orders.reduce((sum, o) => sum + Number(o.items_subtotal || o.total), 0);
    const totalOrderNetEarnings = earnings
      .filter((e) => e.type !== "REFUND")
      .reduce((sum, e) => sum + Number(e.amount), 0);
    const totalRefundReversals = Math.abs(
      earnings.filter((e) => e.type === "REFUND").reduce((sum, e) => sum + Number(e.amount), 0)
    );

    const netEarnings = Math.max(0, totalOrderNetEarnings - totalRefundReversals);
    const platformCommission = Math.max(0, grossGmv - totalOrderNetEarnings);
    const gstOnCommission = Math.round(platformCommission * 0.18 * 100) / 100; // 18% GST (SAC 998311)
    const tds194O = Math.round(grossGmv * 0.001 * 100) / 100; // 0.1% TDS on Gross E-Commerce GMV

    const totalDisbursed = withdrawals.reduce((sum: number, w: any) => sum + Number(w.amount), 0);

    const invoiceNumber = `VM-INV-${targetMonth.replace("-", "")}-${vendorId.slice(0, 6).toUpperCase()}`;

    return {
      invoice_number: invoiceNumber,
      invoice_date: new Date().toISOString(),
      billing_period: {
        month: targetMonth,
        start_date: startDate.toISOString(),
        end_date: endDate.toISOString(),
      },
      platform: {
        name: "VegaMart Technologies India Pvt. Ltd.",
        tagline: "Hyperlocal Marketplace — Sakti District, Chhattisgarh",
        address: "Station Road, Sakti, Chhattisgarh 495689, India",
        gstin: "22AAAAA0000A1Z5",
        pan: "AAAAA0000A",
        sac_code: "998311", // Support services to e-commerce
        support_email: "billing@vegamart.in",
      },
      vendor: {
        id: vendor.id,
        business_name: vendor.business_name,
        owner_name: vendor.owner_name,
        phone: vendor.phone || vendor.user?.phone,
        city: vendor.city || "Sakti",
        state: vendor.state || "Chhattisgarh",
        bank_account_number: (vendor as any).bank_account_number ? `XXXX${(vendor as any).bank_account_number.slice(-4)}` : null,
        bank_ifsc: (vendor as any).bank_ifsc || null,
        bank_name: (vendor as any).bank_name || null,
        upi_id: (vendor as any).upi_id || null,
      },
      metrics: {
        delivered_orders_count: orders.length,
        gross_gmv: Math.round(grossGmv * 100) / 100,
        platform_commission: Math.round(platformCommission * 100) / 100,
        gst_on_commission: gstOnCommission,
        tds_194_o: tds194O,
        refund_reversals: Math.round(totalRefundReversals * 100) / 100,
        net_payable_earnings: Math.round(netEarnings * 100) / 100,
        total_disbursed_payouts: Math.round(totalDisbursed * 100) / 100,
      },
      disbursements: withdrawals.map((w: any) => ({
        id: w.id,
        amount: Number(w.amount),
        payout_mode: w.payout_mode,
        utr_reference: w.utr_reference || "N/A",
        processed_at: w.processed_at,
      })),
      orders_summary: orders.slice(0, 50).map((o) => ({
        id: o.id,
        order_number: o.order_number,
        total: Number(o.total),
        created_at: o.created_at,
      })),
    };
  },
};
