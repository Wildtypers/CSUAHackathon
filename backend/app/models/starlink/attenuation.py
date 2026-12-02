"""Rain and cloud attenuation estimates for a Starlink user terminal.

Pure functions with no network access so they can be tested in isolation.

Equations (see docs/methodology.md):

* Specific attenuation, ITU-R P.838-3:   gamma_R = k * R ** alpha        [dB/km]
* Rain height, after ITU-R P.839-4:      h_R = h_0 + 0.36                [km]
* Slant path through the rain layer:     L = (h_R - h_s) / sin(theta)    [km]
* Rain path attenuation:                 A_R = gamma_R * L               [dB]
* Cloud attenuation, ITU-R P.840-7:      A_C = L_c * K_l / sin(theta)    [dB]
* Columnar cloud liquid water (heuristic): L_c = L_red(p) * f_cloud      [kg/m²]
* Total per link:                        A = A_R + A_C
* Signal power index:                    score = 100 * 10 ** (-A / 10)

L_red(p) is the P.840 climatological reduced cloud liquid water exceeded p% of
an average year; f_cloud is the forecast low/mid cloud cover fraction. Scaling
a climatological value by cloud cover is a SignalScout assumption, not P.840.

This is a simplified uniform-path model, not a full ITU-R P.618 implementation.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from functools import lru_cache
from typing import Literal

from itur.models.itu838 import rain_specific_attenuation_coefficients
from itur.models.itu840 import (
    columnar_content_reduced_liquid,
    specific_attenuation_coefficients as cloud_specific_attenuation_coefficients,
)

from app import config

RainLayerSource = Literal["freezing_level", "fallback"]


@dataclass(frozen=True)
class LinkAssumptions:
    downlink_frequency_ghz: float = config.DOWNLINK_FREQUENCY_GHZ
    uplink_frequency_ghz: float = config.UPLINK_FREQUENCY_GHZ
    elevation_angle_deg: float = config.DEFAULT_ELEVATION_ANGLE_DEG
    polarization_tilt_deg: float = config.POLARIZATION_TILT_DEG
    fallback_rain_layer_depth_km: float = config.FALLBACK_RAIN_LAYER_DEPTH_KM
    cloud_exceedance_probability_pct: float = config.CLOUD_EXCEEDANCE_PROBABILITY_PCT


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
    downlink_attenuation_db: float  # rain only
    uplink_attenuation_db: float  # rain only
    cloud_liquid_water_kg_per_m2: float | None
    downlink_cloud_attenuation_db: float | None
    uplink_cloud_attenuation_db: float | None
    attenuation_db: float  # larger of the two links' rain + cloud totals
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


@lru_cache(maxsize=64)
def cloud_coefficient(frequency_ghz: float) -> float:
    """ITU-R P.840-7 cloud specific attenuation coefficient K_l, (dB/km)/(g/m³), at 0 °C."""
    frequency_ghz = _require_finite("frequency_ghz", frequency_ghz)
    if not 1.0 <= frequency_ghz <= 1000.0:
        raise ValueError("ITU-R P.840 covers frequencies up to 1000 GHz")
    # ITU-Rpy returns a dimensionless 0-d array here (not an astropy Quantity).
    coefficient = cloud_specific_attenuation_coefficients(frequency_ghz, config.CLOUD_TEMPERATURE_C)
    return float(getattr(coefficient, "value", coefficient))


@lru_cache(maxsize=4096)
def _climatological_liquid_water(latitude: float, longitude: float, probability_pct: float) -> float:
    value = columnar_content_reduced_liquid(latitude, longitude % 360.0, probability_pct).value
    return max(float(value), 0.0)


def climatological_liquid_water_kg_per_m2(
    latitude: float, longitude: float, probability_pct: float = config.CLOUD_EXCEEDANCE_PROBABILITY_PCT
) -> float:
    """P.840-7 reduced columnar cloud liquid water exceeded `probability_pct` of an average year.

    Read from the ITU digital maps bundled with ITU-Rpy (about 1.1° grid). Inputs
    are rounded to 0.01° for caching, well below the map resolution.
    """
    latitude = _require_finite("latitude", latitude)
    longitude = _require_finite("longitude", longitude)
    if not -90.0 <= latitude <= 90.0:
        raise ValueError("latitude must be between -90 and 90 degrees")
    return _climatological_liquid_water(round(latitude, 2), round(longitude, 2), probability_pct)


def cloud_fraction(cloud_cover_low_pct: float | None, cloud_cover_mid_pct: float | None) -> float | None:
    """Fraction of sky with low or mid cloud, assuming maximum overlap: max(low, mid) / 100.

    High cloud (above ~8 km) is mostly ice, which P.840 treats as negligible, so it
    is excluded. Returns None when either layer is missing.
    """
    if cloud_cover_low_pct is None or cloud_cover_mid_pct is None:
        return None
    low = _require_finite("cloud_cover_low_pct", cloud_cover_low_pct)
    mid = _require_finite("cloud_cover_mid_pct", cloud_cover_mid_pct)
    if not (0.0 <= low <= 100.0 and 0.0 <= mid <= 100.0):
        raise ValueError("cloud cover must be between 0 and 100 percent")
    return max(low, mid) / 100.0


def cloud_attenuation_db(
    liquid_water_kg_per_m2: float, frequency_ghz: float, elevation_angle_deg: float
) -> float:
    """A_C = L * K_l / sin(theta), ITU-R P.840-7."""
    liquid = _require_finite("liquid_water_kg_per_m2", liquid_water_kg_per_m2)
    elevation = _require_finite("elevation_angle_deg", elevation_angle_deg)
    if liquid < 0:
        raise ValueError("liquid_water_kg_per_m2 must be non-negative")
    if not 5.0 <= elevation <= 90.0:
        raise ValueError("elevation_angle_deg must be between 5 and 90 degrees")
    return liquid * cloud_coefficient(frequency_ghz) / math.sin(math.radians(elevation))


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
    """Convert total modeled attenuation to a 0–100 relative received-power index."""
    attenuation = _require_finite("attenuation_db", attenuation_db)
    if attenuation < 0:
        raise ValueError("attenuation_db must be non-negative")
    return min(100.0, max(0.0, 100.0 * 10 ** (-attenuation / 10.0)))


def evaluate_hour(
    rain_rate_mm_per_h: float,
    freezing_level_height_m: float | None,
    ground_elevation_m: float | None,
    assumptions: LinkAssumptions = DEFAULT_ASSUMPTIONS,
    cloud_liquid_water_kg_per_m2: float | None = 0.0,
) -> HourlyAttenuation:
    """Compute uplink/downlink attenuation and the conservative score for one hour.

    `cloud_liquid_water_kg_per_m2=None` means cloud liquid water is unknown: the
    cloud terms are reported as None and the score reflects rain only.
    """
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
    if cloud_liquid_water_kg_per_m2 is None:
        cloud_down = cloud_up = None
    else:
        cloud_down = cloud_attenuation_db(
            cloud_liquid_water_kg_per_m2, assumptions.downlink_frequency_ghz, assumptions.elevation_angle_deg
        )
        cloud_up = cloud_attenuation_db(
            cloud_liquid_water_kg_per_m2, assumptions.uplink_frequency_ghz, assumptions.elevation_angle_deg
        )
    worst = max(downlink + (cloud_down or 0.0), uplink + (cloud_up or 0.0))
    return HourlyAttenuation(
        rain_rate_mm_per_h=float(rain_rate_mm_per_h),
        rain_layer=layer,
        path_length_km=path_km,
        downlink_specific_attenuation_db_per_km=gamma_down,
        uplink_specific_attenuation_db_per_km=gamma_up,
        downlink_attenuation_db=downlink,
        uplink_attenuation_db=uplink,
        cloud_liquid_water_kg_per_m2=(
            None if cloud_liquid_water_kg_per_m2 is None else float(cloud_liquid_water_kg_per_m2)
        ),
        downlink_cloud_attenuation_db=cloud_down,
        uplink_cloud_attenuation_db=cloud_up,
        attenuation_db=worst,
        score=signal_power_index(worst),
    )
