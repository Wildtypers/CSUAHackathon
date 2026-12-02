import type {
  GeographicCoordinate,
  GridCell,
  HourlyConnectivityForecast,
  Location,
  RiskLevel,
  SearchPreferences,
} from "@/types/connectivity";
import californiaCampgrounds from "./californiaCampgrounds.json";

export const SF: GeographicCoordinate = { latitude: 37.7749, longitude: -122.4194 };
export const LA: GeographicCoordinate = { latitude: 34.0522, longitude: -118.2437 };
export const MAX_RADIUS_MILES = 50;
export const FORECAST_HORIZON_HOURS = 72;
export const BAY_AREA_TIME_ZONE = "America/Los_Angeles";
const HOUR_MS = 3_600_000;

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

function locationSeed(id: string) {
  return Array.from(id).reduce((sum, char) => sum + char.charCodeAt(0), 0);
}

const times = Array.from({ length: FORECAST_HORIZON_HOURS + 1 }, (_, hour) => {
  const date = forecastDate(hour);
  return { hour, date, dateKey: forecastDateKey(date), localHour: Number(hourFormat.format(date)) };
});

function buildForecast(location: Location): HourlyConnectivityForecast[] {
  const seed = locationSeed(location.id);
  return times.map(({ hour, date, localHour }) => {
    const wave = Math.sin((hour + seed % 11) / 6) * 7;
    const daily = Math.cos((localHour - 13) / 12 * Math.PI) * 3;
    const rain = (hour + seed) % 37 > 30 ? 1 + ((hour + seed) % 7) * 0.45 : 0;
    const score = Math.max(38, Math.min(99, Math.round(location.baseScore + wave + daily - rain * 9)));
    return {
      hour,
      date,
      score,
      rain: Number(rain.toFixed(1)),
      precipitation: Math.min(96, Math.round(rain * 23 + Math.max(0, 45 - score))),
      clouds: Math.min(98, Math.max(12, Math.round(30 + wave * 3 + rain * 13))),
      temperature: Math.round(57 + Math.sin((localHour - 7) / 24 * Math.PI * 2) * 8 + seed % 4),
      wind: Math.round(5 + Math.abs(wave) + seed % 5),
      snowfall: 0,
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

function nearestLocation(point: GeographicCoordinate) {
  let nearest: (typeof demoLocations)[number] | undefined;
  let distance = Infinity;
  for (const location of demoLocations) {
    const miles = distanceMiles(point, location);
    if (miles < distance) {
      nearest = location;
      distance = miles;
    }
  }
  return { nearest, distance };
}

export function forecastGridResolution(radiusMiles: number) {
  return Math.max(5, Math.ceil(radiusMiles / 30));
}

function estimateAtPoint(point: GeographicCoordinate): HourlyConnectivityForecast[] {
  const { nearest, distance } = nearestLocation(point);
  const distancePenalty = Math.round(distance * 0.18);
  return nearest?.forecast.map((entry) => ({
    ...entry,
    score: Math.max(35, entry.score - distancePenalty),
  })) ?? [];
}

export function buildForecastGrid(
  center: GeographicCoordinate,
  radiusMiles: number,
  resolutionMiles = forecastGridResolution(radiusMiles),
): GridCell[] {
  const cells: GridCell[] = [];
  const dLat = resolutionMiles / 69;
  const dLon = resolutionMiles / (69 * Math.cos(center.latitude * Math.PI / 180));
  // An odd number of cells keeps one cell centered on the search origin.
  const steps = Math.ceil(radiusMiles / resolutionMiles);

  for (let row = -steps; row <= steps; row++) {
    for (let column = -steps; column <= steps; column++) {
      const cellCenter = {
        latitude: center.latitude + row * dLat,
        longitude: center.longitude + column * dLon,
      };
      if (distanceMiles(center, cellCenter) > radiusMiles) continue;

      const south = cellCenter.latitude - dLat / 2;
      const west = cellCenter.longitude - dLon / 2;
      cells.push({
        id: `cell-${row}-${column}`,
        center: cellCenter,
        polygon: [[west, south], [west + dLon, south], [west + dLon, south + dLat], [west, south + dLat], [west, south]],
        forecast: estimateAtPoint(cellCenter),
        provider: "demonstration",
        resolutionMiles,
      });
    }
  }
  return cells;
}

export function customForecast(point: GeographicCoordinate, origin: GeographicCoordinate): HourlyConnectivityForecast[] {
  return distanceMiles(origin, point) <= MAX_RADIUS_MILES ? estimateAtPoint(point) : [];
}
