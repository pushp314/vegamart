# VegaMart Consolidated Client Acceptance Report (`VEGAMART-FINAL`)

**Date:** 2026-12-23  
**Release Verdict:** **READY FOR CLIENT ACCEPTANCE** *(NOT yet promoted to production — pending staging HTTPS physical-device QA and explicit owner sign-off)*

---

## Mandatory 27-Point Client Acceptance Matrix

| # | Requirement | Expected Behavior | Actual Behavior | Test Method & Evidence | Env | Status | Limitations |
|---|---|---|---|---|---|---|---|
| 1 | Product editing no longer returns `Malformed query` | Edit with `category_id` + `vendor_custom_category_id` (`null` or UUID) succeeds | Returns `200`, persists cleanly | `vegamart012-product-edit.test.ts`, `vegamart016` Test 1 | `gali_connect_test` | **PASS** | — |
| 2 | Product categories persist correctly | Marketplace & custom category updates survive reload | Verified via DB re-read & API | `vegamart012-product-edit.test.ts` | `gali_connect_test` | **PASS** | Legacy dev rows flagged in read-only audit |
| 3 | Existing products remain unaffected | Identifiers, prices, MRP, stock, variants, images intact | Verified; failed updates roll back inventory atomically | `vegamart012-product-edit.test.ts` | `gali_connect_test` | **PASS** | — |
| 4 | Social Media appears in vendor navigation | Dedicated sidebar entry on desktop & mobile drawer | `vendor.tsx:140` (`url: "/vendor/social-media"`) | Code inspection + SSR build | Local | **PASS** | Visual drawer tap check pending device QA |
| 5 | Vendors can manage multiple social links | CRUD, toggle, reorder, all 10 platforms, no arbitrary limit | All operations verified; cross-vendor returns `403` | `vegamart014-social-links.test.ts` (`6/6`) | `gali_connect_test` | **PASS** | — |
| 6 | Enabled social links appear on storefronts | Visible on `/vendors/:id` & `/store/:slug/`; disabled hidden | Public endpoint filters `is_active: true`; unified `VendorStorefrontContent` | `vegamart014`, `vegamart016` Test 2, `vendors.$vendorId.tsx:284` | `gali_connect_test` | **PASS** | Visual render pending staging browser check |
| 7 | Category design matches client reference | `VisualCategoryFilter` with images, green border/check, scroll, `See All` | Built with DB images/names, fallback & skeleton | Component audit + `vegamart015` + SSR build | Local | **PASS** (Code) | Physical mobile visual QA pending |
| 8 | Budget filtering works | `₹100`–`₹1000`, custom max, clear budget on `Product.price` | Filters server-side before pagination | `vegamart015-filters.test.ts` (`3/3`) | `gali_connect_test` | **PASS** | — |
| 9 | Combined filters work correctly | Category + budget + search + pagination + sort together | Accurate `pagination.total`, reset on filter change | `vegamart015`, `vegamart016` Test 3 | `gali_connect_test` | **PASS** | — |
| 10 | Vendor custom categories remain isolated | Vendor A cannot use Vendor B custom category; fallback DB categories | Cross-vendor `403`; scoped fallback endpoint | `vegamart012`, `vegamart015` | `gali_connect_test` | **PASS** | — |
| 11 | Personal Store admin toggle works | Default `false`, admin-only `PATCH`, persisted, audited | Non-admin `403`; live toggle reflects immediately | `personal-storefront-activation.test.ts`, `vegamart016` Test 4 | `gali_connect_test` | **PASS** | — |
| 12 | Eligible vendors show Download Store option | Visible near Share Store for eligible vendors | Rendered across `browser`, `marketplace_pwa`, `webview_or_unsupported` | `vendors.$vendorId.tsx` + `use-pwa-install.ts` + build | Local | **PASS** (Code) | Visual device check pending |
| 13 | Marketplace PWA users receive usable install path | Full-page `/store/:slug/?install=1` link + instructions | `InstallShopModal` handles `marketplace_pwa` & WebView | Code inspection + build | Local | **NOT VERIFIED** (Device) | Requires installed VegaMart PWA on HTTPS device |
| 14 | Vendor installation uses correct app identity | Unique `id`, `name`, `short_name`, `start_url`, `scope`, manifest | Manifest-scoped `beforeinstallprompt` + `MutationObserver` | `vendor-pwa-manifest.test.ts`, `vegamart016` Test 4 | `gali_connect_test` | **PASS** (API/Code) | WebAPK creation requires Android hardware |
| 15 | Installed PWA uses vendor branding | `192`/`512`/maskable PNGs from vendor logo or monogram | Zero VegaMart fallbacks in manifest, `server.ts`, `sw.js` | `vendor-icon.service.test.ts`, `vegamart016` Test 4 | `gali_connect_test` | **PASS** (API/PNG) | Physical launcher icon check pending |
| 16 | Installed store shows only its own products | Vendor-scoped catalog, search, custom categories, recommendations | Backend enforces `vendor_id` scope | `storefront-isolation.test.ts`, `vegamart016` | `gali_connect_test` | **PASS** | — |
| 17 | No cross-vendor cart or checkout contamination | Storefront rejects foreign vendor items | Backend `400` + scoped storefront cart key | `vegamart016` Test 5 | `gali_connect_test` | **PASS** | — |
| 18 | Deactivated personal stores become unavailable | `404` manifest/icon, unavailable screen, no marketplace redirect | Verified in `server.ts`, `store.$vendorSlug.tsx`, `vendor-icon.service.ts` | `vegamart016` Test 4 + code audit | `gali_connect_test` | **PASS** (API/Code) | Previously installed app device check pending |
| 19 | Eligible customers inside radius discover shop | `distance_km <= delivery_radius_km` across discovery/search/map | Sakti `1, 3, 4.9, 5.0 km` covered across all APIs | `vegamart018-geo-coverage.test.ts` Tests 1–2 | `gali_connect_test` | **PASS** | — |
| 20 | Nearby villages not excluded by city or pincode | Cross-village/pincode/spelling inside radius remain visible | `Baradwar` (`3 km`), `Champa` (`4.9 km`), `Sakti Nagar` (`5.0 km`) included | `vegamart018-geo-coverage.test.ts` Tests 1–3 + frontend assertions | `gali_connect_test` | **PASS** | — |
| 21 | Customers outside coverage blocked from delivery | `5.1 km` same city & `6 km` other town blocked; Self Pickup allowed | `OUT_OF_DELIVERY_RADIUS` (`400`) on delivery; `200` on Self Pickup | `vegamart018-geo-coverage.test.ts` Test 3 | `gali_connect_test` | **PASS** | — |
| 22 | Existing payment workflows remain operational | COD, Razorpay sandbox, verification, idempotency | Unit/integration payment suites pass | `npm test` (`83/83` suites) | `gali_connect_test` | **PASS** | Live Razorpay checkout not invoked per rule |
| 23 | Existing order workflows remain operational | Order creation, stock reservation, selected image persistence | Passed end-to-end | `release-e2e.test.ts`, `vegamart016` Test 5 | `gali_connect_test` | **PASS** | — |
| 24 | Existing delivery and tracking remain operational | Rider auth, tracking HMAC token, live updates, roaming freshness | Passed unit/integration checks | `tracking.service.test.ts`, `vegamart018` Test 5 | `gali_connect_test` | **PASS** | Live GPS ride test pending staging |
| 25 | Existing admin and vendor features remain operational | Vendor approval/suspend, categories, settings, coupons, analytics | Passed full backend suite + builds | `npm test` (`83/83` suites) | `gali_connect_test` | **PASS** | Desktop admin UI visual walk pending |
| 26 | Production builds pass | Backend TS build + Frontend Vite/Nitro SSR build + Prisma valid | All passed (`exit 0`) | `task-2824` & `task-2825` | Local | **PASS** | — |
| 27 | No new release-blocking security findings | Zero new critical/high findings introduced by our code | Hardened `error-handler.ts`, `sw.js`, `server.ts`; pre-existing npm advisories noted | `VEGAMART_FINAL_SECURITY_REPORT.md` | Local | **PASS** (New code) | Pre-existing upstream npm advisories tracked |

---

## Required Manual Physical-Device Checks (Currently **NOT VERIFIED**)

- **Android Chrome:** Install 2 distinct enabled vendor PWAs simultaneously; verify icons, names, standalone scopes, and deactivation state.
- **iOS Safari:** Share -> Add to Home Screen flow + verify `CriOS`/`FxiOS` displays Safari instructions.
- **Installed VegaMart Marketplace PWA:** Tap **Download Store** inside standalone VegaMart app and follow browser install URL handoff.
- **Mobile Vendor Dashboard & Desktop Admin Dashboard:** Visual layout, dark mode, drawer navigation, budget filter wrapping, and Leaflet radius circle interaction.
