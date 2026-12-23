# VegaMart Production Release & QA Verification Report (`VEGAMART-001` – `VEGAMART-008`)

**Date:** 2026-12-23  
**Repository:** `vegamart` (`backend/` + `gali-connect-main/`)  
**Scope:** End-to-end regression, authorization, database migration, build, and release readiness verification for `VEGAMART-001` through `VEGAMART-008`.  
**Deployment Status:** Not deployed to production (pending owner authorization).

---

## 1. Final Implementation Summary

| Ticket | Scope & Implemented Behaviour |
|---|---|
| **VEGAMART-001** | Added nullable `VendorProfile.category_id` FK (`Category`), safe SQL + script backfill (`backend/scripts/backfill-vendor-categories.ts`), `AND`-safe category/search/location filtering (`backend/src/utils/category-filter.ts`), `subcategory_id` on `GET /vendors`, `category_id` on `GET /vendors/nearby`, and `vendor_category_id` / `vendor_category` on `GET /products` without breaking `Product.category_id`. Fixed `"All"` reset, canonical vendor category badges, category rename sync, and TanStack Query keys. |
| **VEGAMART-002** | Standardized 1:1 (`aspect-square`) product image containers across product cards, vendor catalogue cards, product details, recommended/related grids, and `product-display.ts`; built `VendorBannerCarousel` (`vendor-banner-carousel.tsx`) with 3-second auto-slide, manual controls, 0/1/N banner handling, and unmount timer cleanup; added safe newline/paragraph rendering (`FormattedDescription` in `formatted-description.tsx`). |
| **VEGAMART-003** | Switched default map appearance to satellite tiles (`map-layers.ts`), centered vendor location maps on actual vendor coordinates with close-up zoom, disabled accidental scroll-wheel/drag/touch-zoom interception while keeping +/- zoom controls (`vendor-map.tsx`, `street-vendor-map.tsx`), and fixed review submission, vendor association, and display (`review-modal.tsx`, `VendorReviews.tsx`, review endpoints). |
| **VEGAMART-004** | Added durable `selected_product_image` snapshot across `CartItem`, `OrderItem`, checkout/order validators/services, `product-image.ts`, and `order-item-thumbnail.tsx`. Selected gallery images now persist through Add to Cart, Buy Now, checkout validation against the product's actual images, customer orders, vendor orders, admin orders, and tracking views, falling back cleanly for historical orders. |
| **VEGAMART-005** | Added `VendorCustomCategory` (`backend/prisma/migrations/20261223020000_add_vendor_custom_categories`) and `Product.vendor_custom_category_id` (`ON DELETE SET NULL`), authenticated CRUD routes (`/api/v1/vendors/me/custom-categories*`), public vendor catalogue category endpoint (`/api/v1/vendors/:vendor_id/custom-categories`), `VendorCustomCategoriesManager.tsx`, `vendor.products.tsx` assignment UI, and circular scrollable `Shop by Category` bar on vendor storefronts. |
| **VEGAMART-006** | Added persistent `VendorProfile.personal_store_enabled` (`DEFAULT false`, `20261223030000_add_personal_store_enabled`), admin-only `PATCH /api/v1/admin/vendors/:vendor_id/personal-store` endpoint enforcing admin auth/RBAC, and an **Enable Personal Store** toggle with confirmation modal on disable in `AdminVendors.tsx`. Suspended vendors remain restricted regardless of flag state. |
| **VEGAMART-007** | Implemented multi-tenant personal storefront routes under `/store/$vendorSlug/...` (`StorefrontShell.tsx`, `storefront-context.tsx`, `index`, `products.$productId`, `cart`, `checkout`, `login`, `signup`, `order-success`, `orders.index`, `orders.history`, `orders.$orderId.track`), vendor-isolated cart keys (`vegamart_cart_store_<vendorId>`), login/signup redirect preservation, storefront-aware store/product sharing, disabled-store fallback to marketplace browsing, and backend `vendor_id` scoping/ownership validation on product & checkout APIs. |
| **VEGAMART-008** | Added dynamic per-vendor manifest & icon endpoints (`backend/src/utils/vendor-manifest.ts`, `GET /api/v1/vendors/by-slug/:slug/manifest.webmanifest`, `gali-connect-main/src/server.ts`), dynamic `<link rel="manifest">` / title / icon head synchronization (`pwa-head-sync.tsx`), `use-pwa-install.ts` + `InstallShopModal.tsx` gated on activation and availability, partitioned SW caching (`public/sw.js` `CACHE_NAME = "vegamart-v6"` bypassing auth/cart/checkout/order mutations), and standalone unavailable state when a store is disabled. |

---

## 2. Changed & Added File List

### Root Documentation & Reports
- Added: `VEGAMART_UPGRADE_PLAN.md`
- Added: `VEGAMART-001_REPORT.md`
- Added: `VEGAMART_RELEASE_REPORT.md`

### Backend (`backend/`)
- **Prisma Schema & Migrations:**
  - Modified: `backend/prisma/schema.prisma`
  - Added: `backend/prisma/migrations/20261223000000_add_vendor_category_fk/`
  - Added: `backend/prisma/migrations/20261223010000_add_selected_product_image/`
  - Added: `backend/prisma/migrations/20261223020000_add_vendor_custom_categories/`
  - Added: `backend/prisma/migrations/20261223030000_add_personal_store_enabled/`
  - Added: `backend/scripts/backfill-vendor-categories.ts`
- **Source (`backend/src/`):**
  - Constants & Utils: `backend/src/constants/auth.ts`, `backend/src/utils/cart.ts`, `backend/src/utils/category-filter.ts` *(new)*, `backend/src/utils/product-image.ts` *(new)*, `backend/src/utils/vendor-manifest.ts` *(new)*
  - Routes: `backend/src/routes/v1/admin.routes.ts`, `backend/src/routes/v1/order.routes.ts`, `backend/src/routes/v1/product.routes.ts`, `backend/src/routes/v1/vendor.routes.ts`
  - Validators: `backend/src/validators/admin.validators.ts`, `backend/src/validators/cart.validators.ts`, `backend/src/validators/checkout.validators.ts`, `backend/src/validators/order.validators.ts`, `backend/src/validators/payment.validators.ts`, `backend/src/validators/product.validators.ts`, `backend/src/validators/vendor.validators.ts`, `backend/src/validators/vendor-custom-category.validators.ts` *(new)*
  - Controllers: `backend/src/controllers/admin.controller.ts`, `backend/src/controllers/order.controller.ts`, `backend/src/controllers/product.controller.ts`, `backend/src/controllers/vendor.controller.ts`, `backend/src/controllers/vendor-custom-category.controller.ts` *(new)*
  - Services: `backend/src/services/admin-vendor.service.ts`, `backend/src/services/cart.service.ts`, `backend/src/services/category.service.ts`, `backend/src/services/checkout.service.ts`, `backend/src/services/order.service.ts`, `backend/src/services/product.service.ts`, `backend/src/services/vendor.service.ts`, `backend/src/services/vendor-custom-category.service.ts` *(new)*
  - Repositories: `backend/src/repositories/cart.repository.ts`, `backend/src/repositories/category.repository.ts`, `backend/src/repositories/order.repository.ts`, `backend/src/repositories/product.repository.ts`, `backend/src/repositories/vendor.repository.ts`, `backend/src/repositories/vendor-custom-category.repository.ts` *(new)*
- **Tests (`backend/tests/`):**
  - Modified: `backend/tests/integration/marketplace.routes.test.ts`, `backend/tests/unit/product.service.test.ts`, `backend/tests/unit/vendor-location.service.test.ts`
  - Added: `backend/tests/unit/category-filtering.test.ts`, `backend/tests/unit/personal-storefront-activation.test.ts`, `backend/tests/unit/selected-product-image.test.ts`, `backend/tests/unit/storefront-isolation.test.ts`, `backend/tests/unit/vendor-custom-categories.test.ts`, `backend/tests/unit/vendor-pwa-manifest.test.ts`, `backend/tests/unit/vendor-reviews.test.ts`

### Frontend (`gali-connect-main/`)
- **Service Worker, Server & Types:**
  - Modified: `gali-connect-main/public/sw.js`, `gali-connect-main/src/server.ts`, `gali-connect-main/src/styles.css`, `gali-connect-main/src/types/index.ts`, `gali-connect-main/src/routeTree.gen.ts`
- **Context, Hooks & Helpers:**
  - Modified: `gali-connect-main/src/context/cart-context.tsx`, `gali-connect-main/src/hooks/use-pwa-install.ts`
  - Added: `gali-connect-main/src/context/storefront-context.tsx`, `gali-connect-main/src/lib/product-display.ts`
- **Components:**
  - Modified: `gali-connect-main/src/components/admin/AdminCreatePartner.tsx`, `gali-connect-main/src/components/admin/AdminOrders.tsx`, `gali-connect-main/src/components/admin/AdminVendors.tsx`, `gali-connect-main/src/components/admin/VendorMembershipModal.tsx`, `gali-connect-main/src/components/layout/app-header.tsx`, `gali-connect-main/src/components/maps/map-layers.ts`, `gali-connect-main/src/components/marketplace/product-card.tsx`, `gali-connect-main/src/components/marketplace/review-modal.tsx`, `gali-connect-main/src/components/marketplace/street-vendor-map.tsx`, `gali-connect-main/src/components/vendor/VendorBannerCarouselManager.tsx`, `gali-connect-main/src/components/vendor/VendorProducts.tsx`, `gali-connect-main/src/components/vendor/VendorReviews.tsx`, `gali-connect-main/src/components/vendor/VendorSettings.tsx`, `gali-connect-main/src/components/vendor/vendor-map.tsx`
  - Added: `gali-connect-main/src/components/marketplace/InstallShopModal.tsx`, `gali-connect-main/src/components/marketplace/formatted-description.tsx`, `gali-connect-main/src/components/marketplace/order-item-thumbnail.tsx`, `gali-connect-main/src/components/marketplace/vendor-banner-carousel.tsx`, `gali-connect-main/src/components/storefront/StorefrontShell.tsx`, `gali-connect-main/src/components/system/pwa-head-sync.tsx`, `gali-connect-main/src/components/vendor/VendorCustomCategoriesManager.tsx`
- **Routes (`gali-connect-main/src/routes/`):**
  - Modified: `__root.tsx`, `admin/vendors.tsx`, `auth.callback.tsx`, `become-vendor.tsx`, `cart.tsx`, `categories.$categorySlug.tsx`, `checkout.tsx`, `index.tsx`, `login.tsx`, `order-success.tsx`, `orders.$orderId.track.tsx`, `orders.history.tsx`, `orders.tsx`, `products.$productId.tsx`, `products.tsx`, `signup.tsx`, `vendor.orders.tsx`, `vendor.products.tsx`, `vendors.$vendorId.tsx`, `vendors.index.tsx`, `wishlist.tsx`
  - Added: `store.$vendorSlug.tsx`, `store.$vendorSlug.index.tsx`, `store.$vendorSlug.products.$productId.tsx`, `store.$vendorSlug.cart.tsx`, `store.$vendorSlug.checkout.tsx`, `store.$vendorSlug.login.tsx`, `store.$vendorSlug.signup.tsx`, `store.$vendorSlug.order-success.tsx`, `store.$vendorSlug.orders.index.tsx`, `store.$vendorSlug.orders.history.tsx`, `store.$vendorSlug.orders.$orderId.track.tsx`

---

## 3. Database Migration Instructions

All new migrations are additive and preserve existing vendor, product, cart, and order records. **Never run `prisma migrate reset` on production.**

### Migrations Included
1. `20261123114000_add_address_map_and_location` *(pre-existing unapplied migration verified idempotent)*
2. `20261223000000_add_vendor_category_fk` (`vendor_profiles.category_id` FK + conservative unique backfill)
3. `20261223010000_add_selected_product_image` (`cart_items.selected_product_image`, `order_items.selected_product_image`)
4. `20261223020000_add_vendor_custom_categories` (`vendor_custom_categories` table + `products.vendor_custom_category_id` FK with `ON DELETE SET NULL`)
5. `20261223030000_add_personal_store_enabled` (`vendor_profiles.personal_store_enabled BOOLEAN NOT NULL DEFAULT false`)

### Steps to Apply in Staging / Production
```bash
cd backend

# 1. Take a PostgreSQL backup before applying migrations
pg_dump "$DATABASE_URL" > vegamart_pre_release_$(date +%Y%m%d_%H%M%S).sql

# 2. Check current status and apply additive migrations
npx prisma migrate status
npx prisma migrate deploy
npx prisma generate

# 3. Preview and execute safe vendor category FK backfill (reports ambiguous/unmatched rows without guessing)
npx tsx scripts/backfill-vendor-categories.ts --dry-run
npx tsx scripts/backfill-vendor-categories.ts

# 4. Confirm final schema status
npx prisma migrate status
```

*(Note on local dev DB backfill: `VEGAMART-001` left 11 unmatched legacy rows such as `"Vegetables"`, `"Fruits"`, `"Ice Cream"`, and `"Snacks"` with `category_id = NULL` rather than guessing; those vendors remain visible under `All` and can be mapped explicitly in Admin or Vendor Settings.)*

---

## 4. Environment Variable Changes

**None.** No new required or optional environment variables were introduced across `VEGAMART-001` through `VEGAMART-008`. Existing `DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `API_VERSION`, `VITE_API_BASE_URL`, Cloudflare R2 / object storage credentials, Razorpay variables, and Redis configuration continue to work as before.

---

## 5. Deployment Instructions

> **Reminder:** Not yet executed against production. Execute only with explicit production deployment approval.

1. **Backup Database & Verify Migrations** (Section 3 steps 1–4).
2. **Build & Deploy Backend:**
   ```bash
   cd backend
   npm ci --omit=dev
   npx prisma generate
   npm run typecheck
   npm run build
   # Restart backend process manager / container serving dist/
   ```
3. **Build & Deploy Frontend (`gali-connect-main`):**
   ```bash
   cd gali-connect-main
   npm ci
   npx tsc --noEmit
   npm run build
   # Deploy .output (Nitro/Cloudflare/Node server target) and verify /sw.js serves with no-cache headers
   ```
4. **Invalidate Stale Redis Caches & Verify Health:**
   - Flush vendor, product, and category keys in Redis (or restart cache namespace) so enriched `category_id`, `personal_store_enabled`, and `vendor_custom_categories` fields populate immediately.
   - Verify health endpoint, `GET /api/v1/vendors`, `GET /api/v1/vendors/by-slug/:slug/manifest.webmanifest`, and SSR manifest proxy `/store/<slug>/manifest.webmanifest` on a test activated vendor before enabling stores for paying vendors.

---

## 6. Rollback Instructions

### A. Application Code Rollback
1. Re-deploy the previous release commit/build tag for both `backend/` and `gali-connect-main/`.
2. Bump or serve the prior `public/sw.js` version so installed browsers refresh cached assets.
3. Flush Redis category/vendor/product caches.

### B. Database Rollback (Only If Required — Preserves Legacy Data)
Because all columns added in `VEGAMART-001` – `VEGAMART-008` are additive/nullable or default `false`, rolling back the schema does not touch existing `VendorProfile.category`, `Product.category_id`, or historical order prices/items:
```sql
-- Rollback VEGAMART-006
ALTER TABLE "vendor_profiles" DROP COLUMN IF EXISTS "personal_store_enabled";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261223030000_add_personal_store_enabled';

-- Rollback VEGAMART-005
ALTER TABLE "products" DROP CONSTRAINT IF EXISTS "products_vendor_custom_category_id_fkey";
DROP INDEX IF EXISTS "products_vendor_custom_category_id_idx";
ALTER TABLE "products" DROP COLUMN IF EXISTS "vendor_custom_category_id";
DROP TABLE IF EXISTS "vendor_custom_categories";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261223020000_add_vendor_custom_categories';

-- Rollback VEGAMART-004
ALTER TABLE "order_items" DROP COLUMN IF EXISTS "selected_product_image";
ALTER TABLE "cart_items" DROP COLUMN IF EXISTS "selected_product_image";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261223010000_add_selected_product_image';

-- Rollback VEGAMART-001
ALTER TABLE "vendor_profiles" DROP CONSTRAINT IF EXISTS "vendor_profiles_category_id_fkey";
DROP INDEX IF EXISTS "vendor_profiles_category_id_idx";
ALTER TABLE "vendor_profiles" DROP COLUMN IF EXISTS "category_id";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261223000000_add_vendor_category_fk';
```

---

## 7. Test Results

All checks below reflect actual execution results after the final edit (`backend/tests/unit/vendor-location.service.test.ts`). **No failing tests were hidden or marked as passed.**

| Check | Command | Outcome | Notes |
|---|---|---|---|
| **Prisma Migration Status** | `cd backend && npx prisma migrate status` | **Passed** | `34 migrations found in prisma/migrations`, `Database schema is up to date!`. |
| **Backend Typecheck** | `cd backend && npm run typecheck` | **Passed** | Exit code `0` (`tsc --noEmit`). |
| **Backend Build** | `cd backend && npm run build` | **Passed** | Exit code `0` (`tsc -p tsconfig.build.json`). |
| **Backend Targeted Regression Suites (V1–V8 + Updated Tests)** | `cd backend && npm test -- --silent tests/unit/vendor-location.service.test.ts tests/unit/category-filtering.test.ts tests/unit/product.service.test.ts tests/unit/vendor-reviews.test.ts tests/unit/selected-product-image.test.ts tests/unit/vendor-custom-categories.test.ts tests/unit/personal-storefront-activation.test.ts tests/unit/storefront-isolation.test.ts tests/unit/vendor-pwa-manifest.test.ts tests/integration/marketplace.routes.test.ts` | **Passed** | **10/10 suites passed, 98/98 tests passed** (`4.73s`). Covers category filtering, product images, reviews, custom categories, storefront activation, storefront isolation, PWA manifests, marketplace routes, and `vendor-location.service.test.ts`. |
| **Backend Full Jest Suite** | `cd backend && npm test -- --silent` | **Partial (Pre-existing failures)** | **69 passed, 7 failed (76 suites); 720 passed, 35 failed (755 tests)**. Failing suites are pre-existing: 5 unmocked DB suites hitting default `vegamart_test` without migrated tables (`delivery.service.test.ts`, `upload.service.test.ts`, `admin-delivery.service.test.ts`, `payment.service.test.ts`, `integration.routes.test.ts`) + `product.homepage.test.ts` (pre-existing `is_open` fallback assertion) + `file-validation.test.ts` (pre-existing `maxSizeFor` size expectation). |
| **Backend ESLint** | `cd backend && npm run lint` | **Pre-existing issues** | `409 problems (28 errors, 381 warnings)` from untouched legacy files (`no-useless-assignment`, `no-case-declarations`, `prefer-const`, `no-empty`, unused vars); new VEGAMART-001–008 modules introduced 0 lint errors. |
| **Live PostgreSQL E2E Regression (`gali_connect`)** | End-to-end verification script against live `localhost:5432/gali_connect` | **Passed** | Printed `ALL_V1_TO_V8_REGRESSION_PASSED`. Exercised custom category ownership, multiline product descriptions, category filtering, vendor reviews, admin personal storefront activation, vendor PWA manifest JSON, COD storefront order preserving second gallery image across customer & vendor order APIs, cross-vendor product 404 & checkout 400 rejection, and clean test-data teardown. |
| **Frontend Service Worker Syntax** | `cd gali-connect-main && node --check public/sw.js` | **Passed** | Exit code `0`. |
| **Frontend TypeScript Check** | `cd gali-connect-main && npx tsc --noEmit` | **Passed** | Exit code `0`. |
| **Frontend Production Build** | `cd gali-connect-main && npm run build` | **Passed** | Exit code `0` (`vite build` transformed `3617 modules` + Nitro server `.output` built cleanly). |
| **Frontend Test Script** | `cd gali-connect-main && npm run test` | **Not Configured** | `Missing script: "test"` in `package.json`. |
| **Frontend Full ESLint** | `cd gali-connect-main && npm run lint` | **Pre-existing issues** | `4583 problems (4515 errors, 68 warnings)` driven primarily by repo-wide `prettier/prettier`, pre-existing `@typescript-eslint/no-explicit-any`, and pre-existing `test_fetch.js`. |

---

## 8. Remaining Known Limitations

1. **Physical Mobile Device / Browser PWA Matrix:** Service worker partitioning (`vegamart-v6`), dynamic manifest routes, iOS A2HS modal instructions, and Android Chromium install prompt hooks were verified in code, build output, and API unit tests; on-device Android Chrome / Desktop Edge/Chrome two-app WebAPK installation and physical iOS Safari A2HS flows should still be smoke-tested on staging HTTPS before public vendor onboarding.
2. **Offline Checkout & Mutations:** By design (`VEGAMART-008`), cart, checkout, authentication, payment, and order mutations bypass the service worker cache and require an active network connection.
3. **Previously Installed PWAs for Deactivated Stores:** Per browser platform rules, websites cannot silently uninstall PWAs already added to a customer's home screen. Disabled storefronts display a clear unavailable state (with link back to VegaMart marketplace) when launched standalone.
4. **Pre-existing Test DB & Lint Technical Debt:** Five legacy backend suites depend on an unmigrated `vegamart_test` local DB (`P2021`), `product.homepage.test.ts` and `file-validation.test.ts` have pre-existing assertion mismatches, `gali-connect-main` lacks an automated `npm test` suite, and repo-wide Prettier/ESLint rules fail on legacy files outside VEGAMART scope.
5. **Unmapped Legacy Vendor Text Categories:** Existing vendors whose free-text category did not uniquely match an active `Category` row (`11` rows on local dev DB) remain accessible under `All` until manually assigned via Admin Vendor Management or Vendor Settings.
