export interface GeographicCoordinate {
  latitude: number;
  longitude: number;
}

export type EquipmentType = "starlink" | "cellular" | "hybrid";
export type RiskLevel = "Excellent" | "Good" | "Moderate" | "Elevated" | "High";

export interface HourlyConnectivityForecast {
  hour: number;
  date: Date;
  score: number;
  rain: number;
  precipitation: number;
  clouds: number;
  temperature: number;
  wind: number;
  snowfall: number;
}

export interface Location extends GeographicCoordinate {
  id: string;
  name: string;
  subtitle: string;
  baseScore: number;
  riskFactor: string;
  sourceId?: number;
  campgroundType?: string;
  campgroundSubtype?: string;
  unitNumber?: string;
  detail?: string;
  what3words?: string;
}

export interface DestinationRecommendation extends Location {
  distance: number;
  score: number;
  risk: RiskLevel;
  bestWindow: string;
  forecast: HourlyConnectivityForecast[];
}

export interface SearchPreferences {
  start: GeographicCoordinate;
  radius: number;
  startDate: string;
  endDate: string;
  startHour: number;
  endHour: number;
  equipment: EquipmentType;
}

export interface GridCell {
  id: string;
  center: GeographicCoordinate;
  polygon: [number, number][];
  baseScore: number;
  provider: "demonstration" | "open-meteo";
  resolutionMiles: number;
}

export interface WeatherGridRequest {
  center: GeographicCoordinate;
  radiusMiles: number;
  resolutionMiles: number;
  forecastHour: number;
}

export interface WeatherForecast {
  locationId: string;
  hours: HourlyConnectivityForecast[];
}

export interface ConnectivityAssessment {
  score: number;
  risk: RiskLevel;
  explanation: string;
}
