"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ComparisonModal } from "@/components/comparison/ComparisonModal";
import { ForecastTimeline } from "@/components/forecast/ForecastTimeline";
import { Navbar } from "@/components/layout/Navbar";
import { LocationDetails } from "@/components/location/LocationDetails";
import { LayerMenu, MapLegend } from "@/components/map/MapControls";
import { MethodologyModal } from "@/components/methodology/MethodologyModal";
import { SearchSidebar } from "@/components/search/SearchSidebar";
import {
  customForecast,
  defaultDates,
  FORECAST_HORIZON_HOURS,
  forecastGridResolution,
  MAX_RADIUS_MILES,
  SF,
} from "@/data/demo-forecast";
import { rankDemoDestinations, validateSearch } from "@/services/demo-recommendations";
import { defaultOriginLabel, isSupportedOrigin, resolveStartingLocation } from "@/services/starting-location";
import type { GeographicCoordinate, MapLayer, SearchPreferences } from "@/types/connectivity";

const ConnectivityMap = dynamic(() => import("@/components/map/ConnectivityMap"), {
  ssr: false,
  loading: () => <div className="map-status" role="status">Loading map…</div>,
});

function initialPreferences(): SearchPreferences {
  const dates = defaultDates();
  return {
    start: SF,
    radius: MAX_RADIUS_MILES,
    startDate: dates.start,
    endDate: dates.end,
    startHour: 9,
    endHour: 17,
    equipment: "starlink",
  };
}

export default function SignalScoutDashboard() {
  const [preferences, setPreferences] = useState(initialPreferences);
  const [appliedPreferences, setAppliedPreferences] = useState(preferences);
  const [originInput, setOriginInput] = useState(defaultOriginLabel);
  const [originLabel, setOriginLabel] = useState(defaultOriginLabel);
  const [originLoading, setOriginLoading] = useState(false);
  const [originError, setOriginError] = useState<string>();
  const originRequest = useRef<AbortController | null>(null);
  const [pickingOrigin, setPickingOrigin] = useState(false);
  const [searchError, setSearchError] = useState<string>();
  const [searching, startSearch] = useTransition();
  const [selection, setSelection] = useState<{ point: GeographicCoordinate; id?: string }>();
  const [hour, setHour] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [leftCollapsed, setLeftCollapsed] = useState(() => window.matchMedia("(max-width: 900px)").matches);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [layerOpen, setLayerOpen] = useState(false);
  const [layer, setLayer] = useState<MapLayer>("suitability");
  const [showForecastGrid, setShowForecastGrid] = useState(false);
  const [showMarkers, setShowMarkers] = useState(true);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [methodologyOpen, setMethodologyOpen] = useState(false);

  const rankedDestinations = useMemo(() => rankDemoDestinations(appliedPreferences), [appliedPreferences]);
  const recommendations = useMemo(() => rankedDestinations.filter(
    (item) => item.distance <= appliedPreferences.radius,
  ), [rankedDestinations, appliedPreferences.radius]);
  const selectedItem = rankedDestinations.find((item) => item.id === selection?.id);
  const selectedForecast = useMemo(() => selectedItem?.forecast
    ?? (selection ? customForecast(selection.point, appliedPreferences.start) : []), [selectedItem, selection, appliedPreferences.start]);
  const comparison = rankedDestinations.filter((item) => compareIds.includes(item.id));

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setHour((current) => current >= FORECAST_HORIZON_HOURS ? 0 : current + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [playing]);

  const selectPoint = useCallback((point: GeographicCoordinate, id?: string) => {
    setSelection({ point, id });
    setRightCollapsed(false);
  }, []);

  useEffect(() => () => originRequest.current?.abort(), []);

  function changeOrigin(value: string) {
    originRequest.current?.abort();
    originRequest.current = null;
    setOriginLoading(false);
    setOriginInput(value);
    setOriginError(undefined);
  }

  function toggleOriginPicker() {
    changeOrigin(originInput);
    setPickingOrigin(!pickingOrigin);
    if (!pickingOrigin && window.matchMedia("(max-width: 900px)").matches) {
      setLeftCollapsed(true);
    }
  }

  function applyOrigin(point: GeographicCoordinate, label: string, filters: SearchPreferences) {
    const previous = appliedPreferences.start;
    const moved = point.latitude !== previous.latitude || point.longitude !== previous.longitude;
    setOriginLabel(label);
    setOriginInput(label);
    setOriginError(undefined);
    setPickingOrigin(false);
    if (moved) setSelection(undefined);
    setAppliedPreferences({ ...filters, start: moved ? point : previous });
  }

  function pickOrigin(point: GeographicCoordinate) {
    setPickingOrigin(false);
    setLeftCollapsed(false);
    if (!isSupportedOrigin(point)) {
      setOriginError(`Choose a starting location within ${MAX_RADIUS_MILES} miles of San Francisco.`);
      return;
    }
    applyOrigin(point, `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`, appliedPreferences);
  }

  async function submitOrigin(filters: SearchPreferences) {
    if (originRequest.current) return;
    if (originInput.trim() === originLabel) {
      applyOrigin(appliedPreferences.start, originLabel, filters);
      return;
    }
    const request = new AbortController();
    originRequest.current = request;
    setOriginLoading(true);
    setOriginError(undefined);
    try {
      const { point, label } = await resolveStartingLocation(originInput, request.signal);
      if (!request.signal.aborted) applyOrigin(point, label, filters);
    } catch (error) {
      if (!request.signal.aborted && error instanceof Error) setOriginError(error.message);
    } finally {
      if (originRequest.current === request) {
        originRequest.current = null;
        setOriginLoading(false);
      }
    }
  }

  function findLocations() {
    const error = validateSearch(preferences);
    setSearchError(error);
    if (!error) startSearch(() => submitOrigin(preferences));
  }

  function toggleCompare(id: string) {
    setCompareIds((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      return current.length < 3 ? [...current, id] : current;
    });
  }

  function addSelectedToCompare() {
    if (!selectedItem) return;
    setCompareIds((current) => current.includes(selectedItem.id) || current.length >= 3
      ? current : [...current, selectedItem.id]);
    setComparisonOpen(true);
  }

  return (
    <div className="app-shell">
      <Navbar onCompare={() => setComparisonOpen(true)} onMethodology={() => setMethodologyOpen(true)} compareCount={compareIds.length} />
      <main className="workspace">
        <SearchSidebar
          preferences={preferences}
          originInput={originInput}
          originLabel={originLabel}
          originLoading={originLoading}
          originError={originError}
          onSubmitOrigin={() => void submitOrigin(appliedPreferences)}
          pickingOrigin={pickingOrigin}
          onOriginChange={changeOrigin}
          onPickOrigin={toggleOriginPicker}
          recommendations={recommendations}
          selectedId={selection?.id}
          loading={searching || originLoading}
          error={searchError}
          collapsed={leftCollapsed}
          onCollapse={() => setLeftCollapsed((value) => !value)}
          onChange={(value) => { setPreferences(value); setSearchError(undefined); }}
          onSearch={findLocations}
          onSelect={(item) => selectPoint(item, item.id)}
          onCompare={toggleCompare}
          compareIds={compareIds}
        />
        <section className="map-area" aria-label="Bay Area connectivity map">
          <ConnectivityMap
            hour={hour}
            selectedId={selection?.id}
            destinations={recommendations}
            origin={appliedPreferences.start}
            pickingOrigin={pickingOrigin}
            onPickOrigin={pickOrigin}
            radius={appliedPreferences.radius}
            layer={layer}
            showForecastGrid={showForecastGrid}
            showDestinations={showMarkers}
            onSelect={selectPoint}
            onLayerToggle={() => setLayerOpen((value) => !value)}
          />
          {layerOpen && (
            <LayerMenu
              layer={layer}
              showForecastGrid={showForecastGrid}
              showDestinations={showMarkers}
              onGrid={() => setShowForecastGrid((value) => !value)}
              onLayer={setLayer}
              onMarkers={() => setShowMarkers((value) => !value)}
            />
          )}
          {showForecastGrid && (
            <MapLegend
              hour={hour}
              radius={appliedPreferences.radius}
              resolution={forecastGridResolution(appliedPreferences.radius)}
              layer={layer}
            />
          )}
          <ForecastTimeline hour={hour} playing={playing} onHour={setHour} onPlay={() => setPlaying((value) => !value)} />
        </section>
        <LocationDetails
          item={selectedItem}
          point={selection?.point}
          forecast={selectedForecast}
          preferences={appliedPreferences}
          hour={hour}
          collapsed={rightCollapsed}
          onCollapse={() => setRightCollapsed((value) => !value)}
          onClose={() => setSelection(undefined)}
          onCompare={addSelectedToCompare}
        />
      </main>
      {comparisonOpen && (
        <ComparisonModal
          items={comparison}
          preferences={appliedPreferences}
          hour={hour}
          onClose={() => setComparisonOpen(false)}
          onRemove={toggleCompare}
        />
      )}
      {methodologyOpen && <MethodologyModal onClose={() => setMethodologyOpen(false)} />}
    </div>
  );
}
