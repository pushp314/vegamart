import React from "react";
import { Layers } from "lucide-react";
import { type MapLayerType } from "./map-layers";

interface MapLayerToggleProps {
  currentLayer: MapLayerType;
  onToggle: (nextLayer: MapLayerType) => void;
  className?: string;
}

export function MapLayerToggle({ currentLayer, onToggle, className = "" }: MapLayerToggleProps) {
  const isSatellite = currentLayer === "satellite";

  return (
    <button
      type="button"
      onClick={() => onToggle(isSatellite ? "streets" : "satellite")}
      className={`group absolute z-[400] overflow-hidden rounded-xl border-2 border-white/90 bg-white shadow-md backdrop-blur-xs transition-all hover:scale-105 hover:shadow-lg active:scale-95 dark:border-slate-800 dark:bg-slate-900 ${className}`}
      title={isSatellite ? "Switch to OpenStreetMap Roads view" : "Switch to Satellite imagery view"}
    >
      <div className="relative flex h-14 w-14 flex-col items-center justify-between p-1">
        {/* Self-contained preview graphic (avoids unofficial external tile thumbnail URLs) */}
        <div
          className={`relative h-8 w-12 rounded-md overflow-hidden border shadow-inner transition-all ${
            isSatellite
              ? "border-slate-300 bg-gradient-to-br from-emerald-50 via-amber-50 to-sky-100"
              : "border-slate-700 bg-gradient-to-br from-emerald-950 via-emerald-900 to-slate-900"
          }`}
        >
          {isSatellite ? (
            <svg viewBox="0 0 48 32" className="h-full w-full" aria-hidden="true">
              <path d="M0 24 Q18 18 48 8" stroke="#f59e0b" strokeWidth="3" fill="none" />
              <path d="M12 0 L28 32" stroke="#cbd5e1" strokeWidth="2.5" fill="none" />
              <rect x="4" y="4" width="10" height="8" rx="1" fill="#86efac" opacity="0.7" />
              <rect x="30" y="18" width="12" height="10" rx="1" fill="#93c5fd" opacity="0.6" />
            </svg>
          ) : (
            <svg viewBox="0 0 48 32" className="h-full w-full" aria-hidden="true">
              <circle cx="14" cy="14" r="9" fill="#166534" opacity="0.8" />
              <circle cx="34" cy="20" r="10" fill="#14532d" opacity="0.85" />
              <path d="M0 28 Q22 14 48 6" stroke="#94a3b8" strokeWidth="1.2" opacity="0.65" fill="none" />
            </svg>
          )}
          <div className="absolute top-0.5 left-0.5 rounded-full bg-black/60 p-0.5 text-white backdrop-blur-xs shadow-xs">
            <Layers className="h-2 w-2" />
          </div>
        </div>

        <span className="text-[10px] font-bold tracking-tight text-slate-700 dark:text-slate-200 leading-tight">
          {isSatellite ? "Roads" : "Satellite"}
        </span>
      </div>
    </button>
  );
}
