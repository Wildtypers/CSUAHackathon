"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ComparisonModal } from "@/components/comparison/ComparisonModal";
import { ForecastTimeline } from "@/components/forecast/ForecastTimeline";
import { Navbar } from "@/components/layout/Navbar";
import { LocationDetails } from "@/components/location/LocationDetails";
import { DataStatusBanner } from "@/components/map/DataStatusBanner";
import { LayerMenu, MapLegend } from "@/components/map/MapControls";
import { MethodologyModal } from "@/components/methodology/MethodologyModal";
import { SearchSidebar } from "@/components/search/SearchSidebar";
import {
  customForecast,
  defaultDates,
  FORECAST_HORIZON_HOURS,
  forecastGridResolution,
  isInDemoRegion,
  MAX_RADIUS_MILES,
  SF,
} from "@/data/demo-forecast";
import { rankDemoDestinations, validateSearch } from "@/services/demo-recommendations";
import { defaultOriginLabel, originAreaError, resolveStartingLocation } from "@/services/starting-location";
import type { GeographicCoordinate, MapLayer, SearchPreferences } from "@/types/connectivity";
import { useApiResource } from "@/hooks/useApiResource";
import { DATA_MODE, fetchConnectivity, fetchHeatmap, fetchRecommendations } from "@/services/api";
import { defaultOriginLabel, isSupportedOrigin, resolveStartingLocation } from "@/services/starting-location";
import type { GeographicCoordinate, MapLayer, RecommendRequest, SearchPreferences } from "@/types/connectivity";
import { defaultDates, MAX_RADIUS_MILES, SF } from "@/utils/forecast";

const ConnectivityMap = dynamic(() => import("@/components/map/ConnectivityMap"), {
  ssr: false,
  loading: () => <div className="map-status" role="status">Loading map…</div>,
});

const GRID_RESOLUTION_MILES = 10;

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

function validateSearch({ radius, startDate, endDate, startHour, endHour }: SearchPreferences): string | undefined {
  const { start, end } = defaultDates();
  if (!Number.isFinite(radius) || radius < 1 || radius > MAX_RADIUS_MILES) {
    return `Enter a radius between 1 and ${MAX_RADIUS_MILES} miles.`;
  }
  if (!startDate || !endDate || startDate < start || endDate > end || startDate > endDate) {
    return "Choose travel dates in order within the 72-hour forecast.";
  }
  if (!Number.isInteger(startHour) || !Number.isInteger(endHour) || startHour < 0 || endHour > 24 || startHour >= endHour) {
    return "Choose a required end time after your start time.";
  }
}

function toRequest(preferences: SearchPreferences): RecommendRequest {
  return {
    start: preferences.start,
    radius_miles: preferences.radius,
    start_date: preferences.startDate,
    end_date: preferences.endDate,
    start_hour: preferences.startHour,
    end_hour: preferences.endHour,
    equipment: preferences.equipment,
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
  const [selection, setSelection] = useState<{ point: GeographicCoordinate; id?: string }>();
  const [hour, setHour] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [leftCollapsed, setLeftCollapsed] = useState(() => window.matchMedia("(max-width: 900px)").matches);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [layerOpen, setLayerOpen] = useState(false);
  const [layer, setLayer] = useState<MapLayer>("suitability");
  const [showForecastGrid, setShowForecastGrid] = useState(true);
  const [showMarkers, setShowMarkers] = useState(true);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [methodologyOpen, setMethodologyOpen] = useState(false);

  // One shared forecast dataset: the heatmap defines the timeline, and every
  // view looks up backend-generated hourly predictions by timestamp.
  const heatmap = useApiResource("heatmap", (signal) => fetchHeatmap(GRID_RESOLUTION_MILES, signal));
  const recommendKey = JSON.stringify(appliedPreferences);
  const recommendations = useApiResource(recommendKey, (signal) => fetchRecommendations(toRequest(appliedPreferences), signal));
  const recommendData = recommendations.data;
  const destinations = useMemo(() => recommendData?.destinations ?? [], [recommendData]);
  const selectedItem = destinations.find((item) => item.id === selection?.id);
  const customPointKey = selection && !selectedItem
    ? `${selection.point.latitude.toFixed(5)},${selection.point.longitude.toFixed(5)}` : null;
  const connectivity = useApiResource(customPointKey, (signal) => fetchConnectivity(selection!.point, signal));

  const heatmapData = heatmap.data;
  const times = useMemo(() => heatmapData?.times
    ?? destinations.find((item) => item.hourly.length)?.hourly.map((entry) => entry.time)
    ?? [], [heatmapData, destinations]);
  const hourIndex = Math.min(hour, Math.max(0, times.length - 1));
  const selectedTime = times[hourIndex];
  const requiredTimes = recommendData?.window.required_times ?? [];
  const comparison = destinations.filter((item) => compareIds.includes(item.id));
  const model = heatmapData?.model ?? recommendData?.model ?? connectivity.data?.model;
  const sources = [heatmapData?.forecast, recommendData?.forecast].filter((source) => source !== undefined);

  useEffect(() => {
    if (!playing || times.length === 0) return;
    const timer = window.setInterval(() => {
      setHour((current) => current >= times.length - 1 ? 0 : current + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [playing, times.length]);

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
    const next = { ...filters, start: moved ? point : previous };
    // Unchanged filters re-run the same request, e.g. after a failed fetch.
    if (JSON.stringify(next) === recommendKey) recommendations.retry();
    else setAppliedPreferences(next);
  }

  function pickOrigin(point: GeographicCoordinate) {
    setPickingOrigin(false);
    setLeftCollapsed(false);
    if (!isInDemoRegion(point)) {
      setOriginError(originAreaError);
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
    if (!error) void submitOrigin(preferences);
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
          recommendations={destinations}
          selectedId={selection?.id}
          loading={recommendations.loading || originLoading}
          error={searchError ?? recommendations.error}
          dataMode={DATA_MODE}
          collapsed={leftCollapsed}
          onCollapse={() => setLeftCollapsed((value) => !value)}
          onChange={(value) => { setPreferences(value); setSearchError(undefined); }}
          onSearch={findLocations}
          onSelect={(item) => selectPoint(item, item.id)}
          onCompare={toggleCompare}
          compareIds={compareIds}
        />
        <section className="map-area" aria-label="Connectivity map">
          <ConnectivityMap
            hourIndex={hourIndex}
            selectedTime={selectedTime}
            selectedId={selection?.id}
            destinations={destinations}
            cells={heatmapData?.cells ?? []}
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
          <DataStatusBanner
            mode={DATA_MODE}
            loading={heatmap.loading}
            error={heatmap.error}
            sources={sources}
            onRetry={heatmap.retry}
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
          {showForecastGrid && heatmapData && (
            <MapLegend
              time={selectedTime}
              radius={appliedPreferences.radius}
              resolution={heatmapData.resolution_miles}
              layer={layer}
              mode={DATA_MODE}
            />
          )}
          <ForecastTimeline times={times} hour={hourIndex} playing={playing} onHour={setHour} onPlay={() => setPlaying((value) => !value)} />
        </section>
        <LocationDetails
          item={selectedItem}
          point={selection?.point}
          hourly={selectedItem?.hourly ?? connectivity.data?.hourly}
          loading={!selectedItem && connectivity.loading}
          error={selectedItem ? undefined : connectivity.error}
          onRetry={connectivity.retry}
          times={times}
          requiredTimes={requiredTimes}
          selectedTime={selectedTime}
          hourIndex={hourIndex}
          dataMode={DATA_MODE}
          model={model}
          collapsed={rightCollapsed}
          onCollapse={() => setRightCollapsed((value) => !value)}
          onClose={() => setSelection(undefined)}
          onCompare={addSelectedToCompare}
        />
      </main>
      {comparisonOpen && (
        <ComparisonModal
          items={comparison}
          times={times}
          requiredTimes={requiredTimes}
          rankingRule={recommendData?.ranking_rule}
          hourIndex={hourIndex}
          onClose={() => setComparisonOpen(false)}
          onRemove={toggleCompare}
        />
      )}
      {methodologyOpen && <MethodologyModal model={model} mode={DATA_MODE} onClose={() => setMethodologyOpen(false)} />}
    </div>
  );
}
