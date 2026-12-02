export interface GeographicCoordinate {
  latitude: number;
  longitude: number;
}

export type RiskLevel = "Excellent" | "Good" | "Moderate" | "Elevated" | "High";
export type MapLayer = "suitability" | "precipitation" | "clouds";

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
  baseScore: number;
  riskFactor: string;
}

export interface DestinationRecommendation extends Location {
  distance: number;
  score: number;
  risk: RiskLevel;
  bestHour: string;
  forecast: HourlyConnectivityForecast[];
}

export interface SearchPreferences {
  start: GeographicCoordinate;
  radius: number;
  startDate: string;
  endDate: string;
  startHour: number;
  endHour: number;
  equipment: "starlink";
}

export interface GridCell {
  id: string;
  center: GeographicCoordinate;
  polygon: [number, number][];
  forecast: HourlyConnectivityForecast[];
  provider: "demonstration";
  resolutionMiles: number;
}
