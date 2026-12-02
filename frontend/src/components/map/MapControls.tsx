import type { DataMode, MapLayer } from "@/types/connectivity";
import { formatBayAreaTime, riskFor, scoreColor, UNKNOWN_COLOR } from "@/utils/forecast";
import { weatherLayerLegend } from "./map-layer-styles";

const layerNames: Record<MapLayer, string> = {
  suitability: "Starlink suitability",
  precipitation: "Precipitation chance",
  clouds: "Cloud cover",
};

const suitabilityLegend = [
  ...[90, 80, 70, 55, 0].map((score) => ({
    label: score === 0 ? "High risk" : riskFor(score),
    color: scoreColor(score),
  })),
  { label: "Unknown", color: UNKNOWN_COLOR },
];

interface MapLegendProps {
  time?: string;
  radius: number;
  resolution: number;
  layer: MapLayer;
  mode: DataMode;
}

export function MapLegend({ time, radius, resolution, layer, mode }: MapLegendProps) {
  const entries = layer === "suitability" ? suitabilityLegend : weatherLayerLegend;

  return (
    <div className="legend">
      <div className="legend-title"><strong>{layer === "suitability" ? "Weather suitability" : layerNames[layer]}</strong><span>{mode === "demo" ? "DEMO" : "OPEN-METEO"}</span></div>
      <div className="legend-scale">
        {entries.map(({ label, color }) => (
          <div key={label}>
            <i style={{ background: color }} />
            <small>{label}</small>
          </div>
        ))}
      </div>
      <div className="legend-info">
        <span>{resolution} mi display grid (not forecast resolution)</span>
        <span>{time ? formatBayAreaTime(time, { weekday: "short", hour: "numeric" }) : "—"} PT</span>
        <span>{radius} mi search radius · {mode === "demo" ? "Simulated values" : layer === "suitability" ? "Modeled rain attenuation" : "Forecast values"}</span>
      </div>
    </div>
  );
}

interface LayerMenuProps {
  layer: MapLayer;
  showForecastGrid: boolean;
  showDestinations: boolean;
  onGrid: () => void;
  onLayer: (value: MapLayer) => void;
  onMarkers: () => void;
}

const mapLayers: MapLayer[] = ["suitability", "precipitation", "clouds"];

export function LayerMenu({ layer, showForecastGrid, showDestinations, onGrid, onLayer, onMarkers }: LayerMenuProps) {
  return (
    <div className="layer-menu" role="group" aria-label="Map layers">
      <strong>Map layers</strong>
      <button type="button" className={showForecastGrid ? "active" : ""} aria-pressed={showForecastGrid} onClick={onGrid}>
        <span>Forecast grid</span><i />
      </button>
      {mapLayers.map((value) => {
        const active = layer === value && showForecastGrid;
        return (
          <button
            key={value}
            type="button"
            className={active ? "active" : ""}
            aria-pressed={active}
            onClick={() => { onLayer(value); if (!showForecastGrid) onGrid(); }}
          >
            <span>{layerNames[value]}</span><i />
          </button>
        );
      })}
      <button type="button" disabled><span>Terrain</span><small>Unavailable</small></button>
      <button type="button" className={showDestinations ? "active" : ""} aria-pressed={showDestinations} onClick={onMarkers}>
        <span>Destinations</span><i />
      </button>
    </div>
  );
}
