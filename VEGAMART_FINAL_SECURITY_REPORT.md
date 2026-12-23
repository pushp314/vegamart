# VegaMart Final Security & Data Protection Report (`VEGAMART-FINAL`)

**Date:** 2026-12-23  
**Scope:** Application code changes (`VEGAMART-012` through `VEGAMART-018`), `public/sw.js`, `src/server.ts`, Prisma queries, authentication/RBAC, SSRF, XSS, tracked files, and production dependency audits.

---

## 1. Security Findings & Applied Fixes

| ID | Severity | Finding | Status | Fix / Verification |
|---|---|---|---|---|
| **SEC-01** | **Medium** | `isMulterError` in [error-handler.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/src/middlewares/error-handler.ts) used `code in ["LIMIT_FILE_SIZE", ...]`, checking array indices instead of values — causing Multer file limit errors to fall through to `500 Internal Server Error`. | **Fixed** | Replaced with `MULTER_ERROR_CODES = new Set([...])` and `.has(...)`. |
| **SEC-02** | **Medium** | [sw.js](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/public/sw.js) interpolated raw `slug` into offline fallback `href="${homeHref}"` and did not evict cached logos on `404`/`410` (disabled/removed store). | **Fixed** | Validated `slug` against `/^[a-zA-Z0-9_-]+$/` + `encodeURIComponent`, deleted `STORE_ICON_CACHE` entry on `404`/`410`, bumped `CACHE_NAME` to `vegamart-v8`. |
| **SEC-03** | **Low** | [server.ts](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/server.ts) called `decodeURIComponent()` on `/store/:slug/...` without catching `URIError`, returning `500` HTML error pages for malformed encodings. | **Fixed** | Added `safeDecodeURIComponent()` returning `400 Bad Request`. |
| **SEC-04** | **Verified Safe** | `$queryRawUnsafe` in `payout.service.ts:499` and `delivery.service.ts:2121`. | **Safe (Cleanup Note)** | Both use bound `$1` parameters strictly for `SELECT id FROM ... WHERE id = $1 FOR UPDATE` row locks. Recommend migrating to Prisma `$queryRaw` tagged templates during future refactoring. |
| **SEC-05** | **Verified Safe** | SSRF / SVG upload risk in `vendor-icon.service.ts`. | **Hardened** | Restricts logo fetches to configured R2 keys (`GetObjectCommand`) and HTTPS `TRUSTED_ASSET_ORIGINS`/`R2_PUBLIC_URL`, sets `redirect: "error"`, blocks private/loopback IP ranges, validates magic bytes (`png`/`jpeg`/`webp` only, rejects SVGs/HTML). |
| **SEC-06** | **Verified Safe** | XSS / unsafe schemes in `vendor-social-link.validators.ts` & `social-platforms.tsx`. | **Hardened** | Rejects `javascript:`, `data:`, `vbscript:`, `file:`, `blob:`, `about:`, and ASCII control chars on both backend (`422`) and frontend (`sanitizeSafeSocialHref`). |
| **SEC-07** | **Verified Safe** | Cross-vendor access / IDOR in custom categories, social links, products, storefront cart, radius updates. | **Enforced** | Verified `403`/`404` across `vegamart012`, `vegamart014`, `vegamart016`, and `vegamart018` real-DB test suites. |
| **SEC-08** | **Low / Hygiene** | `gali-connect-main/.env` and `gali-connect-main/.env.production` are tracked in Git. | **Tracked (No Backend Secrets)** | Audited variable names only: contain exclusively public `VITE_*` keys (`VITE_API_BASE_URL`, `VITE_APP_NAME`, `VITE_APP_ENV`, `VITE_RAZORPAY_KEY_ID`, `VITE_GOOGLE_MAPS_API_KEY`, `VITE_MAPBOX_TOKEN`, `VITE_ORS_API_KEY`, `VITE_MAP_TILE_URL`). Confirm provider HTTP referrer restrictions on map keys and avoid committing `.env` files going forward. |

---

## 2. Production Dependency Audit (`npm audit --omit=dev`)

No automated `--force` or major version upgrades were performed, per project stability policy.

- **Backend (`total: 26` — `2 critical`, `15 high`, `9 moderate`):**
  - *Critical:* `proxy-addr` (`1.1.0 - 2.0.7` — IP spoofing via IPv4-mapped IPv6 trust subnet), `cross-spawn` (`7.0.0 - 7.1.0` — Windows-only command injection).
  - *High:* `multer` (`<=2.4.0`), `ws` (`<=8.22.2`), `body-parser` (`<1.20.9`), `compression` (`<1.8.2`), `nodemailer` (`<=10.1.3`), `zod` (`<4.6.6`), `fast-uri`, `js-yaml`, `brace-expansion`, `deepmerge-ts`, `effect`, `exceljs`/`unzipper`, `prisma`/`@prisma/config`.
  - *Note:* `sharp@^0.35.6` introduced **0** advisories.
- **Frontend (`total: 15` — `7 critical`, `5 high`, `3 moderate`):**
  - *Critical:* `@tanstack/react-start` / `@tanstack/start-server-core` / `@tanstack/start-plugin-core` / `@tanstack/react-start-rsc` (unauthenticated reflected XSS in TanStack Start server-function responses), `seroval <= 1.6.9` (memory exhaustion / RegExp serialization), `vite 8.0.0 - 8.1.6` (Windows `launch-editor` issue).
  - *High:* `browserslist`, `js-yaml`, `nanoid`, `source-map-js`, `zod < 4.6.6`.

---

## 3. Remaining Risks & Pre-Production Recommendations

1. **Schedule a dedicated security patch sprint** (with full regression testing) to upgrade `@tanstack/react-start` + `seroval` (frontend SSR XSS fix) and `proxy-addr` / `multer` / `ws` / `body-parser` / `compression` / `nodemailer` (backend DoS/IP-spoofing fixes).
2. **Confirm `TRUST_PROXY` and Nginx `X-Forwarded-For` handling** on the VPS before upgrading `proxy-addr`.
3. **Avoid committing `.env` / `.env.production`** (even client-side `VITE_*` files) and confirm Razorpay/Maps dashboard key restrictions.
4. **Keep `personal_store_enabled = false` default** during deployment; activate selectively after staging verification.
5. **No new release-blocking security vulnerabilities were introduced** in VEGAMART-012 through VEGAMART-018 or VEGAMART-FINAL; upstream `@tanstack/react-start` / `proxy-addr` advisories should be assessed by the owner before public launch.
