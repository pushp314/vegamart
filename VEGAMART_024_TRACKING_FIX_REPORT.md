# VEGAMART-024 — Live Tracking, Self-Pickup Navigation & Routing Reliability Report

**Date:** 2026-12-27  
**Branch:** `main`  
**Baseline Commit:** `b1d7b18` (VEGAMART-024 core routing fixes committed on top of `9fd02ee` and `8f9b5ae`)  
**Status:** Local follow-up UI fixes implemented and verified (uncommitted edits on `orders.$orderId.track.tsx` and `OrderLiveTrackingMap.tsx`). **Not pushed, merged, or deployed in this turn.**

---

## 1. Confirmed Root Causes

1. **Overly strict polyline length filter dropped valid 2- and 3-point routes (`OrderLiveTrackingMap.tsx`)**
   - `hasDetailedBackendRoute` required `routePoints.length > 3` (previously line 333).
   - `fetchRoadRoute(...).then(...)` discarded any response unless `res.coordinates.length > 3` (previously line 381).
   - `activeRoadRoute` rejected `clientRoadRoute` unless `length > 3` (previously line 405).
   - JSX self-pickup `<Polyline>` guarded on `activeRoadRoute.length > 3` (previously line 1282), hiding valid short/straight road segments completely.

2. **Backend routing chain skipped free fallback providers & discarded valid rural detours (`backend/src/modules/tracking/route.provider.ts`, `location.controller.ts`)**
   - `RoutingService` tried only a single `primaryProvider` (`google`, `ors`, or `osrm`) and jumped directly to `DirectHaversineFallbackProvider` on failure/timeout (previously lines 275–309) without trying `OsrmRouteProvider` mirrors.
   - `OsrmRouteProvider` duplicated `this.baseUrl` when equal to `https://router.project-osrm.org`, had no retry on transient `429`/`5xx`, sent no `User-Agent` header, and had no short-TTL cache (previously lines 71–85).
   - Rigid detour rejection dropped any route with `straightDist < 2500 && routeDist > 1.8 * straightDist` (previously line 98), discarding real rural/river-crossing/railway-bridge detours.
   - `location.controller.ts` returned `{ coordinates, distanceKm, durationMinutes, provider }` without `routeType`, `isVerifiedRoad`, `isApproximate`, or `status` metadata (previously lines 224–229).
   - `tracking.service.ts` stripped `provider` when serializing `route` into the live snapshot (previously lines 706–713).

3. **Frontend routing client masked Haversine fallback as a real road (`gali-connect-main/src/lib/road-routing.ts`)**
   - Proxy handler accepted any `pData.coordinates.length >= 2` regardless of `pData.provider` (previously line 235), caching 2-point Haversine fallbacks for 30s and preventing client-side OSRM mirrors from running.
   - Same rigid `1.8x` detour rejection on `< 2.5 km` trips (previously line 260).
   - No `AbortSignal` cancellation support, risking stale async responses overwriting newer routes.
   - `api.get` did not accept `RequestInit` options (such as `signal`) (`gali-connect-main/src/lib/api.ts:327`).
   - Returned `null` on complete failure with no explicit approximate/unavailable status metadata.

4. **Self-pickup GPS lifecycle, participant-aware UI & map bounds control (`orders.$orderId.track.tsx`, `OrderLiveTrackingMap.tsx`)**
   - `orders.$orderId.track.tsx` stored only `{ lat, lng }` with no timestamp, accuracy, permission-denied, unavailable, or stale (`>45s`) state, and forced `lastUpdatedAt={null}`, `isLive={false}`, `isStale={false}` during self-pickup (previously lines 229–264, 1312–1314).
   - `inHouseRider` was passed unconditionally during self-pickup (previously line 1303).
   - `trackingData` `useEffect` omitted `remaining_meters` and `last_updated_at` from dependencies (previously lines 446–456).
   - WebSocket handler processed rider `location_update` payloads even when `isStorePickup` was true (previously line 507).
   - `OrderLiveTrackingMap.tsx` header always showed `"Awaiting GPS"` (since `validDriver` is null in self-pickup), `"Waiting for rider signal…"` when stale, bike chime toggle, speed/heading chip, and drew emerald delivery polylines underneath the blue self-pickup polyline.
   - `MapBoundsController` treated programmatic `fitBounds`/`setView` `zoomstart` events as manual user interaction (previously lines 129–133), prematurely locking out auto-fit before user interaction.
   - `autoFollow` panned only to `validDriver`, never to `customerLiveLocation` during self-pickup (previously lines 849–851).

5. **Visual layout check during Playwright testing**
   - Initial placement of the `"Road route unavailable"` banner at `top-3 left-3` inside the map canvas overlapped the Leaflet `+`/`-` zoom controls. Moved into a clean banner strip directly above the map canvas.

---

## 2. Changes Made

| File | Summary of Changes |
|---|---|
| `backend/src/modules/tracking/route.provider.ts` | Added additive `RouteResult` fields (`routeType`, `isVerifiedRoad`, `isApproximate`, `straightLineDistanceMeters`, `attemptedProviders`). Added waypoint validation, doorstep (`<45m`) helper, mirror URL deduplication, `User-Agent` header, 1 transient retry on `429`/`5xx` for primary OSRM mirror, relaxed detour threshold (up to `4.0x` on `<1.2 km`, retaining shortest plausible candidate up to `max(8km, 6x)` if all mirrors detour), multi-provider fallback chain (`google → ors → osrm → unavailable`), and bounded 30s TTL cache for verified road routes only. |
| `backend/src/controllers/location.controller.ts` | Added finite/range coordinate validation (`isFiniteCoord`). Returned additive `routeType`, `isVerifiedRoad`, `isApproximate`, `status`, `straightLineDistanceKm`, and `attemptedProviders`. Returns `coordinates: []` when `routeType === "unavailable"` so neither new clients nor legacy PWAs cache/draw a fake straight line as a real road. |
| `backend/src/modules/tracking/tracking.types.ts` | Added optional `routeType`, `isVerifiedRoad`, `isApproximate` to `DecodedRoadRoute` and `provider` + those fields to `LiveTrackingSnapshot.route`. |
| `backend/src/modules/tracking/tracking.service.ts` | Preserved `provider`, `routeType`, `isVerifiedRoad`, and `isApproximate` in cached `roadRoute` and snapshot `route` response (100% additive). |
| `gali-connect-main/src/lib/api.ts` | Allowed optional `options?: Omit<RequestInit, "method">` on `api.get<T>` (backward compatible) so callers can pass `AbortSignal`. |
| `gali-connect-main/src/lib/road-routing.ts` | Added additive `RoadRoute` metadata, `FetchRoadRouteOptions` (`signal`, `forceRefresh`), `clearRoadRouteCache()`, linked timeout+caller `AbortController`, finite coordinate validation, backend `provider`/`isVerifiedRoad` checks (ignoring Haversine fallbacks so OSRM mirrors run), deduplicated mirrors, relaxed rural detour handling matching backend, and explicit `routeType: "unavailable"` return with empty coordinates + approximate metrics (never cached). |
| `gali-connect-main/src/routes/orders.$orderId.track.tsx` | Added full customer GPS state (`accuracy`, `ts`, `status`: `idle\|locating\|active\|stale\|denied\|unavailable`, `error`), `visibilitychange` foreground re-fix, `>45s` stale detection, Refresh trigger wired to GPS + tracking query, fixed `trackingData` `useEffect` deps, ignored rider `location_update` WS messages during self-pickup (while keeping `order_status_update`), labeled direct distance explicitly as approx., suppressed `inHouseRider` on self-pickup, hid the `"Delivery Instructions for Rider"` card in self-pickup mode, updated OTP copy to `"Pickup Verification"` / `"Secure Pickup OTP"` for self-pickup, and passed truthful GPS/route props to `OrderLiveTrackingMap`. (`store.$vendorSlug.orders.$orderId.track.tsx` automatically inherits these fixes.) |
| `gali-connect-main/src/components/orders/OrderLiveTrackingMap.tsx` | Added additive `routeProvider`, `routeType`, `routeIsVerified`, `gpsStatus` props and `data-route-status`/`data-gps-status` attributes. Fixed `MapBoundsController` to distinguish programmatic `fitBounds`/`setView` from manual drag/zoom (`+/-` buttons, pinch, wheel). Accepted verified `>=2`-point road routes (removed `>3` gate). Added `AbortController`, monotonic request ID, `25m` jitter threshold, and Refresh route retry. Fixed `autoFollow` and `Recenter` for both customer (self-pickup) and rider (delivery). Separated self-pickup blue road route from emerald delivery polylines. Made header badge, title, timestamp, and accuracy truthful per participant; hid rider-only UI during self-pickup; added `flex-wrap` to header action buttons so `Recenter` never clips on `390px` mobile. Added clear `"Road route unavailable"` strip above map canvas (no overlap with zoom controls or markers) and preserved Walk/Drive Google Maps links. |
| `backend/tests/unit/vegamart024-routing.test.ts` | New 12-test Jest suite covering `OsrmRouteProvider`, `RoutingService` fallback chain/caching, and `location.controller` `getDirections`. |

*Note:* Previously committed in-house rider fixes at `9fd02ee` (`delivery.controller.ts`, `delivery.service.ts`, `delivery.service.test.ts`) were preserved intact and verified in the full regression suite.

---

## 3. Before vs. After Routing Behavior

| Scenario | Before | After |
|---|---|---|
| Verified 2- or 3-point road route | Silently dropped by `> 3` check; no polyline rendered | Accepted and rendered as verified road polyline |
| Backend returns `provider: "haversine"` | Frontend cached straight line for 30s as a road; OSRM mirrors skipped | Rejected as non-road; client falls through to OSRM mirrors (`routed-car`, `routed-bike`, `router.project-osrm.org`) |
| Primary backend provider (`google`/`ors`) fails or times out | Jumped directly to straight Haversine | Falls back across remaining road providers (`ors` → `osrm`) before reporting unavailable |
| Primary OSRM returns transient `503`/`429` | Failed immediately to next URL | Retries once (200 ms delay), then tries remaining deduplicated mirrors |
| Short rural/bridge detour (`~3.2x` on `<1.2 km`) | Discarded at `1.8x` threshold | Accepted as valid road; even extreme detours (`>4.0x`) keep shortest plausible road route |
| All routing providers fail | Either empty map or straight line disguised as road | No fake road line drawn; explicit `"Road route unavailable — showing approximate distance"` banner + Walk/Drive Google Maps links |
| Distance `< 45m` | Straight fallback without explicit type | Explicit `routeType: "doorstep"`, no external API calls |
| Self-pickup GPS active (no rider) | Showed `"Awaiting GPS"`, `isLive=false`, bike chime, and could show `"Waiting for rider signal…"` | Shows `"Self Pickup Navigation"`, `"GPS LIVE"`, timestamp + `±Xm` accuracy, hides rider-only UI |
| Self-pickup GPS denied / unavailable / stale | Silent failure / misleading `"Turn on device location"` | Distinct `GPS Denied`, `GPS Unavailable`, and `Signal Stale` states with actionable guidance |
| Manual zoom during repeated GPS updates | Programmatic `zoomstart` risked locking out auto-fit; updates could jitter bounds | Programmatic fits ignored by interaction lock; manual zoom/drag strictly preserved across repeated GPS shifts |
| Follow button on self-pickup | Only followed `validDriver` (no-op) | Follows `customerLiveLocation` in self-pickup, `validDriver` in delivery; disabled cleanly on manual drag |

---

## 4. Automated Test Results

| Test Suite / Check | Result | Evidence |
|---|---|---|
| Backend targeted tracking suites (`vegamart024-routing.test.ts`, `delivery.service.test.ts`, `tracking.algo.test.ts`, `tracking.service.test.ts`, `realtime.test.ts`) | **PASS** | 5/5 suites, 71/71 tests passed |
| Backend full Jest regression suite (`npx jest --runInBand --silent --detectOpenHandles`, no `--forceExit`) | **PASS** | 93/93 suites, 869/869 tests passed in 38.7 s |
| Frontend `road-routing.ts` unit tests (`test_road_routing.ts` compiled with `tsc` + mocked `@/lib/api` & `fetch`) | **PASS** | 8/8 passed (2-pt road, backend Haversine fallback to OSRM, 3.1x rural detour, all-fail unavailable not cached, `AbortSignal`, doorstep `<45m`, polyline snap, invalid coords) |
| Playwright E2E — Self-pickup 2-pt verified road route without rider | **PASS** | `blue_paths=2`, `gps_status=active`, screenshot visually inspected |
| Playwright E2E — Self-pickup hides rider chrome, rider instructions, and shows Pickup OTP | **PASS** | No `"Awaiting GPS"`, `"Waiting for rider signal"`, `"Chime On"`, `"Call Rider"`, `"Delivery Instructions for Rider"`, or `"Secure Delivery OTP"`; `"Secure Pickup OTP"` visible |
| Playwright E2E — GPS jitter `<25m` throttles duplicate `/locations/directions` calls | **PASS** | `directions_before=1`, `directions_after=1` across 3 jitter updates |
| Playwright E2E — Manual zoom preserved across repeated GPS updates (`+` twice, then 3 shifts `>30m`) | **PASS** | `scale_before=65536`, `scale_after=65536` |
| Playwright E2E — Follow mode pans map to customer in self-pickup and Recenter resets | **PASS** | `following=1`, `reset=1`, `panned=True` |
| Playwright E2E — Backend Haversine fallback triggers client OSRM mirror route | **PASS** | `blue_paths=2` |
| Playwright E2E — All providers failing shows unavailable banner without fake road line | **PASS** | `blue_paths=0`, banner visible above map (no zoom overlap — visually inspected), Walk & Drive links intact |
| Playwright E2E — GPS permission denied (`code: 1`) | **PASS** | `"GPS DENIED"` and `"LOCATION ACCESS BLOCKED"` rendered — visually inspected |
| Playwright E2E — GPS unavailable (`code: 2`) | **PASS** | `"GPS UNAVAILABLE"` rendered |
| Playwright E2E — GPS stale (`>45s` old timestamp) | **PASS** | `"SIGNAL STALE"` and `"LOCATION SIGNAL PAUSED"` rendered |
| Playwright E2E — Delivery order with rider + 2-pt verified backend route + rider instructions | **PASS** | `green_paths=1`, `"60 FPS LIVE"`, rider card, `"Delivery Instructions for Rider"`, `"Secure Delivery OTP"` rendered — visually inspected |
| Playwright E2E — Personal Store `/store/test-shop/orders/ord-self-1/track` on mobile `390×844` | **PASS** | `blue_paths=2`, `overflow=False`, post-splash screenshot visually inspected with wrapped header controls |
| Live physical Android device GPS/routing verification | **NOT TESTED** | No physical Android device attached |
| Live physical iOS Safari / PWA GPS/routing verification | **NOT TESTED** | No physical iOS device attached |
| Live production OSM/OSRM mirror reachability from VPS | **NOT TESTED** | VPS/network calls prohibited during local verification |

---

## 5. Production Compatibility & Build Validation

| Check | Result | Notes |
|---|---|---|
| `backend` `npx prisma validate` | **PASS** | Schema valid (no schema edits or migrations) |
| `backend` `npx tsc --noEmit -p tsconfig.build.json` | **PASS** | Zero errors |
| `backend` `npm run build` | **PASS** | Compiled cleanly |
| `gali-connect-main` `npx tsc --noEmit` | **PASS** | Zero errors |
| `gali-connect-main` `NITRO_PRESET=node-server npm run build` | **PASS** | Built `.output/server/index.mjs` cleanly |
| `node --check gali-connect-main/public/sw.js` | **PASS** | Valid syntax; untouched |
| `bash -n deploy/*.sh deploy/lib/*.sh` | **PASS** | Valid syntax; untouched |
| Existing auth, Google OAuth, payments, refunds, settlements, checkout, PWA | **PASS** (unmodified + full backend Jest 93/93) | Confirmed via `git diff --stat` (only 8 tracking/routing files + 1 new test file) |

---

## 6. Remaining Limitations

1. **Free public routing server availability:** Without a paid API key (`GOOGLE_DIRECTIONS_API_KEY` or `ORS_API_KEY`), routing depends on free public OSM/OSRM servers (`router.project-osrm.org`, `routing.openstreetmap.de`). Rate limits or temporary outages can still trigger the graceful `"Road route unavailable"` banner (with Walk/Drive Google Maps links always available).
2. **Straight-line fallback in self-pickup summary card:** The purple self-pickup card badge displays approximate direct distance (`~X m direct (approx.)`) computed from live GPS + store coordinates, while the map card displays verified road distance/ETA once routing succeeds.
3. **Unrelated UI note observed (intentionally left out of scope):**
   - `MapLayerToggle` (`z-[400]`) briefly appears above the fading initial launch splash screen during cold mobile loads.
4. **Physical device testing:** Browser-emulated geolocation and mocked routing responses passed, but real Android Chrome, Android installed PWA, iOS Safari, and iOS Home Screen PWA GPS behavior must be verified manually before/after release.

---

## 7. Manual Android & iOS Acceptance-Test Checklist

1. **Self-pickup with GPS allowed (Android Chrome & installed PWA, iOS Safari & Home Screen PWA):**
   - Open a self-pickup order track page (`/orders/<id>/track` and `/store/<slug>/orders/<id>/track`).
   - Grant location permission. Confirm badge switches from `LOCATING GPS…` to `GPS LIVE` with `±Xm` accuracy and a blue road route connects your blue dot to the store pin.
   - Verify no rider card, chime toggle, or `"Waiting for rider signal"` appears.
2. **Manual zoom, Follow, and Recenter:**
   - Pinch-zoom or tap `+` twice, walk ~30–50 m; confirm map does **not** snap back out.
   - Tap `Follow`, move; confirm map centers on your dot. Drag map; confirm `Follow` turns off. Tap `Recenter`; confirm both pins fit in view.
3. **Permission denied & recovery:**
   - Deny location permission; confirm `GPS DENIED` / `"Location Access Blocked"` message appears and Walk/Drive buttons remain usable.
   - Re-enable permission in browser/OS settings, tap `Refresh`; confirm route draws.
4. **Background/resume & stale handling:**
   - Background browser/PWA for >60 s, return to foreground; confirm fresh GPS fix is requested (and `SIGNAL STALE` appears briefly if signal is lost).
5. **Delivery order regression:**
   - Open an active `out_for_delivery` order (fleet or in-house shop rider). Confirm emerald route, rider card, Chime toggle, and live updates work smoothly.
6. **Personal storefront & mobile layout:**
   - Repeat step 1 inside an installed vendor Personal Store PWA; verify zero horizontal scroll and correct branding.

---

## 8. Deployment Risk, Infrastructure & Rollback

- **Infrastructure changes required:** **None**
- **Database migrations required:** **None**
- **Environment variable changes required:** **None**
- **Paid APIs / subscriptions / subdomains:** **None**
- **Deployment risk:** **Low.** All backend JSON additions (`routeType`, `isVerifiedRoad`, `isApproximate`, `status`, `straightLineDistanceKm`, `attemptedProviders`) are strictly additive. Returning `coordinates: []` on `unavailable` routes intentionally prevents older installed PWAs from caching straight-line Haversine segments and nudges them to try client-side OSRM mirrors.
- **Rollback instructions:**
  - Before merging: discard/revert local diff on `main`.
  - After deploying via `sudo vegamart update`: switch back to the previous release symlink in `/opt/vegamart/releases/` and reload PM2 (no database rollback needed since no schema or data changed).
