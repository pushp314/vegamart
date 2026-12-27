# VEGAMART-023 — Client & Physical Device Acceptance Checklist

**Branch:** `fix/vegamart-021-hardening` (local only — **not pushed, merged, or deployed**)  
**Automated Pre-Check Scope:** Headless Chromium (`1280×800`, `1400×900`, `390×844` mobile) against isolated local staging (`127.0.0.1`).  
**Important:** Automated headless tests **cannot** replace real Android/iOS PWA installation prompts, OS home-screen icons, real GPS permissions, Google OAuth app switching, or visual sign-off against original client reference screenshots.

---

## 1. Visual Reference Comparison (Owner Required)

- [ ] **VIS-01 — Category & Budget Filters:** Compare staging screenshots of Homepage, `/products`, `/search`, `/categories/:slug`, and `/store/:slug/` against the original client design reference (not present as baseline files inside the repository). Verify horizontal category image cards, active checkmark border, dropdown Price Range (`min`/`max` numeric inputs + ₹100 / ₹200 / ₹300 / ₹500 / ₹1000 presets), Sort dropdown, and clear-filter state.
- [ ] **VIS-02 — Product Card Consistency & Descriptions:** Confirm 1:1 square images across Home, Vendor Catalogue, Product Details, and Related Products (no cropping distortion or layout shift), plus multiline paragraph preservation in **About This Product**.
- [ ] **VIS-03 — Vendor Banner Carousel & Social Links:** Verify 0, 1, and multiple banners (3-second auto-slide, manual swipe, clean unmount). Confirm enabled social icons appear cleanly on both `/vendors/:id` and `/store/:slug/`, and disabled links remain hidden.
- [ ] **VIS-04 — Mobile Layout & Overflow:** Confirm no horizontal overflow, readable touch targets, and unobstructed bottom navigation on real `360px–430px` screens.

---

## 2. Physical Android & iOS PWA Installation Checklist (Zero-Cost Same-Origin Scopes)

**Expected Scopes (Verified via Manifest JSON on Local Staging):**
- Main VegaMart Marketplace PWA: `scope: "/app/"` (`id: "/"`)
- Personal Store A PWA: `scope: "/store/<slug-a>/"` (`id: "/store/<slug-a>/"`)
- Personal Store B PWA: `scope: "/store/<slug-b>/"` (`id: "/store/<slug-b>/"`)
- Service Worker: `vegamart-v10` (skips caching `/auth` callbacks, served `no-cache, no-store, must-revalidate`)

Test on **at least 2 Android phones** (including the client's device where the conflict originally occurred, plus Chrome) and **1 iPhone (Safari)**:

- [ ] **PWA-01 — Main VegaMart PWA Already Installed:** Install VegaMart from `https://<staging-domain>/app/`. Confirm it opens with VegaMart icon and name.
- [ ] **PWA-02 — Install Vendor A While VegaMart Is Installed:** Open `https://<staging-domain>/store/<slug-a>/` directly in **Google Chrome** (also test clicking **Download Store** from inside the installed VegaMart PWA). Confirm Chrome installs **Vendor A's own name and logo** (NOT VegaMart branding!) as a separate app launcher icon.
- [ ] **PWA-03 — Install Vendor B Simultaneously:** Repeat for `https://<staging-domain>/store/<slug-b>/`. Confirm **3 distinct icons** coexist on the home screen: VegaMart, Vendor A, and Vendor B.
- [ ] **PWA-04 — Strict Storefront Isolation Inside Installed Apps:**
  - Launch Vendor A → confirm only Vendor A's products, search results, custom categories, social links, and Vendor A's coupons appear (Vendor B's products/coupons never appear).
  - Confirm bottom/top navigation stays inside `/store/<slug-a>/` (no accidental redirect to VegaMart marketplace home).
  - Share/open a deep link (`https://<staging-domain>/store/<slug-a>/products/<id>`) and bare URL (`https://<staging-domain>/store/<slug-a>`, single redirect to `/store/<slug-a>/` with **no redirect loop**).
- [ ] **PWA-05 — iOS Safari Add to Home Screen:** Open `/store/<slug-a>/` in Safari → Share → Add to Home Screen. Confirm vendor logo, short name, and standalone launch work (note: iOS Safari does not fire `beforeinstallprompt`; manual Share instructions are expected behavior — do **not** promise an APK or one-tap native prompt on iOS).
- [ ] **PWA-06 — In-App Browser (WhatsApp / Instagram WebView):** Open a shared store link inside WhatsApp. Confirm **Download Store** shows accurate copy-link / Open in Chrome guidance (WebViews cannot install PWAs natively).
- [ ] **PWA-07 — Missing Logo Fallback:** Temporarily test an eligible vendor with no uploaded logo; confirm VegaMart branding is **not** silently substituted.
- [ ] **PWA-08 — Upgrade & Cached Client Transition:** With an older session open, deploy an update and reload. Confirm `sw.js` updates to `vegamart-v10`, login/checkout still work, and `/auth/callback` is never served stale from SW cache.
- [ ] **PWA-09 — Admin Disables Previously Installed Personal Store:** Toggle `Enable Personal Store` OFF in `/admin/vendors`, wait for refresh, then reopen the installed Vendor A icon. Confirm graceful disabled-store messaging and zero access to another vendor's catalog.

---

## 3. Real Google OAuth & Browser Session Checklist

- [ ] **OAUTH-01 — Existing Google User Login:** Sign in via Google on `/login` and `/store/<slug-a>/login` in Chrome. Verify return to intended storefront/role page and session persistence after refresh.
- [ ] **OAUTH-02 — New Google User Signup:** Sign up with a fresh Google test account; verify customer role creation and redirect.
- [ ] **OAUTH-03 — Cancel & Retry:** Click Google Sign-In, cancel at Google prompt (`access_denied`), return cleanly, then immediately retry Google Sign-In in the same tab (without full reload).
- [ ] **OAUTH-04 — Logout & Switch Account:** Log out, confirm protected routes reject old session, then sign in with a second Google account.
- [ ] **OAUTH-05 — PWA / Tab Context Caveat:** Note that `vegamart_oauth_state` lives in `sessionStorage`. If an Android WebView hands the OAuth callback to a *different* browser tab, users will see a safe `"Invalid or expired OAuth state"` message and should complete login in the same Chrome tab.

---

## 4. Real GPS, Maps & Delivery Checklist

- [ ] **GEO-01 — Physical GPS Permission Grant & Deny:** Allow GPS on mobile and confirm distance/radius circle matches vendor location; deny GPS and confirm graceful fallback without crash.
- [ ] **GEO-02 — Cross-Village / Different City Coverage:** Confirm a customer whose coordinates lie inside the vendor's km radius sees the vendor and can check out even when their saved address city/village/pincode differs from the vendor's city.
- [ ] **GEO-03 — Map Interaction:** Verify embedded maps default to requested appearance, center on the vendor, zoom controls (`+`/`-`) work, and page scroll / map panning behave as expected on touchscreens.
- [ ] **GEO-04 — Live Rider Tracking & Delivery OTP:** Assign a delivery on staging, open `/rider/<orderId>` on a mobile phone, send GPS updates (verifying `{ lat, lng }` updates map), test an **incorrect OTP** (must show error, NOT Delivered!), then verify correct OTP marks order Delivered.

---

## 5. Summary Status Table (Physical Device & Client Items)

| Finding ID | Previous status | Current status | Root cause | Files changed | Test performed | Actual test result | Remaining risk | Required owner action | Release blocker |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `PWA-DEVICE` | NOT VERIFIED | `NOT VERIFIED` | No physical Android/iOS devices available in local sandbox | `gali-connect-main/public/sw.js` (`vegamart-v10`, `/auth` excluded) | Local manifest JSON + Playwright render + trailing-slash redirect checks | Scopes verified (`/app/`, `/store/fresh-mart-a/`, `/store/tech-zone-b/`); zero redirect loops | Device-specific Chrome/WebView install quirk | Execute `PWA-01`–`PWA-09` on client phone + iPhone | YES |
| `OAUTH-LIVE` | NOT VERIFIED | `NOT VERIFIED` | No approved live Google test credentials/redirect URI in local sandbox | None in VEGAMART-023 (fixed in `ee25a7f`/`8321554`) | Local invalid-state HTTP check (`401`) + prior `vegamart021a` mocked suite (`5/5 PASS`) | Mocked suite & invalid state PASS; real Google redirect unexecuted | Live redirect mismatch or cross-tab WebView state drop | Execute `OAUTH-01`–`OAUTH-04` on staging | YES |
| `VIS-REF` | NOT VERIFIED | `NOT VERIFIED` | Original client screenshot baselines unavailable locally | None | Playwright screenshots captured (`01`–`17`) | Layouts rendered cleanly, zero overflow | Minor aesthetic delta vs client mockup | Owner compares screenshots against client reference | NO |
| `GPS-LIVE` | NOT VERIFIED | `NOT VERIFIED` | Headless Chromium lacks physical GPS/tiles | None | API radius boundary checks (`~9.5km` in, `~10.5km` out across village/city names) | All 5 geo API assertions PASS | Real mobile GPS accuracy / map tile rendering | Execute `GEO-01`–`GEO-04` on staging phone | NO |
