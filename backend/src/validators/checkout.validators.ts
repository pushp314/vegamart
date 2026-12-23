import { z } from "zod";

const paymentMethodEnum = z.enum(["RAZORPAY", "COD"]);

export const checkoutPreviewSchema = z.object({
  vendor_id: z.string().uuid("vendor_id must be a valid UUID.").optional(),
  address_id: z.string().uuid().optional(),
  coupon_code: z.string().trim().min(1).max(50).optional(),
  delivery_slot: z.string().trim().max(60).optional(),
  delivery_option: z.string().trim().max(50).optional(),
  payment_method: z.string().trim().max(50).optional(),
  items: z
    .array(
      z.object({
        product_id: z.string().uuid(),
        quantity: z.coerce.number().int().min(1).max(50),
        selected_unit: z.string().trim().min(1).max(50).optional(),
        selected_image_id: z.string().uuid("selected_image_id must be a valid UUID.").optional().nullable(),
        selected_image_url: z.string().trim().url("selected_image_url must be a valid URL.").max(500).optional().nullable(),
      })
    )
    .min(1)
    .max(100)
    .optional(),
}).strict();

export const placeOrderSchema = z.object({
  vendor_id: z.string().uuid("vendor_id must be a valid UUID.").optional(),
  address_id: z.string().uuid("address_id must be a valid UUID."),
  coupon_code: z.string().trim().min(1).max(50).optional(),
  delivery_slot: z.string().trim().max(60).optional(),
  delivery_option: z.string().trim().max(50).optional(),
  payment_method: paymentMethodEnum.default("RAZORPAY"),
  payment_type: z.enum(["FULL", "ADVANCE"]).default("FULL").optional(),
  idempotency_key: z.string().trim().min(8).max(120).optional(),
}).strict();

export const createOrderFromCartSchema = z.object({
  vendor_id: z.string().uuid("vendor_id must be a valid UUID.").optional(),
  address_id: z.string().uuid("address_id must be a valid UUID."),
  coupon_code: z.string().trim().min(1).max(50).optional(),
  delivery_option: z.string().trim().max(50).optional(),
  payment_method: z
    .enum(["upi", "card", "cod", "RAZORPAY", "COD"])
    .default("RAZORPAY")
    .transform((value) => (value === "cod" || value === "COD" ? "COD" : "RAZORPAY")),
  payment_type: z.enum(["FULL", "ADVANCE"]).default("FULL").optional(),
  delivery_slot: z.string().trim().max(60).optional(),
  idempotency_key: z.string().trim().min(8).max(120).optional(),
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

export type CheckoutPreviewBody = z.infer<typeof checkoutPreviewSchema>;
export type PlaceOrderBody = z.infer<typeof placeOrderSchema>;
export type CreateOrderFromCartBody = z.infer<typeof createOrderFromCartSchema>;
