import { useState, useMemo, useRef, useEffect } from "react";
import { MapContainer, TileLayer, Marker, Popup, Circle, useMap, useMapEvents } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { LocateFixed, Loader2, MapPin } from "lucide-react";
import { MapLayerToggle } from "@/components/maps/MapLayerToggle";
import { MAP_LAYERS, type MapLayerType } from "@/components/maps/map-layers";
import {
  acquirePreciseLocation,
  isValidCoordPair,
  type PreciseLocationReading,
} from "@/lib/precise-location";

interface AddressPinMapProps {
  latitude: number | null;
  longitude: number | null;
  hasPin?: boolean;
  gpsReading?: PreciseLocationReading | null;
  onLocationChange: (lat: number, lng: number) => void;
  onGpsReading?: (reading: PreciseLocationReading) => void;
  onGpsError?: (message: string) => void;
  defaultCity?: string;
  defaultCoords?: { lat: number; lng: number } | null;
}

// Harmless initial map viewing centers (NEVER persisted or treated as selected destinations)
const INITIAL_VIEW_CENTERS: Record<string, [number, number]> = {
  bhilai: [21.1938, 81.3509],
  "bhilai nagar": [21.1938, 81.3509],
  durg: [21.1904, 81.2849],
  raipur: [21.2514, 81.6296],
  bilaspur: [22.0797, 82.1409],
  sakti: [21.9588, 82.9588],
  raigarh: [21.8974, 83.395],
  korba: [22.3595, 82.7501],
  rajnandgaon: [21.0972, 81.0282],
  bengaluru: [12.9716, 77.5946],
};

function MapClickAndPin({
  position,
  hasPin,
  onChange,
}: {
  position: [number, number];
  hasPin: boolean;
  onChange: (pos: [number, number]) => void;
}) {
  const markerRef = useRef<L.Marker>(null);

  useMapEvents({
    click(e) {
      onChange([e.latlng.lat, e.latlng.lng]);
    },
  });

  const eventHandlers = useMemo(
    () => ({
      dragend() {
        const marker = markerRef.current;
        if (marker != null) {
          const latLng = marker.getLatLng();
          onChange([latLng.lat, latLng.lng]);
        }
      },
    }),
    [onChange]
  );

  const pinIcon = useMemo(() => {
    return L.divIcon({
      className: "custom-draggable-pin",
      html: `
        <div style="position: relative; display: flex; flex-direction: column; align-items: center; cursor: grab;">
          <div style="width: 40px; height: 40px; background: linear-gradient(135deg, #ef4444, #b91c1c); border-radius: 9999px; box-shadow: 0 4px 14px rgba(239, 68, 68, 0.6); border: 3px solid #ffffff; display: flex; align-items: center; justify-content: center; font-size: 20px;">
            📍
          </div>
          <div style="width: 0; height: 0; border-left: 6px solid transparent; border-right: 6px solid transparent; border-top: 7px solid #b91c1c; margin-top: -1px;"></div>
        </div>
      `,
      iconSize: [40, 47],
      iconAnchor: [20, 47],
    });
  }, []);

  if (!hasPin) return null;

  return (
    <Marker
      draggable={true}
      eventHandlers={eventHandlers}
      position={position}
      ref={markerRef}
      icon={pinIcon}
    >
      <Popup minWidth={150}>
        <div className="text-xs p-1 text-center font-bold text-foreground">
          Drag this pin or tap the map to place your exact gate / building entrance.
        </div>
      </Popup>
    </Marker>
  );
}

// Pan only when coordinates jump significantly (avoids fighting manual map panning/zooming)
function PanController({ position }: { position: [number, number] }) {
  const map = useMap();
  const lastKeyRef = useRef("");

  useEffect(() => {
    const key = `${position[0].toFixed(4)},${position[1].toFixed(4)}`;
    if (!lastKeyRef.current) {
      lastKeyRef.current = key;
      return;
    }
    if (lastKeyRef.current === key) return;
    lastKeyRef.current = key;
    map.panTo(position, { animate: true });
  }, [map, position]);

  return null;
}

export function AddressPinMap({
  latitude,
  longitude,
  hasPin,
  gpsReading = null,
  onLocationChange,
  onGpsReading,
  onGpsError,
  defaultCity,
  defaultCoords,
}: AddressPinMapProps) {
  const [currentLayer, setCurrentLayer] = useState<MapLayerType>("satellite");
  const [locating, setLocating] = useState(false);
  const [localGps, setLocalGps] = useState<PreciseLocationReading | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const effectiveGps = gpsReading ?? localGps;
  const hasExplicitPin = hasPin ?? isValidCoordPair(latitude, longitude);

  const cityKey = (defaultCity || "").toLowerCase().trim();
  const initialViewCenter: [number, number] =
    defaultCoords && isValidCoordPair(defaultCoords.lat, defaultCoords.lng)
      ? [defaultCoords.lat, defaultCoords.lng]
      : INITIAL_VIEW_CENTERS[cityKey] || [21.9588, 82.9588];

  const currentPos: [number, number] = isValidCoordPair(latitude, longitude)
    ? [latitude as number, longitude as number]
    : initialViewCenter;

  const handlePinMove = (newPos: [number, number]) => {
    if (!isValidCoordPair(newPos[0], newPos[1])) return;
    onLocationChange(newPos[0], newPos[1]);
  };

  const handleLocateMe = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLocating(true);

    const result = await acquirePreciseLocation({
      signal: controller.signal,
      onReading: (reading) => {
        setLocalGps(reading);
        onGpsReading?.(reading);
      },
    });

    if (controller.signal.aborted) return;
    setLocating(false);

    if (result.ok) {
      setLocalGps(result.reading);
      onGpsReading?.(result.reading);
      if (!hasExplicitPin && result.reading.tier !== "poor") {
        handlePinMove([result.reading.lat, result.reading.lng]);
      }
    } else if (result.reason !== "aborted") {
      onGpsError?.(result.message);
    }
  };

  const gpsDotIcon = useMemo(
    () =>
      L.divIcon({
        className: "gps-detected-dot",
        html: `<div style="width:16px;height:16px;border-radius:9999px;background:#2563eb;border:3px solid #fff;box-shadow:0 0 10px rgba(37,99,235,0.65);"></div>`,
        iconSize: [16, 16],
        iconAnchor: [8, 8],
      }),
    []
  );

  const accuracyColor =
    effectiveGps?.tier === "good"
      ? "#10b981"
      : effectiveGps?.tier === "approximate"
      ? "#f59e0b"
      : "#ef4444";

  return (
    <div
      data-no-ptr
      className="relative w-full h-[260px] sm:h-[300px] rounded-2xl overflow-hidden border border-border bg-muted shadow-inner"
    >
      <MapContainer
        center={currentPos}
        zoom={hasExplicitPin ? 17 : 15}
        scrollWheelZoom={true}
        className="h-full w-full z-0"
      >
        <TileLayer
          key={currentLayer}
          attribution={MAP_LAYERS[currentLayer].attribution}
          url={MAP_LAYERS[currentLayer].url}
          subdomains={MAP_LAYERS[currentLayer].subdomains}
          maxZoom={MAP_LAYERS[currentLayer].maxZoom}
        />

        <PanController position={currentPos} />

        {/* Detected device GPS reading + reported accuracy circle (distinct from confirmed destination pin) */}
        {effectiveGps && isValidCoordPair(effectiveGps.lat, effectiveGps.lng) && (
          <>
            <Circle
              key={`gps-circle-${effectiveGps.tier}-${Math.round(effectiveGps.accuracyMeters)}`}
              center={[effectiveGps.lat, effectiveGps.lng]}
              radius={Math.max(5, Math.min(2000, effectiveGps.accuracyMeters))}
              pathOptions={{
                color: accuracyColor,
                fillColor: accuracyColor,
                fillOpacity: 0.14,
                weight: 1.5,
              }}
            />
            <Marker position={[effectiveGps.lat, effectiveGps.lng]} icon={gpsDotIcon}>
              <Popup minWidth={140}>
                <div className="text-xs p-1 text-center font-semibold">
                  Detected device GPS (±{Math.round(effectiveGps.accuracyMeters)} m)
                </div>
              </Popup>
            </Marker>
          </>
        )}

        <MapClickAndPin position={currentPos} hasPin={hasExplicitPin} onChange={handlePinMove} />
      </MapContainer>

      <MapLayerToggle
        currentLayer={currentLayer}
        onToggle={setCurrentLayer}
        className="bottom-2.5 left-2.5 shadow-md scale-90"
      />

      <button
        type="button"
        onClick={handleLocateMe}
        disabled={locating}
        className="absolute bottom-2.5 right-2.5 z-[400] bg-card/95 hover:bg-card active:scale-95 text-foreground border border-border shadow-md px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-60"
        title="Detect fresh high-accuracy device GPS"
      >
        {locating ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
        ) : (
          <LocateFixed className="h-3.5 w-3.5 text-emerald-600" />
        )}
        <span>{locating ? "Locating…" : "My GPS"}</span>
      </button>

      {/* Top instruction & accuracy badge — offset left so Leaflet + / - zoom controls stay clickable */}
      <div className="absolute top-2.5 left-12 right-2.5 z-[400] pointer-events-none flex flex-col items-center gap-1">
        <div className="bg-card/95 backdrop-blur-md border border-border/80 px-2.5 py-1 rounded-full text-[10.5px] sm:text-[11px] font-bold text-foreground shadow-md flex items-center gap-1.5 text-center leading-tight">
          <MapPin className="h-3.5 w-3.5 text-rose-600 shrink-0" />
          <span>
            {hasExplicitPin
              ? "Drag pin or tap map to set your exact gate / entrance"
              : "Viewing area only — tap your exact doorstep to drop a pin"}
          </span>
        </div>
        {effectiveGps && (
          <div
            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border shadow-xs backdrop-blur-md ${
              effectiveGps.tier === "good"
                ? "bg-emerald-50/95 border-emerald-300 text-emerald-800"
                : effectiveGps.tier === "approximate"
                ? "bg-amber-50/95 border-amber-300 text-amber-800"
                : "bg-rose-50/95 border-rose-300 text-rose-800"
            }`}
          >
            GPS ±{Math.round(effectiveGps.accuracyMeters)} m (
            {effectiveGps.tier === "good"
              ? "Good"
              : effectiveGps.tier === "approximate"
              ? "Approximate"
              : "Poor"}
            )
          </div>
        )}
      </div>
    </div>
  );
}
