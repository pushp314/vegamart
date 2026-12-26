import { z } from "zod";

export const verifyPaymentSchema = z.object({
  razorpay_order_id: z.string().min(1, "razorpay_order_id is required.").max(64),
  razorpay_payment_id: z.string().min(1, "razorpay_payment_id is required.").max(64),
  razorpay_signature: z.string().min(1, "razorpay_signature is required.").max(255),
}).strict();

export const orderIdParamsSchema = z.object({
  order_id: z.string().trim().min(1, "order_id is required.").max(64),
}).strict();

export const refundPaymentSchema = z.object({
  amount: z.coerce
    .number()
    .finite("Refund amount must be a valid number.")
    .positive("Refund amount must be greater than ₹0.")
    .optional(),
  confirm_amount: z.coerce
    .number()
    .finite("Confirmed refund amount must be a valid number.")
    .positive("Confirmed refund amount must be greater than ₹0.")
    .optional(),
  reason: z
    .string()
    .trim()
    .min(3, "Refund reason must be at least 3 characters.")
    .max(255, "Refund reason must be 255 characters or fewer.")
    .optional(),
  idempotency_key: z.string().trim().min(8).max(128).optional(),
}).strict();

export const initiateCheckoutPaymentSchema = z.object({
  vendor_id: z.string().uuid("vendor_id must be a valid UUID.").optional(),
  address_id: z.string().uuid("address_id must be a valid UUID."),
  coupon_code: z.string().trim().min(1).max(50).optional(),
  payment_method: z.string().optional(),
  payment_type: z.enum(["FULL", "ADVANCE"]).default("FULL").optional(),
  delivery_slot: z.string().trim().max(60).optional(),
  delivery_option: z.string().trim().max(50).optional(),
  items: z
    .array(
      z.object({
        product_id: z.string().uuid(),
        quantity: z.number().int().min(1).max(50),
        selected_unit: z.string().trim().min(1).max(50).optional(),
        selected_image_id: z.string().uuid("selected_image_id must be a valid UUID.").optional().nullable(),
        selected_image_url: z.string().trim().url("selected_image_url must be a valid URL.").max(500).optional().nullable(),
      })
    )
    .min(1, "Cart is empty."),
}).strict();

export const verifyAndCreateOrderSchema = z.object({
  razorpay_order_id: z.string().min(1, "razorpay_order_id is required.").max(64),
  razorpay_payment_id: z.string().min(1, "razorpay_payment_id is required.").max(64),
  razorpay_signature: z.string().min(1, "razorpay_signature is required.").max(255),
  checkout_payload: initiateCheckoutPaymentSchema,
}).strict();

export type VerifyPaymentBody = z.infer<typeof verifyPaymentSchema>;
export type RefundPaymentBody = z.infer<typeof refundPaymentSchema>;
export type InitiateCheckoutPaymentBody = z.infer<typeof initiateCheckoutPaymentSchema>;
export type VerifyAndCreateOrderBody = z.infer<typeof verifyAndCreateOrderSchema>;
