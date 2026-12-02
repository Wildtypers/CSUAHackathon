import math
from datetime import UTC, datetime, timedelta

import pytest

from app import config
from app.services.prediction import liquid_rain_rate_mm_per_h, predict_location
from app.services.weather import (
    WeatherParseError,
    WeatherService,
    parse_forecast_response,
    parse_location_forecast,
)
from tests.conftest import START, FakeOpenMeteo, ManualClock, open_meteo_location

NOW = datetime(2026, 12, 1, 16, 5, tzinfo=UTC)


def test_parses_units_timestamps_and_values():
    payload = open_meteo_location(37.77, -122.42, hours=3, rain=[0.0, 1.5, 0.2], showers=[0.0, 0.5, 0.0])
    forecast = parse_location_forecast(payload, NOW)
    assert [h.time for h in forecast.hours] == [START + timedelta(hours=i) for i in range(3)]
    assert all(h.time.tzinfo is UTC for h in forecast.hours)
    assert forecast.ground_elevation_m == 20.0
    assert forecast.hours[1].rain_mm == 1.5
    assert forecast.hours[1].temperature_f == 55.0


def test_missing_and_invalid_values_become_none_not_zero():
    payload = open_meteo_location(
        37.77, -122.42, hours=4,
        rain=[None, math.nan, -2.0, "wet"],
        precipitation_probability=[150, -1, None, 40],
    )
    payload["hourly"].pop("cloud_cover")
    forecast = parse_location_forecast(payload, NOW)
    assert [h.rain_mm for h in forecast.hours] == [None, None, None, None]
    assert [h.precipitation_probability_pct for h in forecast.hours] == [None, None, None, 40]
    assert all(h.cloud_cover_pct is None for h in forecast.hours)


def test_missing_rainfall_produces_unknown_score():
    payload = open_meteo_location(37.77, -122.42, hours=2, rain=[None, 0.0], showers=[0.0, None])
    hourly = predict_location(parse_location_forecast(payload, NOW))
    assert [h.score for h in hourly] == [None, None]
    assert {h.data_status for h in hourly} == {"missing_rainfall"}
    assert {h.risk_level for h in hourly} == {"Unknown"}


def test_rain_and_showers_combine_without_double_counting():
    assert liquid_rain_rate_mm_per_h(1.2, 0.8) == pytest.approx(2.0)
    assert liquid_rain_rate_mm_per_h(None, 0.8) is None
    assert liquid_rain_rate_mm_per_h(0.0, 0.0) == 0.0


def test_prediction_interval_aligns_with_preceding_hour_accumulation():
    payload = open_meteo_location(37.77, -122.42, hours=2, rain=[0.0, 4.0])
    hourly = predict_location(parse_location_forecast(payload, NOW))
    assert hourly[1].time == START + timedelta(hours=1)
    assert hourly[1].interval_start == START
    assert hourly[1].rain_rate_mm_per_h == 4.0
    assert hourly[1].score < hourly[0].score == 100


def test_unexpected_unit_is_rejected():
    payload = open_meteo_location(37.77, -122.42, hours=2)
    payload["hourly_units"]["rain"] = "inch"
    with pytest.raises(WeatherParseError):
        parse_location_forecast(payload, NOW)


def test_length_mismatch_is_rejected():
    payload = open_meteo_location(37.77, -122.42, hours=3)
    payload["hourly"]["rain"] = [0.0]
    with pytest.raises(WeatherParseError):
        parse_location_forecast(payload, NOW)


def test_location_count_mismatch_is_rejected():
    body = [open_meteo_location(37.0, -122.0, hours=1)]
    with pytest.raises(WeatherParseError):
        parse_forecast_response(body, [(37.0, -122.0), (37.1, -122.1)], NOW)


def test_api_error_payload_is_rejected():
    with pytest.raises(WeatherParseError):
        parse_location_forecast({"error": True, "reason": "bad"}, NOW)


def _service(fake: FakeOpenMeteo, clock: ManualClock) -> WeatherService:
    return WeatherService(fake.client(), clock=clock, wall_clock=clock.now)


async def test_batches_and_caches_requests():
    fake = FakeOpenMeteo()
    clock = ManualClock(wall=NOW)
    service = _service(fake, clock)
    coordinates = [(37.0 + i / 100, -122.0) for i in range(config.OPEN_METEO_BATCH_SIZE + 5)]

    first = await service.get_forecasts(coordinates)
    assert len(first.forecasts) == len(coordinates) and not first.errors
    assert len(fake.requests) == 2
    params = fake.requests[0].url.params
    assert params["forecast_hours"] == str(config.FORECAST_HOURS)
    assert params["timeformat"] == "unixtime"
    assert set(params["hourly"].split(",")) == set(config.OPEN_METEO_HOURLY_VARIABLES)

    await service.get_forecasts(coordinates[:3])
    assert len(fake.requests) == 2  # served from cache


async def test_cache_expires_after_ttl():
    fake = FakeOpenMeteo()
    clock = ManualClock(wall=NOW)
    service = _service(fake, clock)
    await service.get_forecasts([(37.5, -122.3)])
    clock.monotonic += config.WEATHER_CACHE_TTL_SECONDS + 1
    await service.get_forecasts([(37.5, -122.3)])
    assert len(fake.requests) == 2


async def test_failed_refresh_serves_flagged_stale_data():
    fake = FakeOpenMeteo()
    clock = ManualClock(wall=NOW)
    service = _service(fake, clock)
    await service.get_forecasts([(37.5, -122.3)])
    clock.monotonic += config.WEATHER_CACHE_TTL_SECONDS + 1
    fake.fail_with = 503
    result = await service.get_forecasts([(37.5, -122.3)])
    forecast = result.forecasts[(37.5, -122.3)]
    assert forecast.stale is True
    assert not result.errors


async def test_failure_without_cache_reports_error():
    fake = FakeOpenMeteo()
    fake.fail_with = 500
    service = _service(fake, ManualClock(wall=NOW))
    result = await service.get_forecasts([(37.5, -122.3)])
    assert not result.forecasts
    assert "HTTP 500" in result.errors[(37.5, -122.3)]


def test_low_and_mid_cloud_cover_drive_cloud_attenuation():
    payload = open_meteo_location(
        37.77, -122.42, hours=3,
        cloud_cover_low=[0, 40, 100], cloud_cover_mid=[0, 80, 100], cloud_cover_high=[100, 100, 100],
    )
    payload["hourly_units"].update({"cloud_cover_low": "%", "cloud_cover_mid": "%"})
    hourly = predict_location(parse_location_forecast(payload, NOW))
    assert hourly[0].cloud_liquid_water_kg_per_m2 == 0
    assert hourly[0].score == 100
    assert 0 < hourly[1].cloud_liquid_water_kg_per_m2 < hourly[2].cloud_liquid_water_kg_per_m2
    assert hourly[0].score > hourly[1].score > hourly[2].score
    # Fully overcast low cloud in SF costs only a few points (P.840 1% climatology).
    assert 90 < hourly[2].score < 97
    assert hourly[2].uplink_cloud_attenuation_db > hourly[2].downlink_cloud_attenuation_db


def test_missing_cloud_layers_omit_cloud_term_without_hiding_score():
    payload = open_meteo_location(37.77, -122.42, hours=2, rain=[0.0, 2.0], cloud_cover_low=[None, 50])
    hourly = predict_location(parse_location_forecast(payload, NOW))
    assert [h.cloud_liquid_water_kg_per_m2 for h in hourly] == [None, None]
    assert [h.uplink_cloud_attenuation_db for h in hourly] == [None, None]
    assert hourly[0].score == 100
    assert hourly[1].data_status == "ok"


def test_unexpected_cloud_layer_unit_is_rejected():
    payload = open_meteo_location(37.77, -122.42, hours=1, cloud_cover_low=[10])
    payload["hourly_units"]["cloud_cover_low"] = "okta"
    with pytest.raises(WeatherParseError):
        parse_location_forecast(payload, NOW)
