from datetime import UTC, datetime, timedelta, timezone
from decimal import Decimal
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient
from pydantic import ValidationError

from backend.app.config import Settings
from backend.app.database.client import Database, DatabaseUnavailable, run_async
from backend.app.database.repositories import locations, predictions, weather
from backend.app.main import app


def test_pool_rejects_invalid_bounds() -> None:
    with pytest.raises(ValidationError, match="DATABASE_POOL_MIN_SIZE"):
        Settings(database_pool_min_size=3, database_pool_max_size=2, _env_file=None)


def test_unconfigured_database_reports_unavailable() -> None:
    async def check() -> None:
        async with Database(Settings(database_url=None, _env_file=None)) as db:
            assert not await db.health_check()
            with pytest.raises(DatabaseUnavailable, match="DATABASE_URL"):
                await db.fetch_all("SELECT 1")

    run_async(check())


def test_health_endpoint_uses_pool_lifespan_and_returns_503_when_unavailable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    health_check = AsyncMock(side_effect=(True, False))
    monkeypatch.setattr(Database, "health_check", health_check)
    monkeypatch.setattr(
        "backend.app.main.Settings", lambda: Settings(database_url=None, _env_file=None)
    )

    async def check() -> None:
        async with app.router.lifespan_context(app), AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            healthy = await client.get("/api/health")
            assert healthy.status_code == 200
            assert healthy.json() == {"status": "ok", "database": "available"}
            unhealthy = await client.get("/api/health")
            assert unhealthy.status_code == 503
            assert unhealthy.json() == {"status": "unavailable", "database": "unavailable"}

    run_async(check())
    assert health_check.await_count == 2


def test_geometry_queries_validate_inputs_and_bind_values(monkeypatch: pytest.MonkeyPatch) -> None:
    query = AsyncMock(return_value=[])
    monkeypatch.setattr(Database, "fetch_all", query)

    async def check() -> None:
        async with Database(Settings(database_url=None, _env_file=None)) as db:
            with pytest.raises(ValueError, match="Coordinates"):
                await locations.find_locations_within_radius(db, -122.4194, 37.7749, 20)
            with pytest.raises(ValueError, match="Radius"):
                await locations.find_locations_within_radius(db, 37.7749, -122.4194, 51)
            query.assert_not_awaited()

            await locations.find_locations_within_radius(db, 37.7749, -122.4194, 25, "destination")
            query.assert_awaited_once_with(
                "SELECT * FROM signalscout.find_locations_within_radius(%s, %s, %s, %s, %s, %s)",
                (37.7749, -122.4194, 25, "destination", 100, 0),
            )

    run_async(check())


def test_hourly_weather_time_alignment_and_nullable_measurements() -> None:
    location_id = uuid4()
    local_time = datetime(2026, 6, 14, 10, tzinfo=timezone(timedelta(hours=-7)))
    row = weather.HourlyWeather(
        location_id=location_id, forecast_time=local_time, rain_mm=0, cloud_cover_pct=None
    )
    assert row.forecast_time == datetime(2026, 6, 14, 17, tzinfo=UTC)
    assert row.rain_mm == 0
    assert row.cloud_cover_pct is None

    for invalid_time in (local_time.replace(tzinfo=None), local_time.replace(minute=30)):
        with pytest.raises(ValidationError, match="forecast_time"):
            weather.HourlyWeather(location_id=location_id, forecast_time=invalid_time)
    with pytest.raises(ValidationError, match="precipitation_probability_pct"):
        weather.HourlyWeather(
            location_id=location_id, forecast_time=local_time, precipitation_probability_pct=101
        )


def test_run_coverage_rejects_partial_or_duplicate_hours() -> None:
    location_id = uuid4()
    start = datetime(2026, 6, 14, 17, tzinfo=UTC)
    end = start + timedelta(hours=2)
    first = weather.HourlyWeather(location_id=location_id, forecast_time=start)
    second = weather.HourlyWeather(
        location_id=location_id, forecast_time=start + timedelta(hours=1)
    )
    weather._validate_coverage([first, second], start, end)
    with pytest.raises(ValueError, match="every hour"):
        weather._validate_coverage([first], start, end)
    with pytest.raises(ValueError, match="duplicate hours"):
        weather._validate_coverage([first, first, second], start, end)


def test_prediction_validation_preserves_unknown_and_supports_future_equipment() -> None:
    key = {"hourly_weather_id": uuid4(), "equipment_type": "cellular", "model_version": "future.v1"}
    assert predictions.ConnectivityPrediction(**key).suitability_score is None
    known = predictions.ConnectivityPrediction(
        **key, suitability_score=Decimal("0"), risk_level="high"
    )
    assert known.suitability_score == 0
    with pytest.raises(ValidationError, match="suitability_score"):
        predictions.ConnectivityPrediction(**key, suitability_score=101)
