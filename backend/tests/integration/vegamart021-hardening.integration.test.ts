import jwt from "jsonwebtoken";
import request from "supertest";
import { randomUUID } from "crypto";

import app from "../../src/app";
import prisma from "../../src/database/prisma";
import { env } from "../../src/config";
import * as paymentRepo from "../../src/repositories/payment.repository";
import * as orderRepo from "../../src/repositories/order.repository";

describe("VEGAMART-021 real Postgres hardening & concurrency checks", () => {
  beforeAll(() => {
    const dbUrl = new URL(process.env.DATABASE_URL || "");
    if (!["localhost", "127.0.0.1"].includes(dbUrl.hostname) || !dbUrl.pathname.endsWith("_test")) {
      throw new Error(`Refusing to run integration tests against non-disposable DB: ${dbUrl.hostname}${dbUrl.pathname}`);
    }
  });

  it("F-04: rejects proxied /api/v1/system/maintenance/on when MAINTENANCE_TOGGLE_TOKEN is unset", async () => {
    const prev = process.env.MAINTENANCE_TOGGLE_TOKEN;
    delete process.env.MAINTENANCE_TOGGLE_TOKEN;
    try {
      const res = await request(app)
        .get("/api/v1/system/maintenance/on")
        .set("X-Forwarded-For", "203.0.113.42");
      expect(res.status).toBe(403);
    } finally {
      if (prev !== undefined) process.env.MAINTENANCE_TOGGLE_TOKEN = prev;
    }
  });

  it("F-08: rejects real-user access token missing session_id on protected route", async () => {
    const forged = jwt.sign(
      { sub: randomUUID(), email: "forged@example.com", role: "admin", type: "access" },
      env.JWT_ACCESS_SECRET,
      { expiresIn: "15m", issuer: env.JWT_ISSUER, audience: env.JWT_AUDIENCE }
    );
    const res = await request(app)
      .get("/api/v1/admin/dashboard")
      .set("Authorization", `Bearer ${forged}`);
    expect(res.status).toBe(401);
  });

  it("R-01: findByIdentifier safely handles non-UUID / malformed invoice strings without Prisma P2023", async () => {
    const result = await orderRepo.findByIdentifier("INV-NONEXISTENT-XYZ-021");
    expect(result.order).toBeNull();
    expect(result.matchType).toBeNull();
  });

  it("F-15 & R-05: checkout_sessions and refund_attempts enforce unique keys cleanly in Postgres", async () => {
    const rzpOrderId = `order_021_${randomUUID().slice(0, 12)}`;
    const session = await prisma.checkoutSession.create({
      data: {
        user_id: randomUUID(),
        razorpay_order_id: rzpOrderId,
        expected_amount_paise: 50000,
        currency: "INR",
        payment_type: "FULL",
        checkout_payload: { items: [] },
        status: "CREATED",
        expires_at: new Date(Date.now() + 3600 * 1000),
      },
    });
    const idemKey = `idem_021_${randomUUID()}`;
    const attempt = await prisma.refundAttempt.create({
      data: {
        payment_id: randomUUID(),
        order_id: randomUUID(),
        idempotency_key: idemKey,
        request_fingerprint: "abc123",
        amount_paise: 10000,
        currency: "INR",
        status: "RESERVED",
      },
    });
    try {
      await expect(
        prisma.checkoutSession.create({
          data: {
            user_id: randomUUID(),
            razorpay_order_id: rzpOrderId,
            expected_amount_paise: 50000,
            currency: "INR",
            payment_type: "FULL",
            checkout_payload: { items: [] },
            status: "CREATED",
            expires_at: new Date(Date.now() + 3600 * 1000),
          },
        })
      ).rejects.toThrow();

      await expect(
        prisma.refundAttempt.create({
          data: {
            payment_id: randomUUID(),
            order_id: randomUUID(),
            idempotency_key: idemKey,
            request_fingerprint: "def456",
            amount_paise: 10000,
            currency: "INR",
            status: "RESERVED",
          },
        })
      ).rejects.toThrow();
    } finally {
      await prisma.refundAttempt.deleteMany({ where: { id: attempt.id } });
      await prisma.checkoutSession.deleteMany({ where: { id: session.id } });
    }
  });

  it("R-05 concurrency: two parallel claimRefund calls on one real PAID payment yield exactly one winner", async () => {
    const payment = await prisma.payment.create({
      data: {
        amount: 250,
        method: "RAZORPAY",
        status: "PAID",
        razorpay_order_id: `order_conc_${randomUUID().slice(0, 10)}`,
        razorpay_payment_id: `pay_conc_${randomUUID().slice(0, 10)}`,
      },
    });
    try {
      const [c1, c2] = await Promise.all([
        paymentRepo.claimRefund(payment.id),
        paymentRepo.claimRefund(payment.id),
      ]);
      expect(c1 + c2).toBe(1);
    } finally {
      await prisma.payment.deleteMany({ where: { id: payment.id } });
    }
  });
});
