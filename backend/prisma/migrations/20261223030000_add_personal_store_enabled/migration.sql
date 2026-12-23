-- VEGAMART-006: Admin-controlled personal storefront activation flag on vendor_profiles
ALTER TABLE "vendor_profiles"
ADD COLUMN "personal_store_enabled" BOOLEAN NOT NULL DEFAULT false;
