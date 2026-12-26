# VEGAMART-021 — Regression & Verification Report

**Branch:** `fix/vegamart-021-hardening` (local only — **not pushed, merged, or deployed**)  
**Base commit:** `dd8770bceca449bae3f3379da5041f40df75fbf2`  
**Runtime:** Node `v26.6.0`, npm `11.18.0`, local PostgreSQL disposable test DB (`gali_connect_test` + scratch `vegamart_021_final_mig` created/dropped).

---

## 1. Before vs After Verification Summary

| Check | Baseline (`dd8770b`) | After (`fix/vegamart-021-hardening`) | Exit Code |
| :--- | :--- | :--- | :--- |
| Backend `tsc --noEmit -p tsconfig.build.json` | PASS | **PASS** | `0` |
| Backend `npm run build` | PASS | **PASS** | `0` |
| Backend `tests/unit` | 69 suites / 630 tests PASS | **73 suites / 658 tests PASS** | `0` |
| Backend `tests/integration` (`localhost/gali_connect_test`) | 14 suites / 168 tests PASS | **15 suites / 173 tests PASS** | `0` |
| **Backend Combined (`npx jest --runInBand --silent`)** | 83 suites / 798 tests PASS | **88 suites / 831 tests PASS** | `0` |
| Fresh DB full migration chain (`prisma migrate deploy`) | 36 migrations PASS (`vegamart_021_mig_check`) | **37 migrations PASS** (`vegamart_021_final_mig`, includes additive `checkout_sessions` & `refund_attempts`) | `0` |
| Frontend `npm ci --dry-run` (local npm 11.18.0) | PASS (exit `0`; VPS runs npm 10.9.8) | PASS (unchanged lockfile) | `0` |
| Frontend `npx tsc --noEmit` | PASS | **PASS** | `0` |
| Frontend `node --check public/sw.js` | PASS | **PASS** | `0` |
| Frontend `NITRO_PRESET=node-server npm run build` | PASS | **PASS** (default API build restored cleanly) | `0` |
| Deploy scripts `bash -n deploy/*.sh deploy/lib/*.sh` | PASS | **PASS** (read-only; untouched) | `0` |

*Note on `release-e2e.test.ts` catch:* Before our F-01 fix, `release-e2e.test.ts` returned `201` on a fake payment ID even when Razorpay responded `400 The id provided does not exist`. After F-01, it rightly failed closed with `502`, proving the vulnerability was real; we added an offline `razorpayGateway.fetchOrder` spy so tests never egress to live providers.

---

## 2. Mandatory Regression Matrix

| Domain | Status | Evidence |
| :--- | :--- | :--- |
| Identity & Auth (login/refresh/logout, `session_id`, `super_admin` guards, Google OAuth, guest block) | **PASS** | `auth.service.test.ts`, `auth.routes.test.ts`, `rbac.middleware.test.ts`, `vegamart021-c-security.test.ts`, `vegamart021-hardening.integration.test.ts` |
| Catalog (CRUD, images, variants, categories, budget/brand/sort filters, pagination) | **PASS** | `vegamart012-product-edit.test.ts`, `vegamart015-filters.test.ts`, `product.service.test.ts` |
| Vendor (custom categories, unlimited social links, schedules, reviews, store dashboard) | **PASS** | `vendor-custom-categories.test.ts`, `vegamart014-social-links.test.ts`, `vegamart016-client-acceptance.test.ts` |
| Coverage (radial distance, cross-city/pincode, pickup rules) | **PASS** | `vegamart018-geo-coverage.test.ts`, `geo.test.ts` |
| Personal Storefront & PWA (admin toggle, isolation, manifest, scope) | **PASS** (unit/integration); **NOT VERIFIED** (physical Android/iOS) | `personal-storefront-activation.test.ts`, `storefront-isolation.test.ts`, `vendor-icon.service.test.ts`, `node --check public/sw.js` |
| Checkout & Payment Integrity (F-01, F-02, F-03, F-15, F-16, F-17, F-19) | **PASS** | `vegamart021-b1-payment-integrity.test.ts` (12/12), `payment.service.test.ts`, `checkout.service.test.ts`, `release-e2e.test.ts` |
| Refunds (R-01–R-08: UUID/VM/INV lookup, durability, `UNKNOWN_REVIEW`, pending status, child allocation, COD exclusion, UI stale guard) | **PASS** (unit + DB + build); **NOT VERIFIED** (live Razorpay test-mode UI) | `vegamart021-b2-refunds.test.ts` (5/5), `vegamart021-hardening.integration.test.ts` (5/5), `order-lifecycle.service.test.ts` (18/18), frontend `tsc` + Nitro build |
| Payouts & Earnings (F-05, F-06, F-20, M-05 CSV escaping) | **PASS** | `vegamart021-b3-payouts-earnings.test.ts` (5/5), `earning.service.test.ts` (16/16) |
| Delivery & Tracking Privacy (rider v2 expiry, unassigned phone masking, WS guards) | **PASS** (unit/integration); **NOT VERIFIED** (live WS ticket staging test) | `vegamart021-c-security.test.ts`, `delivery.service.ts` patch |
| Admin (refund lookup, payouts validation, coupons, health/metrics production gate) | **PASS** | Full 88-suite Jest run, frontend build |
| Runtime & Compatibility (additive migration, old-vs-new rolling safety, route inventory) | **PASS** | `vegamart_021_final_mig` (37/37), 367 v1 routes vs 237 static `api.*` calls cross-checked |

---

## 3. Not Verified / Explicitly Skipped Items
- **Physical Android / iOS device PWA installation** (not available in local automated environment) — **NOT VERIFIED**.
- **Staging test with live Razorpay TEST keys** (no external egress permitted in VEGAMART-021) — **NOT VERIFIED**.
- **F-07 XSS runtime browser exploit test** (code escaped + `data-vegamart-nav` listener verified by `tsc` + build; interactive popup test pending staging) — **CONDITIONAL**.
- **Email HTML template escaping sweep (M-05 email portion)** — **NOT REVIEWED**.
- **Full route-by-route manual security audit of CMS, KYC admin UI, and secondary frontend screens** — **NOT REVIEWED** (recommended follow-up sweep).
- **npm audit upgrades (M-01)** — reported only; no `--force` or major bumps executed.
- **Deployment scripts & server config (D-01–D-07, D-09–D-12, M-03, M-08, M-10)** — audited read-only; no edits or server commands executed.

---

## 4. Backwards Compatibility Notes
- **Additive-only DB migration:** Old code (`dd8770b`) ignores `checkout_sessions` and `refund_attempts`; rollback is safe without reverting schema.
- **API & PWA compatibility:**
  - `POST /payments/verify-and-create-order` keeps the exact request/response shape; payments initiated prior to rollout (no `checkout_session` row) still verify via `fetchOrder` + `fetchPayment` + `computeOnlinePaymentAmount`.
  - `POST /auth/google/callback` keeps `state` optional for legacy clients (verifies when supplied, warns when omitted).
  - `WS_ORDER_AUTH_REQUIRED` defaults to `false` and `RIDER_TOKEN_ALLOW_LEGACY` defaults to accepting v1 tokens until operators confirm clients have updated.
  - Intentional security rejections: forged/missing-`session_id` JWTs (`401`), proxied unauthenticated maintenance toggle (`403`), guest uploads (`401`), uncaptured `authorized` payments (`409`), cancelled order retries (`400`), missing UTR on completed payout (`400`).
