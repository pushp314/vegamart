# VEGAMART-001 Completion Report: Marketplace Category Filtering and Data Integrity

## 1. Root Causes Identified

1. **Unlinked free-text vendor category storage:** `VendorProfile.category` stored a nullable free-text string (`VarChar(120)`) with no foreign-key link to `Category`, allowing drift, casing/whitespace mismatches, and broken associations when marketplace categories were renamed.
2. **Product-based vendor filtering & filter overwrite in `vendor.repository.ts`:** Vendor category filtering previously constrained `where.products = { some: ... }` and risked overwriting `OR` search conditions (`q`) with category conditions instead of combining them via `AND`. Vendors without products in an identically named product category could be excluded, and `"all"` was not consistently ignored.
3. **Mixing marketplace vendor category browsing with internal `Product.category_id`:** Homepage and category Products tabs filtered by `Product.category_id` (product-level internal category) instead of the vendor's assigned marketplace category, causing products from a vendor registered in one marketplace category (e.g., Mobile & Electronics) to appear under unrelated marketplace categories (or fail to appear under their vendor's category).
4. **Missing `subcategory_id` / `category_id` / `vendor_category_id` request validation:** `categories.$categorySlug.tsx` sent `subcategory_id` to `GET /vendors`, which was rejected or stripped by strict Zod validation in `vendor.validators.ts`; `GET /vendors/nearby` lacked `category_id` validation; and `GET /products` lacked `vendor_category_id` / `vendor_category` filtering parameters.
5. **Frontend category defaults, labels, and query-key gaps:**
   - Vendor onboarding/creation (`become-vendor.tsx`, `AdminCreatePartner.tsx`) defaulted or restricted category values instead of cleanly submitting `category_id` and `category` from live marketplace categories (including previously hardcoded `"vegetables"` fallback behavior).
   - Vendor and admin management UIs (`VendorSettings.tsx`, `VendorMembershipModal.tsx`, `AdminVendors.tsx`) lacked unified canonical category selection/display (`vendor_category?.name || category`).
   - Category/vendor/product browse pages (`categories.$categorySlug.tsx`, `vendors.index.tsx`, `products.tsx`, `index.tsx`) had inconsistent `"All"` reset handling, query keys missing category/subcategory/city dimensions, missing `/categories/all` support, and un-deduplicated results.

---

## 2. Database Schema Changes

File: `backend/prisma/schema.prisma`

- Added nullable foreign key column on `VendorProfile`:
  - `category_id String? @db.Uuid`
  - `vendor_category Category? @relation(fields: [category_id], references: [id], onDelete: SetNull)`
  - `@@index([category_id])`
- Added inverse relation on `Category`:
  - `vendors VendorProfile[]`
- **Preserved for backward compatibility & non-regression:**
  - `VendorProfile.category` (`String? @db.VarChar(120)`) was preserved alongside `category_id`.
  - `Product.category_id` and all existing product/order/payment models were left unchanged.

---

## 3. Migration Information

Verified against local development PostgreSQL database (`localhost:5432/gali_connect`, schema `public`):

1. **Stage 1 pre-existing pending migration applied:**
   - `20261123114000_add_address_map_and_location`
   - Inspected `migration.sql`: idempotent DDL (`ALTER TABLE "addresses" ADD COLUMN IF NOT EXISTS "map_url" VARCHAR(500); ALTER TABLE "addresses" ADD COLUMN IF NOT EXISTS "exact_location" VARCHAR(500);`).
   - Applied safely via `npx prisma migrate deploy` without resetting the database.
2. **Stage 2 additive migration created and applied:**
   - `20261223000000_add_vendor_category_fk` (`backend/prisma/migrations/20261223000000_add_vendor_category_fk/migration.sql`)
   - Adds nullable `vendor_profiles.category_id` (`UUID`), index `vendor_profiles_category_id_idx`, and foreign key `vendor_profiles_category_id_fkey` (`ON DELETE SET NULL`).
   - Performs conservative SQL backfill matching `LOWER(TRIM(vendor_profiles.category))` to `LOWER(TRIM(categories.name))` / slug only where `match_count = 1` (ambiguous names skipped).
   - Generated Prisma Client (`v6.19.3`) via `npx prisma generate`.
   - Final check (`npx prisma migrate status`): **31 migrations found in `prisma/migrations`; Database schema is up to date!**
3. **Standalone idempotent backfill & reporting script:**
   - `backend/scripts/backfill-vendor-categories.ts` (supports `--dry-run`, reports matched, already-linked, ambiguous, and unmatched legacy vendor categories).

---

## 4. API Changes

### Shared Category Resolution & Filtering Utilities
Created `backend/src/utils/category-filter.ts`:
- `normalizeCategoryToken`, `resolveCategoryInfo`, `resolveCategoryMatchTokens`, `resolveVendorCategoryAssignment`, `resolveCanonicalCategoryName`, `vendorCategoryFilter`, `vendorCategoryEqualsFilter`, `dedupeById`.

### Vendors Endpoints
- **`GET /vendors`** (`vendor.validators.ts`, `vendor.controller.ts`, `vendor.service.ts`, `vendor.repository.ts`):
  - Added `subcategory_id` support to `listVendorsQuerySchema` alongside `category_id` and `category`.
  - Ignores `"all"` category filter values to restore full eligible vendor listings while preserving `q`, city/coordinates, availability, soft-deletion, and pagination.
  - Filters vendors cleanly via `vendorCategoryFilter` combined under `AND` (so search `q` and category filters never overwrite each other) rather than constraining `where.products`.
  - Includes `subcategory_id` in Redis cache key, applies filters prior to pagination for accurate totals, and deduplicates rows (`dedupeById`).
  - `enrichVendor` prefers canonical `vendor_category?.name ?? category`.
- **`GET /vendors/nearby`** (`vendor.validators.ts`, `vendor.controller.ts`, `vendor.service.ts`):
  - Added `category_id` (UUID) support to `nearbyVendorsQuerySchema`.
  - Filters by `category_id` foreign key / legacy normalized text fallback and exact normalized `category`.
- **`POST /vendors` & `PUT /vendors/me`** (`vendor.validators.ts`, `vendor.service.ts`, `vendor.repository.ts`):
  - Added optional nullable `category_id` (UUID) to `createVendorSchema` and `updateVendorSchema`.
  - Resolves `{ category_id, category }` via `resolveVendorCategoryAssignment` so newly registered and updated vendors receive canonical `category_id` and `category` values, and invalidates `category` caches.

### Products Endpoints
- **`GET /products`** (`product.validators.ts`, `product.controller.ts`, `product.service.ts`, `product.repository.ts`):
  - Added optional `vendor_category_id` and `vendor_category` query parameters to `listProductsQuerySchema`.
  - Filters products by the **vendor's marketplace category** (`vendorFilter.AND`) independently of `Product.category_id`.
  - Preserves existing `category_id` / `category` semantics for internal product categories, related products, product management, and commission calculations.
  - Includes `vendor_category.name` preference in `mapRow` vendor metadata and deduplicates returned products.

### Categories & Admin Vendor Endpoints
- **`PATCH /categories/:category_id`** (`category.repository.ts`, `category.service.ts`):
  - Renaming a category synchronizes `VendorProfile.category` on both linked `category_id` vendors and unlinked normalized legacy rows, and invalidates `category`, `vendor`, and `product` caches.
  - `vendorCountsByCategory()` counts approved vendors by `category_id` / normalized legacy `category`.
- **`PATCH /admin/vendors/:vendor_id/membership`** (`admin.validators.ts`, `admin.controller.ts`, `admin-vendor.service.ts`):
  - Added `category_id` and `category` fields to `updateVendorMembershipSchema` and `adminVendorService.updateMembership`, normalized via `resolveVendorCategoryAssignment` with `vendor`, `product`, and `category` cache invalidation plus audit logging.

---

## 5. Frontend Changes

- **`gali-connect-main/src/types/index.ts`**: Added optional `category_id` and `vendor_category` fields to `Vendor` and `VendorProfile`.
- **`gali-connect-main/src/routes/categories.$categorySlug.tsx`**:
  - Added `/categories/all` route handling and explicit `"All"` category reset behavior.
  - Added `"← All Categories"` navigation link when viewing subcategories.
  - Sends `vendor_category_id` (independent of internal `Product.category_id`) on the Products tab and uses `category_id` / `subcategory_id` properly on the Vendors tab.
  - Updated TanStack Query keys (`categoryVendors`, `categoryProducts`) to include category, subcategory, and city parameters to prevent stale cross-category cache reuse.
  - Added error + retry UI on both tabs, result deduplication, deliverability filtering, and canonical badge rendering (`v.vendor_category?.name || profile?.category || v.category`).
- **`gali-connect-main/src/routes/vendors.index.tsx`**:
  - Increased browse `per_page=100`, wired URL-synced `"All"` chip reset, matched via `category_id` FK with legacy fallback, added error + retry UI, deduplicated vendor lists, and rendered `v.vendor_category?.name || profile.category || v.category || tags[0]`.
- **`gali-connect-main/src/routes/products.tsx`**:
  - Updated category matching to be case-insensitive, passes `vendor_category_id` query parameter when filtering by marketplace category, and deduplicates products.
- **`gali-connect-main/src/routes/index.tsx`**:
  - Updated homepage `"All →"` link to `/categories/all`, restricted homepage top-level `Categories` strip with `!c.parent_id`, deduplicated listings, and rendered `v.vendor_category?.name || v.category` on vendor cards.
- **`gali-connect-main/src/routes/become-vendor.tsx` & `gali-connect-main/src/components/admin/AdminCreatePartner.tsx`**:
  - Removed hardcoded `"vegetables"` default behavior and submits both `category_id` and canonical `category`.
- **`gali-connect-main/src/components/vendor/VendorSettings.tsx`, `src/components/admin/VendorMembershipModal.tsx`, `src/components/admin/AdminVendors.tsx`**:
  - Added Marketplace Category selectors to Vendor Settings and Admin Vendor Membership modal, and updated vendor badges to display `v.vendor_category?.name || v.category`.
- **`gali-connect-main/src/routes/vendor.products.tsx`**:
  - Defaults new product category selection to the vendor's assigned category.

---

## 6. Files Modified

### Modified Existing Files (25)
- `backend/prisma/schema.prisma`
- `backend/src/controllers/admin.controller.ts`
- `backend/src/controllers/product.controller.ts`
- `backend/src/controllers/vendor.controller.ts`
- `backend/src/repositories/category.repository.ts`
- `backend/src/repositories/product.repository.ts`
- `backend/src/repositories/vendor.repository.ts`
- `backend/src/services/admin-vendor.service.ts`
- `backend/src/services/category.service.ts`
- `backend/src/services/product.service.ts`
- `backend/src/services/vendor.service.ts`
- `backend/src/validators/admin.validators.ts`
- `backend/src/validators/product.validators.ts`
- `backend/src/validators/vendor.validators.ts`
- `gali-connect-main/src/components/admin/AdminCreatePartner.tsx`
- `gali-connect-main/src/components/admin/AdminVendors.tsx`
- `gali-connect-main/src/components/admin/VendorMembershipModal.tsx`
- `gali-connect-main/src/components/vendor/VendorSettings.tsx`
- `gali-connect-main/src/routes/become-vendor.tsx`
- `gali-connect-main/src/routes/categories.$categorySlug.tsx`
- `gali-connect-main/src/routes/index.tsx`
- `gali-connect-main/src/routes/products.tsx`
- `gali-connect-main/src/routes/vendor.products.tsx`
- `gali-connect-main/src/routes/vendors.index.tsx`
- `gali-connect-main/src/types/index.ts`

### Newly Created Files
- `backend/prisma/migrations/20261223000000_add_vendor_category_fk/migration.sql`
- `backend/scripts/backfill-vendor-categories.ts`
- `backend/src/utils/category-filter.ts`
- `backend/tests/unit/category-filtering.test.ts`
- `VEGAMART-001_REPORT.md`
- *(Audit deliverable from prerequisite VEGAMART-000: `VEGAMART_UPGRADE_PLAN.md`)*

---

## 7. Legacy Category Mapping Results

Executed `npx tsx scripts/backfill-vendor-categories.ts` against development database `gali_connect`:

- **Total Vendors:** `14`
- **Linked / Already Linked (`3`):**
  - `Vegamart Prime Store` → `Fruits & Vegetables`
  - `Green Grocers` → `Fruits & Vegetables`
  - `Fresh Gali Mart Indiranagar` → `Fruits & Vegetables`
- **Ambiguous (`0`):** None
- **Unmatched (`11` — left with `category_id = NULL`, legacy `category` preserved, still accessible under `All`):**
  1. `Subbamma's Veg Cart` — `"Vegetables"`
  2. `Fresh Sabzi Stall` — `"Vegetables"`
  3. `RAmu boubou` — `"vegetables"`
  4. `Mango Season Fruit Cart` — `"Fruits"`
  5. `Banana Bros` — `"Fruits"`
  6. `Cut Fruit Express` — `"Fruits"`
  7. `Amul Ice Cream Wala` — `"Ice Cream"`
  8. `Samosa Junction` — `"Snacks"`
  9. `Bhel Puri Corner` — `"Snacks"`
  10. `Ganesh Tea Kade` — `"Snacks"`
  11. `Golgappa Wala` — `"Snacks"`

No guesses were made for unmatched vendor text categories because `"Vegetables"`, `"Fruits"`, `"Ice Cream"`, and `"Snacks"` did not have unambiguous 1:1 active rows in `categories`.

---

## 8. Tests Performed and Actual Results

| Check | Scope / Command | Result |
|---|---|---|
| **Stage 1 Baseline Jest Suite** | `cd backend && npm test` | **63 passed, 7 failed (70 suites); 660 passed, 35 failed (695 tests)** — Pre-existing failures in `payment.service.test.ts`, `delivery.service.test.ts`, `admin-delivery.service.test.ts`, `integration.routes.test.ts`, `upload.service.test.ts` (unmigrated `gali_connect_test` DB -> Prisma `P2021`), `product.homepage.test.ts` (mock missing `is_open: true`), and `file-validation.test.ts`. |
| **Backend TypeScript Check** | `cd backend && npm run typecheck` (`tsc --noEmit`) | **Passed** (0 errors, exit code 0). |
| **Backend ESLint (Modified + New Files)** | `cd backend && npx eslint ...` (all 14 modified backend `.ts` files + `tests/unit/category-filtering.test.ts`) | **Passed** (0 errors; 30 pre-existing `@typescript-eslint/no-explicit-any` warnings). |
| **Backend Targeted Unit & Route Integration Tests** | `cd backend && npm test -- tests/unit/category-filtering.test.ts tests/unit/vendor.service.list.test.ts tests/unit/vendor.repository.test.ts tests/unit/product.service.test.ts tests/unit/category.service.test.ts tests/unit/admin-vendor.service.test.ts tests/integration/marketplace.routes.test.ts` | **Passed** (`Test Suites: 7 passed, 7 total`; `Tests: 54 passed, 54 total`). |
| **Live Dev DB E2E Fixture Verification** | `npx tsx -e ...` creating temporary Vendor A (`Fast Food`: Burger, Pizza), Vendor B (`Mobile & Electronics`: Mobile Phone with internal `Product.category_id = Vegetables`, Charger), Vendor C (`Vegetables`: Tomato, Potato), Vendor D (legacy text category), plus parent + subcategory | **Passed** (`LIVE_E2E_VERIFICATION_PASSED { vendorsVerified: 4, productsVerified: 7, renamedCategory: 'vm001_1797967965947 Fast Food Renamed' }`). Verified `All`, per-category Vendors/Products isolation, `Product.category_id` preservation, `subcategory_id` validation/filtering, pagination page 1/2 totals, category rename resilience, and cleanup in `finally`. |
| **Prisma Migration & Status** | `cd backend && npx prisma migrate deploy && npx prisma generate && npx prisma migrate status` | **Passed** (31 migrations found; `Database schema is up to date!`). |
| **Frontend TypeScript + Production Build** | `cd gali-connect-main && npx tsc --noEmit && npm run build` | **Passed** (`TSC_BUILD_EXIT=0`; Vite client build 3585 modules + Nitro SSR production bundle built with 0 errors). |
| **Frontend Full ESLint** | `cd gali-connect-main && npm run lint` | **Failed (`LINT_EXIT=1`)**: `4268 problems (4211 errors, 57 warnings)` across the repository, largely pre-existing Prettier formatting rules and `@typescript-eslint/no-explicit-any`. Targeted eslint with `--rule 'prettier/prettier: off'` on the 11 edited frontend files reported `150 problems (143 errors, 7 warnings)` from pre-existing `@typescript-eslint/no-explicit-any`, `no-empty`, `no-extra-boolean-cast`, and a pre-existing `react-hooks/rules-of-hooks` / `react-hooks/exhaustive-deps` warning/error in `VendorSettings.tsx`. |

---

## 9. Remaining Issues

1. **Unmatched legacy vendor categories in `gali_connect` (`11` vendors):** Vendors with `"Vegetables"`, `"Fruits"`, `"Ice Cream"`, and `"Snacks"` remain unlinked (`category_id = NULL`). They continue appearing under `All` and matching exact legacy text where queried, and can now be mapped explicitly via Admin Vendor Membership or Vendor Settings without guesswork.
2. **Pre-existing backend test environment failures (`7` suites out of `70`):** `tests/setup-after-env.ts` points Jest to `gali_connect_test`, whose schema has not been migrated locally (`P2021`), plus pre-existing failures in `product.homepage.test.ts` and `file-validation.test.ts`.
3. **Pre-existing frontend ESLint errors (`npm run lint`):** Codebase-wide `prettier/prettier` and `@typescript-eslint/no-explicit-any` / `VendorSettings.tsx` hook lint issues predate this change and remain untouched outside VEGAMART-001 scope.

---

## 10. Rollback Instructions

Because `VendorProfile.category` and `Product.category_id` were preserved and only a nullable `category_id` foreign key was added, the change can be rolled back safely without data loss:

1. **Database Rollback (if reverting schema migration `20261223000000_add_vendor_category_fk`):**
   ```sql
   ALTER TABLE "vendor_profiles" DROP CONSTRAINT IF EXISTS "vendor_profiles_category_id_fkey";
   DROP INDEX IF EXISTS "vendor_profiles_category_id_idx";
   ALTER TABLE "vendor_profiles" DROP COLUMN IF EXISTS "category_id";
   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261223000000_add_vendor_category_fk';
   ```
   *(All legacy `vendor_profiles.category` strings remain intact.)*
2. **Application Code Rollback:**
   Revert the 25 modified tracked files and remove the newly created VEGAMART-001 files:
   ```bash
   git checkout -- backend/ gali-connect-main/
   rm -rf backend/prisma/migrations/20261223000000_add_vendor_category_fk \
          backend/scripts/backfill-vendor-categories.ts \
          backend/src/utils/category-filter.ts \
          backend/tests/unit/category-filtering.test.ts \
          VEGAMART-001_REPORT.md
   cd backend && npx prisma generate
   ```
3. **Cache Clear (optional):** Flush Redis category/vendor/product keys after deploying the reverted build so cached enriched payloads align with the reverted API shape.
