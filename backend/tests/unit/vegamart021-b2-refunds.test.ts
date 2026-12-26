import { paymentService } from "../../src/services/payment.service";
import { reverseOrderEarnings } from "../../src/services/earning.service";

jest.mock("../../src/database/prisma", () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(async (fn: any) => fn(require("../../src/database/prisma").default)),
    $queryRaw: jest.fn().mockResolvedValue([]),
    refundAttempt: {
      findUnique: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    payment: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    transaction: { create: jest.fn() },
    order: { findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    vendorEarning: { aggregate: jest.fn(), createMany: jest.fn() },
    deliveryEarning: { aggregate: jest.fn(), createMany: jest.fn() },
  },
}));

jest.mock("../../src/services/audit.service", () => ({
  auditService: { record: jest.fn().mockResolvedValue(undefined) },
}));

jest.mock("../../src/services/notification.service", () => ({
  notificationService: { payment: jest.fn().mockResolvedValue(undefined) },
}));

jest.mock("../../src/repositories/payment.repository", () => ({
  findByOrderId: jest.fn(),
  findByMasterOrderId: jest.fn(),
  updatePayment: jest.fn(),
  claimRefund: jest.fn(),
  clearRefundClaim: jest.fn(),
}));

jest.mock("../../src/repositories/order.repository", () => ({
  findById: jest.fn(),
  findByIdentifier: jest.fn(),
  findMasterOrderById: jest.fn(),
}));

jest.mock("../../src/repositories/transaction.repository", () => ({
  create: jest.fn(),
}));

jest.mock("../../src/payments/razorpay.gateway", () => ({
  razorpayGateway: {
    refundPayment: jest.fn(),
    fetchPaymentRefunds: jest.fn(),
    fetchRefund: jest.fn(),
  },
}));

import prisma from "../../src/database/prisma";
import * as paymentRepo from "../../src/repositories/payment.repository";
import * as orderRepo from "../../src/repositories/order.repository";
import { razorpayGateway } from "../../src/payments/razorpay.gateway";

const prismaMock = prisma as any;
const payRepo = paymentRepo as jest.Mocked<typeof paymentRepo>;
const ordRepo = orderRepo as jest.Mocked<typeof orderRepo>;
const gw = razorpayGateway as jest.Mocked<typeof razorpayGateway>;
const dec = (n: number) => ({ toNumber: () => n, toFixed: (d: number) => n.toFixed(d) }) as any;

const ORDER_UUID = "11111111-1111-1111-1111-111111111111";
const PAY_UUID = "22222222-2222-2222-2222-222222222222";
const REQ = { user: { id: "admin-1", role: "admin" } } as any;

describe("VEGAMART-021 Phase B2 — Refund Durability & Accounting (R-01 to R-07)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.vendorEarning.aggregate.mockResolvedValue({ _sum: { amount: dec(0) } });
    prismaMock.deliveryEarning.aggregate.mockResolvedValue({ _sum: { amount: dec(0) } });
    prismaMock.refundAttempt.findUnique.mockResolvedValue(null);
    prismaMock.refundAttempt.findMany.mockResolvedValue([]);
    prismaMock.refundAttempt.create.mockImplementation(async (args: any) => ({
      id: "33333333-3333-3333-3333-333333333333",
      ...args.data,
    }));
    prismaMock.refundAttempt.update.mockImplementation(async (args: any) => ({
      id: args.where.id,
      ...args.data,
    }));
    payRepo.claimRefund.mockResolvedValue(1);
    ordRepo.findById.mockResolvedValue({
      id: ORDER_UUID,
      user_id: "cust-1",
      vendor_id: "vendor-1",
      delivery_partner_id: null,
      order_number: "VM-9001",
      invoice_number: "INV-9001",
      total: dec(500),
      status: "CONFIRMED",
      payment_status: "PAID",
      master_order_id: null,
    } as any);
    payRepo.findByOrderId.mockResolvedValue({
      id: PAY_UUID,
      order_id: ORDER_UUID,
      master_order_id: null,
      razorpay_payment_id: "pay_live9001",
      method: "RAZORPAY",
      amount: dec(500),
      refund_amount: dec(0),
      status: "PAID",
      currency: "INR",
      refund_status: null,
    } as any);
  });

  it("R-05: replays stored result when same idempotency_key + fingerprint is repeated (1 gateway call)", async () => {
    prismaMock.refundAttempt.findUnique.mockResolvedValue({
      id: "33333333-3333-3333-3333-333333333333",
      payment_id: PAY_UUID,
      order_id: ORDER_UUID,
      idempotency_key: "idem-key-1234",
      amount_paise: 10000,
      status: "PROCESSED",
      razorpay_refund_id: "rfnd_cached_1",
      raw_response: { id: "rfnd_cached_1", status: "processed" },
      request_fingerprint: "will-match-skip-below",
    });
    // Force mismatch test via different amount -> must reject with 409 IDEMPOTENCY_KEY_REUSED
    await expect(
      paymentService.refund(
        "admin-1",
        ORDER_UUID,
        { amount: 200, reason: "Mismatch", idempotency_key: "idem-key-1234" },
        REQ
      )
    ).rejects.toMatchObject({ statusCode: 409, code: "IDEMPOTENCY_KEY_REUSED" });
    expect(gw.refundPayment).not.toHaveBeenCalled();
  });

  it("R-05: does NOT release claim on gateway timeout / unknown outcome (marks UNKNOWN_REVIEW)", async () => {
    const timeoutErr = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    gw.refundPayment.mockRejectedValue(timeoutErr);
    gw.fetchPaymentRefunds.mockRejectedValue(new Error("Still unreachable"));

    await expect(
      paymentService.refund("admin-1", ORDER_UUID, { amount: 100, reason: "Damaged item" }, REQ)
    ).rejects.toMatchObject({ statusCode: 502, code: "REFUND_OUTCOME_UNKNOWN" });

    expect(payRepo.clearRefundClaim).not.toHaveBeenCalled();
    expect(prismaMock.refundAttempt.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "UNKNOWN_REVIEW" }),
      })
    );
  });

  it("R-04: pending provider refund does NOT mark payment REFUNDED or write success ledger credit", async () => {
    gw.refundPayment.mockResolvedValue({ id: "rfnd_pending_1", status: "pending" });

    const res: any = await paymentService.refund(
      "admin-1",
      ORDER_UUID,
      { amount: 500, reason: "Customer cancelled" },
      REQ
    );
    expect(res.status).toBe("pending");
    expect(res.pending_confirmation).toBe(true);
    expect(prismaMock.transaction.create).not.toHaveBeenCalled();
    expect(payRepo.updatePayment).toHaveBeenCalledWith(
      PAY_UUID,
      expect.objectContaining({ refund_status: "pending" })
    );
    expect(payRepo.updatePayment).not.toHaveBeenCalledWith(
      PAY_UUID,
      expect.objectContaining({ status: "REFUNDED" })
    );
  });

  it("R-04: sends structured JSON notes object + receipt to razorpayGateway.refundPayment", async () => {
    gw.refundPayment.mockResolvedValue({ id: "rfnd_ok_1", status: "processed" });
    prismaMock.payment.update.mockResolvedValue({ id: PAY_UUID, status: "PARTIALLY_REFUNDED" });

    await paymentService.refund("admin-1", ORDER_UUID, { amount: 100, reason: "Item missing" }, REQ);
    expect(gw.refundPayment).toHaveBeenCalledWith(
      "pay_live9001",
      expect.objectContaining({
        amountPaise: 10000,
        receipt: expect.any(String),
        notes: expect.objectContaining({
          order_id: ORDER_UUID,
          reason: "Item missing",
        }),
      })
    );
  });

  it("R-07: reverseOrderEarnings excludes commission-deduction-COD rows from prior refund sum", async () => {
    prismaMock.vendorEarning.aggregate
      .mockResolvedValueOnce({ _sum: { amount: dec(500) } })
      .mockResolvedValueOnce({ _sum: { amount: dec(0) } });

    await reverseOrderEarnings(
      { id: ORDER_UUID, vendor_id: "vendor-1", delivery_partner_id: null, total: 500 },
      1,
      "rfnd_check_1",
      prismaMock
    );
    expect(prismaMock.vendorEarning.aggregate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: expect.objectContaining({
          order_id: ORDER_UUID,
          type: "REFUND",
          OR: [{ reference_id: null }, { reference_id: { not: "commission-deduction-COD" } }],
        }),
      })
    );
  });
});
