import { useState } from "react";
import {
  ArrowDownUp, CalendarDays, ChevronLeft, ChevronRight, CloudRain, Crosshair, Info,
  MapPin, Navigation, Plus, RadioTower, Search, Sun, Target,
} from "lucide-react";
import { MAX_RADIUS_MILES, scoreColor } from "@/data/demo-forecast";
import type { DestinationRecommendation, SearchPreferences } from "@/types/connectivity";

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
  onCollapse: () => void;
  onChange: (value: SearchPreferences) => void;
  onSearch: () => void;
  onSelect: (item: DestinationRecommendation) => void;
  onCompare: (id: string) => void;
  compareIds: string[];
}

export function SearchSidebar({
  preferences, originInput, originLabel, originLoading, originError, onSubmitOrigin, pickingOrigin, onOriginChange, onPickOrigin, recommendations, selectedId, loading, collapsed, error,
  onCollapse, onChange, onSearch, onSelect, onCompare, compareIds,
}: SearchSidebarProps) {
  const [sortByDistance, setSortByDistance] = useState(false);
  const listedRecommendations = sortByDistance
    ? [...recommendations].sort((a, b) => a.distance - b.distance)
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
                  <option value="8">8:00 AM</option><option value="9">9:00 AM</option><option value="10">10:00 AM</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="required-until">Required until</label>
                <select id="required-until" value={preferences.endHour} onChange={(event) => onChange({ ...preferences, endHour: Number(event.target.value) })}>
                  <option value="16">4:00 PM</option><option value="17">5:00 PM</option><option value="18">6:00 PM</option>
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
              {listedRecommendations.length === 0 ? (
                <div className="empty-state"><MapPin size={20} /><p>No candidate locations in this radius.</p></div>
              ) : listedRecommendations.map((item, index) => {
                const inComparison = compareIds.includes(item.id);
                const compareLabel = `${inComparison ? "Remove" : "Add"} ${item.name} ${inComparison ? "from" : "to"} comparison`;
                return (
                  <div key={item.id} className={`destination-card ${selectedId === item.id ? "selected" : ""}`}>
                    <button type="button" className="destination-select" aria-pressed={selectedId === item.id} onClick={() => onSelect(item)}>
                      <span className="rank" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                      <span className="destination-main">
                        <span className="destination-title">
                          <strong>{item.name}</strong>
                          <span title="Average suitability during required hours" style={{ color: scoreColor(item.score) }}>{item.score}</span>
                        </span>
                        <span className="destination-summary">{item.distance.toFixed(1)} mi · {item.risk} conditions</span>
                        <span className="destination-meta">
                          <small><Sun size={11} /> {item.bestHour}</small>
                          <small><CloudRain size={11} /> {item.riskFactor}</small>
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
          <div className="demo-strip"><Info size={12} /> Simulated demonstration forecasts</div>
        </>
      )}
    </aside>
  );
}
