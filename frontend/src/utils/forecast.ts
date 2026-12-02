import type { GeographicCoordinate, HourlyPrediction, RegionId, RiskLevel } from "@/types/connectivity";

export const SF: GeographicCoordinate = { latitude: 37.7749, longitude: -122.4194 };
// City of Los Angeles biodiversity report, p. 14. Mirrors backend config.REGION_CENTERS.
export const LA: GeographicCoordinate = { latitude: 34.0522, longitude: -118.2437 };
export const REGION_CENTERS: Record<RegionId, GeographicCoordinate> = { "san-francisco": SF, "los-angeles": LA };
export const MAX_RADIUS_MILES = 50;
export const FORECAST_HORIZON_HOURS = 72;
export const BAY_AREA_TIME_ZONE = "America/Los_Angeles";
export const STALE_AFTER_MS = 2 * 3_600_000;

// Provisional bands shared with backend/app/config.py RISK_BANDS.
const scoreBands = [
  { minimum: 90, risk: "Excellent", color: "#22C55E" },
  { minimum: 80, risk: "Good", color: "#84CC16" },
  { minimum: 70, risk: "Moderate", color: "#EAB308" },
  { minimum: 55, risk: "Elevated", color: "#F97316" },
] as const;
const highRisk = { risk: "High", color: "#EF4444" } as const;
export const UNKNOWN_COLOR = "#64748B";

export function riskFor(score: number | null | undefined): RiskLevel {
  if (score === null || score === undefined) return "Unknown";
  return (scoreBands.find(({ minimum }) => score >= minimum) ?? highRisk).risk;
}

export function scoreColor(score: number | null | undefined) {
  if (score === null || score === undefined) return UNKNOWN_COLOR;
  return (scoreBands.find(({ minimum }) => score >= minimum) ?? highRisk).color;
}

/** Hourly scores display as integers; trip aggregates pass `digits = 1`. */
export function formatScore(score: number | null | undefined, digits = 0) {
  return score === null || score === undefined ? "—" : score.toFixed(digits);
}

export function formatValue(value: number | null | undefined, unit: string, digits = 1) {
  return value === null || value === undefined ? "—" : `${Number(value.toFixed(digits))}${unit}`;
}

export function formatBayAreaTime(date: Date | string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("en-US", { ...options, timeZone: BAY_AREA_TIME_ZONE }).format(new Date(date));
}

const dateKeyFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: BAY_AREA_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
});

export function bayAreaDateKey(date: Date) {
  const parts = Object.fromEntries(dateKeyFormat.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** Travel-date defaults covering the 72-hour forecast horizon in Pacific time. */
export function defaultDates(now = Date.now()) {
  return {
    start: bayAreaDateKey(new Date(now)),
    end: bayAreaDateKey(new Date(now + FORECAST_HORIZON_HOURS * 3_600_000)),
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

/** Nearest supported region within MAX_RADIUS_MILES of the point, if any. */
export function regionFor(point: GeographicCoordinate): RegionId | undefined {
  if (!(Math.abs(point.latitude) <= 90 && Math.abs(point.longitude) <= 180)) return undefined;
  let nearest: RegionId | undefined;
  let nearestMiles = Infinity;
  for (const [region, center] of Object.entries(REGION_CENTERS) as [RegionId, GeographicCoordinate][]) {
    const miles = distanceMiles(center, point);
    if (miles <= MAX_RADIUS_MILES && miles < nearestMiles) {
      nearest = region;
      nearestMiles = miles;
    }
  }
  return nearest;
}

/** Index hourly predictions by timestamp so every view aligns to the same forecast hour. */
export function indexByTime(hourly: readonly HourlyPrediction[]) {
  return new Map(hourly.map((entry) => [Date.parse(entry.time), entry]));
}

export function hourAt(hourly: readonly HourlyPrediction[] | undefined, time: string | undefined) {
  if (!hourly || !time) return undefined;
  const target = Date.parse(time);
  return hourly.find((entry) => Date.parse(entry.time) === target);
}

/**
 * Minimum and mean of backend-generated hourly scores within the required times.
 * Mirrors the backend aggregate so custom coordinates show the same statistics;
 * the result is `undefined` if any required hour lacks a score.
 */
export function requiredHourStats(hourly: readonly HourlyPrediction[], requiredTimes: readonly string[]) {
  if (requiredTimes.length === 0) return undefined;
  const byTime = indexByTime(hourly);
  const scores = requiredTimes.map((time) => byTime.get(Date.parse(time))?.score ?? null);
  if (scores.some((score) => score === null)) return undefined;
  const values = scores as number[];
  return {
    minimum: Math.min(...values),
    average: values.reduce((sum, value) => sum + value, 0) / values.length,
  };
}

export function isStale(fetchedAt: string, stale: boolean, now = Date.now()) {
  return stale || now - Date.parse(fetchedAt) > STALE_AFTER_MS;
}
