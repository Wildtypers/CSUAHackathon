import { useId, useState, type CSSProperties, type ReactNode } from "react";
import {
  ArrowDownToLine, ArrowUpFromLine, ChevronLeft, ChevronRight, CircleAlert, Cloud, CloudRain, Droplets,
  Gauge, Info, Layers, Mountain, Plus, RefreshCw, Ruler, Snowflake, Thermometer, Wind, X, Zap,
} from "lucide-react";
import ForecastChart from "@/components/forecast/ForecastChart";
import type { DataMode, DestinationRecommendation, GeographicCoordinate, HourlyPrediction, ModelInfo, WarningType } from "@/types/connectivity";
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
  model?: ModelInfo;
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
  item, point, hourly, loading, error, onRetry, times, requiredTimes, selectedTime, hourIndex, dataMode, model,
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
                <div className="section-title"><span>Risk factor breakdown</span><small>Scored · selected hour</small></div>
                <ScoreBreakdown entry={current} model={model} />
              </section>
              <section>
                <div className="section-title"><span>Other weather risks</span><small>Reported separately · not scored</small></div>
                <div className="risk-list">
                  <Risk
                    icon={<Snowflake />}
                    name="Snow and ice"
                    value={warningOf(current, "snow")?.message ?? `${formatValue(current.snowfall_cm, " cm")} snowfall`}
                    level={warningOf(current, "snow") ? "Warning" : current.snowfall_cm === null ? "Unknown" : "None forecast"}
                    info="Forecast snowfall during the hour. Snow or ice building up on the dish can block the signal, but the model can't estimate that, so snow appears only as a warning and doesn't change the score."
                  />
                  <Risk
                    icon={<Zap />}
                    name="Thunderstorm"
                    value={warningOf(current, "thunderstorm")?.message ?? (current.weather_code === null ? "Weather code unavailable" : "No thunderstorm code")}
                    level={warningOf(current, "thunderstorm") ? "Warning" : current.weather_code === null ? "Unknown" : "None forecast"}
                    info="Flagged when the forecast weather code is a thunderstorm (WMO codes 95, 96 or 99). Storms can bring short, heavy rain bursts that hourly totals understate, plus lightning risk for outdoor setup. Shown as a warning, not scored."
                  />
                  <Risk
                    icon={<Wind />}
                    name="Installation conditions"
                    value={installationWarnings.map((warning) => warning.message).join(" ") || "No wind or freezing warnings"}
                    level={installationWarnings.length ? "Warning" : "Informational"}
                    info="Practical setup warnings: sustained wind of 25 mph or more at 10 m above ground, or rain or snow with the temperature at or below 32 °F, which can ice equipment. These affect installation, not the signal score."
                  />
                  <Risk
                    icon={<Mountain />}
                    name="Sky obstructions"
                    value="Terrain, trees, and buildings not assessed"
                    level="Unknown"
                    info="Trees, buildings and terrain that block the dish's view of the sky are a common cause of Starlink interruptions. SignalScout has no obstruction data yet, so this is always unknown. Check the sky view on site."
                  />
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

const fallbackModel = { downlink: 12, uplink: 14.25, elevation: 45, fallbackDepth: 2, offset: 0.36, cloudExceedance: 1 };

/** Each row is one term of the scoring equation, using the backend's values for this hour. */
function ScoreBreakdown({ entry, model }: { entry: HourlyPrediction; model?: ModelInfo }) {
  const downlinkGhz = model?.downlink.frequency_ghz ?? fallbackModel.downlink;
  const uplinkGhz = model?.uplink.frequency_ghz ?? fallbackModel.uplink;
  const elevation = model?.elevation_angle_deg ?? fallbackModel.elevation;
  const down = entry.downlink_attenuation_db;
  const up = entry.uplink_attenuation_db;
  const cloudDown = entry.downlink_cloud_attenuation_db;
  const cloudUp = entry.uplink_cloud_attenuation_db;
  const totalDown = down === null ? null : down + (cloudDown ?? 0);
  const totalUp = up === null ? null : up + (cloudUp ?? 0);
  const uplinkSetsScore = totalDown !== null && totalUp !== null && totalUp >= totalDown;
  const cloudUnknown = entry.cloud_liquid_water_kg_per_m2 === null;
  const exceedance = model?.cloud.exceedance_probability_pct ?? fallbackModel.cloudExceedance;
  const cloudDetail = cloudUnknown
    ? "Low or mid cloud cover unavailable; cloud loss excluded"
    : `Low ${formatValue(entry.cloud_cover_low_pct, "%", 0)} · mid ${formatValue(entry.cloud_cover_mid_pct, "%", 0)} → L ${formatValue(entry.cloud_liquid_water_kg_per_m2, " kg/m²", 2)} (total cover ${formatValue(entry.cloud_cover_pct, "%", 0)})`;
  const missingRain = entry.data_status === "missing_rainfall";
  const layerDetail = entry.rain_layer_source === "freezing_level"
    ? `Freezing level ${formatValue(entry.freezing_level_height_m, " m", 0)} + ${model?.rain_height_offset_km ?? fallbackModel.offset} km − ground`
    : entry.rain_layer_source === "fallback"
      ? "Freezing level or ground elevation unavailable"
      : "Not calculated";

  return (
    <div className="risk-list">
      <Risk
        icon={<CloudRain />}
        name={`Rain rate R ${formatValue(entry.rain_rate_mm_per_h, " mm/h")}`}
        value={missingRain
          ? "Rainfall missing; score unknown, not treated as zero"
          : `Rain ${formatValue(entry.rain_mm, " mm")} + showers ${formatValue(entry.showers_mm, " mm")}, preceding hour`}
        level={missingRain ? "Missing" : "Input"}
        info="How hard it is raining, the model's main input. It adds Open-Meteo's large-scale rain and convective showers for the hour ending at the selected time. Snow is excluded. An hourly total averages out short downpours, so peak intensity can be higher."
      />
      <Risk
        icon={<Layers />}
        name={`Rain layer depth H ${formatValue(entry.rain_layer_depth_km, " km", 2)}`}
        value={layerDetail}
        level={entry.rain_layer_source === "fallback" ? `Fallback ${model?.fallback_rain_layer_depth_km ?? fallbackModel.fallbackDepth} km` : entry.rain_layer_source ? "Forecast" : "—"}
        info={`How thick the layer of falling rain is above the dish. Rain forms below the freezing level, so the top is the forecast freezing level plus ${model?.rain_height_offset_km ?? fallbackModel.offset} km (the ITU-R P.839 offset). Ground elevation is subtracted from that. If either height is unavailable, ${model?.fallback_rain_layer_depth_km ?? fallbackModel.fallbackDepth} km is assumed.`}
      />
      <Risk
        icon={<Ruler />}
        name={`Slant path L ${formatValue(entry.path_length_km, " km", 2)}`}
        value={`L = H / sin ${elevation}° (assumed elevation)`}
        level="Geometry"
        info={`The distance the signal travels through that rain on its angled path to the satellite. A lower satellite means a longer path and more loss. The model assumes a fixed ${elevation}° elevation, but real Starlink satellites move across the sky.`}
      />
      <Risk
        icon={<Cloud />}
        name={`Cloud liquid water ${cloudUnknown ? "—" : formatValue(entry.cloud_liquid_water_kg_per_m2, " kg/m²", 2)}`}
        value={cloudDetail}
        level={cloudUnknown ? "Missing" : "Estimated"}
        info={`Water droplets in low and mid-level clouds absorb some Ku-band signal (ITU-R P.840). Open-Meteo doesn't forecast how much liquid water clouds hold, so SignalScout estimates it: the P.840 long-term value exceeded ${exceedance}% of the year at this location, scaled by the larger of the forecast low and mid cloud cover. High cloud is mostly ice and is ignored. This scaling is an uncalibrated estimate, and even fully overcast skies cost only a few points.`}
      />
      <Risk
        icon={<ArrowDownToLine />}
        name={`Downlink ${downlinkGhz} GHz A ${formatValue(totalDown, " dB", 2)}`}
        value={`Rain ${formatValue(down, " dB", 2)} (γ ${formatValue(entry.downlink_specific_attenuation_db_per_km, " dB/km", 3)} × L) + cloud ${formatValue(cloudDown, " dB", 2)}`}
        level={totalDown !== null && !uplinkSetsScore ? "Sets score" : "—"}
        info={`Signal loss from the satellite to the dish at ${downlinkGhz} GHz. Rain loss is γ × L, where γ is the loss per kilometer of rain from ITU-R P.838-3 (γ = k·R^α) and L is the slant path. Cloud loss is L_c × K_l / sin θ from ITU-R P.840. They add up to the total loss A in decibels (dB). Every 3 dB halves the received power.`}
      />
      <Risk
        icon={<ArrowUpFromLine />}
        name={`Uplink ${uplinkGhz} GHz A ${formatValue(totalUp, " dB", 2)}`}
        value={`Rain ${formatValue(up, " dB", 2)} (γ ${formatValue(entry.uplink_specific_attenuation_db_per_km, " dB/km", 3)} × L) + cloud ${formatValue(cloudUp, " dB", 2)}`}
        level={uplinkSetsScore ? "Sets score" : "—"}
        info={`Signal loss from the dish to the satellite at ${uplinkGhz} GHz, calculated the same way. Rain and cloud both absorb higher frequencies more, so the uplink usually has the larger loss. The larger of the two links sets the score.`}
      />
      <Risk
        icon={<Gauge />}
        name={`Score ${formatValue(entry.score, "", 1)}`}
        value={`100 × 10^(−${formatValue(entry.attenuation_db, " dB", 2)} / 10)`}
        level={riskFor(entry.score)}
        info="The percentage of signal power left after the larger link's rain + cloud loss: 100 × 10^(−A/10). 100 means no modeled loss, and 50 means half the power. Bands (provisional): Excellent ≥ 90, Good ≥ 80, Moderate ≥ 70, Elevated ≥ 55, High below 55. It is not an outage probability, uptime or speed estimate."
      />
    </div>
  );
}

interface RiskProps {
  icon: ReactNode;
  name: string;
  value: string;
  level: string;
  info: string;
}

function Risk({ icon, name, value, level, info }: RiskProps) {
  const [open, setOpen] = useState(false);
  const infoId = useId();
  const label = name.split(/ [\d—]/)[0];
  return (
    <div className="risk-row">
      <span className="risk-icon">{icon}</span>
      <div><strong>{name}</strong><small>{value}</small></div>
      <em>{level}</em>
      <button
        type="button"
        className={`risk-info-toggle ${open ? "open" : ""}`}
        aria-expanded={open}
        aria-controls={infoId}
        aria-label={`${open ? "Hide" : "Show"} explanation of ${label}`}
        title={`What is ${label}?`}
        onClick={() => setOpen((value) => !value)}
      >
        <Info size={11} />
      </button>
      {open && <p id={infoId} className="risk-info">{info}</p>}
    </div>
  );
}

function Metric({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return <div className="metric"><span>{icon}</span><div><small>{label}</small><strong>{value}</strong></div></div>;
}
