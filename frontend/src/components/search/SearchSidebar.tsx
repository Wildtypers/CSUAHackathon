import { useState } from "react";
import {
  ArrowDownUp, CalendarDays, ChevronLeft, ChevronRight, CloudRain, Crosshair, Info,
  MapPin, Navigation, Plus, RadioTower, Search, Sun, Target,
} from "lucide-react";
import type { DataMode, DestinationRecommendation, SearchPreferences } from "@/types/connectivity";
import { formatBayAreaTime, formatScore, MAX_RADIUS_MILES, scoreColor } from "@/utils/forecast";

interface SearchSidebarProps {
  preferences: SearchPreferences;
  originInput: string;
  originLabel: string;
  originLoading: boolean;
  originError?: string;
  onSubmitOrigin: () => void;
  pickingOrigin: boolean;
  onOriginChange: (value: string) => void;
  onPickOrigin: () => void;
  recommendations: DestinationRecommendation[];
  selectedId?: string;
  loading: boolean;
  collapsed: boolean;
  error?: string;
  dataMode: DataMode;
  onCollapse: () => void;
  onChange: (value: SearchPreferences) => void;
  onSearch: () => void;
  onSelect: (item: DestinationRecommendation) => void;
  onCompare: (id: string) => void;
  compareIds: string[];
}

const peakTime = { weekday: "short", hour: "numeric" } as const;

function elevatedSummary(item: DestinationRecommendation) {
  const hours = item.elevated_risk_periods.reduce((sum, period) => sum + period.hours, 0);
  if (!item.data_complete) return `${item.scored_hours}/${item.required_hours} hrs scored`;
  return hours ? `${hours} elevated-risk hr${hours === 1 ? "" : "s"}` : "No elevated-risk hours";
}

const hourlyOptions = Array.from({ length: 25 }, (_, hour) => ({
  hour,
  label: hour === 24 ? "12:00 AM (next day)" : `${hour % 12 || 12}:00 ${hour < 12 ? "AM" : "PM"}`,
}));

export function SearchSidebar({
  preferences, originInput, originLabel, originLoading, originError, onSubmitOrigin, pickingOrigin, onOriginChange, onPickOrigin,
  recommendations, selectedId, loading, collapsed, error, dataMode,
  onCollapse, onChange, onSearch, onSelect, onCompare, compareIds,
}: SearchSidebarProps) {
  const [sortByDistance, setSortByDistance] = useState(false);
  const listedRecommendations = sortByDistance
    ? [...recommendations].sort((a, b) => a.distance_miles - b.distance_miles)
    : recommendations;

  return (
    <aside className={`left-panel ${collapsed ? "collapsed" : ""}`} aria-label="Location discovery">
      <button
        type="button"
        className="collapse-tab left"
        onClick={onCollapse}
        aria-expanded={!collapsed}
        aria-label={collapsed ? "Expand location discovery" : "Collapse location discovery"}
      >
        {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
      </button>
      {!collapsed && (
        <>
          <div className="panel-scroll">
            <div className="panel-heading">
              <span>Discovery</span>
              <h1>Find your best connection</h1>
              <p>Rank locations by forecast conditions during the hours that matter.</p>
            </div>
            <div className="field">
              <label htmlFor="starting-location">Starting location</label>
              <div className="input-shell">
                <button type="button" aria-label="Set starting location" onClick={onSubmitOrigin} disabled={originLoading}><Search size={14} /></button>
                <input
                  id="starting-location"
                  value={originInput}
                  placeholder="City, address, or coordinates"
                  aria-invalid={!!originError}
                  aria-describedby="starting-location-help starting-location-status"
                  onChange={(event) => onOriginChange(event.target.value)}
                  onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) onSubmitOrigin(); }}
                />
                <button type="button" aria-label="Pick starting location on the map" aria-pressed={pickingOrigin} onClick={onPickOrigin}><Crosshair size={14} /></button>
              </div>
              <p id="starting-location-help" className="field-help">
                {pickingOrigin ? "Click the map to choose your starting point." : "Enter a city, address, or coordinates and press Enter."}
              </p>
              {originError && <p className="search-error" role="alert">{originError}</p>}
              <p id="starting-location-status" className="field-help" role="status">
                {originLoading ? "Looking up starting location…" : `Searching from ${originLabel}`}
              </p>
            </div>
            <div className="field">
              <div className="label-row"><label htmlFor="travel-radius">Travel radius</label><strong>{MAX_RADIUS_MILES} mi max</strong></div>
              <div className="input-shell radius-input">
                <Navigation size={14} />
                <input
                  id="travel-radius"
                  type="number"
                  min="1"
                  max={MAX_RADIUS_MILES}
                  value={preferences.radius}
                  onChange={(event) => {
                    const radius = Math.min(MAX_RADIUS_MILES, Math.max(1, event.target.valueAsNumber || 1));
                    onChange({ ...preferences, radius });
                  }}
                />
                <span>miles</span>
              </div>
              <div className="range-labels"><span>Minimum 1 mi</span><span>Straight-line distance</span><span>Max {MAX_RADIUS_MILES} mi</span></div>
            </div>
            <div className="two-col">
              <div className="field">
                <label htmlFor="travel-start">Travel start</label>
                <div className="input-shell">
                  <CalendarDays size={13} />
                  <input id="travel-start" type="date" value={preferences.startDate} onChange={(event) => onChange({ ...preferences, startDate: event.target.value })} />
                </div>
              </div>
              <div className="field">
                <label htmlFor="travel-end">Travel end</label>
                <div className="input-shell">
                  <CalendarDays size={13} />
                  <input id="travel-end" type="date" value={preferences.endDate} onChange={(event) => onChange({ ...preferences, endDate: event.target.value })} />
                </div>
              </div>
            </div>
            <div className="two-col">
              <div className="field">
                <label htmlFor="required-from">Required from</label>
                <select id="required-from" value={preferences.startHour} onChange={(event) => onChange({ ...preferences, startHour: Number(event.target.value) })}>
                  {hourlyOptions.slice(0, -1).map(({ hour, label }) => (
                    <option key={hour} value={hour}>{label}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="required-until">Required until</label>
                <select id="required-until" value={preferences.endHour} onChange={(event) => onChange({ ...preferences, endHour: Number(event.target.value) })}>
                  {hourlyOptions.slice(1).map(({ hour, label }) => (
                    <option key={hour} value={hour}>{label}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="search-equipment">Equipment</label>
              <button type="button" id="search-equipment" className="equipment-select" aria-label="Starlink satellite internet" disabled>
                <RadioTower size={15} /><span><strong>Starlink</strong><small>Satellite internet</small></span>
              </button>
            </div>
            <button className="primary-button" type="button" onClick={onSearch} disabled={loading}>
              {loading ? <><span className="spinner" /> Analyzing forecast</> : <><Target size={16} /> Find Best Locations</>}
            </button>
            {error && <p className="search-error" role="alert">{error}</p>}
            <div className="recommend-head">
              <div><span>Recommended locations</span><strong>{recommendations.length} within radius</strong></div>
              <button
                type="button"
                aria-label={sortByDistance ? "Sort recommendations by best match" : "Sort recommendations by distance"}
                onClick={() => setSortByDistance((current) => !current)}
              >
                <ArrowDownUp size={13} />{sortByDistance ? "Nearest" : "Best"}
              </button>
            </div>
            <div className="destination-list">
              {loading && listedRecommendations.length === 0 ? (
                <div className="empty-state" role="status"><span className="spinner" /><p>Loading forecasts for candidate locations…</p></div>
              ) : listedRecommendations.length === 0 ? (
                <div className="empty-state"><MapPin size={20} /><p>{error ? "Recommendations are unavailable." : "No candidate locations in this radius."}</p></div>
              ) : listedRecommendations.map((item, index) => {
                const inComparison = compareIds.includes(item.id);
                const compareLabel = `${inComparison ? "Remove" : "Add"} ${item.name} ${inComparison ? "from" : "to"} comparison`;
                return (
                  <div key={item.id} className={`destination-card ${selectedId === item.id ? "selected" : ""}`}>
                    <button type="button" className="destination-select" aria-pressed={selectedId === item.id} onClick={() => onSelect(item)}>
                      <span className="rank" aria-hidden="true">{item.rank === null ? "—" : String(sortByDistance ? index + 1 : item.rank).padStart(2, "0")}</span>
                      <span className="destination-main">
                        <span className="destination-title">
                          <strong>{item.name}</strong>
                          <span title="Minimum hourly suitability during required hours" style={{ color: scoreColor(item.minimum_score) }}>{formatScore(item.minimum_score, 1)}</span>
                        </span>
                        <span className="destination-summary">
                          {item.distance_miles.toFixed(1)} mi · {item.data_complete
                            ? `${item.trip_risk_level} minimum · avg ${formatScore(item.average_score, 1)}`
                            : "Incomplete forecast · not ranked"}
                        </span>
                        <span className="destination-meta">
                          <small><Sun size={11} /> {item.best_time ? formatBayAreaTime(item.best_time, peakTime) : "—"}</small>
                          <small><CloudRain size={11} /> {elevatedSummary(item)}</small>
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className={`compare-plus ${inComparison ? "added" : ""}`}
                      onClick={() => onCompare(item.id)}
                      aria-label={compareLabel}
                      title={compareLabel}
                      disabled={!inComparison && compareIds.length >= 3}
                    >
                      {inComparison ? "✓" : <Plus size={13} />}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="demo-strip"><Info size={12} /> {dataMode === "demo" ? "Simulated demonstration forecasts" : "Open-Meteo forecasts · modeled rain attenuation"}</div>
        </>
      )}
    </aside>
  );
}
