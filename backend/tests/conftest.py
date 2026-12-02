"""Shared fixtures: synthetic Open-Meteo payloads and a mocked HTTP transport."""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest

from app import config

START = datetime(2026, 12, 1, 16, tzinfo=UTC)  # 08:00 PST


def open_meteo_location(
    latitude: float,
    longitude: float,
    *,
    hours: int = config.FORECAST_HOURS,
    start: datetime = START,
    rain: list[Any] | None = None,
    showers: list[Any] | None = None,
    elevation: float | None = 20.0,
    freezing_level: float | None = 2500.0,
    **overrides: list[Any],
) -> dict[str, Any]:
    first = int(start.timestamp())
    hourly: dict[str, list[Any]] = {
        "time": [first + 3600 * index for index in range(hours)],
        "rain": rain if rain is not None else [0.0] * hours,
        "showers": showers if showers is not None else [0.0] * hours,
        "snowfall": [0.0] * hours,
        "freezing_level_height": [freezing_level] * hours,
        "weather_code": [3] * hours,
        "precipitation_probability": [10] * hours,
        "cloud_cover": [50] * hours,
        "temperature_2m": [55.0] * hours,
        "relative_humidity_2m": [80] * hours,
        "wind_speed_10m": [8.0] * hours,
    }
    hourly.update(overrides)
    return {
        "latitude": latitude,
        "longitude": longitude,
        "elevation": elevation,
        "timezone": "GMT",
        "hourly_units": {
            "time": "unixtime", "rain": "mm", "showers": "mm", "snowfall": "cm",
            "freezing_level_height": "m", "weather_code": "wmo code",
            "precipitation_probability": "%", "cloud_cover": "%", "temperature_2m": "°F",
            "relative_humidity_2m": "%", "wind_speed_10m": "mp/h",
        },
        "hourly": hourly,
    }


PayloadFactory = Callable[[float, float], dict[str, Any]]


class FakeOpenMeteo:
    """Records requests and answers with payloads built by `factory`."""

    def __init__(self, factory: PayloadFactory | None = None) -> None:
        self.factory = factory or (lambda lat, lon: open_meteo_location(lat, lon))
        self.requests: list[httpx.Request] = []
        self.fail_with: int | None = None

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.fail_with:
            return httpx.Response(self.fail_with, text="upstream failure")
        latitudes = [float(v) for v in request.url.params["latitude"].split(",")]
        longitudes = [float(v) for v in request.url.params["longitude"].split(",")]
        payloads = [self.factory(lat, lon) for lat, lon in zip(latitudes, longitudes, strict=True)]
        return httpx.Response(200, json=payloads if len(payloads) > 1 else payloads[0])

    def client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(transport=httpx.MockTransport(self.handler))


@pytest.fixture
def fake_open_meteo() -> FakeOpenMeteo:
    return FakeOpenMeteo()


class ManualClock:
    def __init__(self, monotonic: float = 1000.0, wall: datetime = START) -> None:
        self.monotonic = monotonic
        self.wall = wall

    def __call__(self) -> float:
        return self.monotonic

    def now(self) -> datetime:
        return self.wall
