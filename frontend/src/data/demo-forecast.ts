// Deterministic simulated forecasts. Used only when NEXT_PUBLIC_DATA_MODE=demo.
// These values are not weather forecasts and are never used as a live fallback.
import type { GeographicCoordinate, HeatmapCell, HourlyPrediction } from "@/types/connectivity";
import {
  BAY_AREA_TIME_ZONE,
  distanceMiles,
  FORECAST_HORIZON_HOURS,
  MAX_RADIUS_MILES,
  riskFor,
  SF,
} from "@/utils/forecast";
import californiaCampgrounds from "./californiaCampgrounds.json";

export const SF: GeographicCoordinate = { latitude: 37.7749, longitude: -122.4194 };
export const LA: GeographicCoordinate = { latitude: 34.0522, longitude: -118.2437 };
export const MAX_RADIUS_MILES = 50;
export const FORECAST_HORIZON_HOURS = 72;
export const BAY_AREA_TIME_ZONE = "America/Los_Angeles";
const HOUR_MS = 3_600_000;
const forecastStart = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
const hourFormat = new Intl.DateTimeFormat("en-US", { timeZone: BAY_AREA_TIME_ZONE, hour: "2-digit", hourCycle: "h23" });

// The demo starts on a whole hour and keeps the timeline fixed until reload.
export const forecastStart = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;

const scoreBands = [
  { minimum: 90, risk: "Excellent", color: "#22C55E" },
  { minimum: 80, risk: "Good", color: "#84CC16" },
  { minimum: 70, risk: "Moderate", color: "#EAB308" },
  { minimum: 55, risk: "Elevated", color: "#F97316" },
] as const;
const highRisk = { risk: "High", color: "#EF4444" } as const;

const environmentalRisks = [
  "Simulated marine layer",
  "Simulated light rain",
  "Simulated afternoon wind",
  "Simulated cloud cover",
  "Simulated showers",
];
const dateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: BAY_AREA_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const hourFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: BAY_AREA_TIME_ZONE,
  hour: "2-digit",
  hourCycle: "h23",
});

function forecastDate(hour: number) {
  return new Date(forecastStart + hour * HOUR_MS);
}

export function formatBayAreaTime(date: Date, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("en-US", { ...options, timeZone: BAY_AREA_TIME_ZONE }).format(date);
}

export function formatForecastTime(
  hour: number,
  options: Intl.DateTimeFormatOptions = { weekday: "short", hour: "numeric" },
) {
  return formatBayAreaTime(forecastDate(hour), options);
}

export function forecastDateKey(date: Date) {
  const parts = Object.fromEntries(dateFormat.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function defaultDates() {
  return {
    start: forecastDateKey(forecastDate(0)),
    end: forecastDateKey(forecastDate(FORECAST_HORIZON_HOURS)),
  };
}

export function distanceMiles(a: GeographicCoordinate, b: GeographicCoordinate) {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function isInDemoRegion(point: GeographicCoordinate) {
  return Math.abs(point.latitude) <= 90 && Math.abs(point.longitude) <= 180
    && [SF, LA].some((center) => distanceMiles(center, point) <= MAX_RADIUS_MILES);
}

export function riskFor(score: number): RiskLevel {
  return (scoreBands.find(({ minimum }) => score >= minimum) ?? highRisk).risk;
}

export function scoreColor(score: number) {
  return (scoreBands.find(({ minimum }) => score >= minimum) ?? highRisk).color;
}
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
      attenuation_db: null,
      warnings: [],
    };
  });
}

export const demoLocations = californiaCampgrounds
  .filter(isInDemoRegion)
  .map(({ id, name, latitude, longitude }) => {
    const seed = locationSeed(id);
    const location = {
      id, name, latitude, longitude,
      baseScore: 68 + seed % 29,
      riskFactor: environmentalRisks[seed % environmentalRisks.length],
    };
    return { ...location, forecast: buildForecast(location) };
  });

type RequiredWindow = Pick<SearchPreferences, "startDate" | "endDate" | "startHour" | "endHour">;

function isRequiredHour(time: (typeof times)[number], preferences: RequiredWindow) {
  return time.dateKey >= preferences.startDate && time.dateKey <= preferences.endDate
    && time.localHour >= preferences.startHour && time.localHour < preferences.endHour;
}

export function requiredForecastHours(forecast: HourlyConnectivityForecast[], preferences: RequiredWindow) {
  return forecast.filter(({ hour }) => times[hour] && isRequiredHour(times[hour], preferences));
}

export function hasRequiredForecastHours(preferences: RequiredWindow) {
  return times.some((time) => isRequiredHour(time, preferences));
}
  .filter((location) => distanceMiles(SF, location) <= MAX_RADIUS_MILES)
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

export function demoGrid(resolutionMiles: number): HeatmapCell[] {
  const cells: HeatmapCell[] = [];
  const dLat = resolutionMiles / 69;
  const dLon = resolutionMiles / (69 * Math.cos(SF.latitude * Math.PI / 180));
  const steps = Math.ceil(MAX_RADIUS_MILES / resolutionMiles);
  for (let row = -steps; row <= steps; row++) {
    for (let column = -steps; column <= steps; column++) {
      const center = { latitude: SF.latitude + row * dLat, longitude: SF.longitude + column * dLon };
      if (distanceMiles(SF, center) > MAX_RADIUS_MILES) continue;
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
