# VEGAMART-022 — Final Compatibility, Security Closure & Release Verification

**Branch:** `fix/vegamart-021-hardening` (local only — **not pushed, merged, or deployed**)  
**Base commit (`main`):** `dd8770bceca449bae3f3379da5041f40df75fbf2`  
**VEGAMART-021 checkpoint:** `13c4d3c`  
**VEGAMART-022 code/test/lockfile commit:** `ee25a7f` (`ee25a7f975ecb4b069a0503a5bc624328d76aa25`)

---

## Final Verdict

**READY FOR STAGING.**  
*(NOT ready for direct production deployment — see Sections 10–12 for mandatory operator actions, staging Razorpay TEST-mode verification, physical device PWA checks, and business decisions.)*

---

## 1. Actual Current Commit & Checkpoint History

1. `dd8770b` — `main` baseline (`origin/main`).
2. `36db6dc` — VEGAMART-021 B1: `checkout_sessions`/`refund_attempts` migration, fail-closed payment verification, strict QR/link capture checks, access guards, `F-15`/`F-16`/`F-17`/`F-19`.
3. `3581001` — VEGAMART-021 B2: refund durability (`R-01`–`R-07`), `UNKNOWN_REVIEW`, pending status handling, `skipRefund`, COD exclusion, `AdminRefunds.tsx` stale lookup guard.
4. `9e555ed` — VEGAMART-021 B3: vendor-locked `disburseVendorPayout`, `SETTLED` COD deductions, removed synthetic `direct_payout`, CSV formula escaping (`F-05`/`F-06`/`F-20`/`M-05`).
5. `3e5db51` — VEGAMART-021 C: maintenance proxy check, `session_id` JWT enforcement, `super_admin` guards, `blockGuest` uploads, Google OAuth verification, WS hardening, expiring v2 rider tokens, Redis limiter prefixes, prod diagnostics gate, dev-only CORS, JWT rotation, map popup XSS escaping.
6. `170b9d5` — VEGAMART-021 D/E: unassigned rider phone masking (`M-09`), hardened seed scripts (`F-10`).
7. `13c4d3c` — VEGAMART-021 Postgres hardening integration tests + 4 release reports.
8. `ee25a7f` — **VEGAMART-022** code, test, wiring, security closure, and SemVer-compatible lockfile patches (51 files changed, +2900 / -1327).

---

## 2. Independent Review of VEGAMART-021 (`dd8770b..13c4d3c`)

Reviewed the full diff across payment, checkout, refund, payout, earnings, auth, maintenance, realtime, upload, seed, and UI files plus every modified existing test fixture:

- **Payment amount & capture verification (`F-01`, `F-02`, `F-15`, `F-16`, `F-17`, `F-19`):** Confirmed genuinely fixed. Follow-up edge cases tightened in `ee25a7f` (`entity.currency === "INR"` mandatory rather than optional; `gatewayOrder.currency` verified when present).
- **Refund idempotency & master/child accounting (`R-01`–`R-07`):** Confirmed genuinely fixed, with **3 new subtle gaps caught and closed** in `ee25a7f` (see Section 3.1).
- **Payout & COD accounting (`F-05`, `F-06`, `F-20`):** Confirmed genuinely fixed, with **1 additional race gap closed** in `adminProcessPayoutRequest` (vendor row lock + net settled balance re-check on `APPROVE`).
- **Auth, admin RBAC, maintenance, rider tokens (`F-04`, `F-08`, `F-09`, `F-11`, `F-14`, `M-06`, `M-07`):** Confirmed genuinely fixed.
- **Modified existing test fixtures audit:**
  - `backend/tests/unit/payment.service.test.ts`: Legitimate update from generic `"refund gateway timeout"` expecting claim clear to definitive `400 PAYMENT_GATEWAY_ERROR` expecting claim clear (because timeouts now intentionally retain reservations as `UNKNOWN_REVIEW`).
  - `personal-storefront-activation.test.ts`, `storefront-isolation.test.ts`, `vendor-custom-categories.test.ts`: Only added `session_id: "sess-1"` and `session.repository.findActiveById` mock required by `F-08`.
  - `release-e2e.test.ts`: Added offline `razorpayGateway.fetchOrder` spy required by `F-01` (no external network egress).
  - *Verdict:* Zero weakened assertions or removed security checks.

---

## 3. Additional Findings & Fixes Applied in VEGAMART-022 (`ee25a7f`)

### 3.1 Phase 1 — Payment, Refund & Payout Gap Closure
- **`backend/src/services/payment.service.ts`:**
  - Wrapped `prisma.refundAttempt.create` in `try/catch` to call `clearRefundClaim` on failure or `P2002` race (re-reading and replaying/rejecting duplicate `idempotency_key` cleanly instead of leaving `refund_status = "INITIATED"` stuck).
  - Wrapped post-Razorpay `prisma.$transaction` commit in `try/catch`: on DB failure after provider acceptance, logs `[ALERT][REFUND_DB_COMMIT_FAILED]` with `razorpay_refund_id`, retains `claimRefund`, best-effort updates `refund_attempts` to `UNKNOWN_REVIEW` with `razorpay_refund_id`, and returns `502 REFUND_COMMIT_FAILED`.
  - Added legacy shared-master guard: rejects (`409 AMBIGUOUS_MASTER_ALLOCATION`) when a shared master payment has prior `confirmedRefundedPaise` exceeding tracked `PROCESSED` `refund_attempts` rows.
  - Enforced mandatory `entity.currency === "INR"` (and `gatewayOrder.currency === "INR"` when present) in `verifyAndCreateOrder` and `matchesCapturedAmountAndCurrency`.
- **`backend/src/services/payout.service.ts`:**
  - `adminProcessPayoutRequest` (`APPROVE`) now runs inside `prisma.$transaction` with `SELECT id FROM vendor_profiles ... FOR UPDATE`, re-computing `netAvailable = settled - completed - otherInFlight` and returning `409 INSUFFICIENT_BALANCE` if a refund deficit occurred after withdrawal submission.

### 3.2 Phase 2 — Complete Google OAuth State Integration
- **`backend/src/database/cache.ts`:** Added atomic `cacheService.consume<T>()` (Redis Lua `GET`+`DEL`; synchronous in-memory `get`+`del` — verified under `Promise.all` concurrency after our test caught an initial microtask yield bug!).
- **`backend/src/controllers/auth.controller.ts`:** `googleAuthUrl` fails loudly (`503 OAUTH_STATE_STORE_FAILED`) if state persistence fails; `googleCallback` atomically consumes `state` and rejects missing `state` (`401 INVALID_OAUTH_STATE`) when Google OAuth is configured (`OAUTH_STATE_REQUIRED !== "false"`).
- **`gali-connect-main/src/context/auth-context.tsx` & `src/routes/auth.callback.tsx`:** Persists `{ state, createdAt }` in `sessionStorage`, validates exact match + 10-minute TTL on callback, clears state immediately, handles `access_denied` cancellation cleanly, passes `state` to `/auth/google/callback`, and replaces the module-level `isProcessingAuth` flag with a per-code `useRef` (fixing stuck subsequent Google logins in the same SPA session).
- Applies equally to `/login`, `/signup`, `/store/$vendorSlug/login`, and `/store/$vendorSlug/signup`.

### 3.3 Phase 3 — Complete Realtime WebSocket Authorization
- **`backend/src/services/realtime-ticket.service.ts`:** Preserves `session_id` on tickets and uses atomic Redis Lua `GET`+`DEL` in `consumeRealtimeTicket`.
- **`backend/src/routes/v1/realtime.routes.ts`:** Unauthenticated ticket fallback emits `role: "guest"` (not `"customer"`).
- **`backend/src/realtime/realtime.ts`:** Enforces `findActiveSessionById` for revoked-session checks (`F-08`) on raw JWT `?token=` and tickets with `session_id`; returns `HTTP/1.1 404 Not Found` and closes unknown WS paths instead of keeping idle sockets open.
- **`gali-connect-main/src/components/vendor/VendorOrderNotificationProvider.tsx`:** Switched vendor alert stream from raw `?token=<JWT>` in query string to single-use 30s `POST /realtime/ticket` handshake with backoff reconnect (zero JWT leakage in URLs/proxy logs).
- **Client transition plan:** All web/storefront clients (`orders.$orderId.track.tsx`, `store.$vendorSlug.orders.$orderId.track.tsx`, `VendorOrderNotificationProvider.tsx`) now use `POST /realtime/ticket`. Shop riders (`/rider/$orderId`) use REST polling with expiring v2 capability tokens. Roll out this release to staging & prod first, wait 24–72h for active PWAs/deliveries to refresh, then flip `WS_ORDER_AUTH_REQUIRED=true` and `RIDER_TOKEN_ALLOW_LEGACY=false` in VPS env (NOT modified automatically here).

### 3.4 Phase 6 — HTML, Email, CSV, Upload, Public Data & Privacy Audit Closure
- **CRITICAL — Public vendor financial data leak fixed (`backend/src/services/vendor.service.ts`):** Added `sanitizePublicVendor()` stripping `bank_account_number`, `bank_ifsc`, `bank_account_holder_name`, `bank_name`, `upi_id`, `razorpay_account_id`, `payout_enabled`, `commission_rate`, and `rejection_reason` from `GET /vendors`, `/vendors/nearby`, `/vendors/:vendor_id`, and `/vendors/by-slug/:slug`, and enforced `status === APPROVED` on `getById`. (`/vendors/me` and admin endpoints retain private fields.)
- **HIGH — Unbounded delivery query & PII leak fixed (`backend/src/services/delivery.service.ts`):** Removed the unbounded `prisma.order.findMany()` fallback (no `where` clause) in `listDeliveryRequests`; minimized unassigned rider payloads in `listDeliveryRequests` and `getDeliveryTracking` (masked `customer.name`, `customer.phone`, `full_address`, `landmark`, `exact_location`, exact `lat`/`lng`, and `map_url`).
- **HIGH — Email template HTML & header escaping (`backend/src/emails/templates.ts`):** Added `escapeHtml()` and `safeHeader()` across all 10 templates and `layout()`.
- **HIGH — CSV formula neutralization (`report-export.ts`, `delivery.service.ts`, `AdminRazorpayFinance.tsx`):** Neutralized leading `^\s*[=+\-@\t\r]` with `'`, quoted/escaped `"`, switched `AdminRazorpayFinance` to `Blob` download, and sanitized `contentDisposition()` filenames.
- **HIGH — Upload validation & RBAC (`file-validation.ts`, `upload.service.ts`):** Added ISO-BMFF `ftyp` magic-byte checks (`mp4`/`mov`/`avif`), rejected NUL bytes and HTML/SVG/script markup in `text/plain`, derived stored extensions from `MIME_TO_EXT` (stripping `.html`/`.svg`), restricted customer/delivery uploads to `profiles` and blocked vendors from `cms`/`hero`/`ads`/`categories`, and hardened `deleteFile()` key format + exact suffix ownership check.
- **MEDIUM — `OrderInvoiceModal.tsx`:** HTML-escaped `title` and `ordNo` before `doc.write()`.
- **MEDIUM — Diagnostics gating (`health.routes.ts`, `metrics.routes.ts`):** Changed gate from `NODE_ENV === "production"` to `NODE_ENV !== "development" && NODE_ENV !== "test"` (covers `staging` and unset `NODE_ENV`).
- **MEDIUM — Logger & Morgan redaction (`logger.ts`, `morgan.ts`):** Added recursive Winston `redactSecrets` format and stripped query strings via Morgan `:safe-url` token so `?token=`, `?ticket=`, `?code=`, `?state=` are not logged.

### 3.5 Phase 7 — Frontend-to-Backend Wiring Fixes
- `AdminNotifications.tsx`: Stripped disallowed `banner_theme`/`action_url` fields (Zod `.strict()` previously rejected every broadcast 400 while showing success) and checked `res.success`.
- `notifications.tsx`: Fixed `old.map` `TypeError` against `{ success, data: [...] }`, added `res.success` checks + error toasts, and fixed `["notifications", "unread-count"]` overwrite (`0` instead of `{ count: 0 }`).
- `GlobalNotificationAlertProvider.tsx`: Persisted announcement dismissals in `localStorage` so announcements stop looping every 15s, and fixed unread-count overwrite.
- `AdminCMS.tsx`: Sent `publish: true` on Announcement modal submit and checked `res.success`.
- `AdminMembershipPlans.tsx`: Added `useEffect` syncing `featuresText` when opening Edit (previously blanked out and wiped existing plan features on save).
- `vendor.membership.upgrade.tsx` & `VendorPlanOnboarding.tsx`: Fixed `"monthlyly billing"` / `"lifetimely billing"` copy.
- `admin-vendor.service.ts` & `admin-delivery.service.ts`: Synced `kycRecord` (`status`, `verified_by`, `verified_at`, `rejection_reason`) on approve/reject.
- `components/vendor/shared.tsx`: Fixed `VendorKYCForm` reading `initialData.documents.*` and case-insensitive `rejected` status.
- `AdminCoupons.tsx`: Fixed `per_page=200` (400 error!) → `per_page=100` so approved vendor dropdown loads.
- `offers.controller.ts`: Excluded vendor-created and vendor-restricted coupons from public homepage `GET /offers` (strict store isolation).
- `cart.tsx` & `checkout.tsx`: Gated `GET /coupons/available` on `isAuthenticated && !isGuest && items.length > 0` (moved `useAuth()` above `offersRes` in `checkout.tsx`).
- `rider.$orderId.tsx`: Fixed `{ latitude, longitude }` → `{ lat, lng }` GPS payload and checked `res.success` on both GPS ping and delivery OTP (wrong OTP previously showed *"Order marked as Delivered!"*).
- `vendor.orders.tsx`: Added `async` and checked `res.success` on order status/OTP update.
- `vendor.earnings.tsx`: Fixed `earningsRes?.data?.data || earningsRes?.data || {}`.
- `admin-order.service.ts` (`GET /admin/disputes`): Added `total`, `has_next`, `has_prev` so `AdminRefunds` pagination works.
- `admin.controller.ts` (`listSupportTickets`): Implemented `?q=` search and added `has_next`, `has_prev`.
- `AdminDelivery.tsx`: Fixed `colSpan={5}` and bogus empty-search row rendered below results.
- `AdminPayouts.tsx` & `AdminTrackingCredits.tsx`: Checked `res.success` on all mutations so backend errors surface cleanly instead of green success toasts.
- `__root.tsx`: Updated `ErrorComponent` parameter typing to `{ error: unknown; reset: () => void }` for patched `@tanstack/react-router`.

*Remaining unfixed minor/systemic wiring items (non-blocking for staging, tracked for follow-up PRs):*
- Unchecked `res.success` sweep across secondary mutations (`AdminCMS` non-announcement mutations, `AdminMembershipPlans`, `AdminVendors`, `AdminOrders`, `AdminProducts`, `AdminCategories`, `AdminFAQ`, `AdminCustomerFees`, `AdminSupportTickets`, `delivery.tsx` secondary actions, `addresses.tsx`, `orders.tsx` cancel/refund request).
- `AdminSubscriptions.tsx` (`purchase_count` missing from plan endpoint, `per_page` omitted on `/admin/vendors`, billing-period ARR normalization).
- `AdminDelivery.tsx` / `GET /admin/delivery-partners` surfacing delivery KYC document fields.
- `vendor.coupons.tsx` plan slug check vs `sort_order`.
- `notifications.tsx` page 2+ pagination when announcements are merged.
- `index.tsx` offer click navigation (`/vendors?q=${coupon.code}`), `AdminCreatePartner` rollback, stale `"Go server on port 8080"` error copy.

---

## 4. Dependency Audit — Before vs. After (Zero `--force`, Zero Major Bumps)

| Target | Scope | Before (`dd8770b` / `13c4d3c`) | After (`ee25a7f`) |
| :--- | :--- | :--- | :--- |
| `backend/` | `--omit=dev` | **26** (2 critical, 15 high, 9 moderate) | **15** (**0 critical**, 9 high, 6 moderate) |
| `backend/` | all deps | **35** (3 critical, 15 high, 17 moderate) | **15** (**0 critical**, 9 high, 6 moderate) |
| `gali-connect-main/` | `--omit=dev` | **15** (7 critical, 5 high, 3 moderate) | **1** (**0 critical**, 1 high, 0 moderate) |
| `gali-connect-main/` | all deps | **27** (9 critical, 8 high, 10 moderate) | **1** (**0 critical**, 1 high, 0 moderate) |

- **Resolved critical/reachable advisories:** Backend `proxy-addr`, `cross-spawn`, `handlebars`, `compression`, `multer`, `ws`, `body-parser`, `fast-uri`, `js-yaml`; Frontend `@tanstack/react-start*`, `seroval`, `vite` (`v8.4.6`), `browserslist`, `nanoid`, `source-map-js`, `shell-quote`.
- **Remaining unpatched advisories (no compatible minor patch available — documented mitigation):**
  - `zod` (`3.25.76` -> `4.6.7` breaking major in both backend & frontend): mitigate via request body size caps (`express.json` limit) and rate limiters.
  - `nodemailer` (`9.x` -> `11.4.0` breaking major): backend sends outbound SMTP only with sanitized headers/HTML and no untrusted recipient parser exposure.
  - `exceljs` (`4.4.0` -> `unzipper`/`uuid`; audit proposes *downgrading* to `1.7.0`): backend only *writes* `.xlsx` (`toXlsx`), never extracts untrusted ZIP archives.
  - `prisma` (`6.19.3` -> `@prisma/config` -> `deepmerge-ts`/`effect`): CLI/migration tooling only, not exposed to HTTP input.
  - `brace-expansion`, `swagger-jsdoc` (`glob`/`minimatch`), `qs` (`express@4.22.2`): transitive/moderate; keep `SWAGGER_ENABLED=false` in production.
- **Lockfiles:** Both `backend/package-lock.json` and `gali-connect-main/package-lock.json` passed **real clean `npm ci`** on Node `v26.6.0` / npm `11.18.0` with **zero changes to `package.json`**. *(Note: VPS runs npm `10.9.8` — verify `npm ci` on Node 22/npm 10 in staging before removing the `npm install` fallback in `deploy/deploy.sh`.)*

---

## 5. Modified Files (`ee25a7f`)

- **Backend (27 files):** `package-lock.json`, `src/config/logger.ts`, `src/config/morgan.ts`, `src/controllers/admin.controller.ts`, `src/controllers/auth.controller.ts`, `src/controllers/offers.controller.ts`, `src/database/cache.ts`, `src/emails/templates.ts`, `src/realtime/realtime.ts`, `src/routes/v1/health.routes.ts`, `src/routes/v1/metrics.routes.ts`, `src/routes/v1/realtime.routes.ts`, `src/services/admin-delivery.service.ts`, `src/services/admin-order.service.ts`, `src/services/admin-vendor.service.ts`, `src/services/delivery.service.ts`, `src/services/payment.service.ts`, `src/services/payout.service.ts`, `src/services/realtime-ticket.service.ts`, `src/services/upload.service.ts`, `src/services/vendor.service.ts`, `src/utils/file-validation.ts`, `src/utils/report-export.ts`, `tests/unit/delivery.service.test.ts`, `tests/unit/upload.service.test.ts`, `tests/unit/vegamart022-security-closure.test.ts` (new), `tests/integration/vegamart022-financial-e2e.integration.test.ts` (new).
- **Frontend (24 files):** `package-lock.json`, `src/components/admin/AdminCMS.tsx`, `src/components/admin/AdminCoupons.tsx`, `src/components/admin/AdminDelivery.tsx`, `src/components/admin/AdminMembershipPlans.tsx`, `src/components/admin/AdminNotifications.tsx`, `src/components/admin/AdminPayouts.tsx`, `src/components/admin/AdminRazorpayFinance.tsx`, `src/components/admin/AdminTrackingCredits.tsx`, `src/components/notifications/GlobalNotificationAlertProvider.tsx`, `src/components/orders/OrderInvoiceModal.tsx`, `src/components/vendor/VendorOrderNotificationProvider.tsx`, `src/components/vendor/VendorPlanOnboarding.tsx`, `src/components/vendor/shared.tsx`, `src/context/auth-context.tsx`, `src/routes/__root.tsx`, `src/routes/auth.callback.tsx`, `src/routes/cart.tsx`, `src/routes/checkout.tsx`, `src/routes/notifications.tsx`, `src/routes/rider.$orderId.tsx`, `src/routes/vendor.earnings.tsx`, `src/routes/vendor.membership.upgrade.tsx`, `src/routes/vendor.orders.tsx`.

---

## 6. Exact Verification Results

| Check | Result | Evidence |
| :--- | :--- | :--- |
| Backend `npm ci --no-fund` | **PASS** (exit `0`) | 805 packages installed cleanly |
| Backend `npx prisma generate` & `prisma validate` | **PASS** (exit `0`) | Prisma Client v6.19.3, schema valid |
| Backend `npx tsc --noEmit -p tsconfig.build.json` & `npm run build` | **PASS** (exit `0`) | Zero errors |
| Backend full Jest (`npx jest --runInBand --silent --forceExit`) | **PASS** (exit `0`) | **90/90 suites, 844/844 tests passed** (15.2s; up from 88/831) |
| Frontend `npm ci --no-fund` | **PASS** (exit `0`) | 416 packages installed cleanly (npm 11.18.0) |
| Frontend `npx tsc --noEmit` | **PASS** (exit `0`) | Zero errors |
| Frontend `node --check public/sw.js` | **PASS** (exit `0`) | Valid syntax |
| Frontend `NITRO_PRESET=node-server npm run build` | **PASS** (exit `0`) | `vite v8.4.6`, 3652 modules, `.output/nitro.json` generated |
| Frontend unit tests | **N/A** | No test runner/script configured in `gali-connect-main/package.json` |
| Frontend `eslint` (10 modified files) | **PRE-EXISTING ISSUES** | 240 findings (235 errors / 5 warnings, 168 prettier auto-fixable, `@typescript-eslint/no-explicit-any`); no mass reformat performed |
| Deploy scripts (`bash -n deploy/*.sh deploy/lib/*.sh`) | **PASS** (exit `0`) | Read-only syntax check; zero edits |

---

## 7. Database Upgrade & Rollback Evidence (Phase 5)

Executed on disposable PostgreSQL DB `vegamart_022_upgrade_test` (dropped after verification):
1. Applied exact **36 pre-VEGAMART-021 migrations** (`dd8770b` schema) via `prisma migrate deploy`.
2. Populated synthetic representative records: `roles` (3), `users` (3), `categories` (1), `vendor_profiles` (1), `delivery_profiles` (1), `addresses` (1), `products` (1), `master_orders` (2), `orders` (3: partial refund, full refund, active delivery), `payments` (3: `partially_refunded` ₹50/₹200, `refunded` ₹300/₹300, `paid` ₹200), `vendor_earnings` (2: `order_commission` + `refund`), `payout_requests` (1: `pending`).
3. Upgraded with `npx prisma migrate deploy` → applied migration #37 (`20261227000000_add_checkout_sessions_and_refund_attempts`).
4. Verified identical pre/post row counts, payment records, order records, FKs, and statuses.
5. Verified inserting into `checkout_sessions` and `refund_attempts`, plus simulated `dd8770b` rollback `INSERT INTO orders` ignoring new tables — **PASS**.
6. **Rollback restriction:** `sudo vegamart rollback` restores the app symlink cleanly without reverting the schema (new additive tables are ignored by old code). It does **not** undo already-committed financial transactions or `.env` changes.

---

## 8. Client Acceptance & Browser Regression Status (Phase 9)

| Area | Automated Unit/Integration | Local Browser / Physical Device |
| :--- | :--- | :--- |
| Marketplace categories, product edit, custom categories, filters, brands, social links, coupons & homepage isolation | **PASS** (included in 90/90 Jest) | **NOT VERIFIED** (default frontend build targets `https://api.vegamart.in/api/v1`; not loaded in browser to honor strict no-prod rule) |
| Personal Store PWA activation, isolation, manifest, scope separation, icons | **PASS** (unit/integration + `sw.js` syntax) | **NOT VERIFIED** on physical Android/iOS devices |
| Geo radius discovery, open/close state, roaming map, reviews, cart/checkout, order tracking | **PASS** (unit/integration + WS/E2E) | **NOT VERIFIED** interactively in staging browser |
| Google OAuth full redirect flow with real Google Client ID | **PASS** (local mocked state + replay + expiry tests) | **NOT VERIFIED** against live Google Console redirect URI |
| Financial flows with live Razorpay TEST keys & `AdminRefunds` UI | **PASS** (real Postgres + mocked gateway E2E) | **NOT VERIFIED** with live Razorpay TEST dashboard |

---

## 9. Remaining Business Decisions (`DECIDE`)

1. **Historical payouts & COD deductions (`F-05` / `F-06`):** Run read-only SQL in [VEGAMART_021_REFUND_RECONCILIATION.md](file:///Users/pushp/Desktop/pushp/vegamart/VEGAMART_021_REFUND_RECONCILIATION.md) before any balance adjustment.
2. **`ADVANCE` order semantics (`F-18`):** Clarify balance-collection and status model for partial advance orders.
3. **Rider personal UPI (`F-19`):** Confirm whether riders may ever collect via personal UPI (unsafe fallback removed).
4. **Major dependency upgrades (`M-01`):** Approve dedicated upgrade PRs for `zod@4`, `nodemailer@11`, and `exceljs` replacement/mitigation.

---

## 10. Remaining Operator-Only Actions (Cannot Be Completed in Local Code)

1. Set random `MAINTENANCE_TOGGLE_TOKEN` in `/opt/vegamart/shared/.env` and restart backend (`F-04`).
2. Rotate any placeholder JWT secrets (`F-08`) and all seeded account passwords (`F-10`).
3. Confirm **Razorpay auto-capture** is enabled in the live Razorpay Dashboard (`F-17`).
4. Keep `SWAGGER_ENABLED=false` and `CRON_ENABLED=false` until approved; run read-only reconciliation SQL against a backup/read replica.
5. Configure a **private Cloudflare R2 bucket** for `documents`/`invoices`/KYC uploads with presigned short-lived GET URLs, `X-Content-Type-Options: nosniff`, and `Content-Disposition: attachment` (`M-03`).
6. Verify `GOOGLE_REDIRECT_URI` matches `https://<domain>/auth/callback` (`D-10`) and verify `npm ci` on Node 22 / npm 10 in staging (`D-12`).
7. Apply deploy/infra recommendations (`D-01`–`D-07`, `D-09`–`D-11`, `M-02` streaming/presigned video limits, `M-08` HSTS/CSP) in separate PRs.
8. After 24–72h post-release transition, flip `WS_ORDER_AUTH_REQUIRED=true` and `RIDER_TOKEN_ALLOW_LEGACY=false`.

---

## 11. Production Release Blockers (Must Clear Before Merging to `main`)

1. Complete Operator-Only Actions #1–#4 above.
2. Run full **staging** validation with Razorpay **TEST keys** (single/multi-store checkout, QR/link, webhook replay, refund UUID/VM/INV, partial/master refunds, payout approve with UTR, Google OAuth real callback, WS ticket tracking, vendor & rider flows).
3. Complete **physical Android/iOS** vendor Personal Store PWA installation & multi-vendor scope test (no prod contact before approval).
4. Complete staging verification of `AdminPayouts` error handling, `rider.$orderId.tsx` GPS + OTP flows, and `OrderInvoiceModal` / `street-vendor-map.tsx` browser rendering.
5. Review remaining unchecked `res.success` mutations and R2 private KYC bucket migration before scaling KYC document uploads.
