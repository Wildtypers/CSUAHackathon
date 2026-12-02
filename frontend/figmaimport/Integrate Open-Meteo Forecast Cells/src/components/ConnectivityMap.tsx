import { useEffect, useMemo, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { GeoJSONSource, Map as MapInstance, Marker } from "maplibre-gl";
import { Crosshair, Layers3, LocateFixed, Maximize2, Minus, Plus } from "lucide-react";
import { buildForecastGrid, destinations, gridScore, scoreColor, SF } from "../data";
import type { GeographicCoordinate, GridCell } from "../types";

const OPENFREEMAP_DARK_STYLE = "https://tiles.openfreemap.org/styles/dark";
const OPENFREEMAP_FALLBACK_STYLE = "https://tiles.openfreemap.org/styles/liberty";

maplibregl.setWorkerUrl(maplibreWorkerUrl);

interface Props {
  hour: number;
  selectedId?: string;
  radius: number;
  layer: string;
  showForecastGrid: boolean;
  showDestinations: boolean;
  onSelect: (point: GeographicCoordinate, id?: string) => void;
  onLayerToggle: () => void;
}

function gridGeoJson(cells: GridCell[], hour: number, layer: string): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: cells.map((cell) => {
      const score = gridScore(cell, hour);
      const rainScore = Math.max(38, score - (hour > 25 && hour < 35 ? 15 : 2));
      const displayScore = layer === "precipitation" ? rainScore : layer === "clouds" ? Math.max(45, score - 8) : score;
      return {
        type: "Feature",
        properties: {
          score: displayScore,
          color: scoreColor(displayScore),
          provider: cell.provider,
          resolutionMiles: cell.resolutionMiles,
          latitude: cell.center.latitude,
          longitude: cell.center.longitude,
          forecastHour: hour,
        },
        geometry: { type: "Polygon", coordinates: [cell.polygon] },
      };
    }),
  };
}

function circleGeoJson(center: GeographicCoordinate, radiusMiles: number): GeoJSON.Feature {
  const points = 80;
  const coords = Array.from({ length: points + 1 }, (_, i) => {
    const angle = i / points * Math.PI * 2;
    return [
      center.longitude + Math.cos(angle) * radiusMiles / (69 * Math.cos(center.latitude * Math.PI / 180)),
      center.latitude + Math.sin(angle) * radiusMiles / 69,
    ];
  });
  return { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [coords] } };
}

function improveDarkStyleContrast(map: MapInstance) {
  for (const styleLayer of map.getStyle().layers) {
    if (!("source" in styleLayer) || styleLayer.source !== "openmaptiles") continue;
    const sourceLayer = styleLayer["source-layer"];

    if (styleLayer.type === "fill" && sourceLayer === "water") {
      map.setPaintProperty(styleLayer.id, "fill-color", "#152936");
    } else if (styleLayer.type === "fill" && (sourceLayer === "park" || sourceLayer === "landcover")) {
      map.setPaintProperty(styleLayer.id, "fill-color", "#17231f");
    } else if (styleLayer.type === "fill" && sourceLayer === "landuse" && styleLayer.id.includes("park")) {
      map.setPaintProperty(styleLayer.id, "fill-color", "#18271f");
    } else if (styleLayer.type === "line" && sourceLayer === "transportation") {
      const isMajorRoad = /motorway|trunk|primary/.test(styleLayer.id);
      const isCasing = styleLayer.id.includes("casing");
      map.setPaintProperty(styleLayer.id, "line-color", isCasing ? "#111923" : isMajorRoad ? "#526478" : "#344454");
      map.setPaintProperty(styleLayer.id, "line-opacity", isCasing ? 0.9 : 0.78);
    } else if (styleLayer.type === "line" && sourceLayer === "boundary") {
      map.setPaintProperty(styleLayer.id, "line-color", "#516274");
      map.setPaintProperty(styleLayer.id, "line-opacity", 0.55);
    } else if (styleLayer.type === "symbol") {
      const isWaterLabel = sourceLayer === "water_name" || sourceLayer === "waterway";
      map.setPaintProperty(styleLayer.id, "text-color", isWaterLabel ? "#7698b0" : "#a8b4c1");
      map.setPaintProperty(styleLayer.id, "text-halo-color", "#0b1017");
      map.setPaintProperty(styleLayer.id, "text-halo-width", 1);
    }
  }
}

export default function ConnectivityMap({ hour, selectedId, radius, layer, showForecastGrid, showDestinations, onSelect, onLayerToggle }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapInstance | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const onSelectRef = useRef(onSelect);
  const forecastCells = useMemo(() => buildForecastGrid(SF, radius), [radius]);
  onSelectRef.current = onSelect;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      center: [-122.4194, 37.7749],
      zoom: 8.5,
      minZoom: 7,
      maxZoom: 14,
      attributionControl: {
        compact: true,
        customAttribution: [
          '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>',
          '© <a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a>',
        ],
      },
      style: OPENFREEMAP_DARK_STYLE,
    });
    mapRef.current = map;
    let baseStyleReady = false;
    let usingFallbackStyle = false;
    map.on("style.load", () => {
      if (!usingFallbackStyle) improveDarkStyleContrast(map);
      baseStyleReady = true;
    });
    map.on("error", () => {
      if (!baseStyleReady && !usingFallbackStyle) {
        usingFallbackStyle = true;
        map.setStyle(OPENFREEMAP_FALLBACK_STYLE);
      }
    });
    map.on("load", () => {
      map.addSource("radius", { type: "geojson", data: circleGeoJson(SF, radius) });
      map.addLayer({ id: "radius-fill", type: "fill", source: "radius", paint: { "fill-color": "#38BDF8", "fill-opacity": 0.025 } });
      map.addLayer({ id: "radius-line", type: "line", source: "radius", paint: { "line-color": "#38BDF8", "line-opacity": 0.45, "line-width": 1.2, "line-dasharray": [3, 3] } });
      map.addSource("suitability", { type: "geojson", data: gridGeoJson(forecastCells, hour, layer) });
      map.addLayer({
        id: "suitability-fill",
        type: "fill",
        source: "suitability",
        layout: { visibility: showForecastGrid ? "visible" : "none" },
        paint: { "fill-color": ["get", "color"], "fill-opacity": 0.24, "fill-outline-color": "rgba(255,255,255,.09)" },
      });
      map.on("click", (event) => onSelectRef.current({ latitude: event.lngLat.lat, longitude: event.lngLat.lng }));
    });
    return () => {
      markersRef.current.forEach((marker) => marker.remove());
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const refresh = () => {
      (map.getSource("suitability") as GeoJSONSource | undefined)?.setData(gridGeoJson(forecastCells, hour, layer));
      (map.getSource("radius") as GeoJSONSource | undefined)?.setData(circleGeoJson(SF, radius));
      if (map.getLayer("suitability-fill")) {
        map.setLayoutProperty("suitability-fill", "visibility", showForecastGrid ? "visible" : "none");
      }
    };
    map.isStyleLoaded() ? refresh() : map.once("load", refresh);
  }, [forecastCells, hour, layer, radius, showForecastGrid]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current = [];
    if (!showDestinations) return;
    destinations.forEach((destination) => {
      const score = destination.forecast[hour]?.score ?? destination.score;
      const node = document.createElement("button");
      node.className = `map-marker${selectedId === destination.id ? " is-selected" : ""}`;
      node.style.setProperty("--marker-color", scoreColor(score));
      node.setAttribute("aria-label", `Select ${destination.name}`);
      node.innerHTML = `<span>${score}</span>`;
      node.addEventListener("click", (event) => {
        event.stopPropagation();
        onSelectRef.current(destination, destination.id);
      });
      markersRef.current.push(new maplibregl.Marker({ element: node, anchor: "center" }).setLngLat([destination.longitude, destination.latitude]).addTo(map));
    });
  }, [hour, selectedId, showDestinations]);

  useEffect(() => {
    const selected = destinations.find((item) => item.id === selectedId);
    if (selected) mapRef.current?.easeTo({ center: [selected.longitude, selected.latitude], zoom: 10, duration: 900 });
  }, [selectedId]);

  const recenter = () => mapRef.current?.easeTo({ center: [-122.4194, 37.7749], zoom: 8.5, duration: 700 });
  const fullscreen = () => containerRef.current?.parentElement?.requestFullscreen?.();

  return (
    <div className="map-wrap">
      <div ref={containerRef} className="map-canvas" />
      <div className="map-tools">
        <button onClick={() => mapRef.current?.zoomIn()} aria-label="Zoom in"><Plus size={16} /></button>
        <button onClick={() => mapRef.current?.zoomOut()} aria-label="Zoom out"><Minus size={16} /></button>
        <span />
        <button onClick={recenter} aria-label="Recenter on San Francisco"><LocateFixed size={16} /></button>
        <button onClick={fullscreen} aria-label="Fullscreen"><Maximize2 size={16} /></button>
      </div>
      <button className="layer-trigger" onClick={onLayerToggle}><Layers3 size={15} /> Layers</button>
      <div className="map-hint"><Crosshair size={13} /> Click anywhere to assess a coordinate</div>
    </div>
  );
}
