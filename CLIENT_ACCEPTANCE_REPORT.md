# VEGAMART-016 — Client Feedback Acceptance Testing Report

**Release Decision (Code & Automated Staging Verification):** **PASS (Code, Builds, API & SSR Integration Verified)**  
**Pending Manual Physical-Device Sign-Off:** Mobile/desktop browser visual & physical-device PWA install verification on live HTTPS after deployment.

---

## 1. Test Environment & Fixtures

- **Database:** Isolated PostgreSQL test database (`gali_connect_test`) with all **35 Prisma migrations** deployed (`20261223040000_add_vendor_social_links` inclusive). Dev database `gali_connect` was only scanned read-only during VEGAMART-012 dry-run category reconciliation.
- **Multi-Vendor Test Fixtures:**
  - [vegamart016-client-acceptance.test.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/tests/integration/vegamart016-client-acceptance.test.ts): Full multi-actor suite (`Admin`, `Vendor A` *Alpha Bistro*, `Vendor B` *Beta Roasters*, `Customer`) against Express API (`app`) + real PostgreSQL.
  - [vegamart012-product-edit.test.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/tests/integration/vegamart012-product-edit.test.ts), [vegamart014-social-links.test.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/tests/integration/vegamart014-social-links.test.ts), and [vegamart015-filters.test.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/tests/integration/vegamart015-filters.test.ts).
  - Live SSR-to-API staging verification binding [app.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/src/app.ts) on `127.0.0.1` alongside [server.ts](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/server.ts).

---

## 2. Acceptance Matrix (VEGAMART-012 through VEGAMART-015)

| Area | Acceptance Criterion | Result | Evidence |
|---|---|---|---|
| **PRODUCTS** | Create, edit, and delete products cleanly without `"Malformed query."` | **PASS** | `vegamart016-client-acceptance.test.ts` Test 1 & `vegamart012-product-edit.test.ts` (all 6 cases) |
| **PRODUCTS** | Change marketplace (`category_id`) and custom (`vendor_custom_category_id`, including `null`) categories | **PASS** | Verified in `product.service.ts` (`Prisma.ProductUncheckedUpdateInput`) & integration tests |
| **PRODUCTS** | Update pack sizes (`variants`), stock, and prices atomically (`inventory_items` transaction + rollback) | **PASS** | Transaction commit & failure rollback verified against `gali_connect_test` |
| **PRODUCTS** | Product details endpoint (`GET /products/:id` & `/categories/:id`) displays corrected category | **PASS** | Verified `category_id` & category name alignment in Test 1 of `vegamart016` |
| **PRODUCTS** | Future Add Product misassignment + legacy classification audit | **PASS** | Fixed fallback in [vendor.products.tsx](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/routes/vendor.products.tsx); read-only dry-run [reconcile-product-categories.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/scripts/reconcile-product-categories.ts) |
| **SOCIAL MEDIA** | Vendor manages links in `/vendor/social-media` (add, edit, delete, reorder, toggle visibility, all 10 platforms, unlimited count) | **PASS** | `vegamart014-social-links.test.ts` (all 6 tests) + `vendor.social-media.tsx` build & ESLint |
| **SOCIAL MEDIA** | Unsafe URLs (`javascript:`, `data:`, `vbscript:`, control chars) rejected | **PASS** | `422` validation verified on backend & `sanitizeSafeSocialHref` on frontend |
| **SOCIAL MEDIA** | Enabled links served to both `/vendors/:id` and `/store/:slug/` (`VendorStorefrontContent`); disabled links hidden; cross-vendor edits blocked | **PASS** | `GET /vendors/:id/social-links` excludes `is_active: false`; cross-vendor `PATCH`/`DELETE`/`reorder` return `403` |
| **FILTERS** | Category imagery & green selected state (`VisualCategoryFilter`), budget thresholds (`₹100–₹1000` + custom max in `BudgetFilter`), `ActiveFilterSummary` | **PASS** | Components built cleanly (`0` ESLint errors) across `index.tsx`, `products.tsx`, `categories.$categorySlug.tsx`, `vendors.$vendorId.tsx` |
| **FILTERS** | Combined category, budget (`max_price` on base `Product.price`), search `q`, pagination, clear filters & fallback `product-categories` | **PASS** | `vegamart015-filters.test.ts` (`3/3` tests) & `vegamart016` Test 3 |
| **FILTERS** | No cross-vendor product contamination inside vendor storefront filtering | **PASS** | `vendor_id` strictly enforced server-side in `listProducts` and tests |
| **PERSONAL STORE** | Admin activation/deactivation (`403` non-admin, immediate `404` on disabled manifest & icon) | **PASS** | `vegamart016` Test 4 & live SSR-to-API staging check |
| **PERSONAL STORE** | Distinct manifest identities (`id`, `start_url`, `scope`, `name`, `short_name`) and real `192x192` / `512x512` / `maskable` PNGs (no VegaMart fallbacks) | **PASS** | Verified via `sharp` pixel metadata + `server.ts` `/store/:slug/manifest.webmanifest` & `/store/:slug/logo` proxy checks |
| **PERSONAL STORE** | Download CTA visible in normal browser, VegaMart marketplace PWA, and unsupported/WebView browsers; manifest-scoped `beforeinstallprompt` | **PASS (Code)** | Code & build verified in `use-pwa-install.ts`, `InstallShopModal.tsx`, `vendors.$vendorId.tsx`, `store.$vendorSlug.tsx` |
| **SHOPPING** | Add to cart, quantity updates, variant selection (`Full` ₹240), checkout preview, COD order placement, stock reservation (`20 -> 18`, `reserved = 2`), selected image persistence, cross-vendor checkout rejection (`400`), scoped order history | **PASS** | `vegamart016` Test 5 & `release-e2e.test.ts` |

---

## 3. Suite, Build & Lint Evidence

- **Full Backend Jest Test Suite:**
  - `npm test -- --runInBand`: **82/82 suites, 789/789 tests passed** (`0` failures, `0` skipped).
  - Final default parallel run `npm test -- --silent`: **82/82 suites, 789/789 tests passed**.
  - *(Note: An earlier parallel Jest run had one transient `404` on `GET /api/v1/auth/google/url` in pre-existing `tests/integration/auth.routes.test.ts`; re-running standalone, `--runInBand`, and final parallel `npm test -- --silent` all passed cleanly.)*
- **Backend Typecheck & Build (`npm run typecheck && npm run build`):** Passed (`exit 0`).
- **Frontend Production Build & Typecheck (`npm run build && npx tsc --noEmit`):** Passed (`exit 0`), generating updated SSR bundles and `/vendor/social-media` in `routeTree.gen.ts`.
- **Live SSR-to-API Staging Verification (`tsx` against ephemeral Express server + PostgreSQL `gali_connect_test`):** `LIVE_STAGING_SSR_TO_API_VERIFIED` — confirmed manifest headers (`application/manifest+json`), generated PNG icon dimensions (`192x192`), and immediate `404` on store deactivation.

---

## 4. Remaining Limitations (Require Physical Devices & Live HTTPS Deployment)

1. **Physical Device PWA Installation & Browser UI Automation:** No headless Chromium/Playwright suite or physical Android/iOS device hardware was driven against a live HTTPS origin in this terminal environment. Thus, physical WebAPK creation on Android Chrome for two separate vendors, cross-handoff from the installed VegaMart PWA browser modal, iOS Safari Home Screen installation UI, and touch/responsive visual layout inspection on real mobile screens must be verified manually once deployed to staging/production HTTPS (`sudo vegamart update` + nginx check).
2. **Legacy Pre-Existing Data Misclassification:** Unattended overwrites of ambiguous existing product categories (e.g., *Farm Eggs*, *Whole Wheat Bread*, *Subbamma's Veg Cart* electronics under legacy `"Vegetables"`, and production restaurant dish data) remain intentionally untouched per safety policy; administrators should review the dry-run output from `backend/scripts/reconcile-product-categories.ts` before updating vendor or product category assignments.

---

## 5. VEGAMART-018 — Geographical Radius-Based Discovery & Coverage Addendum

| Area | Acceptance Criterion | Result | Evidence |
|---|---|---|---|
| **GEO ENGINE** | Centralized Haversine coverage (`distance_km <= vendor.delivery_radius_km`), no city/village/pincode exclusions when coordinates exist | **PASS** | [geo.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/src/utils/geo.ts), [deliverability.ts](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/lib/deliverability.ts), `vegamart018-geo-coverage.test.ts` Test 1 |
| **SAKTI BOUNDARIES** | Sakti (`5 km`): `1 km`, `3 km` (other village), `4.9 km` (different pincode/city), `5.0 km` edge covered; `5.1 km` (same city) & `6 km` outside coverage | **PASS** | `vegamart018-geo-coverage.test.ts` Tests 1–3 (`GET /vendors`, `/vendors/nearby`, `/products`, `/search`, `/checkout/preview`) + frontend `deliverability.ts` assertions |
| **RADIUS & COORDS** | Dynamic `5 -> 10 -> 5 km` updates, vendor coordinate shifts, cache invalidation, and unauthorized radius update rejection (`401`/`404`) | **PASS** | `vegamart018-geo-coverage.test.ts` Test 4 (`PATCH /vendors/location`) |
| **ROAMING & PAGINATION** | Fresh active `VendorDailyLocation` (`<= 24h`) honors roaming coordinates; stale broadcasts fall back to profile coords; exact pre-pagination `pagination.total` | **PASS** | `vegamart018-geo-coverage.test.ts` Test 5 |
| **CUSTOMER LOCATION** | Selected saved addresses, GPS, and pinned map coordinates retained across village/city boundaries; safe missing-coordinate fallback | **PASS** | [use-location.ts](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/hooks/use-location.ts), [CitySelectorModal.tsx](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/components/layout/CitySelectorModal.tsx), `vegamart018-geo-coverage.test.ts` Test 3 |
| **MAPS & PREVIEW** | Leaflet `<Circle>` in metres on vendor map & settings + non-blocking informational nearby places preview (`GET /locations/nearby-places`) | **PASS** | [vendor-map.tsx](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/components/vendor/vendor-map.tsx), [shop-location-form.tsx](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/components/vendor/shop-location-form.tsx), [nearby-coverage-preview.tsx](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/components/vendor/nearby-coverage-preview.tsx) |

- **Post-VEGAMART-018 Regression Suite:** `cd backend && npm test` passed **83/83 suites, 794/794 tests** (`0` failures, `0` skipped); backend `tsc --noEmit` & `npm run build` and frontend `tsc --noEmit` & `vite build` passed. Full details in [VEGAMART-018_REPORT.md](file:///Users/pushp/Desktop/pushp/vegamart/VEGAMART-018_REPORT.md).
