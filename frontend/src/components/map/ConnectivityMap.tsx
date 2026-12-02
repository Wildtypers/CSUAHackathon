"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Map as MapLibreMap, Marker, setWorkerUrl } from "maplibre-gl";
import type { GeoJSONSource, LngLat } from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs";
import type { Feature, FeatureCollection, Polygon } from "geojson";
import { Crosshair, Layers3, LocateFixed, Maximize2, Minus, Plus } from "lucide-react";
import type { DestinationRecommendation, GeographicCoordinate, HeatmapCell, MapLayer } from "@/types/connectivity";
import { formatScore, hourAt, scoreColor, SF, UNKNOWN_COLOR } from "@/utils/forecast";
import { weatherLayerColor } from "./map-layer-styles";

const darkStyle = "https://tiles.openfreemap.org/styles/dark";
const fallbackStyle = "https://tiles.openfreemap.org/styles/liberty";
const mapCenter: [number, number] = [SF.longitude, SF.latitude];
const initialZoom = 8.5;
const mapLoadTimeoutMs = 12_000;
const mapLoading = "Loading the Bay Area map…";
const mapUnavailable = "The basemap could not load. Check your connection and reload to try again.";
const mapContextLost = "The browser paused map rendering. Waiting for it to recover…";

interface Props {
  destinations: readonly DestinationRecommendation[];
  cells: readonly HeatmapCell[];
  hourIndex: number;
  selectedTime?: string;
  selectedId?: string;
  origin: GeographicCoordinate;
  pickingOrigin: boolean;
  onPickOrigin: (point: GeographicCoordinate) => void;
  radius: number;
  layer: MapLayer;
  showForecastGrid: boolean;
  showDestinations: boolean;
  onSelect: (point: GeographicCoordinate, id?: string) => void;
  onLayerToggle: () => void;
}

interface DestinationMarker {
  marker: Marker;
  anchor: HTMLDivElement;
  button: HTMLButtonElement;
  scoreLabel: HTMLSpanElement;
  destination: DestinationRecommendation;
}

const layerValues = {
  suitability: "scores",
  precipitation: "precipitation_probability_pct",
  clouds: "cloud_cover_pct",
} as const satisfies Record<MapLayer, keyof HeatmapCell>;

function gridGeoJson(cells: readonly HeatmapCell[], hourIndex: number, layer: MapLayer): FeatureCollection<Polygon> {
  return {
    type: "FeatureCollection",
    features: cells.map((cell) => {
      const value = cell[layerValues[layer]][hourIndex] ?? null;
      const color = value === null ? UNKNOWN_COLOR : layer === "suitability" ? scoreColor(value) : weatherLayerColor(value);
      return {
        type: "Feature",
        properties: {
          value,
          color,
          available: cell.available,
          latitude: cell.latitude,
          longitude: cell.longitude,
          forecastHour: hourIndex,
        },
        geometry: { type: "Polygon", coordinates: [cell.polygon] },
      };
    }),
  };
}

function circleGeoJson(center: GeographicCoordinate, radiusMiles: number): Feature<Polygon> {
  const points = 80;
  const coords = Array.from({ length: points + 1 }, (_, index) => {
    const angle = index / points * Math.PI * 2;
    return [
      center.longitude + Math.cos(angle) * radiusMiles / (69 * Math.cos(center.latitude * Math.PI / 180)),
      center.latitude + Math.sin(angle) * radiusMiles / 69,
    ];
  });
  coords[points] = coords[0];
  return { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [coords] } };
}

function improveDarkStyleContrast(map: MapLibreMap) {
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

export default function ConnectivityMap({
  destinations, cells, hourIndex, selectedTime, selectedId, origin, pickingOrigin, onPickOrigin,
  radius, layer, showForecastGrid, showDestinations, onSelect, onLayerToggle,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<DestinationMarker[]>([]);
  const [status, setStatus] = useState<string | null>(mapLoading);
  const selectedDestination = destinations.find((destination) => destination.id === selectedId);

  const selectCoordinate = useEffectEvent((point: LngLat) => {
    const { lat, lng } = point.wrap();
    const coordinate = { latitude: lat, longitude: lng };
    if (pickingOrigin) onPickOrigin(coordinate);
    else onSelect(coordinate);
  });
  const selectDestination = useEffectEvent((destination: DestinationRecommendation) => {
    if (pickingOrigin) onPickOrigin(destination);
    else onSelect(destination, destination.id);
  });
  const addOverlays = useEffectEvent((map: MapLibreMap) => {
    const radiusSource = map.getSource<GeoJSONSource>("radius");
    if (radiusSource) {
      radiusSource.setData(circleGeoJson(origin, radius));
    } else {
      map.addSource("radius", { type: "geojson", data: circleGeoJson(origin, radius) });
      map.addLayer({ id: "radius-fill", type: "fill", source: "radius", paint: { "fill-color": "#38BDF8", "fill-opacity": 0.025 } });
      map.addLayer({ id: "radius-line", type: "line", source: "radius", paint: { "line-color": "#38BDF8", "line-opacity": 0.45, "line-width": 1.2, "line-dasharray": [3, 3] } });
    }

    const gridData = gridGeoJson(cells, hourIndex, layer);
    const visibility = showForecastGrid ? "visible" : "none";
    const gridSource = map.getSource<GeoJSONSource>("suitability");
    if (gridSource) {
      gridSource.setData(gridData);
      map.setLayoutProperty("suitability-fill", "visibility", visibility);
    } else {
      map.addSource("suitability", { type: "geojson", data: gridData });
      map.addLayer({
        id: "suitability-fill",
        type: "fill",
        source: "suitability",
        layout: { visibility },
        paint: { "fill-color": ["get", "color"], "fill-opacity": 0.24, "fill-outline-color": "rgba(255,255,255,.09)" },
      });
    }
  });

  useEffect(() => {
    if (!containerRef.current) return;
    let map: MapLibreMap;
    try {
      setWorkerUrl(maplibreWorkerUrl);
      map = new MapLibreMap({
        container: containerRef.current,
        center: mapCenter,
        zoom: initialZoom,
        minZoom: 7,
        maxZoom: 14,
        attributionControl: {
          compact: true,
          customAttribution: [
            '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>',
            '© <a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a>',
          ],
        },
      });
    } catch {
      const timer = window.setTimeout(() => {
        setStatus("The map could not start. Use a browser with WebGL 2 and hardware acceleration enabled.");
      }, 0);
      return () => window.clearTimeout(timer);
    }

    mapRef.current = map;
    let usingFallback = false;
    let styleReady = false;
    let ready = false;
    let failed = false;
    let loadTimer: number;

    const tryFallback = () => {
      if (ready || failed) return;
      window.clearTimeout(loadTimer);
      if (usingFallback) {
        failed = true;
        setStatus(mapUnavailable);
        return;
      }
      usingFallback = true;
      styleReady = false;
      loadTimer = window.setTimeout(tryFallback, mapLoadTimeoutMs);
      map.setStyle(fallbackStyle, { diff: false });
    };
    map.on("error", () => {
      if (!styleReady) tryFallback();
    });
    map.on("style.load", () => {
      styleReady = true;
      if (!usingFallback) improveDarkStyleContrast(map);
      addOverlays(map);
    });
    map.on("sourcedata", (event) => {
      if (ready || event.dataType !== "source" || !event.coord || event.source.type !== "vector") return;
      ready = true;
      window.clearTimeout(loadTimer);
      setStatus(null);
    });
    map.on("webglcontextlost", () => setStatus(mapContextLost));
    map.on("idle", () => setStatus((current) => current === mapContextLost ? null : current));
    map.on("click", (event) => {
      if (ready) selectCoordinate(event.lngLat);
    });
    loadTimer = window.setTimeout(tryFallback, mapLoadTimeoutMs);
    map.setStyle(darkStyle);

    return () => {
      window.clearTimeout(loadTimer);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    mapRef.current?.getSource<GeoJSONSource>("radius")?.setData(circleGeoJson(origin, radius));
  }, [origin, radius]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const center: [number, number] = [origin.longitude, origin.latitude];
    const markerElement = document.createElement("div");
    markerElement.className = "map-origin-marker";
    markerElement.setAttribute("role", "img");
    markerElement.setAttribute("aria-label", "Starting location");
    markerElement.title = "Starting location";
    const marker = new Marker({ element: markerElement }).setLngLat(center).addTo(map);
    const current = map.getCenter();
    if (current.lng !== origin.longitude || current.lat !== origin.latitude) {
      map.easeTo({ center, zoom: initialZoom, duration: 700 });
    }
    return () => { marker.remove(); };
  }, [origin]);

  useEffect(() => {
    mapRef.current?.getSource<GeoJSONSource>("suitability")?.setData(gridGeoJson(cells, hourIndex, layer));
  }, [cells, hourIndex, layer]);

  useEffect(() => {
    const map = mapRef.current;
    if (map?.getLayer("suitability-fill")) {
      map.setLayoutProperty("suitability-fill", "visibility", showForecastGrid ? "visible" : "none");
    }
  }, [showForecastGrid]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !showDestinations) return;

    const markers = destinations.map((destination) => {
      const anchor = document.createElement("div");
      anchor.className = "map-marker-anchor";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "map-marker";
      const scoreLabel = document.createElement("span");
      button.append(scoreLabel);
      anchor.append(button);
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        selectDestination(destination);
      });
      const marker = new Marker({ element: anchor, anchor: "center" })
        .setLngLat([destination.longitude, destination.latitude])
        .addTo(map);
      return { marker, anchor, button, scoreLabel, destination };
    });
    markersRef.current = markers;
    return () => {
      markers.forEach(({ marker }) => marker.remove());
      markersRef.current = [];
    };
  }, [destinations, showDestinations]);

  useEffect(() => {
    for (const { anchor, button, scoreLabel, destination } of markersRef.current) {
      const score = hourAt(destination.hourly, selectedTime)?.score ?? null;
      const selected = destination.id === selectedId;
      anchor.classList.toggle("is-selected", selected);
      button.classList.toggle("is-selected", selected);
      button.style.setProperty("--marker-color", scoreColor(score));
      button.setAttribute("aria-label", `Select ${destination.name}, hourly suitability ${score === null ? "unknown" : formatScore(score)}`);
      button.setAttribute("aria-pressed", String(selected));
      scoreLabel.replaceChildren(formatScore(score));
    }
  }, [destinations, selectedTime, selectedId, showDestinations]);

  useEffect(() => {
    if (selectedDestination) {
      mapRef.current?.easeTo({ center: [selectedDestination.longitude, selectedDestination.latitude], zoom: 10, duration: 900 });
    }
  }, [selectedDestination]);

  const recenter = () => mapRef.current?.easeTo({ center: [origin.longitude, origin.latitude], zoom: initialZoom, duration: 700 });
  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await containerRef.current?.closest(".map-area")?.requestFullscreen?.();
      }
    } catch {
      // Some browsers restrict fullscreen in embedded previews.
    }
  };

  return (
    <div className={`map-wrap${pickingOrigin ? " is-picking-origin" : ""}`}>
      <div ref={containerRef} className="map-canvas" role="region" aria-label="Bay Area connectivity map" />
      <div className="map-tools">
        <button type="button" onClick={() => mapRef.current?.zoomIn()} aria-label="Zoom in"><Plus size={16} /></button>
        <button type="button" onClick={() => mapRef.current?.zoomOut()} aria-label="Zoom out"><Minus size={16} /></button>
        <span />
        <button type="button" onClick={recenter} aria-label="Recenter on starting location"><LocateFixed size={16} /></button>
        <button type="button" onClick={toggleFullscreen} aria-label="Toggle fullscreen"><Maximize2 size={16} /></button>
      </div>
      <button type="button" className="layer-trigger" onClick={onLayerToggle}><Layers3 size={15} /> Layers</button>
      {!status && <div className="map-hint"><Crosshair size={13} /> {pickingOrigin ? "Click the map to set the starting point" : "Click anywhere to assess a coordinate"}</div>}
      {status && <div className="map-status" role="status">{status}</div>}
    </div>
  );
}
