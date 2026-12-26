# VEGAMART-021 — Release Review & Operator Checklist

**Branch:** `fix/vegamart-021-hardening` (local only — **not pushed, merged, or deployed**)  
**Base commit:** `dd8770bceca449bae3f3379da5041f40df75fbf2`  
**Release Gate Status:** **NOT READY FOR DIRECT PRODUCTION — READY FOR STAGING AFTER OPERATOR CHECKLIST** (see blockers below)

---

## 1. Local Checkpoint Commits on `fix/vegamart-021-hardening`
1. **Phase B1 (`36db6dc`):** Additive migration (`checkout_sessions`, `refund_attempts`), Razorpay gateway `fetchOrder`/`fetchPaymentRefunds`/`fetchRefund`/timeout/structured `notes`, fail-closed `verifyAndCreateOrder`, strict QR/link/webhook capture checks, `F-03` access/state guards, `F-15` orphaned capture recording, `F-16` atomic `finalizePaymentAsPaid`, `F-17` `captured`-only policy, `F-19` removed hardcoded/personal UPI fallback.
2. **Phase B2 (`3581001`):** Refund durability & accounting (`R-01`–`R-07`), deterministic `findByOrderId`, shared master allocation check, `UNKNOWN_REVIEW` timeout retention, `pending` refund state handling, `skipRefund` duplicate-refund fix in `payment.controller.ts` / `order-lifecycle.service.ts`, COD exclusion in `reverseOrderEarnings`, `AdminRefunds.tsx` stale lookup/idempotency fixes.
3. **Phase B3 (`9e555ed`):** `F-05` vendor-locked `disburseVendorPayout` creating `COMPLETED` `payoutRequest` with required real UTR + atomic `adminProcessPayoutRequest` + Zod validation, `F-06` COD deduction created `SETTLED`, `F-20` removed broken synthetic `"direct_payout"` transfer, `M-05` CSV formula neutralization.
4. **Phase C (`3e5db51`):** `F-04` proxy-header check when `MAINTENANCE_TOGGLE_TOKEN` is unset, `F-08` require `session_id` on non-guest access tokens, `F-09` `super_admin` guard on privileged accounts, `F-11` `blockGuest` on upload/delete routes, `F-12` Google `email_verified` + no deleted-account resurrection + optional single-use `state`, `F-13` WS `try/catch` + `maxPayload` + `WS_ORDER_AUTH_REQUIRED` flag, `F-14` expiring v2 rider tokens (v1 grace toggleable), `D-08` unique Redis limiter prefixes + `authIpLimiter`/`guestLimiter`/`refreshLimiter`, `M-04` production admin guard on `/metrics` & detailed `/health/*`, `M-06` localhost CORS dev-only, `M-07` `JWT_ACCESS_SECRET_PREVIOUS` rotation verification, `F-07` HTML escaping & safe event listener in `street-vendor-map.tsx`.
5. **Phase D/E (`170b9d5`):** `M-09` masked `customer_phone` for unassigned riders in tracking payload; `F-10` hardened `seed.ts` (no hardcoded production fallback or plaintext password logs) & `seed-accounts.ts` (disabled in production, never overwrites existing `password_hash`).

---

## 2. Database Migration Safety & Updater Compatibility
- **New migration:** `backend/prisma/migrations/20261227000000_add_checkout_sessions_and_refund_attempts/migration.sql`
- **Type:** **100% additive (`CREATE TABLE IF NOT EXISTS` + indexes only).** Zero `ALTER`, `DROP`, `RENAME`, or edits to prior migrations.
- **Rollback safety:** Older code (`dd8770b`) completely ignores both new tables; rolling back the symlink with `sudo vegamart rollback` works without reverting the database.
- **Existing updater compatibility (`deploy/deploy.sh`):** Read-only inspection confirmed `deploy/deploy.sh` runs:
  1. `npm ci` + `prisma generate` + `npm run build` (backend)
  2. `(npm ci || npm install)` + `NITRO_PRESET=node-server npm run build` (frontend)
  3. Mandatory `create_backup` (when `current` symlink exists)
  4. `run_migrations` (`npx prisma migrate deploy`, skips seed on populated DBs)
  5. `npm prune --omit=dev` -> symlink switch -> `configure_nginx` -> `restart_pm2` -> Redis cache scan -> `post_deploy_health_check`.

---

## 3. Separate Deploy-Script & Server Recommendations (Not Edited Here)

| ID | File / Area | Finding | Recommended Owner Action (Separate PR / VPS Change) |
| :--- | :--- | :--- | :--- |
| **D-01** | `gali-connect-main/.env`, `.env.production` (tracked in Git) | Both files are tracked (`git ls-files`); `src/server.ts` hardcodes prod API fallback. Verified shell `VITE_API_BASE_URL` *is* baked into `api-*.js`, while `ssr.mjs` still retains `https://api.vegamart.in/api/v1`. | Confirm `/opt/vegamart/shared/.env` holds the right `VITE_API_BASE_URL` & live Razorpay key ID before untracking `.env*`. |
| **D-02** | `deploy/templates/env.example` | `CRON_ENABLED` missing (defaults `false`), so escrow release cron does not run. | Keep off until staging verifies F-05/F-06/F-20; add a separate flag for any future auto-payout job. |
| **D-03** | `deploy/lib/node.sh:43` | `configure_pm2_startup` is defined but never called. | Run `pm2 startup` + `pm2 save` as `vegamart` on VPS so reboot recovers services. |
| **D-04** | `deploy/install.sh:57` | `sed ... \|\| echo` does not append `SSL_EMAIL` if line missing. | Replace with an idempotent upsert helper in a separate deploy PR. |
| **D-05** | `deploy/deploy.sh:84` | Redis scan uses bare `"vendors:*"`, missing `REDIS_PREFIX` (`gali:`). | Prefix scan patterns with `${REDIS_PREFIX:-gali:}` in a separate deploy PR. |
| **D-06** | `deploy/lib/backup.sh:68` | Restore pipes into populated DB without `ON_ERROR_STOP`, and backups lack `chmod 600` / off-site sync. | Add `chmod 600`, restore into a scratch DB with `ON_ERROR_STOP=1`, verify, and copy backups off-site. |
| **D-07** | `deploy/lib/pm2.sh:15`, `deploy/deploy.sh:91` | `pm2 delete` + `start` causes brief downtime; failed health check does not auto-rollback or prune old releases. | Add automated symlink rollback on failed health check and keep last N releases. |
| **D-09** | `deploy/templates/ecosystem.config.js` | Logs write to `../logs/` inside each release dir (lost across releases). | Point `LOG_DIR` and PM2 log paths to `/opt/vegamart/shared/logs/`. |
| **D-10** | `deploy/templates/env.example:77` | `GOOGLE_REDIRECT_URI` points to `/api/v1/auth/google/callback` instead of frontend `/auth/callback`. | Verify live `/opt/vegamart/shared/.env` and Google Console redirect URI match `https://<domain>/auth/callback`. |
| **D-11** | `backend/ecosystem.config.js` | Uses `instances: "max", exec_mode: "cluster"`, breaking in-memory WS rooms and duplicating cron if ever invoked directly. | Delete or pin to `instances: 1, exec_mode: "fork"`. |
| **D-12** | `gali-connect-main/package-lock.json` | Local Node 26 / npm 11.18 `npm ci --dry-run` exits `0`; VPS runs npm 10.9.8 which hit optional peerDep quirk (`unstorage`/`lru-cache`). | Regenerate lockfile on Node 22 / npm 10 in staging before removing the `npm install` fallback. |
| **M-01** | `backend/` & `gali-connect-main/` deps | `npm audit --omit=dev` reports **backend: 2 critical (`cross-spawn`, `proxy-addr`), 15 high, 9 moderate**; **frontend: 7 critical (`@tanstack/react-start*`, `seroval`, `vite`), 5 high, 3 moderate**. No `--force` applied. | Schedule targeted same-major patch upgrades in dedicated dependency PRs and test each. |
| **M-02** | `backend/src/middlewares/upload.middleware.ts` | Memory storage caps: 50 MB images / 200 MB videos vs 512 MB PM2 restart limit and 50 MB Nginx cap. | Align Nginx/Multer limits and move video uploads to streaming/presigned R2 URLs. |
| **M-03** | R2 bucket / KYC documents | KYC documents uploaded with public R2 URLs remain publicly reachable if the bucket is public. | Move KYC prefix to a private bucket with signed URLs; code alone cannot revoke already-public URLs. |
| **M-08** | `deploy/templates/nginx.conf` | Frontend Nginx template lacks HSTS & CSP headers. | Add HSTS and Report-Only CSP (allowing Razorpay, map tiles, Google Fonts, R2 CDN) in a separate Nginx PR. |
| **M-10** | Root clutter | `scratch/`, `backend/scratch.ts`, `fix_*.md`, `get_logs*.md`, `test_message.md`, `webhook*.md` are copied into every release. | Owner reviews and approves removal in a cleanup PR (not deleted here). |

---

## 4. Urgent Operator-Only Production Blockers (Cannot Be Fixed by Local Code)
1. **Set `MAINTENANCE_TOGGLE_TOKEN`** in `/opt/vegamart/shared/.env` and restart backend (Phase 0 #1).
2. **Rotate placeholder JWT secrets** (if `replace_me` / `change_me` appears) and **rotate all seeded account passwords** (Phase 0 #2–#3).
3. **Confirm Razorpay auto-capture** is enabled in the live Razorpay Dashboard (since F-17 now keeps `authorized`-only payments pending capture).
4. **Run the read-only reconciliation SQL** in `VEGAMART_021_REFUND_RECONCILIATION.md` against a backup/read replica.
5. **Do not click Disburse / Disburse-All** or enable `CRON_ENABLED` until this branch is staged, verified, and released.
6. **Enable `WS_ORDER_AUTH_REQUIRED=true` and `RIDER_TOKEN_ALLOW_LEGACY=false`** only after confirming active frontends/PWAs send WS tickets and v2 rider links (default off for safe rolling compatibility).
7. **Frontend Google OAuth `state` wiring:** Backend accepts & consumes single-use `state` when supplied (logging a warning for legacy callbacks). Complete frontend passing `state` from `/auth/google/url` before making `state` mandatory.

---

## 5. Staging Validation & Rollback Plan
1. **Staging validation (Razorpay TEST keys only):** full single-store & multi-store checkout, `ADVANCE`, `COD`, dynamic QR & payment-link capture/expiry, webhook replay, manual refund by UUID/VM/INV, partial/child/master refund, payout approval with real UTR, rider v2 link, WS ticket tracking, vendor personal storefront PWA.
2. **Production release (after approval):** fresh `sudo vegamart backup` + off-site copy -> low-traffic deploy -> verify `GET /api/v1/health`, login, one test order, webhook delivery, and error logs for 30 minutes.
3. **Rollback:** `sudo vegamart rollback` restores the previous release symlink immediately (does **not** undo the additive `checkout_sessions`/`refund_attempts` tables, committed financial transactions, or `.env` changes).
