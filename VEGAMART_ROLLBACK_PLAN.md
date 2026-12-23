# VegaMart Non-Destructive Rollback Plan (`VEGAMART-001` – `VEGAMART-018` / `VEGAMART-FINAL`)

> **Core Safety Principle:** All new database migrations (`20261223000000`–`20261223040000`) are strictly additive (`ADD COLUMN IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`). Rolling back the application **does not** require dropping columns/tables, deleting `_prisma_migrations` history rows, or overwriting newer customer/order/vendor data with an older database dump.

---

## 1. When to Roll Back vs. Forward-Fix

- **Roll back the application release immediately** if critical health checks (`/api/v1/health`, `/`, login, checkout, product editing, PM2 boot) fail after deployment.
- **Never restore an old DB backup** during a routine application rollback—doing so would permanently erase orders, payments, users, custom categories, and social links created after deployment.
- Reserve full DB backup restoration **only** for catastrophic storage/data corruption with explicit project owner authorization.

---

## 2. Application Rollback Procedure (Zero Data Loss)

### Option A: `/opt/vegamart` Atomic Symlink Rollback (`sudo vegamart rollback`)
```bash
sudo vegamart rollback
```
Executes `deploy/rollback.sh`:
1. Switches `/opt/vegamart/current` symlink back to the previous release directory under `/opt/vegamart/releases/`.
2. Preserves the previous release's built `dist/`, `.output/`, and `node_modules/.prisma/client` (new additive DB columns/tables are harmlessly ignored).
3. Restarts PM2 cleanly and verifies health checks (`http://127.0.0.1:3000/` and `http://127.0.0.1:8080/api/v1/health`).

### Option B: Manual Git Checkout Rollback (Non-Symlink VPS Setup)
```bash
cd /path/to/vegamart
git checkout <PREVIOUS_HEALTHY_COMMIT_SHA>

cd backend
npm ci --no-audit --no-fund
npx prisma generate
npm run build
npm prune --omit=dev

cd ../gali-connect-main
npm ci --no-audit --no-fund || npm install --no-audit --no-fund
NITRO_PRESET=node-server npm run build

pm2 reload ecosystem.config.js --update-env || pm2 restart all --update-env
pm2 save
```

After rolling back code, selectively clear only catalog/vendor/category Redis keys (never `FLUSHALL` / `FLUSHDB`):
```bash
for p in "vendors:*" "vendor:*" "products:*" "product:*" "categories:*" "category:*"; do
  redis-cli -u "$REDIS_URL" --scan --pattern "$p" | xargs -r redis-cli -u "$REDIS_URL" del >/dev/null
done
```

---

## 3. Feature-Level Emergency Mitigation Without Code Rollback

- **Personal Storefront / Vendor PWA Issue:** Admin disables `personal_store_enabled` per affected vendor (or affected stores) via `/admin/vendors` -> **Disable Personal Store**. Web visits return to ordinary marketplace listings while installed vendor apps enter `"Store App Currently Unavailable"` with zero marketplace redirect and zero data loss.
- **Vendor Social Link Display Issue:** Vendor (or DB admin setting `is_active = false` cleanly) hides affected social link entries immediately without touching code or other store data.
- **Product Editing / Budget Filter Issue:** Both `/products` and `/vendors/:id` fall back cleanly when filter parameters are omitted; category/product relationships remain non-destructively intact in PostgreSQL.

---

## 4. Service Worker Upgrade & Rollback Strategy (`public/sw.js`)

- `public/sw.js` uses `CACHE_NAME = "vegamart-v8"` alongside separate `MAP_CACHE_NAME` and `STORE_ICON_CACHE`, and Nginx serves `/sw.js` with `Cache-Control: no-cache, no-store, must-revalidate`.
- If rolling back `public/sw.js`:
  1. Ensure the rolled-back `public/sw.js` carries a distinct `CACHE_NAME` (or bump e.g. `vegamart-v8-rollback`) so returning browsers detect a byte diff on `/sw.js`, fire `install` -> `skipWaiting()` -> `activate`, and purge `vegamart-v8` / store caches cleanly.
  2. Notice `sw.js` excludes `/api`, `/ws`, `manifest.webmanifest`, and auth/cart/checkout/order routes from caching, so live transactions remain unaffected.

---

## 5. Compatibility With Data Created After Deployment

- `vendor_social_links` table rows created after deploy remain intact and safely ignored by pre-VEGAMART-014 code.
- `selected_image_id` on `OrderItem` / `CartItem` stays safely persisted in PostgreSQL; older code falls back to default product images.
- `vendor_custom_categories` and `VendorProfile.category_id` remain non-destructive; `VendorProfile.category` string remains synchronized for backward compatibility.
- `personal_store_enabled` defaults to `false` and remains safely ignored if rolled back prior to VEGAMART-006.
- `VEGAMART-018` introduced **zero schema migrations**; rolling back application code leaves existing `latitude`, `longitude`, `delivery_radius_km`, and `vendor_daily_locations` records completely intact.

---

## 6. Emergency Full Database Restore (Catastrophic Failure Only)

Execute **only** after explicit owner authorization:
```bash
sudo vegamart restore /opt/vegamart/shared/backups/<verified-pre-deploy-backup>.sql.gz
```
