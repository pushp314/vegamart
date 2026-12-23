import { z } from "zod";

export const vendorCustomCategoryParamsSchema = z
  .object({
    custom_category_id: z.string().uuid("custom_category_id must be a valid UUID."),
  })
  .strict();

export const createVendorCustomCategorySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Category name is required.")
      .max(120, "Category name must be 120 characters or fewer."),
    image_url: z
      .string()
      .trim()
      .url("image_url must be a valid URL.")
      .max(500)
      .optional()
      .nullable(),
  })
  .strict();

export const updateVendorCustomCategorySchema = createVendorCustomCategorySchema.partial();

export type CreateVendorCustomCategoryBody = z.infer<typeof createVendorCustomCategorySchema>;
export type UpdateVendorCustomCategoryBody = z.infer<typeof updateVendorCustomCategorySchema>;
