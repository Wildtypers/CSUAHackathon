import { useEffect, useMemo, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import { customForecast, destinations, forecastGridResolution, SF } from "./data";
import { signalScoutApi } from "./api";
import ConnectivityMap from "./components/ConnectivityMap";
import {
  ComparisonModal,
  defaultDates,
  ForecastTimeline,
  LayerMenu,
  LocationDetails,
  MapLegend,
  MethodologyModal,
  Navbar,
  SearchSidebar,
} from "./components/Interface";
import type { DestinationRecommendation, GeographicCoordinate, SearchPreferences } from "./types";

export default function App() {
  const dates = useMemo(defaultDates, []);
  const [preferences, setPreferences] = useState<SearchPreferences>({
    start: SF,
    radius: 50,
    startDate: dates.start,
    endDate: dates.end,
    startHour: 9,
    endHour: 17,
    equipment: "starlink",
  });
  const [recommendations, setRecommendations] = useState(destinations.filter((item) => item.distance <= 50).sort((a, b) => b.score - a.score));
  const [selectedPoint, setSelectedPoint] = useState<GeographicCoordinate>();
  const [selectedId, setSelectedId] = useState<string>();
  const [hour, setHour] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [layerOpen, setLayerOpen] = useState(false);
  const [layer, setLayer] = useState("suitability");
  const [showForecastGrid, setShowForecastGrid] = useState(false);
  const [showMarkers, setShowMarkers] = useState(true);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [methodologyOpen, setMethodologyOpen] = useState(false);

  const selectedItem = destinations.find((item) => item.id === selectedId);
  const selectedForecast = selectedItem?.forecast ?? (selectedPoint ? customForecast(selectedPoint) : []);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => setHour((current) => current >= 72 ? 0 : current + 1), 1000);
    return () => window.clearInterval(timer);
  }, [playing]);

  const findLocations = async () => {
    setLoading(true);
    try {
      const result = await signalScoutApi.recommend(preferences);
      setRecommendations(result);
    } finally {
      setLoading(false);
    }
  };

  const selectDestination = (item: DestinationRecommendation) => {
    setSelectedId(item.id);
    setSelectedPoint(item);
    setRightCollapsed(false);
  };

  const selectMapPoint = (point: GeographicCoordinate, id?: string) => {
    setSelectedPoint(point);
    setSelectedId(id);
    setRightCollapsed(false);
  };

  const toggleCompare = (id: string) => {
    setCompareIds((current) => current.includes(id) ? current.filter((item) => item !== id) : current.length < 3 ? [...current, id] : current);
  };

  const addSelectedToCompare = () => {
    if (!selectedId) return;
    toggleCompare(selectedId);
    setComparisonOpen(true);
  };

  return (
    <div className="app-shell">
      <Navbar onCompare={() => setComparisonOpen(true)} onMethodology={() => setMethodologyOpen(true)} compareCount={compareIds.length} />
      <main className="workspace">
        <SearchSidebar
          preferences={preferences}
          recommendations={recommendations}
          selectedId={selectedId}
          loading={loading}
          collapsed={leftCollapsed}
          onCollapse={() => setLeftCollapsed((value) => !value)}
          onChange={setPreferences}
          onSearch={findLocations}
          onSelect={selectDestination}
          onCompare={toggleCompare}
          compareIds={compareIds}
        />
        <section className="map-area">
          <ConnectivityMap
            hour={hour}
            selectedId={selectedId}
            radius={preferences.radius}
            layer={layer}
            showForecastGrid={showForecastGrid}
            showDestinations={showMarkers}
            onSelect={selectMapPoint}
            onLayerToggle={() => setLayerOpen((value) => !value)}
          />
          {layerOpen && <LayerMenu layer={layer} showForecastGrid={showForecastGrid} showDestinations={showMarkers} onGrid={() => setShowForecastGrid((value) => !value)} onLayer={setLayer} onMarkers={() => setShowMarkers((value) => !value)} />}
          {showForecastGrid && <MapLegend hour={hour} radius={preferences.radius} resolution={forecastGridResolution(preferences.radius)} />}
          <ForecastTimeline hour={hour} playing={playing} onHour={setHour} onPlay={() => setPlaying((value) => !value)} />
        </section>
        <LocationDetails
          item={selectedItem}
          point={selectedPoint}
          forecast={selectedForecast}
          hour={hour}
          collapsed={rightCollapsed}
          onCollapse={() => setRightCollapsed((value) => !value)}
          onClose={() => { setSelectedPoint(undefined); setSelectedId(undefined); }}
          onCompare={addSelectedToCompare}
        />
      </main>
      {comparisonOpen && <ComparisonModal ids={compareIds} onClose={() => setComparisonOpen(false)} onRemove={toggleCompare} />}
      {methodologyOpen && <MethodologyModal onClose={() => setMethodologyOpen(false)} />}
    </div>
  );
}
