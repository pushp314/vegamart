# VegaMart Production Readiness Assessment (`VEGAMART-001` – `VEGAMART-009`)

**Assessment Date:** 2026-12-23  
**Scope Audited:** `backend/`, `gali-connect-main/`, `deploy/`, `backend/prisma/migrations/`, plus prior audit documents (`VEGAMART_UPGRADE_PLAN.md`, `VEGAMART-001_REPORT.md`, `VEGAMART_RELEASE_REPORT.md`).  
**Deployment Executed:** None (awaiting owner sign-off and staging HTTPS gate).

---

## Final Release Decision

### **NOT READY FOR PRODUCTION** *(Code & Automated Test Suites Verified Green; Pending Staging HTTPS PWA & VPS Pre-Flight Gate)*

All implemented application changes across `VEGAMART-001` – `VEGAMART-008`, all Phase 1 test repairs, and all Phase 2/4/5 security & correctness fixes pass compilation, builds, database migration checks, and **`77/77` backend test suites (`763/763` tests)** against an isolated migrated PostgreSQL test database (`gali_connect_test`).

Production promotion remains gated on **two operational verification items** that could not be executed in a local non-TLS environment:

1. **Staging HTTPS & Physical Device PWA Gate:** WebAPK installation (two distinct vendor stores), iOS Safari Add to Home Screen, standalone disabled-store rendering without marketplace redirect, and live Nginx `/sw.js` & `.webmanifest` response headers must be verified against a live HTTPS staging host before enabling live traffic.
2. **Production DB Backup & Legacy Category Reconciliation Review:** Operator must take a verified PostgreSQL backup and run `backfill-vendor-categories.ts --dry-run` on production data before finalizing manual category assignments for unmatched legacy strings.

Once the Staging Verification Checklist in `VEGAMART_DEPLOYMENT_RUNBOOK.md` completes cleanly, the codebase satisfies release engineering criteria for **READY FOR PRODUCTION**.

---

## 1. Verification Against Prior Reports (`VEGAMART_UPGRADE_PLAN.md`, `VEGAMART-001_REPORT.md`, `VEGAMART_RELEASE_REPORT.md`)

- **`VEGAMART-001` through `VEGAMART-008` Confirmed Implemented:**
  - `VEGAMART-001`: `VendorProfile.category_id` FK (`Category`), safe SQL + script backfill, `AND`-safe filtering, `subcategory_id` on `GET /vendors`, `vendor_category_id` / `vendor_category` on `GET /products` preserving `Product.category_id`, `"All"` reset, canonical vendor card badges, TanStack Query key isolation.
  - `VEGAMART-002`: Consistent 1:1 (`aspect-square`) product image containers (`product-display.ts`, product cards, galleries), 3-second auto-sliding `VendorBannerCarousel` with unmount cleanup, XSS-safe multiline `FormattedDescription`.
  - `VEGAMART-003`: Satellite default tiles (`map-layers.ts`), vendor-centered maps without scroll hijacking while preserving `+`/`-` zoom controls, shop review creation & display fixes.
  - `VEGAMART-004`: `CartItem.selected_image_id` / `selected_image_url` and `OrderItem.selected_image_id` persisted through Add to Cart, Buy Now, checkout backend ownership validation, customer order history, vendor orders, and tracking views, with historical order fallbacks.
  - `VEGAMART-005`: `VendorCustomCategory` table & `Product.vendor_custom_category_id` (`ON DELETE SET NULL`), authenticated CRUD routes enforcing vendor ownership, dashboard category manager & product selector, customer storefront `Shop by Category` carousel.
  - `VEGAMART-006`: `VendorProfile.personal_store_enabled` (default `false`), admin-only `PATCH /api/v1/admin/vendors/:vendor_id/personal-store`, confirmation dialog when disabling, suspended-vendor restrictions preserved.
  - `VEGAMART-007`: Multi-tenant `/store/$vendorSlug/...` architecture, vendor-isolated carts (`vegamart_cart_store_<vendorId>`), login/signup redirect preservation, storefront-aware sharing, disabled-store fallback to marketplace for ordinary links, backend `vendor_id` checkout & order scoping.
  - `VEGAMART-008`: Per-vendor `manifest.webmanifest` (`id`, `start_url`, `scope`, vendor name/logo), SSR head & manifest proxy (`gali-connect-main/src/server.ts`), install button gated on activation & browser capability, partitioned `sw.js` (`vegamart-v6`) bypassing auth/cart/checkout/order mutations.
- **Note on `VEGAMART-009` Reference:** No separate `VEGAMART-009` feature specification existed in `VEGAMART_UPGRADE_PLAN.md`; the pre-release security, test, checkout, PWA, and DevOps hardening executed across Phases 1–9 completes the release readiness work.

---

## 2. Critical Security, Checkout & Reliability Bugs Found & Fixed in Hardening

1. **Payment Authorization Bypass (`backend/src/services/payment.service.ts`):**
   - Previously `verifyPayment` and `retryPayment` included `|| req.user?.role === "delivery"` inside `isAssignedDelivery`, and `generateDynamicOrderQr` checked only `_req.user?.role === "delivery"`. Any authenticated delivery partner could act on unassigned or other drivers' orders.
   - **Fix:** Added strict `isAssignedDeliveryPartner(order, user)` enforcing `Boolean(order.delivery_partner_id)` matching `user.delivery_id` or `user.id`. Also restored missing vendor notifications on single-order `verifyPayment`.
2. **Unauthenticated Order Tracking & Rider Endpoints (`delivery.routes.ts`, `delivery.controller.ts`, `delivery.service.ts`, `order.service.ts`, `rider-token.ts`):**
   - `GET /delivery/order/:id/tracking`, `POST /delivery/order/:id/location`, and `POST /delivery/order/:id/complete-otp` used `optionalAuthenticate` with a `user.id !== "guest"` skip in `getDeliveryTracking`, exposing customer phone, name, addresses, and coordinates anonymously (`integration.routes.test.ts` failed `401` expectation).
   - **Fix:** Replaced with `authenticateOrRiderToken`, removing the guest bypass and minting order-scoped HMAC-SHA256 capability tokens (`signRiderToken`) for vendor-shared `/rider/:orderId?token=...` shop-rider links while returning `401 UNAUTHORIZED` cleanly to unauthenticated requests.
3. **`Payment.master_order_id` Omitted in Repository `baseSelect` (`backend/src/repositories/payment.repository.ts`):**
   - `baseSelect` omitted `master_order_id: true`, causing `verifyPayment` / webhook resolution on `MasterOrder` payments to fail with `404 Order not found`. Added `master_order_id: true`.
4. **`recordPaymentFailure` Failing `404` on `MasterOrder` (`backend/src/services/payment.service.ts`):**
   - Passed `MasterOrder.id` into `orderRepo.updateOrderStatus` (`P2025`) and used `paymentRepo.findByOrderId` without checking `findByMasterOrderId`. Fixed to iterate `order.orders` and check `isMasterOrder`.
5. **Checkout Idempotency `P2000` Overflow & Coupon Retry Rejection (`backend/src/services/checkout.service.ts`):**
   - `computeRequestHash` concatenated full UUIDs and coupon codes verbatim (>128 chars), overflowing `checkout_idempotencies.request_hash VARCHAR(128)` (`P2000 VALUE_TOO_LONG`), and `buildSummary` ran `couponService.validate()` before idempotency replay checks (`400 COUPON_PER_USER_LIMIT`).
   - **Fix:** Hash canonical strings `> 120` chars via `sha256Hex` (`64` chars) and check `checkoutIdempotencyRepo.findByKey` prior to clearing carts or running coupon consumption validation.
6. **Disabled Installed PWA Redirection Button (`gali-connect-main/src/routes/store.$vendorSlug.tsx`) & Open-Redirect Hardening (`utils.ts`):**
   - Removed the `"Open Store in Browser"` marketplace link button when `isStandalonePwa()` is true (retaining marketplace fallback strictly for ordinary browser links). Hardened `getSafeRedirect` against `/\` and CR/LF open-redirect payloads.
7. **Deploy Script Production Hazards (`deploy/deploy.sh`, `deploy/lib/postgres.sh`, `deploy/lib/node.sh`, `deploy/templates/nginx.conf`):**
   - Prevented `prisma:seed` from running on populated databases (avoiding overwriting production categories/vendors/membership plans), switched to `npm ci` -> build -> migrate -> `npm prune --omit=dev`, aborted deploys if pre-migration DB backup fails, replaced full Redis flush risk with targeted catalog prefix invalidation, fixed Node >=20 version check, and added explicit `/sw.js` & `.webmanifest` no-cache directives in Nginx template.

---

## 3. Database Migration & Category Reconciliation Report

### Schema & Lock Safety
All 5 pending/new migrations (`20261123114000`, `20261223000000`, `20261223010000`, `20261223020000`, `20261223030000`) are strictly additive (`ADD COLUMN IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, nullable or `DEFAULT false` booleans, `ON DELETE SET NULL` on product category links). No destructive `DROP` / `ALTER COLUMN TYPE` rewrites exist. PostgreSQL table locks are brief metadata-only `ACCESS EXCLUSIVE` locks during DDL + fast index builds (acceptable low traffic impact on `vendor_profiles` and `products`).

Verified row counts intact on local `gali_connect` before and after checks:
- `users`: `25`, `vendor_profiles`: `14`, `products`: `10`, `orders`: `13`, `master_orders`: `14`, `payments`: `6`, `categories`: `13`.

New foreign-key and lookup indexes verified in PostgreSQL (`pg_indexes`):
- `vendor_profiles_category_id_idx`
- `products_vendor_custom_category_id_idx`
- `vendor_custom_categories_vendor_id_idx`, `vendor_custom_categories_vendor_id_name_key`

### Category Reconciliation Dry-Run (`gali_connect`)
`npx tsx scripts/backfill-vendor-categories.ts --dry-run` against local `gali_connect` reported:
- **Total vendors:** `14` (`3` already linked via `category_id`, `0` new ambiguous guesses, `11` unlinked legacy strings).

| Legacy `VendorProfile.category` | Count | Vendors | Active Target Status & Action |
|---|---|---|---|
| `"Vegetables"` / `"vegetables"` | `3` | Subbamma's Veg Cart, Fresh Sabzi Stall, RAmu boubou | **Ambiguous / Manual Review:** Only combined `Fruits & Vegetables` exists in `categories`; admin should confirm assignment via Vendor Membership / Vendor Settings or create a dedicated `Vegetables` category. |
| `"Fruits"` | `3` | Mango Season Fruit Cart, Banana Bros, Cut Fruit Express | **Ambiguous / Manual Review:** Only combined `Fruits & Vegetables` exists in `categories`; manual assignment recommended. |
| `"Snacks"` | `4` | Samosa Junction, Bhel Puri Corner, Ganesh Tea Kade, Golgappa Wala | **Ambiguous / Manual Review:** Only `Bakery & Snacks` exists (`Ganesh Tea Kade` may require a Beverage/Tea category); do not auto-guess. |
| `"Ice Cream"` | `1` | Amul Ice Cream Wala | **Unmatched:** No `Ice Cream` or `Desserts` row exists in `categories`; stays visible under `All` until Admin creates category or maps manually. |

---

## 4. Infrastructure & Runtime Requirements Matrix

| Component | Requirement Verified from Codebase | Notes |
|---|---|---|
| **Node.js** | `>= 20.0.0` (Node 20 LTS or 22 LTS) | Enforced in `backend/package.json#engines`; `deploy/lib/node.sh` installs 22.x and validates `>= 20`. |
| **PostgreSQL** | PostgreSQL 15+ (with `gen_random_uuid()`) | Uses `@db.Uuid`, `JSONB`, `prisma migrate deploy`; requires `pg_dump`/`gzip` backups. |
| **Redis** | Redis 6+ (`maxmemory-policy allkeys-lru`) | Caches catalog (`vendors:*`, `products:*`, `categories:*`), rate limits, webhook dedupe (`env.CACHE_TTL_SECONDS_DEFAULT`). |
| **Cloudflare R2 / S3** | Existing R2 env keys required | Validated `50 MB` upload cap (`MAX_IMAGE_SIZE_BYTES`), magic-byte sniffing, owner-checked deletes. |
| **Razorpay** | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `VITE_RAZORPAY_KEY_ID` | Live webhook uses raw request body HMAC check (`express.json({ verify })`). |
| **Frontend SSR Runtime** | Nitro `node-server` (`NITRO_PRESET=node-server`) | Outputs `.output/server/index.mjs` executed by PM2 on port `3000`; handles `/store/:slug/manifest.webmanifest`, `/store/:slug/logo`, SSR head rewrite. |
| **Reverse Proxy (Nginx)** | HTTP/HTTPS + WebSocket (`Upgrade`) + `/sw.js` no-cache + `.webmanifest` `application/manifest+json` | Backend proxied on `127.0.0.1:8080`, Frontend SSR on `127.0.0.1:3000`. |
| **Health Checks** | Backend `GET /api/v1/health` (+ `/health/all`), Frontend `GET /` | Exempted from maintenance mode in `backend/src/app.ts`. |
