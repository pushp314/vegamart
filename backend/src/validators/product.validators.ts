import { z } from "zod";

import { MAX_PAGE_SIZE } from "../constants";

export const productIdParamsSchema = z.object({
  product_id: z.string().uuid("product_id must be a valid UUID."),
}).strict();

export const getProductQuerySchema = z.object({
  vendor_id: z.string().uuid("vendor_id must be a valid UUID.").optional(),
}).strict();

export const productImageIdParamsSchema = z.object({
  product_id: z.string().uuid("product_id must be a valid UUID."),
  image_id: z.string().uuid("image_id must be a valid UUID."),
}).strict();

export const productVariantSchema = z
  .object({
    unit: z.string().trim().min(1).max(50),
    price: z.coerce.number().min(0),
    mrp: z.coerce.number().min(0).optional().nullable(),
  })
  .strict();

export const createProductSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(160),
  category_id: z.string().uuid("category_id must be a valid UUID."),
  subcategory_id: z.string().uuid("subcategory_id must be a valid UUID.").optional().nullable(),
  vendor_custom_category_id: z
    .string()
    .uuid("vendor_custom_category_id must be a valid UUID.")
    .optional()
    .nullable(),
  description: z.string().max(5000).optional().nullable(),
  price: z.coerce.number().min(0),
  mrp: z.coerce.number().min(0).optional().nullable(),
  tax_rate: z.coerce.number().min(0).max(100).optional(),
  unit: z.string().trim().min(1).max(50),
  variants: z.array(productVariantSchema).max(20).optional(),
  tag: z.string().trim().max(60).optional().nullable(),
  is_active: z.boolean().optional(),
  is_featured: z.boolean().optional(),
  is_vegetarian: z.boolean().optional().nullable(),
  stock: z.coerce.number().int().min(0).optional(),
}).strict();

export const updateProductSchema = createProductSchema.partial();

export const productImageSchema = z.object({
  url: z.string().url("url must be a valid URL.").max(500),
  alt_text: z.string().max(255).optional().nullable(),
  is_primary: z.boolean().optional(),
}).strict();

export const productImagesSchema = z.object({
  images: z.array(productImageSchema).min(1, "At least one image is required.").max(10),
}).strict();

export const setPrimaryImageSchema = z.object({
  image_id: z.string().uuid("image_id must be a valid UUID."),
}).strict();

export const listProductsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  per_page: z.coerce.number().int().min(1).max(200).optional(),
  q: z.string().trim().max(160).optional(),
  city: z.string().trim().max(100).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  vendor_id: z.string().uuid("vendor_id must be a valid UUID.").optional(),
  category_id: z.string().uuid("category_id must be a valid UUID.").optional(),
  subcategory_id: z.string().uuid("subcategory_id must be a valid UUID.").optional(),
  vendor_custom_category_id: z
    .string()
    .uuid("vendor_custom_category_id must be a valid UUID.")
    .optional(),
  vendor_category_id: z.string().uuid("vendor_category_id must be a valid UUID.").optional(),
  vendor_category: z.string().trim().max(120).optional(),
  min_price: z.coerce.number().min(0).optional(),
  max_price: z.coerce.number().min(0).optional(),
  brand: z.string().trim().max(80).optional(),
  is_vegetarian: z.enum(["true", "false"]).optional(),
  is_available: z.enum(["true", "false"]).optional(),
  tag: z.string().trim().max(60).optional(),
  sort: z
    .enum(["relevance", "price_asc", "price_desc", "name_asc", "name_desc", "rating", "newest", "popularity"])
    .optional(),
  // Homepage-specific parameters
  products_per_vendor: z.coerce.number().int().min(1).max(20).optional(),
  vendor_is_open: z.enum(["true", "false"]).optional(),
}).strict();

export const vendorProductsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  per_page: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
  q: z.string().trim().max(160).optional(),
  include_inactive: z.enum(["true", "false"]).optional(),
  vendor_custom_category_id: z
    .string()
    .uuid("vendor_custom_category_id must be a valid UUID.")
    .optional(),
}).strict();

export const createReviewSchema = z.object({
  rating: z.coerce.number().int().min(1, "Rating must be between 1 and 5.").max(5, "Rating must be between 1 and 5."),
  title: z.string().trim().max(140).optional().nullable(),
  comment: z.string().trim().max(5000).optional().nullable(),
  order_id: z.string().uuid("order_id must be a valid UUID.").optional().nullable(),
}).strict();

export type CreateProductBody = z.infer<typeof createProductSchema>;
export type UpdateProductBody = z.infer<typeof updateProductSchema>;
export type CreateReviewBody = z.infer<typeof createReviewSchema>;
