# VEGAMART-023 — Operator Pre-Release & Rollback Checklist

**Branch:** `fix/vegamart-021-hardening` (local only — **not pushed, merged, or deployed**)  
**Base commit (`main`):** `dd8770bceca449bae3f3379da5041f40df75fbf2`  
**Target Environment:** Isolated Staging First → Production Only After Written Approval  
**Release Verdict:** **`READY FOR ISOLATED STAGING`** *(Do **not** deploy directly to production until every blocker below clears.)*

---

## 1. Mandatory Operator-Only Actions (Cannot Be Completed in Local Code)

Complete these actions in **staging first**, then on **production** before merging `fix/vegamart-021-hardening` to `main` (remember: `deploy/update.sh` runs `git reset --hard origin/main`, so merging to `main` triggers deployment on update):

- [ ] **OP-01 — Set `MAINTENANCE_TOGGLE_TOKEN` (`F-04`, Blocker: YES):** Generate a random 32+ byte secret and store it in `/opt/vegamart/shared/.env`. Restart backend.
- [ ] **OP-02 — Rotate Placeholder Secrets & Seeded Passwords (`F-08` / `F-10`, Blocker: YES):** Verify `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` are strong unique secrets (never `replace_me`/`change_me`). Rotate all seeded admin/vendor/rider/customer passwords on production.
- [ ] **OP-03 — Confirm Razorpay Auto-Capture Enabled (`F-17`, Blocker: YES):** In the live Razorpay Dashboard, verify payment capture mode is **Automatic**. With `F-17` deployed, `authorized`-only payments stay pending (`409 PAYMENT_PENDING_CAPTURE`) until captured.
- [ ] **OP-04 — Verify `GOOGLE_REDIRECT_URI` & Redis Health (`D-10`, Blocker: YES):** Ensure `/opt/vegamart/shared/.env` sets `GOOGLE_REDIRECT_URI=https://<domain>/auth/callback` (NOT `/api/v1/auth/google/callback`, which appears in `deploy/templates/env.example:77`), matching Google Cloud Console. Ensure `REDIS_URL` is reachable and healthy so OAuth `state` and WS tickets share state across restarts.
- [ ] **OP-05 — Keep `SWAGGER_ENABLED=false` & `CRON_ENABLED=false` (Blocker: YES):** Keep both disabled during initial rollout. Do **not** click Disburse / Disburse-All until staging payout tests and historical reconciliation complete.
- [ ] **OP-06 — Verify Node 22 / npm 10 Runtime in Staging (`D-12`, Blocker: YES):** Local verification ran on Node `v26.6.0` / npm `11.18.0` (Node 22 was not installed locally). On a Node 22 / npm 10 staging host, run `npm ci --no-audit --no-fund` in both `backend/` and `gali-connect-main/`, `prisma generate`, `npm run build`, `NITRO_PRESET=node-server npm run build`, `npm prune --omit=dev`, and startup smoke checks.
- [ ] **OP-07 — Run Read-Only Financial Reconciliation SQL (Blocker: YES):** Execute the guarded queries in [VEGAMART_023_FINANCIAL_RECOVERY_REPORT.md](file:///Users/pushp/Desktop/pushp/vegamart/VEGAMART_023_FINANCIAL_RECOVERY_REPORT.md) against a **backup or read replica** (never mutate live rows directly). Export CSVs for owner sign-off.
- [ ] **OP-08 — Private R2 Bucket for KYC & Sensitive Documents (`M-03`, Blocker: YES for scaling KYC):** Currently `/upload/document` writes to the shared public R2 bucket URL and `kycRecord.documents` stores raw ID fields (`aadhaar_number`, `pan_number`, etc.) without field-level encryption. Move sensitive document prefixes to a private bucket with presigned short-lived GET URLs, `X-Content-Type-Options: nosniff`, and `Content-Disposition: attachment` (code cannot revoke already-public URLs).
- [ ] **OP-09 — Verify Backup Permissions & Off-Site Copy (`D-06`, Blocker: YES):** `deploy/lib/backup.sh` creates gzip dumps without `chmod 600` or off-site sync, and restore omits `-v ON_ERROR_STOP=1`. After every `sudo vegamart backup`, `chmod 600` the dump and copy it off-site; test restore into a scratch DB with `psql -v ON_ERROR_STOP=1`.
- [ ] **OP-10 — Post-Rollout Security Flag Cutover (After 24–72h, Blocker: NO):** Once active browser tabs, installed PWAs, and in-flight deliveries rotate to the new bundle and v2 rider links:
  1. Set `WS_ORDER_AUTH_REQUIRED=true`
  2. Set `RIDER_TOKEN_ALLOW_LEGACY=false`
  3. Leave `OAUTH_STATE_REQUIRED` unset (defaults to mandatory `true`).

---

## 2. Deployment Script & Infrastructure Review (Read-Only — Zero Edits Made)

| Category | Item | File / Line | Risk & Release Impact | Least Disruptive Solution |
| :--- | :--- | :--- | :--- | :--- |
| **B. Operator Action** | `REDIS_PREFIX` mismatch in cache clear | `deploy/deploy.sh:84` | Scans bare `"vendors:*"`, missing `gali:` prefix (`env.ts:77`), leaving stale caches until TTL expires. **Non-blocker** (code sanitizes cache HITs via `sanitizePublicVendor()`). | In a separate deploy PR, prefix scan patterns with `${REDIS_PREFIX:-gali:}`. Operator can manually scan `gali:*` after release. |
| **B. Operator Action** | `env.example` wrong OAuth callback | `deploy/templates/env.example:77` | Lists `/api/v1/auth/google/callback` instead of frontend `/auth/callback`. **Blocker if copied blindly.** | Verify live `/opt/vegamart/shared/.env` uses `https://<domain>/auth/callback`; fix template in separate PR. |
| **B. Operator Action** | Backend health check warns instead of failing | `deploy/lib/health.sh:61` | Deployment reports success even if backend `:8080/api/v1/health` fails. **Non-blocker if operator verifies manually.** | Manually `curl -sf http://127.0.0.1:8080/api/v1/health` after deploy; tighten script in separate PR. |
| **B. Operator Action** | `backup.sh` missing `chmod 600` & `ON_ERROR_STOP` | `deploy/lib/backup.sh:29,68` | Dumps inherit default umask; partial restore errors could be ignored. | Run `chmod 600` + test restore with `psql -v ON_ERROR_STOP=1` on scratch DB. |
| **B. Operator Action** | Tracked frontend `.env` files | `gali-connect-main/.env`, `.env.production` | Both files are tracked in Git (`git ls-files`). `src/server.ts` preserves production fallback `https://api.vegamart.in/api/v1`. | Confirm `/opt/vegamart/shared/.env` supplies production `VITE_API_BASE_URL` before untracking in a separate PR. |
| **D. Optional Improvement** | PM2 startup not invoked | `deploy/lib/node.sh:43` | Reboot might not auto-restart PM2 processes. | Run `pm2 startup` + `pm2 save` as `vegamart` user on VPS. |
| **D. Optional Improvement** | `pm2 delete` + `start` causes brief downtime | `deploy/lib/pm2.sh:15`, `deploy/deploy.sh:91` | Brief restart gap; failed health check does not auto-rollback or prune old releases. | Separate zero-downtime PR (`pm2 reload` + auto-rollback + release retention). |
| **D. Optional Improvement** | Logs inside release dir | `deploy/templates/ecosystem.config.js` | `../logs/` sits inside each release dir and is lost on release switch. | Point PM2 logs & `LOG_DIR` to `/opt/vegamart/shared/logs/`. |
| **D. Optional Improvement** | Legacy cluster config file | `backend/ecosystem.config.js` | Uses `instances: "max", exec_mode: "cluster"`, breaking in-memory WS rooms/fallback cache if invoked directly. | Delete or pin to `instances: 1, exec_mode: "fork"` (active deploy uses `deploy/templates/ecosystem.config.js`, which IS `instances: 1, exec_mode: "fork"`). |
| **D. Optional Improvement** | Nginx HSTS & CSP Report-Only | `deploy/templates/nginx.conf` | Missing HSTS and CSP Report-Only headers. | Add in separate Nginx PR allowing Razorpay, map tiles, Google Fonts, and R2 CDN. |
| **D. Optional Improvement** | Upload RAM buffers vs PM2 limit | `backend/src/middlewares/upload.middleware.ts` | Memory storage caps (50 MB image / 200 MB video) vs 512 MB PM2 restart limit & 50 MB Nginx cap. | Move videos to streaming / presigned R2 uploads in separate PR. |
| **D. Optional Improvement** | Startup column-ensure multi-statement warning | Backend startup log | Logs `warn: Database column ensure check skipped: cannot insert multiple commands into a prepared statement` (non-fatal; schema managed by Prisma migrations). | Split statements or remove legacy helper in separate PR. |
| **D. Optional Improvement** | Root clutter copied into releases | `scratch/`, `backend/scratch.ts`, `fix_*.md`, etc. | Extra files copied into `/opt/vegamart/releases/*`. | Owner-approved cleanup PR (nothing deleted here). |

---

## 3. Isolated Staging Verification Sequence (Before Production)

1. Deploy `fix/vegamart-021-hardening` to an isolated staging VPS/container running **Node 22 / npm 10**, disposable PostgreSQL, and dedicated Redis.
2. Verify `GET /api/v1/health` returns `200`, and `/api/v1/health/system` + `/api/v1/metrics` return `401`/`403` when unauthenticated (confirmed locally with `NODE_ENV=staging`).
3. Verify **real Google OAuth** end-to-end with approved test credentials & staging redirect URI (`https://<staging-domain>/auth/callback`).
4. Verify **Razorpay TEST-mode** flows: single-store checkout, multi-store checkout, `ADVANCE` (after owner decision `F-18`), `COD`, dynamic QR/link capture & expiry, `refund.created`/`refund.processed`/`refund.failed` webhook delivery, manual refund by UUID/VM/INV, partial/master refund, and `Check Status with Razorpay` reconciliation button on `/admin/refunds`.
5. Execute [VEGAMART_023_CLIENT_DEVICE_CHECKLIST.md](file:///Users/pushp/Desktop/pushp/vegamart/VEGAMART_023_CLIENT_DEVICE_CHECKLIST.md) on physical Android and iOS devices.
6. Confirm zero `ERROR`/`ALERT` spikes in logs for 30 minutes of scripted smoke usage.

---

## 4. Production Rollback Procedure & Financial Pause Rules

1. **Before switching symlink:** Confirm `sudo vegamart backup` produced a non-empty gzip file under `/opt/vegamart/shared/backups/`, set `chmod 600`, and copy off-site.
2. **Database migration #37 (`20261227000000_add_checkout_sessions_and_refund_attempts`):**
   - 100% additive (`CREATE TABLE IF NOT EXISTS` + indexes only). No drops, alters, or locks on existing tables.
   - Safe for rollback: older `dd8770b` ignores both tables (verified in Phase 10 drill).
3. **If emergency rollback (`sudo vegamart rollback`) is triggered:**
   - **PAUSE immediately** (disable or hold via admin comms):
     - Manual refunds (`/admin/refunds` & `POST /payments/:id/refund`) — rolling back to `dd8770b` reintroduces `R-01`–`R-05` (`P2023` invoice errors, timeout claim clears, duplicate refunds).
     - Vendor payout approvals / disbursements — rolling back reintroduces `F-05` / `F-06` / `F-20`.
     - QR/payment-link polling settlement if auto-capture is uncertain (`F-02`).
     - Google OAuth if `OAUTH_STATE_REQUIRED` differs (`F-12`).
   - **Do NOT** drop `checkout_sessions` or `refund_attempts`, and **do NOT** automatically reverse committed financial rows. Export rows created during the new release and reconcile manually against the Razorpay Dashboard.
   - **Service-worker notice:** Returning clients with `vegamart-v10` cached assets will self-update once Nginx serves `/sw.js` with `Cache-Control: no-cache, no-store, must-revalidate`.

---

## 5. Summary Status Table (Operator & Deploy Items)

| Finding ID | Previous status | Current status | Root cause | Files changed | Test performed | Actual test result | Remaining risk | Required owner action | Release blocker |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `F-04` | FIXED (code) / Operator action | `OPERATOR ACTION REQUIRED` | Code checks `MAINTENANCE_TOGGLE_TOKEN` + proxy headers; live secret must be set on VPS | None in VEGAMART-023 | Prior unit/integration + code read | Unit/integration PASS | Weak protection if unset on misconfigured proxy | Set random `MAINTENANCE_TOGGLE_TOKEN` on VPS | YES |
| `F-08` / `F-10` | FIXED (code) / Operator action | `OPERATOR ACTION REQUIRED` | Seed scripts & JWT checks hardened; live secrets/passwords unreachable locally | None in VEGAMART-023 | Code read | N/A (VPS values invisible) | Compromised live credentials if placeholders remain | Rotate JWT secrets & seeded passwords | YES |
| `F-17` | FIXED (code) / Operator action | `OPERATOR ACTION REQUIRED` | `captured`-only policy rejects `authorized` payments | None in VEGAMART-023 | Prior unit test | Unit PASS | Orders stay pending if Razorpay is manual-capture | Confirm auto-capture in Razorpay Dashboard | YES |
| `M-03` | Operator action | `OPERATOR ACTION REQUIRED` | `/upload/document` uses public R2 URLs; KYC JSON IDs unencrypted | None in VEGAMART-023 | Code inspection | Confirmed public R2 pattern | Existing uploaded KYC docs reachable if URL known | Provision private R2 bucket + presigned GET follow-up | YES |
| `D-05` | Open recommendation | `OPERATOR ACTION REQUIRED` | `deploy/deploy.sh:84` scans bare `vendors:*` missing `REDIS_PREFIX` (`gali:`) | None (`deploy/` read-only) | Read-only review + cache-HIT sanitization test | Stale poisoned cache sanitized on HIT (PASS) | Stale display data until TTL | Update deploy script in separate PR or scan `gali:*` | NO |
| `D-06` | Open recommendation | `OPERATOR ACTION REQUIRED` | `backup.sh` lacks `chmod 600` & `ON_ERROR_STOP=1` | None (`deploy/` read-only) | Phase 10 scratch `pg_dump`/`psql -v ON_ERROR_STOP=1` drill | Drill PASS (`153,790` bytes, snapshot identical) | Backup readability / silent restore errors | Apply `chmod 600` + off-site copy + separate PR | YES |
| `D-10` | Open recommendation | `OPERATOR ACTION REQUIRED` | `deploy/templates/env.example:77` has API callback instead of `/auth/callback` | None (`deploy/` read-only) | Read-only review | Confirmed mismatch in template | OAuth failure if copied verbatim | Verify live `/opt/vegamart/shared/.env` & Google Console | YES |
| `D-12` | NOT VERIFIED | `NOT VERIFIED` | Local host has Node `v26.6.0` / npm `11.18.0`; VPS uses Node 22 / npm 10 | None | Checked `node --version`, `npm --version`, `/opt/homebrew/opt/` | Node 22 not installed locally | Lockfile optional peerDep quirk on npm 10 | Test `npm ci` + builds on Node 22 / npm 10 staging | YES |
