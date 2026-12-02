"""Request and response schemas. Mirrored in frontend/src/types/connectivity.ts."""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app import config

RiskLevel = Literal["Excellent", "Good", "Moderate", "Elevated", "High", "Unknown"]
WarningType = Literal["snow", "thunderstorm", "installation_wind", "installation_freezing"]


class Coordinate(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class RainCoefficients(BaseModel):
    frequency_ghz: float
    k: float
    alpha: float


class CloudModelInfo(BaseModel):
    recommendation: str = "ITU-R P.840-7"
    liquid_water_source: str = (
        "P.840 climatological reduced cloud liquid water × forecast max(low, mid) cloud cover"
    )
    exceedance_probability_pct: float
    temperature_c: float
    # K_l, (dB/km)/(g/m³)
    downlink_k_l: float
    uplink_k_l: float


class RiskBand(BaseModel):
    minimum_score: float
    risk_level: RiskLevel


class ModelInfo(BaseModel):
    name: str
    version: str
    downlink: RainCoefficients
    uplink: RainCoefficients
    elevation_angle_deg: float
    polarization_tilt_deg: float
    fallback_rain_layer_depth_km: float
    rain_height_offset_km: float
    cloud: CloudModelInfo
    risk_bands: list[RiskBand]
    elevated_risk_threshold: float
    score_definition: str
    limitations: list[str]


class ForecastSource(BaseModel):
    provider: Literal["open-meteo"] = "open-meteo"
    fetched_at: datetime
    stale: bool
    user_time_zone: str = config.USER_TIME_ZONE
    accumulation_note: str = (
        "Rain, showers and snowfall are totals for the hour ending at `time`."
    )


class WeatherWarning(BaseModel):
    type: WarningType
    message: str


class HourlyPrediction(BaseModel):
    time: datetime
    interval_start: datetime
    score: float | None = Field(default=None, ge=0, le=100)
    risk_level: RiskLevel
    data_status: Literal["ok", "missing_rainfall"]
    rain_rate_mm_per_h: float | None
    rain_mm: float | None
    showers_mm: float | None
    snowfall_cm: float | None
    precipitation_probability_pct: float | None
    cloud_cover_pct: float | None
    cloud_cover_low_pct: float | None
    cloud_cover_mid_pct: float | None
    temperature_f: float | None
    relative_humidity_pct: float | None
    wind_speed_mph: float | None
    weather_code: int | None
    freezing_level_height_m: float | None
    rain_height_km: float | None
    rain_layer_depth_km: float | None
    rain_layer_source: Literal["freezing_level", "fallback"] | None
    path_length_km: float | None
    downlink_specific_attenuation_db_per_km: float | None
    uplink_specific_attenuation_db_per_km: float | None
    downlink_attenuation_db: float | None
    uplink_attenuation_db: float | None
    cloud_liquid_water_kg_per_m2: float | None
    downlink_cloud_attenuation_db: float | None
    uplink_cloud_attenuation_db: float | None
    attenuation_db: float | None
    warnings: list[WeatherWarning]


class ConnectivityResponse(BaseModel):
    latitude: float
    longitude: float
    ground_elevation_m: float | None
    region: str
    distance_from_region_center_miles: float
    sky_obstruction: Literal["unknown"] = "unknown"
    model: ModelInfo
    forecast: ForecastSource
    hourly: list[HourlyPrediction]


class HeatmapCell(BaseModel):
    id: str
    latitude: float
    longitude: float
    polygon: list[tuple[float, float]]
    available: bool
    error: str | None = None
    scores: list[float | None]
    rain_rate_mm_per_h: list[float | None]
    precipitation_probability_pct: list[float | None]
    cloud_cover_pct: list[float | None]


class HeatmapResponse(BaseModel):
    region: str
    center: Coordinate
    radius_miles: float
    resolution_miles: float
    resolution_note: str = (
        "Grid spacing controls display sampling only; it does not describe "
        "the resolution or accuracy of the weather forecast."
    )
    times: list[datetime]
    model: ModelInfo
    forecast: ForecastSource
    cells: list[HeatmapCell]


class RecommendRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    start: Coordinate = Coordinate(
        latitude=config.REGION_CENTER_LATITUDE, longitude=config.REGION_CENTER_LONGITUDE
    )
    radius_miles: float = Field(default=config.MAX_RADIUS_MILES, ge=1, le=config.MAX_RADIUS_MILES)
    start_date: date
    end_date: date
    start_hour: int = Field(ge=0, le=23)
    end_hour: int = Field(ge=1, le=24)
    equipment: Literal["starlink"] = "starlink"

    @model_validator(mode="after")
    def check_window(self) -> RecommendRequest:
        if self.end_date < self.start_date:
            raise ValueError("end_date must be on or after start_date")
        if self.end_hour <= self.start_hour:
            raise ValueError("end_hour must be after start_hour")
        return self


class RiskPeriod(BaseModel):
    start: datetime
    end: datetime
    hours: int
    minimum_score: float


class DestinationRecommendation(BaseModel):
    id: str
    name: str
    latitude: float
    longitude: float
    distance_miles: float
    rank: int | None
    data_complete: bool
    required_hours: int
    scored_hours: int
    average_score: float | None
    minimum_score: float | None
    trip_risk_level: RiskLevel
    best_time: datetime | None
    elevated_risk_periods: list[RiskPeriod]
    warning_types: list[WarningType]
    explanation: str
    sky_obstruction: Literal["unknown"] = "unknown"
    site_access: Literal["unverified"] = "unverified"
    ground_elevation_m: float | None
    hourly: list[HourlyPrediction]


class RecommendWindow(BaseModel):
    start_date: date
    end_date: date
    start_hour: int
    end_hour: int
    time_zone: str
    required_times: list[datetime]


class RecommendResponse(BaseModel):
    model: ModelInfo
    forecast: ForecastSource
    window: RecommendWindow
    ranking_rule: str
    destinations: list[DestinationRecommendation]


class HealthResponse(BaseModel):
    status: Literal["ok"]
    model_version: str
    cached_locations: int
    time: datetime
