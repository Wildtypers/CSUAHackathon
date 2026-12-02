import {
  defaultDates,
  demoLocations,
  distanceMiles,
  formatForecastTime,
  hasRequiredForecastHours,
  MAX_RADIUS_MILES,
  requiredForecastHours,
  riskFor,
} from "@/data/demo-forecast";
import type { DestinationRecommendation, SearchPreferences } from "@/types/connectivity";

export function validateSearch(preferences: SearchPreferences): string | undefined {
  const { radius, startDate, endDate, startHour, endHour } = preferences;
  const { start, end } = defaultDates();
  if (!Number.isFinite(radius) || radius < 1 || radius > MAX_RADIUS_MILES) {
    return `Enter a radius between 1 and ${MAX_RADIUS_MILES} miles.`;
  }
  if (!startDate || !endDate || startDate < start || endDate > end || startDate > endDate) {
    return "Choose travel dates in order within the 72-hour forecast.";
  }
  if (!Number.isInteger(startHour) || !Number.isInteger(endHour)
    || startHour < 0 || endHour > 24 || startHour >= endHour) {
    return "Choose a required end time after your start time.";
  }
  if (!hasRequiredForecastHours(preferences)) {
    return "The forecast has no hours in this travel window. Choose different dates or times.";
  }
}

const peakTime = { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;

export function rankDemoDestinations(preferences: SearchPreferences): DestinationRecommendation[] {
  return demoLocations.flatMap((location) => {
    const required = requiredForecastHours(location.forecast, preferences);
    if (required.length === 0) return [];

    const score = Math.round(required.reduce((total, entry) => total + entry.score, 0) / required.length);
    const peak = required.reduce((best, entry) => entry.score > best.score ? entry : best);
    const recommendation = {
      ...location,
      distance: distanceMiles(preferences.start, location),
      score,
      risk: riskFor(score),
      bestHour: formatForecastTime(peak.hour, peakTime),
    };
    return [{
      recommendation,
      minimum: Math.min(...required.map((entry) => entry.score)),
      elevatedHours: required.filter((entry) => entry.score < 70).length,
    }];
  }).sort((a, b) =>
    b.recommendation.score - a.recommendation.score
    || b.minimum - a.minimum
    || a.elevatedHours - b.elevatedHours
    || a.recommendation.distance - b.recommendation.distance
  ).map(({ recommendation }) => recommendation);
}
