"""Score classification and informational weather warnings.

Warnings are reported separately and never change the numerical score.
"""

from __future__ import annotations

from typing import Literal

from app import config

RiskLevel = Literal["Excellent", "Good", "Moderate", "Elevated", "High", "Unknown"]
WarningType = Literal["snow", "thunderstorm", "installation_wind", "installation_freezing"]


def risk_level(score: float | None) -> RiskLevel:
    if score is None:
        return "Unknown"
    for minimum, label in config.RISK_BANDS:
        if score >= minimum:
            return label  # type: ignore[return-value]
    return "High"


def weather_warnings(
    *,
    snowfall_cm: float | None,
    weather_code: int | None,
    wind_speed_mph: float | None,
    temperature_f: float | None,
    rain_rate_mm_per_h: float | None,
) -> list[tuple[WarningType, str]]:
    warnings: list[tuple[WarningType, str]] = []
    if snowfall_cm is not None and snowfall_cm > 0:
        warnings.append((
            "snow",
            f"{snowfall_cm:g} cm snowfall forecast. Snow accumulation on the dish is not "
            "included in the score.",
        ))
    if weather_code is not None and weather_code in config.THUNDERSTORM_WEATHER_CODES:
        warnings.append((
            "thunderstorm",
            "Thunderstorm forecast. Avoid installing or adjusting equipment outdoors.",
        ))
    if wind_speed_mph is not None and wind_speed_mph >= config.INSTALLATION_WIND_WARNING_MPH:
        warnings.append((
            "installation_wind",
            f"Sustained wind of {wind_speed_mph:.0f} mph at 10 m. Secure the mount before setup.",
        ))
    wet = (rain_rate_mm_per_h or 0) > 0 or (snowfall_cm or 0) > 0
    if temperature_f is not None and temperature_f <= config.FREEZING_TEMPERATURE_F and wet:
        warnings.append((
            "installation_freezing",
            "Precipitation near or below freezing. Ice may form on equipment.",
        ))
    return warnings
