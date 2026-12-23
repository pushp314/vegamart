# VegaMart Production Deployment Runbook (`VEGAMART-001` – `VEGAMART-008`)

> **Important:** Do **not** deploy automatically without project owner approval. Keep existing `.env` secrets strictly out of Git commits and build logs.

---

## 1. Environment Variables Checklist

No **new** environment variables were introduced by `VEGAMART-001` – `VEGAMART-008`. Verify the following existing variables are configured in `/opt/vegamart/shared/.env` (or your server's `.env` files) prior to starting builds:

### Core & Domains
- `NODE_ENV=production`
- `APP_NAME=Vegamart`
- `APP_PORT=8080`
- `API_VERSION=v1`
- `VEGAMART_DOMAIN=<your-domain>`
- `APP_URL=https://api.<your-domain>`
- `CLIENT_URL=https://<your-domain>` *(used by CORS allowlist in `backend/src/middlewares/cors.ts`)*
- `VITE_API_BASE_URL=https://api.<your-domain>/api/v1`

### Database, Redis & Security
- `DATABASE_URL` *(production PostgreSQL connection URI)*
- `REDIS_URL` *(production Redis connection URI)*
- `JWT_ACCESS_SECRET` & `JWT_REFRESH_SECRET` *(min 32+ chars; note `JWT_ACCESS_SECRET` also signs `/rider/:orderId` HMAC capability tokens)*
- `COOKIE_SECURE=true`
- `COOKIE_SAME_SITE=lax`

### External Services
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `VITE_RAZORPAY_KEY_ID`
- `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL`
- `SMTP_*` & optional `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI`

---

## 2. Pre-Deployment Verification (Before Touching Production)

1. Confirm clean commit on release branch (exclude OS/scratch files such as `.DS_Store`, `backend/scratch.ts`).
2. Confirm all 4 new migration folders exist under `backend/prisma/migrations/`:
   - `20261223000000_add_vendor_category_fk`
   - `20261223010000_add_selected_product_image`
   - `20261223020000_add_vendor_custom_categories`
   - `20261223030000_add_personal_store_enabled`
3. Run a **staging deploy first** and complete **Section 5 (Staging Verification Checklist)** before scheduling the production window.

---

## 3. Production Backup Procedure

Always verify a fresh compressed backup **before** building/migrating:

```bash
# Option A (VegaMart CLI on /opt/vegamart VPS)
sudo vegamart backup
ls -lh /opt/vegamart/shared/backups/ | tail -n 5

# Option B (Manual pg_dump using production DATABASE_URL)
mkdir -p /opt/vegamart/shared/backups
pg_dump "${DATABASE_URL%%\?*}" | gzip > "/opt/vegamart/shared/backups/vegamart_$(date +%Y%m%d_%H%M%S).sql.gz"
gunzip -t /opt/vegamart/shared/backups/vegamart_*.sql.gz | tail -n 1
```

**Do NOT proceed if backup creation or `gunzip -t` verification fails.**

---

## 4. Zero-Interruption Production Deployment Sequence

> Note: Existing live processes remain online serving requests while new artifacts are installed and built.

### Option A: Automated Atomic Release (`deploy/deploy.sh` / `sudo vegamart update`)
Updated `deploy/deploy.sh` and `deploy/lib/postgres.sh` now:
- Install lockfile dependencies (`npm ci`), build backend & frontend (`NITRO_PRESET=node-server`),
- Require mandatory DB backup before migrating (aborting on failure),
- Run `npx prisma migrate deploy` and **skip `prisma:seed` on populated databases**,
- Prune backend devDependencies (`npm prune --omit=dev`),
- Atomically flip `/opt/vegamart/current` symlink, restart PM2, and selectively purge catalog Redis keys.

Run:
```bash
sudo vegamart update
```
Then run the optional category reconciliation report (read-only `--dry-run` first):
```bash
cd /opt/vegamart/current/backend
# If devDependencies were already pruned, install temporarily or run via build step / npx tsx:
npx tsx scripts/backfill-vendor-categories.ts --dry-run
```

### Option B: Manual VPS Deployment (Standard Git Directory + PM2)

```bash
# 1. Verify backup (Section 3 above)
# 2. Fetch release commit while existing PM2 processes continue serving traffic
cd /path/to/vegamart
git fetch origin main
git pull --ff-only origin main

# 3. Install & build Backend WITH devDependencies first (required for tsc, prisma, tsx),
#    apply additive migrations, run optional category backfill check, THEN prune devDependencies
cd /path/to/vegamart/backend
npm ci --no-audit --no-fund
npx prisma generate
npm run build
npx prisma migrate status
npx prisma migrate deploy
npx tsx scripts/backfill-vendor-categories.ts --dry-run
# Run non-dry-run only if unmatched safe mappings are confirmed:
# npx tsx scripts/backfill-vendor-categories.ts
npx prisma migrate status
npm prune --omit=dev

# 4. Install & build Frontend SSR Node runtime bundle (fallback handles npm 10 optional peerDep edge case)
cd /path/to/vegamart/gali-connect-main
npm ci --no-audit --no-fund || npm install --no-audit --no-fund
NITRO_PRESET=node-server npm run build

# 5. Update Nginx config ONLY to add /sw.js no-cache and .webmanifest headers inside existing SSL server block
#    (Do NOT overwrite Certbot SSL blocks!)
sudo nginx -t && sudo systemctl reload nginx

# 6. Reload / Restart PM2
pm2 reload ecosystem.config.js --update-env || pm2 restart all --update-env
pm2 save

# 7. Selectively clear stale catalog/category Redis keys (NEVER run FLUSHALL or FLUSHDB)
for p in "vendors:*" "vendor:*" "products:*" "product:*" "categories:*" "category:*"; do
  redis-cli -u "$REDIS_URL" --scan --pattern "$p" | xargs -r redis-cli -u "$REDIS_URL" del >/dev/null
done
```

### Required Nginx Snippet for Existing Production SSL Config
Ensure your live `/etc/nginx/sites-available/vegamart` HTTPS `server` block contains:

```nginx
    location = /sw.js {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        add_header Cache-Control "no-cache, no-store, must-revalidate" always;
        expires off;
    }

    location ~* \.webmanifest$ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        default_type application/manifest+json;
        add_header Cache-Control "no-store, max-age=0" always;
    }
```

---

## 5. Staging Verification Checklist (Required Before Live Production Sign-Off)

1. Verify `GET https://api.<staging-domain>/api/v1/health` and `/api/v1/health/all` return `200`.
2. Verify Nginx headers: `curl -I https://<staging-domain>/sw.js` shows `Cache-Control: no-cache, no-store, must-revalidate` and vendor `/store/<slug>/manifest.webmanifest` returns `Content-Type: application/manifest+json`.
3. Marketplace QA: select `All`, Fast Food, Mobile & Electronics, search query, verify 1:1 product image cards, 3s vendor banner carousel, multiline descriptions, satellite non-hijacking map, submit & view a vendor review.
4. Ordering QA (Marketplace + Activated Personal Storefront): select 2nd product image, select non-default variant unit, apply coupon, test COD + Razorpay sandbox FULL and ADVANCE payment checkout + payment cancel/retry/switch-to-COD, verify 2nd image persists in customer & vendor order views, test signed shop rider tracking link vs unauthenticated 401 rejection.
5. Custom Category QA: create/edit/upload image/assign/delete category as Vendor A, verify Vendor B receives `403`/`404`, verify Vendor A storefront carousel & product survival after category deletion.
6. Admin & PWA QA on **physical Android Chrome, Desktop Chrome, and iOS Safari**:
   - Enable Personal Storefront in `/admin/vendors` -> refresh page -> verify state persists.
   - Install **2 distinct enabled stores** as separate standalone PWAs -> launch each -> verify distinct logo/name/scope, isolated carts, login redirect retention, shared `/store/<slug>/products/<id>` links, and main VegaMart PWA integrity.
   - Disable 1 store -> verify browser direct visit redirects/falls back to marketplace while standalone installed PWA renders `"Store App Currently Unavailable"` with **zero marketplace redirect button**.

---

## 6. Post-Deployment Smoke Test Checklist (Production)

- [ ] `pm2 status` shows `vegamart-backend` and `vegamart-frontend` both `online` with zero restart loops.
- [ ] `curl -sf https://api.<domain>/api/v1/health` returns `200`.
- [ ] `curl -sf -I https://<domain>/sw.js` includes `Cache-Control: no-cache, no-store, must-revalidate`.
- [ ] Unauthenticated `GET https://api.<domain>/api/v1/delivery/order/11111111-1111-1111-1111-111111111111/tracking` returns `401`.
- [ ] Homepage `All` & category filter return live vendors/products with correct category badges.
- [ ] Admin `/admin/vendors` loads cleanly; disabled stores retain standard marketplace behavior (`personal_store_enabled = false` default).
- [ ] Run `npx tsx scripts/backfill-vendor-categories.ts --dry-run` and share unmatched/ambiguous summary with admin team for manual mapping.

---

## 7. Production Monitoring & Troubleshooting

- **PM2 & Logs:**
  - `pm2 logs vegamart-backend --lines 100` / `pm2 logs vegamart-frontend --lines 100` (check for `P20xx`, Razorpay webhook signature mismatches, CORS origin rejections, or R2 upload errors).
  - Application logs are also written to `backend/logs/` via Winston (`winston-daily-rotate-file`); `morgan` logs HTTP >=400 responses only without body/header token dumps.
- **Database & Redis Monitoring:**
  - Check `GET /api/v1/health/all` for DB + Redis + R2 + SMTP status.
  - Inspect WebSocket forwarding under `/api/v1` via browser DevTools Network -> `WS` (`101 Switching Protocols`).
  - If returning users see an older frontend chunk after deploy, verify `/sw.js` header is uncached (`vegamart-v6` automatically clears previous `vegamart-*` caches on activation).
