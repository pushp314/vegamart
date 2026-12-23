# VegaMart Final QA & Verification Test Report (`VEGAMART-001` – `VEGAMART-008`)

**Date:** 2026-12-23  
**Scope:** Automated unit tests, integration tests, real PostgreSQL E2E verification (`gali_connect_test`), TypeScript compilation, production builds, lockfile verification, backup verification, and changed-file lint checks after all hardening edits.

---

## 1. Phase 1 Failure Resolution Summary

Prior baseline (`VEGAMART_RELEASE_REPORT.md`) had **`7` failing backend test suites (`32` failed / `755` total tests)**, all traced to pre-existing issues predating `VEGAMART-001`:

| Failing Suite | Verified Root Cause | Resolution Applied | Outcome After Fix |
|---|---|---|---|
| `tests/unit/product.homepage.test.ts` | Pre-existing `calculateStoreAvailability` check in `product.repository.ts` expected `is_open: true` on vendor rows; `makeVendorRow` test fixture lacked `is_open` / schedule defaults. | Updated `makeVendorRow` test fixture cleanly with `is_open: true` + schedule defaults. | **Passed (`8/8`)** |
| `tests/unit/file-validation.test.ts` | Pre-existing commit `f02ecd35` raised `MAX_IMAGE_SIZE_BYTES` to `50 MB` (`upload.middleware.ts:11` / `constants/index.ts:36`), leaving `file-validation.test.ts` asserting old `5 MB`. | Updated `file-validation.test.ts` expectation to `50 * 1024 * 1024` (`50 MB`). | **Passed (`19/19`)** |
| `tests/unit/upload.service.test.ts` | `upload.service.ts` added Prisma asset-ownership queries (`productImage.findFirst`, `vendorProfile.findFirst`) without mocking `prisma` in unit test. | Mocked `prisma` in unit test and added negative test confirming non-owners receive `403 FORBIDDEN`. | **Passed (`6/6`)** |
| `tests/unit/admin-delivery.service.test.ts` | `admin-delivery.service.ts` added `prisma.masterOrder.groupBy` / `deliveryCashSettlement.groupBy` via named `{ prisma }` import without mocking `prisma`. | Mocked named + default `prisma` exports cleanly in unit test. | **Passed (`6/6`)** |
| `tests/unit/payment.service.test.ts` | `payment.service.ts` called `prisma.order` / `prisma.masterOrder` directly while unit test mocked only repositories + missed vendor notification on single-order verify + **real delivery-role auth bypass bug**. | Wired `prisma` unit mock, fixed `isAssignedDeliveryPartner` + single-order vendor notification bug, and added negative delivery-auth tests (`403`). | **Passed (`27/27`)** |
| `tests/unit/delivery.service.test.ts` | `delivery.service.ts` evolved pre-VEGAMART (`d559c5d` & MasterOrder refactor: added `MasterOrder` claim, `getCashInHandSummary`, `"PENDING"` allowed in radar, `realtime.publishDeliveryAssigned`) and omitted `return` on `acceptDelivery`. | Added `acceptDelivery` return payload & Self Pickup/cancelled pre-guards, aligned mocks (`masterOrder`, `payment`, `deliveryCashSettlement`, `trackingCreditService`, `loadEnv`), updated `d559c5d` `"PENDING"` test truthfully. | **Passed (`26/26`)** |
| `tests/integration/integration.routes.test.ts` | `GET /api/v1/delivery/order/:id/tracking` used `optionalAuthenticate` + guest bypass (**real PII/location exposure bug** instead of returning `401`). | Added `authenticateOrRiderToken` + HMAC-SHA256 `rider-token.ts` + removed `"guest"` bypass. | **Passed (`41/41`)** |

**Isolated Test DB Configured:** All 34 Prisma migrations were applied to the dedicated `gali_connect_test` database (`tests/setup-after-env.ts` pins `DATABASE_URL` to `gali_connect_test`), ensuring zero accidental test writes against development (`gali_connect`) or production databases.

---

## 2. Final Verification Matrix (Executed After Final Edit)

| Check | Exact Command | Result | Scope & Exact Counts |
|---|---|---|---|
| **Backend Typecheck** | `cd backend && npm run typecheck` | **Passed** | `tsc --noEmit` — `0` errors. |
| **Backend Build** | `cd backend && npm run build` | **Passed** | `tsc -p tsconfig.build.json` — `0` errors. |
| **Full Backend Test Suite** | `cd backend && npm test -- --silent` | **Passed** | **77 passed, 0 failed (`77` suites); 763 passed, 0 failed (`763` tests)**. Includes new `tests/integration/release-e2e.test.ts` (`4` end-to-end tests against `gali_connect_test`). |
| **Prisma Migration Status (`gali_connect`)** | `cd backend && npx prisma migrate status` | **Passed** | `34 migrations found in prisma/migrations`, `Database schema is up to date!`. |
| **Prisma Migration Status (`gali_connect_test`)** | `DATABASE_URL=...gali_connect_test npx prisma migrate status` | **Passed** | All `34` migrations applied cleanly. |
| **Frontend Service Worker Syntax** | `cd gali-connect-main && node --check public/sw.js` | **Passed** | Exit `0`. |
| **Frontend Typecheck** | `cd gali-connect-main && npx tsc --noEmit` | **Passed** | Exit `0`. |
| **Frontend Production SSR Build** | `cd gali-connect-main && NITRO_PRESET=node-server npm run build` | **Passed** | Vite client + Nitro Node SSR `.output/server/index.mjs` built cleanly (exit `0`). |
| **Lockfile Verification** | `npm ci --dry-run` in both `backend/` & `gali-connect-main/` | **Passed** | Both `package-lock.json` files up to date (exit `0`). |
| **PostgreSQL Backup Verification** | `pg_dump "postgresql://pushp@localhost:5432/gali_connect" \| gzip > ... && gunzip -t ...` | **Passed** | Verified valid compressed dump (`123K`), cleaned up temp archive cleanly. |
| **Category Reconciliation Dry-Run** | `cd backend && npx tsx scripts/backfill-vendor-categories.ts --dry-run` | **Passed** | `14` vendors scanned: `3` linked, `11` reported unmatched/ambiguous cleanly without guessing. |
| **Backend Changed-Files ESLint** | `cd backend && npx eslint --quiet <modified & new files>` | **Partial (Pre-existing)** | `0` errors in all newly created files (`rider-token.ts`, `category-filter.ts`, `product-image.ts`, `vendor-manifest.ts`, `vendor-custom-category.*`) and `auth.middleware.ts` / `delivery.routes.ts` / `delivery.controller.ts` / `payment.repository.ts`. `10` pre-existing errors (`prefer-const`, `no-empty`, `no-useless-assignment`, unused var) exist on untouched legacy lines in `delivery.service.ts` (`3`), `order.service.ts` (`3`), `payment.service.ts` (`1`), and `checkout.service.ts` (`3`). |
| **Frontend Changed-Files ESLint** | `cd gali-connect-main && npx eslint --quiet --rule 'prettier/prettier: off' <edited/new release files>` | **Partial (Pre-existing)** | `0` errors on `store.$vendorSlug.tsx`, `utils.ts`, `StorefrontShell.tsx`, `storefront-context.tsx`, `pwa-head-sync.tsx`, `use-pwa-install.ts`, `InstallShopModal.tsx`, and `server.ts`. `36` pre-existing errors (`@typescript-eslint/no-explicit-any`, `prefer-const`, `no-empty`) remain on untouched lines of `rider.$orderId.tsx` (`4`) and `vendor.orders.tsx` (`32`). |
| **Frontend Automated Unit Tests** | `cd gali-connect-main && npm run test` | **Not Configured** | `Missing script: "test"` in `gali-connect-main/package.json`. |
| **Physical Mobile / Staging HTTPS Browser Tests** | Multi-vendor WebAPK install, iOS Safari A2HS, live Nginx TLS reload | **Not Executed** | Could not execute in local non-TLS environment; gated in Staging Verification Checklist prior to production cutover. |

---

## 3. End-to-End Integration Cases Verified (`tests/integration/release-e2e.test.ts` on `gali_connect_test`)

1. **Admin Personal Storefront & Dynamic Manifests:** Confirmed `403` for non-admin activation; `404` manifest when disabled; `200 application/manifest+json` with scoped `id`, `start_url`, `scope` (`/store/<slug>/`) when enabled; `404` immediately upon admin deactivation.
2. **Custom Category Ownership & Safe Delete:** Confirmed Vendor A CRUD works, cross-vendor delete rejected (`403`), product assignment persists, and deleting custom category sets `Product.vendor_custom_category_id = null` without deleting products.
3. **Storefront Checkout, Pricing, Image Persistence, Idempotency & Rider Security:** Confirmed cross-vendor storefront product checkout rejected (`400`); preview computes variant pricing (`1kg` @ ₹220 × 2 = ₹440), coupon discount (`₹30`), delivery fee (`₹25`), and tax; COD placement reserves inventory (`reserved: 2`, `stock: 48`); duplicate `idempotency_key` with coupon replays saved response without `COUPON_PER_USER_LIMIT`, `P2000`, or double reservation; selected 2nd product image (`image_url` / `selected_image_id`) survives across customer & vendor order APIs; unauthenticated & mismatched tracking requests return `401`, while matching HMAC `rider_task_url` returns `200`.
4. **Razorpay Sandbox Lifecycle & Payment Authorization:** Confirmed `ADVANCE` checkout initiation (`25%` < total) + signature-verified order creation (`201`) preserving `selected_image_id`; `record-failure` on `MasterOrder` (`200`); `retry` order creation (`200`); unassigned delivery partner blocked (`403`) on `verifyPayment`, `retry`, and `dynamic-qr`; and customer `switch-to-cod` (`200`).
