import { useEffect, useState } from "react";
import { MapContainer, TileLayer, Marker, Popup, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import iconUrl from "leaflet/dist/images/marker-icon.png";
import iconRetinaUrl from "leaflet/dist/images/marker-icon-2x.png";
import shadowUrl from "leaflet/dist/images/marker-shadow.png";
import { MapLayerToggle } from "@/components/maps/MapLayerToggle";
import {
  CLOSE_UP_SHOP_ZOOM,
  DEFAULT_MAP_LAYER,
  MAP_LAYERS,
  PASSIVE_EMBED_MAP_OPTIONS,
  type MapLayerType,
} from "@/components/maps/map-layers";

delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl,
  iconUrl,
  shadowUrl,
});

function RecenterMap({ lat, lng, zoom }: { lat: number; lng: number; zoom: number }) {
  const map = useMap();
  useEffect(() => {
    map.setView([lat, lng], zoom, { animate: false });
  }, [map, lat, lng, zoom]);
  return null;
}

export default function VendorMap({
  lat,
  lng,
  businessName,
  address,
}: {
  lat: number;
  lng: number;
  businessName: string;
  address: string;
}) {
  const [currentLayer, setCurrentLayer] = useState<MapLayerType>(DEFAULT_MAP_LAYER);

  return (
    <div className="vegamart-passive-map relative h-full w-full overflow-hidden">
      <MapContainer
        center={[lat, lng]}
        zoom={CLOSE_UP_SHOP_ZOOM}
        zoomControl={PASSIVE_EMBED_MAP_OPTIONS.zoomControl}
        dragging={PASSIVE_EMBED_MAP_OPTIONS.dragging}
        scrollWheelZoom={PASSIVE_EMBED_MAP_OPTIONS.scrollWheelZoom}
        touchZoom={PASSIVE_EMBED_MAP_OPTIONS.touchZoom}
        doubleClickZoom={PASSIVE_EMBED_MAP_OPTIONS.doubleClickZoom}
        boxZoom={PASSIVE_EMBED_MAP_OPTIONS.boxZoom}
        keyboard={PASSIVE_EMBED_MAP_OPTIONS.keyboard}
        style={{ height: "100%", width: "100%" }}
      >
        <RecenterMap lat={lat} lng={lng} zoom={CLOSE_UP_SHOP_ZOOM} />
        <TileLayer
          key={currentLayer}
          attribution={MAP_LAYERS[currentLayer].attribution}
          url={MAP_LAYERS[currentLayer].url}
          subdomains={MAP_LAYERS[currentLayer].subdomains}
          maxZoom={MAP_LAYERS[currentLayer].maxZoom}
        />
        <Marker position={[lat, lng]}>
          <Popup>
            <div className="text-xs font-semibold">{businessName}</div>
            <div className="text-[11px] text-muted-foreground">{address}</div>
          </Popup>
        </Marker>
      </MapContainer>

      {/* Google Maps-style Satellite / Road Map Toggle */}
      <MapLayerToggle
        currentLayer={currentLayer}
        onToggle={setCurrentLayer}
        className="bottom-3 left-3 shadow-md"
      />
    </div>
  );
}
