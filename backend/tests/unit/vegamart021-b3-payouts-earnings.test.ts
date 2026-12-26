import { payoutService } from "../../src/services/payout.service";
import { createOrderEarnings } from "../../src/services/earning.service";

jest.mock("../../src/database/prisma", () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(async (fn: any) => fn(require("../../src/database/prisma").default)),
    $queryRaw: jest.fn().mockResolvedValue([]),
    $queryRawUnsafe: jest.fn().mockResolvedValue([]),
    vendorProfile: { findUnique: jest.fn() },
    vendorEarning: { findMany: jest.fn(), updateMany: jest.fn(), aggregate: jest.fn(), createMany: jest.fn() },
    payoutRequest: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), updateMany: jest.fn(), aggregate: jest.fn() },
  },
}));

jest.mock("../../src/services/notification.service", () => ({
  notificationService: { vendor: jest.fn().mockResolvedValue(undefined) },
}));

jest.mock("../../src/services/settings.service", () => ({
  settingsService: { getAllSettings: jest.fn().mockResolvedValue({ "vendor.wallet_enabled": true, "vendor.payout_mode": "razorpay_route" }) },
}));

jest.mock("../../src/payments/razorpay.gateway", () => ({
  razorpayGateway: {
    isConfigured: jest.fn().mockReturnValue(true),
    transferToLinkedAccount: jest.fn(),
  },
}));

import prisma from "../../src/database/prisma";
import { razorpayGateway } from "../../src/payments/razorpay.gateway";

const prismaMock = prisma as any;
const gw = razorpayGateway as jest.Mocked<typeof razorpayGateway>;
const dec = (n: number) => ({ toNumber: () => n, toString: () => String(n), valueOf: () => n, toFixed: (d: number) => n.toFixed(d) }) as any;

describe("VEGAMART-021 Phase B3 — Payouts & Earnings (F-05, F-06, F-20, M-05)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("F-05: disburseVendorPayout locks vendor, settles earnings, and records COMPLETED payoutRequest with real UTR (prevents double withdrawal)", async () => {
    prismaMock.vendorProfile.findUnique.mockResolvedValue({
      id: "11111111-1111-1111-1111-111111111111",
      business_name: "Alpha Shop",
      bank_account_number: "1234567890",
      bank_ifsc: "SBIN0001234",
      bank_account_holder_name: "Alpha Owner",
      bank_name: "SBI",
      upi_id: null,
    });
    prismaMock.vendorEarning.findMany.mockResolvedValue([
      { id: "e1", amount: dec(400) },
      { id: "e2", amount: dec(100) },
    ]);
    prismaMock.vendorEarning.updateMany.mockResolvedValue({ count: 2 });
    prismaMock.vendorEarning.aggregate.mockResolvedValue({ _sum: { amount: dec(500) } });
    prismaMock.payoutRequest.aggregate.mockResolvedValue({ _sum: { amount: dec(0) } });
    prismaMock.payoutRequest.create.mockResolvedValue({ id: "pr-1", amount: 500, status: "COMPLETED" });

    const res: any = await payoutService.disburseVendorPayout("11111111-1111-1111-1111-111111111111", {
      mode: "MANUAL_SETTLE",
      reference: "UTR123456789",
      adminUserId: "admin-1",
    });

    expect(res.total_amount).toBe(500);
    expect(prismaMock.$queryRaw).toHaveBeenCalled();
    expect(prismaMock.payoutRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          vendor_id: "11111111-1111-1111-1111-111111111111",
          amount: 500,
          status: "COMPLETED",
          utr_reference: "UTR123456789",
          processed_by: "admin-1",
        }),
      })
    );
  });

  it("F-05: adminProcessPayoutRequest rejects unknown action and uses atomic updateMany claim", async () => {
    await expect(
      payoutService.adminProcessPayoutRequest("pr-1", "admin-1", { action: "MAYBE" as any })
    ).rejects.toThrow();

    prismaMock.payoutRequest.findUnique.mockResolvedValue({
      id: "pr-1",
      status: "PENDING",
      amount: dec(200),
      payout_mode: "BANK",
      vendor: { user_id: "vu-1" },
    });
    prismaMock.payoutRequest.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      payoutService.adminProcessPayoutRequest("pr-1", "admin-1", { action: "APPROVE", utr_reference: "UTR999" })
    ).rejects.toMatchObject({ statusCode: 409, code: "PAYOUT_ALREADY_PROCESSED" });
  });

  it("F-06: COD self-delivery commission deduction is created SETTLED immediately", async () => {
    await createOrderEarnings(
      {
        id: "o1",
        vendor_id: "v1",
        delivery_partner_id: null,
        items_subtotal: 1000,
        discount: 0,
        delivery_fee: 0,
        commission_rate: 10,
        payment_method: "COD",
        items: [{ status: "accepted", total_price: 1000 }],
      } as any,
      prismaMock
    );
    expect(prismaMock.vendorEarning.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [
          expect.objectContaining({
            type: "REFUND",
            status: "SETTLED",
            reference_id: "commission-deduction-COD",
            amount: -100,
          }),
        ],
      })
    );
  });

  it("F-20: requestVendorWithdrawal never calls transferToLinkedAccount with synthetic 'direct_payout'", async () => {
    prismaMock.vendorProfile.findUnique.mockResolvedValue({
      id: "v1",
      user_id: "vu-1",
      business_name: "Alpha",
      bank_account_number: "1234567890",
      bank_ifsc: "SBIN0001234",
      razorpay_account_id: "acc_test123",
      payout_enabled: true,
    });
    prismaMock.vendorEarning.aggregate.mockResolvedValue({ _sum: { amount: dec(1000) } });
    prismaMock.payoutRequest.aggregate.mockResolvedValue({ _sum: { amount: dec(0) } });
    prismaMock.payoutRequest.create.mockResolvedValue({ id: "pr-2", amount: 500, status: "PENDING" });

    const res: any = await payoutService.requestVendorWithdrawal("v1", { amount: 500, payout_mode: "BANK_TRANSFER" });
    expect(gw.transferToLinkedAccount).not.toHaveBeenCalled();
    expect(res.auto_settled).toBe(false);
    expect(res.request.status).toBe("PENDING");
  });

  it("M-05: exportPayoutsCsv neutralizes spreadsheet formula injection characters", async () => {
    jest.spyOn(payoutService, "getVendorsWithPendingPayouts").mockResolvedValue([
      {
        vendor_id: "v1",
        business_name: "=CMD|' /C calc'!A0",
        owner_name: "+Owner",
        bank_account_holder_name: "@Holder",
        bank_account_number: "12345",
        bank_ifsc: "-IFSC",
        bank_name: "SBI",
        upi_id: "a@b",
        pending_amount: 100,
        unsettled_orders_count: 1,
      },
    ] as any);

    const csv = await payoutService.exportPayoutsCsv();
    expect(csv).not.toContain('"=CMD');
    expect(csv).toContain('"\'=CMD');
    expect(csv).toContain('"\'@Holder');
    expect(csv).toContain('"\'-IFSC');
  });
});
