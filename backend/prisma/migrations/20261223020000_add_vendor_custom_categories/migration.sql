-- CreateTable: Vendor-specific custom storefront categories
CREATE TABLE IF NOT EXISTS "vendor_custom_categories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vendor_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "image_url" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vendor_custom_categories_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "vendor_custom_categories_vendor_id_idx"
  ON "vendor_custom_categories"("vendor_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "vendor_custom_categories_vendor_id_name_key"
  ON "vendor_custom_categories"("vendor_id", "name");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'vendor_custom_categories_vendor_id_fkey'
  ) THEN
    ALTER TABLE "vendor_custom_categories"
      ADD CONSTRAINT "vendor_custom_categories_vendor_id_fkey"
      FOREIGN KEY ("vendor_id") REFERENCES "vendor_profiles"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AlterTable: Optional reference from Product to VendorCustomCategory (preserving marketplace category_id)
ALTER TABLE "products"
  ADD COLUMN IF NOT EXISTS "vendor_custom_category_id" UUID;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "products_vendor_custom_category_id_idx"
  ON "products"("vendor_custom_category_id");

-- AddForeignKey (SET NULL on category delete so products are never deleted)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'products_vendor_custom_category_id_fkey'
  ) THEN
    ALTER TABLE "products"
      ADD CONSTRAINT "products_vendor_custom_category_id_fkey"
      FOREIGN KEY ("vendor_custom_category_id") REFERENCES "vendor_custom_categories"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
