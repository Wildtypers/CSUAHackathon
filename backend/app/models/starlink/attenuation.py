"""Rain attenuation estimates for a Starlink user terminal.

Pure functions with no network access so they can be tested in isolation.

Equations (see docs/methodology.md):

* Specific attenuation, ITU-R P.838-3:   gamma_R = k * R ** alpha        [dB/km]
* Rain height, after ITU-R P.839-4:      h_R = h_0 + 0.36                [km]
* Slant path through the rain layer:     L = (h_R - h_s) / sin(theta)    [km]
* Path attenuation:                      A = gamma_R * L                 [dB]
* Rain signal power index:               score = 100 * 10 ** (-A / 10)

This is a simplified uniform-path model, not a full ITU-R P.618 implementation.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from functools import lru_cache
from typing import Literal

from itur.models.itu838 import rain_specific_attenuation_coefficients

from app import config

RainLayerSource = Literal["freezing_level", "fallback"]


@dataclass(frozen=True)
class LinkAssumptions:
    downlink_frequency_ghz: float = config.DOWNLINK_FREQUENCY_GHZ
    uplink_frequency_ghz: float = config.UPLINK_FREQUENCY_GHZ
    elevation_angle_deg: float = config.DEFAULT_ELEVATION_ANGLE_DEG
    polarization_tilt_deg: float = config.POLARIZATION_TILT_DEG
    fallback_rain_layer_depth_km: float = config.FALLBACK_RAIN_LAYER_DEPTH_KM


DEFAULT_ASSUMPTIONS = LinkAssumptions()


@dataclass(frozen=True)
class RainLayer:
    depth_km: float
    rain_height_km: float | None
    source: RainLayerSource


@dataclass(frozen=True)
class HourlyAttenuation:
    rain_rate_mm_per_h: float
    rain_layer: RainLayer
    path_length_km: float
    downlink_specific_attenuation_db_per_km: float
    uplink_specific_attenuation_db_per_km: float
    downlink_attenuation_db: float
    uplink_attenuation_db: float
    attenuation_db: float
    score: float


def _require_finite(name: str, value: float) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError(f"{name} must be a finite number")
    return float(value)


@lru_cache(maxsize=64)
def rain_coefficients(
    frequency_ghz: float, elevation_angle_deg: float, polarization_tilt_deg: float
) -> tuple[float, float]:
    """Return ITU-R P.838-3 (k, alpha) for the given link geometry via ITU-Rpy."""
    frequency_ghz = _require_finite("frequency_ghz", frequency_ghz)
    if not 1.0 <= frequency_ghz <= 1000.0:
        raise ValueError("ITU-R P.838-3 covers 1–1000 GHz")
    k, alpha = rain_specific_attenuation_coefficients(
        frequency_ghz, elevation_angle_deg, polarization_tilt_deg
    )
    return float(k), float(alpha)


def specific_attenuation_db_per_km(rain_rate_mm_per_h: float, k: float, alpha: float) -> float:
    """gamma_R = k * R ** alpha, in dB/km."""
    rain_rate = _require_finite("rain_rate_mm_per_h", rain_rate_mm_per_h)
    if rain_rate < 0:
        raise ValueError("rain_rate_mm_per_h must be non-negative")
    return k * rain_rate**alpha


def rain_layer(
    freezing_level_height_m: float | None,
    ground_elevation_m: float | None,
    fallback_depth_km: float = config.FALLBACK_RAIN_LAYER_DEPTH_KM,
) -> RainLayer:
    """Estimate the vertical depth of the rain layer above the terminal.

    Uses h_R = h_0 + 0.36 km (ITU-R P.839-4), with the forecast freezing-level
    height as h_0. When h_R is at or below the ground, the depth is 0 (as in
    ITU-R P.618, no liquid-rain path). Falls back to a fixed depth when either
    input is missing or non-finite.
    """
    valid = all(
        value is not None and not isinstance(value, bool) and math.isfinite(value)
        for value in (freezing_level_height_m, ground_elevation_m)
    )
    if not valid:
        return RainLayer(depth_km=fallback_depth_km, rain_height_km=None, source="fallback")
    rain_height_km = freezing_level_height_m / 1000.0 + config.RAIN_HEIGHT_OFFSET_KM  # type: ignore[operator]
    depth_km = max(rain_height_km - ground_elevation_m / 1000.0, 0.0)  # type: ignore[operator]
    return RainLayer(depth_km=depth_km, rain_height_km=rain_height_km, source="freezing_level")


def slant_path_length_km(rain_layer_depth_km: float, elevation_angle_deg: float) -> float:
    """L = H / sin(theta). Valid for elevation angles well above the horizon."""
    depth = _require_finite("rain_layer_depth_km", rain_layer_depth_km)
    elevation = _require_finite("elevation_angle_deg", elevation_angle_deg)
    if depth < 0:
        raise ValueError("rain_layer_depth_km must be non-negative")
    if not 5.0 <= elevation <= 90.0:
        raise ValueError("elevation_angle_deg must be between 5 and 90 degrees")
    return depth / math.sin(math.radians(elevation))


def link_specific_attenuation_db_per_km(
    rain_rate_mm_per_h: float,
    frequency_ghz: float,
    assumptions: LinkAssumptions = DEFAULT_ASSUMPTIONS,
) -> float:
    """gamma_R for one link frequency using the configured geometry."""
    k, alpha = rain_coefficients(
        frequency_ghz, assumptions.elevation_angle_deg, assumptions.polarization_tilt_deg
    )
    return specific_attenuation_db_per_km(rain_rate_mm_per_h, k, alpha)


def path_attenuation_db(
    rain_rate_mm_per_h: float,
    frequency_ghz: float,
    path_length_km: float,
    assumptions: LinkAssumptions = DEFAULT_ASSUMPTIONS,
) -> float:
    """A = gamma_R * L for one frequency."""
    return link_specific_attenuation_db_per_km(rain_rate_mm_per_h, frequency_ghz, assumptions) * path_length_km


def signal_power_index(attenuation_db: float) -> float:
    """Convert rain attenuation to a 0–100 relative received-power index."""
    attenuation = _require_finite("attenuation_db", attenuation_db)
    if attenuation < 0:
        raise ValueError("attenuation_db must be non-negative")
    return min(100.0, max(0.0, 100.0 * 10 ** (-attenuation / 10.0)))


def evaluate_hour(
    rain_rate_mm_per_h: float,
    freezing_level_height_m: float | None,
    ground_elevation_m: float | None,
    assumptions: LinkAssumptions = DEFAULT_ASSUMPTIONS,
) -> HourlyAttenuation:
    """Compute uplink/downlink attenuation and the conservative score for one hour."""
    layer = rain_layer(
        freezing_level_height_m, ground_elevation_m, assumptions.fallback_rain_layer_depth_km
    )
    path_km = slant_path_length_km(layer.depth_km, assumptions.elevation_angle_deg)
    gamma_down = link_specific_attenuation_db_per_km(
        rain_rate_mm_per_h, assumptions.downlink_frequency_ghz, assumptions
    )
    gamma_up = link_specific_attenuation_db_per_km(
        rain_rate_mm_per_h, assumptions.uplink_frequency_ghz, assumptions
    )
    downlink = gamma_down * path_km
    uplink = gamma_up * path_km
    worst = max(downlink, uplink)
    return HourlyAttenuation(
        rain_rate_mm_per_h=float(rain_rate_mm_per_h),
        rain_layer=layer,
        path_length_km=path_km,
        downlink_specific_attenuation_db_per_km=gamma_down,
        uplink_specific_attenuation_db_per_km=gamma_up,
        downlink_attenuation_db=downlink,
        uplink_attenuation_db=uplink,
        attenuation_db=worst,
        score=signal_power_index(worst),
    )
