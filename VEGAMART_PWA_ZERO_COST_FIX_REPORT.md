# VEGAMART-020 — Zero-Cost Cross-Device Vendor PWA Installation Fix Report

**Task:** `VEGAMART-020` — Fix Cross-Device Vendor Personal Store PWA Installation  
**Constraint:** Zero Additional Infrastructure Cost (no subdomains, no paid services, retain `vegamart.in`, existing backend, and PostgreSQL schema)  
**Target File Scope:** Frontend PWA & routing layer (`gali-connect-main`) — no backend schema migrations or Nginx changes required.

---

## 1. Verified Root Cause

Three interacting defects caused Vendor Personal Store installation to succeed selectively (e.g., on the developer's OnePlus Nord 6 in a clean browser tab) while failing on the client's Android device:

1. **Nested PWA Scope Collision (`/` vs `/store/<vendor-slug>/`):**
   - `gali-connect-main/public/manifest.webmanifest` previously declared `"start_url": "/"` and `"scope": "/"`.
   - Under Chrome / Android WebAPK rules, a marketplace PWA installed at scope `/` legally owns every nested path under `vegamart.in`, including `/store/<vendor-slug>/`. Once the marketplace PWA was installed (or active in Android Chrome's WebAPK registry), opening a `/store/<slug>/` link could launch inside the existing `/` WebAPK or suppress/conflict with nested `beforeinstallprompt` WebAPK minting depending on device Chromium/OEM behavior.
2. **False `"installed_vendor_pwa"` Context Classification (`use-pwa-install.ts`):**
   - `usePwaInstall` previously treated **any** standalone window (`display-mode: standalone`) positioned on `/store/<slug>/` (`standalone && isVendorStorefrontContext`) as `"installed_vendor_pwa"`.
   - Because `vendors.$vendorId.tsx` hides the **Download Store** CTA whenever `installContext === "installed_vendor_pwa"`, any user who opened Chrome/Marketplace PWA (scope `/`) and navigated into `/store/<slug>/` lost the **Download Store** CTA and `Open in Chrome` escape hatch altogether.
3. **Client Hydration Manifest Reset + Tight Prompt Timing (`pwa-head-sync.tsx`, `use-pwa-install.ts`, `InstallShopModal.tsx`):**
   - `PwaHeadSync` sits above `<AnimatedOutlet />` in `__root.tsx`; during initial client hydration before `StorefrontLayoutRoute` populated `session`, `<link rel="manifest">` briefly reset back to `/manifest.webmanifest`, discarding or mismatching Chromium's early manifest/installability evaluation.
   - Chromium devices that fire `beforeinstallprompt` asynchronously after hydration needed a longer settle window (`2500ms`), and browsers falling back to `Add to home screen → Create shortcut` lacked a clear explanation distinguishing Chrome's `Install app` WebAPK flow from a browser shortcut.

---

## 2. Device & Browser Context Distinction

`usePwaInstall` (`gali-connect-main/src/hooks/use-pwa-install.ts`) now separates runtime contexts explicitly via `LaunchRecord` (`sessionStorage` key `vegamart_pwa_launch_v1`), `localStorage` installed-store tracking (`vegamart_installed_stores_v1`), and `navigator.getInstalledRelatedApps()`:

| Detected Context | Condition | UI / Install Behavior |
|---|---|---|
| `installed_vendor_pwa` | Standalone launch **inside** `/store/<slug>/` (without `?install=1`) **and** verified via `vegamart_installed_stores_v1`, `?pwa=vendor`, or `getInstalledRelatedApps()` | Hides **Download Store** CTA (already running inside that vendor's installed app). |
| `marketplace_pwa` | Standalone launch originating at `/`, `/app/`, `/vendors/...`, `?install=1`, or unverified `/store/<slug>/` navigation | Keeps **Download Store** CTA visible; clicking opens `InstallShopModal` with `Open in Chrome` (`intent://...#Intent;scheme=http/https;package=com.android.chrome;...`) + **Copy Link** fallback. |
| `browser` | Standard browser tab with Chromium (`beforeinstallprompt` scoped strictly to `<link rel="manifest">` href), iOS Safari, macOS Safari, or Android non-Chrome browser | Direct native `prompt()` when Chromium `beforeinstallprompt` matches the vendor manifest; otherwise clean delayed check (`2500ms`) and tailored instructions (`Open in Chrome`, `Install app` vs `Create shortcut`, Safari `Share → Add to Home Screen`). |
| `webview_or_unsupported` | In-app WebView (`WhatsApp`, `Instagram`, `FBAN/FBAV`, `; wv)` WebView, iOS non-Safari `CriOS`/`FxiOS`, insecure non-HTTPS non-localhost context) | Keeps CTA visible; opens external Chrome / Safari guidance + working **Copy Link** fallback (including `document.execCommand("copy")` when `navigator.clipboard` is restricted). |

---

## 3. Before vs After Behavior

- **Before:**
  - Opening `/store/<slug>/` from the installed Vegamart PWA hid **Download Store** (`installed_vendor_pwa` false positive).
  - Marketplace scope `/` overlapped `/store/<slug>/`.
  - Early hydration could reset `<link rel="manifest">` to `/manifest.webmanifest`.
  - Tapping a fallback when Chromium hadn't fired `beforeinstallprompt` could confuse `Create shortcut` with real app installation.
- **After:**
  - Marketplace PWA operates cleanly under `scope: "/app/"` and `start_url: "/app/"` while preserving `"id": "/"`.
  - Vendor PWAs retain `id: "/store/<slug>/"`, `start_url: "/store/<slug>/"`, `scope: "/store/<slug>/"`.
  - Public browser URLs (`/`, `/products`, `/vendors`, `/cart`, `/orders`, `/login`, `/search`, `/vendor/*`, `/admin/*`, `/delivery/*`, `/store/<slug>/`) continue working normally with zero breaking URL changes.
  - Storefront SSR & client hydration keep `/store/<slug>/manifest.webmanifest` pinned continuously (`MutationObserver` verified zero reversions).
  - Clicking **Download Store** inside the marketplace PWA or unsupported WebView shows **Open in Chrome** (`intent://`) and **Copy Link** cleanly; inside Chrome with captured vendor-manifest `beforeinstallprompt`, it triggers the native OS install prompt directly with zero extra modals.

---

## 4. Modified Files

All modifications stay strictly inside `gali-connect-main/`:

1. `gali-connect-main/public/manifest.webmanifest` — Updated `start_url` and `scope` from `"/"` to `"/app/"` while preserving `"id": "/"`.
2. `gali-connect-main/src/router.tsx` — Added TanStack Router `rewrite: { input, output }` so `/app/` and `/app/<marketplace-route>` map transparently to marketplace routes without prefixing `/store`, `/vendor`, `/admin`, `/delivery`, `/api`, or non-marketplace paths (`/vendors` remains scoped inside `/app/vendors`).
3. `gali-connect-main/public/sw.js` — Bumped `CACHE_NAME` to `"vegamart-v9"`, normalized `/app` prefix in `isSensitivePathname`, and added `/app/` offline navigation fallback while keeping `/` service worker scope and customer storage untouched.
4. `gali-connect-main/src/components/system/pwa-head-sync.tsx` — Preserved SSR `/store/:slug/manifest.webmanifest` and store icons during hydration while `inStorefront && routeSlug && !session`.
5. `gali-connect-main/src/hooks/use-pwa-install.ts` — Added launch-session verification (`vegamart_pwa_launch_v1`), installed-store verification (`vegamart_installed_stores_v1` + `getInstalledRelatedApps()`), accurate `marketplace_pwa` vs `installed_vendor_pwa` separation, and `2500ms` Chromium prompt settle window.
6. `gali-connect-main/src/components/marketplace/InstallShopModal.tsx` — Added `execCommand("copy")` clipboard fallback, clearer wait wording, and explicit Chrome `⋮ → "Install app"` vs `"Create shortcut"` distinction.
7. `gali-connect-main/src/routes/vendors.$vendorId.tsx` — Handled `"dismissed"` toast feedback cleanly while preserving `showInstallShopButton` and `?install=1` auto-modal behavior.
8. `gali-connect-main/src/components/layout/bottom-nav.tsx` — Normalized `/app` prefix before active tab matching and hiding on `/checkout` or `/track` routes.
9. `gali-connect-main/src/components/system/install-app-banner.tsx` — Allowed the marketplace banner on `"/"`, `"/app"`, and `"/app/"`.
10. `gali-connect-main/src/routes/products.tsx` — Normalized `/app` prefix before evaluating `pathname !== "/products" && pathname.startsWith("/products/")`.
11. `gali-connect-main/src/routes/login.tsx` — Preserved `/app/` scope in `setPendingAuthRedirect` when initiating Google OAuth from `/app/login`.

---

## 5. Manifest & Scope Architecture (Zero Additional Cost)

| Surface | Manifest Endpoint | `id` | `start_url` | `scope` |
|---|---|---|---|---|
| VegaMart Marketplace PWA | `/manifest.webmanifest` | `"/"` | `"/app/"` | `"/app/"` |
| Vendor Personal Store PWA | `/store/<slug>/manifest.webmanifest` | `"/store/<slug>/"` | `"/store/<slug>/"` | `"/store/<slug>/"` |

**Zero-cost compliance:**
- Domain stays `vegamart.in` (single SSL cert, single Nginx server block, single Nitro server `:3000`, single Express API `:8080`, single PostgreSQL DB).
- Service worker stays registered at `/` (`public/sw.js`).
- Backend manifest unit tests (`backend/tests/unit/vendor-pwa-manifest.test.ts` and `backend/tests/integration/release-e2e.test.ts`) required zero changes and remain green.

---

## 6. Legacy Compatibility & Storage Safety

- Keeping `"id": "/"` on `/manifest.webmanifest` retains existing Marketplace PWA installations on users' devices without spawning duplicate VegaMart icons; updated devices receive `scope: "/app/"` and `start_url: "/app/"` on manifest refresh.
- Existing customers visiting `https://vegamart.in/`, `https://vegamart.in/products`, or `https://vegamart.in/vendors/<id>` directly continue using unprefixed URLs seamlessly.
- `sw.js` bumps CacheStorage (`vegamart-v9`) and purges older static caches safely without clearing `localStorage`, `sessionStorage`, or `IndexedDB` (preserving carts, addresses, and auth sessions).

---

## 7. Automated Verification Results & Physical-Device Testing Status

### Verified in Local Automated Environment (Playwright Chromium + `gali_connect_test` + Nitro SSR + Express Backend)

| Check | Result | Observed Evidence |
|---|---|---|
| Marketplace manifest scopes (`GET /manifest.webmanifest`) | **PASS** | `HTTP 200`, `id="/"`, `start_url="/app/"`, `scope="/app/"` |
| Vendor manifest & dynamic PNG icon (`/store/<slug>/manifest.webmanifest` & `/store/<slug>/logo?size=192&purpose=any`) | **PASS** | `HTTP 200`, `id/start_url/scope="/store/<slug>/"`, PNG `HTTP 200` |
| SSR initial HTML manifest purity (`GET /store/<slug>/`) | **PASS** | `<link rel="manifest" href="/store/<slug>/manifest.webmanifest"/>` present; zero `/manifest.webmanifest` tag |
| Public `/` and scoped `/app/` SSR status | **PASS** | `HTTP 200` on `/`, `/app/`, `/app/products` |
| Router rewrite link scoping (`/` vs `/app/`) | **PASS** | `/` links stay unprefixed; `/app/` marketplace links resolve under `/app/...` without prefixing `/store/...` |
| Storefront hydration manifest stability (`MutationObserver`) | **PASS** | Zero reversions to `/manifest.webmanifest` across mount & hydration |
| Simulated `standalone` Marketplace PWA navigating to vendor & storefront | **PASS** | `launch_rec={"mode":"marketplace","slug":null}`, **Download Store** visible on `/vendors/:id` and `/store/:slug/`, modal offers working `Open in Chrome` `intent://` URL |
| Native Chromium `beforeinstallprompt` direct install | **PASS** | `prompt()` invoked directly (`1` call), `InstallShopModal` suppressed |
| `?install=1` fallback modal & guidance | **PASS** | Remains on `/store/<slug>/?install=1`, Copy Link visible, displays `Install app` vs `Create shortcut` guidance |
| Multi-vendor isolation (`Alpha` vs `Beta`) | **PASS** | Separate vendor manifests & isolated product catalogs verified |
| Disjoint scopes + full `/app/` navigation across `/app/`, `/app/products`, `/app/vendors`, `/app/search`, `/app/cart`, `/app/login` | **PASS** | All routes stay under `/app/`; `/store/<alpha>/` and `/store/<beta>/` are disjoint from `/app/` and each other |
| Legacy public URL compatibility & disabled storefront manifest (`404`) | **PASS** | `/products` stays unprefixed cleanly; disabled personal store returns `HTTP 404` on `/store/<slug>/manifest.webmanifest` |

### Pending Physical-Device Verification (Not Executed Here)

Headless Chromium cannot run real Android WebAPK / Chrome Play Services APK minting or physical iOS Safari `Add to Home Screen`. The following checks remain **pending manual verification on physical hardware after deployment**:

1. **Client Android phone** (where WebAPK previously failed / opened VegaMart instead):
   - Uninstall any previously installed Vegamart shortcut/WebAPK if needed, refresh `vegamart.in` so SW updates to `vegamart-v9`, open a store in Chrome, tap **Download Store**, and confirm OS installs `<Shop Name>` with the vendor logo icon.
   - Install a second vendor store and confirm both appear as independent icons launching into their own `/store/<slug>/` scope.
2. **Developer OnePlus Nord 6**: Regression check confirming native install still succeeds directly.
3. **iOS Safari**: Verify `Share → Add to Home Screen` launches `/store/<slug>/` standalone cleanly.

---

## 8. Build, Typecheck & Regression Suite Results

Executed after all code edits:

- **Frontend syntax, typecheck & production Nitro build** (`gali-connect-main`):
  - `node --check public/sw.js` — **PASS**
  - `npx tsc --noEmit` — **PASS**
  - `NITRO_PRESET=node-server npm run build` — **PASS** (exit code `0`)
- **Backend typecheck, build & full Jest suite** (`backend`, isolated against `gali_connect_test`):
  - `npm run typecheck` — **PASS**
  - `npm run build` — **PASS**
  - `npm test -- --runInBand --silent` — **PASS** (`83 passed, 83 total` suites; `798 passed, 798 total` tests)
- **End-to-end Playwright + SSR verification** (`verify_pwa_fix.py`, isolated `gali_connect_test` fixtures cleaned up afterward):
  - **PASS** (`12/12` automated checks passed)

---

## 9. Remaining Browser / Platform Limitations

- **Chrome `"Create shortcut"` fallback:** On Android devices without Google Play Services WebAPK minting or inside certain OEM browsers/profiles, Chrome's menu only offers `Create shortcut` rather than `Install app`. A created shortcut opens as a browser tab instead of a standalone WebAPK — this is a browser/OS capability limit, and `InstallShopModal` now clarifies this honestly.
- **In-app WebViews (WhatsApp, Instagram, etc.):** In-app browsers block PWA installation entirely; users must tap **Open in Chrome** (Android) or **Copy Link → Safari** (iOS).
- **Existing Marketplace PWA cached on client phone:** If the client previously installed the old VegaMart PWA while `scope` was `"/"`, Android Play Services/Chrome only updates the WebAPK scope after the user visits the Marketplace PWA once online so Chrome fetches the updated `/manifest.webmanifest` (or reinstalls the old Vegamart icon).

---

## 10. Production Deployment & Rollback Steps

**Note:** Changes are ready in the local working tree; nothing was committed, pushed, or deployed automatically.

### Nginx Check
Existing `/etc/nginx/sites-available/vegamart` already proxies `/sw.js`, `*.webmanifest`, and all paths (`/`, `/app/*`, `/store/*`) to `http://127.0.0.1:3000`. **No Nginx edits are needed.**

### Deployment Steps (when ready)
1. Review & commit changes on `main` locally, then push to GitHub.
2. On VPS:
   ```bash
   sudo vegamart backup && sudo vegamart update
   ```
   (`vegamart update` rebuilds the frontend cleanly with production `VITE_API_BASE_URL` and restarts services; there are no new Prisma migrations.)
3. Verify live headers & manifests post-deploy:
   ```bash
   curl -s https://vegamart.in/manifest.webmanifest | head -n 10
   curl -I https://vegamart.in/sw.js
   ```
4. Verify `/store/<eligible-vendor-slug>/manifest.webmanifest` returns `HTTP 200` with `id/start_url/scope` set to `/store/<eligible-vendor-slug>/`.

### Rollback Plan
Because no database schema or data migrations were introduced, rollback is an instant code/release revert (`sudo vegamart rollback` or `git revert <commit>` + `sudo vegamart update`) with zero risk to database records.
