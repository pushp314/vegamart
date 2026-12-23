-- AlterTable: Safe additive columns to preserve customer-selected product image
-- across cart items and historical order item snapshots.
ALTER TABLE "cart_items"
  ADD COLUMN IF NOT EXISTS "selected_image_id" UUID,
  ADD COLUMN IF NOT EXISTS "selected_image_url" VARCHAR(500);

ALTER TABLE "order_items"
  ADD COLUMN IF NOT EXISTS "selected_image_id" UUID;
