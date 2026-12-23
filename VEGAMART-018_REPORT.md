# VEGAMART-018 — Geographical Radius-Based Vendor Discovery & Delivery Coverage

## 1. Root-Cause Analysis of Prior City-Based Exclusions

1. **Frontend Deliverability Pre-Check (`gali-connect-main/src/lib/deliverability.ts`):**  
   `checkVendorDeliverability()` evaluated `if (!citiesMatch(custCity, vendorCity)) return { isDeliverable: false, reason: "DIFFERENT_CITY" }` **before** evaluating coordinate-based Haversine distance (`delivery_radius_km`). Customers 1–4.9 km from a shop were excluded whenever their village, locality, town, or spelling differed from `vendor.city`.
2. **Active Customer Location State (`gali-connect-main/src/hooks/use-location.ts`):**  
   `activeAddress` dropped selected saved addresses and GPS coordinates whenever `!citiesMatch(address.city, selectedCity)`, falling back to `KNOWN_CITY_COORDS[selectedCity]` (e.g. defaulting back to Sakti center instead of honoring the customer's pinned or saved coordinates).
3. **Frontend Marketplace & Storefront Filters (`index.tsx`, `vendors.index.tsx`, `search.tsx`, `street-vendors.tsx`, `street-vendor-map.tsx`, `vendors.$vendorId.tsx`, `checkout.tsx`):**  
   Multiple views applied `&city=...` query filtering and `citiesMatch(...)` checks alongside or ahead of radial distance checks, hiding nearby stores/products inside `delivery_radius_km` and flagging city mismatch on checkout.
4. **Backend Checkout & Discovery (`backend/src/services/checkout.service.ts`, `vendor.service.ts`, `vendor.repository.ts`, `product.repository.ts`, `search.service.ts`, `integration.service.ts`, `vendor-daily-location.repository.ts`):**  
   - `assertVendorDeliveryZone()` rejected checkout when `!citiesMatch(vendor.city, address.city)` before checking `haversineDistanceKm(...) <= delivery_radius_km`.
   - `vendorService.nearby()` checked `if (options.city && !citiesMatch(vendor.city, options.city)) continue;` and filtered against caller `radius` without enforcing each vendor's own `vendor.delivery_radius_km`.
   - `listVendors`, `listProducts`, `listProductsForHomepage`, `search`, `listTrendingProducts`, `listFeaturedProducts`, `listRecentlyViewed`, and `listRecommended` did not accept customer `lat`/`lng` to bypass city restrictions and evaluate radial coverage before pagination.
   - `vendor-daily-location.repository.ts` paginated (`skip`/`take`) and counted records before Haversine filtering and did not enforce the `24h` roaming freshness window or vendor `delivery_radius_km`.

---

## 2. Centralized Geographical Coverage Architecture

- **Backend (`backend/src/utils/geo.ts`):**
  - `hasValidCoordinates(lat, lng)` validates finite `[-90, 90]` / `[-180, 180]` non-`(0,0)` coordinates globally (removing hardcoded India-only `> 5 && > 60` gates).
  - `isDailyLocationFresh()` & `resolveVendorCoordinates()` enforce active today's live roaming broadcast within `DEFAULT_ROAMING_FRESHNESS_HOURS` (`24` hours), falling back safely to profile coordinates when stale or inactive.
  - `evaluateVendorCoverage()` enforces `haversineDistanceKm(customerLat, customerLng, vendorLat, vendorLng) <= deliveryRadiusKm` whenever both coordinates exist—independent of city, village, district, locality, or pincode names—and falls back to `citiesMatch` only when coordinates are missing.
- **Frontend (`gali-connect-main/src/lib/deliverability.ts`):**
  - Mirrored centralized engine (`hasValidCoordinates`, `computeExactDistanceKm`, `computeDistanceKm`, `checkVendorDeliverability`, `checkProductDeliverability`). Coordinate distance governs whenever valid coordinates exist on both sides; `DIFFERENT_CITY` is returned strictly under `city_fallback` when coordinates are absent.
- **Backend Discovery, Checkout & Cache Invalidation:**
  - `checkout.service.ts` uses `resolveCheckoutVendorForZone` + `evaluateVendorCoverage` at preview and order creation, allowing deliveries anywhere within `delivery_radius_km` (preserving `Self Pickup` outside radius and `ADDRESS_COORDINATES_REQUIRED` when delivery address coordinates are missing).
  - `vendor.repository.ts`, `vendor.service.ts`, `product.repository.ts`, `product.service.ts`, `search.service.ts`, `integration.service.ts`, and `vendor-daily-location.repository.ts` perform bounding-box prefiltering (`boundingBox`) + exact Haversine coverage evaluation (and roaming freshness resolution) **before** pagination with accurate `pagination.total`, while keeping direct storefront product queries (`vendor_id=...`) accessible for browsing.
  - Location and `delivery_radius_km` mutations invalidate `vendor`, `product`, and `search` Redis cache namespaces.
  - Added `GET /api/v1/locations/nearby-places` (`location.controller.ts` & `location.routes.ts`) backed by cached free OpenStreetMap Overpass queries + `KNOWN_CITIES` fallback for informational village/town/locality previews.
- **Frontend Location Selection, Maps & Vendor Settings:**
  - `hooks/use-location.ts` & `CitySelectorModal.tsx`: selected saved addresses, GPS detection, and manual map pins (`setManualLocation`) retain coordinates without discarding cross-city pins; fallback city centers remain cleanly indicated.
  - `index.tsx`, `vendors.index.tsx`, `products.tsx`, `categories.$categorySlug.tsx`, `search.tsx`, `street-vendors.tsx`, `street-vendor-map.tsx`, `vendors.$vendorId.tsx`, and `checkout.tsx` forward `lat`/`lng` when available and evaluate eligibility through `checkVendorDeliverability`/`checkProductDeliverability`.
  - `vendor-map.tsx`, `shop-location-form.tsx`, and `VendorSettings.tsx` render `<Circle radius={km * 1000} />` in metres centered on shop coordinates and display `NearbyCoveragePreview` (explicitly marked informational only).

---

## 3. Automated Verification & Performance

- **`backend/tests/integration/vegamart018-geo-coverage.test.ts` (`5/5` tests passed against real `gali_connect_test` PostgreSQL DB):**
  - Sakti synthetic boundary suite (`22.027, 82.961`, radius `5 km`): `1.0 km` (Sakti), `3.0 km` (Baradwar village), `4.9 km` (Champa pincode/spelling variant), and exact `5.0 km` included across discovery, nearby, products, search, and checkout preview; `5.1 km` (same city Sakti) and `6.0 km` (Champa) excluded from discovery and blocked at checkout with `OUT_OF_DELIVERY_RADIUS` (`< 1500 ms` latency measured per query).
  - Radius mutation `5 km -> 10 km -> 5 km`, vendor coordinate shift (`1 km` north), missing coordinates fallback (`ADDRESS_COORDINATES_REQUIRED`), unauthorized radius update rejection (`401` / `404`), direct storefront availability outside radius, roaming live broadcast freshness (`<= 24h` active vs `> 24h` stale fallback), pre-pagination total accuracy, and `GET /locations/nearby-places`.
- **Full Backend Jest Suite (`npm test`):** `83/83` suites passed, `794/794` tests passed (`0` failures).
- **Backend & Frontend TypeScript + Production Builds + Frontend Deliverability Assertions:** Verified clean (`exit 0`).
