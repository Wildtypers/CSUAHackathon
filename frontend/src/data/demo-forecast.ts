// Deterministic simulated forecasts. Used only when NEXT_PUBLIC_DATA_MODE=demo.
// These values are not weather forecasts and are never used as a live fallback.
import type { GeographicCoordinate, HeatmapCell, HourlyPrediction } from "@/types/connectivity";
import {
  BAY_AREA_TIME_ZONE,
  distanceMiles,
  FORECAST_HORIZON_HOURS,
  MAX_RADIUS_MILES,
  regionFor,
  riskFor,
} from "@/utils/forecast";
import californiaCampgrounds from "./californiaCampgrounds.json";

const HOUR_MS = 3_600_000;
const forecastStart = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
const hourFormat = new Intl.DateTimeFormat("en-US", { timeZone: BAY_AREA_TIME_ZONE, hour: "2-digit", hourCycle: "h23" });

export const demoTimes = Array.from({ length: FORECAST_HORIZON_HOURS }, (_, index) =>
  new Date(forecastStart + (index + 1) * HOUR_MS).toISOString());

function locationSeed(id: string) {
  return Array.from(id).reduce((sum, char) => sum + char.charCodeAt(0), 0);
}

function buildForecast(id: string, distancePenalty = 0): HourlyPrediction[] {
  const seed = locationSeed(id);
  const baseScore = 68 + seed % 29;
  return demoTimes.map((time, hour) => {
    const localHour = Number(hourFormat.format(new Date(time)));
    const wave = Math.sin((hour + seed % 11) / 6) * 7;
    const daily = Math.cos((localHour - 13) / 12 * Math.PI) * 3;
    const rain = (hour + seed) % 37 > 30 ? 1 + ((hour + seed) % 7) * 0.45 : 0;
    const score = Math.max(35, Math.min(99, Math.round(baseScore + wave + daily - rain * 9) - distancePenalty));
    return {
      time,
      interval_start: new Date(Date.parse(time) - HOUR_MS).toISOString(),
      score,
      risk_level: riskFor(score),
      data_status: "ok",
      rain_rate_mm_per_h: Number(rain.toFixed(1)),
      rain_mm: Number(rain.toFixed(1)),
      showers_mm: 0,
      snowfall_cm: 0,
      precipitation_probability_pct: Math.min(96, Math.round(rain * 23 + Math.max(0, 45 - score))),
      cloud_cover_pct: Math.min(98, Math.max(12, Math.round(30 + wave * 3 + rain * 13))),
      cloud_cover_low_pct: null,
      cloud_cover_mid_pct: null,
      temperature_f: Math.round(57 + Math.sin((localHour - 7) / 24 * Math.PI * 2) * 8 + seed % 4),
      relative_humidity_pct: null,
      wind_speed_mph: Math.round(5 + Math.abs(wave) + seed % 5),
      weather_code: null,
      freezing_level_height_m: null,
      rain_height_km: null,
      rain_layer_depth_km: null,
      rain_layer_source: null,
      path_length_km: null,
      downlink_specific_attenuation_db_per_km: null,
      uplink_specific_attenuation_db_per_km: null,
      downlink_attenuation_db: null,
      uplink_attenuation_db: null,
      cloud_liquid_water_kg_per_m2: null,
      downlink_cloud_attenuation_db: null,
      uplink_cloud_attenuation_db: null,
      attenuation_db: null,
      warnings: [],
    };
  });
}

export const demoLocations = californiaCampgrounds
  .filter((location) => regionFor(location) !== undefined)
  .map(({ id, name, latitude, longitude }) => ({ id, name, latitude, longitude, hourly: buildForecast(id) }));

/** Nearest demo location's simulated series, reduced ~0.18 points per mile of separation. */
export function demoForecastAt(point: GeographicCoordinate): HourlyPrediction[] {
  let nearest = demoLocations[0];
  let distance = Infinity;
  for (const location of demoLocations) {
    const miles = distanceMiles(point, location);
    if (miles < distance) {
      nearest = location;
      distance = miles;
    }
  }
  return nearest ? buildForecast(nearest.id, Math.round(distance * 0.18)) : [];
}

export function demoGrid(resolutionMiles: number, center0: GeographicCoordinate): HeatmapCell[] {
  const cells: HeatmapCell[] = [];
  const dLat = resolutionMiles / 69;
  const dLon = resolutionMiles / (69 * Math.cos(center0.latitude * Math.PI / 180));
  const steps = Math.ceil(MAX_RADIUS_MILES / resolutionMiles);
  for (let row = -steps; row <= steps; row++) {
    for (let column = -steps; column <= steps; column++) {
      const center = { latitude: center0.latitude + row * dLat, longitude: center0.longitude + column * dLon };
      if (distanceMiles(center0, center) > MAX_RADIUS_MILES) continue;
      const south = center.latitude - dLat / 2;
      const west = center.longitude - dLon / 2;
      const hourly = demoForecastAt(center);
      cells.push({
        id: `cell-${row}-${column}`,
        ...center,
        polygon: [[west, south], [west + dLon, south], [west + dLon, south + dLat], [west, south + dLat], [west, south]],
        available: true,
        error: null,
        scores: hourly.map((entry) => entry.score),
        rain_rate_mm_per_h: hourly.map((entry) => entry.rain_rate_mm_per_h),
        precipitation_probability_pct: hourly.map((entry) => entry.precipitation_probability_pct),
        cloud_cover_pct: hourly.map((entry) => entry.cloud_cover_pct),
      });
    }
  }
  return cells;
}
