import { paymentService } from "../../src/services/payment.service";
import { checkoutService } from "../../src/services/checkout.service";

jest.mock("../../src/database/prisma", () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(async (fn: any) => fn(require("../../src/database/prisma").default)),
    masterOrder: { findUnique: jest.fn(), update: jest.fn() },
    order: { findUnique: jest.fn(), updateMany: jest.fn(), update: jest.fn() },
    payment: { updateMany: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
    checkoutSession: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    deliveryProfile: { findUnique: jest.fn() },
  },
}));

jest.mock("../../src/services/audit.service", () => ({
  auditService: { record: jest.fn().mockResolvedValue(undefined) },
}));

jest.mock("../../src/services/notification.service", () => ({
  notificationService: {
    send: jest.fn(),
    orderStatus: jest.fn().mockResolvedValue(undefined),
    payment: jest.fn().mockResolvedValue(undefined),
    vendor: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock("../../src/realtime/realtime", () => ({
  realtime: {
    publishVendorOrder: jest.fn().mockResolvedValue(undefined),
    publishOrderStatus: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock("../../src/repositories/payment.repository", () => ({
  findByRazorpayOrderId: jest.fn(),
  findById: jest.fn(),
  findByOrderId: jest.fn(),
  findByMasterOrderId: jest.fn(),
  updatePayment: jest.fn(),
  createForOrder: jest.fn(),
  claimAsPaid: jest.fn(),
  claimRefund: jest.fn(),
  clearRefundClaim: jest.fn(),
}));

jest.mock("../../src/repositories/order.repository", () => ({
  findById: jest.fn(),
  findMasterOrderById: jest.fn(),
  updateOrder: jest.fn(),
  updateOrderStatus: jest.fn(),
  updateMasterOrderStatus: jest.fn(),
}));

jest.mock("../../src/repositories/transaction.repository", () => ({
  create: jest.fn(),
}));

jest.mock("../../src/repositories/settings.repository", () => ({
  getByKey: jest.fn(),
}));

jest.mock("../../src/database/cache", () => ({
  cacheService: {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock("../../src/services/payout.service", () => ({
  payoutService: {
    settleVendorOrderEarnings: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock("../../src/services/checkout.service", () => ({
  checkoutService: {
    initiateOnlinePayment: jest.fn(),
    computeOnlinePaymentAmount: jest.fn(),
    placeOrderWithVerifiedPayment: jest.fn(),
  },
}));

jest.mock("../../src/payments/razorpay.gateway", () => ({
  razorpayGateway: {
    isConfigured: jest.fn().mockReturnValue(true),
    verifySignature: jest.fn(),
    verifyWebhookSignature: jest.fn(),
    fetchPayment: jest.fn(),
    fetchOrder: jest.fn(),
    fetchOrderPayments: jest.fn(),
    fetchQrCode: jest.fn(),
    fetchQrCodePayments: jest.fn(),
    fetchPaymentLink: jest.fn(),
    createOrder: jest.fn(),
    createQrCode: jest.fn(),
    createPaymentLink: jest.fn(),
  },
}));

import prisma from "../../src/database/prisma";
import * as paymentRepo from "../../src/repositories/payment.repository";
import * as orderRepo from "../../src/repositories/order.repository";
import * as settingsRepo from "../../src/repositories/settings.repository";
import { razorpayGateway } from "../../src/payments/razorpay.gateway";
import { auditService } from "../../src/services/audit.service";

const prismaMock = prisma as any;
const payRepo = paymentRepo as jest.Mocked<typeof paymentRepo>;
const ordRepo = orderRepo as jest.Mocked<typeof orderRepo>;
const settingsMock = settingsRepo as jest.Mocked<typeof settingsRepo>;
const gw = razorpayGateway as jest.Mocked<typeof razorpayGateway>;
const checkoutMock = checkoutService as jest.Mocked<typeof checkoutService>;

const dec = (n: number) => ({ toNumber: () => n, toFixed: (d: number) => n.toFixed(d) }) as any;

const makeOrder = (overrides: Record<string, any> = {}) => ({
  id: "11111111-1111-1111-1111-111111111111",
  user_id: "owner-1",
  vendor_id: "vendor-1",
  order_number: "VM-1001",
  total: dec(500),
  payment_status: "PENDING",
  payment_method: "RAZORPAY",
  status: "PENDING",
  delivery_partner_id: null,
  master_order_id: null,
  vendor: { user_id: "vendor-user-1" },
  customer: { name: "Test", phone: "9000000000", email: "t@example.com" },
  items: [],
  ...overrides,
});

const makePayment = (overrides: Record<string, any> = {}) => ({
  id: "pay-row-1",
  order_id: "11111111-1111-1111-1111-111111111111",
  master_order_id: null,
  razorpay_order_id: "order_rzp_1",
  razorpay_payment_id: null,
  method: "RAZORPAY",
  amount: dec(500),
  status: "PENDING",
  currency: "INR",
  gateway_response: null,
  ...overrides,
});

describe("VEGAMART-021 Phase B1 — Payment Integrity", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    gw.isConfigured.mockReturnValue(true);
    gw.verifySignature.mockReturnValue(true);
    gw.verifyWebhookSignature.mockReturnValue(true);
  });

  // ── F-01 ───────────────────────────────────────────────────────────────
  describe("F-01 verifyAndCreateOrder fails closed & checks amount/notes", () => {
    const baseInput = {
      razorpay_order_id: "order_rzp_1",
      razorpay_payment_id: "pay_rzp_1",
      razorpay_signature: "valid_sig",
      checkout_payload: {
        address_id: "33333333-3333-3333-3333-333333333333",
        items: [{ product_id: "44444444-4444-4444-4444-444444444444", quantity: 1 }],
      },
    };

    it("fails closed with 502 when fetchPayment fails (never creates order)", async () => {
      prismaMock.checkoutSession.findUnique.mockResolvedValue(null);
      gw.fetchPayment.mockRejectedValue(new Error("Gateway timeout"));

      await expect(
        paymentService.verifyAndCreateOrder("owner-1", baseInput, { user: { id: "owner-1" } } as any)
      ).rejects.toMatchObject({ statusCode: 502, code: "PAYMENT_VERIFICATION_FAILED" });
      expect(checkoutMock.placeOrderWithVerifiedPayment).not.toHaveBeenCalled();
    });

    it("rejects underpayment where captured amount < server-computed session amount and records audit alert", async () => {
      prismaMock.checkoutSession.findUnique.mockResolvedValue({
        id: "cs-1",
        user_id: "owner-1",
        razorpay_order_id: "order_rzp_1",
        expected_amount_paise: 50000,
        currency: "INR",
        payment_type: "FULL",
        checkout_payload: baseInput.checkout_payload,
        status: "CREATED",
      });
      gw.fetchPayment.mockResolvedValue({
        id: "pay_rzp_1",
        entity: "payment",
        order_id: "order_rzp_1",
        amount: 10000, // ₹100 paid for ₹500 order
        currency: "INR",
        status: "captured",
        method: "upi",
        created_at: 0,
      });
      gw.fetchOrder.mockResolvedValue({
        id: "order_rzp_1",
        entity: "order",
        amount: 10000,
        amount_paid: 10000,
        currency: "INR",
        status: "paid",
        attempts: 1,
        notes: { user_id: "owner-1", payment_type: "FULL" },
        created_at: 0,
      } as any);

      await expect(
        paymentService.verifyAndCreateOrder("owner-1", baseInput, { user: { id: "owner-1" } } as any)
      ).rejects.toMatchObject({ statusCode: 400, code: "PAYMENT_AMOUNT_MISMATCH" });
      expect(checkoutMock.placeOrderWithVerifiedPayment).not.toHaveBeenCalled();
      expect(auditService.record).toHaveBeenCalled();
    });

    it("rejects when Razorpay order notes.user_id belongs to a different user", async () => {
      prismaMock.checkoutSession.findUnique.mockResolvedValue(null);
      gw.fetchPayment.mockResolvedValue({
        id: "pay_rzp_1",
        entity: "payment",
        order_id: "order_rzp_1",
        amount: 50000,
        currency: "INR",
        status: "captured",
        method: "upi",
        created_at: 0,
      });
      gw.fetchOrder.mockResolvedValue({
        id: "order_rzp_1",
        entity: "order",
        amount: 50000,
        amount_paid: 50000,
        currency: "INR",
        status: "paid",
        attempts: 1,
        notes: { user_id: "attacker-user", payment_type: "FULL" },
        created_at: 0,
      } as any);

      await expect(
        paymentService.verifyAndCreateOrder("owner-1", baseInput, { user: { id: "owner-1" } } as any)
      ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
      expect(checkoutMock.placeOrderWithVerifiedPayment).not.toHaveBeenCalled();
    });

    it("rejects merely authorized (uncaptured) payment with 409 PAYMENT_PENDING_CAPTURE (F-17)", async () => {
      prismaMock.checkoutSession.findUnique.mockResolvedValue({
        id: "cs-1",
        user_id: "owner-1",
        razorpay_order_id: "order_rzp_1",
        expected_amount_paise: 50000,
        currency: "INR",
        payment_type: "FULL",
        checkout_payload: baseInput.checkout_payload,
        status: "CREATED",
      });
      gw.fetchPayment.mockResolvedValue({
        id: "pay_rzp_1",
        entity: "payment",
        order_id: "order_rzp_1",
        amount: 50000,
        currency: "INR",
        status: "authorized",
        method: "card",
        created_at: 0,
      });
      gw.fetchOrder.mockResolvedValue({
        id: "order_rzp_1",
        entity: "order",
        amount: 50000,
        amount_paid: 50000,
        currency: "INR",
        status: "attempted",
        attempts: 1,
        notes: { user_id: "owner-1", payment_type: "FULL" },
        created_at: 0,
      } as any);

      await expect(
        paymentService.verifyAndCreateOrder("owner-1", baseInput, { user: { id: "owner-1" } } as any)
      ).rejects.toMatchObject({ statusCode: 409, code: "PAYMENT_PENDING_CAPTURE" });
      expect(checkoutMock.placeOrderWithVerifiedPayment).not.toHaveBeenCalled();
    });
  });

  // ── F-02 ───────────────────────────────────────────────────────────────
  describe("F-02 QR & Payment-Link polling/webhooks never finalize unpaid/wrong-amount orders", () => {
    it("does NOT mark closed QR with zero payments as PAID", async () => {
      ordRepo.findById.mockResolvedValue(makeOrder() as any);
      payRepo.findByOrderId.mockResolvedValue(
        makePayment({ gateway_response: { qr_code_id: "qr_123" } }) as any
      );
      gw.fetchQrCode.mockResolvedValue({
        id: "qr_123",
        status: "closed",
        image_url: "https://rzp.test/qr.png",
        payment_amount: 50000,
        payments_amount_received: 0,
        payments_count_received: 0,
      });
      gw.fetchQrCodePayments.mockResolvedValue({ entity: "collection", count: 0, items: [] });

      const res = await paymentService.checkOrderPaymentStatus(
        "owner-1",
        "11111111-1111-1111-1111-111111111111",
        { user: { id: "owner-1", role: "customer" } } as any
      );
      expect(res.paid).toBe(false);
      expect(payRepo.claimAsPaid).not.toHaveBeenCalled();
    });

    it("does NOT finalize qr_code.credited webhook when payment is missing or amount mismatches", async () => {
      payRepo.findByOrderId.mockResolvedValue(makePayment() as any);
      const body = JSON.stringify({
        event: "qr_code.credited",
        payload: {
          qr_code: { entity: { id: "qr_123", notes: { order_id: "11111111-1111-1111-1111-111111111111" } } },
          payment: { entity: { id: "pay_short", status: "captured", amount: 10000, currency: "INR" } },
        },
      });
      await paymentService.handleWebhook(body, "sig", { user: undefined } as any);
      expect(payRepo.claimAsPaid).not.toHaveBeenCalled();
    });
  });

  // ── F-03 ───────────────────────────────────────────────────────────────
  describe("F-03 Order & payment access control and state guards", () => {
    it("denies unrelated customer on checkOrderPaymentStatus", async () => {
      ordRepo.findById.mockResolvedValue(makeOrder({ user_id: "owner-1" }) as any);

      await expect(
        paymentService.checkOrderPaymentStatus(
          "stranger-2",
          "11111111-1111-1111-1111-111111111111",
          { user: { id: "stranger-2", role: "customer" } } as any
        )
      ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
    });

    it("rejects switchToCod on DELIVERED or CANCELLED orders", async () => {
      ordRepo.findById.mockResolvedValue(makeOrder({ status: "DELIVERED", payment_status: "PENDING" }) as any);
      await expect(
        paymentService.switchToCod("owner-1", "11111111-1111-1111-1111-111111111111", { user: { id: "owner-1" } } as any)
      ).rejects.toMatchObject({ statusCode: 400 });
      expect(ordRepo.updateOrder).not.toHaveBeenCalled();
    });

    it("ignores recordPaymentFailure when payment is already PAID", async () => {
      ordRepo.findById.mockResolvedValue(makeOrder({ payment_status: "PAID" }) as any);
      payRepo.findByOrderId.mockResolvedValue(makePayment({ status: "PAID" }) as any);

      const res = await paymentService.recordPaymentFailure(
        "owner-1",
        "11111111-1111-1111-1111-111111111111",
        { reason: "Late client failure callback" },
        { user: { id: "owner-1" } } as any
      );
      expect(payRepo.updatePayment).not.toHaveBeenCalled();
      expect(res.status).toBe("PAID");
    });

    it("rejects retryPayment on CANCELLED order instead of resurrecting without stock", async () => {
      ordRepo.findById.mockResolvedValue(makeOrder({ status: "CANCELLED", payment_status: "PENDING" }) as any);

      await expect(
        paymentService.retryPayment("owner-1", "11111111-1111-1111-1111-111111111111", { user: { id: "owner-1" } } as any)
      ).rejects.toMatchObject({ statusCode: 400, code: "ORDER_NOT_RETRYABLE" });
      expect(ordRepo.updateOrderStatus).not.toHaveBeenCalled();
    });
  });

  // ── F-15 ───────────────────────────────────────────────────────────────
  describe("F-15 orphaned payment.captured webhook persists review state", () => {
    it("marks checkoutSession CAPTURE_ORPHANED when payment.captured has no payment row", async () => {
      payRepo.findByRazorpayOrderId.mockResolvedValue(null);
      prismaMock.checkoutSession.findUnique.mockResolvedValue({
        id: "cs-orphan",
        user_id: "owner-1",
        razorpay_order_id: "order_orphan",
        expected_amount_paise: 50000,
        currency: "INR",
        status: "CREATED",
      });

      const body = JSON.stringify({
        event: "payment.captured",
        payload: {
          payment: {
            entity: { id: "pay_orphan", order_id: "order_orphan", amount: 50000, currency: "INR", status: "captured" },
          },
        },
      });
      await paymentService.handleWebhook(body, "sig", { user: undefined } as any);
      expect(prismaMock.checkoutSession.updateMany).toHaveBeenCalled();
      expect(auditService.record).toHaveBeenCalled();
    });
  });

  // ── F-19 ───────────────────────────────────────────────────────────────
  describe("F-19 never falls back to hardcoded vegamart@upi or rider personal UPI", () => {
    it("returns null upi_id and upi_string when platform UPI VPA is not configured", async () => {
      ordRepo.findById.mockResolvedValue(makeOrder() as any);
      payRepo.findByOrderId.mockResolvedValue(makePayment() as any);
      gw.createQrCode.mockRejectedValue(new Error("disabled"));
      gw.createPaymentLink.mockRejectedValue(new Error("disabled"));
      prismaMock.deliveryProfile.findUnique.mockResolvedValue({ upi_id: "rider.personal@ybl" });
      settingsMock.getByKey.mockResolvedValue(null);

      const res = await paymentService.generateDynamicOrderQr(
        "owner-1",
        "11111111-1111-1111-1111-111111111111",
        { user: { id: "owner-1", role: "customer" } } as any
      );
      expect(res.upi_id).toBeNull();
      expect(res.upi_string).toBeNull();
    });
  });
});
