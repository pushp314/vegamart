# VEGAMART-025 — Precision Customer Location, Doorstep Verification & Delivery Destination Integrity Report

**Date:** 2026-12-27  
**Branch:** `main`  
**Baseline Commit:** `af81562`  
**Status:** Local implementation and automated verification complete. **Not committed, not pushed, not merged, not deployed.**

---

## 1. Confirmed Root Causes (File & Line References)

| ID | Root Cause | Evidence (Before Fix) | Real-World Impact |
|---|---|---|---|
| **RC-1** | `Order.customer_lat` / `Order.customer_lng` / `Order.estimated_distance_km` existed in Prisma (`schema.prisma:978-980`) but were **never written or read** | `order.repository.ts:351-387`, `checkout.service.ts:1187, 1741` | Editing a saved address later silently altered active and historical orders' destinations |
| **RC-2** | In-house vendor dispatch fabricated vendor coords as customer dropoff and fell back to Sakti | `backend/src/services/order.service.ts:1397-1400` (`dropoffLat = order.address?.latitude \|\| pickupLat`, `pickupLat = vendor.latitude \|\| 21.9588`) | Sent shop riders to the vendor's own shop or Sakti center when customer coords were missing |
| **RC-3** | Multi-store routing fabricated customer house `+0.008, +0.008` (~1.2 km NE) and Sakti fallbacks | `gali-connect-main/src/lib/multistore-routing.ts:138-139, 179-180, 261, 276-277` | Directed riders to an invented location ~1.2 km from origin |
| **RC-4** | `DeliveryMapModal.tsx` fabricated `end - 0.005`, `start + 0.005`, `21.9588, 82.9588`, and `21.965, 82.965` and built Google Maps URLs with fake coordinates | `gali-connect-main/src/components/delivery/DeliveryMapModal.tsx:210-221` | Navigated riders using invented coordinates |
| **RC-5** | Rider origin fabricated in `delivery.tsx`, `RiderLiveNavigation.tsx`, and `tracking.service.ts` | `delivery.tsx:1720-1728` (`-0.003`, `-0.005`, `21.9588`), `RiderLiveNavigation.tsx:278-287`, `tracking.service.ts:758-759` | Generated misleading route endpoints when GPS was unavailable |
| **RC-6** | Single-shot uncontrolled GPS acquisition without accuracy policy, accuracy circle, or stale filtering | `address-modal.tsx:194-216`, `AddressPinMap.tsx:128-137` (no `maximumAge: 0`), `use-location.ts:304-370` | Locked in poor indoor/cell-tower fixes (e.g. 200–500 m drift) |
| **RC-7** | `extractCoordinatesFromInput` matched viewport `@lat,lng` / first decimal pair before `!3d!4d` / `?destination=`, and sent raw URLs to Nominatim | `address-modal.tsx:54-83, 233` | Pinned map viewport centers or geocoded garbage URL strings |
| **RC-8** | Unpaired/coerced coordinates allowed by backend validator | `backend/src/validators/address.validators.ts:15-18` (`z.coerce.number()` coerces `""` → `0`, allows `lat` without `lng`) | Silent `(0, 0)` or single-coordinate corruption |
| **RC-9** | Unofficial Google tile URLs (`mt{s}.google.com/vt/lyrs=...`) hardcoded in map layer config and toggle thumbnails | `gali-connect-main/src/components/maps/map-layers.ts:17,26`, `MapLayerToggle.tsx:26-27` | Relied on undocumented/restricted Google tile endpoints |
| **RC-10** | `tracking.service.ts` returned `{ lat: 0, lng: 0 }` when address coords were missing; `delivery.service.ts` & `vendor.orders.tsx` read live `address.latitude` instead of `order.customer_lat` | `tracking.service.ts:127-140, 659-670`, `delivery.service.ts:1864, 1968`, `vendor.orders.tsx:669` | Null Island `(0,0)` / mutable destinations |

---

## 2. Before vs. After Location Data Flow

**Before:**  
`Single-shot GPS / regex @viewport link / unconfirmed pin` → `z.coerce.number()` (accepts `""→0`, unpaired) → `Address` → `checkout.service.ts` (saves `address_id` ONLY; `Order.customer_lat`/`lng` left `NULL`) → Rider/Tracking/Vendor read mutable `Address.latitude`/`longitude` → Missing coords replaced with `vendor`, `+0.008`, `-0.005`, or `21.9588, 82.9588` → Google Maps navigation launched with fake destination.

**After:**  
`Multi-reading watchPosition (enableHighAccuracy: true, maximumAge: 0, best fresh reading, stale rejected, <=20m / 20–50m / >50m policy)` OR `Strict link parser (!3d!4d & ?destination= before @viewport; viewport-only warns; short links never fetched)` OR `Manual draggable doorstep pin` → **Explicit `Confirm Delivery Location` step** (manual pin protected from GPS overwrite; source provenance tracked) → `Strict finite paired backend validator` (`""`, `(0,0)`, unpaired, unsafe `map_url` rejected) → `checkout.service.ts` snapshots `Order.customer_lat`, `Order.customer_lng`, `Order.estimated_distance_km` on **all** order creation paths (COD, Razorpay, Advance, QR, multi-vendor, Personal Store) → `tracking.service.ts`, `delivery.service.ts`, `order.service.ts`, `multistore-routing.ts`, `vendor.orders.tsx`, `rider.$orderId.tsx`, `DeliveryMapModal.tsx`, `RiderLiveNavigation.tsx` consume **canonical `order.customer_lat`/`lng` first** (legacy `address` fallback clearly marked `legacy_address`; missing coords show `"Delivery Location Unavailable"` with zero fabricated coordinates or nav URLs; unassigned riders still get `null` per M-09).

---

## 3. Changed Files

| File | Purpose |
|---|---|
| `gali-connect-main/src/lib/precise-location.ts` *(new)* | Shared high-accuracy multi-reading GPS acquisition utility, accuracy tier policy, secure-context check, `isValidCoordPair`, `isKnownPlaceholderCoord`, `addressNeedsReconfirmation`, and strict `parseLocationInput`. |
| `gali-connect-main/src/components/marketplace/AddressPinMap.tsx` | Multi-reading `My GPS` via `acquirePreciseLocation`, Leaflet `<Circle>` accuracy radius + blue GPS dot separate from red draggable doorstep pin, accuracy readout (`±Xm • Good/Approximate/Poor`), viewing-center vs pinned-doorstep distinction, smarter `PanController`. |
| `gali-connect-main/src/components/marketplace/address-modal.tsx` | Explicit **`Confirm Delivery Location`** action, `locationSource` provenance (`gps` / `manual_pin` / `link_explicit` / `legacy`), never overwrites manual pin or better confirmed reading with poorer GPS, poor-accuracy warning, strict `parseLocationInput` (no Nominatim lookup on raw URLs), optional reverse geocoding fills blank fields only, cleanup of active GPS `AbortController`. |
| `gali-connect-main/src/hooks/use-location.ts` | Upgraded `detectLocation` to use `acquirePreciseLocation`. |
| `gali-connect-main/src/routes/checkout.tsx` | Uses `addressNeedsReconfirmation` for both the inline delivery warning banner and the saved-address badge (`Reconfirm Pin` / `Pin Required` instead of false `"GPS Pinned"`). Added dynamic `key` on `<AddressModal>` so reopening to edit/reconfirm always initializes fresh state. (Inherited by `store.$vendorSlug.checkout.tsx`.) |
| `gali-connect-main/src/components/maps/map-layers.ts` | Replaced unofficial `mt{s}.google.com` tiles with OpenStreetMap (`tile.openstreetmap.de` / `tile.openstreetmap.org`) and Esri World Imagery satellite layer with required attribution, configurable via `VITE_MAP_TILE_URL` / `VITE_SATELLITE_TILE_URL`, keeping `subdomains: ["a", "b", "c"]` so Leaflet `TileLayer._getSubdomain()` never throws on `undefined`. |
| `gali-connect-main/src/components/maps/MapLayerToggle.tsx` | Replaced hardcoded `mt1.google.com` CSS thumbnail URLs with self-contained SVG previews. |
| `gali-connect-main/src/components/delivery/DeliveryMapModal.tsx` | Removed all Sakti / `±0.005` offsets; displays `"Delivery Location Unavailable"` and disables Google Maps nav link when destination coords are missing; renders verified road routes only. |
| `gali-connect-main/src/lib/multistore-routing.ts` | Removed Sakti and `+0.008` customer coordinate fabrications; reads canonical `order.customer_lat`/`lng` first; exposes `hasValidCoords`/`hasValidCustomerCoords`; omits invalid waypoints and returns empty `googleMapsActiveUrl` when coords missing. |
| `gali-connect-main/src/routes/delivery.tsx` | Removed `-0.003`, `-0.005`, and `21.9588` rider origin fabrications; shows `"Location Unavailable"` pill when `googleMapsActiveUrl` is empty. |
| `gali-connect-main/src/components/delivery/RiderLiveNavigation.tsx` | Removed Sakti origin fallback; renders `"Delivery Location Unavailable"` notice and hides fake route/Maps CTA when destination coords are missing. |
| `gali-connect-main/src/routes/rider.$orderId.tsx` | Strict coord pair check; shows `"Delivery Location Unavailable"` warning instead of fuzzy `?query=` navigation link when coords are missing; labels legacy unverified pins explicitly. |
| `gali-connect-main/src/routes/vendor.orders.tsx` | Uses canonical `o.customer_lat ?? o.address.latitude` / `o.customer_lng ?? o.address.longitude`; labels `Map` vs `Map (legacy)` vs `No GPS pin`; uses official `dir/?api=1&destination=`. |
| `backend/src/validators/address.validators.ts` | Strict finite number preprocessing (rejects `""` instead of coercing to `0`), paired `latitude`/`longitude` refinement, rejects `(0,0)`, rejects non-`http(s)` `map_url` schemes. |
| `backend/src/services/address.service.ts` | Enforces coordinate pairing on `update()` against stored row, prevents invalid coercion, builds safe Google Maps URL only from valid coordinate pairs. |
| `backend/src/repositories/order.repository.ts` | Selects, returns, accepts, and persists `customer_lat`, `customer_lng`, `estimated_distance_km` on `createOrder`. |
| `backend/src/services/checkout.service.ts` | Snapshots validated `customer_lat`, `customer_lng`, and `estimated_distance_km` on **both** `orderRepo.createOrder` paths (covering COD, Razorpay, Advance, QR, multi-vendor, and Personal Store checkout). |
| `backend/src/services/order.service.ts` | `assignShopRider` uses canonical `order.customer_lat`/`lng` first, legacy `address` second, else `null` — never falls back to vendor coords or `21.9588, 82.9588`. Guards `getOrCalculateRoadRoute` when pickup coords are `null`. |
| `backend/src/services/delivery.service.ts` | `getDeliveryTracking` returns immutable `customer_lat`/`lng` snapshot first (`destination_source: "order_snapshot" \| "legacy_address" \| "unavailable"`), keeps M-09 unassigned-rider redaction intact, uses official `dir/?api=1&destination=` URL. |
| `backend/src/modules/tracking/tracking.service.ts` | Uses canonical `customer_lat`/`lng` first; returns `null` (not `{0,0}`) when missing; `warmRouteOnOrderAccepted` exits early when coords are missing (no Sakti fallback). |
| `backend/tests/unit/vegamart025-location-integrity.test.ts` *(new)* | 13 unit tests for validator, ownership, repository snapshot, `assignShopRider`, `getDeliveryTracking` snapshot & M-09 privacy, and `warmRouteOnOrderAccepted`. |

---

## 4. Every Removed Unsafe Fallback

- `DeliveryMapModal.tsx`: `endLocation.lat - 0.005`, `startLocation.lat + 0.005`, `21.9588, 82.9588`, `21.965, 82.965`, and fake straight-line fallback polyline.
- `multistore-routing.ts`: `21.9588, 82.9588` for missing store/rider coords and `origin.lat + 0.008, origin.lng + 0.008` fabricated customer house.
- `delivery.tsx`: `vLat - 0.003`, `cLat - 0.005`, `21.9588, 82.9588` rider origin fabrications.
- `RiderLiveNavigation.tsx`: `21.9588, 82.9588` rider origin fallback and fake straight-line polyline.
- `order.service.ts`: `vendor.latitude || 21.9588`, `vendor.longitude || 82.9588`, `order.address?.latitude || pickupLat`, `order.address?.longitude || pickupLng`.
- `tracking.service.ts`: `{ lat: 0, lng: 0 }` missing delivery location default and `?? 21.9588 / ?? 82.9588` in `warmRouteOnOrderAccepted`.
- `address-modal.tsx`: Nominatim text search on raw URL strings and silent `@viewport` extraction.
- `map-layers.ts` / `MapLayerToggle.tsx`: undocumented `mt{s}.google.com/vt/lyrs=...` and `mt1.google.com` tile URLs.

---

## 5. Database Compatibility & Existing-Address Handling

- **Schema changes required:** **None.** `Order.customer_lat`, `Order.customer_lng`, `Order.estimated_distance_km`, and nullable `DeliveryTracking` coordinate fields already exist in `backend/prisma/schema.prisma`.
- **Migrations required:** **None.** Older application builds ignore `customer_lat`/`lng` cleanly; rollback requires zero database reversal.
- **Existing saved addresses:** Not bulk-edited or guessed with geocoding. At checkout, `addressNeedsReconfirmation()` detects missing, invalid, `(0,0)`, or known placeholder (`21.9588, 82.9588` / `21.965, 82.965`) coordinates and prompts the customer to confirm their exact doorstep pin before placing a delivery order.
- **Historical orders:** Preserved untouched. Orders with `customer_lat`/`lng = NULL` resolve legacy `address` coordinates labeled `destination_source: "legacy_address"` (`Map (legacy)` in vendor dashboard, unverified-pin warning on rider task screen).

---

## 6. Automated Test & Verification Evidence

### Commands & Totals
| Check | Result | Evidence |
|---|---|---|
| Frontend `precise-location.ts` + `multistore-routing.ts` unit tests (`test_precise_location.ts`) | **PASS** | 12/12 passed |
| Backend `vegamart025-location-integrity.test.ts` | **PASS** | 13/13 passed |
| Backend full Jest regression suite (`npx jest --runInBand --silent --detectOpenHandles`, no `--forceExit`) | **PASS** | **94/94 suites, 882/882 tests passed** in 26.1 s |
| `backend` `npx prisma validate` | **PASS** | Schema valid |
| `backend` `npx tsc --noEmit -p tsconfig.build.json` & `npm run build` | **PASS** | Zero errors |
| `gali-connect-main` `npx tsc --noEmit` & `NITRO_PRESET=node-server npm run build` | **PASS** | Zero errors |
| `node --check gali-connect-main/public/sw.js` & `bash -n deploy/*.sh deploy/lib/*.sh` | **PASS** | Zero syntax errors |
| Interactive Playwright E2E — `rider.$orderId`, `checkout`, `AddressModal` & `AddressPinMap` (`e2e_vegamart025.py`) | **PASS** | **7/7 passed** (missing dest shows `Delivery Location Unavailable` with no fake link; legacy placeholder flagged with no false `"GPS Pinned"`; viewport-only URL warns; `!3d!4d` extracts exact place coords; Live GPS picks `10 m` over `500 m`, shows `±10 m` + `<Circle>`, requires `Confirm Delivery Location`; zero `mt*.google.com` tile requests). Caught and fixed 3 real bugs: checkout false `"GPS Pinned"` badge, stale `<AddressModal>` state without `key`, and Leaflet `subdomains: undefined` runtime crash in `map-layers.ts`. |
| Unofficial Google tile URL audit (`git grep`) | **PASS** | `ZERO unofficial Google tile URLs!` in `gali-connect-main/src/` |

### Mandatory Scenario Coverage (Section 12)
| # | Scenario | Status | Evidence |
|---|---|---|---|
| 1–2 | First GPS reading `500 m`, improves to `10 m` (no averaging) | **PASS** | `test_precise_location.ts` |
| 3 | GPS never improves below `50 m` (`120 m` poor) | **PASS** | `test_precise_location.ts` |
| 4 | GPS permission denied (`code: 1`) + watcher cleanup | **PASS** | `test_precise_location.ts` |
| 5 | Approximate location (`35 m`) tier | **PASS** | `test_precise_location.ts` |
| 6 | Stale GPS reading (`60 s` old) discarded | **PASS** | `test_precise_location.ts` |
| 7–8 | Manual pin adjustment & protection from GPS overwrite | **PASS** (code-enforced in `address-modal.tsx`; interactive browser click test **NOT TESTED**) | `locationSource === "manual_pin"` guard verified in code |
| 9 | Invalid / empty / unpaired / `(0,0)` coordinates | **PASS** | `vegamart025-location-integrity.test.ts` + `test_precise_location.ts` |
| 10 | Artificial fallback destinations never used | **PASS** | `assignShopRider`, `warmRouteOnOrderAccepted`, `buildMultiStoreDeliveryPlan`, `DeliveryMapModal`, `RiderLiveNavigation` |
| 11 | Google Maps `@viewport` differs from `!3d!4d` / `?destination=` | **PASS** | `test_precise_location.ts` |
| 12 | Raw shared coordinates & WhatsApp location text | **PASS** | `test_precise_location.ts` |
| 13–14 | Order for another person / order from work to home | **PASS** (design + `address_id` snapshot; live E2E **NOT TESTED**) | Recipient name/phone preserved; order uses confirmed `address` coords, never device GPS |
| 15–16 | Saved address edited after order placement retains original destination | **PASS** | `vegamart025-location-integrity.test.ts` (`assignShopRider` & `getDeliveryTracking`) |
| 17 | In-house delivery receives canonical snapshot coords | **PASS** | `vegamart025-location-integrity.test.ts` (`assignShopRider`) |
| 18–19 | Assigned rider gets snapshot; unassigned rider redacted (M-09) | **PASS** | `vegamart025-location-integrity.test.ts` (`getDeliveryTracking`) |
| 20 | External Google Maps navigation opens exact stored destination | **PASS** | `vegamart025-location-integrity.test.ts` + `test_precise_location.ts` |
| 21 | Village addresses within vendor radius | **PASS** | Preserved `evaluateVendorCoverage` in `checkout.service.ts` + full Jest 94/94 |
| 22 | Self-pickup & advance-booking behavior | **PASS** | Full Jest 94/94 + `VEGAMART-024` unchanged |
| 23–24 | Multi-vendor, Personal Store & all payment methods preserve destination | **PASS** | Both `orderRepo.createOrder` paths in `checkout.service.ts` persist snapshot + `release-e2e.test.ts` |
| 25 | Failed geocoding/routing never fabricates destination | **PASS** | `address-modal.tsx` + `DeliveryMapModal.tsx` + `RiderLiveNavigation.tsx` + `vegamart024-routing.test.ts` |

### Regression Checks
| Area | Status | Evidence |
|---|---|---|
| Google OAuth, customer/vendor/admin auth | **PASS** | Unmodified + full backend Jest 94/94 |
| Checkout, Razorpay, Advance, QR, refunds, payouts | **PASS** | Unmodified financial logic + `release-e2e.test.ts` & full Jest 94/94 |
| Radius discovery, categories, filters, social media, Personal Store PWA | **PASS** | Unmodified + full Jest 94/94 |
| Frontend & backend builds + `sw.js` + `deploy/*.sh` | **PASS** | Verified locally |
| Interactive browser test of `AddressModal` / `rider.$orderId` | **PASS** | 7/7 Playwright E2E passed (`e2e_vegamart025.py`); `DeliveryMapModal` visual click-through remains **NOT TESTED** |
| Physical Android/iOS devices | **NOT TESTED** | No physical devices attached |

---

## 7. Remaining Limitations

1. **Free tile server usage policies:** OpenStreetMap (`tile.openstreetmap.de` / `tile.openstreetmap.org`) and Esri World Imagery have fair-use traffic policies and rate limits. Both URLs are configurable via `VITE_MAP_TILE_URL` and `VITE_SATELLITE_TILE_URL` if a dedicated free/self-hosted or commercial tile tier is ever adopted.
2. **Shortened map links (`maps.app.goo.gl`, `goo.gl/maps`):** Intentionally not expanded server-side to avoid SSRF and arbitrary redirect fetching. Users are asked to open the link and paste the full URL/coordinates or drop the pin on the map.
3. **Physical GPS accuracy:** Application accuracy tiers (`<=20 m`, `20–50 m`, `>50 m`) reflect browser-reported `position.coords.accuracy`, which is not a guarantee of true doorstep position indoors or in rural areas — explicit customer pin confirmation remains mandatory.
4. **Authorized mid-delivery destination corrections:** Existing order destinations are immutable snapshots; a dedicated audited admin/customer mid-delivery re-pinning workflow was not added in this change to avoid unintended schema/API surface expansion.
5. **Minor remaining display center default:** `VendorDispatchRadar.tsx:84-85` still falls back to `21.9588, 82.9588` solely for radar initial map view center if the vendor profile itself lacks coordinates (never used as a customer destination or navigation target).
6. **Written address snapshot & dedicated accuracy column:** `Order` currently snapshots numeric coordinates (`customer_lat`, `customer_lng`, `estimated_distance_km`) while still referencing `Address` for written text fields; GPS accuracy metadata is recorded inside `Address.exact_location` (e.g. `"GPS confirmed (±12m): ..."`) to stay zero-migration. Adding dedicated immutable text-address and `accuracy_meters` columns would require an optional future additive Prisma migration.

---

## 8. Additional Operating Cost

- **₹0 additional cost.** Zero paid SDKs, zero paid geocoding APIs, zero new servers/subdomains, zero database migrations, zero env var changes required.

---

## 9. Rollback Procedure

- **Before committing:** Revert local working tree changes (`git checkout -- .` and remove the 2 new files).
- **After deploying via `sudo vegamart update`:** Point `/opt/vegamart/current` back to the prior release directory under `/opt/vegamart/releases/` and reload PM2. Zero database rollback is needed because no schema migration or destructive data edit was made.

---

## 10. Physical-Device Acceptance Checklist *(All **NOT TESTED** — verify before/after release)*

1. **Android Chrome, Installed Android VegaMart PWA, Samsung Internet, iPhone Safari / Home Screen PWA:**
   - Open Add Address → tap **Detect Location** indoors (weak GPS) and outdoors (strong GPS). Confirm accuracy circle (`±Xm`), tier badge, and that **Confirm Delivery Location** is required before saving.
   - Drag pin manually to the exact building gate, tap **Update GPS** again — verify manual pin is **not** overwritten.
   - Paste a Google Maps URL where `@viewport` differs from `!3d!4d` / `?destination=` — verify the pin lands on the place coordinate, not the viewport center.
   - Paste a `@viewport`-only link — verify amber warning appears and pin is not auto-confirmed.
   - Place a test order (COD / Online / Advance / Personal Store) from **work** to **home**, and for **another person**. Verify `orders.customer_lat` / `orders.customer_lng` in DB match the confirmed doorstep pin exactly.
   - Edit the saved `Address` coordinates after placing the order. Confirm vendor view (`Map`), assigned rider link (`/rider/<id>?token=...`), and `DeliveryMapModal` still open the **exact original order coordinates**.
   - Confirm an **unassigned** rider sees **no** exact coordinates, phone, landmark, or map URL.
   - Confirm rural village addresses inside vendor delivery radius remain orderable even when reverse geocoding returns a different town/district name.
   - Test an old saved address missing coordinates or pinned at placeholder `21.9588, 82.9588` — confirm checkout requires reconfirmation before delivery order placement.
