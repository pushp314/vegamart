# VEGAMART-023 — Final Release Candidate & Production Compatibility Report

**Branch:** `fix/vegamart-021-hardening` (local only — **NOT pushed, merged, or deployed**)  
**Verified Local Git History:**
- Original production baseline (`main` / `origin/main`): `dd8770bceca449bae3f3379da5041f40df75fbf2`
- VEGAMART-021 checkpoint: `13c4d3cfa40a570f70e7f2979b8ef0abdd3b500f` (`13c4d3c`)
- Remote branch tip (`origin/fix/vegamart-021-hardening`): `ff465c2`
- VEGAMART-022 implementation: `ee25a7f975ecb4b069a0503a5bc624328d76aa25` (`ee25a7f`)
- VEGAMART-022 documentation: `ef029deb893a36e4a3afd60d142d5bf9ea97d7ba` (`ef029de`)
- VEGAMART-021A OAuth regression verification: `8321554a6450d6bc975bc95ab48892241197a69c` (`8321554`)
- VEGAMART-023: local commit created upon completion of this report

**Companion Reports:**
- [VEGAMART_023_BROWSER_ACCEPTANCE_REPORT.md](file:///Users/pushp/Desktop/pushp/vegamart/VEGAMART_023_BROWSER_ACCEPTANCE_REPORT.md)
- [VEGAMART_023_FINANCIAL_RECOVERY_REPORT.md](file:///Users/pushp/Desktop/pushp/vegamart/VEGAMART_023_FINANCIAL_RECOVERY_REPORT.md)
- [VEGAMART_023_OPERATOR_CHECKLIST.md](file:///Users/pushp/Desktop/pushp/vegamart/VEGAMART_023_OPERATOR_CHECKLIST.md)
- [VEGAMART_023_CLIENT_DEVICE_CHECKLIST.md](file:///Users/pushp/Desktop/pushp/vegamart/VEGAMART_023_CLIENT_DEVICE_CHECKLIST.md)

---

## FINAL RELEASE VERDICT

**`READY FOR ISOLATED STAGING`**

*(Do **NOT** merge to `main` or deploy directly to production until: (1) Node 22 / npm 10 clean `npm ci` + build is verified on staging, (2) live Razorpay TEST-mode & `refund.*` webhooks pass, (3) real Google OAuth browser sign-in passes on staging, (4) physical Android/iOS multi-vendor PWA installs pass, (5) `F-18` advance-payment policy is decided by the owner, and (6) all mandatory operator actions — `MAINTENANCE_TOGGLE_TOKEN`, secret/password rotation, auto-capture check, `GOOGLE_REDIRECT_URI` check, backup permissions/off-site copy, read-only reconciliation SQL, and private R2 KYC bucket plan — are completed.)*

---

## 1. VEGAMART-023 Verification Metrics (Baseline vs. Final)

| Check | Baseline (Post-`8321554`) | Final (VEGAMART-023) | Notes |
| :--- | :--- | :--- | :--- |
| Backend Jest (`--runInBand --silent --detectOpenHandles`, **no `--forceExit`**) | 91/91 suites, 849/849 tests PASS | **92/92 suites, 855/855 tests PASS** (24.5s, zero open handles) | +1 suite (`vegamart023-financial-recovery.integration.test.ts`, 6/6 PASS). *Disclosure:* one intermittent `403` flake occurred once on `personal-storefront-activation.test.ts:183` during the first full run; passed standalone (`8/8`), paired (`14/14`), and on re-run (`92/92`, `855/855`). |
| Backend `prisma validate` & `tsc --noEmit -p tsconfig.build.json` & `npm run build` | PASS | **PASS** (exit `0`) | Zero errors |
| Frontend `tsc --noEmit` & `NITRO_PRESET=node-server npm run build` | PASS | **PASS** (exit `0`) | Default production build restored; `.output` confirmed gitignored |
| Service worker syntax (`node --check gali-connect-main/public/sw.js`) | PASS | **PASS** (exit `0`) | Bumped to `vegamart-v10`, `/auth` excluded from caching |
| Deploy script syntax (`bash -n deploy/*.sh deploy/lib/*.sh`) | PASS | **PASS** (exit `0`) | Read-only check; zero edits to `deploy/` |
| Phase 10 DB migration (`36 → 37`), backup/restore, rollback write & idempotency drill | Verified in 022 (partial) | **PASS** (disposable Postgres DBs) | `PRE_SNAP == POST_SNAP == RES_SNAP`, backup `153,790` bytes (`chmod 600`), simulated `dd8770b` write OK, failed tx rolled back (`partial_should_rollback=f`, `keep_me=t`), re-run migration #37 idempotent no-op. Temp DBs & dump deleted. |
| Isolated local staging API + Playwright E2E (`127.0.0.1`) | NOT RUN | **42/42 PASS** (0 console errors, 0 page errors) | 1 real residual backend API mismatch logged (`403` on `GET /orders?vendor_id=<A>` when Vendor B visits Store A `/orders`, see `BUG-004`). |
| Runtime version (`deploy/lib/node.sh:12` expects **Node 22.x**) | Node `v26.6.0` / npm `11.18.0` | **NOT VERIFIED on Node 22 / npm 10** | Only Node `v26.6.0` / npm `11.18.0` installed locally (`nvm`/`fnm`/`volta`/`asdf` absent; Docker daemon not running). |
| Clean `npm ci` & `npm audit --omit=dev` | Backend `15` (0 crit, 9 high, 6 mod); Frontend `1` (0 crit, 1 high, 0 mod) | **Unchanged** (zero `package.json` / lockfile edits since `ee25a7f`) | Verified `git diff dd8770b` touched lockfiles only in `ee25a7f`. See §3 for reachability & mitigations. |

---

## 2. Changes Made in VEGAMART-023 (Local Only)

- **Backend (5 modified + 1 new integration test):**
  - `backend/src/services/payment.service.ts` — `refund.created` / `refund.processed` / `refund.failed` webhook handling, unified atomic `finalizeRefundAttempt()` (with strict `amount_paise` mismatch check + O(1) UUID receipt lookup), `handleRefundWebhook()`, `listRefundAttempts()`, `reconcileRefundAttempt()` (never auto-retries `refundPayment()`).
  - `backend/src/services/admin-order.service.ts` — deterministic `paymentRepo.findByOrderId(...)` in `lookupOrderForRefund()`, reserved-attempt subtraction, active-attempt ineligibility, exposes `reserved_amount` + `refund_attempts[]`.
  - `backend/src/controllers/admin.controller.ts` & `backend/src/routes/v1/admin.routes.ts` — `GET /admin/refunds/attempts` and `POST /admin/refunds/attempts/:attempt_id/reconcile` (`requirePermission(PERMISSIONS.PAYMENTS_REFUND)`).
  - `backend/src/repositories/notification.repository.ts` — fixed merged announcement pagination (`take: skip + take`, then `slice(skip, skip + take)`) so page 2+ never repeats page 1.
  - `backend/tests/integration/vegamart023-financial-recovery.integration.test.ts` — 6 real-Postgres integration tests covering poisoned Redis cache HIT sanitization, `refund.processed` + replay, `UNKNOWN_REVIEW → FAILED_DEFINITIVE`, `refund.created` + `refund.failed`, `UNKNOWN_REVIEW → PROCESSED` (confirming `refundPayment` spy never called), and notification pagination.
- **Frontend (18 modified files):**
  - `gali-connect-main/public/sw.js` — `CACHE_NAME = "vegamart-v10"`, added `"/auth"` to `SENSITIVE_PATH_PREFIXES`.
  - `gali-connect-main/src/components/admin/AdminRefunds.tsx` — **Pending & Manual Review Refunds** panel + **Check Status with Razorpay** reconcile button + `idempotency_key` and `pending_confirmation` handling on 1-Click Dispute Refund modal.
  - `gali-connect-main/src/components/admin/AdminSubscriptions.tsx` — `per_page=100` on `/admin/vendors`, `membership_plan_id` match before `slug`, monthly MRR normalization (`Monthly MRR (Est)`).
  - `gali-connect-main/src/components/admin/AdminNotifications.tsx` — disabled `action_url` and `Campaign Theme` controls clearly labeled pending backend support; checked `res.success` on delete.
  - Remaining `if (!res.success) throw new Error(...)` mutation guards (+ `["faqs"]` invalidation on FAQ delete): `AdminCMS.tsx`, `AdminCategories.tsx`, `AdminCustomerFees.tsx`, `AdminFAQ.tsx`, `AdminMembershipPlans.tsx`, `AdminOrders.tsx`, `AdminProducts.tsx`, `AdminSupportTickets.tsx`, `AdminVendors.tsx`, `routes/addresses.tsx`, `routes/admin/delivery.tsx`, `routes/admin/users.tsx`, `routes/admin/vendors.tsx`, `routes/orders.tsx`.

---

## 3. Remaining Production High-Severity Dependency Advisories (Unchanged from `ee25a7f`)

Zero `npm audit fix --force` or breaking major bumps applied. Production counts (`npm audit --omit=dev`):
- **Backend (`15` total: `0` critical, `9` high, `6` moderate):**
  - `zod@3.25.76` (fix requires major `4.x`): mitigated by Express body size limits & rate limiters.
  - `nodemailer@9.x` (fix requires major `11.x`): outbound SMTP only; HTML & header sanitization enforced in `templates.ts`.
  - `exceljs@4.4.0` (`unzipper`/`uuid`; audit proposes *downgrade* to `1.7.0`): write-only `.xlsx` export (`toXlsx`); never parses untrusted ZIP archives.
  - `prisma@6.19.3` (`@prisma/config` transitive): CLI/migration tooling only, unreachable over HTTP.
  - `brace-expansion` / `swagger-jsdoc` (`glob`/`minimatch`) / `qs` (`express@4.22.2`): moderate/transitive; keep `SWAGGER_ENABLED=false` in production.
- **Frontend (`1` total: `0` critical, `1` high, `0` moderate):**
  - `zod@3.25.76` (fix requires major `4.x`): client-side form validation only.

---

## 4. Consolidated Findings & Acceptance Table

| Finding ID | Previous status | Current status | Root cause | Files changed | Test performed | Actual test result | Remaining risk | Required owner action | Release blocker |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `F-01` / `F-02` / `F-03` / `F-15` / `F-16` | FIXED (`13c4d3c`/`ee25a7f`) | `VERIFIED PASS` | Amount/currency/capture/ownership gaps hardened; `checkout_sessions` additive table | Verified read-only | Full Jest (`92/92`) + Phase 10 DB drill | **PASS** (offline mocked gateway) | Live Razorpay TEST mode unexecuted | Execute staging Razorpay TEST checklist | YES |
| `R-01`–`R-07` & Refund Recovery | Partial (missing webhooks & admin reconcile) | `FIXED AND RETESTED` | `handleWebhook` ignored `refund.*`; no reconcile API/UI; lookup omitted reserved attempts; missing amount check | `payment.service.ts`, `admin-order.service.ts`, `admin.controller.ts`, `admin.routes.ts`, `AdminRefunds.tsx`, `vegamart023-financial-recovery.integration.test.ts` | 6 Postgres integration tests + Playwright `/admin/refunds` (`08`) | **6/6 PASS** + UI queue verified | Live Razorpay webhook delivery unexecuted | Test `refund.*` webhooks in staging | YES |
| `F-05` / `F-06` / `F-20` | FIXED (`9e555ed`/`ee25a7f`) | `VERIFIED PASS` | Vendor row lock, net balance re-check, `SETTLED` COD deductions, fake `direct_payout` removed | Verified read-only | Full Jest (`92/92`) | **PASS** | Historical pre-fix payouts/COD rows exist | Run read-only §3.4/§3.5 SQL before disbursing | YES |
| `F-18` (Advance Payment) | NEEDS DECISION | `OWNER DECISION REQUIRED` | Checkout marks advance order `PAID`; `isPartialAdvance` (`payment.service.ts:1629`) dead code; `markDelivered` sets `PAID` | None (policy preserved) | Static trace | Confirmed conflict | Unpaid 80–90% balance untracked as due | Decide Option A (`PARTIALLY_PAID`) vs Option B | YES |
| `F-19` (Rider Personal UPI) | FIXED / DECIDE | `OWNER DECISION REQUIRED` | Removed silent rider/hardcoded UPI fallback | None | Prior unit test + trace | PASS | Policy clarification | Confirm riders may never use personal UPI | NO |
| `F-04` / `F-08` / `F-10` / `F-17` | FIXED (code) / Op action | `OPERATOR ACTION REQUIRED` | Live env secrets, seeded passwords, and Razorpay capture setting unreachable locally | None | Code read | N/A | Live exposure or pending-capture orders | Complete `OP-01`–`OP-03` in operator checklist | YES |
| `F-07` / `F-09` / `F-11` / `F-13` / `F-14` / `M-04`–`M-07` / `M-09` / `D-08` | FIXED (`3e5db51`/`ee25a7f`) | `VERIFIED PASS` | XSS, RBAC, uploads, WS tickets, v2 rider tokens, diagnostics, log redaction, CSV/HTML escaping | Verified read-only | Full Jest + staging `NODE_ENV=staging` `/health/system` `401` | **PASS** | Post-rollout flag cutover (`WS_ORDER_AUTH_REQUIRED`, `RIDER_TOKEN_ALLOW_LEGACY`) | Flip flags 24–72h post-release (`OP-10`) | NO |
| `F-12` (Google OAuth) | FIXED (mocked) / NOT VERIFIED (live) | `NOT VERIFIED` | State wired & `authLimiter` fixed in `8321554`; real Google redirect untested locally | `sw.js` (`/auth` uncached) | Invalid-state `401` on staging + `vegamart021a` (`5/5 PASS`) | Mocked suite **PASS**; live Google unexecuted | Cross-tab WebView state drop / redirect URI mismatch | Verify `GOOGLE_REDIRECT_URI` (`OP-04`) + staging OAuth (`OAUTH-01`–`04`) | YES |
| `CACHE-PRIVACY` | Fixed on miss (`ee25a7f`) | `VERIFIED PASS` | `sanitizePublicVendor()` runs after `cacheService.remember` | Added test in `vegamart023-financial-recovery.integration.test.ts` | Poisoned Redis cache HIT test + staging `GET /vendors/:id` | **PASS** (`leaked=[]`) | None | None | NO |
| `M-03` (Public R2 KYC Docs) | Operator action | `OPERATOR ACTION REQUIRED` | `/upload/document` writes to public R2 bucket; KYC IDs stored unencrypted in JSON | None | Code read | Confirmed public bucket pattern | Existing uploaded docs reachable if URL known | Provision private R2 bucket + presigned GET PR | YES |
| `UI-MUTATIONS-023` & Notif Pagination | Partial (`ee25a7f` §3.5) | `FIXED AND RETESTED` | Unchecked `res.success`, `AdminSubscriptions` period/limit, `notification.repository.ts` page 2 dupes, fake `AdminNotifications` fields | 17 frontend files + `notification.repository.ts` | `tsc`, Nitro build, Playwright (`08`–`14`), Postgres pagination test | **PASS** (0 console/page errors) | `Announcement` DB lacks theme/`action_url` | Optional future backend enhancement | NO |
| `BUG-004` (Vendor B on Store A `/orders`) | Fixed on frontend | `VERIFIED FAIL` | `order.routes.ts:41` restricts `GET /orders` to `ROLES.CUSTOMER`, returning `403` to vendor-role buyers | None (no unapproved RBAC edit) | Playwright (`16_store_a_orders_as_vendor_b.png`) | UI safe (no seller leak); API `403` | Vendors shopping on other stores cannot view buyer orders under `/store/:slug/orders` | Owner approve `ROLES.VENDOR` on customer-scoped `GET /orders` in follow-up PR | NO |
| `VEGAMART-012` / `014` / `015` / `018` | Mixed (unit only / browser pending) | `VERIFIED PASS` | Product edit, social links, filters, geo radius (`lat`/`lng`) | None | Full Jest + Playwright (`01`–`07`) + 5 geo boundary API checks | **PASS** | Client visual ref comparison pending (`VIS-REF`) | Owner compares screenshots vs client mockup | NO |
| `VEGAMART-013` / `020` (PWA Install) | NOT VERIFIED (device) | `NOT VERIFIED` | Same-origin `/app/` vs `/store/<slug>/` scope separation | `sw.js` (`vegamart-v10`) | Manifest JSON, trailing slash `302`→`200`, mobile render | **PASS** locally; physical phones unexecuted | Device-specific Chrome/WebView quirks | Run physical checklist (`PWA-01`–`09`) | YES |
| `D-12` (Node 22 / npm 10 Runtime) | NOT VERIFIED | `NOT VERIFIED` | Local env is Node `v26.6.0` / npm `11.18.0` only | None | Checked installed runtimes & Homebrew | Node 22 absent locally | Potential npm 10 peerDep quirk | Run `npm ci` + builds on Node 22 / npm 10 staging | YES |
| `D-05` / `D-06` / `D-10` (Deploy Scripts) | Open recommendations | `OPERATOR ACTION REQUIRED` | Bare Redis scan, backup `chmod 600`/`ON_ERROR_STOP`, wrong `env.example` callback | None (`deploy/` read-only) | Read-only audit + Phase 10 backup/restore drill | Drill **PASS** | Operational hazards if misconfigured | Follow [VEGAMART_023_OPERATOR_CHECKLIST.md](file:///Users/pushp/Desktop/pushp/vegamart/VEGAMART_023_OPERATOR_CHECKLIST.md) | YES (`D-06`/`D-10`) |
