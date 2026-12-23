# VEGAMART-013 — Personal Store PWA Installation Repair Report

## 1. Root Causes Repaired

1. **Hidden Download CTA in Marketplace PWA & Unsupported/WebView Browsers (`gali-connect-main/src/routes/vendors.$vendorId.tsx`):**
   - Previously `showInstallShopButton` gated visibility on `!isStandalone && isInstallSupported`. When customers opened a vendor page inside the installed VegaMart marketplace PWA (`isStandalone === true`), inside in-app WebViews (WhatsApp/Instagram/Facebook), or on iOS non-Safari browsers (`CriOS`/`FxiOS`), the installation CTA vanished completely.
   - Repaired to keep the prominent **"Download Store"** CTA visible beside **Share Store** for every eligible vendor (`isPersonalStoreEligible && vendor.slug`) across normal browsers, the installed VegaMart marketplace PWA, and unsupported/WebView browsers—hiding it only when already running inside that vendor's own installed PWA (`installContext === "installed_vendor_pwa"`).

2. **Global Stale `beforeinstallprompt` Capture Across Manifests (`gali-connect-main/src/hooks/use-pwa-install.ts`):**
   - `beforeinstallprompt` previously stored a bare `deferredInstallPrompt` without tracking which `<link rel="manifest">` was active when captured. Navigating via SPA from VegaMart (`/` with `/manifest.webmanifest`) into a storefront (`/store/:slug/`) could trigger Chrome's marketplace install prompt under the wrong identity/manifest.
   - Repaired to bind each captured `beforeinstallprompt` event to its active `manifestHref`, observe `<head>` manifest changes via `MutationObserver`, ignore/discard prompts whose `manifestHref` does not match `expectedManifestHref`, and distinguish all 4 contexts: `browser`, `marketplace_pwa`, `installed_vendor_pwa`, and `webview_or_unsupported`.

3. **SPA Manifest Discovery Timing:**
   - Chromium evaluates `<link rel="manifest">` reliably on full document loads rather than client-side SPA transitions. Clicking **"Download Store"** from `/vendors/:vendorId` (or from an SPA-navigated storefront whose initial document load carried `/manifest.webmanifest`) now performs a full-page load to `/store/:slug/?install=1` when in a normal browser so the SSR HTML `<head>` delivers `<link rel="manifest" href="/store/:slug/manifest.webmanifest">` cleanly from byte 0.

4. **Global VegaMart Icons & Maskable Fallbacks (`backend/src/utils/vendor-manifest.ts`, `gali-connect-main/src/server.ts`, `gali-connect-main/public/sw.js`):**
   - `buildVendorManifest` previously emitted VegaMart `/icons/maskable-192.png` and `/icons/maskable-512.png`, and fell back to `/icons/icon-192.png` / `/icons/icon-512.png` when `logo_url` was null.
   - `server.ts` previously fetched any arbitrary `http(s)` `vendor.logo_url`, piped unresized raw assets, and fell back/redirected to `/icons/icon-*.png`.
   - `public/sw.js` also fell back to `/icons/icon-192.png` on cache miss for vendor logos.
   - Repaired:
     - `buildVendorManifest` now references only vendor-scoped PNG icons (`/store/${slug}/logo?size=192`, `512`, `192&purpose=maskable`, `512&purpose=maskable`).
     - Added [vendor-icon.service.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/src/services/vendor-icon.service.ts) and public `GET /api/v1/vendors/by-slug/:slug/icon?size=192|512&purpose=any|maskable`:
       - Validates vendor `APPROVED` status and `personal_store_enabled` (`404` otherwise).
       - Restricts logo asset reads to authorized storage origins (`R2_PUBLIC_URL`, configured R2 bucket URLs, optional `TRUSTED_ASSET_ORIGINS`, blocking loopback/private IPs and untrusted external hosts; uses direct R2 `GetObjectCommand` via [r2.client.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/src/storage/r2.client.ts) when matching an R2 key, or `redirect: "error"` HTTPS fetch on allowlisted origins).
       - Validates MIME types and binary magic bytes via `hasValidMagicBytes` (rejecting non-images such as SVGs/HTML).
       - Uses `sharp` to generate exact `192x192` and `512x512` PNGs, plus `maskable` icons padded to an inner `72%` safe zone on a `#ffffff` canvas.
       - Renders deterministic, distinct vendor-initial monogram PNGs when `logo_url` is null or rejected—never substituting VegaMart branding.
     - Updated [server.ts](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/server.ts) `/store/:slug/logo` to proxy to `/vendors/by-slug/:slug/icon` and return `404`/`503` on disabled/missing stores without VegaMart fallbacks.
     - Updated [VendorSettings.tsx](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/components/vendor/VendorSettings.tsx) to prompt vendors without a logo to upload one for Personal Store branding.
     - Updated [store.$vendorSlug.tsx](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/routes/store.$vendorSlug.tsx) with a post-hydration guard so deactivated installed vendor PWAs never flash or redirect to a marketplace link during SSR hydration.

---

### Files Changed / Added

#### Backend
- [env.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/src/config/env.ts) (`TRUSTED_ASSET_ORIGINS`)
- [r2.client.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/src/storage/r2.client.ts) (`downloadObject`)
- [vendor-manifest.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/src/utils/vendor-manifest.ts) (vendor-scoped 192/512/maskable PNG manifest entries)
- [vendor-icon.service.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/src/services/vendor-icon.service.ts) (icon generation, monogram fallback, trusted asset validation)
- [vendor.validators.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/src/validators/vendor.validators.ts) (`vendorIconQuerySchema`)
- [vendor.controller.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/src/controllers/vendor.controller.ts) (`getVendorIconBySlug`)
- [vendor.routes.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/src/routes/v1/vendor.routes.ts) (`GET /vendors/by-slug/:slug/icon`)
- [vendor-pwa-manifest.test.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/tests/unit/vendor-pwa-manifest.test.ts) & [vendor-icon.service.test.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/tests/unit/vendor-icon.service.test.ts)

#### Frontend
- [server.ts](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/server.ts)
- [sw.js](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/public/sw.js)
- [use-pwa-install.ts](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/hooks/use-pwa-install.ts)
- [InstallShopModal.tsx](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/components/marketplace/InstallShopModal.tsx)
- [vendors.$vendorId.tsx](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/routes/vendors.$vendorId.tsx)
- [store.$vendorSlug.tsx](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/routes/store.$vendorSlug.tsx)
- [VendorSettings.tsx](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/components/vendor/VendorSettings.tsx)

---

### Automated & Local Verification Results

- **Full Backend Test Suite (`npm test -- --silent`):** **79/79** suites, **775/775** tests passed (including `vendor-pwa-manifest.test.ts`, `vendor-icon.service.test.ts`, `personal-storefront-activation.test.ts`, `storefront-isolation.test.ts`).
- **Backend Typecheck & Build (`npm run typecheck && npm run build`):** Passed (exit code `0`).
- **Frontend Lint, Typecheck & Build:**
  - `npx eslint src/hooks/use-pwa-install.ts src/components/marketplace/InstallShopModal.tsx src/routes/store.$vendorSlug.tsx src/server.ts`: `0` errors, `0` warnings.
  - `npx tsc --noEmit && npm run build`: Passed (exit code `0`).
- **SSR Endpoint Handler Verification (`server.ts`):**
  - Verified `/store/spice-kitchen/logo?size=192&purpose=maskable` proxies cleanly to `/vendors/by-slug/spice-kitchen/icon` (`200 image/png`).
  - Verified `/store/disabled-shop/logo?size=192` returns `404` with no redirect to VegaMart icons.
  - Verified `/store/spice-kitchen/manifest.webmanifest` serves `application/manifest+json` with `Cache-Control: no-store, max-age=0`.
- **Production HTTPS Verification (Currently Live Infrastructure Before Deploying VEGAMART-013):**
  - `curl -sI https://vegamart.in/manifest.webmanifest` -> `HTTP/2 200`, `content-type: application/manifest+json`, `cache-control: no-store, max-age=0`.
  - `curl -sI https://vegamart.in/sw.js` -> `HTTP/2 200`, `content-type: text/javascript; charset=utf-8`, `cache-control: no-cache, no-store, must-revalidate`.

---

### Platform Limitations & Manual Physical-Device Checks Pending Deployment

The following end-to-end physical-device installation scenarios require live HTTPS deployment (`sudo vegamart update` on the VPS, not executed per release rules) and physical devices, so they **have not been executed on physical hardware yet**:
1. Installing two distinct activated vendor stores (`Vendor A` and `Vendor B`) simultaneously on a physical Android device via Chrome (WebAPK creation using distinct manifest `id` + `scope`, verifying separate launcher icons, short names, and standalone isolation).
2. Accessing **"Download Store"** from inside an already-installed VegaMart Android/iOS marketplace PWA -> tapping **"Open Store Install Page in Browser"** / copying the install link -> completing separate vendor app installation in Chrome / Safari.
3. Installing from iOS Safari via Share -> **Add to Home Screen**, and verifying that iOS Chrome/Firefox (`CriOS`/`FxiOS`) displays Safari-specific instructions (Apple iOS prohibits PWA Home Screen installation from non-Safari iOS browsers and WebViews, and neither iOS nor Android supports `beforeinstallprompt` on Safari or in-app WebViews).
4. Toggling a previously installed vendor store off in Admin Dashboard (`personal_store_enabled = false`) and verifying the installed app displays `"Store App Currently Unavailable"` cleanly with zero redirect into the general marketplace.
