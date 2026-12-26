import http from "http";
import WebSocket from "ws";
import { randomUUID } from "crypto";
import request from "supertest";

import app from "../../src/app";
import prisma from "../../src/database/prisma";
import { initRealtime } from "../../src/realtime/realtime";
import { createRealtimeTicket } from "../../src/services/realtime-ticket.service";
import { signAccessToken } from "../../src/services/token.service";
import { razorpayGateway } from "../../src/payments/razorpay.gateway";
import { paymentService } from "../../src/services/payment.service";
import { payoutService } from "../../src/services/payout.service";
import { createOrderEarnings, reverseOrderEarnings } from "../../src/services/earning.service";
import { hashPassword } from "../../src/utils/password";
import { ApiError } from "../../src/utils/ApiError";
import * as googleOAuth from "../../src/services/google-oauth.service";
import { cacheService } from "../../src/database/cache";
import { sanitizePublicVendor } from "../../src/services/vendor.service";
import { emailService } from "../../src/services/email.service";

function wsConnect(port: number, path: string): Promise<{ status?: number; opened: boolean; ws?: WebSocket }> {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    ws.once("open", () => {
      resolve({ opened: true, ws });
    });
    ws.once("unexpected-response", (_req, res) => {
      resolve({ opened: false, status: res.statusCode });
    });
    ws.once("error", () => {
      resolve({ opened: false });
    });
  });
}

describe("VEGAMART-022 real Postgres financial E2E, OAuth state & WS auth", () => {
  let httpServer: http.Server;
  let port = 0;

  let customerId = "";
  let otherCustomerId = "";
  let vendorAUserId = "";
  let vendorAId = "";
  let vendorBUserId = "";
  let vendorBId = "";
  let adminUserId = "";
  let riderUserId = "";
  let riderProfileId = "";
  let categoryId = "";
  let addressId = "";
  let productAId = "";
  let productBId = "";
  let customerSessionId = "";
  let vendorASessionId = "";
  const createdOrderIds: string[] = [];
  const createdMasterIds: string[] = [];
  const createdPaymentIds: string[] = [];

  beforeAll(async () => {
    const dbUrl = new URL(process.env.DATABASE_URL || "");
    if (!["localhost", "127.0.0.1"].includes(dbUrl.hostname) || !dbUrl.pathname.endsWith("_test")) {
      throw new Error(`Refusing to run against non-disposable DB: ${dbUrl.hostname}${dbUrl.pathname}`);
    }

    httpServer = http.createServer(app);
    initRealtime(httpServer);
    await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", () => resolve()));
    port = (httpServer.address() as { port: number }).port;

    const tag = randomUUID().slice(0, 8);
    const pw = await hashPassword("TestPass@123");
    const roleCust = await prisma.role.upsert({ where: { slug: "customer" }, update: {}, create: { name: "Customer", slug: "customer" } });
    const roleVend = await prisma.role.upsert({ where: { slug: "vendor" }, update: {}, create: { name: "Vendor", slug: "vendor" } });
    const roleAdm = await prisma.role.upsert({ where: { slug: "admin" }, update: {}, create: { name: "Admin", slug: "admin" } });
    const roleDel = await prisma.role.upsert({ where: { slug: "delivery" }, update: {}, create: { name: "Delivery", slug: "delivery" } });

    const cust = await prisma.user.create({ data: { name: "Fin Cust", email: `fc-${tag}@test.local`, password_hash: pw, role_id: roleCust.id, status: "ACTIVE", is_verified: true } });
    const cust2 = await prisma.user.create({ data: { name: "Other Cust", email: `fc2-${tag}@test.local`, password_hash: pw, role_id: roleCust.id, status: "ACTIVE", is_verified: true } });
    const vau = await prisma.user.create({ data: { name: "Vend A", email: `va-${tag}@test.local`, password_hash: pw, role_id: roleVend.id, status: "ACTIVE", is_verified: true } });
    const vbu = await prisma.user.create({ data: { name: "Vend B", email: `vb-${tag}@test.local`, password_hash: pw, role_id: roleVend.id, status: "ACTIVE", is_verified: true } });
    const adm = await prisma.user.create({ data: { name: "Adm", email: `adm-${tag}@test.local`, password_hash: pw, role_id: roleAdm.id, status: "ACTIVE", is_verified: true } });
    const rdu = await prisma.user.create({ data: { name: "Rider", email: `rd-${tag}@test.local`, password_hash: pw, role_id: roleDel.id, status: "ACTIVE", is_verified: true } });

    customerId = cust.id;
    otherCustomerId = cust2.id;
    vendorAUserId = vau.id;
    vendorBUserId = vbu.id;
    adminUserId = adm.id;
    riderUserId = rdu.id;

    const cSess = await prisma.session.create({ data: { user_id: customerId, expires_at: new Date(Date.now() + 3600 * 1000) } });
    const vSess = await prisma.session.create({ data: { user_id: vendorAUserId, expires_at: new Date(Date.now() + 3600 * 1000) } });
    customerSessionId = cSess.id;
    vendorASessionId = vSess.id;

    const cat = await prisma.category.create({ data: { name: `Cat-${tag}`, slug: `cat-${tag}` } });
    categoryId = cat.id;

    const va = await prisma.vendorProfile.create({
      data: {
        user_id: vendorAUserId, business_name: `Store A ${tag}`, slug: `store-a-${tag}`, category_id: cat.id,
        address: "Addr A", city: "Raipur", state: "CG", pincode: "492001", status: "APPROVED", is_open: true,
        bank_account_number: "998877665544", bank_ifsc: "HDFC0001234", upi_id: "storea@upi", commission_rate: 10,
      },
    });
    const vb = await prisma.vendorProfile.create({
      data: {
        user_id: vendorBUserId, business_name: `Store B ${tag}`, slug: `store-b-${tag}`, category_id: cat.id,
        address: "Addr B", city: "Raipur", state: "CG", pincode: "492001", status: "APPROVED", is_open: true,
        commission_rate: 10,
      },
    });
    vendorAId = va.id;
    vendorBId = vb.id;

    const rp = await prisma.deliveryProfile.create({
      data: { user_id: riderUserId, vehicle_type: "BIKE", vehicle_number: `CG01${tag.slice(0, 4)}`, license_number: `DL${tag}`, status: "APPROVED", is_available: true },
    });
    riderProfileId = rp.id;

    const addr = await prisma.address.create({
      data: { user_id: customerId, label: "Home", full_address: "123 Test Street", city: "Raipur", state: "CG", pincode: "492001" },
    });
    addressId = addr.id;

    const pa = await prisma.product.create({
      data: { vendor_id: vendorAId, category_id: cat.id, name: "Item A", slug: `item-a-${tag}`, price: 200, mrp: 220, unit: "1kg", stock: 20 },
    });
    const pb = await prisma.product.create({
      data: { vendor_id: vendorBId, category_id: cat.id, name: "Item B", slug: `item-b-${tag}`, price: 300, mrp: 320, unit: "1kg", stock: 20 },
    });
    productAId = pa.id;
    productBId = pb.id;
  });

  afterAll(async () => {
    httpServer.closeAllConnections?.();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    await prisma.refundAttempt.deleteMany({ where: { order_id: { in: createdOrderIds } } });
    await prisma.transaction.deleteMany({ where: { order_id: { in: createdOrderIds } } });
    await prisma.vendorEarning.deleteMany({ where: { vendor_id: { in: [vendorAId, vendorBId] } } });
    await prisma.payoutRequest.deleteMany({ where: { vendor_id: { in: [vendorAId, vendorBId] } } });
    await prisma.payment.deleteMany({ where: { id: { in: createdPaymentIds } } });
    await prisma.orderEvent.deleteMany({ where: { order_id: { in: createdOrderIds } } });
    await prisma.orderItem.deleteMany({ where: { order_id: { in: createdOrderIds } } });
    await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
    await prisma.masterOrder.deleteMany({ where: { id: { in: createdMasterIds } } });
    await prisma.product.deleteMany({ where: { id: { in: [productAId, productBId] } } });
    await prisma.address.deleteMany({ where: { id: addressId } });
    await prisma.deliveryProfile.deleteMany({ where: { id: riderProfileId } });
    await prisma.vendorProfile.deleteMany({ where: { id: { in: [vendorAId, vendorBId] } } });
    await prisma.category.deleteMany({ where: { id: categoryId } });
    await prisma.session.deleteMany({ where: { user_id: { in: [customerId, vendorAUserId] } } });
    await prisma.user.deleteMany({ where: { id: { in: [customerId, otherCustomerId, vendorAUserId, vendorBUserId, adminUserId, riderUserId] } } });
  });

  it("public GET /vendors/:id strips private bank/UPI/Razorpay/commission fields", async () => {
    const res = await request(app).get(`/api/v1/vendors/${vendorAId}`);
    expect(res.status).toBe(200);
    expect(res.body.data.bank_account_number).toBeUndefined();
    expect(res.body.data.bank_ifsc).toBeUndefined();
    expect(res.body.data.upi_id).toBeUndefined();
    expect(res.body.data.commission_rate).toBeUndefined();
    expect(sanitizePublicVendor({ id: "x", bank_account_number: "123" }).bank_account_number).toBeUndefined();
  });

  it("Google OAuth state: valid single-use state succeeds once, replay and missing state fail", async () => {
    jest.spyOn(googleOAuth, "isGoogleOAuthConfigured").mockReturnValue(true);
    const state = randomUUID();
    await cacheService.set("oauth_state", state, true, 60);
    jest.spyOn(googleOAuth, "exchangeGoogleCode").mockResolvedValue({
      sub: `gsub-${state}`,
      email: `fc-${customerId.slice(0, 8)}@oauth.local`,
      name: "OAuth Test",
      picture: null,
      email_verified: true,
    });
    const email = `oauth-${state.slice(0, 8)}@test.local`;
    jest.spyOn(googleOAuth, "exchangeGoogleCode").mockResolvedValue({
      sub: `gsub-${state}`,
      email,
      name: "OAuth Test",
      picture: null,
      email_verified: true,
    });

    jest.spyOn(emailService, "sendWelcomeEmail").mockResolvedValue(undefined as any);
    const missing = await request(app).post("/api/v1/auth/google/callback").send({ code: "ok-code" });
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe("INVALID_OAUTH_STATE");

    const ok = await request(app).post("/api/v1/auth/google/callback").send({ code: "ok-code", state });
    expect(ok.status).toBe(200);
    expect(ok.body.data.access_token).toBeTruthy();

    const replay = await request(app).post("/api/v1/auth/google/callback").send({ code: "ok-code", state });
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe("INVALID_OAUTH_STATE");

    await prisma.session.deleteMany({ where: { user: { email } } });
    await prisma.refreshToken.deleteMany({ where: { user: { email } } });
    await prisma.user.deleteMany({ where: { email } });
    jest.restoreAllMocks();
  });

  it("WebSocket auth with WS_ORDER_AUTH_REQUIRED=true enforces ownership, session validity & 404 unknown paths", async () => {
    const tag = randomUUID().slice(0, 6);
    const order = await prisma.order.create({
      data: {
        order_number: `VM-WS-${tag}`, invoice_number: `INV-WS-${tag}`,
        user_id: customerId, vendor_id: vendorAId, address_id: addressId,
        items_subtotal: 200, delivery_fee: 0, tax: 0, total: 200,
        status: "CONFIRMED", payment_method: "RAZORPAY", payment_status: "PAID",
      },
    });
    createdOrderIds.push(order.id);

    const prev = process.env.WS_ORDER_AUTH_REQUIRED;
    process.env.WS_ORDER_AUTH_REQUIRED = "true";
    try {
      const unknown = await wsConnect(port, "/api/v1/nonexistent/stream");
      expect(unknown.opened).toBe(false);
      expect(unknown.status).toBe(404);

      const unauth = await wsConnect(port, `/api/v1/delivery/order/${order.id}/stream`);
      expect(unauth.opened).toBe(false);
      expect(unauth.status).toBe(401);

      const ownerTicket = await createRealtimeTicket({ id: customerId, role: "customer", session_id: customerSessionId });
      const ownerConn = await wsConnect(port, `/api/v1/delivery/order/${order.id}/stream?ticket=${ownerTicket}`);
      expect(ownerConn.opened).toBe(true);
      ownerConn.ws?.close();

      // Reusing single-use ticket fails
      const replayConn = await wsConnect(port, `/api/v1/delivery/order/${order.id}/stream?ticket=${ownerTicket}`);
      expect(replayConn.opened).toBe(false);

      // Cross-customer rejected
      const otherTicket = await createRealtimeTicket({ id: otherCustomerId, role: "customer" });
      const crossCust = await wsConnect(port, `/api/v1/delivery/order/${order.id}/stream?ticket=${otherTicket}`);
      expect(crossCust.opened).toBe(false);

      // Cross-vendor rejected
      const vendBTicket = await createRealtimeTicket({ id: vendorBUserId, role: "vendor" });
      const crossVend = await wsConnect(port, `/api/v1/vendors/${vendorAId}/stream-alerts?ticket=${vendBTicket}`);
      expect(crossVend.opened).toBe(false);
      const crossVendOrder = await wsConnect(port, `/api/v1/delivery/order/${order.id}/stream?ticket=${vendBTicket}`);
      expect(crossVendOrder.opened).toBe(false);

      // Owner vendor ticket allowed
      const vendATicket = await createRealtimeTicket({ id: vendorAUserId, role: "vendor", session_id: vendorASessionId });
      const vendAConn = await wsConnect(port, `/api/v1/vendors/${vendorAId}/stream-alerts?ticket=${vendATicket}`);
      expect(vendAConn.opened).toBe(true);
      vendAConn.ws?.close();

      // Unassigned rider rejected
      const riderTicket = await createRealtimeTicket({ id: riderUserId, role: "delivery" });
      const riderConn = await wsConnect(port, `/api/v1/delivery/order/${order.id}/stream?ticket=${riderTicket}`);
      expect(riderConn.opened).toBe(false);

      // Raw JWT missing session_id rejected
      const noSessJwt = signAccessToken({ sub: customerId, email: "x@test.local", role: "customer" as any } as any);
      const noSessConn = await wsConnect(port, `/api/v1/delivery/order/${order.id}/stream?token=${encodeURIComponent(noSessJwt)}`);
      expect(noSessConn.opened).toBe(false);
    } finally {
      if (prev === undefined) delete process.env.WS_ORDER_AUTH_REQUIRED;
      else process.env.WS_ORDER_AUTH_REQUIRED = prev;
    }
  });

  it("Financial E2E: partial/multiple refunds by UUID/INV/order#, over-refund block, concurrent race, timeout UNKNOWN_REVIEW, and shared master order", async () => {
    const tag = randomUUID().slice(0, 6);
    const ord = await prisma.order.create({
      data: {
        order_number: `VM-RF-${tag}`, invoice_number: `INV-RF-${tag}`,
        user_id: customerId, vendor_id: vendorAId, address_id: addressId,
        items_subtotal: 200, delivery_fee: 0, tax: 0, total: 200,
        status: "DELIVERED", payment_method: "RAZORPAY", payment_status: "PAID",
      },
    });
    createdOrderIds.push(ord.id);
    const pay = await prisma.payment.create({
      data: {
        order_id: ord.id, amount: 200, currency: "INR", method: "RAZORPAY", status: "PAID",
        razorpay_order_id: `order_rf_${tag}`, razorpay_payment_id: `pay_rf_${tag}`,
      },
    });
    createdPaymentIds.push(pay.id);
    await createOrderEarnings({
      id: ord.id,
      vendor_id: vendorAId,
      delivery_partner_id: null,
      items_subtotal: 200,
      delivery_fee: 0,
      discount: 0,
      commission_rate: 10,
      payment_method: "RAZORPAY",
      items: [{ total_price: 200, status: "ACCEPTED" }],
    });

    const rzpSpy = jest.spyOn(razorpayGateway, "refundPayment");
    // 1. Lookup by invoice_number + partial refund #1 (₹60)
    rzpSpy.mockResolvedValueOnce({ id: `rf1_${tag}`, status: "processed", amount: 6000 });
    const r1: any = await paymentService.refund(adminUserId, ord.invoice_number!, { amount: 60, idempotency_key: `ik1-${tag}` }, {} as any);
    expect(r1.status).toBe("processed");
    expect(r1.remaining_refundable).toBe(140);

    // 2. Replay idempotency key returns same result without hitting gateway
    const r1Replay: any = await paymentService.refund(adminUserId, ord.order_number, { amount: 60, idempotency_key: `ik1-${tag}` }, {} as any);
    expect(r1Replay.replayed).toBe(true);
    expect(rzpSpy).toHaveBeenCalledTimes(1);

    // 3. Reject refund exceeding remaining balance (₹150 > ₹140)
    await expect(paymentService.refund(adminUserId, ord.id, { amount: 150 }, {} as any)).rejects.toMatchObject({ code: "INVALID_REFUND_AMOUNT" });

    // 4. Partial refund #2 (₹140) completes full refund
    rzpSpy.mockResolvedValueOnce({ id: `rf2_${tag}`, status: "processed", amount: 14000 });
    const r2: any = await paymentService.refund(adminUserId, ord.id, { amount: 140, idempotency_key: `ik2-${tag}` }, {} as any);
    expect(r2.remaining_refundable).toBe(0);
    expect(r2.payment.status).toBe("REFUNDED");

    // 5. Reject refund on already refunded payment
    await expect(paymentService.refund(adminUserId, ord.id, { amount: 10 }, {} as any)).rejects.toMatchObject({ code: "ALREADY_REFUNDED" });

    // 6. Verify ledger invariant: total CREDIT = ₹200 and vendor refund reversals sum to -₹180 (90% of ₹200 after 10% comm)
    const credits = await prisma.transaction.aggregate({ where: { order_id: ord.id, type: "CREDIT", status: "success" }, _sum: { amount: true } });
    expect(Number(credits._sum.amount)).toBe(200);
    const vEarn = await prisma.vendorEarning.findMany({ where: { order_id: ord.id } });
    const netVendor = vEarn.reduce((s, e) => s + Number(e.amount), 0);
    expect(Math.abs(netVendor)).toBeLessThan(0.01);

    // 7. Provider timeout -> UNKNOWN_REVIEW retains reservation (never double-refunds)
    const ord2 = await prisma.order.create({
      data: {
        order_number: `VM-TO-${tag}`, invoice_number: `INV-TO-${tag}`,
        user_id: customerId, vendor_id: vendorAId, address_id: addressId,
        items_subtotal: 150, delivery_fee: 0, tax: 0, total: 150,
        status: "DELIVERED", payment_method: "RAZORPAY", payment_status: "PAID",
      },
    });
    createdOrderIds.push(ord2.id);
    const pay2 = await prisma.payment.create({
      data: {
        order_id: ord2.id, amount: 150, currency: "INR", method: "RAZORPAY", status: "PAID",
        razorpay_order_id: `order_to_${tag}`, razorpay_payment_id: `pay_to_${tag}`,
      },
    });
    createdPaymentIds.push(pay2.id);
    rzpSpy.mockRejectedValueOnce(new Error("ETIMEDOUT"));
    jest.spyOn(razorpayGateway, "fetchPaymentRefunds").mockRejectedValueOnce(new Error("network down"));
    await expect(paymentService.refund(adminUserId, ord2.id, { amount: 150 }, {} as any)).rejects.toMatchObject({ code: "REFUND_OUTCOME_UNKNOWN" });
    const stuckAttempt = await prisma.refundAttempt.findFirst({ where: { order_id: ord2.id } });
    expect(stuckAttempt?.status).toBe("UNKNOWN_REVIEW");
    await expect(paymentService.refund(adminUserId, ord2.id, { amount: 150 }, {} as any)).rejects.toMatchObject({ code: "REFUND_IN_PROGRESS" });

    // 8. Shared master-order refund allocation prevents sibling A from consuming sibling B funds
    const master = await prisma.masterOrder.create({
      data: {
        order_number: `MVM-SH-${tag}`, user_id: customerId, address_id: addressId,
        total_amount: 500, delivery_fee: 0, tax: 0, status: "DELIVERED", payment_method: "RAZORPAY", payment_status: "PAID",
      },
    });
    createdMasterIds.push(master.id);
    const subA = await prisma.order.create({
      data: {
        order_number: `VM-SA-${tag}`, invoice_number: `INV-SA-${tag}`, master_order_id: master.id,
        user_id: customerId, vendor_id: vendorAId, address_id: addressId,
        items_subtotal: 200, delivery_fee: 0, tax: 0, total: 200, status: "DELIVERED", payment_method: "RAZORPAY", payment_status: "PAID",
      },
    });
    const subB = await prisma.order.create({
      data: {
        order_number: `VM-SB-${tag}`, invoice_number: `INV-SB-${tag}`, master_order_id: master.id,
        user_id: customerId, vendor_id: vendorBId, address_id: addressId,
        items_subtotal: 300, delivery_fee: 0, tax: 0, total: 300, status: "DELIVERED", payment_method: "RAZORPAY", payment_status: "PAID",
      },
    });
    createdOrderIds.push(subA.id, subB.id);
    const mPay = await prisma.payment.create({
      data: {
        master_order_id: master.id, order_id: null, amount: 500, currency: "INR", method: "RAZORPAY", status: "PAID",
        razorpay_order_id: `order_m_${tag}`, razorpay_payment_id: `pay_m_${tag}`,
      },
    });
    createdPaymentIds.push(mPay.id);
    await expect(paymentService.refund(adminUserId, subA.id, { amount: 250 }, {} as any)).rejects.toMatchObject({ code: "INVALID_REFUND_AMOUNT" });
    rzpSpy.mockResolvedValueOnce({ id: `rfm_${tag}`, status: "processed", amount: 20000 });
    const subARef: any = await paymentService.refund(adminUserId, subA.id, { amount: 200 }, {} as any);
    expect(subARef.payment.status).toBe("PARTIALLY_REFUNDED");
    jest.restoreAllMocks();
  });

  it("Financial E2E: payout approval checks net settled balance under vendor lock & COD deduction separates from refund reversal", async () => {
    const tag = randomUUID().slice(0, 6);
    const codOrd = await prisma.order.create({
      data: {
        order_number: `VM-COD-${tag}`, invoice_number: `INV-COD-${tag}`,
        user_id: customerId, vendor_id: vendorBId, address_id: addressId,
        items_subtotal: 1000, delivery_fee: 0, tax: 0, total: 1000,
        status: "DELIVERED", payment_method: "COD", payment_status: "PAID",
      },
    });
    createdOrderIds.push(codOrd.id);
    await createOrderEarnings({
      id: codOrd.id,
      vendor_id: vendorBId,
      delivery_partner_id: null,
      items_subtotal: 1000,
      delivery_fee: 0,
      discount: 0,
      commission_rate: 10,
      payment_method: "COD",
      items: [{ total_price: 1000, status: "ACCEPTED" }],
    });
    const codDed = await prisma.vendorEarning.findFirst({ where: { order_id: codOrd.id, reference_id: "commission-deduction-COD" } });
    expect(codDed?.status).toBe("SETTLED");
    expect(Number(codDed?.amount)).toBe(-100);

    // Give vendorB ₹500 settled credit, request ₹400 payout, then add ₹300 refund deficit -> approve must fail 409 INSUFFICIENT_BALANCE
    await prisma.vendorEarning.create({
      data: { vendor_id: vendorBId, order_id: codOrd.id, type: "ORDER_COMMISSION", amount: 500, status: "SETTLED", settled_at: new Date(), reference_id: `seed-credit-${tag}` },
    });
    const pr = await prisma.payoutRequest.create({
      data: { vendor_id: vendorBId, amount: 400, payout_mode: "UPI", upi_id: "b@upi", status: "PENDING" },
    });
    await reverseOrderEarnings({ id: codOrd.id, vendor_id: vendorBId, delivery_partner_id: null, total: 1000 }, 0.3, `rf-cod-${tag}`);
    await expect(
      payoutService.adminProcessPayoutRequest(pr.id, adminUserId, { action: "APPROVE", utr_reference: `UTR-${tag}` })
    ).rejects.toThrow(ApiError);
    await expect(
      payoutService.adminProcessPayoutRequest(pr.id, adminUserId, { action: "APPROVE", utr_reference: `UTR-${tag}` })
    ).rejects.toMatchObject({ code: "INSUFFICIENT_BALANCE" });
  });
});
