"""Turns parsed weather forecasts into hourly Starlink suitability predictions."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from app import config
from app.models.starlink.attenuation import (
    DEFAULT_ASSUMPTIONS,
    LinkAssumptions,
    climatological_liquid_water_kg_per_m2,
    cloud_coefficient,
    cloud_fraction,
    evaluate_hour,
    rain_coefficients,
)
from app.models.starlink.scoring import risk_level, weather_warnings
from app.schemas.connectivity import (
    ForecastSource,
    HourlyPrediction,
    CloudModelInfo,
    ModelInfo,
    RainCoefficients,
    RiskBand,
    WeatherWarning,
)
from app.services.weather import HourlyWeather, LocationForecast

PRECISION = 3


def _round(value: float | None) -> float | None:
    return None if value is None else round(value, PRECISION)


def liquid_rain_rate_mm_per_h(rain_mm: float | None, showers_mm: float | None) -> float | None:
    """Hourly liquid rainfall intensity.

    Open-Meteo reports large-scale `rain` and convective `showers` as separate,
    non-overlapping parts of the preceding hour's precipitation, so their sum is
    the liquid total. If either is missing the rate is unknown, never zero.
    """
    if rain_mm is None or showers_mm is None:
        return None
    return rain_mm + showers_mm


def cloud_liquid_water_kg_per_m2(
    weather: HourlyWeather, climatological_liquid_water: float | None
) -> float | None:
    """Heuristic hourly columnar cloud liquid water: L_red(p) × low/mid cloud fraction.

    None when the climatology or either cloud layer is unavailable.
    """
    fraction = cloud_fraction(weather.cloud_cover_low_pct, weather.cloud_cover_mid_pct)
    if fraction is None or climatological_liquid_water is None:
        return None
    return climatological_liquid_water * fraction


def predict_hour(
    weather: HourlyWeather,
    ground_elevation_m: float | None,
    assumptions: LinkAssumptions = DEFAULT_ASSUMPTIONS,
    climatological_liquid_water: float | None = None,
) -> HourlyPrediction:
    rain_rate = liquid_rain_rate_mm_per_h(weather.rain_mm, weather.showers_mm)
    cloud_liquid = cloud_liquid_water_kg_per_m2(weather, climatological_liquid_water)
    result = (
        evaluate_hour(
            rain_rate,
            weather.freezing_level_height_m,
            ground_elevation_m,
            assumptions,
            cloud_liquid_water_kg_per_m2=cloud_liquid,
        )
        if rain_rate is not None
        else None
    )
    warnings = weather_warnings(
        snowfall_cm=weather.snowfall_cm,
        weather_code=weather.weather_code,
        wind_speed_mph=weather.wind_speed_mph,
        temperature_f=weather.temperature_f,
        rain_rate_mm_per_h=rain_rate,
    )
    score = _round(result.score) if result else None
    return HourlyPrediction(
        time=weather.time,
        interval_start=weather.time - timedelta(hours=1),
        score=score,
        risk_level=risk_level(score),
        data_status="ok" if result else "missing_rainfall",
        rain_rate_mm_per_h=_round(rain_rate),
        rain_mm=weather.rain_mm,
        showers_mm=weather.showers_mm,
        snowfall_cm=weather.snowfall_cm,
        precipitation_probability_pct=weather.precipitation_probability_pct,
        cloud_cover_pct=weather.cloud_cover_pct,
        cloud_cover_low_pct=weather.cloud_cover_low_pct,
        cloud_cover_mid_pct=weather.cloud_cover_mid_pct,
        temperature_f=weather.temperature_f,
        relative_humidity_pct=weather.relative_humidity_pct,
        wind_speed_mph=weather.wind_speed_mph,
        weather_code=weather.weather_code,
        freezing_level_height_m=weather.freezing_level_height_m,
        rain_height_km=_round(result.rain_layer.rain_height_km) if result else None,
        rain_layer_depth_km=_round(result.rain_layer.depth_km) if result else None,
        rain_layer_source=result.rain_layer.source if result else None,
        path_length_km=_round(result.path_length_km) if result else None,
        downlink_specific_attenuation_db_per_km=(
            round(result.downlink_specific_attenuation_db_per_km, 5) if result else None
        ),
        uplink_specific_attenuation_db_per_km=(
            round(result.uplink_specific_attenuation_db_per_km, 5) if result else None
        ),
        downlink_attenuation_db=_round(result.downlink_attenuation_db) if result else None,
        uplink_attenuation_db=_round(result.uplink_attenuation_db) if result else None,
        cloud_liquid_water_kg_per_m2=_round(cloud_liquid),
        downlink_cloud_attenuation_db=_round(result.downlink_cloud_attenuation_db) if result else None,
        uplink_cloud_attenuation_db=_round(result.uplink_cloud_attenuation_db) if result else None,
        attenuation_db=_round(result.attenuation_db) if result else None,
        warnings=[WeatherWarning(type=kind, message=message) for kind, message in warnings],
    )


def predict_location(
    forecast: LocationForecast, assumptions: LinkAssumptions = DEFAULT_ASSUMPTIONS
) -> list[HourlyPrediction]:
    climatology = climatological_liquid_water_kg_per_m2(
        forecast.latitude, forecast.longitude, assumptions.cloud_exceedance_probability_pct
    )
    return [
        predict_hour(hour, forecast.ground_elevation_m, assumptions, climatology)
        for hour in forecast.hours
    ]


def model_info(assumptions: LinkAssumptions = DEFAULT_ASSUMPTIONS) -> ModelInfo:
    def coefficients(frequency_ghz: float) -> RainCoefficients:
        k, alpha = rain_coefficients(
            frequency_ghz, assumptions.elevation_angle_deg, assumptions.polarization_tilt_deg
        )
        return RainCoefficients(frequency_ghz=frequency_ghz, k=round(k, 6), alpha=round(alpha, 6))

    return ModelInfo(
        name=config.MODEL_NAME,
        version=config.MODEL_VERSION,
        downlink=coefficients(assumptions.downlink_frequency_ghz),
        uplink=coefficients(assumptions.uplink_frequency_ghz),
        elevation_angle_deg=assumptions.elevation_angle_deg,
        polarization_tilt_deg=assumptions.polarization_tilt_deg,
        fallback_rain_layer_depth_km=assumptions.fallback_rain_layer_depth_km,
        rain_height_offset_km=config.RAIN_HEIGHT_OFFSET_KM,
        cloud=CloudModelInfo(
            exceedance_probability_pct=assumptions.cloud_exceedance_probability_pct,
            temperature_c=config.CLOUD_TEMPERATURE_C,
            downlink_k_l=round(cloud_coefficient(assumptions.downlink_frequency_ghz), 6),
            uplink_k_l=round(cloud_coefficient(assumptions.uplink_frequency_ghz), 6),
        ),
        risk_bands=[RiskBand(minimum_score=minimum, risk_level=label) for minimum, label in config.RISK_BANDS],
        elevated_risk_threshold=config.ELEVATED_RISK_THRESHOLD,
        score_definition=(
            "Relative received-power index after modeled rain and cloud attenuation: "
            "100 × 10^(−A/10), where A is the larger of the uplink and downlink "
            "rain + cloud attenuation in dB. Not an outage probability, uptime, or throughput."
        ),
        limitations=[
            "Uses hourly forecast rainfall totals, which understate short rain bursts.",
            "Uniform rain along a simplified slant path; not a full ITU-R P.618 calculation.",
            "Cloud liquid water is not forecast: it is estimated as the ITU-R P.840 "
            "climatological value exceeded 1% of the year, scaled by forecast low/mid "
            "cloud cover. This scaling is an uncalibrated SignalScout heuristic.",
            "If low or mid cloud cover is missing, the cloud term is omitted and the "
            "score reflects rain only.",
            "Ignores gaseous, scintillation, and wet-antenna losses.",
            "Fixed 45° elevation; actual Starlink satellite geometry varies.",
            "Sky obstructions (terrain, buildings, trees) are not assessed.",
            "Not validated against measured Starlink performance.",
        ],
    )


def forecast_source(forecasts: list[LocationForecast]) -> ForecastSource:
    fetched: list[datetime] = [forecast.fetched_at for forecast in forecasts]
    return ForecastSource(
        fetched_at=min(fetched) if fetched else datetime.now(UTC),
        stale=any(forecast.stale for forecast in forecasts),
    )
