from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock
from uuid import uuid4

import httpx
import pytest

from backend.app.config import Settings
from backend.app.database.client import Database, run_async
from backend.app.database.repositories.locations import ActiveLocation
from database.scripts import refresh_forecasts as refresh

START = datetime(2026, 1, 1, 17, tzinfo=UTC)
END = START + timedelta(hours=2)


def sample_location() -> ActiveLocation:
    return {
        "location_id": uuid4(),
        "name": "Test location",
        "latitude": 37.7749,
        "longitude": -122.4194,
        "location_type": "destination",
        "source": "test",
        "source_id": None,
        "source_url": None,
        "metadata": {},
    }


def payload(*, rain_unit: str = "mm", second_hour_delta: int = 3600) -> dict:
    epoch = int(START.timestamp())
    return {
        "utc_offset_seconds": 0,
        "hourly_units": {"time": "unixtime", "rain": rain_unit, "temperature_2m": "°C"},
        "hourly": {"time": [epoch, epoch + second_hour_delta], "rain": [0, None], "temperature_2m": [10, 11]},
    }


def test_parse_preserves_zero_and_missing_weather() -> None:
    location = sample_location()
    rows = refresh.parse_forecast(payload(), [location], START, END)
    assert [row.forecast_time for row in rows] == [START, START + timedelta(hours=1)]
    assert all(row.location_id == location["location_id"] for row in rows)
    assert [row.rain_mm for row in rows] == [0, None]
    assert [row.snowfall_cm for row in rows] == [None, None]


@pytest.mark.parametrize(
    ("data", "reason"),
    [
        (payload(rain_unit="inch"), "Unexpected unit"),
        (payload(second_hour_delta=0), "Forecast times"),
        ([], "one forecast"),
    ],
)
def test_parse_rejects_unusable_weather(data: object, reason: str) -> None:
    with pytest.raises(refresh.ForecastResponseError, match=reason):
        refresh.parse_forecast(data, [sample_location()], START, END)


def test_fetch_batch_retries_and_pins_every_location_to_same_range(monkeypatch: pytest.MonkeyPatch) -> None:
    responses = [httpx.Response(503), httpx.Response(200, json=[payload(), payload()])]
    requests = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return responses.pop(0)

    sleep = AsyncMock()
    monkeypatch.setattr(refresh.asyncio, "sleep", sleep)
    batch = [sample_location(), sample_location()]

    async def fetch():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await refresh.fetch_batch(client, batch, START, END)

    rows = run_async(fetch())
    assert [row.location_id for row in rows] == [batch[0]["location_id"]] * 2 + [batch[1]["location_id"]] * 2
    assert requests[0].url == requests[1].url
    assert requests[0].url.params["start_hour"] == "2026-01-01T17:00"
    assert requests[0].url.params["end_hour"] == "2026-01-01T18:00"
    sleep.assert_awaited_once()


def test_failed_refresh_marks_only_new_run_and_skips_publish(monkeypatch: pytest.MonkeyPatch) -> None:
    run_id = uuid4()
    monkeypatch.setattr(refresh, "active_locations", AsyncMock(return_value=[sample_location()]))
    monkeypatch.setattr(refresh.weather, "is_forecast_fresh", AsyncMock(return_value=False))
    monkeypatch.setattr(refresh.weather, "create_forecast_run", AsyncMock(return_value=run_id))
    fail = AsyncMock()
    complete = AsyncMock()
    monkeypatch.setattr(refresh.weather, "fail_forecast_run", fail)
    monkeypatch.setattr(refresh.weather, "complete_forecast_run", complete)
    db = Database(Settings(forecast_hours=2, _env_file=None))

    async def execute() -> None:
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda request: httpx.Response(400))) as client:
            await refresh.refresh(db, client)

    with pytest.raises(httpx.HTTPStatusError):
        run_async(execute())
    fail.assert_awaited_once_with(db, run_id=run_id, reason="HTTPStatusError")
    complete.assert_not_awaited()


def test_fresh_coverage_avoids_new_run_and_upstream_call(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(refresh, "active_locations", AsyncMock(return_value=[sample_location()]))
    monkeypatch.setattr(refresh.weather, "is_forecast_fresh", AsyncMock(return_value=True))
    create = AsyncMock()
    fetch = AsyncMock()
    monkeypatch.setattr(refresh.weather, "create_forecast_run", create)
    monkeypatch.setattr(refresh, "fetch_batch", fetch)
    db = Database(Settings(forecast_hours=2, _env_file=None))

    async def execute() -> str:
        async with httpx.AsyncClient() as client:
            return await refresh.refresh(db, client)

    assert "unexpired forecast" in run_async(execute())
    create.assert_not_awaited()
    fetch.assert_not_awaited()
