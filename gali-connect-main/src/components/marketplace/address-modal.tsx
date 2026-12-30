import { useState, useEffect, useRef, lazy, Suspense } from "react";
import { createPortal } from "react-dom";
import {
  X,
  MapPin,
  Loader2,
  CheckCircle2,
  LocateFixed,
  ExternalLink,
  Link2,
  Compass,
  AlertCircle,
  Sparkles,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useLocation } from "@/hooks/use-location";
import {
  acquirePreciseLocation,
  addressNeedsReconfirmation,
  getAccuracyPolicyMessage,
  isValidCoordPair,
  parseLocationInput,
  type LocationSource,
  type PreciseLocationReading,
} from "@/lib/precise-location";

// Lazy-load interactive map for client-side rendering safety
const AddressPinMap = lazy(() =>
  import("./AddressPinMap").then((m) => ({ default: m.AddressPinMap }))
);

export interface AddressData {
  id?: string;
  label: string;
  full_name: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  pincode: string;
  latitude?: number | null;
  longitude?: number | null;
  map_url?: string | null;
  exact_location?: string | null;
  full_address?: string | null;
  area?: string | null;
  type?: string | null;
  is_default: boolean;
}

interface AddressModalProps {
  open: boolean;
  onClose: () => void;
  onSave: (address: AddressData) => void | Promise<any>;
  initialData?: AddressData | null;
}

type LocationMode = "gps" | "link" | "map";

export function AddressModal({ open, onClose, onSave, initialData }: AddressModalProps) {
  const { selectedCity, activeAddress } = useLocation();

  const initialNeedsConfirm = initialData
    ? addressNeedsReconfirmation(initialData)
    : { needsConfirm: true, reason: "missing" as const };
  const initialHasValidCoords =
    !initialNeedsConfirm.needsConfirm &&
    isValidCoordPair(initialData?.latitude, initialData?.longitude);

  const [label, setLabel] = useState(initialData?.label || "Home");
  const [fullName, setFullName] = useState(initialData?.full_name || "");
  const [phone, setPhone] = useState(initialData?.phone || "");
  const [line1, setLine1] = useState(initialData?.line1 || "");
  const [line2, setLine2] = useState(initialData?.line2 || "");
  const [city, setCity] = useState(initialData?.city || selectedCity || "");
  const [state, setState] = useState(initialData?.state || "");
  const [pincode, setPincode] = useState(initialData?.pincode || "");
  const [latitude, setLatitude] = useState<number | null>(
    initialHasValidCoords ? (initialData!.latitude as number) : null
  );
  const [longitude, setLongitude] = useState<number | null>(
    initialHasValidCoords ? (initialData!.longitude as number) : null
  );
  const [mapCenterHint, setMapCenterHint] = useState<{ lat: number; lng: number } | null>(null);
  const [mapUrl, setMapUrl] = useState<string | null>(
    initialHasValidCoords
      ? initialData?.map_url ??
          `https://www.google.com/maps?q=${initialData!.latitude},${initialData!.longitude}`
      : null
  );
  const [exactLocation, setExactLocation] = useState<string | null>(
    initialData?.exact_location ?? null
  );
  const [locationSource, setLocationSource] = useState<LocationSource | null>(
    initialHasValidCoords ? "legacy" : null
  );
  const [hasConfirmedLocation, setHasConfirmedLocation] = useState<boolean>(initialHasValidCoords);
  const [gpsReading, setGpsReading] = useState<PreciseLocationReading | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [linkWarning, setLinkWarning] = useState<string | null>(null);

  const [locationMode, setLocationMode] = useState<LocationMode>(
    initialNeedsConfirm.needsConfirm && initialData ? "map" : "gps"
  );
  const [pastedLink, setPastedLink] = useState("");
  const [isParsingLink, setIsParsingLink] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [isDefault, setIsDefault] = useState(initialData?.is_default || false);
  const [saving, setSaving] = useState(false);
  const gpsAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      gpsAbortRef.current?.abort();
    };
  }, []);

  // Lock background page scroll while modal is open so touch scrolling stays inside the modal
  useEffect(() => {
    if (!open || typeof document === "undefined") return;
    const prevOverflow = document.body.style.overflow;
    const prevOverscrollY = document.body.style.overscrollBehaviorY;
    document.body.style.overflow = "hidden";
    document.body.style.overscrollBehaviorY = "contain";
    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.overscrollBehaviorY = prevOverscrollY;
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  // Optional reverse geocode helper — fills blank fields only and never alters confirmed coordinates or overwrites typed details.
  const applyPinCoordinates = async (
    lat: number,
    lng: number,
    source: LocationSource,
    options?: { silentToast?: boolean }
  ) => {
    if (!isValidCoordPair(lat, lng)) return;
    setLatitude(lat);
    setLongitude(lng);
    setLocationSource(source);
    setHasConfirmedLocation(false);
    setMapUrl(`https://www.google.com/maps?q=${lat},${lng}`);
    setLinkWarning(null);

    try {
      const res = await api.get<any>(`/locations/reverse-geocode?lat=${lat}&lng=${lng}`);
      const data = res?.data?.data || res?.data;
      if (data && (data.city || data.line1 || data.exact_location)) {
        if (data.line1 && !line1.trim()) setLine1(data.line1);
        if (data.line2 && !line2.trim()) setLine2(data.line2);
        if (data.city && !city.trim()) setCity(data.city);
        if (data.state && !state.trim()) setState(data.state);
        if (data.pincode && !pincode.trim()) setPincode(data.pincode);
        if (data.exact_location) setExactLocation(data.exact_location);
        if (!options?.silentToast) {
          toast.info("Pin updated. Review details and click Confirm Delivery Location.");
        }
        return;
      }
    } catch {
      // Optional reverse-geocoding failure must never invent or alter coordinates.
    }

    setExactLocation(
      source === "manual_pin"
        ? `Manually pinned doorstep: ${lat.toFixed(6)}, ${lng.toFixed(6)}`
        : source === "gps"
        ? `Device GPS pin: ${lat.toFixed(6)}, ${lng.toFixed(6)}`
        : `Shared coordinates: ${lat.toFixed(6)}, ${lng.toFixed(6)}`
    );
    if (!options?.silentToast) {
      toast.info("Pin placed. Click Confirm Delivery Location to lock this doorstep.");
    }
  };

  // Method 1: High-accuracy multi-reading GPS acquisition
  const handleUseCurrentLocation = async () => {
    gpsAbortRef.current?.abort();
    const controller = new AbortController();
    gpsAbortRef.current = controller;

    setIsLocating(true);
    setGpsError(null);

    const result = await acquirePreciseLocation({
      signal: controller.signal,
      onReading: (reading) => {
        setGpsReading(reading);
      },
    });

    if (controller.signal.aborted) return;
    setIsLocating(false);

    if (!result.ok) {
      if (result.reason !== "aborted") {
        setGpsError(result.message);
        toast.error(result.message);
      }
      return;
    }

    const { reading } = result;
    setGpsReading(reading);

    // Never overwrite a manually adjusted gate/building entrance with a subsequent GPS reading.
    if (locationSource === "manual_pin" && isValidCoordPair(latitude, longitude)) {
      toast.info(
        `GPS updated (±${Math.round(reading.accuracyMeters)} m), keeping your manually placed pin.`
      );
      return;
    }

    // Never overwrite a better confirmed reading with a poorer reading.
    if (
      hasConfirmedLocation &&
      gpsReading &&
      reading.accuracyMeters > gpsReading.accuracyMeters
    ) {
      toast.info("Kept your more accurate confirmed location.");
      return;
    }

    if (reading.tier === "poor") {
      setGpsError(getAccuracyPolicyMessage("poor", reading.accuracyMeters));
      setMapCenterHint({ lat: reading.lat, lng: reading.lng });
      toast.warning(getAccuracyPolicyMessage("poor", reading.accuracyMeters));
      return;
    }

    await applyPinCoordinates(reading.lat, reading.lng, "gps", { silentToast: true });
    toast.info(getAccuracyPolicyMessage(reading.tier, reading.accuracyMeters));
  };

  // Method 2: Strict Link / Raw Coordinate Parser (no URL viewport spoofing, no arbitrary Nominatim URL lookup)
  const handleApplyPastedLink = async () => {
    setLinkWarning(null);
    if (!pastedLink.trim()) {
      toast.error("Please paste a Google Maps link, WhatsApp location, or raw coordinates.");
      return;
    }

    setIsParsingLink(true);
    try {
      const parsed = parseLocationInput(pastedLink);

      if (parsed.status === "exact") {
        await applyPinCoordinates(parsed.lat, parsed.lng, "link_explicit");
        setPastedLink("");
        return;
      }

      if (parsed.status === "viewport_only") {
        setMapCenterHint({ lat: parsed.candidateLat, lng: parsed.candidateLng });
        setHasConfirmedLocation(false);
        setLinkWarning(parsed.message);
        setLocationMode("map");
        toast.warning("Link shows a map view center only. Drag the pin to your exact doorstep.");
        return;
      }

      setLinkWarning(parsed.message);
      toast.error(parsed.message);
    } finally {
      setIsParsingLink(false);
    }
  };

  // Method 3: Manual Pin Drop / Drag (always takes authority over GPS)
  const handleMapPinChange = async (lat: number, lng: number) => {
    await applyPinCoordinates(lat, lng, "manual_pin", { silentToast: true });
  };

  const handleConfirmLocation = () => {
    if (!isValidCoordPair(latitude, longitude)) {
      toast.error("Please detect GPS, paste valid coordinates, or tap your exact doorstep on the map first.");
      return;
    }
    setHasConfirmedLocation(true);
    toast.success(
      locationSource === "gps"
        ? "GPS doorstep location confirmed!"
        : locationSource === "manual_pin"
        ? "Manual doorstep pin confirmed!"
        : "Delivery location confirmed!"
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!label || !fullName || !phone || !line1 || !pincode) {
      toast.error("Please fill in all required address fields");
      return;
    }

    if (!isValidCoordPair(latitude, longitude)) {
      toast.error(
        "Please pin your exact delivery location using Live GPS, coordinates, or the map before saving."
      );
      return;
    }

    if (!hasConfirmedLocation) {
      toast.error("Please click 'Confirm Delivery Location' to verify your exact doorstep pin.");
      return;
    }

    setSaving(true);
    try {
      const sourceLabel =
        locationSource === "gps"
          ? `GPS confirmed (±${gpsReading ? Math.round(gpsReading.accuracyMeters) : "?"}m)`
          : locationSource === "manual_pin"
          ? "Manually confirmed doorstep pin"
          : locationSource === "link_explicit"
          ? "Confirmed shared coordinates"
          : null;

      const finalExactLocation = exactLocation
        ? exactLocation.trim().slice(0, 490)
        : sourceLabel
        ? `${sourceLabel}: ${latitude!.toFixed(6)}, ${longitude!.toFixed(6)}`.slice(0, 490)
        : null;

      await onSave({
        id: initialData?.id || `addr_${Date.now()}`,
        label: label.trim().slice(0, 60),
        full_name: fullName.trim().slice(0, 100),
        phone: phone.trim().slice(0, 20),
        line1: line1.trim().slice(0, 200),
        line2: line2 ? line2.trim().slice(0, 200) : "",
        city: (city.trim() || "City").slice(0, 100),
        state: (state.trim() || "State").slice(0, 100),
        pincode: (pincode.trim() || "000000").slice(0, 10),
        latitude,
        longitude,
        map_url: mapUrl
          ? mapUrl.trim().slice(0, 500)
          : `https://www.google.com/maps?q=${latitude},${longitude}`,
        exact_location: finalExactLocation,
        is_default: isDefault,
      });
    } catch {
      // Parent mutation onError handles toast
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      data-no-ptr
      className="fixed inset-0 z-[150] pointer-events-auto flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs animate-fade-in overscroll-contain"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg bg-card border-t sm:border border-border rounded-t-[28px] sm:rounded-3xl shadow-glow max-h-[92dvh] sm:max-h-[90vh] flex flex-col overflow-hidden animate-in slide-in-from-bottom-6 sm:slide-in-from-bottom-2 duration-300">
        {/* Header */}
        <div className="flex items-center justify-between border-b px-5 sm:px-6 py-4 bg-card shrink-0">
          <div className="flex items-center gap-2.5 font-display text-base sm:text-lg font-bold">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-primary/10 text-primary">
              <MapPin className="h-4 w-4" />
            </span>
            <div>
              <div>{initialData ? "Edit Address" : "Add Delivery Address"}</div>
              <p className="text-[11px] font-normal text-muted-foreground">
                Set exact GPS coordinates for hassle-free delivery
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-8 w-8 place-items-center rounded-full hover:bg-muted text-muted-foreground transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form
          id="address-form"
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y px-5 sm:px-6 py-4 space-y-4"
          style={{ WebkitOverflowScrolling: "touch" }}
          onSubmit={handleSubmit}
        >
          {/* STEP 1: COMPULSORY LOCATION SETTER (3 Easy Options) */}
          <div className="rounded-2xl border border-primary/20 bg-primary/5 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-primary">
                <Compass className="h-4 w-4" />
                <span>1. Pin Delivery Location (Required *)</span>
              </div>
              {hasConfirmedLocation && isValidCoordPair(latitude, longitude) ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 text-[10px] font-extrabold px-2 py-0.5 border border-emerald-300 dark:border-emerald-800">
                  <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                  {locationSource === "gps"
                    ? "GPS Confirmed"
                    : locationSource === "manual_pin"
                    ? "Pin Confirmed"
                    : "Confirmed"}
                </span>
              ) : isValidCoordPair(latitude, longitude) ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 text-[10px] font-extrabold px-2 py-0.5 border border-amber-300 dark:border-amber-800">
                  <AlertCircle className="h-3 w-3 text-amber-600" /> Confirm Pin
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 text-[10px] font-extrabold px-2 py-0.5 border border-rose-300 dark:border-rose-800 animate-pulse">
                  <AlertCircle className="h-3 w-3 text-rose-600" /> Required
                </span>
              )}
            </div>

            {/* 3 Option Selector Tabs */}
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-muted/80 rounded-xl border border-border">
              <button
                type="button"
                onClick={() => setLocationMode("gps")}
                className={`py-2 px-1 text-[11px] font-bold rounded-lg transition-all flex items-center justify-center gap-1 ${
                  locationMode === "gps"
                    ? "bg-card text-foreground shadow-xs border border-border"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <LocateFixed className="h-3.5 w-3.5 text-emerald-600" />
                <span>Live GPS</span>
              </button>

              <button
                type="button"
                onClick={() => setLocationMode("link")}
                className={`py-2 px-1 text-[11px] font-bold rounded-lg transition-all flex items-center justify-center gap-1 ${
                  locationMode === "link"
                    ? "bg-card text-foreground shadow-xs border border-border"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                title="Paste Google Maps link or coordinates (great for ordering for friends)"
              >
                <Link2 className="h-3.5 w-3.5 text-blue-600" />
                <span>Paste Link / Friend</span>
              </button>

              <button
                type="button"
                onClick={() => setLocationMode("map")}
                className={`py-2 px-1 text-[11px] font-bold rounded-lg transition-all flex items-center justify-center gap-1 ${
                  locationMode === "map"
                    ? "bg-card text-foreground shadow-xs border border-border"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <MapPin className="h-3.5 w-3.5 text-rose-600" />
                <span>Pin on Map</span>
              </button>
            </div>

            {/* TAB CONTENT 1: Live GPS */}
            {locationMode === "gps" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3 bg-card p-3 rounded-xl border border-border/70 shadow-2xs">
                  <div className="text-xs">
                    <div className="font-bold text-foreground">Detect My Current Location</div>
                    <p className="text-[11px] text-muted-foreground leading-tight mt-0.5">
                      Uses your phone/browser GPS to pinpoint your exact doorstep.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isLocating}
                    onClick={handleUseCurrentLocation}
                    className="shrink-0 flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold px-3.5 py-2 shadow-xs transition-all disabled:opacity-50 cursor-pointer"
                  >
                    {isLocating ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Detecting…
                      </>
                    ) : (
                      <>
                        <LocateFixed className="h-3.5 w-3.5" />
                        <span>{latitude && longitude ? "Update GPS" : "Detect Location"}</span>
                      </>
                    )}
                  </button>
                </div>

                {gpsError && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 p-2.5 text-[11px] font-medium text-amber-900 dark:text-amber-200 flex items-start gap-2">
                    <AlertCircle className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>{gpsError}</span>
                  </div>
                )}

                {/* Show live interactive map preview once GPS reading or pin exists */}
                {(isValidCoordPair(latitude, longitude) || gpsReading) && (
                  <div className="space-y-1.5 bg-card p-2 rounded-xl border border-emerald-500/30 shadow-2xs">
                    <div className="flex items-center justify-between px-1 text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                      <span className="flex items-center gap-1">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Doorstep Pin Drop
                      </span>
                      <span className="text-[10px] text-muted-foreground font-normal">
                        Drag or tap to fine-tune gate
                      </span>
                    </div>
                    <Suspense
                      fallback={
                        <div className="h-[220px] w-full rounded-2xl bg-muted flex items-center justify-center text-xs text-muted-foreground">
                          <Loader2 className="h-5 w-5 animate-spin mr-2" /> Loading map preview…
                        </div>
                      }
                    >
                      <AddressPinMap
                        latitude={latitude}
                        longitude={longitude}
                        hasPin={isValidCoordPair(latitude, longitude)}
                        gpsReading={gpsReading}
                        defaultCity={selectedCity}
                        defaultCoords={
                          mapCenterHint ||
                          (activeAddress?.latitude && activeAddress?.longitude
                            ? { lat: activeAddress.latitude, lng: activeAddress.longitude }
                            : null)
                        }
                        onLocationChange={handleMapPinChange}
                        onGpsReading={(r) => setGpsReading(r)}
                        onGpsError={(msg) => setGpsError(msg)}
                      />
                    </Suspense>
                  </div>
                )}
              </div>
            )}

            {/* TAB CONTENT 2: Paste Google Maps Link / WhatsApp Location / Coordinates */}
            {locationMode === "link" && (
              <div className="space-y-2 bg-card p-3 rounded-xl border border-border/70 shadow-2xs">
                <div className="text-xs">
                  <div className="font-bold text-foreground flex items-center gap-1">
                    <span>Paste Location Link or Coordinates</span>
                    <span className="text-[10px] font-normal text-muted-foreground bg-muted px-1.5 py-0.2 rounded">
                      Order for a Friend
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-tight mt-0.5">
                    Paste a Google Maps link, WhatsApp shared location, or raw coordinates (e.g. <code>21.9588, 82.9588</code>).
                  </p>
                </div>

                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      type="text"
                      value={pastedLink}
                      onChange={(e) => setPastedLink(e.target.value)}
                      placeholder="Paste https://maps.app.goo.gl/... or 21.958, 82.958"
                      className="w-full rounded-xl bg-muted border border-border h-10 px-3 text-xs outline-none focus:border-primary transition-all font-mono"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={isParsingLink || !pastedLink.trim()}
                    onClick={handleApplyPastedLink}
                    className="shrink-0 flex items-center gap-1 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold px-3.5 py-2 shadow-xs transition-all disabled:opacity-50 cursor-pointer"
                  >
                    {isParsingLink ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" /> Apply Pin
                      </>
                    )}
                  </button>
                </div>
                {linkWarning && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 p-2 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-1.5">
                    <AlertCircle className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>{linkWarning}</span>
                  </div>
                )}
              </div>
            )}

            {/* TAB CONTENT 3: Draggable Pin on Interactive Map */}
            {locationMode === "map" && (
              <div className="space-y-2 bg-card p-2 rounded-xl border border-border/70 shadow-2xs">
                {linkWarning && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 p-2 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-1.5">
                    <AlertCircle className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>{linkWarning}</span>
                  </div>
                )}
                {initialNeedsConfirm.needsConfirm && initialData && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 p-2 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-1.5">
                    <AlertCircle className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      This saved address needs doorstep confirmation. Tap your exact building entrance on the map below, then confirm.
                    </span>
                  </div>
                )}
                <Suspense
                  fallback={
                    <div className="h-[260px] w-full rounded-2xl bg-muted flex items-center justify-center text-xs text-muted-foreground">
                      <Loader2 className="h-5 w-5 animate-spin mr-2" /> Loading interactive map…
                    </div>
                  }
                >
                  <AddressPinMap
                    latitude={latitude}
                    longitude={longitude}
                    hasPin={isValidCoordPair(latitude, longitude)}
                    gpsReading={gpsReading}
                    defaultCity={selectedCity}
                    defaultCoords={
                      mapCenterHint ||
                      (activeAddress?.latitude && activeAddress?.longitude
                        ? { lat: activeAddress.latitude, lng: activeAddress.longitude }
                        : null)
                    }
                    onLocationChange={handleMapPinChange}
                    onGpsReading={(r) => setGpsReading(r)}
                    onGpsError={(msg) => setGpsError(msg)}
                  />
                </Suspense>
              </div>
            )}

            {/* Doorstep Verification Card (explicit confirmation required before saving) */}
            {isValidCoordPair(latitude, longitude) && (
              <div
                className={`rounded-xl border p-2.5 space-y-2 text-xs ${
                  hasConfirmedLocation
                    ? "border-emerald-500/30 bg-emerald-500/10"
                    : "border-amber-400/50 bg-amber-50 dark:bg-amber-950/30"
                }`}
              >
                <div className="font-bold flex items-center justify-between gap-2 flex-wrap">
                  <span
                    className={`flex items-center gap-1.5 ${
                      hasConfirmedLocation
                        ? "text-emerald-800 dark:text-emerald-300"
                        : "text-amber-900 dark:text-amber-200"
                    }`}
                  >
                    {hasConfirmedLocation ? (
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertCircle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                    )}
                    <span>
                      {hasConfirmedLocation
                        ? locationSource === "gps"
                          ? "Device GPS Doorstep Confirmed"
                          : locationSource === "manual_pin"
                          ? "Manually Confirmed Doorstep Pin"
                          : locationSource === "link_explicit"
                          ? "Shared Coordinates Confirmed"
                          : "Saved Doorstep Pin"
                        : "Please Confirm Exact Doorstep Pin"}
                    </span>
                  </span>
                  {mapUrl && (
                    <a
                      href={mapUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:underline"
                    >
                      <ExternalLink className="h-3 w-3" /> Check in Maps
                    </a>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground font-mono">
                  <span>
                    {latitude!.toFixed(6)}, {longitude!.toFixed(6)}
                  </span>
                  {gpsReading && locationSource === "gps" && (
                    <span>±{Math.round(gpsReading.accuracyMeters)} m</span>
                  )}
                </div>

                {exactLocation && (
                  <p className="text-[11px] text-muted-foreground leading-tight">
                    {exactLocation}
                  </p>
                )}

                {!hasConfirmedLocation && (
                  <button
                    type="button"
                    onClick={handleConfirmLocation}
                    className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.99] text-white font-bold text-xs py-2 px-3 flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Confirm Delivery Location</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* STEP 2: ADDRESS LABELS & CONTACT */}
          <div className="space-y-3 pt-1">
            <div className="text-xs font-black uppercase tracking-wider text-muted-foreground">
              2. Address & Contact Details
            </div>

            {/* Label selector */}
            <div>
              <div className="mb-1 text-xs font-semibold text-foreground">Address Label</div>
              <div className="flex gap-2">
                {["Home", "Work", "Other"].map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setLabel(tag)}
                    className={`flex-1 rounded-xl border py-2 text-xs font-bold transition-all ${
                      label === tag
                        ? "border-primary bg-primary text-primary-foreground shadow-sm"
                        : "border-border bg-muted text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <div className="mb-1 text-xs font-semibold text-foreground">Recipient Name *</div>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Ketan Dewangan"
                  className="w-full rounded-2xl bg-muted border border-border h-11 px-3.5 text-xs outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
                />
              </label>
              <label className="block">
                <div className="mb-1 text-xs font-semibold text-foreground">Phone Number *</div>
                <input
                  required
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                  className="w-full rounded-2xl bg-muted border border-border h-11 px-3.5 text-xs outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
                />
              </label>
            </div>

            <label className="block">
              <div className="mb-1 text-xs font-semibold text-foreground">
                Flat / House No. / Building *
              </div>
              <input
                required
                value={line1}
                onChange={(e) => setLine1(e.target.value)}
                placeholder="e.g. Near Daily Market, Ward 5"
                className="w-full rounded-2xl bg-muted border border-border h-11 px-3.5 text-xs outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
              />
            </label>

            <label className="block">
              <div className="mb-1 text-xs font-semibold text-foreground">
                Street / Area / Landmark
              </div>
              <input
                value={line2}
                onChange={(e) => setLine2(e.target.value)}
                placeholder="e.g. Jhulkadam Road, Near Hospital"
                className="w-full rounded-2xl bg-muted border border-border h-11 px-3.5 text-xs outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
              />
            </label>

            <div className="grid grid-cols-3 gap-2.5">
              <label className="block col-span-2">
                <div className="mb-1 text-xs font-semibold text-foreground">City & Area *</div>
                <input
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g. Bhilai, Sakti"
                  className="w-full rounded-2xl bg-muted border border-border h-11 px-3.5 text-xs outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
                />
              </label>
              <label className="block">
                <div className="mb-1 text-xs font-semibold text-foreground">Pincode *</div>
                <input
                  required
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value)}
                  placeholder="e.g. 495689"
                  className="w-full rounded-2xl bg-muted border border-border h-11 px-3.5 text-xs outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
                />
              </label>
            </div>

            <label className="flex items-center gap-2.5 pt-1 text-xs font-semibold text-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="h-4 w-4 rounded accent-primary cursor-pointer"
              />
              Make this my default delivery address
            </label>
          </div>
        </form>

        {/* Sticky Footer CTA - Always visible */}
        <div className="p-4 sm:p-5 border-t border-border bg-card/95 backdrop-blur-md sticky bottom-0 z-10 flex gap-2.5 shrink-0 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] pb-[max(1rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-2xl border border-border bg-muted py-3 text-xs font-bold text-muted-foreground hover:bg-card hover:text-foreground transition-all"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="address-form"
            disabled={saving}
            className="flex-[2] rounded-2xl bg-primary text-primary-foreground font-bold text-xs py-3 hover:bg-primary/90 flex items-center justify-center gap-2 shadow-md transition-all disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : initialData ? (
              "Update Address"
            ) : (
              "Save & Pin Address"
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
