import {
  ArrowDownUp, CalendarDays, ChevronLeft, ChevronRight, CircleAlert, Cloud, CloudRain, Compass,
  Crosshair, Gauge, Info, MapPin, Mountain, Navigation, Pause, Play, Plus, RadioTower, Search,
  Settings, Snowflake, Sun, Target, Thermometer, Wind, X, Zap,
} from "lucide-react";
import { useMemo } from "react";
import { destinations, formatForecastTime, forecastStart, riskFor, scoreColor } from "../data";
import type { DestinationRecommendation, GeographicCoordinate, HourlyConnectivityForecast, SearchPreferences } from "../types";
import ForecastChart from "./ForecastChart";

export function Navbar({ onCompare, onMethodology, compareCount }: { onCompare: () => void; onMethodology: () => void; compareCount: number }) {
  return (
    <header className="navbar">
      <div className="brand"><div className="logo"><RadioTower size={17} /></div><strong>SignalScout</strong><span>Beta</span></div>
      <nav><button className="active">Explore</button><button onClick={onCompare}>Compare {compareCount > 0 && <b>{compareCount}</b>}</button><button onClick={onMethodology}>Methodology</button></nav>
      <div className="nav-actions"><button className="equipment"><Zap size={14} /> Starlink <ChevronDown /></button><button className="icon-button"><Settings size={17} /></button></div>
    </header>
  );
}

function ChevronDown() {
  return <svg width="12" height="12" viewBox="0 0 12 12"><path d="m3 4.5 3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>;
}

interface SearchProps {
  preferences: SearchPreferences;
  recommendations: DestinationRecommendation[];
  selectedId?: string;
  loading: boolean;
  collapsed: boolean;
  onCollapse: () => void;
  onChange: (value: SearchPreferences) => void;
  onSearch: () => void;
  onSelect: (item: DestinationRecommendation) => void;
  onCompare: (id: string) => void;
  compareIds: string[];
}

export function SearchSidebar(props: SearchProps) {
  const { preferences: p } = props;
  return (
    <aside className={`left-panel ${props.collapsed ? "collapsed" : ""}`}>
      <button className="collapse-tab left" onClick={props.onCollapse}>{props.collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}</button>
      {!props.collapsed && <>
        <div className="panel-scroll">
          <div className="panel-heading"><span>Discovery</span><h1>Find your best connection</h1><p>Rank locations by forecast conditions during the hours that matter.</p></div>
          <div className="field"><label>Starting location</label><div className="input-shell"><Search size={14} /><input value="San Francisco, CA" readOnly /><button title="Use current location"><Crosshair size={14} /></button></div></div>
          <div className="field">
            <div className="label-row"><label>Travel radius</label><strong>No maximum</strong></div>
            <div className="input-shell radius-input"><Navigation size={14} /><input type="number" min="1" step="5" value={p.radius} onChange={(e) => props.onChange({ ...p, radius: Math.max(1, Number(e.target.value) || 1) })} /><span>miles</span></div>
            <div className="range-labels"><span>Minimum 1 mi</span><span>Straight-line distance</span><span>Uncapped</span></div>
          </div>
          <div className="two-col">
            <div className="field"><label>Travel start</label><div className="input-shell"><CalendarDays size={13} /><input type="date" value={p.startDate} onChange={(e) => props.onChange({ ...p, startDate: e.target.value })} /></div></div>
            <div className="field"><label>Travel end</label><div className="input-shell"><CalendarDays size={13} /><input type="date" value={p.endDate} onChange={(e) => props.onChange({ ...p, endDate: e.target.value })} /></div></div>
          </div>
          <div className="two-col">
            <div className="field"><label>Required from</label><select value={p.startHour} onChange={(e) => props.onChange({ ...p, startHour: Number(e.target.value) })}><option value="9">9:00 AM</option><option value="8">8:00 AM</option><option value="10">10:00 AM</option></select></div>
            <div className="field"><label>Required until</label><select value={p.endHour} onChange={(e) => props.onChange({ ...p, endHour: Number(e.target.value) })}><option value="17">5:00 PM</option><option value="16">4:00 PM</option><option value="18">6:00 PM</option></select></div>
          </div>
          <div className="field"><label>Equipment</label><button className="equipment-select"><RadioTower size={15} /><span><strong>Starlink</strong><small>Satellite internet</small></span><ChevronDown /></button></div>
          <button className="primary-button" onClick={props.onSearch} disabled={props.loading}>{props.loading ? <><span className="spinner" /> Analyzing forecast</> : <><Target size={16} /> Find Best Locations</>}</button>
          <div className="recommend-head"><div><span>Recommended locations</span><strong>{props.recommendations.length} within radius</strong></div><button><ArrowDownUp size={13} /> Best</button></div>
          <div className="destination-list">
            {props.recommendations.length === 0 ? <div className="empty-state"><MapPin size={20} /><p>No candidate locations in this radius.</p></div> :
              props.recommendations.map((item, index) => (
                <div key={item.id} role="button" tabIndex={0} className={`destination-card ${props.selectedId === item.id ? "selected" : ""}`} onClick={() => props.onSelect(item)} onKeyDown={(e) => { if (e.key === "Enter") props.onSelect(item); }}>
                  <div className="rank">{String(index + 1).padStart(2, "0")}</div>
                  <div className="destination-main">
                    <div className="destination-title"><strong>{item.name}</strong><span style={{ color: scoreColor(item.score) }}>{item.score}</span></div>
                    <span>{item.distance.toFixed(1)} mi · {item.risk} conditions</span>
                    <div className="destination-meta"><small><Sun size={11} /> {item.bestWindow}</small><small><CloudRain size={11} /> {item.riskFactor}</small></div>
                  </div>
                  <button className={`compare-plus ${props.compareIds.includes(item.id) ? "added" : ""}`} onClick={(e) => { e.stopPropagation(); props.onCompare(item.id); }} title="Add to comparison">{props.compareIds.includes(item.id) ? "✓" : <Plus size={13} />}</button>
                </div>
              ))}
          </div>
        </div>
        <div className="demo-strip"><Info size={12} /> Simulated demonstration forecasts</div>
      </>}
    </aside>
  );
}

export function ForecastTimeline({ hour, playing, onHour, onPlay }: { hour: number; playing: boolean; onHour: (value: number) => void; onPlay: () => void }) {
  return (
    <div className="timeline">
      <div className="timeline-time"><small>Forecast time</small><strong>{formatForecastTime(hour, { weekday: "short", month: "short", day: "numeric", hour: "numeric" })}</strong></div>
      <div className="timeline-controls"><button onClick={() => onHour(Math.max(0, hour - 1))}><ChevronLeft size={15} /></button><button className="play" onClick={onPlay}>{playing ? <Pause size={15} /> : <Play size={15} fill="currentColor" />}</button><button onClick={() => onHour(Math.min(72, hour + 1))}><ChevronRight size={15} /></button></div>
      <div className="timeline-range"><input type="range" min="0" max="72" value={hour} onChange={(e) => onHour(Number(e.target.value))} /><div><span>Now</span><span>+24h</span><span>+48h</span><span>+72h</span></div></div>
      <div className="time-jumps"><button onClick={() => onHour(0)}>Today</button><button onClick={() => onHour(24)}>+24h</button><button onClick={() => onHour(48)}>+48h</button><button onClick={() => onHour(72)}>+72h</button></div>
    </div>
  );
}

export function MapLegend({ hour, radius, resolution }: { hour: number; radius: number; resolution: number }) {
  const items = [["Excellent", "#22C55E"], ["Good", "#84CC16"], ["Moderate", "#EAB308"], ["Elevated", "#F97316"], ["High risk", "#EF4444"]];
  return <div className="legend"><div className="legend-title"><strong>Weather suitability</strong><span>DEMO</span></div><div className="legend-scale">{items.map(([label, color]) => <div key={label}><i style={{ background: color }} /><small>{label}</small></div>)}</div><div className="legend-info"><span>Open-Meteo-ready · {resolution} mi cells</span><span>{formatForecastTime(hour)}</span><span>{radius} mi radius · Simulated values</span></div></div>;
}

export function LayerMenu({ layer, showForecastGrid, showDestinations, onGrid, onLayer, onMarkers }: { layer: string; showForecastGrid: boolean; showDestinations: boolean; onGrid: () => void; onLayer: (value: string) => void; onMarkers: () => void }) {
  return <div className="layer-menu"><strong>Map layers</strong><button className={showForecastGrid ? "active" : ""} onClick={onGrid}><span>Forecast grid</span><i /></button>{[["suitability", "Starlink suitability"], ["precipitation", "Precipitation"], ["clouds", "Cloud coverage"]].map(([value, label]) => <button className={layer === value && showForecastGrid ? "active" : ""} key={value} onClick={() => { onLayer(value); if (!showForecastGrid) onGrid(); }}><span>{label}</span><i /></button>)}<button disabled><span>Terrain</span><small>Unavailable</small></button><button className={showDestinations ? "active" : ""} onClick={onMarkers}><span>Destinations</span><i /></button></div>;
}

interface DetailsProps {
  item?: DestinationRecommendation;
  point?: GeographicCoordinate;
  forecast: HourlyConnectivityForecast[];
  hour: number;
  collapsed: boolean;
  onCollapse: () => void;
  onClose: () => void;
  onCompare: () => void;
}

export function LocationDetails({ item, point, forecast, hour, collapsed, onCollapse, onClose, onCompare }: DetailsProps) {
  if (!point) return null;
  const current = forecast[hour] ?? forecast[0];
  const score = current?.score ?? 0;
  const risk = riskFor(score);
  const required = forecast.filter((entry) => entry.date.getHours() >= 9 && entry.date.getHours() <= 17);
  const average = Math.round(required.reduce((sum, entry) => sum + entry.score, 0) / required.length);
  const minimum = Math.min(...required.map((entry) => entry.score));
  return (
    <aside className={`right-panel ${collapsed ? "collapsed" : ""}`}>
      <button className="collapse-tab right" onClick={onCollapse}>{collapsed ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}</button>
      {!collapsed && <div className="details-scroll">
        <div className="details-header"><div><span>Location intelligence</span><h2>{item?.name ?? "Custom location"}</h2><code>{point.latitude.toFixed(4)}° N · {Math.abs(point.longitude).toFixed(4)}° W</code></div><button onClick={onClose}><X size={16} /></button></div>
        <div className="score-block">
          <div className="score-gauge" style={{ "--score-color": scoreColor(score), "--score": `${score * 3.6}deg` } as React.CSSProperties}><div><strong>{score}</strong><span>/100</span></div></div>
          <div><span style={{ color: scoreColor(score) }}>{risk} weather suitability</span><p>Weather-related index at {formatForecastTime(hour)}. Not a guarantee of internet service.</p></div>
        </div>
        <section><div className="section-title"><span>Risk factor breakdown</span><small>Selected hour</small></div><div className="risk-list">
          <Risk icon={<CloudRain />} name="Rain attenuation" value={`${current.rain} mm/h`} level={current.rain > 1 ? "Elevated" : "Low"} />
          <Risk icon={<Snowflake />} name="Snow and ice" value="None forecast" level="Low" />
          <Risk icon={<Zap />} name="Thunderstorm risk" value={current.rain > 2.5 ? "Possible" : "None forecast"} level={current.rain > 2.5 ? "Moderate" : "Low"} />
          <Risk icon={<Cloud />} name="Cloud coverage" value={`${current.clouds}%`} level="Informational" />
          <Risk icon={<Mountain />} name="Sky obstructions" value="Not assessed" level="Unavailable" />
        </div></section>
        <section><div className="section-title"><span>72-hour suitability</span><small>9 AM–5 PM highlighted</small></div><ForecastChart data={forecast} hour={hour} /><div className="chart-stats"><div><small>Required hrs avg</small><strong>{average}</strong></div><div><small>Minimum</small><strong>{minimum}</strong></div><div><small>Best window</small><strong>{item?.bestWindow ?? "08:00–12:00"}</strong></div></div></section>
        <section><div className="section-title"><span>Weather metrics</span><small>Simulated</small></div><div className="metric-grid"><Metric icon={<CloudRain />} label="Rain" value={`${current.rain} mm/h`} /><Metric icon={<Thermometer />} label="Temperature" value={`${current.temperature}°F`} /><Metric icon={<CircleAlert />} label="Precipitation" value={`${current.precipitation}%`} /><Metric icon={<Cloud />} label="Cloud cover" value={`${current.clouds}%`} /><Metric icon={<Wind />} label="Wind" value={`${current.wind} mph`} /><Metric icon={<Snowflake />} label="Snowfall" value="0 in" /></div></section>
        <section><div className="section-title"><span>Recommended actions</span></div><ul className="actions-list"><li>Favor the {item?.bestWindow ?? "morning"} forecast window for critical work.</li>{current.rain > 0 ? <li>Precipitation may increase signal attenuation at this hour.</li> : <li>Minimal precipitation-related attenuation is expected.</li>}<li>Confirm an unobstructed view of the sky before setup.</li></ul><button className="secondary-button" onClick={onCompare}><Plus size={15} /> Compare Location</button></section>
      </div>}
    </aside>
  );
}

function Risk({ icon, name, value, level }: { icon: React.ReactNode; name: string; value: string; level: string }) {
  return <div className="risk-row"><span className="risk-icon">{icon}</span><div><strong>{name}</strong><small>{value}</small></div><em>{level}</em></div>;
}

function Metric({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return <div className="metric"><span>{icon}</span><div><small>{label}</small><strong>{value}</strong></div></div>;
}

export function ComparisonModal({ ids, onClose, onRemove }: { ids: string[]; onClose: () => void; onRemove: (id: string) => void }) {
  const items = destinations.filter((item) => ids.includes(item.id));
  const best = items.sort((a, b) => b.score - a.score)[0];
  return <Modal title="Location comparison" subtitle={`${items.length} of 3 locations selected`} onClose={onClose}>
    {items.length < 2 ? <div className="modal-empty"><Gauge size={32} /><h3>Add at least two locations</h3><p>Use the plus buttons in recommendations, then return here to compare forecasts.</p></div> :
      <><div className="comparison-grid">{items.map((item) => <div className={`compare-card ${item.id === best.id ? "winner" : ""}`} key={item.id}>{item.id === best.id && <span className="best-tag">Best match</span>}<button onClick={() => onRemove(item.id)}><X size={13} /></button><h3>{item.name}</h3><strong style={{ color: scoreColor(item.score) }}>{item.score}<small>/100</small></strong><dl><div><dt>Distance</dt><dd>{item.distance.toFixed(1)} mi</dd></div><div><dt>Required hrs avg</dt><dd>{Math.round(item.forecast.filter((f) => f.date.getHours() >= 9 && f.date.getHours() <= 17).reduce((s, f) => s + f.score, 0) / 27)}</dd></div><div><dt>Rain risk</dt><dd>{item.riskFactor}</dd></div><div><dt>Best window</dt><dd>{item.bestWindow}</dd></div><div><dt>Sky obstruction</dt><dd>Not assessed</dd></div></dl></div>)}</div><div className="compare-chart"><ForecastChart data={best.forecast} hour={0} color="#22C55E" /></div><div className="why-best"><Compass size={18} /><div><strong>Why {best.name} ranks first</strong><p>It maintains the strongest average weather suitability during your required hours, with lower simulated precipitation-related attenuation than the other selected locations.</p></div></div></>}
  </Modal>;
}

export function MethodologyModal({ onClose }: { onClose: () => void }) {
  const steps = [["01", "Geographic coordinates"], ["02", "Weather forecasts"], ["03", "Attenuation estimate"], ["04", "Suitability score"], ["05", "Location ranking"]];
  return <Modal title="How SignalScout works" subtitle="MVP scoring methodology" onClose={onClose}><div className="method-pipeline">{steps.map(([n, label], i) => <div key={n}><span>{n}</span><strong>{label}</strong>{i < steps.length - 1 && <ChevronRight />}</div>)}</div><div className="method-copy"><h3>A weather-informed decision tool</h3><p>SignalScout combines geographic coordinates with forecast precipitation and other relevant environmental conditions to estimate weather-related Starlink suitability. Open-Meteo is the intended forecast source for the production service.</p><h3>What the score does not mean</h3><p>Weather suitability is not equivalent to guaranteed internet reliability. Trees, mountains, and buildings can obstruct satellite signals. Network congestion and actual Starlink throughput validation are not included in this MVP.</p><div className="disclosure"><Info size={17} /><p>All values in this prototype are simulated demonstration data. Sky obstruction analysis, cellular models, and hybrid connectivity models are planned improvements.</p></div></div></Modal>;
}

function Modal({ title, subtitle, onClose, children }: { title: string; subtitle: string; onClose: () => void; children: React.ReactNode }) {
  return <div className="modal-backdrop" onMouseDown={onClose}><div className="modal" onMouseDown={(e) => e.stopPropagation()}><div className="modal-head"><div><span>{subtitle}</span><h2>{title}</h2></div><button onClick={onClose}><X size={18} /></button></div><div className="modal-body">{children}</div></div></div>;
}

export const defaultDates = () => {
  const start = forecastStart.toISOString().slice(0, 10);
  const end = new Date(forecastStart.getTime() + 72 * 3600000).toISOString().slice(0, 10);
  return { start, end };
};
