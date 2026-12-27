import type { Request } from "express";
import { createHash, randomUUID } from "crypto";

import { env } from "../config";
import { AUDIT_ACTIONS } from "../constants/auth";
import { auditService } from "./audit.service";
import { notificationService } from "./notification.service";
import { realtime } from "../realtime/realtime";
import { cacheService } from "../database/cache";
import prisma from "../database/prisma";
import * as paymentRepo from "../repositories/payment.repository";
import * as orderRepo from "../repositories/order.repository";
import * as settingsRepo from "../repositories/settings.repository";
import { SETTING_KEYS } from "../constants/settings";
import { findById as findOrderById, findMasterOrderById, updateMasterOrderStatus } from "../repositories/order.repository";
import { MasterOrderStatus } from "@prisma/client";
import { razorpayGateway } from "../payments/razorpay.gateway";
import { subscriptionPaymentService } from "./subscription-payment.service";
import { reverseOrderEarnings } from "./earning.service";
import { payoutService } from "./payout.service";
import { checkoutService } from "./checkout.service";
import log from "../config/logger";
import type { InitiateCheckoutPaymentBody } from "../validators/payment.validators";
import { ApiError, NotFoundError } from "../utils/ApiError";
import { HttpStatus } from "../utils/httpStatus";

// Only truly captured payments may fulfill orders (VEGAMART-021 F-17).
// Merely `authorized` payments remain pending capture until Razorpay confirms capture.
const ACCEPTABLE_PAYMENT_STATUSES = new Set(["captured"]);
const UPI_VPA_REGEX = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z0-9._-]{2,64}$/;
const RETRYABLE_ORDER_STATUSES = new Set(["PENDING", "FAILED"]);
const TERMINAL_PAYMENT_STATUSES = new Set(["PAID", "REFUNDED", "PARTIALLY_REFUNDED"]);

function isRealGatewayPaymentId(id: unknown): id is string {
  return typeof id === "string" && /^pay_[A-Za-z0-9]+$/.test(id);
}

function matchesCapturedAmountAndCurrency(
  entity: CapturedPaymentEntity | undefined | null,
  expectedPaise: number,
  expectedCurrency = "INR",
): boolean {
  if (!entity || !isRealGatewayPaymentId(entity.id)) return false;
  if (entity.status !== "captured") return false;
  if (typeof entity.amount !== "number" || !Number.isFinite(entity.amount)) return false;
  if (entity.amount !== expectedPaise) return false;
  if (entity.currency !== expectedCurrency) return false;
  return true;
}

function isDefinitiveGatewayRejection(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { statusCode?: number; code?: string };
  if (e.code === "PAYMENT_GATEWAY_ERROR" && typeof e.statusCode === "number") {
    return e.statusCode >= 400 && e.statusCode < 500 && e.statusCode !== 408 && e.statusCode !== 429;
  }
  return false;
}

function buildRefundFingerprint(parts: {
  paymentId: string;
  orderId: string;
  amountPaise: number;
  reason: string;
}): string {
  return createHash("sha256")
    .update(`${parts.paymentId}|${parts.orderId}|${parts.amountPaise}|${parts.reason}`)
    .digest("hex");
}

function formatRefundReplayResponse(attempt: any, order: any, payment: any) {
  const isProcessed = attempt.status === "PROCESSED";
  const isPending = attempt.status === "GATEWAY_PENDING";
  const paidPaise = Math.round(payment.amount.toNumber() * 100);
  const refundedPaise = Math.round((payment.refund_amount?.toNumber() ?? 0) * 100);
  return {
    refund_id: attempt.razorpay_refund_id ?? null,
    amount: attempt.amount_paise / 100,
    status: isProcessed ? "processed" : isPending ? "pending" : attempt.status,
    pending_confirmation: isPending,
    replayed: true,
    order_id: order.id,
    order_number: order.order_number,
    remaining_refundable: Math.max(0, paidPaise - refundedPaise) / 100,
    payment,
  };
}

function isAdminUser(user?: Request["user"]): boolean {
  const role = (user?.role || "").toLowerCase();
  return role === "admin" || role === "super_admin";
}

interface CapturedPaymentEntity {
  id?: string;
  order_id?: string;
  status?: string;
  amount?: number;
  currency?: string;
}

function expectedAmountPaise(amount: number): number {
  return Math.round(amount * 100);
}

/**
 * Verifies that a captured payment entity from Razorpay matches the persisted
 * order: it belongs to the expected razorpay order, has an acceptable status,
 * and the captured amount + currency equal the expected payment amount.
 * The expected amount is derived from the persisted payment, never from the
 * frontend or from a client-supplied value.
 */
function assertCapturedPayment(
  entity: CapturedPaymentEntity,
  payment: { razorpay_order_id: string | null; currency: string; amount: { toNumber: () => number } }
): void {
  if (!entity.id || !entity.order_id || !entity.status || typeof entity.amount !== "number") {
    throw new ApiError(HttpStatus.BAD_REQUEST, "Payment verification failed: incomplete gateway data.", {
      code: "PAYMENT_VERIFICATION_FAILED",
    });
  }
  if (payment.razorpay_order_id && entity.order_id !== payment.razorpay_order_id) {
    throw new ApiError(HttpStatus.BAD_REQUEST, "Payment does not belong to this order.", {
      code: "PAYMENT_ORDER_MISMATCH",
    });
  }
  if (!ACCEPTABLE_PAYMENT_STATUSES.has(entity.status)) {
    throw new ApiError(HttpStatus.BAD_REQUEST, `Payment status is not acceptable (${entity.status}).`, {
      code: "PAYMENT_STATUS_NOT_ACCEPTABLE",
    });
  }
  if (entity.amount !== expectedAmountPaise(payment.amount.toNumber())) {
    throw new ApiError(HttpStatus.BAD_REQUEST, "Captured amount does not match the expected payment amount.", {
      code: "PAYMENT_AMOUNT_MISMATCH",
    });
  }
  if (entity.currency && entity.currency !== (payment.currency || "INR")) {
    throw new ApiError(HttpStatus.BAD_REQUEST, "Payment currency does not match the expected currency.", {
      code: "PAYMENT_CURRENCY_MISMATCH",
    });
  }
}

function isAssignedDeliveryPartner(
  order: { delivery_partner_id?: string | null },
  user?: Request["user"]
): boolean {
  const role = (user?.role || "").toLowerCase();
  if (role !== "delivery" || !order.delivery_partner_id) {
    return false;
  }
  return (
    order.delivery_partner_id === user?.delivery_id ||
    order.delivery_partner_id === user?.id
  );
}

export const paymentService = {
  async verifyPayment(userId: string, input: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }, req: Request) {
    const payment = await paymentRepo.findByRazorpayOrderId(input.razorpay_order_id);
    if (!payment) {
      throw new NotFoundError("Payment not found.");
    }

    let order: any = null;
    let isMaster = false;
    if (payment.master_order_id) {
        order = await prisma.masterOrder.findUnique({ where: { id: payment.master_order_id }, include: { orders: { include: { vendor: true, items: true, customer: true } } } });
        isMaster = true;
    } else if (payment.order_id) {
        order = await prisma.order.findUnique({ where: { id: payment.order_id }, include: { vendor: true, items: true, customer: true } });
    }
    
    if (!order) {
      throw new NotFoundError("Order not found.");
    }
    const isOwner = order.user_id === userId;
    const isAssignedDelivery = isAssignedDeliveryPartner(order, req.user);
    if (!isOwner && !isAssignedDelivery) {
      throw new ApiError(HttpStatus.FORBIDDEN, "You do not own this order.", { code: "FORBIDDEN" });
    }

    if (payment.status === "PAID") {
      return { payment, order };
    }

    const valid = razorpayGateway.verifySignature({
      orderId: input.razorpay_order_id,
      paymentId: input.razorpay_payment_id,
      signature: input.razorpay_signature,
    });
    if (!valid) {
      throw new ApiError(HttpStatus.BAD_REQUEST, "Invalid payment signature.", { code: "INVALID_SIGNATURE" });
    }

    let entity: any;
    try {
      entity = await razorpayGateway.fetchPayment(input.razorpay_payment_id);
    } catch {
      throw new ApiError(HttpStatus.BAD_GATEWAY, "Unable to verify payment with the payment gateway.", {
        code: "PAYMENT_VERIFICATION_FAILED",
      });
    }

    assertCapturedPayment(entity, payment);

    await this.finalizePaymentAsPaid({
      payment,
      razorpayPaymentId: input.razorpay_payment_id,
      razorpaySignature: input.razorpay_signature,
      gatewayResponse: entity,
      source: "verify_payment",
      actorType: "customer",
      actorId: userId,
    });

    const updatedPayment = (await paymentRepo.findByRazorpayOrderId(input.razorpay_order_id)) ?? payment;
    const freshOrder = isMaster
      ? await findMasterOrderById(order.id)
      : await findOrderById(order.id);

    await auditService.record(
      {
        userId,
        action: AUDIT_ACTIONS.PAYMENT_VERIFIED,
        entityType: "payment",
        entityId: payment.id,
        newValues: { razorpay_payment_id: input.razorpay_payment_id, order_id: order.id, amount: payment.amount.toNumber() },
      },
      req
    );

    return { payment: updatedPayment, order: freshOrder ?? order };
  },

  async handleWebhook(body: string, signature: string | undefined, req: Request): Promise<{ handled: string }> {
    if (!signature) {
      throw new ApiError(HttpStatus.UNAUTHORIZED, "Missing webhook signature.", { code: "INVALID_SIGNATURE" });
    }
    const valid = razorpayGateway.verifyWebhookSignature({ body, signature });
    if (!valid) {
      throw new ApiError(HttpStatus.UNAUTHORIZED, "Invalid webhook signature.", { code: "INVALID_SIGNATURE" });
    }

    const payload = JSON.parse(body) as {
      event?: string;
      event_id?: string;
      payload?: {
        payment?: { entity?: Record<string, unknown> };
        order?: { entity?: Record<string, unknown> };
        subscription?: { entity?: Record<string, unknown> };
      };
    };

    const event = payload.event ?? "";
    const paymentEntity = payload.payload?.payment?.entity;
    const subscriptionEntity = payload.payload?.subscription?.entity;

    const SUBSCRIPTION_EVENTS = new Set([
      "subscription.charged",
      "subscription.activated",
      "subscription.completed",
      "subscription.cancelled",
      "subscription.paused",
      "subscription.resumed",
    ]);

    if (SUBSCRIPTION_EVENTS.has(event)) {
      const handled = await subscriptionPaymentService.handleSubscriptionWebhook(event, subscriptionEntity ?? {}, paymentEntity);
      await auditService.record(
        { actorType: "system", action: AUDIT_ACTIONS.PAYMENT_VERIFIED, entityType: "webhook", newValues: { event, subscription: handled } },
        req
      );
      return { handled: event };
    }

    if (event === "payment.failed" && paymentEntity?.subscription_id) {
      await subscriptionPaymentService.markPaymentFailed(
        paymentEntity.subscription_id as string,
        (paymentEntity.error_description as string) ?? null
      );
      await auditService.record(
        { actorType: "system", action: AUDIT_ACTIONS.PAYMENT_VERIFIED, entityType: "webhook", newValues: { event } },
        req
      );
      return { handled: event };
    }

    if (event === "payment.captured" && paymentEntity) {
      const dedupeKey = `${event}:${(paymentEntity.id as string) ?? payload.event_id ?? "unknown"}`;
      const alreadyHandled = await cacheService.get<boolean>("webhook", dedupeKey);
      if (alreadyHandled === true) {
        return { handled: `${event}:replayed` };
      }
      await this.handlePaymentCaptured(paymentEntity as never);
      await cacheService.set("webhook", dedupeKey, true, env.CACHE_TTL_SECONDS_DEFAULT * 60);
    }

    if (event === "payment_link.paid") {
      const plinkEntity = (payload.payload as any)?.payment_link?.entity;
      const rzpOrderId = plinkEntity?.order_id || (paymentEntity as any)?.order_id;
      const notesOrderId = plinkEntity?.notes?.order_id || (paymentEntity as any)?.notes?.order_id;
      const isMaster = plinkEntity?.notes?.is_master === "true" || (paymentEntity as any)?.notes?.is_master === "true";

      let payment = rzpOrderId ? await paymentRepo.findByRazorpayOrderId(rzpOrderId) : null;
      if (!payment && notesOrderId) {
        payment = isMaster ? await paymentRepo.findByMasterOrderId(notesOrderId) : await paymentRepo.findByOrderId(notesOrderId);
      }
      if (payment && payment.status !== "PAID" && !TERMINAL_PAYMENT_STATUSES.has(payment.status)) {
        const expectedPaise = expectedAmountPaise(payment.amount.toNumber());
        const gwResp = (payment.gateway_response ?? {}) as Record<string, any>;
        const attemptPaise = plinkEntity?.id && gwResp?.attempt_amounts?.[plinkEntity.id]
          ? Number(gwResp.attempt_amounts[plinkEntity.id])
          : expectedPaise;
        if (matchesCapturedAmountAndCurrency(paymentEntity as CapturedPaymentEntity, attemptPaise, payment.currency || "INR") && attemptPaise === expectedPaise) {
          await this.finalizePaymentAsPaid({
            payment,
            razorpayPaymentId: paymentEntity!.id as string,
            gatewayResponse: { payment_link: plinkEntity, payment: paymentEntity },
            source: "webhook:payment_link.paid",
          });
        } else {
          log.warn("[webhook] Ignoring unverified or mismatched payment_link.paid event", {
            paymentId: payment.id,
            razorpayPaymentId: paymentEntity?.id ?? null,
            expectedPaise,
            attemptPaise,
            receivedAmount: paymentEntity?.amount ?? null,
            receivedStatus: paymentEntity?.status ?? null,
          });
        }
      }
    }

    if (event === "qr_code.credited") {
      const qrEntity = (payload.payload as any)?.qr_code?.entity;
      const qrPaymentEntity = (payload.payload as any)?.payment?.entity;
      const notesOrderId = qrEntity?.notes?.order_id || qrPaymentEntity?.notes?.order_id;
      const isMaster = qrEntity?.notes?.is_master === "true" || qrPaymentEntity?.notes?.is_master === "true";

      let payment = notesOrderId ? (isMaster ? await paymentRepo.findByMasterOrderId(notesOrderId) : await paymentRepo.findByOrderId(notesOrderId)) : null;
      if (payment && payment.status !== "PAID" && !TERMINAL_PAYMENT_STATUSES.has(payment.status)) {
        const expectedPaise = expectedAmountPaise(payment.amount.toNumber());
        const gwResp = (payment.gateway_response ?? {}) as Record<string, any>;
        const attemptPaise = qrEntity?.id && gwResp?.attempt_amounts?.[qrEntity.id]
          ? Number(gwResp.attempt_amounts[qrEntity.id])
          : expectedPaise;
        if (matchesCapturedAmountAndCurrency(qrPaymentEntity as CapturedPaymentEntity, attemptPaise, payment.currency || "INR") && attemptPaise === expectedPaise) {
          await this.finalizePaymentAsPaid({
            payment,
            razorpayPaymentId: qrPaymentEntity.id as string,
            gatewayResponse: { qr_code: qrEntity, payment: qrPaymentEntity },
            source: "webhook:qr_code.credited",
          });
        } else {
          log.warn("[webhook] Ignoring unverified or mismatched qr_code.credited event", {
            paymentId: payment.id,
            razorpayPaymentId: qrPaymentEntity?.id ?? null,
            expectedPaise,
            attemptPaise,
            receivedAmount: qrPaymentEntity?.amount ?? null,
            receivedStatus: qrPaymentEntity?.status ?? null,
          });
        }
      }
    }

    // VEGAMART-023: Handle delayed, duplicated, and out-of-order Razorpay refund webhooks.
    if (event === "refund.created" || event === "refund.processed" || event === "refund.failed") {
      const refundEntity = (payload.payload as any)?.refund?.entity as Record<string, any> | undefined;
      if (refundEntity?.id) {
        const dedupeKey = `${event}:${String(refundEntity.id)}:${String(refundEntity.status ?? "")}`;
        const alreadyHandled = await cacheService.get<boolean>("webhook", dedupeKey);
        if (alreadyHandled === true) {
          return { handled: `${event}:replayed` };
        }
        await this.handleRefundWebhook(event, refundEntity, req);
        await cacheService.set("webhook", dedupeKey, true, env.CACHE_TTL_SECONDS_DEFAULT * 60);
      }
    }

    await auditService.record(
      { actorType: "system", action: AUDIT_ACTIONS.PAYMENT_VERIFIED, entityType: "webhook", newValues: { event } },
      req
    );

    return { handled: event };
  },

  async finalizePaymentAsPaid(params: {
    payment: any;
    razorpayPaymentId: string;
    razorpaySignature?: string;
    gatewayResponse?: any;
    source?: string;
    actorType?: string;
    actorId?: string;
  }): Promise<boolean> {
    const {
      payment,
      razorpayPaymentId,
      razorpaySignature,
      gatewayResponse,
      source,
      actorType = "system",
      actorId,
    } = params;
    if (!payment || payment.status === "PAID" || TERMINAL_PAYMENT_STATUSES.has(payment.status)) {
      return false;
    }

    let order: any = null;
    let isMaster = false;
    if (payment.master_order_id) {
      order = await prisma.masterOrder.findUnique({
        where: { id: payment.master_order_id },
        include: { orders: { include: { vendor: true, items: true, customer: true } }, customer: true },
      });
      isMaster = true;
    } else if (payment.order_id) {
      order = await prisma.order.findUnique({
        where: { id: payment.order_id },
        include: { vendor: true, items: true, customer: true },
      });
    }

    if (!order) return false;

    const amountPaid = payment.amount.toNumber();
    const wonClaim = await prisma.$transaction(async (tx) => {
      const claimed = await paymentRepo.claimAsPaid(
        payment.id,
        {
          razorpay_payment_id: razorpayPaymentId,
          ...(razorpaySignature !== undefined ? { razorpay_signature: razorpaySignature } : {}),
          gateway_response: gatewayResponse as never,
          webhook_events: { captured: true, source: source || "gateway" },
        },
        tx
      );
      if (claimed === 0) return false;

      if (isMaster) {
        await tx.masterOrder.update({
          where: { id: order.id },
          data: {
            payment_status: "PAID",
            payment_method: "RAZORPAY",
            status: order.status === "PENDING" ? "ACCEPTED" : undefined,
          },
        });
        for (const subOrder of order.orders) {
          await orderRepo.updateOrder(
            subOrder.id,
            { payment_status: "PAID", payment_method: "RAZORPAY" },
            tx
          );
          if (subOrder.status === "PENDING" || subOrder.status === "CONFIRMED") {
            await orderRepo.updateOrderStatus(
              subOrder.id,
              {
                status: "CONFIRMED",
                note: "Payment confirmed via Razorpay.",
                actorType,
                actorId,
              },
              tx
            );
          }
        }
      } else {
        await orderRepo.updateOrder(
          order.id,
          { payment_status: "PAID", payment_method: "RAZORPAY" },
          tx
        );
        if (order.status === "PENDING" || order.status === "CONFIRMED") {
          await orderRepo.updateOrderStatus(
            order.id,
            {
              status: "CONFIRMED",
              note: "Payment confirmed via Razorpay.",
              actorType,
              actorId,
            },
            tx
          );
        }
      }

      await tx.transaction.create({
        data: {
          order_id: isMaster ? order.orders[0].id : order.id,
          payment_id: payment.id,
          user_id: order.user_id,
          type: "DEBIT",
          amount: amountPaid,
          status: "success",
          reference: razorpayPaymentId,
          metadata: { source: source || "razorpay" },
        },
      });
      return true;
    });

    if (!wonClaim) return false;

    // Post-commit side effects must never roll back or misreport a committed payment (F-16).
    if (isMaster) {
      for (const subOrder of order.orders) {
        if (subOrder.vendor?.user_id) {
          try {
            realtime.publishVendorOrder(subOrder.vendor_id, {
              order_id: subOrder.id,
              order_number: subOrder.order_number,
              total: Number(subOrder.total),
              items_count: subOrder.items?.length ?? 0,
              customer_name: subOrder.customer?.name ?? undefined,
              customer_phone: subOrder.customer?.phone ?? undefined,
              payment_method: "RAZORPAY",
              items:
                subOrder.items?.map((it: any) => ({
                  name: it.product_name,
                  quantity: it.quantity,
                  price: Number(it.total_price),
                })) || [],
              created_at: new Date().toISOString(),
            });
          } catch {
            // Post-commit realtime emit must never fail payment confirmation
          }
          await payoutService.settleVendorOrderEarnings(subOrder.id, razorpayPaymentId).catch(() => {});
        }
      }
    } else if (order.vendor?.user_id) {
      await notificationService
        .vendor(
          order.vendor.user_id,
          "New Paid Order Received 🛍️",
          `Order #${order.order_number} (₹${amountPaid.toFixed(2)}) has been paid via Razorpay.`,
          { order_id: order.id, order_number: order.order_number, total: amountPaid, payment_method: "RAZORPAY" }
        )
        .catch(() => {});
      try {
        realtime.publishVendorOrder(order.vendor_id, {
          order_id: order.id,
          order_number: order.order_number,
          total: amountPaid,
          items_count: order.items?.length ?? 0,
          customer_name: order.customer?.name ?? undefined,
          customer_phone: order.customer?.phone ?? undefined,
          payment_method: "RAZORPAY",
          items: order.items?.map((it: any) => ({
            name: it.product_name,
            quantity: it.quantity,
            price: Number(it.total_price),
          })),
          created_at: new Date().toISOString(),
        });
      } catch {
        // Post-commit realtime emit must never fail payment confirmation
      }
      await payoutService.settleVendorOrderEarnings(order.id, razorpayPaymentId).catch(() => {});
    }

    await notificationService
      .orderStatus(
        order.user_id,
        order.order_number,
        "Order confirmed",
        `Your payment of ₹${amountPaid.toFixed(2)} for order ${order.order_number} has been verified and confirmed.`,
        { order_id: order.id }
      )
      .catch(() => {});

    await notificationService
      .payment(
        order.user_id,
        "Payment successful",
        `Your payment of ₹${amountPaid.toFixed(2)} for ${order.order_number} was successful.`,
        { order_id: order.id }
      )
      .catch(() => {});

    return true;
  },

  async handlePaymentCaptured(entity: CapturedPaymentEntity): Promise<void> {
    const razorpayOrderId = entity.order_id;
    if (!razorpayOrderId) return;

    const payment = await paymentRepo.findByRazorpayOrderId(razorpayOrderId);
    if (!payment) {
      // F-15: Persist orphaned capture for manual reconciliation (no automatic refund).
      const session = await prisma.checkoutSession.findUnique({
        where: { razorpay_order_id: razorpayOrderId },
      });
      if (session && session.status !== "CONSUMED") {
        await prisma.checkoutSession.updateMany({
          where: { id: session.id, status: { in: ["CREATED", "MISMATCH_REVIEW"] } },
          data: {
            status: "CAPTURE_ORPHANED",
            razorpay_payment_id: entity.id ?? null,
            failure_reason: "Payment captured with no committed order; manual reconciliation required.",
          },
        });
        log.error("[ALERT][ORPHANED_CAPTURE] Razorpay captured payment without committed order", {
          razorpayOrderId,
          razorpayPaymentId: entity.id ?? null,
          expectedAmountPaise: session.expected_amount_paise,
          receivedAmountPaise: entity.amount ?? null,
        });
        await auditService.record(
          {
            userId: session.user_id,
            actorType: "system",
            action: AUDIT_ACTIONS.PAYMENT_VERIFIED,
            entityType: "checkout_session",
            entityId: session.id,
            newValues: {
              status: "CAPTURE_ORPHANED",
              razorpay_order_id: razorpayOrderId,
              razorpay_payment_id: entity.id ?? null,
              expected_amount_paise: session.expected_amount_paise,
              received_amount_paise: entity.amount ?? null,
            },
          },
          {} as Request
        );
      }
      return;
    }

    assertCapturedPayment(entity, payment);
    if (!isRealGatewayPaymentId(entity.id)) return;

    await this.finalizePaymentAsPaid({
      payment,
      razorpayPaymentId: entity.id,
      gatewayResponse: entity,
      source: "webhook:payment.captured",
    });
  },

  async refund(
    userId: string,
    orderIdentifier: string,
    input: { amount?: number; confirm_amount?: number; reason?: string; idempotency_key?: string },
    req: Request,
  ): Promise<unknown> {
    const cleanedIdentifier = orderIdentifier.trim().replace(/^#/, "");
    const looksLikeUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanedIdentifier);

    let order: any = null;
    if (looksLikeUuid) {
      order = await findOrderById(cleanedIdentifier);
    }
    if (!order && typeof orderRepo.findByIdentifier === "function") {
      const resolved = await orderRepo.findByIdentifier(cleanedIdentifier);
      if (resolved.matchType === "master_order" && resolved.siblingOrders.length > 1) {
        const list = resolved.siblingOrders.map((s) => s.order_number).join(", ");
        throw new ApiError(
          HttpStatus.BAD_REQUEST,
          `That invoice belongs to a multi-store order (${list}). Please look up and refund the specific store order number.`,
          { code: "MULTIPLE_SUB_ORDERS" },
        );
      }
      order = resolved.order;
    }
    if (!order) {
      throw new NotFoundError(
        "Order not found for that UUID, Order #, or Invoice #. Please verify the identifier and try again.",
      );
    }

    const orderId = order.id;
    const payment = await paymentRepo.findByOrderId(orderId, (order as any).master_order_id);
    if (!payment) {
      throw new NotFoundError("No payment record was found for this order.");
    }
    if (payment.status === "REFUNDED") {
      throw new ApiError(HttpStatus.BAD_REQUEST, "Payment has already been fully refunded.", {
        code: "ALREADY_REFUNDED",
      });
    }
    if (payment.status !== "PAID" && payment.status !== "PARTIALLY_REFUNDED") {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        `Only paid payments can be refunded (current status: ${payment.status}).`,
        { code: "NOT_PAID" },
      );
    }
    if (String(payment.method || "").toUpperCase() === "COD" && !payment.razorpay_payment_id) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        "Cash on Delivery orders cannot be refunded through Razorpay.",
        { code: "COD_NOT_REFUNDABLE" },
      );
    }
    if (!payment.razorpay_payment_id) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        "No Razorpay payment reference exists for this order, so an automated gateway refund cannot be issued.",
        { code: "MISSING_GATEWAY_PAYMENT_ID" },
      );
    }

    const paidPaise = Math.round(payment.amount.toNumber() * 100);
    const confirmedRefundedPaise = Math.round((payment.refund_amount?.toNumber() ?? 0) * 100);

    // R-03: Detect shared master payment covering multiple child orders.
    let isSharedMasterPayment = false;
    const childTotalPaise = Math.round(order.total.toNumber() * 100);
    if (payment.master_order_id && !payment.order_id && typeof prisma.order?.findMany === "function") {
      const siblings = await prisma.order.findMany({
        where: { master_order_id: payment.master_order_id, deleted_at: null },
        select: { id: true, total: true },
      });
      if (siblings.length > 1) {
        isSharedMasterPayment = true;
        const siblingSumPaise = siblings.reduce((sum, s) => sum + Math.round(Number(s.total) * 100), 0);
        if (Math.abs(siblingSumPaise - paidPaise) > siblings.length) {
          throw new ApiError(
            HttpStatus.CONFLICT,
            "Shared master payment amount does not match the sum of sub-orders (possible advance/historical drift). Manual review required.",
            { code: "AMBIGUOUS_MASTER_ALLOCATION" },
          );
        }
        // Reject ambiguous legacy shared-master partial refunds recorded before refund_attempts existed.
        if (confirmedRefundedPaise > 0 && typeof prisma.refundAttempt?.findMany === "function") {
          const processedAttempts = await prisma.refundAttempt.findMany({
            where: { payment_id: payment.id, status: "PROCESSED" },
          });
          const processedSumPaise = processedAttempts.reduce((sum, a) => sum + a.amount_paise, 0);
          if (processedSumPaise + siblings.length < confirmedRefundedPaise) {
            throw new ApiError(
              HttpStatus.CONFLICT,
              "Historical partial refund on this shared master payment predates attempt tracking; manual allocation review required.",
              { code: "AMBIGUOUS_MASTER_ALLOCATION" },
            );
          }
        }
      }
    }

    // Reserve accounting across active durable attempts (R-05)
    const activeAttempts =
      typeof prisma.refundAttempt?.findMany === "function"
        ? await prisma.refundAttempt.findMany({
            where: {
              payment_id: payment.id,
              status: { in: ["RESERVED", "GATEWAY_PENDING", "UNKNOWN_REVIEW"] },
            },
          })
        : [];
    const reservedOtherPaise = activeAttempts.reduce((sum, a) => sum + a.amount_paise, 0);
    const paymentRemainingPaise = Math.max(0, paidPaise - confirmedRefundedPaise - reservedOtherPaise);

    // Constrain child refund under shared master payment to child's remaining allocation
    let childConfirmedPaise = confirmedRefundedPaise;
    let remainingPaise = paymentRemainingPaise;
    if (isSharedMasterPayment && typeof prisma.refundAttempt?.findMany === "function") {
      const childAttempts = await prisma.refundAttempt.findMany({
        where: {
          payment_id: payment.id,
          order_id: orderId,
          status: { in: ["PROCESSED", "RESERVED", "GATEWAY_PENDING", "UNKNOWN_REVIEW"] },
        },
      });
      const childReservedAndProcessed = childAttempts.reduce((sum, a) => sum + a.amount_paise, 0);
      childConfirmedPaise = childAttempts
        .filter((a) => a.status === "PROCESSED")
        .reduce((sum, a) => sum + a.amount_paise, 0);
      remainingPaise = Math.min(paymentRemainingPaise, Math.max(0, childTotalPaise - childReservedAndProcessed));
    }

    const normalizedReason = (input.reason || "").trim();
    const refundPaise =
      input.amount !== undefined ? Math.round(Number(input.amount) * 100) : remainingPaise;

    // R-05: Idempotency check BEFORE claiming a new refund
    const idempotencyKey = input.idempotency_key?.trim() || `rf_${randomUUID()}`;
    const fingerprint = buildRefundFingerprint({
      paymentId: payment.id,
      orderId,
      amountPaise: refundPaise,
      reason: normalizedReason,
    });
    if (input.idempotency_key && typeof prisma.refundAttempt?.findUnique === "function") {
      const existingAttempt = await prisma.refundAttempt.findUnique({
        where: { idempotency_key: idempotencyKey },
      });
      if (existingAttempt) {
        if (existingAttempt.request_fingerprint !== fingerprint) {
          throw new ApiError(
            HttpStatus.CONFLICT,
            "This idempotency key was already used for a different refund request.",
            { code: "IDEMPOTENCY_KEY_REUSED" },
          );
        }
        return formatRefundReplayResponse(existingAttempt, order, payment);
      }
    }

    if (remainingPaise <= 0) {
      if (activeAttempts.length > 0) {
        throw new ApiError(
          HttpStatus.CONFLICT,
          "A previous refund attempt for this payment is pending or requires manual reconciliation.",
          { code: "REFUND_IN_PROGRESS" },
        );
      }
      throw new ApiError(HttpStatus.BAD_REQUEST, "Payment has already been fully refunded.", {
        code: "ALREADY_REFUNDED",
      });
    }
    if (!Number.isFinite(refundPaise) || refundPaise <= 0) {
      throw new ApiError(HttpStatus.BAD_REQUEST, "Refund amount must be at least ₹0.01.", {
        code: "INVALID_REFUND_AMOUNT",
      });
    }
    if (refundPaise > remainingPaise) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        `Refund amount ₹${(refundPaise / 100).toFixed(2)} exceeds remaining refundable balance of ₹${(remainingPaise / 100).toFixed(2)}.`,
        { code: "INVALID_REFUND_AMOUNT" },
      );
    }
    if (input.confirm_amount !== undefined) {
      const confirmPaise = Math.round(Number(input.confirm_amount) * 100);
      if (confirmPaise !== refundPaise) {
        throw new ApiError(
          HttpStatus.BAD_REQUEST,
          "Confirmed refund amount does not match requested amount.",
          { code: "AMOUNT_MISMATCH" },
        );
      }
    }

    const refundAmount = refundPaise / 100;
    const refundedSoFar = confirmedRefundedPaise / 100;

    // Step 1: Atomically claim payment + persist durable RESERVED refund_attempt BEFORE external call.
    const claimed = await paymentRepo.claimRefund(payment.id);
    if (claimed === 0) {
      const current = await paymentRepo.findByOrderId(orderId, (order as any).master_order_id);
      if (current?.status === "REFUNDED") {
        return {
          refund_id: current.refund_id ?? null,
          amount: remainingPaise / 100,
          status: "REFUNDED",
          order_id: orderId,
          order_number: order.order_number,
          remaining_refundable: 0,
          payment: current,
        };
      }
      throw new ApiError(HttpStatus.CONFLICT, "A refund for this payment is already being processed.", {
        code: "REFUND_IN_PROGRESS",
      });
    }

    let attempt: any;
    try {
      attempt = await prisma.refundAttempt.create({
        data: {
          payment_id: payment.id,
          order_id: orderId,
          idempotency_key: idempotencyKey,
          request_fingerprint: fingerprint,
          amount_paise: refundPaise,
          currency: payment.currency || "INR",
          status: "RESERVED",
          reason: normalizedReason || null,
          actor_id: userId,
        },
      });
    } catch (createErr: any) {
      // Never leave claimRefund stuck in INITIATED if attempt persistence fails or races on P2002.
      await paymentRepo.clearRefundClaim(payment.id);
      if (createErr?.code === "P2002" && typeof prisma.refundAttempt?.findUnique === "function") {
        const raced = await prisma.refundAttempt.findUnique({ where: { idempotency_key: idempotencyKey } });
        if (raced) {
          if (raced.request_fingerprint !== fingerprint) {
            throw new ApiError(
              HttpStatus.CONFLICT,
              "This idempotency key was already used for a different refund request.",
              { code: "IDEMPOTENCY_KEY_REUSED" },
            );
          }
          return formatRefundReplayResponse(raced, order, payment);
        }
      }
      throw createErr;
    }
    const receipt = `rf_${attempt.id.replace(/-/g, "").slice(0, 36)}`;

    // Step 2: Call Razorpay OUTSIDE any DB transaction (structured notes object + receipt per API spec)
    let refund: any;
    try {
      refund = await razorpayGateway.refundPayment(payment.razorpay_payment_id, {
        amountPaise: refundPaise,
        receipt,
        notes: {
          order_id: orderId,
          order_number: String(order.order_number || ""),
          attempt_id: attempt.id,
          ...(normalizedReason ? { reason: normalizedReason.slice(0, 255) } : {}),
        },
      });
    } catch (err) {
      // R-05: Only release the claim on a definitive 4xx gateway rejection.
      if (isDefinitiveGatewayRejection(err)) {
        await prisma.refundAttempt.update({
          where: { id: attempt.id },
          data: {
            status: "FAILED_DEFINITIVE",
            error_message: (err as Error)?.message?.slice(0, 500) ?? "Gateway rejected refund",
          },
        });
        await paymentRepo.clearRefundClaim(payment.id);
        throw err;
      }

      // Timeout / network / 5xx — reconcile against Razorpay before giving up!
      let reconciled: any = null;
      try {
        if (typeof razorpayGateway.fetchPaymentRefunds === "function") {
          const history = await razorpayGateway.fetchPaymentRefunds(payment.razorpay_payment_id);
          reconciled = history?.items?.find((r: any) => r?.receipt === receipt) ?? null;
        }
      } catch {
        reconciled = null;
      }

      if (!reconciled) {
        // Retain claim & reservation so nobody blindly double-refunds!
        await prisma.refundAttempt.update({
          where: { id: attempt.id },
          data: {
            status: "UNKNOWN_REVIEW",
            error_message: (err as Error)?.message?.slice(0, 500) ?? "Outcome unknown after gateway timeout/error",
          },
        });
        log.error("[ALERT][REFUND_UNKNOWN] Refund outcome unknown; reservation retained for manual reconciliation", {
          attemptId: attempt.id,
          paymentId: payment.id,
          orderId,
          amountPaise: refundPaise,
          receipt,
        });
        await auditService
          .record(
            {
              userId,
              action: AUDIT_ACTIONS.PAYMENT_REFUNDED,
              entityType: "refund_attempt",
              entityId: attempt.id,
              newValues: {
                status: "UNKNOWN_REVIEW",
                order_id: orderId,
                payment_id: payment.id,
                amount_paise: refundPaise,
                receipt,
              },
            },
            req,
          )
          .catch(() => {});
        throw new ApiError(
          HttpStatus.BAD_GATEWAY,
          "Refund outcome could not be confirmed with Razorpay (timeout/network error). Do NOT retry blindly; the amount is reserved pending reconciliation.",
          { code: "REFUND_OUTCOME_UNKNOWN", details: { attempt_id: attempt.id, receipt } },
        );
      }
      refund = reconciled;
    }

    const gatewayRefundStatus = String(refund?.status || "").toLowerCase();

    // R-04: Pending/created provider refunds must NOT mark payment REFUNDED or post success ledger credits yet.
    if (gatewayRefundStatus !== "processed") {
      await prisma.refundAttempt.update({
        where: { id: attempt.id },
        data: {
          status: gatewayRefundStatus === "failed" ? "FAILED_DEFINITIVE" : "GATEWAY_PENDING",
          razorpay_refund_id: refund?.id ?? null,
          raw_response: refund as any,
        },
      });
      if (gatewayRefundStatus === "failed") {
        await paymentRepo.clearRefundClaim(payment.id);
        throw new ApiError(HttpStatus.BAD_REQUEST, "Razorpay reported that the refund failed.", {
          code: "REFUND_FAILED",
        });
      }
      const pendingPayment = await paymentRepo.updatePayment(payment.id, {
        refund_id: refund?.id ?? null,
        refund_status: "pending",
      });
      return {
        refund_id: refund?.id ?? null,
        amount: refundAmount,
        status: "pending",
        pending_confirmation: true,
        order_id: orderId,
        order_number: order.order_number,
        remaining_refundable: Math.max(0, paymentRemainingPaise - refundPaise) / 100,
        attempt_id: attempt.id,
        payment: pendingPayment,
      };
    }

    // Step 3: Atomically settle confirmed PROCESSED refund + ledger + earning reversal (R-06 / R-07).
    const cumulativeRefundedPaise = confirmedRefundedPaise + refundPaise;
    const cumulativeRefunded = cumulativeRefundedPaise / 100;
    const fullyRefunded = cumulativeRefundedPaise >= paidPaise;
    const orderTotal = order.total.toNumber();
    const childCumulativePaise = isSharedMasterPayment
      ? childConfirmedPaise + refundPaise
      : cumulativeRefundedPaise;
    const effectiveReversalBasis = isSharedMasterPayment
      ? childTotalPaise
      : orderTotal > 0
        ? orderTotal * 100
        : paidPaise;
    const reversalFraction =
      effectiveReversalBasis > 0 ? Math.min(1, childCumulativePaise / effectiveReversalBasis) : 0;

    let updatedPayment: any;
    try {
      updatedPayment = await prisma.$transaction(async (tx) => {
        await tx.refundAttempt.update({
          where: { id: attempt.id },
          data: {
            status: "PROCESSED",
            razorpay_refund_id: refund.id,
            raw_response: refund as any,
          },
        });

        const updatedPay = await tx.payment.update({
          where: { id: payment.id },
          data: {
            refund_id: refund.id,
            refund_amount: cumulativeRefunded,
            refund_status: "processed",
            status: fullyRefunded ? "REFUNDED" : "PARTIALLY_REFUNDED",
          },
        });

        await tx.transaction.create({
          data: {
            order_id: order.id,
            payment_id: payment.id,
            user_id: order.user_id,
            type: "CREDIT",
            amount: refundAmount,
            status: "success",
            reference: refund.id,
            metadata: {
              reason: normalizedReason || null,
              idempotency_key: idempotencyKey,
              attempt_id: attempt.id,
              initiated_by: userId,
            },
          },
        });

        await reverseOrderEarnings(
          {
            id: order.id,
            vendor_id: order.vendor_id,
            delivery_partner_id: order.delivery_partner_id,
            total: orderTotal,
          },
          reversalFraction,
          refund.id,
          tx,
        );

        return updatedPay;
      });
    } catch (commitErr) {
      // Provider ALREADY accepted & processed this refund. Keep claimRefund active and record
      // razorpay_refund_id best-effort in UNKNOWN_REVIEW so reconciliation never double-refunds!
      const errMsg = commitErr instanceof Error ? commitErr.message : String(commitErr);
      log.error("[ALERT][REFUND_DB_COMMIT_FAILED] Razorpay processed refund but local DB commit failed", {
        attemptId: attempt.id,
        paymentId: payment.id,
        orderId,
        razorpayRefundId: refund?.id ?? null,
        amountPaise: refundPaise,
        error: errMsg,
      });
      await prisma.refundAttempt
        .update({
          where: { id: attempt.id },
          data: {
            status: "UNKNOWN_REVIEW",
            razorpay_refund_id: refund?.id ?? null,
            raw_response: refund as any,
            error_message: `DB commit failed after provider processed refund: ${errMsg}`.slice(0, 500),
          },
        })
        .catch(() => {});
      throw new ApiError(
        HttpStatus.BAD_GATEWAY,
        "Razorpay processed this refund, but recording it locally failed. Do NOT retry; reconciliation is required.",
        {
          code: "REFUND_COMMIT_FAILED",
          details: { attempt_id: attempt.id, refund_id: refund?.id ?? null },
        },
      );
    }

    // Post-commit notifications & audit MUST never fail or trigger a second refund.
    await notificationService
      .payment(
        order.user_id,
        "Refund processed",
        `A refund of ₹${refundAmount.toFixed(2)} has been processed for ${order.order_number}.`,
        { order_id: order.id, refund_id: refund.id },
      )
      .catch(() => {});

    await auditService
      .record(
        {
          userId,
          action: AUDIT_ACTIONS.PAYMENT_REFUNDED,
          entityType: "payment",
          entityId: payment.id,
          oldValues: { refund_amount: refundedSoFar, status: payment.status },
          newValues: {
            order_id: order.id,
            order_number: order.order_number,
            attempt_id: attempt.id,
            refund_id: refund.id,
            amount: refundAmount,
            refund_amount: cumulativeRefunded,
            remaining_after: Math.max(0, paidPaise - cumulativeRefundedPaise) / 100,
            reason: normalizedReason || null,
          },
        },
        req,
      )
      .catch(() => {});

    return {
      refund_id: refund.id,
      amount: refundAmount,
      status: "processed",
      pending_confirmation: false,
      order_id: orderId,
      order_number: order.order_number,
      remaining_refundable: Math.max(0, paidPaise - cumulativeRefundedPaise) / 100,
      attempt_id: attempt.id,
      payment: updatedPayment,
    };
  },

  /**
   * Idempotently applies a confirmed refund outcome from either webhook or admin reconciliation.
   * Never creates a new provider refund; strictly resolves existing durable refund_attempts.
   */
  async finalizeRefundAttempt(
    attempt: any,
    refundEntity: Record<string, any>,
    actorId: string,
    req: Request,
  ): Promise<{ status: string; updated: boolean; payment?: any }> {
    const gatewayStatus = String(refundEntity?.status || "").toLowerCase();
    if (!attempt || attempt.status === "PROCESSED") {
      return { status: "PROCESSED", updated: false };
    }
    if (
      gatewayStatus === "processed" &&
      typeof refundEntity?.amount === "number" &&
      refundEntity.amount > 0 &&
      Math.round(refundEntity.amount) !== attempt.amount_paise
    ) {
      log.error("[ALERT][REFUND_AMOUNT_MISMATCH] Gateway refund amount differs from refund_attempt amount_paise", {
        attemptId: attempt.id,
        expectedPaise: attempt.amount_paise,
        gatewayPaise: refundEntity.amount,
        razorpayRefundId: refundEntity.id ?? null,
      });
      return { status: attempt.status, updated: false };
    }

    if (gatewayStatus === "failed") {
      const updated = await prisma.$transaction(async (tx) => {
        const res = await tx.refundAttempt.updateMany({
          where: { id: attempt.id, status: { in: ["RESERVED", "GATEWAY_PENDING", "UNKNOWN_REVIEW"] } },
          data: {
            status: "FAILED_DEFINITIVE",
            razorpay_refund_id: refundEntity.id ?? attempt.razorpay_refund_id ?? null,
            raw_response: refundEntity as any,
            error_message: String(refundEntity.error_description || "Razorpay reported refund failed.").slice(0, 500),
          },
        });
        if (res.count === 0) return false;
        const otherActive = await tx.refundAttempt.count({
          where: {
            payment_id: attempt.payment_id,
            id: { not: attempt.id },
            status: { in: ["RESERVED", "GATEWAY_PENDING", "UNKNOWN_REVIEW"] },
          },
        });
        if (otherActive === 0) {
          await tx.payment.updateMany({
            where: { id: attempt.payment_id, refund_status: { in: ["INITIATED", "pending"] } },
            data: { refund_status: null },
          });
        }
        return true;
      });
      return { status: "FAILED_DEFINITIVE", updated };
    }

    if (gatewayStatus !== "processed") {
      const res = await prisma.refundAttempt.updateMany({
        where: { id: attempt.id, status: { in: ["RESERVED", "UNKNOWN_REVIEW"] } },
        data: {
          status: "GATEWAY_PENDING",
          razorpay_refund_id: refundEntity.id ?? attempt.razorpay_refund_id ?? null,
          raw_response: refundEntity as any,
        },
      });
      if (res.count > 0) {
        await prisma.payment.updateMany({
          where: { id: attempt.payment_id, status: { in: ["PAID", "PARTIALLY_REFUNDED"] } },
          data: {
            refund_id: refundEntity.id ?? attempt.razorpay_refund_id ?? null,
            refund_status: "pending",
          },
        });
      }
      return { status: "GATEWAY_PENDING", updated: res.count > 0 };
    }

    // Confirmed PROCESSED — settle payment, ledger CREDIT, and earning reversal exactly once.
    const payment = await paymentRepo.findById(attempt.payment_id);
    const order = await findOrderById(attempt.order_id);
    if (!payment || !order) {
      log.error("[ALERT][REFUND_RECONCILE_ORPHAN] Missing payment or order for processed refund attempt", {
        attemptId: attempt.id,
        paymentId: attempt.payment_id,
        orderId: attempt.order_id,
      });
      return { status: attempt.status, updated: false };
    }

    const paidPaise = Math.round(payment.amount.toNumber() * 100);
    const refundAmount = attempt.amount_paise / 100;
    const isSharedMasterPayment = Boolean(payment.master_order_id && !payment.order_id);
    const orderTotal = order.total.toNumber();
    const childTotalPaise = Math.round(orderTotal * 100);

    const outcome = await prisma.$transaction(async (tx) => {
      const claimed = await tx.refundAttempt.updateMany({
        where: { id: attempt.id, status: { in: ["RESERVED", "GATEWAY_PENDING", "UNKNOWN_REVIEW"] } },
        data: {
          status: "PROCESSED",
          razorpay_refund_id: refundEntity.id ?? attempt.razorpay_refund_id ?? null,
          raw_response: refundEntity as any,
          error_message: null,
        },
      });
      if (claimed.count === 0) {
        return { updated: false, updatedPay: null as any };
      }

      const freshPay = await tx.payment.findUnique({ where: { id: payment.id } });
      const prevRefundedPaise = Math.round(Number(freshPay?.refund_amount ?? 0) * 100);
      const cumulativeRefundedPaise = prevRefundedPaise + attempt.amount_paise;
      const cumulativeRefunded = cumulativeRefundedPaise / 100;
      const fullyRefunded = cumulativeRefundedPaise >= paidPaise;

      const updatedPay = await tx.payment.update({
        where: { id: payment.id },
        data: {
          refund_id: refundEntity.id ?? attempt.razorpay_refund_id ?? null,
          refund_amount: cumulativeRefunded,
          refund_status: "processed",
          status: fullyRefunded ? "REFUNDED" : "PARTIALLY_REFUNDED",
        },
      });

      const refId = String(refundEntity.id ?? attempt.razorpay_refund_id ?? attempt.id);
      const existingTx = await tx.transaction.findFirst({
        where: { payment_id: payment.id, type: "CREDIT", reference: refId },
      });
      if (!existingTx) {
        await tx.transaction.create({
          data: {
            order_id: order.id,
            payment_id: payment.id,
            user_id: order.user_id,
            type: "CREDIT",
            amount: refundAmount,
            status: "success",
            reference: refId,
            metadata: {
              reason: attempt.reason ?? null,
              idempotency_key: attempt.idempotency_key,
              attempt_id: attempt.id,
              reconciled_by: actorId,
            },
          },
        });
      }

      let childCumulativePaise = cumulativeRefundedPaise;
      if (isSharedMasterPayment) {
        const processedChild = await tx.refundAttempt.findMany({
          where: { payment_id: payment.id, order_id: order.id, status: "PROCESSED" },
          select: { amount_paise: true },
        });
        childCumulativePaise = processedChild.reduce((sum, a) => sum + a.amount_paise, 0);
      }
      const effectiveBasis = isSharedMasterPayment
        ? childTotalPaise
        : orderTotal > 0
          ? orderTotal * 100
          : paidPaise;
      const reversalFraction = effectiveBasis > 0 ? Math.min(1, childCumulativePaise / effectiveBasis) : 0;

      await reverseOrderEarnings(
        {
          id: order.id,
          vendor_id: order.vendor_id,
          delivery_partner_id: order.delivery_partner_id,
          total: orderTotal,
        },
        reversalFraction,
        refId,
        tx,
      );

      return { updated: true, updatedPay };
    });

    if (outcome.updated) {
      await notificationService
        .payment(
          order.user_id,
          "Refund processed",
          `A refund of ₹${refundAmount.toFixed(2)} has been processed for ${order.order_number}.`,
          { order_id: order.id, refund_id: refundEntity.id ?? attempt.razorpay_refund_id },
        )
        .catch(() => {});

      await auditService
        .record(
          {
            userId: actorId,
            action: AUDIT_ACTIONS.PAYMENT_REFUNDED,
            entityType: "refund_attempt",
            entityId: attempt.id,
            newValues: {
              status: "PROCESSED",
              order_id: order.id,
              payment_id: payment.id,
              razorpay_refund_id: refundEntity.id ?? attempt.razorpay_refund_id ?? null,
              amount: refundAmount,
            },
          },
          req,
        )
        .catch(() => {});
    }

    return { status: "PROCESSED", updated: outcome.updated, payment: outcome.updatedPay };
  },

  async handleRefundWebhook(event: string, refundEntity: Record<string, any>, req: Request): Promise<void> {
    const rzpRefundId = String(refundEntity.id || "");
    const receipt = typeof refundEntity.receipt === "string" ? refundEntity.receipt : null;
    const noteAttemptId = typeof refundEntity.notes?.attempt_id === "string" ? refundEntity.notes.attempt_id : null;

    let attempt = rzpRefundId
      ? await prisma.refundAttempt.findFirst({ where: { razorpay_refund_id: rzpRefundId } })
      : null;
    if (!attempt && noteAttemptId && /^[0-9a-f-]{36}$/i.test(noteAttemptId)) {
      attempt = await prisma.refundAttempt.findUnique({ where: { id: noteAttemptId } });
    }
    if (!attempt && receipt?.startsWith("rf_")) {
      const compact = receipt.slice(3);
      if (/^[0-9a-f]{32}$/i.test(compact)) {
        const reconstructed = `${compact.slice(0, 8)}-${compact.slice(8, 12)}-${compact.slice(12, 16)}-${compact.slice(16, 20)}-${compact.slice(20, 32)}`;
        attempt = await prisma.refundAttempt.findUnique({ where: { id: reconstructed } });
      }
      if (!attempt) {
        const candidates = await prisma.refundAttempt.findMany({
          where: { status: { in: ["RESERVED", "GATEWAY_PENDING", "UNKNOWN_REVIEW"] } },
          take: 50,
        });
        attempt = candidates.find((c) => c.id.replace(/-/g, "").slice(0, 36) === compact) ?? null;
      }
    }

    if (!attempt) {
      log.warn("[webhook] Refund webhook matched no tracked refund_attempt", {
        event,
        razorpayRefundId: rzpRefundId,
        receipt,
      });
      return;
    }

    await this.finalizeRefundAttempt(attempt, refundEntity, attempt.actor_id || "system", req);
  },

  async listRefundAttempts(options: { status?: string; limit?: number } = {}) {
    const limit = Math.min(100, Math.max(1, options.limit ?? 50));
    const where: any = {};
    if (options.status === "active") {
      where.status = { in: ["RESERVED", "GATEWAY_PENDING", "UNKNOWN_REVIEW"] };
    } else if (options.status && options.status !== "ALL") {
      where.status = options.status;
    }
    const rows = await prisma.refundAttempt.findMany({
      where,
      orderBy: { updated_at: "desc" },
      take: limit,
    });
    const orderIds = Array.from(new Set(rows.map((r) => r.order_id).filter((id): id is string => Boolean(id))));
    const orders = orderIds.length
      ? await prisma.order.findMany({
          where: { id: { in: orderIds } },
          select: { id: true, order_number: true, invoice_number: true, payment_status: true, status: true },
        })
      : [];
    const orderMap = new Map(orders.map((o) => [o.id, o]));
    return rows.map((r) => ({
      ...r,
      amount: r.amount_paise / 100,
      order: r.order_id ? orderMap.get(r.order_id) ?? null : null,
    }));
  },

  async reconcileRefundAttempt(adminUserId: string, attemptId: string, req: Request) {
    const attempt = await prisma.refundAttempt.findUnique({ where: { id: attemptId } });
    if (!attempt) {
      throw new NotFoundError("Refund attempt not found.");
    }
    if (attempt.status === "PROCESSED" || attempt.status === "FAILED_DEFINITIVE") {
      return { attempt_id: attempt.id, status: attempt.status, updated: false, message: `Attempt is already ${attempt.status}.` };
    }

    const payment = await paymentRepo.findById(attempt.payment_id);
    if (!payment || !payment.razorpay_payment_id) {
      throw new ApiError(HttpStatus.BAD_REQUEST, "Payment is missing a Razorpay payment ID.", {
        code: "MISSING_GATEWAY_ID",
      });
    }

    let remoteRefund: Record<string, any> | null = null;
    const receipt = `rf_${attempt.id.replace(/-/g, "").slice(0, 36)}`;
    try {
      if (attempt.razorpay_refund_id && typeof razorpayGateway.fetchRefund === "function") {
        remoteRefund = (await razorpayGateway.fetchRefund(attempt.razorpay_refund_id)) as unknown as Record<string, any>;
      } else if (typeof razorpayGateway.fetchPaymentRefunds === "function") {
        const history = await razorpayGateway.fetchPaymentRefunds(payment.razorpay_payment_id);
        remoteRefund =
          (history?.items?.find((r: any) => r?.receipt === receipt || r?.notes?.attempt_id === attempt.id) as Record<string, any>) ??
          null;
      }
    } catch (err) {
      throw new ApiError(
        HttpStatus.BAD_GATEWAY,
        "Unable to reach Razorpay to reconcile this refund attempt. Reservation remains locked.",
        { code: "RECONCILE_GATEWAY_ERROR", details: { error: err instanceof Error ? err.message : String(err) } },
      );
    }

    if (!remoteRefund) {
      return {
        attempt_id: attempt.id,
        status: attempt.status,
        updated: false,
        message: "No matching refund found on Razorpay yet. Do not retry blindly; verify directly in the Razorpay Dashboard.",
      };
    }

    const outcome = await this.finalizeRefundAttempt(attempt, remoteRefund, adminUserId, req);
    return {
      attempt_id: attempt.id,
      razorpay_refund_id: remoteRefund.id ?? null,
      status: outcome.status,
      updated: outcome.updated,
      message:
        outcome.status === "PROCESSED"
          ? "Refund confirmed as PROCESSED and ledger updated."
          : outcome.status === "FAILED_DEFINITIVE"
            ? "Refund confirmed as FAILED on Razorpay; lock released."
            : "Refund is still pending confirmation at Razorpay.",
    };
  },

  async resolveOrderContext(orderId: string) {
    let order: any = await findOrderById(orderId);
    let isMasterOrder = false;
    if (order && order.master_order_id) {
      const masterOrder = await findMasterOrderById(order.master_order_id);
      if (masterOrder) {
        order = masterOrder;
        isMasterOrder = true;
      }
    } else if (!order) {
      const masterOrder = await findMasterOrderById(orderId);
      if (!masterOrder) {
        throw new NotFoundError("Order not found.");
      }
      order = masterOrder;
      isMasterOrder = true;
    }
    return {
      order,
      isMasterOrder,
      userIdOwner: order.user_id,
      paymentStatus: order.payment_status,
      orderStatus: order.status,
      orderNumber: order.order_number,
      orderTotal: isMasterOrder ? order.total_amount : order.total,
    };
  },

  async retryPayment(userId: string, orderId: string, _req: Request) {
    const { order, isMasterOrder, userIdOwner, paymentStatus, orderStatus, orderNumber, orderTotal } = await this.resolveOrderContext(orderId);
    const isOwner = userIdOwner === userId;
    const isAssignedDelivery = isAssignedDeliveryPartner(order, _req.user);
    if (!isOwner && !isAssignedDelivery) {
      throw new ApiError(HttpStatus.FORBIDDEN, "You do not own this order.", { code: "FORBIDDEN" });
    }
    if (TERMINAL_PAYMENT_STATUSES.has(paymentStatus)) {
      throw new ApiError(HttpStatus.BAD_REQUEST, "This order is already paid or refunded.", { code: "ALREADY_PAID" });
    }
    if (!RETRYABLE_ORDER_STATUSES.has(orderStatus)) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        `This order cannot be retried in status ${orderStatus}. Please place a new order.`,
        { code: "ORDER_NOT_RETRYABLE" }
      );
    }
    if (isMasterOrder && Array.isArray(order.orders)) {
      const blockedSub = order.orders.find((s: any) => !RETRYABLE_ORDER_STATUSES.has(s.status));
      if (blockedSub) {
        throw new ApiError(
          HttpStatus.BAD_REQUEST,
          `Sub-order #${blockedSub.order_number} cannot be retried in status ${blockedSub.status}. Please place a new order.`,
          { code: "ORDER_NOT_RETRYABLE" }
        );
      }
    }

    const existingPayment = isMasterOrder 
      ? await paymentRepo.findByMasterOrderId(order.id)
      : await paymentRepo.findByOrderId(order.id);
      
    const amountToCharge = Number(existingPayment?.amount && Number(existingPayment.amount) > 0 ? existingPayment.amount : orderTotal);
    const amountPaise = Math.max(100, Math.round(amountToCharge * 100)); // minimum 1 INR for Razorpay

    const gatewayOrder = await razorpayGateway.createOrder({
      amountPaise,
      currency: "INR",
      receipt: orderNumber,
      notes: {
        order_number: orderNumber,
        user_id: userId,
        retry: "true",
      },
    });

    if (existingPayment) {
      await paymentRepo.updatePayment(existingPayment.id, {
        razorpay_order_id: gatewayOrder.id,
        amount: amountToCharge as any,
        method: "RAZORPAY" as never,
        status: "PENDING",
      });
    } else {
      await paymentRepo.createForOrder({
        order_id: isMasterOrder ? undefined : order.id,
        master_order_id: isMasterOrder ? order.id : undefined,
        amount: amountToCharge,
        method: "RAZORPAY",
        razorpay_order_id: gatewayOrder.id,
      });
    }

    return {
      order_id: order.id,
      order_number: order.order_number,
      amount: amountToCharge,
      currency: "INR",
      razorpay_order_id: gatewayOrder.id,
      key: env.RAZORPAY_KEY_ID || "",
    };
  },

  async generateDynamicOrderQr(userId: string, orderId: string, _req: Request) {
    const { order, isMasterOrder, userIdOwner, paymentStatus, orderNumber, orderTotal } = await this.resolveOrderContext(orderId);
    const isOwner = userIdOwner === userId;
    const isAssignedDelivery = isAssignedDeliveryPartner(order, _req.user);
    const isAdmin = (_req.user?.role || "").toLowerCase() === "admin" || (_req.user?.role || "").toLowerCase() === "super_admin";
    if (!isOwner && !isAssignedDelivery && !isAdmin) {
      throw new ApiError(HttpStatus.FORBIDDEN, "You are not authorized for this order.", { code: "FORBIDDEN" });
    }
    if (paymentStatus === "PAID") {
      return {
        already_paid: true,
        order_id: order.id,
        order_number: orderNumber,
        status: "PAID",
      };
    }

    const existingPayment = isMasterOrder 
      ? await paymentRepo.findByMasterOrderId(order.id)
      : await paymentRepo.findByOrderId(order.id);

    const advAmount = Number((order as any).advance_paid ?? existingPayment?.amount ?? 0);
    const totAmount = Number(orderTotal || 0);
    const isCod = String(order.payment_method || "").toUpperCase() === "COD";
    const isPartialAdvance = !isCod && paymentStatus === "PAID" && advAmount > 0 && advAmount < totAmount;
    const amountToCharge = isPartialAdvance ? Math.max(0, totAmount - advAmount) : totAmount;
    const amountPaise = Math.max(100, Math.round(amountToCharge * 100));

    let qrCode: any = null;
    let paymentLink: any = null;
    if (razorpayGateway.isConfigured()) {
      try {
        qrCode = await razorpayGateway.createQrCode({
          amountPaise,
          name: `Vegamart Order #${orderNumber}`,
          description: `Vegamart Order #${orderNumber}`,
          usage: "single_use",
          fixedAmount: true,
          closeBy: Math.floor(Date.now() / 1000) + 7200,
          notes: {
            order_id: order.id,
            order_number: String(orderNumber),
            is_master: isMasterOrder ? "true" : "false",
          },
        });
      } catch (qrErr: any) {
        log.debug(`[payments] Razorpay Dynamic QR not available/active: ${qrErr?.message}`);
      }

      try {
        paymentLink = await razorpayGateway.createPaymentLink({
          amountPaise,
          currency: "INR",
          description: `Vegamart Order #${orderNumber}`,
          reference_id: `ord_${order.id.replace(/-/g, "").substring(0, 16)}_${Date.now()}`,
          notes: {
            order_id: order.id,
            order_number: String(orderNumber),
            is_master: isMasterOrder ? "true" : "false",
          },
          customer: {
            name: (order as any).customer?.name || "Customer",
            contact: (order as any).customer?.phone || undefined,
            email: (order as any).customer?.email || undefined,
          },
          upi_link: true,
        });
      } catch (linkErr: any) {
        log.warn(`[payments] Could not create dynamic Razorpay payment link: ${linkErr?.message}`);
      }

      const prevGw = (existingPayment?.gateway_response ?? {}) as Record<string, any>;
      const attemptAmounts: Record<string, number> = {
        ...(prevGw?.attempt_amounts && typeof prevGw.attempt_amounts === "object" ? prevGw.attempt_amounts : {}),
      };
      if (qrCode?.id) attemptAmounts[qrCode.id] = amountPaise;
      if (paymentLink?.id) attemptAmounts[paymentLink.id] = amountPaise;

      const gwResponse = {
        qr_code_id: qrCode?.id || null,
        qr_image_url: qrCode?.image_url || null,
        payment_link_id: paymentLink?.id || null,
        payment_link_url: paymentLink?.short_url || null,
        attempt_amounts: attemptAmounts,
      };

      if (existingPayment) {
        await paymentRepo.updatePayment(existingPayment.id, {
          razorpay_order_id: paymentLink?.order_id || existingPayment.razorpay_order_id || null,
          amount: amountToCharge as any,
          method: "RAZORPAY" as never,
          status: "PENDING",
          gateway_response: gwResponse as any,
        });
      } else {
        await paymentRepo.createForOrder({
          order_id: isMasterOrder ? undefined : order.id,
          master_order_id: isMasterOrder ? order.id : undefined,
          amount: amountToCharge,
          method: "RAZORPAY",
          razorpay_order_id: paymentLink?.order_id || null,
        });
        const created = isMasterOrder
          ? await paymentRepo.findByMasterOrderId(order.id)
          : await paymentRepo.findByOrderId(order.id);
        if (created) {
          await paymentRepo.updatePayment(created.id, {
            gateway_response: gwResponse as any,
          });
        }
      }

      if (paymentLink?.short_url && userIdOwner) {
        await notificationService.payment(
          userIdOwner,
          `Payment link for Order #${orderNumber}`,
          `Your delivery partner requested payment of ₹${amountToCharge.toFixed(2)}. Tap to pay online: ${paymentLink.short_url}`,
          {
            order_id: order.id,
            order_number: String(orderNumber),
            payment_url: paymentLink.short_url,
            amount: amountToCharge,
          }
        ).catch(() => {});
      }
    }

    const customerPhone = (order as any).customer?.phone || (order as any).address?.phone || null;
    const customerName = (order as any).customer?.name || "Customer";
    const fallbackUrl = `${env.CLIENT_URL || "http://localhost:3000"}/orders/${order.id}/track`;

    // F-19: Never emit a hardcoded fallback VPA or silently route money to a rider's personal UPI ID.
    let activeUpiId: string | null = null;
    try {
      const platformUpiSetting = await settingsRepo.getByKey(SETTING_KEYS.PLATFORM_UPI_ID);
      if (platformUpiSetting?.value && typeof platformUpiSetting.value === "string") {
        const candidate = platformUpiSetting.value.trim();
        if (UPI_VPA_REGEX.test(candidate)) {
          activeUpiId = candidate;
        }
      }
    } catch (e: any) {
      log.debug(`[payments] Could not resolve platform UPI ID: ${e?.message}`);
    }

    const cleanOrderNo = String(orderNumber).replace(/[^a-zA-Z0-9_-]/g, "");
    const upiString = activeUpiId
      ? `upi://pay?pa=${encodeURIComponent(activeUpiId)}&pn=${encodeURIComponent("VegaMart")}&am=${amountToCharge.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Order_${cleanOrderNo}`)}`
      : null;

    return {
      order_id: order.id,
      order_number: orderNumber,
      amount: amountToCharge,
      currency: "INR",
      payment_link_id: paymentLink?.id || null,
      short_url: paymentLink?.short_url || fallbackUrl,
      qr_code_id: qrCode?.id || null,
      qr_image_url: qrCode?.image_url || null,
      razorpay_order_id: paymentLink?.order_id || null,
      status: qrCode?.status || paymentLink?.status || "created",
      customer_phone: customerPhone,
      customer_name: customerName,
      upi_id: activeUpiId,
      upi_string: upiString,
      is_razorpay_active: !!(paymentLink?.short_url || qrCode?.image_url),
    };
  },

  async checkOrderPaymentStatus(userId: string, orderId: string, req: Request) {
    const { order, isMasterOrder, userIdOwner, paymentStatus, orderNumber, orderTotal } = await this.resolveOrderContext(orderId);
    const isOwner = userIdOwner === userId;
    const isAssignedDelivery = isAssignedDeliveryPartner(order, req.user);
    if (!isOwner && !isAssignedDelivery && !isAdminUser(req.user)) {
      throw new ApiError(HttpStatus.FORBIDDEN, "You are not authorized to inspect this order's payment status.", {
        code: "FORBIDDEN",
      });
    }
    if (paymentStatus === "PAID") {
      return {
        paid: true,
        payment_status: "PAID",
        order_id: order.id,
        order_number: orderNumber,
        amount: orderTotal,
      };
    }

    const existingPayment = isMasterOrder
      ? await paymentRepo.findByMasterOrderId(order.id)
      : await paymentRepo.findByOrderId(order.id);

    const gwResponse = existingPayment?.gateway_response as any;
    const qrCodeId = gwResponse?.qr_code_id;
    const paymentLinkId = gwResponse?.payment_link_id;
    const expectedPaise = existingPayment ? expectedAmountPaise(existingPayment.amount.toNumber()) : 0;
    const expectedCurrency = existingPayment?.currency || "INR";

    if (existingPayment && expectedPaise > 0 && razorpayGateway.isConfigured()) {
      // 1. Polling: check dynamic QR code (ONLY finalize on real captured payment matching expected amount!)
      if (qrCodeId) {
        try {
          const qrDetails = await razorpayGateway.fetchQrCode(qrCodeId);
          const qrAttemptPaise = gwResponse?.attempt_amounts?.[qrCodeId]
            ? Number(gwResponse.attempt_amounts[qrCodeId])
            : expectedPaise;
          if (
            qrDetails &&
            qrAttemptPaise === expectedPaise &&
            (qrDetails.payments_amount_received >= expectedPaise || qrDetails.payments_count_received > 0)
          ) {
            const qrPayments = await razorpayGateway.fetchQrCodePayments(qrCodeId);
            const captured = qrPayments?.items?.find((p: any) =>
              matchesCapturedAmountAndCurrency(p, expectedPaise, expectedCurrency)
            );
            if (captured) {
              await this.finalizePaymentAsPaid({
                payment: existingPayment,
                razorpayPaymentId: captured.id,
                gatewayResponse: { qr_code: qrDetails, payment: captured },
                source: "polling:qr_code",
              });
              return {
                paid: true,
                payment_status: "PAID",
                order_id: order.id,
                order_number: orderNumber,
                amount: orderTotal,
                razorpay_payment_id: captured.id,
              };
            }
          }
        } catch (err: any) {
          log.debug(`[payments] Polling QR code error: ${err?.message}`);
        }
      }

      // 2. Polling: check Razorpay payment link (verify actual captured payment entity & exact amount!)
      if (paymentLinkId) {
        try {
          const plink = await razorpayGateway.fetchPaymentLink(paymentLinkId);
          const linkAttemptPaise = gwResponse?.attempt_amounts?.[paymentLinkId]
            ? Number(gwResponse.attempt_amounts[paymentLinkId])
            : expectedPaise;
          if (plink && linkAttemptPaise === expectedPaise && Array.isArray(plink.payments)) {
            for (const candidate of plink.payments) {
              const pid = candidate?.payment_id || candidate?.id;
              if (!isRealGatewayPaymentId(pid)) continue;
              let verifiedEntity: CapturedPaymentEntity | null =
                typeof candidate?.amount === "number" && candidate?.status ? candidate : null;
              if (!verifiedEntity) {
                verifiedEntity = await razorpayGateway.fetchPayment(pid).catch(() => null);
              }
              if (matchesCapturedAmountAndCurrency(verifiedEntity, expectedPaise, expectedCurrency)) {
                await this.finalizePaymentAsPaid({
                  payment: existingPayment,
                  razorpayPaymentId: pid,
                  gatewayResponse: { payment_link: plink, payment: verifiedEntity },
                  source: "polling:payment_link",
                });
                return {
                  paid: true,
                  payment_status: "PAID",
                  order_id: order.id,
                  order_number: orderNumber,
                  amount: orderTotal,
                  razorpay_payment_id: pid,
                };
              }
            }
          }
        } catch (err: any) {
          log.debug(`[payments] Polling payment link error: ${err?.message}`);
        }
      }

      // 3. Polling: check standard Razorpay order if razorpay_order_id exists
      if (existingPayment.razorpay_order_id) {
        try {
          const rzpPayments = await razorpayGateway.fetchOrderPayments(existingPayment.razorpay_order_id);
          const successful = rzpPayments?.items?.find((p: any) =>
            matchesCapturedAmountAndCurrency(p, expectedPaise, expectedCurrency)
          );
          if (successful) {
            await this.finalizePaymentAsPaid({
              payment: existingPayment,
              razorpayPaymentId: successful.id,
              gatewayResponse: successful,
              source: "polling:razorpay_order",
            });
            return {
              paid: true,
              payment_status: "PAID",
              order_id: order.id,
              order_number: orderNumber,
              amount: orderTotal,
              razorpay_payment_id: successful.id,
            };
          }
        } catch (err: any) {
          log.debug(`[payments] Polling Razorpay order error: ${err?.message}`);
        }
      }
    }

    const freshOrder = isMasterOrder 
      ? await findMasterOrderById(order.id)
      : await findOrderById(order.id);

    const isPaid = freshOrder?.payment_status === "PAID";
    return {
      paid: isPaid,
      payment_status: freshOrder?.payment_status || paymentStatus,
      order_id: order.id,
      order_number: orderNumber,
      amount: orderTotal,
    };
  },

  async switchToCod(userId: string, orderId: string, _req: Request) {
    const { order, isMasterOrder, userIdOwner, paymentStatus, orderStatus, orderTotal, orderNumber } = await this.resolveOrderContext(orderId);
    if (userIdOwner !== userId) {
      throw new ApiError(HttpStatus.FORBIDDEN, "You do not own this order.", { code: "FORBIDDEN" });
    }
    if (TERMINAL_PAYMENT_STATUSES.has(paymentStatus)) {
      throw new ApiError(HttpStatus.BAD_REQUEST, "This order is already paid or refunded.", { code: "ALREADY_PAID" });
    }
    if (!RETRYABLE_ORDER_STATUSES.has(orderStatus)) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        `Order cannot be switched to Cash on Delivery in status ${orderStatus}.`,
        { code: "INVALID_ORDER_STATE" }
      );
    }
    if (isMasterOrder && Array.isArray(order.orders)) {
      const blockedSub = order.orders.find((s: any) => !RETRYABLE_ORDER_STATUSES.has(s.status));
      if (blockedSub) {
        throw new ApiError(
          HttpStatus.BAD_REQUEST,
          `Sub-order #${blockedSub.order_number} cannot be switched to Cash on Delivery in status ${blockedSub.status}.`,
          { code: "INVALID_ORDER_STATE" }
        );
      }
    }

    // Switch payment method to COD and set order status to PENDING
    if (isMasterOrder) {
      await updateMasterOrderStatus(order.id, "PENDING" as MasterOrderStatus);
      if (order.orders) {
        for (const sub of order.orders) {
          await orderRepo.updateOrder(sub.id, {
            payment_method: "COD",
            payment_status: "PENDING",
            status: "PENDING",
          });
          await orderRepo.updateOrderStatus(sub.id, {
            status: "PENDING",
            note: "Switched to Cash on Delivery after online payment failure/cancellation.",
            actorType: "customer",
          });
        }
      }
    } else {
      await orderRepo.updateOrder(order.id, {
        payment_method: "COD",
        payment_status: "PENDING",
        status: "PENDING",
      });

      await orderRepo.updateOrderStatus(order.id, {
        status: "PENDING",
        note: "Switched to Cash on Delivery after online payment failure/cancellation.",
        actorType: "customer",
      });
    }

    const existingPayment = isMasterOrder 
      ? await paymentRepo.findByMasterOrderId(order.id)
      : await paymentRepo.findByOrderId(order.id);

    if (existingPayment) {
      await paymentRepo.updatePayment(existingPayment.id, {
        method: "COD" as never,
        status: "PENDING",
      });
    }

    // Notify customer and vendor
    await notificationService.orderStatus(
      userId,
      orderNumber,
      "Switched to Cash on Delivery 💵",
      `Your order #${orderNumber} has been switched to Cash on Delivery. Please pay ₹${Number(orderTotal).toFixed(2)} when your order arrives.`,
      { order_id: isMasterOrder ? (order.orders?.[0]?.id || order.id) : order.id }
    );

    if (order.vendor?.user_id) {
      await notificationService.vendor(
        order.vendor.user_id,
        "Order Switched to COD 💵",
        `Customer switched Order #${order.order_number} to Cash on Delivery (₹${Number(order.total).toFixed(2)}).`,
        {
          order_id: order.id,
          order_number: order.order_number,
          total: Number(order.total),
          payment_method: "COD",
        }
      );
    }

    return {
      success: true,
      order_id: order.id,
      order_number: order.order_number,
      payment_method: "COD",
      total: Number(order.total),
      message: "Order successfully switched to Cash on Delivery!",
    };
  },

  async recordPaymentFailure(
    userId: string,
    orderId: string,
    input: { reason?: string; error_code?: string; error_description?: string },
    _req: Request
  ) {
    const { order, isMasterOrder, userIdOwner, orderNumber, orderTotal } = await this.resolveOrderContext(orderId);
    if (userIdOwner !== userId) {
      throw new ApiError(HttpStatus.FORBIDDEN, "You do not own this order.", { code: "FORBIDDEN" });
    }

    const existingPayment = isMasterOrder
      ? await paymentRepo.findByMasterOrderId(order.id)
      : await paymentRepo.findByOrderId(order.id);
    if (existingPayment) {
      if (TERMINAL_PAYMENT_STATUSES.has(existingPayment.status)) {
        return {
          recorded: false,
          order_id: order.id,
          status: existingPayment.status,
          advice: "Payment is already settled or refunded; failure callback was ignored.",
        };
      }
      await prisma.payment.updateMany({
        where: { id: existingPayment.id, status: { in: ["PENDING", "INITIATED", "FAILED"] } },
        data: {
          status: "FAILED",
          failure_reason: input.error_description || input.reason || "Payment declined/cancelled",
        },
      });
    }

    const targetOrders = isMasterOrder && Array.isArray(order.orders) ? order.orders : [order];
    for (const sub of targetOrders) {
      await orderRepo.updateOrderStatus(sub.id, {
        status: sub.status === "PENDING" ? "PENDING" : sub.status,
        note: `Payment attempt failed: ${input.error_description || input.reason || "Gateway Error"} (Code: ${input.error_code || "UNKNOWN"})`,
        actorType: "system",
      });
    }

    await notificationService.payment(
      userId,
      "Payment Incomplete ⚠️",
      `Payment of ₹${Number(orderTotal).toFixed(2)} for order #${orderNumber} was incomplete or declined. If your bank deducted any amount, it will be automatically refunded within 3-5 days. You can retry or switch to COD anytime.`,
      { order_id: targetOrders[0]?.id ?? order.id }
    );

    return {
      recorded: true,
      order_id: order.id,
      status: "FAILED",
      advice: "If money was deducted, it will be auto-refunded to your bank in 3-5 business days. You can retry or switch to COD.",
    };
  },

  async initiateCheckoutPayment(userId: string, input: InitiateCheckoutPaymentBody, req: Request) {
    return checkoutService.initiateOnlinePayment(userId, input, req);
  },

  async verifyAndCreateOrder(
    userId: string,
    input: {
      razorpay_order_id: string;
      razorpay_payment_id: string;
      razorpay_signature: string;
      checkout_payload: InitiateCheckoutPaymentBody;
    },
    req: Request
  ) {
    // 1. Cryptographically verify signature using secret
    const valid = razorpayGateway.verifySignature({
      orderId: input.razorpay_order_id,
      paymentId: input.razorpay_payment_id,
      signature: input.razorpay_signature,
    });
    if (!valid) {
      throw new ApiError(HttpStatus.BAD_REQUEST, "Invalid payment signature.", { code: "INVALID_SIGNATURE" });
    }

    // 2. Load server-authoritative checkout session if present (F-01 / F-15)
    const session = await prisma.checkoutSession.findUnique({
      where: { razorpay_order_id: input.razorpay_order_id },
    });
    if (session && session.user_id !== userId) {
      throw new ApiError(HttpStatus.FORBIDDEN, "You do not own this checkout session.", { code: "FORBIDDEN" });
    }
    if (session?.status === "CONSUMED" && session.master_order_id) {
      const existingMaster = await findMasterOrderById(session.master_order_id);
      if (existingMaster) {
        return {
          summary: { total: Number(existingMaster.total_amount) },
          orders: (existingMaster.orders || []).map((o: any) => ({ order: o, payment: null })),
          master_order_id: existingMaster.id,
        };
      }
    }

    // 3. Fail closed: BOTH payment and order entities MUST be fetched from Razorpay (F-01)
    let entity: CapturedPaymentEntity;
    let gatewayOrder: any;
    try {
      [entity, gatewayOrder] = await Promise.all([
        razorpayGateway.fetchPayment(input.razorpay_payment_id),
        razorpayGateway.fetchOrder(input.razorpay_order_id),
      ]);
    } catch (e) {
      log.error(`[payment] Failed to verify payment ${input.razorpay_payment_id} with Razorpay: ${String(e)}`);
      throw new ApiError(
        HttpStatus.BAD_GATEWAY,
        "Unable to confirm payment with the payment gateway right now. Please retry shortly; if money was deducted it is safe.",
        { code: "PAYMENT_VERIFICATION_FAILED" }
      );
    }

    if (!entity || !entity.id || !entity.order_id || typeof entity.amount !== "number" || !gatewayOrder) {
      throw new ApiError(HttpStatus.BAD_GATEWAY, "Incomplete gateway verification data. Please retry.", {
        code: "PAYMENT_VERIFICATION_FAILED",
      });
    }
    if (entity.order_id !== input.razorpay_order_id) {
      throw new ApiError(HttpStatus.BAD_REQUEST, "Payment does not belong to this checkout session.", {
        code: "PAYMENT_ORDER_MISMATCH",
      });
    }
    if (entity.currency !== "INR" || (gatewayOrder.currency && gatewayOrder.currency !== "INR")) {
      throw new ApiError(HttpStatus.BAD_REQUEST, "Payment currency must be INR.", {
        code: "PAYMENT_CURRENCY_MISMATCH",
      });
    }
    // F-17: Never fulfill merely authorized (uncaptured) payments
    if (entity.status === "authorized") {
      throw new ApiError(
        HttpStatus.CONFLICT,
        "Payment is authorized but not yet captured. Please wait a moment for capture confirmation.",
        { code: "PAYMENT_PENDING_CAPTURE" }
      );
    }
    if (!ACCEPTABLE_PAYMENT_STATUSES.has(entity.status ?? "")) {
      throw new ApiError(HttpStatus.BAD_REQUEST, `Payment status is not acceptable (${entity.status}).`, {
        code: "PAYMENT_STATUS_NOT_ACCEPTABLE",
      });
    }

    // Bind Razorpay order notes strictly to caller and intended payment_type
    const orderNotes = gatewayOrder.notes ?? {};
    if (orderNotes.user_id && orderNotes.user_id !== userId) {
      throw new ApiError(HttpStatus.FORBIDDEN, "This payment belongs to a different account.", {
        code: "FORBIDDEN",
      });
    }

    const effectivePayload: InitiateCheckoutPaymentBody = session
      ? (session.checkout_payload as unknown as InitiateCheckoutPaymentBody)
      : input.checkout_payload;
    const expectedPaymentType = session?.payment_type ?? effectivePayload.payment_type ?? "FULL";
    if (orderNotes.payment_type && orderNotes.payment_type !== expectedPaymentType) {
      throw new ApiError(HttpStatus.BAD_REQUEST, "Payment type mismatch for this checkout session.", {
        code: "PAYMENT_TYPE_MISMATCH",
      });
    }

    // Compute authoritative expected amount in paise BEFORE touching cart or committing orders
    let expectedPaise: number;
    if (session) {
      expectedPaise = session.expected_amount_paise;
    } else {
      const computed = await checkoutService.computeOnlinePaymentAmount(userId, effectivePayload);
      expectedPaise = computed.amountPaise;
    }

    if (entity.amount !== expectedPaise || gatewayOrder.amount !== expectedPaise) {
      if (session) {
        await prisma.checkoutSession.updateMany({
          where: { id: session.id, status: { in: ["CREATED", "CAPTURE_ORPHANED"] } },
          data: {
            status: "MISMATCH_REVIEW",
            razorpay_payment_id: input.razorpay_payment_id,
            failure_reason: `Amount mismatch: expected ${expectedPaise} paise, received payment=${entity.amount} / order=${gatewayOrder.amount}`,
          },
        });
      }
      log.error("[ALERT][PAYMENT_MISMATCH] Captured payment amount differs from server checkout total", {
        userId,
        razorpayOrderId: input.razorpay_order_id,
        razorpayPaymentId: input.razorpay_payment_id,
        expectedPaise,
        paymentAmountPaise: entity.amount,
        orderAmountPaise: gatewayOrder.amount,
      });
      await auditService.record(
        {
          userId,
          actorType: "system",
          action: AUDIT_ACTIONS.PAYMENT_VERIFIED,
          entityType: "checkout_session",
          entityId: session?.id ?? input.razorpay_order_id,
          newValues: {
            status: "MISMATCH_REVIEW",
            razorpay_order_id: input.razorpay_order_id,
            razorpay_payment_id: input.razorpay_payment_id,
            expected_paise: expectedPaise,
            received_payment_paise: entity.amount,
            received_order_paise: gatewayOrder.amount,
          },
        },
        req
      );
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        "Paid amount does not match your order total. Your payment has been logged for manual review.",
        { code: "PAYMENT_AMOUNT_MISMATCH" }
      );
    }

    // 4. Atomically create the Order & Payment in DB with status PAID
    return checkoutService.placeOrderWithVerifiedPayment(
      userId,
      effectivePayload,
      {
        razorpay_order_id: input.razorpay_order_id,
        razorpay_payment_id: input.razorpay_payment_id,
        razorpay_signature: input.razorpay_signature,
      },
      req,
      {
        checkoutSessionId: session?.id,
        expectedAmountPaise: expectedPaise,
      }
    );
  },
};
