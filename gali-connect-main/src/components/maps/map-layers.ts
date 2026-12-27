export type MapLayerType = "streets" | "satellite" | "osm";

export interface MapLayerConfig {
  id: MapLayerType;
  label: string;
  url: string;
  attribution: string;
  maxZoom: number;
  subdomains: string[];
}

function getEnvTileUrl(key: "VITE_MAP_TILE_URL" | "VITE_SATELLITE_TILE_URL"): string | undefined {
  try {
    const val = import.meta.env?.[key];
    return typeof val === "string" && val.trim().startsWith("https://") ? val.trim() : undefined;
  } catch {
    return undefined;
  }
}

const customStreetTileUrl = getEnvTileUrl("VITE_MAP_TILE_URL");
const customSatelliteTileUrl = getEnvTileUrl("VITE_SATELLITE_TILE_URL");

export const MAP_LAYERS: Record<MapLayerType, MapLayerConfig> = {
  // Properly attributed OpenStreetMap tiles (configurable via VITE_MAP_TILE_URL; no unofficial Google tile scraping)
  streets: {
    id: "streets",
    label: "Roads",
    url: customStreetTileUrl || "https://tile.openstreetmap.de/{z}/{x}/{y}.png",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
    subdomains: ["a", "b", "c"],
  },
  // Esri World Imagery satellite layer with required attribution (configurable via VITE_SATELLITE_TILE_URL)
  satellite: {
    id: "satellite",
    label: "Satellite",
    url:
      customSatelliteTileUrl ||
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution:
      "Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community",
    maxZoom: 19,
    subdomains: ["a", "b", "c"],
  },
  // Standard OpenStreetMap tile server
  osm: {
    id: "osm",
    label: "OpenStreetMap",
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
    subdomains: ["a", "b", "c"],
  },
};

export const DEFAULT_MAP_LAYER: MapLayerType = "satellite";
export const CLOSE_UP_SHOP_ZOOM = 18;

export const PASSIVE_EMBED_MAP_OPTIONS = {
  dragging: false,
  scrollWheelZoom: false,
  touchZoom: false,
  doubleClickZoom: false,
  boxZoom: false,
  keyboard: false,
  zoomControl: true,
} as const;
