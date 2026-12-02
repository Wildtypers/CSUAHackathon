// Demonstration responses shaped like the live API. Enabled only with
// NEXT_PUBLIC_DATA_MODE=demo; never substituted for a failed live request.
import { demoForecastAt, demoGrid, demoLocations, demoTimes } from "@/data/demo-forecast";
import type {
  ConnectivityResponse,
  DestinationRecommendation,
  ForecastSource,
  GeographicCoordinate,
  HeatmapResponse,
  ModelInfo,
  RecommendRequest,
  RecommendResponse,
  RegionId,
} from "@/types/connectivity";
import {
  bayAreaDateKey,
  BAY_AREA_TIME_ZONE,
  distanceMiles,
  MAX_RADIUS_MILES,
  REGION_CENTERS,
  regionFor,
  riskFor,
} from "@/utils/forecast";

const ELEVATED_THRESHOLD = 70;

const demoModel: ModelInfo = {
  name: "demonstration-simulator",
  version: "demo",
  downlink: { frequency_ghz: 12, k: 0.024203, alpha: 1.151599 },
  uplink: { frequency_ghz: 14.25, k: 0.041319, alpha: 1.0952 },
  elevation_angle_deg: 45,
  polarization_tilt_deg: 45,
  fallback_rain_layer_depth_km: 2,
  rain_height_offset_km: 0.36,
  cloud: {
    recommendation: "ITU-R P.840-7",
    liquid_water_source: "Not used in demo mode",
    exceedance_probability_pct: 1,
    temperature_c: 0,
    downlink_k_l: 0.132679,
    uplink_k_l: 0.185986,
  },
  risk_bands: [90, 80, 70, 55].map((minimum_score) => ({ minimum_score, risk_level: riskFor(minimum_score) })),
  elevated_risk_threshold: ELEVATED_THRESHOLD,
  score_definition: "Demo mode: scores are simulated and do not come from the attenuation model.",
  limitations: ["All weather values and scores in demo mode are simulated."],
};

function demoSource(): ForecastSource {
  return {
    provider: "demonstration",
    fetched_at: new Date().toISOString(),
    stale: false,
    user_time_zone: BAY_AREA_TIME_ZONE,
    accumulation_note: "Simulated values.",
  };
}

const hourFormat = new Intl.DateTimeFormat("en-US", { timeZone: BAY_AREA_TIME_ZONE, hour: "2-digit", hourCycle: "h23" });

export async function demoHeatmap(resolutionMiles: number, region: RegionId): Promise<HeatmapResponse> {
  const center = REGION_CENTERS[region];
  return {
    region,
    center,
    radius_miles: MAX_RADIUS_MILES,
    resolution_miles: resolutionMiles,
    resolution_note: "Grid spacing controls display sampling only.",
    times: demoTimes,
    model: demoModel,
    forecast: demoSource(),
    cells: demoGrid(resolutionMiles, center),
  };
}

export async function demoConnectivity(point: GeographicCoordinate): Promise<ConnectivityResponse> {
  const region = regionFor(point) ?? "san-francisco";
  return {
    ...point,
    ground_elevation_m: null,
    region,
    distance_from_region_center_miles: distanceMiles(REGION_CENTERS[region], point),
    sky_obstruction: "unknown",
    model: demoModel,
    forecast: demoSource(),
    hourly: demoForecastAt(point),
  };
}

export async function demoRecommendations(request: RecommendRequest): Promise<RecommendResponse> {
  const requiredTimes = demoTimes.filter((time) => {
    const start = new Date(Date.parse(time) - 3_600_000);
    const day = bayAreaDateKey(start);
    const hour = Number(hourFormat.format(start));
    return day >= request.start_date && day <= request.end_date
      && hour >= request.start_hour && hour < request.end_hour;
  });
  const required = new Set(requiredTimes);
  const destinations: DestinationRecommendation[] = demoLocations.flatMap((location) => {
    const distance = distanceMiles(request.start, location);
    if (distance > request.radius_miles) return [];
    const hours = location.hourly.filter((entry) => required.has(entry.time));
    const scores = hours.map((entry) => entry.score ?? 0);
    const minimum = scores.length ? Math.min(...scores) : null;
    const average = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
    const best = hours.reduce<(typeof hours)[number] | undefined>((top, entry) =>
      !top || (entry.score ?? 0) > (top.score ?? 0) ? entry : top, undefined);
    return [{
      id: location.id,
      name: location.name,
      latitude: location.latitude,
      longitude: location.longitude,
      distance_miles: distance,
      rank: null,
      data_complete: hours.length > 0,
      required_hours: hours.length,
      scored_hours: hours.length,
      average_score: average,
      minimum_score: minimum,
      trip_risk_level: riskFor(minimum),
      best_time: best?.time ?? null,
      elevated_risk_periods: hours.filter((entry) => (entry.score ?? 0) < ELEVATED_THRESHOLD)
        .map((entry) => ({ start: entry.interval_start, end: entry.time, hours: 1, minimum_score: entry.score ?? 0 })),
      warning_types: [],
      explanation: "Demo mode: simulated scores, not a forecast.",
      sky_obstruction: "unknown",
      site_access: "unverified",
      ground_elevation_m: null,
      hourly: location.hourly,
    }];
  });
  destinations.sort((a, b) => (b.minimum_score ?? 0) - (a.minimum_score ?? 0)
    || (b.average_score ?? 0) - (a.average_score ?? 0) || a.distance_miles - b.distance_miles);
  destinations.forEach((destination, index) => { destination.rank = index + 1; });
  return {
    model: demoModel,
    forecast: demoSource(),
    window: { ...request, time_zone: BAY_AREA_TIME_ZONE, required_times: requiredTimes },
    ranking_rule: "Demo mode: simulated scores ranked by minimum, then average, then distance.",
    destinations,
  };
}
