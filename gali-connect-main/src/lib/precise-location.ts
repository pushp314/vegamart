/**
 * Shared Precision Location Acquisition & Link Parsing Utilities for VegaMart.
 *
 * Uses the browser Geolocation API directly with no paid mapping/geocoding APIs.
 * Accuracy thresholds are application guidance policies, not physical GPS guarantees.
 */

export const ACCURACY_POLICY = {
  /** <= 20m: good reading, still requires explicit doorstep pin confirmation. */
  GOOD_MAX_METERS: 20,
  /** 20-50m: approximate reading, requires careful manual pin verification. */
  APPROXIMATE_MAX_METERS: 50,
  /** Readings older than 30s are discarded as stale. */
  MAX_AGE_MS: 30_000,
  /** Bounded default watch timeout so acquisition never hangs indefinitely. */
  DEFAULT_TIMEOUT_MS: 15_000,
} as const;

export type AccuracyTier = "good" | "approximate" | "poor";
export type LocationSource = "gps" | "manual_pin" | "link_explicit" | "legacy";

export interface PreciseLocationReading {
  lat: number;
  lng: number;
  accuracyMeters: number;
  timestamp: number;
  tier: AccuracyTier;
}

export type PreciseLocationErrorReason =
  | "unsupported"
  | "insecure_context"
  | "permission_denied"
  | "unavailable"
  | "timeout"
  | "aborted";

export type PreciseLocationResult =
  | { ok: true; reading: PreciseLocationReading; hadPoorReadingsOnly: boolean }
  | {
      ok: false;
      reason: PreciseLocationErrorReason;
      message: string;
      lastReading?: PreciseLocationReading | null;
    };

export interface AcquirePreciseLocationOptions {
  timeoutMs?: number;
  targetAccuracyMeters?: number;
  maxAgeMs?: number;
  signal?: AbortSignal;
  onReading?: (reading: PreciseLocationReading) => void;
}

/** Known fabricated fallback coordinates historically written by older UI/backend code. */
const KNOWN_PLACEHOLDER_COORDS: Array<{ lat: number; lng: number }> = [
  { lat: 21.9588, lng: 82.9588 },
  { lat: 21.965, lng: 82.965 },
];

export function isValidCoordPair(lat: unknown, lng: unknown): boolean {
  if (typeof lat !== "number" || typeof lng !== "number") return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  if (lat === 0 && lng === 0) return false;
  return true;
}

export function isKnownPlaceholderCoord(lat: number | null | undefined, lng: number | null | undefined): boolean {
  if (!isValidCoordPair(lat, lng)) return false;
  const nLat = lat as number;
  const nLng = lng as number;
  return KNOWN_PLACEHOLDER_COORDS.some(
    (p) => Math.abs(nLat - p.lat) < 0.00001 && Math.abs(nLng - p.lng) < 0.00001
  );
}

export function classifyAccuracy(accuracyMeters: number | null | undefined): AccuracyTier {
  if (typeof accuracyMeters !== "number" || !Number.isFinite(accuracyMeters) || accuracyMeters < 0) {
    return "poor";
  }
  if (accuracyMeters <= ACCURACY_POLICY.GOOD_MAX_METERS) return "good";
  if (accuracyMeters <= ACCURACY_POLICY.APPROXIMATE_MAX_METERS) return "approximate";
  return "poor";
}

export function getAccuracyPolicyMessage(tier: AccuracyTier, accuracyMeters: number): string {
  const rounded = Math.round(accuracyMeters);
  if (tier === "good") {
    return `Good GPS accuracy (±${rounded} m). Please confirm the pin sits on your exact gate or building entrance.`;
  }
  if (tier === "approximate") {
    return `Approximate GPS reading (±${rounded} m). Please drag the pin carefully to your exact doorstep before confirming.`;
  }
  return `Poor GPS accuracy (±${rounded} m). Move near open sky and retry, or drag the pin manually to your doorstep.`;
}

export function isSecureGeolocationContext(): boolean {
  if (typeof window === "undefined") return false;
  if (window.isSecureContext === true) return true;
  const host = window.location?.hostname || "";
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}

/**
 * Acquire the best fresh high-accuracy GPS reading within a bounded timeout.
 * - Uses watchPosition with enableHighAccuracy: true and maximumAge: 0.
 * - Never averages inaccurate readings.
 * - Discards stale, invalid, or (0, 0) readings.
 * - Resolves early once a reading meets targetAccuracyMeters (default 20m).
 * - Cleans up watcher, timer, and AbortSignal listener on every exit path.
 */
export function acquirePreciseLocation(
  options: AcquirePreciseLocationOptions = {}
): Promise<PreciseLocationResult> {
  if (typeof window === "undefined" || typeof navigator === "undefined" || !navigator.geolocation) {
    return Promise.resolve({
      ok: false,
      reason: "unsupported",
      message: "Geolocation is not supported by this browser. Please place the pin manually on the map.",
    });
  }

  if (!isSecureGeolocationContext()) {
    return Promise.resolve({
      ok: false,
      reason: "insecure_context",
      message: "GPS requires a secure HTTPS connection. Please place the pin manually on the map.",
    });
  }

  const timeoutMs = options.timeoutMs ?? ACCURACY_POLICY.DEFAULT_TIMEOUT_MS;
  const targetAccuracyMeters = options.targetAccuracyMeters ?? ACCURACY_POLICY.GOOD_MAX_METERS;
  const maxAgeMs = options.maxAgeMs ?? ACCURACY_POLICY.MAX_AGE_MS;
  const outerSignal = options.signal;

  if (outerSignal?.aborted) {
    return Promise.resolve({
      ok: false,
      reason: "aborted",
      message: "Location detection was cancelled.",
    });
  }

  return new Promise<PreciseLocationResult>((resolve) => {
    let settled = false;
    let watchId: number | null = null;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let bestReading: PreciseLocationReading | null = null;

    const cleanup = () => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      if (watchId !== null) {
        try {
          navigator.geolocation.clearWatch(watchId);
        } catch {
          // ignore cleanup errors
        }
        watchId = null;
      }
      if (outerSignal) {
        outerSignal.removeEventListener("abort", onAbort);
      }
    };

    const finish = (result: PreciseLocationResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const onAbort = () => {
      finish({
        ok: false,
        reason: "aborted",
        message: "Location detection was cancelled.",
        lastReading: bestReading,
      });
    };

    if (outerSignal) {
      outerSignal.addEventListener("abort", onAbort, { once: true });
    }

    timerId = setTimeout(() => {
      if (bestReading) {
        finish({
          ok: true,
          reading: bestReading,
          hadPoorReadingsOnly: bestReading.tier === "poor",
        });
      } else {
        finish({
          ok: false,
          reason: "timeout",
          message: "Timed out waiting for a fresh GPS reading. Move outdoors or drop the pin manually on the map.",
        });
      }
    }, timeoutMs);

    const handlePosition = (pos: GeolocationPosition) => {
      if (settled) return;

      const lat = pos?.coords?.latitude;
      const lng = pos?.coords?.longitude;
      const accuracy = pos?.coords?.accuracy;
      const ts = typeof pos?.timestamp === "number" && Number.isFinite(pos.timestamp)
        ? pos.timestamp
        : Date.now();

      if (!isValidCoordPair(lat, lng)) return;
      if (typeof accuracy !== "number" || !Number.isFinite(accuracy) || accuracy < 0) return;

      // Reject stale readings older than maxAgeMs
      if (Date.now() - ts > maxAgeMs) return;

      const reading: PreciseLocationReading = {
        lat,
        lng,
        accuracyMeters: accuracy,
        timestamp: ts,
        tier: classifyAccuracy(accuracy),
      };

      // Keep strictly the single best (lowest accuracy radius) reading — never average poor readings.
      if (!bestReading || reading.accuracyMeters < bestReading.accuracyMeters) {
        bestReading = reading;
        options.onReading?.(reading);
      }

      if (reading.accuracyMeters <= targetAccuracyMeters) {
        finish({
          ok: true,
          reading,
          hadPoorReadingsOnly: false,
        });
      }
    };

    const handleError = (err: GeolocationPositionError) => {
      if (settled) return;

      if (err.code === 1) {
        finish({
          ok: false,
          reason: "permission_denied",
          message: "Location permission denied. You can still drag the map pin manually to your doorstep.",
          lastReading: bestReading,
        });
        return;
      }

      // If we already have a usable reading when a transient error occurs, wait for timeout or return it.
      if (bestReading) {
        return;
      }

      if (err.code === 2) {
        finish({
          ok: false,
          reason: "unavailable",
          message: "Your device location is currently unavailable. Turn on GPS or drop the pin manually on the map.",
        });
      } else if (err.code === 3) {
        finish({
          ok: false,
          reason: "timeout",
          message: "GPS timed out. Move to an open area and retry, or drop the pin manually on the map.",
        });
      }
    };

    try {
      watchId = navigator.geolocation.watchPosition(handlePosition, handleError, {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: timeoutMs,
      });
    } catch {
      finish({
        ok: false,
        reason: "unavailable",
        message: "Unable to start GPS location detection. Please drop the pin manually on the map.",
      });
    }
  });
}

export type ParsedLocationInput =
  | {
      status: "exact";
      lat: number;
      lng: number;
      kind: "raw_coords" | "geo_uri" | "place_coords" | "query_destination";
      source: "link_explicit";
    }
  | {
      status: "viewport_only";
      candidateLat: number;
      candidateLng: number;
      message: string;
    }
  | {
      status: "short_link";
      message: string;
    }
  | {
      status: "unrecognized";
      message: string;
    };

function parseValidPair(latStr: string | undefined, lngStr: string | undefined): { lat: number; lng: number } | null {
  if (!latStr || !lngStr) return null;
  const lat = Number(latStr);
  const lng = Number(lngStr);
  if (!isValidCoordPair(lat, lng)) return null;
  return { lat, lng };
}

/**
 * Strictly parse pasted location inputs without confusing map viewport centers (@lat,lng)
 * with actual destination pins, and without sending private URLs to third-party geocoders.
 */
export function parseLocationInput(input: string): ParsedLocationInput {
  const trimmed = (input || "").trim();
  if (!trimmed) {
    return {
      status: "unrecognized",
      message: "Please paste a Google Maps link, WhatsApp location, or raw latitude, longitude coordinates.",
    };
  }

  // 1. Shortened map links cannot be expanded safely client-side (avoid SSRF / arbitrary URL fetches).
  if (/^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/maps|bit\.ly|tinyurl\.com)\b/i.test(trimmed)) {
    return {
      status: "short_link",
      message:
        "Short map links cannot be resolved automatically. Open the link in Google Maps, copy the full URL or coordinates, or drag the pin on the map.",
    };
  }

  // 2. geo:lat,lng URI
  const geoMatch = trimmed.match(/^geo:([-+]?\d+(?:\.\d+)?),([-+]?\d+(?:\.\d+)?)/i);
  if (geoMatch) {
    const pair = parseValidPair(geoMatch[1], geoMatch[2]);
    if (pair) {
      return { status: "exact", lat: pair.lat, lng: pair.lng, kind: "geo_uri", source: "link_explicit" };
    }
  }

  const looksLikeUrl = /^https?:\/\//i.test(trimmed) || /\bgoogle\.[^/\s]+\/maps\b/i.test(trimmed);

  // 3. Google Maps URL parsing — prioritize explicit place/pin coordinates BEFORE viewport (@lat,lng)
  if (looksLikeUrl) {
    const candidateUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try {
      const parsedUrl = new URL(candidateUrl);

      // 3a. Exact place pin embedded as !3dLAT!4dLNG (use the last pair if multiple segments exist)
      const placeMatches = [...candidateUrl.matchAll(/!3d([-+]?\d+(?:\.\d+)?)!4d([-+]?\d+(?:\.\d+)?)/g)];
      if (placeMatches.length > 0) {
        const last = placeMatches[placeMatches.length - 1]!;
        const pair = parseValidPair(last[1], last[2]);
        if (pair) {
          return { status: "exact", lat: pair.lat, lng: pair.lng, kind: "place_coords", source: "link_explicit" };
        }
      }

      // 3b. Explicit destination / query parameters (destination, daddr, q, query, ll)
      const paramPriority = ["destination", "daddr", "q", "query", "ll"];
      for (const param of paramPriority) {
        const rawVal = parsedUrl.searchParams.get(param);
        if (!rawVal) continue;
        const decoded = decodeURIComponent(rawVal).trim();
        const match = decoded.match(/^\s*([-+]?\d+(?:\.\d+)?)\s*,\s*([-+]?\d+(?:\.\d+)?)\s*$/);
        if (match) {
          const pair = parseValidPair(match[1], match[2]);
          if (pair) {
            return {
              status: "exact",
              lat: pair.lat,
              lng: pair.lng,
              kind: "query_destination",
              source: "link_explicit",
            };
          }
        }
      }

      // 3c. Viewport center ONLY (@lat,lng) — never silently treat as confirmed doorstep!
      const atMatch = candidateUrl.match(/@([-+]?\d+(?:\.\d+)?),([-+]?\d+(?:\.\d+)?)(?:[,/]|$)/);
      if (atMatch) {
        const pair = parseValidPair(atMatch[1], atMatch[2]);
        if (pair) {
          return {
            status: "viewport_only",
            candidateLat: pair.lat,
            candidateLng: pair.lng,
            message:
              "This Google Maps link only contains a map viewport center, not an exact destination pin. We centered the map nearby — please drag the pin to your exact doorstep and confirm.",
          };
        }
      }
    } catch {
      // fall through to unrecognized below
    }

    return {
      status: "unrecognized",
      message:
        "No exact destination coordinates were found in this link. Copy raw coordinates from Google Maps (e.g. 21.9588, 82.9588) or place the pin directly on the map.",
    };
  }

  // 4. Plain raw coordinate pair or WhatsApp shared-location text containing lat, lng
  const rawMatch = trimmed.match(/^\s*(?:location\s*[:=-]?\s*|gps\s*[:=-]?\s*)?([-+]?\d{1,2}(?:\.\d+)?)[,\s]+([-+]?\d{1,3}(?:\.\d+)?)\s*$/i);
  if (rawMatch) {
    const pair = parseValidPair(rawMatch[1], rawMatch[2]);
    if (pair) {
      return { status: "exact", lat: pair.lat, lng: pair.lng, kind: "raw_coords", source: "link_explicit" };
    }
  }

  return {
    status: "unrecognized",
    message:
      "Could not extract valid latitude/longitude coordinates. Please enter coordinates like '21.9588, 82.9588' or drag the pin directly on the map.",
  };
}

/**
 * Determine whether a saved address coordinate pair needs customer reconfirmation.
 */
export function addressNeedsReconfirmation(address: {
  latitude?: number | string | null;
  longitude?: number | string | null;
} | null | undefined): { needsConfirm: boolean; reason?: "missing" | "invalid" | "placeholder" } {
  if (!address) return { needsConfirm: true, reason: "missing" };
  if (address.latitude == null || address.longitude == null || address.latitude === "" || address.longitude === "") {
    return { needsConfirm: true, reason: "missing" };
  }
  const lat = typeof address.latitude === "string" ? Number(address.latitude) : address.latitude;
  const lng = typeof address.longitude === "string" ? Number(address.longitude) : address.longitude;
  if (!isValidCoordPair(lat, lng)) {
    return { needsConfirm: true, reason: "invalid" };
  }
  if (isKnownPlaceholderCoord(lat, lng)) {
    return { needsConfirm: true, reason: "placeholder" };
  }
  return { needsConfirm: false };
}
