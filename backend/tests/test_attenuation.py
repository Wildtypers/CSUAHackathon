import math

import pytest

from app.models.starlink.attenuation import (
    DEFAULT_ASSUMPTIONS,
    LinkAssumptions,
    evaluate_hour,
    path_attenuation_db,
    rain_coefficients,
    rain_layer,
    signal_power_index,
    slant_path_length_km,
    specific_attenuation_db_per_km,
)
from app.models.starlink.scoring import risk_level, weather_warnings


def test_coefficients_match_itu_p838_3_table_at_12_ghz():
    # ITU-R P.838-3 Table 5, 12 GHz: kH=0.02386 αH=1.1825, kV=0.02455 αV=1.1216
    k_h, alpha_h = rain_coefficients(12.0, 0.0, 0.0)
    k_v, alpha_v = rain_coefficients(12.0, 0.0, 90.0)
    assert k_h == pytest.approx(0.02386, rel=1e-3)
    assert alpha_h == pytest.approx(1.1825, rel=1e-3)
    assert k_v == pytest.approx(0.02455, rel=1e-3)
    assert alpha_v == pytest.approx(1.1216, rel=1e-3)


def test_45_degree_tilt_averages_polarizations():
    k_h, _ = rain_coefficients(12.0, 45.0, 0.0)
    k_v, _ = rain_coefficients(12.0, 45.0, 90.0)
    k, _ = rain_coefficients(12.0, 45.0, 45.0)
    assert k == pytest.approx((k_h + k_v) / 2)


def test_zero_rainfall_gives_zero_attenuation_and_full_score():
    result = evaluate_hour(0.0, 2500.0, 20.0)
    assert result.downlink_attenuation_db == 0
    assert result.uplink_attenuation_db == 0
    assert result.score == 100


def test_increasing_rainfall_increases_attenuation_and_lowers_score():
    results = [evaluate_hour(rate, 2500.0, 20.0) for rate in (0.5, 2, 5, 10, 25)]
    attenuations = [r.attenuation_db for r in results]
    scores = [r.score for r in results]
    assert attenuations == sorted(attenuations)
    assert len(set(attenuations)) == len(attenuations)
    assert scores == sorted(scores, reverse=True)


def test_uplink_frequency_attenuates_more_and_sets_the_conservative_score():
    result = evaluate_hour(8.0, 2500.0, 20.0)
    assert result.uplink_attenuation_db > result.downlink_attenuation_db
    assert result.attenuation_db == result.uplink_attenuation_db
    assert result.score == pytest.approx(signal_power_index(result.uplink_attenuation_db))


def test_hour_result_is_gamma_times_path_per_link():
    result = evaluate_hour(6.0, 2500.0, 20.0)
    assert result.downlink_attenuation_db == pytest.approx(
        result.downlink_specific_attenuation_db_per_km * result.path_length_km
    )
    assert result.uplink_attenuation_db == pytest.approx(
        result.uplink_specific_attenuation_db_per_km * result.path_length_km
    )


def test_specific_attenuation_formula():
    assert specific_attenuation_db_per_km(10.0, 0.02, 1.2) == pytest.approx(0.02 * 10**1.2)


def test_lower_elevation_angle_lengthens_path_and_attenuation():
    high = evaluate_hour(5.0, 2500.0, 20.0, LinkAssumptions(elevation_angle_deg=80))
    low = evaluate_hour(5.0, 2500.0, 20.0, LinkAssumptions(elevation_angle_deg=25))
    assert low.path_length_km > high.path_length_km
    assert low.attenuation_db > high.attenuation_db
    assert slant_path_length_km(2.0, 30.0) == pytest.approx(4.0)
    assert slant_path_length_km(2.0, 90.0) == pytest.approx(2.0)


def test_deeper_rain_layer_increases_attenuation():
    shallow = evaluate_hour(5.0, 1500.0, 20.0)
    deep = evaluate_hour(5.0, 4000.0, 20.0)
    assert deep.rain_layer.depth_km > shallow.rain_layer.depth_km
    assert deep.attenuation_db > shallow.attenuation_db


def test_rain_layer_uses_p839_offset_and_ground_elevation():
    layer = rain_layer(3000.0, 500.0)
    assert layer.source == "freezing_level"
    assert layer.rain_height_km == pytest.approx(3.36)
    assert layer.depth_km == pytest.approx(2.86)


def test_rain_layer_below_ground_has_zero_depth():
    layer = rain_layer(100.0, 900.0)
    assert layer.depth_km == 0
    assert evaluate_hour(5.0, 100.0, 900.0).score == 100


@pytest.mark.parametrize("freezing, ground", [(None, 20.0), (2500.0, None), (math.nan, 20.0)])
def test_rain_layer_falls_back_when_inputs_missing(freezing, ground):
    layer = rain_layer(freezing, ground)
    assert layer.source == "fallback"
    assert layer.depth_km == DEFAULT_ASSUMPTIONS.fallback_rain_layer_depth_km


def test_score_normalization():
    assert signal_power_index(0) == 100
    assert signal_power_index(3.0103) == pytest.approx(50, rel=1e-4)
    assert signal_power_index(10) == pytest.approx(10)
    assert 0 <= signal_power_index(500) < 1e-40


@pytest.mark.parametrize("bad", [math.nan, math.inf, -1.0])
def test_invalid_inputs_raise(bad):
    with pytest.raises(ValueError):
        specific_attenuation_db_per_km(bad, 0.02, 1.2)
    with pytest.raises(ValueError):
        signal_power_index(bad)


def test_invalid_elevation_rejected():
    with pytest.raises(ValueError):
        slant_path_length_km(2.0, 0.0)


def test_path_attenuation_scales_linearly_with_length():
    one = path_attenuation_db(5.0, 12.0, 1.0)
    assert path_attenuation_db(5.0, 12.0, 3.0) == pytest.approx(3 * one)


def test_risk_levels():
    assert risk_level(None) == "Unknown"
    assert risk_level(95) == "Excellent"
    assert risk_level(80) == "Good"
    assert risk_level(70) == "Moderate"
    assert risk_level(60) == "Elevated"
    assert risk_level(10) == "High"


def test_warnings_are_separate_from_score():
    warnings = dict(weather_warnings(
        snowfall_cm=1.2, weather_code=95, wind_speed_mph=30, temperature_f=30, rain_rate_mm_per_h=0
    ))
    assert set(warnings) == {"snow", "thunderstorm", "installation_wind", "installation_freezing"}
    assert weather_warnings(
        snowfall_cm=None, weather_code=None, wind_speed_mph=None, temperature_f=None,
        rain_rate_mm_per_h=None,
    ) == []


# --- Cloud attenuation (ITU-R P.840-7) ------------------------------------

from app.models.starlink.attenuation import (  # noqa: E402
    climatological_liquid_water_kg_per_m2,
    cloud_attenuation_db,
    cloud_coefficient,
    cloud_fraction,
)


def test_cloud_coefficient_matches_itu_rpy_and_rises_with_frequency():
    # ITU-Rpy P.840-7 double-Debye K_l at 0 °C.
    assert cloud_coefficient(12.0) == pytest.approx(0.13268, rel=1e-3)
    assert cloud_coefficient(14.25) > cloud_coefficient(12.0)


def test_cloud_attenuation_matches_itu_rpy_reference():
    from itur.models.itu840 import cloud_attenuation

    liquid = climatological_liquid_water_kg_per_m2(37.7749, -122.4194, 1.0)
    expected = float(cloud_attenuation(37.7749, -122.4194, 45.0, 14.25, 1.0).value)
    # Coordinates are rounded to 0.01° for caching, so allow a small interpolation difference.
    assert cloud_attenuation_db(liquid, 14.25, 45.0) == pytest.approx(expected, rel=1e-3)


def test_cloud_fraction_uses_max_of_low_and_mid_and_requires_both():
    assert cloud_fraction(20.0, 70.0) == pytest.approx(0.7)
    assert cloud_fraction(0.0, 0.0) == 0.0
    assert cloud_fraction(None, 50.0) is None
    assert cloud_fraction(50.0, None) is None
    with pytest.raises(ValueError):
        cloud_fraction(120.0, 0.0)


def test_cloud_liquid_water_adds_to_each_link_and_lowers_score():
    clear = evaluate_hour(2.0, 2500.0, 20.0, cloud_liquid_water_kg_per_m2=0.0)
    cloudy = evaluate_hour(2.0, 2500.0, 20.0, cloud_liquid_water_kg_per_m2=1.0)
    assert clear.downlink_cloud_attenuation_db == 0
    assert cloudy.uplink_cloud_attenuation_db > cloudy.downlink_cloud_attenuation_db > 0
    assert cloudy.attenuation_db == pytest.approx(
        cloudy.uplink_attenuation_db + cloudy.uplink_cloud_attenuation_db
    )
    assert cloudy.score < clear.score
    # Rain-only fields are unaffected by cloud.
    assert cloudy.uplink_attenuation_db == clear.uplink_attenuation_db


def test_unknown_cloud_liquid_water_is_reported_as_none_and_score_is_rain_only():
    result = evaluate_hour(2.0, 2500.0, 20.0, cloud_liquid_water_kg_per_m2=None)
    assert result.cloud_liquid_water_kg_per_m2 is None
    assert result.downlink_cloud_attenuation_db is None
    assert result.uplink_cloud_attenuation_db is None
    assert result.attenuation_db == result.uplink_attenuation_db


def test_negative_cloud_liquid_water_is_rejected():
    with pytest.raises(ValueError):
        cloud_attenuation_db(-0.1, 12.0, 45.0)
