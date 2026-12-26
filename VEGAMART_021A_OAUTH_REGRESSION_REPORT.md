# VEGAMART-021A — Google OAuth Regression Audit & Verification Report

**Branch:** `fix/vegamart-021-hardening` (local only — **not pushed, merged, or deployed**)  
**Comparison range:** Pre-hardening `dd8770b` → VEGAMART-021 `13c4d3c` → VEGAMART-022 `ee25a7f` → VEGAMART-021A (HEAD)  
**Test mode:** Isolated local PostgreSQL (`gali_connect_test`) with **mocked** `google-oauth.service` responses. **No live Google Cloud credentials, Console settings, or production servers were touched.**

---

## 1. Previous Implementation (`dd8770b`)

- **`backend/src/services/google-oauth.service.ts`:** Generated a 16-byte random `state` via `generateOpaqueToken(16)`, built Google OAuth v2 URL with `scope: "openid email profile"`, `redirect_uri: env.GOOGLE_REDIRECT_URI || ${CLIENT_URL}/auth/callback`, exchanged `code` at `oauth2.googleapis.com/token`, verified RS256 ID token against Google JWKS (or fell back to `userinfo`). *(Unchanged through HEAD.)*
- **`backend/src/controllers/auth.controller.ts`:**
  - `GET /auth/google/url` discarded `state` and returned only `{ url }`.
  - `POST /auth/google/callback` accepted only `{ code }` and never validated `state`.
- **`backend/src/services/auth.service.ts` (`googleLogin`):**
  - Checked only `if (!profile.email)` (did **not** enforce `email_verified === true`).
  - Silently **resurrected soft-deleted accounts** (`deleted_at != null`), clearing `deleted_at`/`locked_until`, setting `status: "ACTIVE"`, and preserving the account's previous role.
  - Created new users with role `customer`, linked existing accounts by email, created a `Session` + `RefreshToken`, and embedded `session_id` in the JWT access token.
- **`backend/src/utils/cookies.ts`:** Set `HttpOnly` `refresh_token` cookie (`path: "/"`, `secure: isProduction || env.COOKIE_SECURE`, `sameSite: env.COOKIE_SAME_SITE`). *(Unchanged through HEAD.)*
- **`backend/src/routes/v1/auth.routes.ts`:** Applied `authLimiter` (keyed by `<ip>:<email ?? identifier ?? "anonymous">`) to `POST /auth/google/callback`.
- **Frontend (`auth-context.tsx`, `auth.callback.tsx`, `login.tsx`, `signup.tsx`, `store.$vendorSlug.login.tsx`, `store.$vendorSlug.signup.tsx`):**
  - Called `GET /auth/google/url`, stored optional return path in `sessionStorage` (`vegamart_pending_auth_redirect`), redirected to Google.
  - `auth.callback.tsx` read `code` / `error` only (ignored `state`), used a module-level `isProcessingAuth` boolean (preventing a second Google login in the same SPA session without a full reload), posted `{ code }`, and redirected to `getSafeRedirect() || consumePendingAuthRedirect() || homePathForRole(res.role)`.

---

## 2. Changes Introduced Across VEGAMART-021, VEGAMART-022 & VEGAMART-021A

| Stage | Files Changed | Summary |
| :--- | :--- | :--- |
| **VEGAMART-021 (`13c4d3c`)** | `auth.controller.ts`, `auth.service.ts`, `auth.validators.ts`, `auth.routes.ts` | Backend returned `{ url, state }`, stored `oauth_state` in cache (TTL 600s), accepted optional `state` and validated/deleted it only when supplied; enforced `email_verified === true`; blocked soft-deleted account resurrection (`403 ACCOUNT_DEACTIVATED`); added `authIpLimiter` alongside `authLimiter`. **Did not yet wire frontend `state`.** |
| **VEGAMART-022 (`ee25a7f`)** | `cache.ts`, `auth.controller.ts`, `auth-context.tsx`, `auth.callback.tsx` | Added atomic single-use `cacheService.consume()` (Redis Lua `GET`+`DEL`; synchronous in-memory `get`+`del`); made `state` mandatory when OAuth is configured (`OAUTH_STATE_REQUIRED !== "false"`); persisted `{ state, createdAt }` in `sessionStorage` on initiation; validated exact match + 10-min TTL + `access_denied` cancellation on callback; replaced module-level `isProcessingAuth` with per-code `useRef`; failed loudly (`503 OAUTH_STATE_STORE_FAILED`) if state store write fails. |
| **VEGAMART-021A (minimal fixes)** | `backend/src/routes/v1/auth.routes.ts`, `gali-connect-main/src/context/auth-context.tsx`, `gali-connect-main/src/routes/auth.callback.tsx`, `backend/tests/integration/vegamart021a-oauth-regression.test.ts` (new) | Removed `authLimiter` from `POST /auth/google/callback` while retaining `authIpLimiter` (fixes `<ip>:anonymous` `429` exhaustion at `AUTH_RATE_LIMIT_MAX=10`); wrapped `sessionStorage` read/write/remove in `try/catch` so restricted-storage browsers fail cleanly instead of throwing `SecurityError`. |

*Verified zero diff vs `dd8770b`:* `backend/src/services/google-oauth.service.ts`, `backend/src/utils/cookies.ts`, `gali-connect-main/src/routes/login.tsx`, `signup.tsx`, `store.$vendorSlug.login.tsx`, `store.$vendorSlug.signup.tsx`, `gali-connect-main/src/context/storefront-context.tsx`, and `gali-connect-main/src/lib/utils.ts`.

---

## 3. Confirmed Vulnerabilities in `dd8770b` (Genuine, Not Preventive-Only)

1. **OAuth Login CSRF (High):** `google-oauth.service.ts` generated `state`, but `auth.controller.ts` discarded it and never validated it on callback — an attacker could link their own Google auth code into a victim's browser session.
2. **Unverified email account linking / takeover risk (High):** `auth.service.ts:332` checked only `if (!profile.email)` instead of `profile.email_verified === true`.
3. **Soft-deleted account resurrection (High):** `auth.service.ts:338-361` cleared `deleted_at` and restored `ACTIVE` status while preserving the user's prior role (e.g. vendor/admin).
4. **Latent shared-bucket rate limiting (`dd8770b`, exposed by VEGAMART-021A test) (Medium):** `POST /auth/google/callback` has no `email`/`identifier` in its body, so `authLimiter` collapsed all Google logins from one IP/NAT/carrier CGNAT into `<ip>:anonymous` (only `10` requests / 15 min with `AUTH_RATE_LIMIT_MAX=10`). Fixed by keeping `authIpLimiter` (`max(60, AUTH_RATE_LIMIT_MAX * 2) = 60` / 15 min per IP) and removing `authLimiter` from the callback route.

---

## 4. Confirmed Regressions / Incompatibilities Found

1. **VEGAMART-021 (`13c4d3c`) partial state wiring:** Backend validated `state` only if present while frontend ignored it — **did not break logins**, but left Login CSRF open until VEGAMART-022 wired frontend `state`.
2. **VEGAMART-021A (`auth.routes.ts`) `429` regression under `AUTH_RATE_LIMIT_MAX=10`:** Our new regression suite hit `429 Too Many Requests` on the 11th OAuth callback from `127.0.0.1` because `authLimiter` bucketed `{ code, state }` under `<ip>:anonymous`. Fixed minimally by using `authIpLimiter` on `/auth/google/callback`.
3. **Uncaught `sessionStorage` `SecurityError`:** `auth-context.tsx` and `auth.callback.tsx` called `sessionStorage` outside `try/catch`. Fixed minimally without weakening CSRF checks.
4. **No other incompatibilities found** across initiation, redirect URI, token/cookie format, `session_id` embedding, account linking, new user signup, refresh rotation, logout, or Personal Store / role-based redirects.

---

## 5. Exact Files Modified in VEGAMART-021A

- `backend/src/routes/v1/auth.routes.ts` — switched `/auth/google/callback` middleware from `authIpLimiter, authLimiter` to `authIpLimiter`.
- `gali-connect-main/src/context/auth-context.tsx` — wrapped `sessionStorage.setItem("vegamart_oauth_state", ...)` in `try/catch`.
- `gali-connect-main/src/routes/auth.callback.tsx` — moved `sessionStorage.getItem`/`removeItem` inside `try/catch`.
- `backend/tests/integration/vegamart021a-oauth-regression.test.ts` — new isolated Postgres integration suite (mocked Google exchange + mocked welcome email).
- `VEGAMART_021A_OAUTH_REGRESSION_REPORT.md` — this report.

---

## 6. Test Results

| Check | Scope / Mode | Result |
| :--- | :--- | :--- |
| `vegamart021a-oauth-regression.test.ts` | Real Postgres (`gali_connect_test`), **mocked Google provider & mailer** | **PASS (5/5)**: new customer signup + `HttpOnly` cookie + `session_id` + `/users/me` + refresh rotation + logout revocation; repeat existing Google user login; local vendor account linking preserving `vendor` role & verifying email; invalid/missing/expired/replayed/concurrent-race `state` (`[200, 401]`); unverified email (`401`), soft-deleted (`403 ACCOUNT_DEACTIVATED`), suspended (`401`). |
| `auth.routes.test.ts` | Integration (no DB) | **PASS (12/12)** (incl. `503`/`401`/`422` unconfigured OAuth cases). |
| `vegamart021-c-security.test.ts` | Unit | **PASS (6/6)**. |
| `auth.service.test.ts` | Unit | **PASS (10/10)**. |
| **Combined Jest run** | `4 suites` | **PASS — 4/4 suites, 33/33 tests** (exit `0`). |
| Backend `tsc --noEmit -p tsconfig.build.json` & `npm run build` | Build | **PASS** (exit `0`). |
| Frontend `tsc --noEmit` & `NITRO_PRESET=node-server npm run build` | Build | **PASS** (exit `0`). |

*Explicit distinction:* All automated tests used **mocked** `exchangeGoogleCode()` responses. A **real Google OAuth end-to-end test** (browser → `accounts.google.com` → live `GOOGLE_REDIRECT_URI` → token exchange → callback) was **not** run in this local-only task.

---

## 7. Remaining Limitations

1. **Same-tab `sessionStorage` binding:** Both `vegamart_oauth_state` and `vegamart_pending_auth_redirect` live in `sessionStorage`. If an Android PWA / in-app WebView hands the Google callback off to a *different* browser tab/window, client state verification fails closed (must complete OAuth in the same browser context).
2. **Stale service-worker-cached callback bundles during rollout:** A browser tab still running the pre-VEGAMART-022 `/auth/callback` JS sends `{ code }` without `state`. Because `OAUTH_STATE_REQUIRED` defaults to `true`, that stale tab receives `401 INVALID_OAUTH_STATE` until the updated bundle loads. (`OAUTH_STATE_REQUIRED=false` exists only as an explicit emergency rollback knob; leave unset/enabled normally.)
3. **Single-process memory fallback:** If Redis is down, `cacheService.set`/`consume` falls back to in-process memory (safe under PM2 `instances: 1, exec_mode: "fork"` in `deploy/templates/ecosystem.config.js`; would break across cluster workers).
4. **Live redirect URI & Google Consent Screen:** Must be verified in staging with real test redirect URI (do not alter production Google Console settings).

---

## 8. Production Compatibility Assessment

**Compatible for staging rollout and live Google OAuth preservation**, pending one real-browser Google Sign-In smoke test on staging (and post-deploy smoke test on production):
- Uses the exact same `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, token exchange, JWKS verification, cookie attributes, `refresh_token` rotation, `session_id` JWT claim, role-based redirects (`homePathForRole`), and Personal Store context preservation (`setPendingAuthRedirect` / `consumePendingAuthRedirect`).
- Existing Google users, new Google customers, and verified local accounts (incl. vendors/admins) continue working without data migration or credential rotation.
- Confirm `REDIS_URL` is healthy and `GOOGLE_REDIRECT_URI` points to `https://<domain>/auth/callback` before releasing.
