import { loadEnv } from "../../config/env";
import log from "../../config/logger";
import { haversineDistanceMeters, normalizePolyline } from "./tracking.algo";

export type RouteType = "road" | "doorstep" | "approximate" | "unavailable";

export interface RouteResult {
  points: [number, number][]; // [lat, lng] array
  distanceMeters: number;
  durationSeconds: number;
  provider: "google" | "ors" | "osrm" | "haversine";
  routeType?: RouteType;
  isVerifiedRoad?: boolean;
  isApproximate?: boolean;
  straightLineDistanceMeters?: number;
  attemptedProviders?: string[];
}

export interface IRouteProvider {
  readonly name?: string;
  calculateRoute(waypoints: Array<{ lat: number; lng: number }>): Promise<RouteResult>;
}

const HTTP_TIMEOUT_MS = 4500;
const ROUTE_CACHE_TTL_MS = 30_000;
const ROUTE_CACHE_MAX_ENTRIES = 200;
const DOORSTEP_THRESHOLD_METERS = 45;
const EXTREME_DETOUR_STRAIGHT_LIMIT_METERS = 1200;
const EXTREME_DETOUR_RATIO = 4.0;
const MAX_PLAUSIBLE_DETOUR_RATIO = 6.0;
const MAX_PLAUSIBLE_SHORT_DETOUR_METERS = 8000;

function isValidWaypoint(w: { lat: number; lng: number } | undefined | null): w is { lat: number; lng: number } {
  if (!w) return false;
  if (!Number.isFinite(w.lat) || !Number.isFinite(w.lng)) return false;
  if (w.lat < -90 || w.lat > 90 || w.lng < -180 || w.lng > 180) return false;
  if (w.lat === 0 && w.lng === 0) return false;
  return true;
}

export function computeStraightLineDistanceMeters(waypoints: Array<{ lat: number; lng: number }>): number {
  let distanceMeters = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i]!;
    const b = waypoints[i + 1]!;
    distanceMeters += haversineDistanceMeters(a.lat, a.lng, b.lat, b.lng);
  }
  return Math.round(distanceMeters);
}

function buildDoorstepResult(waypoints: Array<{ lat: number; lng: number }>): RouteResult {
  const straightDist = computeStraightLineDistanceMeters(waypoints);
  const points: [number, number][] = waypoints.map((w) => [w.lat, w.lng]);
  return {
    points,
    distanceMeters: straightDist,
    durationSeconds: Math.max(15, Math.round(straightDist / 1.25)),
    provider: "haversine",
    routeType: "doorstep",
    isVerifiedRoad: false,
    isApproximate: true,
    straightLineDistanceMeters: straightDist,
    attemptedProviders: [],
  };
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

function isAbortOrTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: string }).name;
  return name === "AbortError" || name === "TimeoutError";
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class DirectHaversineFallbackProvider implements IRouteProvider {
  readonly name = "haversine";

  async calculateRoute(waypoints: Array<{ lat: number; lng: number }>): Promise<RouteResult> {
    const valid = (waypoints || []).filter(isValidWaypoint);
    if (valid.length === 0) {
      return {
        points: [],
        distanceMeters: 0,
        durationSeconds: 0,
        provider: "haversine",
        routeType: "unavailable",
        isVerifiedRoad: false,
        isApproximate: true,
        straightLineDistanceMeters: 0,
      };
    }

    const points: [number, number][] = valid.map((w) => [w.lat, w.lng]);
    const distanceMeters = computeStraightLineDistanceMeters(valid);
    // Estimated delivery speed: ~20 km/h (5.56 m/s)
    const durationSeconds = distanceMeters > 0 ? Math.round(distanceMeters / 5.56) : 0;

    return {
      points,
      distanceMeters,
      durationSeconds,
      provider: "haversine",
      routeType: valid.length >= 2 && distanceMeters < DOORSTEP_THRESHOLD_METERS ? "doorstep" : "unavailable",
      isVerifiedRoad: false,
      isApproximate: true,
      straightLineDistanceMeters: distanceMeters,
    };
  }
}

export class OsrmRouteProvider implements IRouteProvider {
  readonly name = "osrm";

  constructor(private baseUrl: string) {}

  private buildMirrorUrls(coordsStr: string): string[] {
    const normalizedBase = this.baseUrl.replace(/\/+$/, "");
    const rawUrls = [
      `${normalizedBase}/route/v1/driving/${coordsStr}?overview=full&geometries=geojson&continue_straight=false`,
      `https://routing.openstreetmap.de/routed-car/route/v1/driving/${coordsStr}?overview=full&geometries=geojson&continue_straight=false`,
      `https://routing.openstreetmap.de/routed-bike/route/v1/bicycle/${coordsStr}?overview=full&geometries=geojson`,
      `https://router.project-osrm.org/route/v1/driving/${coordsStr}?overview=full&geometries=geojson&continue_straight=false`,
    ];
    return [...new Set(rawUrls)];
  }

  private async fetchOsrmOnce(url: string): Promise<{ ok: boolean; status: number; json?: any }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: "application/json",
          "User-Agent": "VegaMart/1.0 (+https://vegamart.in)",
        },
      });
      if (!res.ok) {
        return { ok: false, status: res.status };
      }
      const json = (await res.json()) as any;
      return { ok: true, status: res.status, json };
    } finally {
      clearTimeout(timer);
    }
  }

  async calculateRoute(waypoints: Array<{ lat: number; lng: number }>): Promise<RouteResult> {
    const valid = (waypoints || []).filter(isValidWaypoint);
    if (valid.length < 2) {
      return new DirectHaversineFallbackProvider().calculateRoute(valid);
    }

    const straightDist = computeStraightLineDistanceMeters(valid);

    // If start and destination are already at doorstep (< 45 meters), avoid road routing loops
    if (straightDist < DOORSTEP_THRESHOLD_METERS) {
      return buildDoorstepResult(valid);
    }

    // OSRM coordinates format: lng,lat;lng,lat
    const coordsStr = valid.map((w) => `${w.lng},${w.lat}`).join(";");
    const urls = this.buildMirrorUrls(coordsStr);
    let shortestDetourCandidate: RouteResult | null = null;

    for (let i = 0; i < urls.length; i++) {
      const url = urls[i]!;
      let response: { ok: boolean; status: number; json?: any } | null = null;

      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          response = await this.fetchOsrmOnce(url);
          if (response.ok || !isRetryableStatus(response.status) || i > 0 || attempt === 1) {
            break;
          }
          await delay(200);
        } catch (err) {
          if (isAbortOrTimeoutError(err) || i > 0 || attempt === 1) {
            response = null;
            break;
          }
          await delay(200);
        }
      }

      if (!response?.ok || !response.json) continue;

      const route = response.json.routes?.[0];
      if (!route || !route.geometry?.coordinates || !Array.isArray(route.geometry.coordinates)) {
        continue;
      }

      const routeDist = Math.round(route.distance || 0);
      const rawCoords: [number, number][] = route.geometry.coordinates;
      // Convert OSRM [lng, lat] GeoJSON to Leaflet [lat, lng]
      const points = normalizePolyline(rawCoords);
      if (points.length < 2) continue;

      const candidate: RouteResult = {
        points,
        distanceMeters: routeDist,
        durationSeconds: Math.round(route.duration || 0),
        provider: "osrm",
        routeType: "road",
        isVerifiedRoad: true,
        isApproximate: false,
        straightLineDistanceMeters: straightDist,
      };

      // Allow legitimate rural/highway/river-crossing detours (up to 4x on very short trips <1.2km).
      // Only check alternative mirrors if this looks like an extreme phantom loop; keep shortest valid road candidate as backup.
      const isExtremeDetour =
        straightDist > 0 &&
        straightDist < EXTREME_DETOUR_STRAIGHT_LIMIT_METERS &&
        routeDist > EXTREME_DETOUR_RATIO * straightDist;

      if (isExtremeDetour) {
        log.warn("OSRM returned extreme detour on short trip, checking alternative", {
          straightDist,
          routeDist,
          ratio: (routeDist / straightDist).toFixed(2),
        });
        const withinPlausibleCap =
          routeDist <= Math.max(MAX_PLAUSIBLE_SHORT_DETOUR_METERS, straightDist * MAX_PLAUSIBLE_DETOUR_RATIO);
        if (
          withinPlausibleCap &&
          (!shortestDetourCandidate || candidate.distanceMeters < shortestDetourCandidate.distanceMeters)
        ) {
          shortestDetourCandidate = candidate;
        }
        continue;
      }

      return candidate;
    }

    if (shortestDetourCandidate) {
      return shortestDetourCandidate;
    }

    throw new Error("All OSRM routing providers failed or timed out");
  }
}

function decodeGooglePolyline(encoded: string): [number, number][] {
  const points: [number, number][] = [];
  let index = 0;
  const len = encoded.length;
  let lat = 0;
  let lng = 0;

  while (index < len) {
    let b: number;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dlat;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += dlng;

    points.push([lat / 1e5, lng / 1e5]);
  }

  return points;
}

export class GoogleRouteProvider implements IRouteProvider {
  readonly name = "google";

  constructor(private apiKey: string) {}

  async calculateRoute(waypoints: Array<{ lat: number; lng: number }>): Promise<RouteResult> {
    const valid = (waypoints || []).filter(isValidWaypoint);
    if (valid.length < 2) {
      return new DirectHaversineFallbackProvider().calculateRoute(valid);
    }

    const straightDist = computeStraightLineDistanceMeters(valid);
    if (straightDist < DOORSTEP_THRESHOLD_METERS) {
      return buildDoorstepResult(valid);
    }

    const origin = valid[0]!;
    const destination = valid[valid.length - 1]!;
    const intermediates = valid.slice(1, -1);

    let waypointsParam = "";
    if (intermediates.length > 0) {
      waypointsParam = `&waypoints=${intermediates.map((w) => `${w.lat},${w.lng}`).join("|")}`;
    }

    const url = `https://maps.googleapis.com/maps/api/directions/json?origin=${origin.lat},${origin.lng}&destination=${destination.lat},${destination.lng}${waypointsParam}&mode=driving&key=${this.apiKey}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS);

    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`Google Directions HTTP ${res.status}: ${res.statusText}`);
      }
      const data = (await res.json()) as any;
      if (data.status !== "OK" || !data.routes?.[0]) {
        throw new Error(`Google Directions API error: ${data.status} - ${data.error_message || "No route"}`);
      }

      const route = data.routes[0];
      const encodedPolyline = route.overview_polyline?.points;
      if (!encodedPolyline) {
        throw new Error("No overview_polyline in Google Directions response");
      }

      const points = decodeGooglePolyline(encodedPolyline);
      if (points.length < 2) {
        throw new Error("Google Directions returned fewer than 2 polyline coordinates");
      }

      let totalDistance = 0;
      let totalDuration = 0;

      if (Array.isArray(route.legs)) {
        for (const leg of route.legs) {
          totalDistance += leg.distance?.value || 0;
          totalDuration += leg.duration?.value || 0;
        }
      }

      return {
        points,
        distanceMeters: Math.round(totalDistance),
        durationSeconds: Math.round(totalDuration),
        provider: "google",
        routeType: "road",
        isVerifiedRoad: true,
        isApproximate: false,
        straightLineDistanceMeters: straightDist,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

export class OrsRouteProvider implements IRouteProvider {
  readonly name = "ors";

  constructor(private apiKey: string) {}

  async calculateRoute(waypoints: Array<{ lat: number; lng: number }>): Promise<RouteResult> {
    const valid = (waypoints || []).filter(isValidWaypoint);
    if (valid.length < 2) {
      return new DirectHaversineFallbackProvider().calculateRoute(valid);
    }

    const straightDist = computeStraightLineDistanceMeters(valid);
    if (straightDist < DOORSTEP_THRESHOLD_METERS) {
      return buildDoorstepResult(valid);
    }

    const url = "https://api.openrouteservice.org/v2/directions/driving-car/geojson";
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS);

    try {
      const res = await fetch(url, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: this.apiKey,
        },
        body: JSON.stringify({
          // ORS coordinates format: [lng, lat]
          coordinates: valid.map((w) => [w.lng, w.lat]),
        }),
      });

      if (!res.ok) {
        throw new Error(`ORS HTTP ${res.status}: ${res.statusText}`);
      }

      const json = (await res.json()) as any;
      const feature = json.features?.[0];
      const rawCoords: [number, number][] = feature?.geometry?.coordinates;
      if (!rawCoords || rawCoords.length < 2) {
        throw new Error("No route found in ORS response");
      }

      const points = normalizePolyline(rawCoords);
      if (points.length < 2) {
        throw new Error("ORS returned fewer than 2 valid polyline coordinates");
      }

      const summary = feature?.properties?.summary || {};

      return {
        points,
        distanceMeters: Math.round(summary.distance || 0),
        durationSeconds: Math.round(summary.duration || 0),
        provider: "ors",
        routeType: "road",
        isVerifiedRoad: true,
        isApproximate: false,
        straightLineDistanceMeters: straightDist,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

export class RoutingService implements IRouteProvider {
  private fallbackProvider: IRouteProvider;
  private providers: IRouteProvider[];
  private cache = new Map<string, { result: RouteResult; expiresAt: number }>();

  constructor(providers?: IRouteProvider[], fallbackProvider?: IRouteProvider) {
    this.fallbackProvider = fallbackProvider ?? new DirectHaversineFallbackProvider();

    if (providers && providers.length > 0) {
      this.providers = providers;
      return;
    }

    const env = loadEnv();
    const googleKey = env.GOOGLE_MAPS_API_KEY || env.GOOGLE_DIRECTIONS_API_KEY;
    const osrmProvider = new OsrmRouteProvider(env.OSRM_BASE_URL);
    const chain: IRouteProvider[] = [];

    if ((env.ROUTING_PROVIDER === "google" || googleKey) && googleKey) {
      chain.push(new GoogleRouteProvider(googleKey));
      if (env.ORS_API_KEY) {
        chain.push(new OrsRouteProvider(env.ORS_API_KEY));
      }
      chain.push(osrmProvider);
    } else if (env.ROUTING_PROVIDER === "ors" && env.ORS_API_KEY) {
      chain.push(new OrsRouteProvider(env.ORS_API_KEY));
      chain.push(osrmProvider);
    } else {
      chain.push(osrmProvider);
    }

    this.providers = chain;
  }

  clearCache(): void {
    this.cache.clear();
  }

  private getCacheKey(waypoints: Array<{ lat: number; lng: number }>): string {
    return waypoints.map((w) => `${w.lat.toFixed(4)},${w.lng.toFixed(4)}`).join(";");
  }

  private setCache(key: string, result: RouteResult): void {
    if (this.cache.size >= ROUTE_CACHE_MAX_ENTRIES) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(key, {
      result,
      expiresAt: Date.now() + ROUTE_CACHE_TTL_MS,
    });
  }

  async calculateRoute(waypoints: Array<{ lat: number; lng: number }>): Promise<RouteResult> {
    const valid = (waypoints || []).filter(isValidWaypoint);
    if (valid.length < 2) {
      return this.fallbackProvider.calculateRoute(valid);
    }

    const straightDist = computeStraightLineDistanceMeters(valid);
    if (straightDist < DOORSTEP_THRESHOLD_METERS) {
      return buildDoorstepResult(valid);
    }

    const cacheKey = this.getCacheKey(valid);
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result;
    }

    const attemptedProviders: string[] = [];

    for (const provider of this.providers) {
      const providerLabel = provider.name || provider.constructor?.name || "provider";
      attemptedProviders.push(providerLabel);

      try {
        const result = await provider.calculateRoute(valid);
        const isDoorstep = result.routeType === "doorstep";
        const isVerifiedRoad =
          typeof result.isVerifiedRoad === "boolean"
            ? result.isVerifiedRoad
            : result.provider !== "haversine" && result.points.length >= 2;

        if (isDoorstep) {
          return {
            ...result,
            attemptedProviders: [...attemptedProviders],
          };
        }

        if (isVerifiedRoad && result.points.length >= 2) {
          const normalized: RouteResult = {
            ...result,
            routeType: "road",
            isVerifiedRoad: true,
            isApproximate: false,
            straightLineDistanceMeters: result.straightLineDistanceMeters ?? straightDist,
            attemptedProviders: [...attemptedProviders],
          };
          this.setCache(cacheKey, normalized);
          return normalized;
        }

        log.warn("Routing provider returned non-road fallback; trying next provider", {
          context: "routing-service",
          provider: providerLabel,
          returnedProvider: result.provider,
          waypointsCount: valid.length,
        });
      } catch (err) {
        log.warn("Routing provider failed or timed out; trying next provider", {
          context: "routing-service",
          provider: providerLabel,
          error: (err as Error).message,
          waypointsCount: valid.length,
        });
      }
    }

    const fallback = await this.fallbackProvider.calculateRoute(valid);
    return {
      ...fallback,
      routeType: "unavailable",
      isVerifiedRoad: false,
      isApproximate: true,
      straightLineDistanceMeters: fallback.straightLineDistanceMeters ?? straightDist,
      attemptedProviders,
    };
  }
}

export const routingService = new RoutingService();
