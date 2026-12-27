import { randomUUID, createHmac } from "crypto";
import request from "supertest";

import app from "../../src/app";
import prisma from "../../src/database/prisma";
import { cacheService } from "../../src/database/cache";
import { env } from "../../src/config";
import { razorpayGateway } from "../../src/payments/razorpay.gateway";
import { paymentService } from "../../src/services/payment.service";
import { createOrderEarnings } from "../../src/services/earning.service";
import { hashPassword } from "../../src/utils/password";
import { signAccessToken } from "../../src/services/token.service";
import * as notificationRepo from "../../src/repositories/notification.repository";

describe("VEGAMART-023 financial recovery, refund webhooks, reconciliation & cache privacy", () => {
  const prevWebhookSecret = env.RAZORPAY_WEBHOOK_SECRET;
  let customerId = "";
  let vendorUserId = "";
  let vendorId = "";
  let adminId = "";
  let adminSessionId = "";
  let categoryId = "";
  let addressId = "";
  let adminToken = "";
  const orderIds: string[] = [];
  const paymentIds: string[] = [];
  const announcementIds: string[] = [];
  const notifIds: string[] = [];

  function signWebhook(body: string): string {
    return createHmac("sha256", env.RAZORPAY_WEBHOOK_SECRET).update(body).digest("hex");
  }

  beforeAll(async () => {
    const dbUrl = new URL(process.env.DATABASE_URL || "");
    if (!["localhost", "127.0.0.1"].includes(dbUrl.hostname) || !dbUrl.pathname.endsWith("_test")) {
      throw new Error(`Refusing non-disposable DB: ${dbUrl.hostname}${dbUrl.pathname}`);
    }
    env.RAZORPAY_WEBHOOK_SECRET = "test_webhook_secret_023";
    const tag = randomUUID().slice(0, 8);
    const pw = await hashPassword("TestPass@123");

    const rCust = await prisma.role.upsert({ where: { slug: "customer" }, update: {}, create: { name: "Customer", slug: "customer" } });
    const rVend = await prisma.role.upsert({ where: { slug: "vendor" }, update: {}, create: { name: "Vendor", slug: "vendor" } });
    const rSuper = await prisma.role.upsert({ where: { slug: "super_admin" }, update: {}, create: { name: "Super Admin", slug: "super_admin" } });
    const refundPerm = await prisma.permission.upsert({
      where: { slug: "payments:refund" },
      update: {},
      create: { name: "Process Refunds", slug: "payments:refund", group: "payments" },
    });
    await prisma.rolePermission.upsert({
      where: { role_id_permission_id: { role_id: rSuper.id, permission_id: refundPerm.id } },
      update: {},
      create: { role_id: rSuper.id, permission_id: refundPerm.id },
    });

    const cust = await prisma.user.create({ data: { name: "C23", email: `c23-${tag}@test.local`, password_hash: pw, role_id: rCust.id, status: "ACTIVE", is_verified: true } });
    const vu = await prisma.user.create({ data: { name: "V23", email: `v23-${tag}@test.local`, password_hash: pw, role_id: rVend.id, status: "ACTIVE", is_verified: true } });
    const adm = await prisma.user.create({ data: { name: "A23", email: `a23-${tag}@test.local`, password_hash: pw, role_id: rSuper.id, status: "ACTIVE", is_verified: true } });

    customerId = cust.id;
    vendorUserId = vu.id;
    adminId = adm.id;

    const sess = await prisma.session.create({ data: { user_id: adminId, expires_at: new Date(Date.now() + 3600_000) } });
    adminSessionId = sess.id;
    adminToken = signAccessToken({ sub: adminId, email: adm.email, role: "super_admin", session_id: adminSessionId });

    const cat = await prisma.category.create({ data: { name: `Cat23-${tag}`, slug: `cat23-${tag}` } });
    categoryId = cat.id;

    const vp = await prisma.vendorProfile.create({
      data: {
        user_id: vendorUserId,
        business_name: `Privacy Store ${tag}`,
        slug: `privacy-store-${tag}`,
        category_id: cat.id,
        address: "123 Market St",
        city: "Raipur",
        state: "CG",
        pincode: "492001",
        status: "APPROVED",
        is_open: true,
        bank_account_number: "112233445566",
        bank_ifsc: "SBIN0009999",
        bank_account_holder_name: "Private Holder",
        bank_name: "SBI",
        upi_id: "private@upi",
        razorpay_account_id: "acc_private_023",
        commission_rate: 10,
      },
    });
    vendorId = vp.id;

    const addr = await prisma.address.create({
      data: { user_id: customerId, label: "Home", full_address: "456 Test Ln", city: "Raipur", state: "CG", pincode: "492001" },
    });
    addressId = addr.id;
  });

  afterAll(async () => {
    env.RAZORPAY_WEBHOOK_SECRET = prevWebhookSecret;
    jest.restoreAllMocks();
    await prisma.refundAttempt.deleteMany({ where: { order_id: { in: orderIds } } });
    await prisma.transaction.deleteMany({ where: { order_id: { in: orderIds } } });
    await prisma.vendorEarning.deleteMany({ where: { vendor_id: vendorId } });
    await prisma.payment.deleteMany({ where: { id: { in: paymentIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.announcement.deleteMany({ where: { id: { in: announcementIds } } });
    await prisma.notification.deleteMany({ where: { id: { in: notifIds } } });
    await prisma.address.deleteMany({ where: { id: addressId } });
    await prisma.vendorProfile.deleteMany({ where: { id: vendorId } });
    await prisma.category.deleteMany({ where: { id: categoryId } });
    await prisma.session.deleteMany({ where: { id: adminSessionId } });
    await prisma.user.deleteMany({ where: { id: { in: [customerId, vendorUserId, adminId] } } });
  });

  it("Phase 6: stale pre-ee25a7f Redis cache payload with bank/UPI fields is STILL sanitized on cache HIT", async () => {
    const poisoned = {
      id: vendorId,
      business_name: "Cached Store",
      slug: "cached-store",
      status: "APPROVED",
      bank_account_number: "999988887777",
      bank_ifsc: "ICIC0001234",
      upi_id: "leaked@upi",
      razorpay_account_id: "acc_leaked",
      commission_rate: 12,
      rejection_reason: "internal note",
    };
    await cacheService.set("vendor", `detail:${vendorId}`, poisoned, 60);

    const res = await request(app).get(`/api/v1/vendors/${vendorId}`);
    expect(res.status).toBe(200);
    expect(res.body.data.bank_account_number).toBeUndefined();
    expect(res.body.data.bank_ifsc).toBeUndefined();
    expect(res.body.data.upi_id).toBeUndefined();
    expect(res.body.data.razorpay_account_id).toBeUndefined();
    expect(res.body.data.commission_rate).toBeUndefined();
    expect(res.body.data.rejection_reason).toBeUndefined();
    await cacheService.delete("vendor", `detail:${vendorId}`);
  });

  it("Phase 5: refund.processed webhook settles GATEWAY_PENDING attempt exactly once and ignores replay", async () => {
    const tag = randomUUID().slice(0, 6);
    const ord = await prisma.order.create({
      data: {
        order_number: `VM-WH-${tag}`,
        invoice_number: `INV-WH-${tag}`,
        user_id: customerId,
        vendor_id: vendorId,
        address_id: addressId,
        items_subtotal: 300,
        delivery_fee: 0,
        tax: 0,
        total: 300,
        status: "DELIVERED",
        payment_method: "RAZORPAY",
        payment_status: "PAID",
      },
    });
    orderIds.push(ord.id);
    const pay = await prisma.payment.create({
      data: {
        order_id: ord.id,
        amount: 300,
        currency: "INR",
        method: "RAZORPAY",
        status: "PAID",
        razorpay_order_id: `order_wh_${tag}`,
        razorpay_payment_id: `pay_wh_${tag}`,
        refund_status: "pending",
      },
    });
    paymentIds.push(pay.id);
    await createOrderEarnings({
      id: ord.id,
      vendor_id: vendorId,
      delivery_partner_id: null,
      items_subtotal: 300,
      delivery_fee: 0,
      discount: 0,
      commission_rate: 10,
      payment_method: "RAZORPAY",
      items: [{ total_price: 300, status: "ACCEPTED" }],
    });

    const attempt = await prisma.refundAttempt.create({
      data: {
        payment_id: pay.id,
        order_id: ord.id,
        idempotency_key: `ik_wh_${tag}`,
        request_fingerprint: `fp_wh_${tag}`,
        amount_paise: 15000,
        currency: "INR",
        status: "GATEWAY_PENDING",
        razorpay_refund_id: `rf_wh_${tag}`,
        actor_id: adminId,
      },
    });

    const body = JSON.stringify({
      event: "refund.processed",
      payload: {
        refund: {
          entity: {
            id: `rf_wh_${tag}`,
            payment_id: `pay_wh_${tag}`,
            amount: 15000,
            status: "processed",
          },
        },
      },
    });
    const sig = signWebhook(body);

    const w1 = await request(app)
      .post("/api/v1/payments/webhook")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", sig)
      .send(body);
    expect(w1.status).toBe(200);

    // Replay must NOT double-credit or double-reverse
    const w2 = await request(app)
      .post("/api/v1/payments/webhook")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", sig)
      .send(body);
    expect(w2.status).toBe(200);

    const freshAtt = await prisma.refundAttempt.findUnique({ where: { id: attempt.id } });
    expect(freshAtt?.status).toBe("PROCESSED");
    const freshPay = await prisma.payment.findUnique({ where: { id: pay.id } });
    expect(freshPay?.status).toBe("PARTIALLY_REFUNDED");
    expect(Number(freshPay?.refund_amount)).toBe(150);

    const creditCount = await prisma.transaction.count({ where: { payment_id: pay.id, type: "CREDIT" } });
    expect(creditCount).toBe(1);

    const lookup = await request(app)
      .get(`/api/v1/admin/refunds/lookup?q=${encodeURIComponent(ord.invoice_number!)}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(lookup.status).toBe(200);
    expect(lookup.body.data.refund_attempts).toHaveLength(1);
    expect(lookup.body.data.payment.remaining_refundable).toBe(150);
  });

  it("Phase 5: admin reconcile endpoint resolves UNKNOWN_REVIEW -> FAILED_DEFINITIVE and releases lock", async () => {
    const tag = randomUUID().slice(0, 6);
    const ord = await prisma.order.create({
      data: {
        order_number: `VM-REC-${tag}`,
        invoice_number: `INV-REC-${tag}`,
        user_id: customerId,
        vendor_id: vendorId,
        address_id: addressId,
        items_subtotal: 120,
        delivery_fee: 0,
        tax: 0,
        total: 120,
        status: "DELIVERED",
        payment_method: "RAZORPAY",
        payment_status: "PAID",
      },
    });
    orderIds.push(ord.id);
    const pay = await prisma.payment.create({
      data: {
        order_id: ord.id,
        amount: 120,
        currency: "INR",
        method: "RAZORPAY",
        status: "PAID",
        razorpay_order_id: `order_rec_${tag}`,
        razorpay_payment_id: `pay_rec_${tag}`,
        refund_status: "INITIATED",
      },
    });
    paymentIds.push(pay.id);
    const att = await prisma.refundAttempt.create({
      data: {
        payment_id: pay.id,
        order_id: ord.id,
        idempotency_key: `ik_rec_${tag}`,
        request_fingerprint: `fp_rec_${tag}`,
        amount_paise: 12000,
        currency: "INR",
        status: "UNKNOWN_REVIEW",
        actor_id: adminId,
      },
    });

    const listRes = await request(app)
      .get("/api/v1/admin/refunds/attempts?status=active")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.some((a: any) => a.id === att.id)).toBe(true);

    const receipt = `rf_${att.id.replace(/-/g, "").slice(0, 36)}`;
    jest.spyOn(razorpayGateway, "fetchPaymentRefunds").mockResolvedValueOnce({
      entity: "collection",
      count: 1,
      items: [{ id: `rf_fail_${tag}`, status: "failed", receipt, amount: 12000 }],
    });

    const recRes = await request(app)
      .post(`/api/v1/admin/refunds/attempts/${att.id}/reconcile`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(recRes.status).toBe(200);
    expect(recRes.body.data.status).toBe("FAILED_DEFINITIVE");

    const freshPay = await prisma.payment.findUnique({ where: { id: pay.id } });
    expect(freshPay?.refund_status).toBeNull();
    expect(freshPay?.status).toBe("PAID");
    expect(Number(freshPay?.refund_amount ?? 0)).toBe(0);
  });

  it("Phase 5: refund.created stays pending (no credit) and refund.failed releases lock cleanly", async () => {
    const tag = randomUUID().slice(0, 6);
    const ord = await prisma.order.create({
      data: {
        order_number: `VM-RF-${tag}`,
        invoice_number: `INV-RF-${tag}`,
        user_id: customerId,
        vendor_id: vendorId,
        address_id: addressId,
        items_subtotal: 180,
        delivery_fee: 0,
        tax: 0,
        total: 180,
        status: "DELIVERED",
        payment_method: "RAZORPAY",
        payment_status: "PAID",
      },
    });
    orderIds.push(ord.id);
    const pay = await prisma.payment.create({
      data: {
        order_id: ord.id,
        amount: 180,
        currency: "INR",
        method: "RAZORPAY",
        status: "PAID",
        razorpay_order_id: `order_rf_${tag}`,
        razorpay_payment_id: `pay_rf_${tag}`,
        refund_status: "INITIATED",
      },
    });
    paymentIds.push(pay.id);
    const att = await prisma.refundAttempt.create({
      data: {
        payment_id: pay.id,
        order_id: ord.id,
        idempotency_key: `ik_rf_${tag}`,
        request_fingerprint: `fp_rf_${tag}`,
        amount_paise: 18000,
        currency: "INR",
        status: "RESERVED",
        actor_id: adminId,
      },
    });
    const receipt = `rf_${att.id.replace(/-/g, "").slice(0, 36)}`;

    const createdBody = JSON.stringify({
      event: "refund.created",
      payload: {
        refund: { entity: { id: `rf_cr_${tag}`, payment_id: `pay_rf_${tag}`, receipt, amount: 18000, status: "pending" } },
      },
    });
    const cr = await request(app)
      .post("/api/v1/payments/webhook")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", signWebhook(createdBody))
      .send(createdBody);
    expect(cr.status).toBe(200);

    const midAtt = await prisma.refundAttempt.findUnique({ where: { id: att.id } });
    expect(midAtt?.status).toBe("GATEWAY_PENDING");
    expect(midAtt?.razorpay_refund_id).toBe(`rf_cr_${tag}`);
    expect(await prisma.transaction.count({ where: { payment_id: pay.id, type: "CREDIT" } })).toBe(0);

    const failedBody = JSON.stringify({
      event: "refund.failed",
      payload: {
        refund: { entity: { id: `rf_cr_${tag}`, payment_id: `pay_rf_${tag}`, receipt, amount: 18000, status: "failed" } },
      },
    });
    const fl = await request(app)
      .post("/api/v1/payments/webhook")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", signWebhook(failedBody))
      .send(failedBody);
    expect(fl.status).toBe(200);

    const endAtt = await prisma.refundAttempt.findUnique({ where: { id: att.id } });
    expect(endAtt?.status).toBe("FAILED_DEFINITIVE");
    const endPay = await prisma.payment.findUnique({ where: { id: pay.id } });
    expect(endPay?.refund_status).toBeNull();
    expect(endPay?.status).toBe("PAID");
    expect(await prisma.transaction.count({ where: { payment_id: pay.id, type: "CREDIT" } })).toBe(0);
  });

  it("Phase 5: admin reconcile resolves UNKNOWN_REVIEW -> PROCESSED and credits wallet exactly once", async () => {
    const tag = randomUUID().slice(0, 6);
    const ord = await prisma.order.create({
      data: {
        order_number: `VM-RP-${tag}`,
        invoice_number: `INV-RP-${tag}`,
        user_id: customerId,
        vendor_id: vendorId,
        address_id: addressId,
        items_subtotal: 250,
        delivery_fee: 0,
        tax: 0,
        total: 250,
        status: "DELIVERED",
        payment_method: "RAZORPAY",
        payment_status: "PAID",
      },
    });
    orderIds.push(ord.id);
    const pay = await prisma.payment.create({
      data: {
        order_id: ord.id,
        amount: 250,
        currency: "INR",
        method: "RAZORPAY",
        status: "PAID",
        razorpay_order_id: `order_rp_${tag}`,
        razorpay_payment_id: `pay_rp_${tag}`,
        refund_status: "INITIATED",
      },
    });
    paymentIds.push(pay.id);
    const att = await prisma.refundAttempt.create({
      data: {
        payment_id: pay.id,
        order_id: ord.id,
        idempotency_key: `ik_rp_${tag}`,
        request_fingerprint: `fp_rp_${tag}`,
        amount_paise: 25000,
        currency: "INR",
        status: "UNKNOWN_REVIEW",
        actor_id: adminId,
      },
    });
    const receipt = `rf_${att.id.replace(/-/g, "").slice(0, 36)}`;
    const spyCreate = jest.spyOn(razorpayGateway, "refundPayment");
    jest.spyOn(razorpayGateway, "fetchPaymentRefunds").mockResolvedValueOnce({
      entity: "collection",
      count: 1,
      items: [{ id: `rf_ok_${tag}`, status: "processed", receipt, amount: 25000 }],
    });

    const rec = await request(app)
      .post(`/api/v1/admin/refunds/attempts/${att.id}/reconcile`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(rec.status).toBe(200);
    expect(rec.body.data.status).toBe("PROCESSED");
    expect(spyCreate).not.toHaveBeenCalled();

    const again = await request(app)
      .post(`/api/v1/admin/refunds/attempts/${att.id}/reconcile`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(again.status).toBe(200);
    expect(again.body.data.updated).toBe(false);

    const freshPay = await prisma.payment.findUnique({ where: { id: pay.id } });
    expect(freshPay?.status).toBe("REFUNDED");
    expect(Number(freshPay?.refund_amount)).toBe(250);
    expect(await prisma.transaction.count({ where: { payment_id: pay.id, type: "CREDIT" } })).toBe(1);
  });

  it("Phase 7: notification pagination merges announcements without repeating page 1 on page 2", async () => {
    const tag = randomUUID().slice(0, 6);
    const ann = await prisma.announcement.create({
      data: { title: `Ann-${tag}`, body: "Body", audience: "all", is_active: true, published_at: new Date() },
    });
    announcementIds.push(ann.id);
    for (let i = 0; i < 3; i++) {
      const n = await prisma.notification.create({
        data: {
          user_id: customerId,
          type: "ORDER",
          channel: "IN_APP",
          title: `Notif-${tag}-${i}`,
          body: "Msg",
          created_at: new Date(Date.now() - (i + 1) * 60_000),
        },
      });
      notifIds.push(n.id);
    }

    const p1 = await notificationRepo.listByUser(customerId, 0, 2, undefined, "customer");
    const p2 = await notificationRepo.listByUser(customerId, 2, 2, undefined, "customer");
    const p1Ids = p1.rows.map((r: any) => r.id);
    const p2Ids = p2.rows.map((r: any) => r.id);
    expect(p1Ids).toHaveLength(2);
    expect(p2Ids.length).toBeGreaterThanOrEqual(1);
    expect(p2Ids.some((id: string) => p1Ids.includes(id))).toBe(false);
    expect(await paymentService.listRefundAttempts({ status: "FAILED_DEFINITIVE", limit: 10 })).toBeDefined();
  });
});
