import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Compass, Loader2, MapPin } from "lucide-react";
import { getNearbyPlacesPreview } from "@/lib/api";
import { hasValidCoordinates } from "@/lib/deliverability";

interface NearbyCoveragePreviewProps {
  latitude?: number | string | null;
  longitude?: number | string | null;
  radiusKm: number;
}

export function NearbyCoveragePreview({
  latitude,
  longitude,
  radiusKm,
}: NearbyCoveragePreviewProps) {
  const validCoords = hasValidCoordinates(latitude, longitude);
  const lat = validCoords ? Number(latitude) : 0;
  const lng = validCoords ? Number(longitude) : 0;
  const safeRadius = Number.isFinite(radiusKm) && radiusKm > 0 ? radiusKm : 5;

  const [debouncedRadius, setDebouncedRadius] = useState(safeRadius);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedRadius(safeRadius), 350);
    return () => clearTimeout(timer);
  }, [safeRadius]);

  const { data: res, isLoading } = useQuery({
    queryKey: ["nearbyPlacesPreview", lat.toFixed(3), lng.toFixed(3), debouncedRadius.toFixed(1)],
    queryFn: () => getNearbyPlacesPreview(lat, lng, debouncedRadius),
    enabled: validCoords && debouncedRadius > 0,
    staleTime: 10 * 60 * 1000,
    retry: false,
  });

  if (!validCoords) {
    return null;
  }

  const places = res?.data?.places ?? [];

  return (
    <div className="rounded-2xl border border-border/80 bg-muted/30 p-3.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
          <Compass className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
          <span>Nearby Places Within {safeRadius} km (Informational Preview)</span>
        </div>
        {isLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
      </div>

      {places.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {places.map((p) => (
            <span
              key={`${p.name}-${p.place_type}`}
              className="inline-flex items-center gap-1 rounded-full bg-background border border-border px-2.5 py-0.5 text-[11px] font-medium text-foreground"
            >
              <MapPin className="h-2.5 w-2.5 text-emerald-600" />
              <span>{p.name}</span>
              <span className="text-muted-foreground">({p.distance_km} km)</span>
            </span>
          ))}
        </div>
      ) : !isLoading ? (
        <p className="text-[11px] text-muted-foreground">
          No mapped village or locality names returned for this circle — all customer addresses
          pinned within {safeRadius} km remain automatically covered.
        </p>
      ) : null}

      <p className="text-[10.5px] text-muted-foreground leading-snug">
        Informational preview only: delivery eligibility is determined strictly by straight-line
        coordinate distance (&le; {safeRadius} km), regardless of city, village, or pincode
        boundaries.
      </p>
    </div>
  );
}
