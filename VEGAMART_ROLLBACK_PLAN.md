# VegaMart Non-Destructive Rollback Plan (`VEGAMART-001` – `VEGAMART-008`)

> **Core Safety Principle:** All new database migrations (`20261223000000`–`20261223030000`) are strictly additive. Rolling back the application **does not** require dropping columns/tables, deleting `_prisma_migrations` history rows, or overwriting customer/order data with an older DB backup.

---

## 1. When to Roll Back vs. Forward-Fix

- **Roll back application release immediately** if critical routes (`/api/v1/health`, checkout, login, storefront rendering, PM2 boot) fail after deployment.
- **Never restore an older DB snapshot** during a routine application rollback—restoring a pre-deploy dump would permanently delete orders, payments, users, and custom categories created after the upgrade went live.
- Reserve full DB backup restore **only** for catastrophic hardware/storage corruption with explicit project owner approval.

---

## 2. Application Rollback Procedure (Zero Data Loss)

### Option A: `/opt/vegamart` Atomic Symlink Rollback (`sudo vegamart rollback`)
```bash
sudo vegamart rollback
```
This runs `deploy/rollback.sh`:
1. Switches `/opt/vegamart/current` symlink back to the previous release directory in `/opt/vegamart/releases/`.
2. Uses the previous release's existing `node_modules/.prisma/client` and built `dist/` / `.output/` bundles (additive DB columns remain harmlessly ignored).
3. Restarts PM2 cleanly and verifies health checks (`http://127.0.0.1:3000/` and `http://127.0.0.1:8080/api/v1/health`).

### Option B: Manual Git Checkout Rollback (Non-Symlink VPS Setup)
```bash
cd /path/to/vegamart

# Identify prior healthy commit SHA, then deploy it cleanly without touching database schema:
git checkout <PREVIOUS_HEALTHY_COMMIT_SHA>

cd backend
npm ci --no-audit --no-fund
npx prisma generate
npm run build
npm prune --omit=dev

cd ../gali-connect-main
npm ci --no-audit --no-fund
NITRO_PRESET=node-server npm run build

pm2 reload ecosystem.config.js --update-env || pm2 restart all --update-env
pm2 save
```

After rolling back code:
```bash
# Invalidate only catalog/vendor/category Redis keys (keep rate limits & sessions intact)
for p in "vendors:*" "vendor:*" "products:*" "product:*" "categories:*" "category:*"; do
  redis-cli -u "$REDIS_URL" --scan --pattern "$p" | xargs -r redis-cli -u "$REDIS_URL" del >/dev/null
done
```

---

## 3. Feature-Level Emergency Mitigation Without Code Rollback

- **Personal Storefront / Vendor PWA Issue:** Admin disables `personal_store_enabled` per affected vendor (or all enabled vendors) via `/admin/vendors` -> **Disable Personal Store**. All web traffic falls back immediately to ordinary marketplace vendor/product pages while database records remain intact.
- **Map Tile Provider Issue:** Toggle map tile configuration in UI / environment without altering orders or database state.

---

## 4. Service Worker Upgrade & Rollback Strategy (`public/sw.js`)

- Because `public/sw.js` enforces network-first navigation with separate cache namespaces (`vegamart-v6`, `vegamart-store-<slug>-v6`, `vegamart-store-icons-v6`) and Nginx serves `/sw.js` with `Cache-Control: no-cache, no-store, must-revalidate`:
  1. Reverting `public/sw.js` to a prior version automatically deletes `vegamart-v6` / mismatched caches inside `activate` (`caches.keys()` cleanup) as soon as returning browsers check `/sw.js`.
  2. If rolling back via manual file restore where an earlier `sw.js` had a different `CACHE_NAME`, bump `CACHE_NAME` string slightly (e.g. `vegamart-v5-rollback`) and rebuild `gali-connect-main` so browsers detect a byte change in `/sw.js`, trigger `install` -> `skipWaiting()` -> `activate`, and purge `vegamart-v6` caches on user navigation.
  3. Notice `sw.js` excludes `/api`, `/ws`, `manifest.webmanifest`, and auth/cart/checkout/order mutations, so live API calls are unaffected by cached HTML shells.

---

## 5. Compatibility With Data Created After Deployment

- Any `selected_image_id` on `OrderItem` / `CartItem` remains safely preserved in PostgreSQL even if the previous release code ignores that column; historical fallback images display cleanly.
- Any `vendor_custom_categories` rows and `VendorProfile.category_id` values remain intact in PostgreSQL; `VendorProfile.category` legacy text stays synchronized for backward compatibility with older code.
- Any `personal_store_enabled` flags remain persisted in PostgreSQL (`vendor_profiles`) without breaking older queries after `npx prisma generate` against the rolled-back schema.

---

## 6. Emergency Full Database Restore (Catastrophic Failure Only)

Use **only** if database corruption occurred and owner approved data-window loss up to the backup timestamp:
```bash
sudo vegamart restore /opt/vegamart/shared/backups/<verified-pre-deploy-backup>.sql.gz
```
