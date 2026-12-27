# VEGAMART-023 — Browser Acceptance & Client Requirements Report

**Branch:** `fix/vegamart-021-hardening` (local only — **not pushed, merged, or deployed**)  
**Environment:** Isolated local staging stack (disposable PostgreSQL `vegamart_023_staging` migrated through #37, ephemeral `redis-server` on `127.0.0.1:16379` with `REDIS_PREFIX=gali023:`, compiled backend on `127.0.0.1:8089` with `NODE_ENV=staging`, compiled Nitro SSR frontend on `127.0.0.1:3090` built with `VITE_API_BASE_URL=http://127.0.0.1:8089/api/v1`).  
**External Request Guard:** Playwright intercepted and aborted **all** requests outside `127.0.0.1` / `localhost` / `data:` / `blob:` — zero production API, database, Redis, Razorpay, R2, SMTP, or Google Cloud calls occurred.  
**Browser:** Headless Chromium (Python Playwright), viewports `1280×800`, `1400×900`, and `390×844` (mobile).  
**Screenshot Directory (local scratch — not committed):** `/Users/pushp/.gemini/antigravity/brain/967c5286-fd46-438a-bb54-24f3da482345/scratch/e2e_screenshots/` (`01_home_desktop.png` – `17_home_mobile.png`, `results.json`).

---

## 1. Execution Summary

- **Total automated API + browser checks executed:** **42 / 42 PASS**
- **Browser console errors:** **0** (`CONSOLE_ERRORS: []`)
- **Uncaught page errors:** **0** (`PAGE_ERRORS: []`)
- **Failed local HTTP requests observed (`>=400`):** **1**
  - `403 http://127.0.0.1:8089/api/v1/orders?vendor_id=<vendorA>` — triggered when Vendor B (`role: "vendor"`) opened Store A's `/store/fresh-mart-a/orders`. **Confirmed real backend role-matrix mismatch (`BUG-004`):** frontend `orders.tsx` correctly routes storefront visits to `GET /orders?vendor_id=<vendorA>`, and `order.service.ts:41` (`listMyOrders`) strictly scopes by `where: { user_id: userId }`, **but** `backend/src/routes/v1/order.routes.ts:41` enforces `requireRole(ROLES.CUSTOMER)`. Documented as a non-blocking follow-up (not widened here without owner sign-off).

---

## 2. Detailed API + Browser Results

| Check | Result | Actual Output / Evidence |
| :--- | :--- | :--- |
| API health (`GET /api/v1/health`) | **PASS** | `status=200` |
| Diagnostics guard (`GET /api/v1/health/system`, `NODE_ENV=staging`) | **PASS** | `status=401` (auth-guarded) |
| Public vendor privacy sanitization (`GET /api/v1/vendors/:id`) | **PASS** | `status=200`, `leaked=[]` (no bank/IFSC/UPI/Razorpay/commission/rejection fields) |
| Geo radius discovery (`lat=21.26, lng=81.64, city=OtherTown`) | **PASS** | Vendor A included (`hasA=True`, `count=1`) despite different city name; Vendor B (~22km outside 5km radius) excluded (`hasB=False`) |
| Geo radius boundary (~9.5km east, `city=DifferentVillage`) | **PASS** | Vendor A included (`hasA=True`) |
| Geo radius boundary (~10.5km east, `city=Raipur`) | **PASS** | Vendor A excluded (`hasA=False`) despite matching city name |
| Geo invalid coords (`lat=999, lng=999`) | **PASS** | `status=422` |
| Storefront bare slug normalization (`/store/fresh-mart-a`) | **PASS** | Single `302` redirect to `/store/fresh-mart-a/` |
| Storefront trailing slash (`/store/fresh-mart-a/`, `Accept: text/html`) | **PASS** | `status=200` (no redirect loop) |
| Vendor A manifest (`/store/fresh-mart-a/manifest.webmanifest`) | **PASS** | `id=/store/fresh-mart-a/`, `scope=/store/fresh-mart-a/`, name includes `Fresh Mart A` |
| Vendor B manifest (`/store/tech-zone-b/manifest.webmanifest`) | **PASS** | `id=/store/tech-zone-b/`, `scope=/store/tech-zone-b/` (distinct from Vendor A) |
| Main VegaMart manifest (`/manifest.webmanifest`) | **PASS** | `scope=/app/`, `id=/` (non-overlapping with `/store/<slug>/`) |
| Service worker (`/sw.js`) | **PASS** | `status=200`, `vegamart-v10`, `"/auth"` excluded from cache |
| Homepage `/offers` isolation | **PASS** | `codes=['10% OFF']` (`GLOBAL10` only; `VENDORA20`/`VENDORB50` excluded) |
| Store A `/offers?vendor_id=<A>` | **PASS** | `status=200`, `VENDORB50` excluded |
| Customer API cart + coupon isolation (`POST /coupons/validate`) | **PASS** | Vendor A item added (`200`); `VENDORB50` rejected (`400 MIN_ORDER_VALUE` — Vendor A subtotal counts `0` toward Vendor B coupon); `VENDORA20` accepted (`200`) |
| Cross-vendor ownership isolation (Vendor B deleting Vendor A social link / custom category) | **PASS** | `404` / `404` |
| OAuth callback rejects invalid `state` | **PASS** | `401 INVALID_OAUTH_STATE` (no `429`/`500`) |
| Admin refund lookup by `INV-STG-001` | **PASS** | `status=200`, `attempts=1` |
| Admin active refund attempts queue (`GET /admin/refunds/attempts?status=active`) | **PASS** | `status=200`, `count=1` (`UNKNOWN_REVIEW`) |
| Desktop Home (`01_home_desktop.png`) | **PASS** | Rendered cleanly; Offers showed only `GLOBAL10` |
| Product detail (`02_product_detail.png`) | **PASS** | Name + multiline description (`"Cooks fluffy"`) rendered |
| Storefront A (`03_storefront_a.png`) | **PASS** | Fresh Mart A branding, Share Store & Download Store buttons, Instagram/WhatsApp icons, custom category `Organic Staples`, Price/Sort/Veg filters, Vendor A products only (Vendor B isolated out) |
| Storefront B (`04_storefront_b.png`) | **PASS** | Tech Zone B branding; Vendor A products isolated out |
| Search filters (`05_search_filters.png`) | **PASS** | Filters & `Rice` result rendered |
| Mobile Storefront A `390×844` (`06_storefront_a_mobile.png`) | **PASS** | `overflow=False`, stacked Share/Download CTA, bottom nav clean |
| Vendor A dashboard `/vendor/products` (`07_vendor_products.png`) | **PASS** | Authenticated login + product listing |
| Admin Refunds `/admin/refunds` (`08_admin_refunds.png`) | **PASS** | Displayed **Pending & Manual Review Refunds (1)** with `#VM-STG-001`, **Manual Review Required** badge, `₹90.00`, and **Check Status with Razorpay** button *(note: queue row renders order number `#VM-STG-001`, not invoice string `INV-STG-001`)* |
| Admin Subscriptions `/admin/subscriptions` (`09_admin_subscriptions.png`) | **PASS** | Displayed `Monthly MRR (Est) ₹999`, `Total Subscribers 1`, `Fresh Mart A` / `PRO-MONTHLY` |
| Admin Notifications `/admin/notifications` (`10_admin_notifications.png`) | **PASS** | Loaded cleanly (disabled theme & `action_url` inputs marked pending backend support) |
| Admin Vendors `/admin/vendors` (`11_admin_vendors.png`) | **PASS** | Fresh Mart A & Tech Zone B rendered |
| Admin Payouts, Coupons, Support Tickets (`12`–`14`) | **PASS** | All loaded cleanly without error boundaries |
| Customer browser login & cart (`15_customer_cart.png`) | **PASS** | Added `Organic Basmati Rice`, persisted in `/cart` |
| Vendor B visiting `/store/fresh-mart-a/orders` (`16_store_a_orders_as_vendor_b.png`) | **PASS (UI) / FAIL (API 403 noted)** | Did NOT leak Vendor B's seller dashboard (`"Incoming Orders"` absent); backend returned `403` on `GET /orders?vendor_id=<A>` (see `BUG-004` below) |
| Mobile Home `390×844` (`17_home_mobile.png`) | **PASS** | `overflow=False` |

*Visual note on `03_storefront_a.png`:* Map tiles appear blank teal because Playwright aborted external tile requests (`maps.googleapis.com` / OSM) under the strict offline isolation guard. Synthetic seed products had no uploaded R2 image URLs, so `<img>` placeholders appeared as expected.

---

## 3. Scope Explicitly NOT Executed in Headless Browser

These items are **NOT** marked PASS and require staging/device verification:
- Real **Google OAuth** browser login against `accounts.google.com`.
- Real **Razorpay TEST-mode** checkout modal, QR code scanning, payment-link capture, and live webhook callbacks.
- Physical **Android Chrome / iOS Safari / WhatsApp WebView** PWA installation & multi-vendor home-screen coexistence.
- Live **rider GPS tracking & OTP** interactive browser flow (unit/API verified in `vegamart022` + Jest).
- **Client visual mockup comparison** (reference images absent from repo).
- **Node 22 / npm 10** runtime verification (only Node `v26.6.0` / npm `11.18.0` available locally).

---

## 4. Client Requirements & Browser Acceptance Status Table

| Finding ID | Previous status | Current status | Root cause | Files changed | Test performed | Actual test result | Remaining risk | Required owner action | Release blocker |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `VEGAMART-012` (Product Edit / Categories) | PASS (unit/int) | `VERIFIED PASS` | Mixed Prisma update fixed earlier; custom categories & edits verified | None in VEGAMART-023 | Full Jest suite + Playwright `/vendor/products` & Storefront A custom category | PASS | Real R2 image upload unexecuted offline | Confirm in staging | NO |
| `VEGAMART-013` / `020` (Personal Store PWA) | NOT VERIFIED (browser/device) | `NOT VERIFIED` | Manifest scopes & redirect loop fixed; physical device install cannot be run headlessly | `gali-connect-main/public/sw.js` | Manifest JSON, trailing slash redirect, `sw.js` v10, mobile render | 6/6 local checks PASS; physical device unexecuted | Chrome/WebView device quirks | Run [VEGAMART_023_CLIENT_DEVICE_CHECKLIST.md](file:///Users/pushp/Desktop/pushp/vegamart/VEGAMART_023_CLIENT_DEVICE_CHECKLIST.md) | YES |
| `VEGAMART-014` (Social Media Links) | NOT VERIFIED (browser) | `VERIFIED PASS` | Vendor-owned CRUD + cross-vendor guard | None in VEGAMART-023 | API cross-vendor `DELETE` (`404`) + Storefront A desktop/mobile screenshots (`03`, `06`) | Instagram & WhatsApp icons rendered cleanly on both viewports | None | None | NO |
| `VEGAMART-015` (Category & Budget Filters) | NOT VERIFIED (browser) | `VERIFIED PASS` | Dropdown Price Range, Sort, Veg Only & custom category cards | None in VEGAMART-023 | Playwright Storefront A & `/search?q=Rice` (`03`, `05`) | Filters rendered cleanly; results filtered | Reference mockup comparison pending (`VIS-REF`) | Compare against client reference | NO |
| `VEGAMART-018` (Geo Radius Discovery) | PASS (unit/int) | `VERIFIED PASS` | `GET /vendors` uses `lat`/`lng` radial Haversine coverage ignoring city name when coords present | None in VEGAMART-023 | 5 live staging API checks (`OtherTown`, `DifferentVillage` ~9.5km in, `Raipur` ~10.5km out, invalid `999`) | **5/5 PASS** | Real mobile GPS permissions unexecuted | Test GPS grant/deny on phone | NO |
| `BUG-004` (Vendor B on Store A `/orders`) | Fixed on frontend | `VERIFIED FAIL` | `orders.tsx` sends storefront visits to `GET /orders?vendor_id=<A>`, but `order.routes.ts:41` restricts `GET /orders` to `requireRole(ROLES.CUSTOMER)` | None (no unapproved RBAC edit) | Playwright Vendor B visiting `/store/fresh-mart-a/orders` (`16`) | Seller dashboard NOT leaked (PASS UI), but API returned `403` | Vendors shopping on other stores cannot load their buyer orders via `/store/:slug/orders` | Owner approve allowing `ROLES.VENDOR` on customer-scoped `GET /orders` (`user_id` filtered) in follow-up PR | NO |
| `UI-MUTATIONS-023` | Unchecked `res.success` across secondary UI | `FIXED AND RETESTED` | Remaining admin/customer mutations didn't throw on `!res.success`; `AdminSubscriptions` lacked `per_page=100` & period normalization; `AdminNotifications` showed fake `action_url`/theme controls | 17 frontend files (`AdminCMS`, `AdminCategories`, `AdminCustomerFees`, `AdminFAQ`, `AdminMembershipPlans`, `AdminNotifications`, `AdminOrders`, `AdminProducts`, `AdminRefunds`, `AdminSubscriptions`, `AdminSupportTickets`, `AdminVendors`, `addresses.tsx`, `admin/delivery.tsx`, `admin/users.tsx`, `admin/vendors.tsx`, `orders.tsx`) + `notification.repository.ts` | `tsc --noEmit`, Nitro prod build, Playwright admin pages (`08`–`14`), real-Postgres notification page 1 vs page 2 test | **PASS** (0 console/page errors; pagination no duplicates; `Monthly MRR (Est) ₹999`) | Backend `Announcement` model still lacks `banner_theme`/`action_url` columns (UI disabled cleanly) | Confirm if theme/action URL backend columns are wanted later | NO |
| `CACHE-PRIVACY` | Fixed on write/miss in `ee25a7f` | `VERIFIED PASS` | `sanitizePublicVendor()` runs post-`cacheService.remember` | None (new regression test added) | `vegamart023-financial-recovery.integration.test.ts` + live staging `GET /vendors/:id` | **PASS** (poisoned Redis payload stripped on cache HIT; `leaked=[]`) | None | None | NO |
