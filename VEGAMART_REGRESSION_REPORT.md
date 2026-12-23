# VegaMart Regression & Impact Report (`VEGAMART-FINAL`)

**Date:** 2026-12-23  
**Test Database:** Isolated PostgreSQL `gali_connect_test` (all **35** migrations applied)  
**Dev Database:** `gali_connect` (read-only audit scripts only; zero test mutations)

---

## 1. Baseline vs. Final Test Results

| Checkpoint | Backend Jest Suites | Backend Tests | Backend Typecheck & Build | Frontend Typecheck & SSR Build | SW Syntax |
|---|---|---|---|---|---|
| **Pre-VEGAMART-012 (`VEGAMART_RELEASE_REPORT.md`)** | 69 passed, 7 failed (76 total) | 720 passed, 35 failed (755 total) | Passed | Passed | Passed (`vegamart-v6`) |
| **Post-VEGAMART-016 (`VEGAMART_FINAL_TEST_REPORT.md`)** | 82 passed, 0 failed (82 total) | 789 passed, 0 failed (789 total) | Passed | Passed | Passed (`vegamart-v7`) |
| **Final `VEGAMART-FINAL` Verification (`task-2824` & `task-2825`)** | **83 passed, 0 failed (83 total)** | **794 passed, 0 failed (794 total)** | **Passed (`exit 0`)** | **Passed (`exit 0`, `3625` modules)** | **Passed (`vegamart-v8`)** |

- **Note on earlier transient failure:** One earlier parallel Jest run recorded a transient `404` on `GET /api/v1/auth/google/url` in `tests/integration/auth.routes.test.ts` (prior session); subsequent `--runInBand` and final parallel `npm test -- --silent` (`task-2824`) passed all **83/83 suites (`794/794` tests)** with `0` failures and `0` skipped.
- **Note on regressions fixed during `VEGAMART-018`:** Adding `vendorRepo.getMaxApprovedRadiusKm()` initially broke 2 mocked unit test files (`vendor-location.service.test.ts` and `search.service.test.ts` — 4 tests). Resolved by guarding `typeof vendorRepo.getMaxApprovedRadiusKm === "function"` in `vendor.service.ts` and `search.service.ts`; both suites now pass cleanly.

---

## 2. Existing Failures / Non-Blocking Repo Technical Debt

1. **Frontend Automated Test Suite:** `gali-connect-main/package.json` has no `"test"` script configured. Frontend `deliverability.ts` boundary logic was verified via `npx tsx` assertion checks (`FRONTEND_DELIVERABILITY_ASSERTIONS_PASSED`), not a persistent Jest/Vitest runner.
2. **Pre-existing ESLint / Prettier Debt:** Full frontend/backend lint suites contain pre-existing `@typescript-eslint/no-explicit-any` and Prettier formatting errors in legacy files (e.g., `vendor-map.tsx:17` `L.Icon.Default.prototype`, `vendor.products.tsx`, `vendors.$vendorId.tsx`). Newly authored files (`nearby-coverage-preview.tsx`, `filters/*`, `error-handler.ts`, `geo.ts`) pass ESLint with `0` errors.
3. **Production Dependency Advisories:** `npm audit --omit=dev` reports pre-existing upstream advisories (`26` backend, `15` frontend); documented in `VEGAMART_FINAL_SECURITY_REPORT.md` without speculative major-version upgrades.
4. **Legacy Unmatched/Ambiguous Data (Read-Only Dry Runs on `gali_connect`):**
   - `backfill-vendor-categories.ts --dry-run`: `14` vendors (`3` already linked, `0` newly matched, `11` unmatched legacy strings such as `"Vegetables"`, `"Fruits"`, `"Ice Cream"`, `"Snacks"`).
   - `reconcile-product-categories.ts`: `8` active products (`2` aligned, `1` unambiguous proposed: *Alooo* `Dairy 1` -> `Fruits & Vegetables`, `5` ambiguous manual review: *Farm Eggs*, *Whole Wheat Bread*, and 3 electronics SKUs under legacy `"Vegetables"` vendor *Subbamma's Veg Cart*). Zero automatic overwrites performed.

---

## 3. Dependency Impact Analysis

| Change Area | Dependent Modules Checked | Verification Evidence |
|---|---|---|
| `product.service.ts` / `product.repository.ts` / `inventory.repository.ts` | Product creation/edit/delete, stock reservation, variants, images, custom categories | `vegamart012-product-edit.test.ts`, `product.service.test.ts`, `stock-inventory-lifecycle.test.ts`, `vegamart016-client-acceptance.test.ts` |
| `vendor-icon.service.ts` / `vendor-manifest.ts` / `server.ts` / `sw.js` | Admin activation, SSR manifest head rewrite, standalone deactivation, main VegaMart PWA | `vendor-pwa-manifest.test.ts`, `vendor-icon.service.test.ts`, `personal-storefront-activation.test.ts`, `storefront-isolation.test.ts`, `node --check public/sw.js` |
| `vendor-social-link.*` / `vendor.social-media.tsx` | Vendor dashboard nav (`vendor.tsx`), public storefront & personal store PWA (`VendorStorefrontContent`) | `vegamart014-social-links.test.ts`, `vegamart016-client-acceptance.test.ts` |
| `filters/*` / `products.tsx` / `categories.$categorySlug.tsx` | Marketplace homepage, `/products`, `/categories/$categorySlug`, vendor storefronts | `vegamart015-filters.test.ts`, `vegamart016-client-acceptance.test.ts`, frontend SSR build |
| `geo.ts` / `deliverability.ts` / `checkout.service.ts` / `vendor.*` / `product.*` / `search.*` / `integration.*` | Homepage, Local Shops Near You, street vendor radar, search, categories, cart, checkout, roaming vendor daily broadcasts, location settings | `vegamart018-geo-coverage.test.ts` (`5/5`), `checkout.service.test.ts`, `vendor-location.service.test.ts`, `search.service.test.ts`, `npx tsx` frontend assertions |
| `error-handler.ts` | All file uploads (`multer`) | Backend `npm test` + `eslint src/middlewares/error-handler.ts` (`0` errors) |

---

## 4. Workflows Not Verified in Automated Terminal Environment

- Physical Android Chrome WebAPK installation of 2 distinct vendor stores simultaneously.
- Installed VegaMart marketplace PWA -> **"Download Store"** browser handoff modal on real hardware.
- Physical iOS Safari Share -> Add to Home Screen installation flow & `CriOS`/`FxiOS` guidance.
- Real-browser visual inspection across small Android / iPhone / tablet viewports, dark mode contrast, and live Google/Razorpay sandbox interactive browser flows.
- Live VPS Nginx + PM2 + Redis + Cloudflare R2 deployment smoke test with the new uncommitted release code (not deployed per policy).
