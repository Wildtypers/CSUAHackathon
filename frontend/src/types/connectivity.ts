// API contracts mirrored from backend/app/schemas/connectivity.py.
// Timestamps are ISO 8601 strings in UTC.

export interface GeographicCoordinate {
  latitude: number;
  longitude: number;
}

export type RiskLevel = "Excellent" | "Good" | "Moderate" | "Elevated" | "High" | "Unknown";
export type MapLayer = "suitability" | "precipitation" | "clouds";
export type WarningType = "snow" | "thunderstorm" | "installation_wind" | "installation_freezing";
export type DataMode = "live" | "demo";

export interface RainCoefficients {
  frequency_ghz: number;
  k: number;
  alpha: number;
}

/** ITU-R P.840-7 cloud attenuation settings. K_l is in (dB/km)/(g/m³). */
export interface CloudModelInfo {
  recommendation: string;
  liquid_water_source: string;
  exceedance_probability_pct: number;
  temperature_c: number;
  downlink_k_l: number;
  uplink_k_l: number;
}

export interface ModelInfo {
  name: string;
  version: string;
  downlink: RainCoefficients;
  uplink: RainCoefficients;
  elevation_angle_deg: number;
  polarization_tilt_deg: number;
  fallback_rain_layer_depth_km: number;
  rain_height_offset_km: number;
  cloud: CloudModelInfo;
  risk_bands: { minimum_score: number; risk_level: RiskLevel }[];
  elevated_risk_threshold: number;
  score_definition: string;
  limitations: string[];
}

export interface ForecastSource {
  // "demonstration" exists only in the frontend's explicitly enabled demo mode.
  provider: "open-meteo" | "demonstration";
  fetched_at: string;
  stale: boolean;
  user_time_zone: string;
  accumulation_note: string;
}

export interface WeatherWarning {
  type: WarningType;
  message: string;
}

export interface HourlyPrediction {
  time: string;
  interval_start: string;
  score: number | null;
  risk_level: RiskLevel;
  data_status: "ok" | "missing_rainfall";
  rain_rate_mm_per_h: number | null;
  rain_mm: number | null;
  showers_mm: number | null;
  snowfall_cm: number | null;
  precipitation_probability_pct: number | null;
  cloud_cover_pct: number | null;
  cloud_cover_low_pct: number | null;
  cloud_cover_mid_pct: number | null;
  temperature_f: number | null;
  relative_humidity_pct: number | null;
  wind_speed_mph: number | null;
  weather_code: number | null;
  freezing_level_height_m: number | null;
  rain_height_km: number | null;
  rain_layer_depth_km: number | null;
  rain_layer_source: "freezing_level" | "fallback" | null;
  path_length_km: number | null;
  downlink_specific_attenuation_db_per_km: number | null;
  uplink_specific_attenuation_db_per_km: number | null;
  downlink_attenuation_db: number | null;
  /** Rain-only attenuation per link. */
  uplink_attenuation_db: number | null;
  /** Estimated columnar cloud liquid water (heuristic; null when cloud layers are missing). */
  cloud_liquid_water_kg_per_m2: number | null;
  downlink_cloud_attenuation_db: number | null;
  uplink_cloud_attenuation_db: number | null;
  /** Larger of the two links' rain + cloud totals; sets the score. */
  attenuation_db: number | null;
  warnings: WeatherWarning[];
}

/** Supported region ids, matching backend config.REGION_CENTERS. */
export type RegionId = "san-francisco" | "los-angeles";

export interface ConnectivityResponse {
  latitude: number;
  longitude: number;
  ground_elevation_m: number | null;
  region: RegionId;
  distance_from_region_center_miles: number;
  sky_obstruction: "unknown";
  model: ModelInfo;
  forecast: ForecastSource;
  hourly: HourlyPrediction[];
}

export interface HeatmapCell {
  id: string;
  latitude: number;
  longitude: number;
  polygon: [number, number][];
  available: boolean;
  error: string | null;
  scores: (number | null)[];
  rain_rate_mm_per_h: (number | null)[];
  precipitation_probability_pct: (number | null)[];
  cloud_cover_pct: (number | null)[];
}

export interface HeatmapResponse {
  region: RegionId;
  center: GeographicCoordinate;
  radius_miles: number;
  resolution_miles: number;
  resolution_note: string;
  times: string[];
  model: ModelInfo;
  forecast: ForecastSource;
  cells: HeatmapCell[];
}

export interface RecommendRequest {
  start: GeographicCoordinate;
  radius_miles: number;
  start_date: string;
  end_date: string;
  start_hour: number;
  end_hour: number;
  equipment: "starlink";
}

export interface RiskPeriod {
  start: string;
  end: string;
  hours: number;
  minimum_score: number;
}

export interface DestinationRecommendation extends GeographicCoordinate {
  id: string;
  name: string;
  distance_miles: number;
  rank: number | null;
  data_complete: boolean;
  required_hours: number;
  scored_hours: number;
  average_score: number | null;
  minimum_score: number | null;
  trip_risk_level: RiskLevel;
  best_time: string | null;
  elevated_risk_periods: RiskPeriod[];
  warning_types: WarningType[];
  explanation: string;
  sky_obstruction: "unknown";
  site_access: "unverified";
  ground_elevation_m: number | null;
  hourly: HourlyPrediction[];
}

export interface RecommendResponse {
  model: ModelInfo;
  forecast: ForecastSource;
  window: {
    start_date: string;
    end_date: string;
    start_hour: number;
    end_hour: number;
    time_zone: string;
    required_times: string[];
  };
  ranking_rule: string;
  destinations: DestinationRecommendation[];
}

// UI state

export interface SearchPreferences {
  start: GeographicCoordinate;
  radius: number;
  startDate: string;
  endDate: string;
  startHour: number;
  endHour: number;
  equipment: "starlink";
}

export type AsyncState<T> =
  | { status: "idle" }
  | { status: "loading"; previous?: T }
  | { status: "success"; data: T }
  | { status: "error"; error: string; previous?: T };
