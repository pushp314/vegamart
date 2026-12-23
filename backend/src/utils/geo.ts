import { citiesMatch } from "./geocoding";

const EARTH_RADIUS_KM = 6371;
export const DEFAULT_DELIVERY_RADIUS_KM = 10;
export const DEFAULT_ROAMING_FRESHNESS_HOURS = 24;
const DISTANCE_EPSILON_KM = 1e-6;

export function hasValidCoordinates(
  lat?: number | string | null,
  lng?: number | string | null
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

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number): number => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function boundingBox(
  lat: number,
  lng: number,
  radiusKm: number
): { minLat: number; maxLat: number; minLng: number; maxLng: number } {
  const safeRadius = Math.max(0.1, Number(radiusKm) || DEFAULT_DELIVERY_RADIUS_KM);
  const latDelta = safeRadius / 110.574;
  const lngDelta = safeRadius / (111.32 * Math.max(Math.cos((lat * Math.PI) / 180), 0.05));
  return {
    minLat: lat - latDelta,
    maxLat: lat + latDelta,
    minLng: lng - lngDelta,
    maxLng: lng + lngDelta,
  };
}

export interface VendorDailyLocationSnapshot {
  latitude: number;
  longitude: number;
  broadcast_date?: Date | string;
  is_active?: boolean;
  updated_at?: Date | string;
}

export function isDailyLocationFresh(
  dailyLocation: VendorDailyLocationSnapshot | null | undefined,
  now: Date = new Date(),
  maxAgeHours: number = DEFAULT_ROAMING_FRESHNESS_HOURS
): boolean {
  if (!dailyLocation || dailyLocation.is_active === false) return false;
  if (!hasValidCoordinates(dailyLocation.latitude, dailyLocation.longitude)) return false;
  if (dailyLocation.updated_at) {
    const updatedMs = new Date(dailyLocation.updated_at).getTime();
    if (!Number.isFinite(updatedMs)) return false;
    const ageMs = now.getTime() - updatedMs;
    if (ageMs > maxAgeHours * 60 * 60 * 1000) return false;
  }
  return true;
}

export function resolveVendorCoordinates(vendor: {
  latitude?: number | string | null;
  longitude?: number | string | null;
  roaming?: boolean | null;
  daily_locations?: VendorDailyLocationSnapshot[];
}): { latitude: number | null; longitude: number | null; source: "daily_live" | "profile" | "none" } {
  if (vendor.roaming && Array.isArray(vendor.daily_locations) && vendor.daily_locations.length > 0) {
    const freshDaily = vendor.daily_locations.find((d) => isDailyLocationFresh(d));
    if (freshDaily) {
      return {
        latitude: Number(freshDaily.latitude),
        longitude: Number(freshDaily.longitude),
        source: "daily_live",
      };
    }
  }
  if (hasValidCoordinates(vendor.latitude, vendor.longitude)) {
    return {
      latitude: Number(vendor.latitude),
      longitude: Number(vendor.longitude),
      source: "profile",
    };
  }
  return { latitude: null, longitude: null, source: "none" };
}

export type CoverageEvaluationReason =
  | "WITHIN_RADIUS"
  | "OUT_OF_RADIUS"
  | "ADDRESS_COORDINATES_REQUIRED"
  | "MISSING_VENDOR_COORDINATES"
  | "MISSING_COORDINATES_CITY_FALLBACK"
  | "DIFFERENT_CITY_FALLBACK"
  | "MISSING_COORDINATES_ALLOWED";

export interface VendorCoverageEvaluation {
  isCovered: boolean;
  reason: CoverageEvaluationReason;
  evaluationMode: "coordinates" | "fallback";
  distanceKm: number | null;
  roundedDistanceKm: number | null;
  maxRadiusKm: number;
}

/**
 * Authoritative coordinate-based delivery and discovery coverage evaluation.
 *
 * When valid customer and vendor coordinates are available, radial Haversine
 * distance (distance_km <= delivery_radius_km) is the sole geometric check —
 * differing city, village, locality, district, or pincode names never exclude
 * a customer inside the circle. City fallback applies only when coordinates
 * are unavailable.
 */
export function evaluateVendorCoverage(params: {
  customerLat?: number | string | null;
  customerLng?: number | string | null;
  customerCity?: string | null;
  vendorLat?: number | string | null;
  vendorLng?: number | string | null;
  vendorCity?: string | null;
  deliveryRadiusKm?: number | string | null;
  requireCustomerCoordinates?: boolean;
}): VendorCoverageEvaluation {
  const parsedRadius = Number(params.deliveryRadiusKm);
  const maxRadiusKm =
    Number.isFinite(parsedRadius) && parsedRadius > 0
      ? parsedRadius
      : DEFAULT_DELIVERY_RADIUS_KM;

  const hasCustomerCoords = hasValidCoordinates(params.customerLat, params.customerLng);
  const hasVendorCoords = hasValidCoordinates(params.vendorLat, params.vendorLng);

  if (hasCustomerCoords && hasVendorCoords) {
    const distanceKm = haversineDistanceKm(
      Number(params.customerLat),
      Number(params.customerLng),
      Number(params.vendorLat),
      Number(params.vendorLng)
    );
    const roundedDistanceKm = Math.round(distanceKm * 10) / 10;
    const isCovered = distanceKm <= maxRadiusKm + DISTANCE_EPSILON_KM;
    return {
      isCovered,
      reason: isCovered ? "WITHIN_RADIUS" : "OUT_OF_RADIUS",
      evaluationMode: "coordinates",
      distanceKm,
      roundedDistanceKm,
      maxRadiusKm,
    };
  }

  if (params.requireCustomerCoordinates && hasVendorCoords && !hasCustomerCoords) {
    return {
      isCovered: false,
      reason: "ADDRESS_COORDINATES_REQUIRED",
      evaluationMode: "fallback",
      distanceKm: null,
      roundedDistanceKm: null,
      maxRadiusKm,
    };
  }

  const hasCustCity = Boolean((params.customerCity || "").trim());
  const hasVendorCity = Boolean((params.vendorCity || "").trim());
  if (hasCustCity && hasVendorCity) {
    const matched = citiesMatch(params.vendorCity, params.customerCity);
    return {
      isCovered: matched,
      reason: matched ? "MISSING_COORDINATES_CITY_FALLBACK" : "DIFFERENT_CITY_FALLBACK",
      evaluationMode: "fallback",
      distanceKm: null,
      roundedDistanceKm: null,
      maxRadiusKm,
    };
  }

  return {
    isCovered: !hasVendorCoords ? false : true,
    reason: !hasVendorCoords ? "MISSING_VENDOR_COORDINATES" : "MISSING_COORDINATES_ALLOWED",
    evaluationMode: "fallback",
    distanceKm: null,
    roundedDistanceKm: null,
    maxRadiusKm,
  };
}
