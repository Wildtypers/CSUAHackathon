import type {
  DestinationRecommendation,
  GeographicCoordinate,
  GridCell,
  HourlyConnectivityForecast,
  Location,
  RiskLevel,
} from "./types";
import californiaCampgrounds from "./data/californiaCampgrounds.json";

export const SF: GeographicCoordinate = { latitude: 37.7749, longitude: -122.4194 };
export const forecastStart = new Date();
forecastStart.setMinutes(0, 0, 0);

const environmentalRisks = [
  "Coastal marine layer",
  "Light rain potential",
  "Afternoon wind",
  "Cloud cover",
  "Localized showers",
];

const rawLocations: Location[] = californiaCampgrounds.map((campground) => {
  const seed = campground.id.split("").reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return {
    id: campground.id,
    name: campground.name,
    subtitle: `${campground.type} · ${campground.subtype}`,
    latitude: campground.latitude,
    longitude: campground.longitude,
    baseScore: 68 + seed % 29,
    riskFactor: environmentalRisks[seed % environmentalRisks.length],
    sourceId: campground.fid,
    campgroundType: campground.type,
    campgroundSubtype: campground.subtype,
    unitNumber: campground.unitNumber,
    detail: campground.detail,
    what3words: campground.what3words,
  };
});

export function distanceMiles(a: GeographicCoordinate, b: GeographicCoordinate) {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon = (b.longitude - a.longitude) * rad;
  const lat1 = a.latitude * rad;
  const lat2 = b.latitude * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}

export function riskFor(score: number): RiskLevel {
  if (score >= 90) return "Excellent";
  if (score >= 80) return "Good";
  if (score >= 70) return "Moderate";
  if (score >= 55) return "Elevated";
  return "High";
}

export function scoreColor(score: number) {
  if (score >= 90) return "#22C55E";
  if (score >= 80) return "#84CC16";
  if (score >= 70) return "#EAB308";
  if (score >= 55) return "#F97316";
  return "#EF4444";
}

function buildForecast(location: Location): HourlyConnectivityForecast[] {
  const seed = location.id.split("").reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return Array.from({ length: 73 }, (_, hour) => {
    const date = new Date(forecastStart.getTime() + hour * 3600000);
    const localHour = date.getHours();
    const wave = Math.sin((hour + seed % 11) / 6) * 7;
    const daily = Math.cos((localHour - 13) / 12 * Math.PI) * 3;
    const rainEvent = ((hour + seed) % 37 > 30) ? (1 + ((hour + seed) % 7) * 0.45) : 0;
    const rainPenalty = rainEvent * 9;
    const score = Math.max(38, Math.min(99, Math.round(location.baseScore + wave + daily - rainPenalty)));
    return {
      hour,
      date,
      score,
      rain: Number(rainEvent.toFixed(1)),
      precipitation: Math.min(96, Math.round(rainEvent * 23 + Math.max(0, 45 - score))),
      clouds: Math.min(98, Math.max(12, Math.round(30 + wave * 3 + rainEvent * 13))),
      temperature: Math.round(57 + Math.sin((localHour - 7) / 24 * Math.PI * 2) * 8 + (seed % 4)),
      wind: Math.round(5 + Math.abs(wave) + (seed % 5)),
      snowfall: 0,
    };
  });
}

export const destinations: DestinationRecommendation[] = rawLocations.map((location) => ({
  ...location,
  distance: distanceMiles(SF, location),
  score: location.baseScore,
  risk: riskFor(location.baseScore),
  bestWindow: location.baseScore > 85 ? "08:00–13:00" : "09:00–12:00",
  forecast: buildForecast(location),
}));

export function forecastGridResolution(radiusMiles: number) {
  return Math.max(5, Math.ceil(radiusMiles / 30));
}

export function buildForecastGrid(center: GeographicCoordinate, radiusMiles: number, resolutionMiles = forecastGridResolution(radiusMiles)): GridCell[] {
  const cells: GridCell[] = [];
  const dLat = resolutionMiles / 69;
  const dLon = resolutionMiles / (69 * Math.cos(center.latitude * Math.PI / 180));
  const rows = Math.ceil(radiusMiles * 2 / resolutionMiles) + 2;
  const cols = rows;
  const minLat = center.latitude - rows * dLat / 2;
  const minLon = center.longitude - cols * dLon / 2;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const south = minLat + r * dLat;
      const west = minLon + c * dLon;
      const cellCenter = { latitude: south + dLat / 2, longitude: west + dLon / 2 };
      if (distanceMiles(center, cellCenter) > radiusMiles) continue;
      const nearest = destinations.reduce((best, item) => distanceMiles(cellCenter, item) < distanceMiles(cellCenter, best) ? item : best);
      cells.push({
        id: `cell-${r}-${c}`,
        center: cellCenter,
        polygon: [[west, south], [west + dLon, south], [west + dLon, south + dLat], [west, south + dLat], [west, south]],
        baseScore: Math.max(45, Math.min(97, nearest.baseScore - distanceMiles(cellCenter, nearest) * 0.35)),
        provider: "demonstration",
        resolutionMiles,
      });
    }
  }
  return cells;
}

export function gridScore(cell: GridCell, hour: number) {
  const phase = (cell.center.latitude * 17 + Math.abs(cell.center.longitude) * 11) % 9;
  const front = hour > 25 && hour < 35 && cell.center.longitude < -122.35 ? 18 : 0;
  return Math.round(Math.max(38, Math.min(98, cell.baseScore + Math.sin((hour + phase) / 5) * 8 - front)));
}

export function customForecast(point: GeographicCoordinate): HourlyConnectivityForecast[] {
  const nearest = destinations.reduce((best, item) => distanceMiles(point, item) < distanceMiles(point, best) ? item : best);
  return nearest.forecast.map((entry) => ({ ...entry, score: Math.max(35, entry.score - Math.round(distanceMiles(point, nearest) * 0.18)) }));
}

export function formatForecastTime(hour: number, options?: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("en-US", options ?? { weekday: "short", hour: "numeric" }).format(new Date(forecastStart.getTime() + hour * 3600000));
}
