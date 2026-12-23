-- CreateTable: Vendor-owned social media links
CREATE TABLE IF NOT EXISTS "vendor_social_links" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vendor_id" UUID NOT NULL,
    "platform" VARCHAR(40) NOT NULL,
    "label" VARCHAR(120),
    "url" VARCHAR(500) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vendor_social_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "vendor_social_links_vendor_id_sort_order_idx"
  ON "vendor_social_links"("vendor_id", "sort_order");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "vendor_social_links_vendor_id_is_active_idx"
  ON "vendor_social_links"("vendor_id", "is_active");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'vendor_social_links_vendor_id_fkey'
  ) THEN
    ALTER TABLE "vendor_social_links"
      ADD CONSTRAINT "vendor_social_links_vendor_id_fkey"
      FOREIGN KEY ("vendor_id") REFERENCES "vendor_profiles"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
