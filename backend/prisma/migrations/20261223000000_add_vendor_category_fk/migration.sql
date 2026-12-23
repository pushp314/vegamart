-- Add nullable category_id FK on vendor_profiles referencing categories(id)
ALTER TABLE "vendor_profiles" ADD COLUMN IF NOT EXISTS "category_id" UUID;

CREATE INDEX IF NOT EXISTS "vendor_profiles_category_id_idx" ON "vendor_profiles"("category_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'vendor_profiles_category_id_fkey'
  ) THEN
    ALTER TABLE "vendor_profiles"
      ADD CONSTRAINT "vendor_profiles_category_id_fkey"
      FOREIGN KEY ("category_id") REFERENCES "categories"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- Safe, idempotent backfill: only assign category_id when a vendor's legacy
-- category text uniquely matches a single non-deleted category's normalized
-- name or slug (case-insensitive, trimmed, collapsed whitespace).
-- Ambiguous or unmatched legacy categories are left NULL intentionally.
WITH normalized_cats AS (
  SELECT
    id,
    LOWER(TRIM(REGEXP_REPLACE(name, '\s+', ' ', 'g'))) AS norm_name,
    LOWER(TRIM(REGEXP_REPLACE(slug, '\s+', ' ', 'g'))) AS norm_slug
  FROM "categories"
  WHERE "deleted_at" IS NULL
),
vendor_matches AS (
  SELECT
    vp.id AS vendor_id,
    nc.id AS matched_category_id,
    COUNT(*) OVER (PARTITION BY vp.id) AS match_count
  FROM "vendor_profiles" vp
  JOIN normalized_cats nc
    ON LOWER(TRIM(REGEXP_REPLACE(vp.category, '\s+', ' ', 'g'))) IN (nc.norm_name, nc.norm_slug)
  WHERE vp."category_id" IS NULL
    AND vp."category" IS NOT NULL
    AND TRIM(vp."category") <> ''
)
UPDATE "vendor_profiles" vp
SET "category_id" = vm.matched_category_id
FROM vendor_matches vm
WHERE vp.id = vm.vendor_id
  AND vm.match_count = 1;
