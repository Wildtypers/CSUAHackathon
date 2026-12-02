import type { CSSProperties, ReactNode } from "react";
import {
  ChevronLeft, ChevronRight, CircleAlert, Cloud, CloudRain, Mountain, Plus,
  Snowflake, Thermometer, Wind, X, Zap,
} from "lucide-react";
import { FORECAST_HORIZON_HOURS, formatForecastTime, requiredForecastHours, riskFor, scoreColor } from "@/data/demo-forecast";
import type { DestinationRecommendation, GeographicCoordinate, HourlyConnectivityForecast, SearchPreferences } from "@/types/connectivity";
import ForecastChart from "@/components/forecast/ForecastChart";

interface LocationDetailsProps {
  item?: DestinationRecommendation;
  point?: GeographicCoordinate;
  forecast: HourlyConnectivityForecast[];
  preferences: SearchPreferences;
  hour: number;
  collapsed: boolean;
  onCollapse: () => void;
  onClose: () => void;
  onCompare: () => void;
}

export function LocationDetails({
  item, point, forecast, preferences, hour, collapsed, onCollapse, onClose, onCompare,
}: LocationDetailsProps) {
  if (!point) return null;

  const current = forecast.find((entry) => entry.hour === hour);
  const required = requiredForecastHours(forecast, preferences);
  const average = required.length ? Math.round(required.reduce((sum, entry) => sum + entry.score, 0) / required.length) : "—";
  const minimum = required.length ? Math.min(...required.map((entry) => entry.score)) : "—";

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
          {current ? (
            <>
              <div className="score-block">
                <div className="score-gauge" style={{ "--score-color": scoreColor(current.score), "--score": `${current.score * 3.6}deg` } as CSSProperties}>
                  <div><strong>{current.score}</strong><span>/100</span></div>
                </div>
                <div>
                  <span style={{ color: scoreColor(current.score) }}>{riskFor(current.score)} weather suitability</span>
                  <p>Simulated score for {formatForecastTime(hour)}.</p>
                </div>
              </div>
              <section>
                <div className="section-title"><span>Risk factor breakdown</span><small>Selected hour</small></div>
                <div className="risk-list">
                  <Risk icon={<CloudRain />} name="Rain attenuation" value={`${current.rain} mm/h`} level={current.rain > 1 ? "Elevated" : "Low"} />
                  <Risk icon={<Snowflake />} name="Snow and ice" value={`${current.snowfall} in snowfall`} level="Informational" />
                  <Risk icon={<Zap />} name="Thunderstorm risk" value="Unavailable" level="Not modeled" />
                  <Risk icon={<Cloud />} name="Cloud coverage" value={`${current.clouds}%`} level="Informational" />
                  <Risk icon={<Mountain />} name="Sky obstructions" value="Not assessed" level="Unavailable" />
                </div>
              </section>
            </>
          ) : (
            <div className="score-block" role="status">
              <p>{forecast.length ? "No simulated forecast for this hour." : "No demonstration forecast for this coordinate."}</p>
            </div>
          )}
          {forecast.length > 0 && (
            <section>
              <div className="section-title"><span>{FORECAST_HORIZON_HOURS}-hour suitability</span><small>{required.length ? "Required hours highlighted" : "No matching required hours"}</small></div>
              <ForecastChart data={forecast} hour={hour} requiredHours={required.map((entry) => entry.hour)} />
              <div className="chart-stats">
                <div><small>Required hrs avg</small><strong>{average}</strong></div>
                <div><small>Minimum</small><strong>{minimum}</strong></div>
                <div><small>Best hour</small><strong>{item?.bestHour ?? "—"}</strong></div>
              </div>
            </section>
          )}
          {current && (
            <section>
              <div className="section-title"><span>Weather metrics</span><small>Simulated</small></div>
              <div className="metric-grid">
                <Metric icon={<CloudRain />} label="Rain" value={`${current.rain} mm/h`} />
                <Metric icon={<Thermometer />} label="Temperature" value={`${current.temperature}°F`} />
                <Metric icon={<CircleAlert />} label="Precipitation chance" value={`${current.precipitation}%`} />
                <Metric icon={<Cloud />} label="Cloud cover" value={`${current.clouds}%`} />
                <Metric icon={<Wind />} label="Wind" value={`${current.wind} mph`} />
                <Metric icon={<Snowflake />} label="Snowfall" value={`${current.snowfall} in`} />
              </div>
            </section>
          )}
          <section>
            <div className="section-title"><span>Recommended actions</span></div>
            <ul className="actions-list">
              {item && <li>Consider {item.bestHour} for critical work.</li>}
              {current && (
                <li>{current.rain > 0 ? "Rain may increase signal attenuation at this hour." : "Simulated rain attenuation is low at this hour."}</li>
              )}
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
