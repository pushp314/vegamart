# VegaMart Production Deployment Runbook (`VEGAMART-001` – `VEGAMART-018` / `VEGAMART-FINAL`)

> **Important:** Do **not** deploy automatically without explicit project owner approval after staging verification. Never commit `.env` secrets or paste credentials into logs.

---

## 1. Environment Variables Checklist

Verify the following variables in `/opt/vegamart/shared/.env` (or staging `.env`) prior to starting builds:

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
- `DATABASE_URL` *(PostgreSQL 15+ connection URI)*
- `REDIS_URL` *(Redis 6+ connection URI)*
- `JWT_ACCESS_SECRET` & `JWT_REFRESH_SECRET` *(min 32+ chars; `JWT_ACCESS_SECRET` also signs `/rider/:orderId` HMAC capability tokens)*
- `COOKIE_SECURE=true`
- `COOKIE_SAME_SITE=lax`

### Storage, Payments & Integrations
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `VITE_RAZORPAY_KEY_ID`
- `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL`
- `TRUSTED_ASSET_ORIGINS` *(optional comma-separated additional HTTPS origins permitted by `vendor-icon.service.ts`; configured `R2_PUBLIC_URL` & R2 bucket URLs are automatically trusted)*
- `SMTP_*` & optional `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI`

---

## 2. Pre-Deployment Verification (Before Touching Production)

1. Ensure clean release commit on `main` (exclude scratch/OS artifacts such as `.DS_Store` and `backend/scratch.ts`).
2. Confirm all 5 new release migration folders (35 total migrations) exist in `backend/prisma/migrations/`:
   - `20261223000000_add_vendor_category_fk`
   - `20261223010000_add_selected_product_image`
   - `20261223020000_add_vendor_custom_categories`
   - `20261223030000_add_personal_store_enabled`
   - `20261223040000_add_vendor_social_links`
3. Deploy first to a **staging release / host**, complete **Section 5 (Staging Verification Checklist)**, and obtain client approval before scheduling production deployment.
4. Keep `personal_store_enabled=false` as default—do **not** bulk-enable personal storefronts for all vendors during deployment.

---

## 3. Production Backup Procedure

Always create and verify a fresh compressed backup **before** deploying or running migrations:

```bash
# Option A (VegaMart CLI on /opt/vegamart VPS)
sudo vegamart backup
ls -lh /opt/vegamart/shared/backups/ | tail -n 5

# Option B (Manual pg_dump using production DATABASE_URL)
mkdir -p /opt/vegamart/shared/backups
pg_dump "${DATABASE_URL%%\?*}" | gzip > "/opt/vegamart/shared/backups/vegamart_$(date +%Y%m%d_%H%M%S).sql.gz"
gunzip -t /opt/vegamart/shared/backups/vegamart_*.sql.gz | tail -n 1
```

**Abort deployment immediately if backup creation or `gunzip -t` verification fails.**

---

## 4. Zero-Interruption Deployment Sequence (Staging & Production)

### Option A: Automated Atomic Release (`deploy/deploy.sh` / `sudo vegamart update`)
`deploy/deploy.sh` and `deploy/lib/postgres.sh`:
- Install backend lockfile devDependencies (`npm ci`, required for `tsc`, `prisma`, and `tsx`), generate Prisma Client, and compile TypeScript (`dist/`).
- Install frontend dependencies (`npm ci || npm install`, handling npm 10 optional peerDep edge cases) and build Nitro Node SSR bundle (`NITRO_PRESET=node-server`).
- Require mandatory DB backup before running `npx prisma migrate deploy` (skipping `prisma:seed` on populated databases).
- Prune backend devDependencies (`npm prune --omit=dev`).
- Atomically switch `/opt/vegamart/current`, preserve existing Certbot SSL Nginx config (`deploy/lib/nginx.sh`), reload/restart PM2, and selectively purge only catalog Redis keys.

```bash
# Staging / Production atomic update
sudo vegamart backup
sudo vegamart update
```

*(Note: Because `deploy/deploy.sh` prunes `tsx` after migrations complete, run optional read-only category reconciliation scripts from a pre-prune release checkout or temporary `npx tsx` shell against a replica/read connection rather than mutating production automatically.)*

### Option B: Manual VPS Deployment (Standard Git + PM2)

```bash
# 1. Verify backup (Section 3)
# 2. Fetch release commit while existing PM2 processes remain online
cd /path/to/vegamart
git fetch origin main
git pull --ff-only origin main

# 3. Install & build Backend WITH devDependencies first (sharp compiles/unpacks native binary, prisma & tsc run),
#    run migrations & optional read-only category audit scripts, THEN prune devDependencies
cd /path/to/vegamart/backend
npm ci --no-audit --no-fund
npx prisma generate
npm run build
npx prisma migrate status
npx prisma migrate deploy
npx tsx scripts/backfill-vendor-categories.ts --dry-run
npx tsx scripts/reconcile-product-categories.ts
npx prisma migrate status
npm prune --omit=dev

# 4. Install & build Frontend SSR Node runtime bundle
cd /path/to/vegamart/gali-connect-main
npm ci --no-audit --no-fund || npm install --no-audit --no-fund
NITRO_PRESET=node-server npm run build

# 5. Ensure Nginx HTTPS block includes /sw.js & .webmanifest headers (do NOT overwrite Certbot SSL blocks!)
sudo nginx -t && sudo systemctl reload nginx

# 6. Reload / Restart PM2
pm2 reload ecosystem.config.js --update-env || pm2 restart all --update-env
pm2 save

# 7. Selectively clear stale catalog/vendor/category Redis keys (NEVER run FLUSHALL or FLUSHDB)
for p in "vendors:*" "vendor:*" "products:*" "product:*" "categories:*" "category:*"; do
  redis-cli -u "$REDIS_URL" --scan --pattern "$p" | xargs -r redis-cli -u "$REDIS_URL" del >/dev/null
done
```

### Required Nginx Directives Inside Existing SSL Server Block
Ensure `/etc/nginx/sites-available/vegamart` HTTPS `server_name <domain>` block includes:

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

## 5. Staging Verification Checklist (Required Before Production Sign-Off)

1. Verify `GET https://api.<staging-domain>/api/v1/health` and `/api/v1/health/all` return `200`.
2. Verify Nginx PWA headers:
   - `curl -sI https://<staging-domain>/sw.js` shows `Cache-Control: no-cache, no-store, must-revalidate`.
   - `curl -sI https://<staging-domain>/store/<enabled-slug>/manifest.webmanifest` returns `Content-Type: application/manifest+json` and `Cache-Control: no-store, max-age=0`.
   - `curl -sI "https://<staging-domain>/store/<enabled-slug>/logo?size=192&purpose=maskable"` returns `200` with `Content-Type: image/png` (and `404` when disabled).
3. **Products & Editing (`VEGAMART-012`):** Create/edit product via `/vendor/products`, swap marketplace category & custom category (`null` removal included), verify stock/variants update cleanly and product detail reflects changes.
4. **Social Media (`VEGAMART-014`):** Manage links at `/vendor/social-media` (add, edit, reorder, toggle visibility, delete), verify enabled icons display on both `/vendors/<id>` and `/store/<slug>/`, verify hidden links stay hidden, and verify `javascript:` URLs are rejected.
5. **Category & Budget Filtering (`VEGAMART-015`):** Test `VisualCategoryFilter`, `BudgetFilter` (`₹100`–`₹1000` + custom max), `ActiveFilterSummary`, pagination, search combinations, and fallback store categories across homepage, `/products`, `/categories/all`, and `/vendors/<id>` / `/store/<slug>/`.
6. **Personal Store PWA on Physical Devices (`VEGAMART-013`):**
   - Enable Personal Store in `/admin/vendors` -> verify `"Download Store"` CTA appears in normal browser, inside the installed VegaMart marketplace PWA, and in iOS/in-app WebView.
   - Install **2 distinct enabled stores** on physical Android Chrome & test iOS Safari Add to Home Screen -> verify each installed app launches with its own logo, app name, and `/store/<slug>/` scope without marketplace navigation.
   - Disable 1 store in `/admin/vendors` -> verify installed app shows `"Store App Currently Unavailable"` with zero marketplace redirect.
7. **Shopping & Payments:** Test variant + 2nd product image selection -> cart -> quantity update -> checkout preview -> COD + Razorpay sandbox FULL/ADVANCE checkout -> order history -> rider tracking auth (`401` without token, `200` with signed token).
8. **Geographical Radius Coverage (`VEGAMART-018`):** Using a test vendor with a `5 km` radius, verify customer pins at `1 km` (same city), `3 km` (neighboring village), `4.9 km` (different pincode), and `5.0 km` discover the store & pass checkout preview; verify `5.1 km` (same city) and `6 km` are excluded from discovery and blocked for delivery (Self Pickup still allowed); confirm `GET /api/v1/locations/nearby-places` returns informational results safely.

---

## 6. Post-Deployment Smoke Test Checklist (Production)

- [ ] `pm2 status` shows `vegamart-backend` and `vegamart-frontend` `online` with zero restart loops.
- [ ] `curl -sf https://api.<domain>/api/v1/health` returns `200`.
- [ ] `curl -sfI https://<domain>/sw.js` returns `Cache-Control: no-cache, no-store, must-revalidate`.
- [ ] `curl -sfI https://<domain>/manifest.webmanifest` returns `Content-Type: application/manifest+json`.
- [ ] Unauthenticated `GET https://api.<domain>/api/v1/delivery/order/11111111-1111-1111-1111-111111111111/tracking` returns `401`.
- [ ] Product editing (with and without `vendor_custom_category_id`), social links public read, and category/budget filters respond with `200`.
- [ ] Admin `/admin/vendors` preserves `personal_store_enabled = false` for non-activated vendors.

---

## 7. Production Monitoring & Troubleshooting

- **PM2 Logs:** `pm2 logs vegamart-backend --lines 100` / `pm2 logs vegamart-frontend --lines 100` (monitor for Prisma errors, sharp image fallback warnings, SSRF blocks on unauthorized logo URLs, or Razorpay webhook failures).
- **Database & Cache Health:** Check `GET /api/v1/health/all` and WebSocket `101 Switching Protocols` under `/api/v1`.
- **Service Worker Cache Refresh:** Current release bumps SW cache version to `vegamart-v8`, automatically purging older `vegamart-*` caches on client `activate` and evicting `404`/`410` disabled store icons from `STORE_ICON_CACHE`.
