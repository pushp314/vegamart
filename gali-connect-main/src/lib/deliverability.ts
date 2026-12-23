/**
 * Deliverability & Geographical Coverage Evaluation Engine
 *
 * Evaluates whether a product or vendor is deliverable/discoverable for a
 * customer's active location:
 * 1. Store open/active status & stock.
 * 2. When valid customer & vendor coordinates exist, radial Haversine distance
 *    (distance_km <= delivery_radius_km) is authoritative — village, city,
 *    locality, district, and pincode name differences never exclude valid
 *    radial coverage.
 * 3. City name matching is used strictly as a fallback when coordinates are missing.
 */

export const DEFAULT_DELIVERY_RADIUS_KM = 10;
const DISTANCE_EPSILON_KM = 1e-6;

export interface CustomerLocationCoords {
  city?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
}

export interface DeliverabilityStatus {
  isDeliverable: boolean;
  reason?:
    | "DIFFERENT_CITY"
    | "OUT_OF_RADIUS"
    | "STORE_CLOSED"
    | "OUT_OF_STOCK"
    | "MISSING_COORDINATES"
    | null;
  message?: string;
  distanceKm?: number;
  exactDistanceKm?: number;
  maxRadiusKm?: number;
  coverageMode?: "coordinates" | "city_fallback" | "fallback";
}

const CITY_ALIASES: Record<string, string> = {
  "bhilai nagar": "bhilai",
  "bhilai-durg": "bhilai",
  bangalore: "bengaluru",
};

export function normalizeCityName(raw?: string | null): string {
  if (!raw) return "";
  const s = String(raw)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\b(municipal corporation|district|tahsil|tehsil|city)\b/g, "")
    .trim();
  if (!s) return "";
  return CITY_ALIASES[s] ?? s;
}

export function citiesMatch(cityA?: string | null, cityB?: string | null): boolean {
  const normA = normalizeCityName(cityA);
  const normB = normalizeCityName(cityB);
  if (!normA || !normB) return true;
  return normA === normB || normA.includes(normB) || normB.includes(normA);
}

export function hasValidCoordinates(
  lat?: number | string | null,
  lng?: number | string | null,
): boolean {
  if (lat === null || lat === undefined || lat === "") return false;
  if (lng === null || lng === undefined || lng === "") return false;
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) return false;
  if (numLat < -90 || numLat > 90 || numLng < -180 || numLng > 180) return false;
  if (numLat === 0 && numLng === 0) return false;
  return true;
}

export function computeExactDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function computeDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  return Math.round(computeExactDistanceKm(lat1, lon1, lat2, lon2) * 10) / 10;
}

export function checkVendorDeliverability(
  vendor: any,
  customerLocation?: CustomerLocationCoords | null,
): DeliverabilityStatus {
  if (!vendor) return { isDeliverable: true };

  if (vendor.is_open === false || vendor.store_availability?.isOpen === false) {
    const nextTime = vendor.store_availability?.nextOpenTime;
    return {
      isDeliverable: false,
      reason: "STORE_CLOSED",
      message: nextTime ? `Store Closed (Opens at ${nextTime})` : "Store Closed",
    };
  }

  if (!customerLocation) {
    return { isDeliverable: true, coverageMode: "fallback" };
  }

  const parsedRadius = Number(
    vendor.delivery_radius_km ?? vendor.profile?.delivery_radius_km ?? DEFAULT_DELIVERY_RADIUS_KM,
  );
  const maxRadius =
    Number.isFinite(parsedRadius) && parsedRadius > 0 ? parsedRadius : DEFAULT_DELIVERY_RADIUS_KM;

  const cLat = customerLocation.latitude;
  const cLng = customerLocation.longitude;
  const vLat = vendor.latitude ?? vendor.lat ?? vendor.profile?.latitude;
  const vLng = vendor.longitude ?? vendor.lng ?? vendor.profile?.longitude;

  // Authoritative radial coverage check whenever both customer and vendor coordinates exist
  if (hasValidCoordinates(cLat, cLng) && hasValidCoordinates(vLat, vLng)) {
    const exactDistKm = computeExactDistanceKm(
      Number(cLat),
      Number(cLng),
      Number(vLat),
      Number(vLng),
    );
    const displayDistKm = Math.round(exactDistKm * 10) / 10;

    if (exactDistKm > maxRadius + DISTANCE_EPSILON_KM) {
      return {
        isDeliverable: false,
        reason: "OUT_OF_RADIUS",
        message: `Outside delivery radius (${displayDistKm} km away, max ${maxRadius} km)`,
        distanceKm: displayDistKm,
        exactDistanceKm: exactDistKm,
        maxRadiusKm: maxRadius,
        coverageMode: "coordinates",
      };
    }

    return {
      isDeliverable: true,
      distanceKm: displayDistKm,
      exactDistanceKm: exactDistKm,
      maxRadiusKm: maxRadius,
      coverageMode: "coordinates",
    };
  }

  // Limited fallback when coordinates are unavailable on either side
  const custCity = (customerLocation.city || "").trim();
  const vendorCity = (vendor.city || vendor.profile?.city || "").trim();

  if (normalizeCityName(custCity) && normalizeCityName(vendorCity)) {
    if (!citiesMatch(custCity, vendorCity)) {
      return {
        isDeliverable: false,
        reason: "DIFFERENT_CITY",
        message: `Location coordinates unavailable — fallback limited to ${vendorCity}`,
        maxRadiusKm: maxRadius,
        coverageMode: "city_fallback",
      };
    }
    return {
      isDeliverable: true,
      reason: "MISSING_COORDINATES",
      message: "Using limited city fallback (exact coordinates unavailable)",
      maxRadiusKm: maxRadius,
      coverageMode: "city_fallback",
    };
  }

  return {
    isDeliverable: true,
    reason: "MISSING_COORDINATES",
    maxRadiusKm: maxRadius,
    coverageMode: "fallback",
  };
}

export function checkProductDeliverability(
  product: any,
  customerLocation?: CustomerLocationCoords | null,
): DeliverabilityStatus {
  if (!product) return { isDeliverable: true };

  // 1. Stock & Product Availability
  const isZeroStock = typeof product.stock === "number" && product.stock <= 0;
  const isOutOfStock = product.is_available === false || product.is_active === false || isZeroStock;

  if (isOutOfStock) {
    return {
      isDeliverable: false,
      reason: "OUT_OF_STOCK",
      message: "Out of Stock",
    };
  }

  const vendor = product.vendor;
  if (!vendor) return { isDeliverable: true };

  return checkVendorDeliverability(vendor, customerLocation);
}
