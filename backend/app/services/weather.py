"""Open-Meteo hourly forecast retrieval, validation, and caching.

Units requested from Open-Meteo (verified against `hourly_units`):

* rain, showers: mm accumulated over the preceding hour
* snowfall: cm accumulated over the preceding hour
* freezing_level_height: m above mean sea level
* temperature_2m: °F; wind_speed_10m: mph; percentages: %

Timestamps are requested as Unix time (UTC). Missing, non-finite, or
out-of-range values become ``None``; they are never replaced with zero.
"""

from __future__ import annotations

import asyncio
import logging
import math
import time
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime
from typing import Any

import httpx

from app import config

logger = logging.getLogger(__name__)

Coordinate = tuple[float, float]

EXPECTED_UNITS: dict[str, set[str]] = {
    "rain": {"mm"},
    "showers": {"mm"},
    "snowfall": {"cm"},
    "freezing_level_height": {"m"},
    "precipitation_probability": {"%"},
    "cloud_cover": {"%"},
    "cloud_cover_low": {"%"},
    "cloud_cover_mid": {"%"},
    "relative_humidity_2m": {"%"},
    "temperature_2m": {"°F"},
    "wind_speed_10m": {"mp/h", "mph"},
    "weather_code": {"wmo code"},
}


class WeatherServiceError(Exception):
    """Raised when forecasts cannot be retrieved or parsed."""


class WeatherParseError(WeatherServiceError):
    pass


@dataclass(frozen=True)
class HourlyWeather:
    time: datetime  # UTC; accumulations cover the hour ending at this time
    rain_mm: float | None
    showers_mm: float | None
    snowfall_cm: float | None
    freezing_level_height_m: float | None
    weather_code: int | None
    precipitation_probability_pct: float | None
    cloud_cover_pct: float | None
    temperature_f: float | None
    relative_humidity_pct: float | None
    wind_speed_mph: float | None
    cloud_cover_low_pct: float | None = None  # clouds and fog below ~3 km
    cloud_cover_mid_pct: float | None = None  # clouds at ~3–8 km


@dataclass(frozen=True)
class LocationForecast:
    latitude: float
    longitude: float
    ground_elevation_m: float | None
    hours: tuple[HourlyWeather, ...]
    fetched_at: datetime
    stale: bool = False


@dataclass
class ForecastBatchResult:
    forecasts: dict[Coordinate, LocationForecast] = field(default_factory=dict)
    errors: dict[Coordinate, str] = field(default_factory=dict)


def coordinate_key(latitude: float, longitude: float) -> Coordinate:
    precision = config.COORDINATE_CACHE_PRECISION
    return (round(latitude, precision), round(longitude, precision))


def finite_or_none(value: Any) -> float | None:
    if value is None or isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    number = float(value)
    return number if math.isfinite(number) else None


def _non_negative(value: Any) -> float | None:
    number = finite_or_none(value)
    return number if number is not None and number >= 0 else None


def _percentage(value: Any) -> float | None:
    number = finite_or_none(value)
    return number if number is not None and 0 <= number <= 100 else None


def _weather_code(value: Any) -> int | None:
    number = finite_or_none(value)
    if number is None or number < 0 or number != int(number):
        return None
    return int(number)


def _column(hourly: dict[str, Any], name: str, length: int) -> list[Any]:
    values = hourly.get(name)
    if values is None:
        return [None] * length
    if not isinstance(values, list) or len(values) != length:
        raise WeatherParseError(f"Hourly variable '{name}' does not match the time axis")
    return values


def parse_location_forecast(payload: dict[str, Any], fetched_at: datetime) -> LocationForecast:
    """Parse one Open-Meteo location object (requested with timeformat=unixtime)."""
    if not isinstance(payload, dict):
        raise WeatherParseError("Forecast location payload must be an object")
    if payload.get("error"):
        raise WeatherParseError(str(payload.get("reason", "Open-Meteo returned an error")))
    hourly = payload.get("hourly")
    if not isinstance(hourly, dict) or not isinstance(hourly.get("time"), list):
        raise WeatherParseError("Forecast payload has no hourly time axis")

    units = payload.get("hourly_units") or {}
    for name, accepted in EXPECTED_UNITS.items():
        unit = units.get(name)
        if name in hourly and unit is not None and unit not in accepted:
            raise WeatherParseError(f"Unexpected unit '{unit}' for '{name}'")

    times: list[datetime] = []
    for raw in hourly["time"]:
        seconds = finite_or_none(raw)
        if seconds is None:
            raise WeatherParseError("Forecast timestamps must be Unix seconds")
        times.append(datetime.fromtimestamp(seconds, tz=UTC))
    length = len(times)

    columns = {name: _column(hourly, name, length) for name in config.OPEN_METEO_HOURLY_VARIABLES}
    hours = tuple(
        HourlyWeather(
            time=times[index],
            rain_mm=_non_negative(columns["rain"][index]),
            showers_mm=_non_negative(columns["showers"][index]),
            snowfall_cm=_non_negative(columns["snowfall"][index]),
            freezing_level_height_m=finite_or_none(columns["freezing_level_height"][index]),
            weather_code=_weather_code(columns["weather_code"][index]),
            precipitation_probability_pct=_percentage(columns["precipitation_probability"][index]),
            cloud_cover_pct=_percentage(columns["cloud_cover"][index]),
            temperature_f=finite_or_none(columns["temperature_2m"][index]),
            relative_humidity_pct=_percentage(columns["relative_humidity_2m"][index]),
            wind_speed_mph=_non_negative(columns["wind_speed_10m"][index]),
            cloud_cover_low_pct=_percentage(columns["cloud_cover_low"][index]),
            cloud_cover_mid_pct=_percentage(columns["cloud_cover_mid"][index]),
        )
        for index in range(length)
    )
    latitude = finite_or_none(payload.get("latitude"))
    longitude = finite_or_none(payload.get("longitude"))
    if latitude is None or longitude is None:
        raise WeatherParseError("Forecast payload has no coordinates")
    return LocationForecast(
        latitude=latitude,
        longitude=longitude,
        ground_elevation_m=finite_or_none(payload.get("elevation")),
        hours=hours,
        fetched_at=fetched_at,
    )


def parse_forecast_response(
    body: Any, requested: list[Coordinate], fetched_at: datetime
) -> dict[Coordinate, LocationForecast]:
    """Map a single- or multi-location response back to the requested coordinates."""
    payloads = body if isinstance(body, list) else [body]
    if len(payloads) != len(requested):
        raise WeatherParseError(
            f"Expected {len(requested)} forecast locations, received {len(payloads)}"
        )
    return {
        key: parse_location_forecast(payload, fetched_at)
        for key, payload in zip(requested, payloads, strict=True)
    }


def forecast_request_params(coordinates: list[Coordinate]) -> dict[str, str]:
    return {
        "latitude": ",".join(f"{lat:.{config.COORDINATE_CACHE_PRECISION}f}" for lat, _ in coordinates),
        "longitude": ",".join(f"{lon:.{config.COORDINATE_CACHE_PRECISION}f}" for _, lon in coordinates),
        "hourly": ",".join(config.OPEN_METEO_HOURLY_VARIABLES),
        "forecast_hours": str(config.FORECAST_HOURS),
        "timezone": "GMT",
        "timeformat": "unixtime",
        "temperature_unit": "fahrenheit",
        "wind_speed_unit": "mph",
        "precipitation_unit": "mm",
    }


@dataclass
class _CacheEntry:
    forecast: LocationForecast
    stored_monotonic: float
    stored_hour: int  # UTC epoch hour; forecasts start at the current hour


class WeatherService:
    """Fetches forecasts in batches and caches them in memory per coordinate."""

    def __init__(
        self,
        client: httpx.AsyncClient,
        *,
        clock: Any = time.monotonic,
        wall_clock: Any = lambda: datetime.now(UTC),
    ) -> None:
        self._client = client
        self._clock = clock
        self._wall_clock = wall_clock
        self._cache: dict[Coordinate, _CacheEntry] = {}
        self._semaphore = asyncio.Semaphore(config.OPEN_METEO_MAX_CONCURRENT_BATCHES)

    @property
    def cache_size(self) -> int:
        return len(self._cache)

    def _is_fresh(self, entry: _CacheEntry) -> bool:
        age = self._clock() - entry.stored_monotonic
        current_hour = int(self._wall_clock().timestamp() // 3600)
        return age < config.WEATHER_CACHE_TTL_SECONDS and entry.stored_hour == current_hour

    async def _fetch_batch(self, batch: list[Coordinate]) -> dict[Coordinate, LocationForecast]:
        async with self._semaphore:
            try:
                response = await self._client.get(
                    config.OPEN_METEO_FORECAST_URL,
                    params=forecast_request_params(batch),
                    timeout=config.OPEN_METEO_TIMEOUT_SECONDS,
                )
            except httpx.HTTPError as error:
                raise WeatherServiceError(f"Open-Meteo request failed: {error!r}") from error
            if response.status_code != 200:
                reason = response.text[:200]
                raise WeatherServiceError(f"Open-Meteo returned HTTP {response.status_code}: {reason}")
            try:
                body = response.json()
            except ValueError as error:
                raise WeatherParseError("Open-Meteo returned invalid JSON") from error
            return parse_forecast_response(body, batch, self._wall_clock())

    async def get_forecasts(self, coordinates: list[Coordinate]) -> ForecastBatchResult:
        keys = list(dict.fromkeys(coordinate_key(lat, lon) for lat, lon in coordinates))
        result = ForecastBatchResult()
        missing: list[Coordinate] = []
        for key in keys:
            entry = self._cache.get(key)
            if entry and self._is_fresh(entry):
                result.forecasts[key] = entry.forecast
            else:
                missing.append(key)

        size = config.OPEN_METEO_BATCH_SIZE
        batches = [missing[index:index + size] for index in range(0, len(missing), size)]
        outcomes = await asyncio.gather(
            *(self._fetch_batch(batch) for batch in batches), return_exceptions=True
        )
        now_monotonic = self._clock()
        now_hour = int(self._wall_clock().timestamp() // 3600)
        for batch, outcome in zip(batches, outcomes, strict=True):
            if isinstance(outcome, BaseException):
                logger.warning("Weather batch of %d failed: %s", len(batch), outcome)
                for key in batch:
                    self._use_stale_or_fail(key, str(outcome), result)
                continue
            for key, forecast in outcome.items():
                self._cache[key] = _CacheEntry(forecast, now_monotonic, now_hour)
                result.forecasts[key] = forecast
        return result

    def _use_stale_or_fail(self, key: Coordinate, error: str, result: ForecastBatchResult) -> None:
        entry = self._cache.get(key)
        if entry and self._clock() - entry.stored_monotonic < config.WEATHER_CACHE_STALE_MAX_SECONDS:
            result.forecasts[key] = replace(entry.forecast, stale=True)
        else:
            result.errors[key] = error
