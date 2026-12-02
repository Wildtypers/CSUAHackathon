import type { CSSProperties, ReactNode } from "react";
import {
  ChevronLeft, ChevronRight, CircleAlert, Cloud, CloudRain, Droplets, Mountain, Plus,
  RefreshCw, Snowflake, Thermometer, Wind, X, Zap,
} from "lucide-react";
import ForecastChart from "@/components/forecast/ForecastChart";
import type { DataMode, DestinationRecommendation, GeographicCoordinate, HourlyPrediction, WarningType } from "@/types/connectivity";
import {
  formatBayAreaTime, formatScore, formatValue, hourAt, requiredHourStats, riskFor, scoreColor,
} from "@/utils/forecast";

interface LocationDetailsProps {
  item?: DestinationRecommendation;
  point?: GeographicCoordinate;
  hourly?: HourlyPrediction[];
  loading: boolean;
  error?: string;
  onRetry: () => void;
  times: readonly string[];
  requiredTimes: readonly string[];
  selectedTime?: string;
  hourIndex: number;
  dataMode: DataMode;
  collapsed: boolean;
  onCollapse: () => void;
  onClose: () => void;
  onCompare: () => void;
}

const shortTime = { weekday: "short", hour: "numeric" } as const;

function warningOf(entry: HourlyPrediction, type: WarningType) {
  return entry.warnings.find((warning) => warning.type === type);
}

export function LocationDetails({
  item, point, hourly, loading, error, onRetry, times, requiredTimes, selectedTime, hourIndex, dataMode,
  collapsed, onCollapse, onClose, onCompare,
}: LocationDetailsProps) {
  if (!point) return null;

  const forecast = hourly ?? [];
  const current = hourAt(forecast, selectedTime);
  const stats = item
    ? (item.data_complete ? { minimum: item.minimum_score, average: item.average_score } : undefined)
    : requiredHourStats(forecast, requiredTimes);
  const sourceLabel = dataMode === "demo" ? "Simulated" : "Open-Meteo forecast";
  const installationWarnings = current?.warnings.filter((warning) => warning.type.startsWith("installation_")) ?? [];

  return (
    <aside className={`right-panel ${collapsed ? "collapsed" : ""}`} aria-label="Location details">
      <button
        type="button"
        className="collapse-tab right"
        onClick={onCollapse}
        aria-expanded={!collapsed}
        aria-label={collapsed ? "Expand location details" : "Collapse location details"}
      >
        {collapsed ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
      </button>
      {!collapsed && (
        <div className="details-scroll">
          <div className="details-header">
            <div>
              <span>Location intelligence</span>
              <h2>{item?.name ?? "Custom location"}</h2>
              <code>
                {Math.abs(point.latitude).toFixed(4)}° {point.latitude < 0 ? "S" : "N"}
                {" · "}
                {Math.abs(point.longitude).toFixed(4)}° {point.longitude < 0 ? "W" : "E"}
              </code>
            </div>
            <button type="button" onClick={onClose} aria-label="Close location details"><X size={16} /></button>
          </div>
          {loading ? (
            <div className="details-status" role="status"><span className="spinner" /> Loading forecast for this coordinate…</div>
          ) : error ? (
            <div className="details-status error" role="alert">
              {error}
              <button type="button" onClick={onRetry}><RefreshCw size={11} /> Retry</button>
            </div>
          ) : current ? (
            <>
              <div className="score-block">
                <div className="score-gauge" style={{ "--score-color": scoreColor(current.score), "--score": `${(current.score ?? 0) * 3.6}deg` } as CSSProperties}>
                  <div><strong>{formatScore(current.score)}</strong><span>/100</span></div>
                </div>
                <div>
                  <span style={{ color: scoreColor(current.score) }}>
                    {current.score === null ? "Unknown — rainfall data missing" : `${riskFor(current.score)} weather suitability`}
                  </span>
                  <p>
                    Hourly rain signal index for the hour ending {selectedTime ? formatBayAreaTime(selectedTime, shortTime) : "—"} PT.
                    {dataMode === "demo" ? " Simulated value." : " Not an outage probability or speed estimate."}
                  </p>
                </div>
              </div>
              <section>
                <div className="section-title"><span>Risk factor breakdown</span><small>Selected hour</small></div>
                <div className="risk-list">
                  <Risk
                    icon={<CloudRain />}
                    name="Rain attenuation (scored)"
                    value={`${formatValue(current.rain_rate_mm_per_h, " mm/h")} · ${formatValue(current.attenuation_db, " dB", 2)}`}
                    level={current.score === null ? "Unknown" : riskFor(current.score)}
                  />
                  <Risk
                    icon={<Snowflake />}
                    name="Snow and ice"
                    value={warningOf(current, "snow")?.message ?? `${formatValue(current.snowfall_cm, " cm")} snowfall`}
                    level={warningOf(current, "snow") ? "Warning" : current.snowfall_cm === null ? "Unknown" : "None forecast"}
                  />
                  <Risk
                    icon={<Zap />}
                    name="Thunderstorm"
                    value={warningOf(current, "thunderstorm")?.message ?? (current.weather_code === null ? "Weather code unavailable" : "No thunderstorm code")}
                    level={warningOf(current, "thunderstorm") ? "Warning" : current.weather_code === null ? "Unknown" : "None forecast"}
                  />
                  <Risk
                    icon={<Wind />}
                    name="Installation conditions"
                    value={installationWarnings.map((warning) => warning.message).join(" ") || "No wind or freezing warnings"}
                    level={installationWarnings.length ? "Warning" : "Informational"}
                  />
                  <Risk icon={<Cloud />} name="Cloud coverage" value={`${formatValue(current.cloud_cover_pct, "%", 0)} · not scored`} level="Informational" />
                  <Risk icon={<Mountain />} name="Sky obstructions" value="Terrain, trees, and buildings not assessed" level="Unknown" />
                </div>
              </section>
            </>
          ) : (
            <div className="details-status" role="status">
              {forecast.length ? "No forecast for the selected hour." : "No forecast is available for this coordinate."}
            </div>
          )}
          {!loading && !error && forecast.length > 0 && (
            <section>
              <div className="section-title">
                <span>{times.length}-hour suitability</span>
                <small>{requiredTimes.length ? "Required hours highlighted" : "No matching required hours"}</small>
              </div>
              <ForecastChart data={forecast} times={times} hourIndex={hourIndex} requiredTimes={requiredTimes} />
              <div className="chart-stats">
                <div><small>Required hrs avg</small><strong>{formatScore(stats?.average, 1)}</strong></div>
                <div><small>Minimum</small><strong>{formatScore(stats?.minimum, 1)}</strong></div>
                <div><small>Best hour</small><strong>{item?.best_time ? formatBayAreaTime(item.best_time, shortTime) : "—"}</strong></div>
              </div>
            </section>
          )}
          {current && !loading && !error && (
            <section>
              <div className="section-title"><span>Weather metrics</span><small>{sourceLabel}</small></div>
              <div className="metric-grid">
                <Metric icon={<CloudRain />} label="Rain + showers (prev. hour)" value={formatValue(current.rain_rate_mm_per_h, " mm")} />
                <Metric icon={<Thermometer />} label="Temperature" value={formatValue(current.temperature_f, "°F", 0)} />
                <Metric icon={<CircleAlert />} label="Precipitation chance" value={formatValue(current.precipitation_probability_pct, "%", 0)} />
                <Metric icon={<Cloud />} label="Cloud cover" value={formatValue(current.cloud_cover_pct, "%", 0)} />
                <Metric icon={<Wind />} label="Wind (10 m)" value={formatValue(current.wind_speed_mph, " mph", 0)} />
                <Metric icon={<Snowflake />} label="Snowfall" value={formatValue(current.snowfall_cm, " cm")} />
                <Metric icon={<Droplets />} label="Humidity" value={formatValue(current.relative_humidity_pct, "%", 0)} />
                <Metric icon={<Mountain />} label="Rain layer depth" value={formatValue(current.rain_layer_depth_km, " km", 2)} />
              </div>
            </section>
          )}
          <section>
            <div className="section-title"><span>Recommended actions</span></div>
            <ul className="actions-list">
              {item?.explanation && <li>{item.explanation}</li>}
              {item?.best_time && <li>Consider {formatBayAreaTime(item.best_time, shortTime)} PT for critical work.</li>}
              {current && current.score !== null && (
                <li>{(current.rain_rate_mm_per_h ?? 0) > 0 ? "Forecast rain adds modeled signal attenuation at this hour." : "No rain is forecast for this hour."}</li>
              )}
              {item && <li>Site access and installation rules are unverified. Check local requirements.</li>}
              <li>Confirm an unobstructed view of the sky before setup.</li>
            </ul>
            {item && <button type="button" className="secondary-button" onClick={onCompare}><Plus size={15} /> Compare Location</button>}
          </section>
        </div>
      )}
    </aside>
  );
}

function Risk({ icon, name, value, level }: { icon: ReactNode; name: string; value: string; level: string }) {
  return <div className="risk-row"><span className="risk-icon">{icon}</span><div><strong>{name}</strong><small>{value}</small></div><em>{level}</em></div>;
}

function Metric({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return <div className="metric"><span>{icon}</span><div><small>{label}</small><strong>{value}</strong></div></div>;
}
