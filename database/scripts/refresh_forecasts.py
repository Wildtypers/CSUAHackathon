"""Fetch and atomically publish Open-Meteo forecasts for active locations."""

import argparse
import asyncio
import sys
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta

import httpx
import psycopg
from pydantic import ValidationError

from backend.app.config import Settings
from backend.app.database.client import Database, DatabaseUnavailable, run_async
from backend.app.database.repositories import locations, weather

# https://open-meteo.com/en/docs
FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
BATCH_SIZE = 40
HTTP_RETRIES = 2
PAGE_SIZE = 500
HOUR = timedelta(hours=1)
FIELDS = {
    "temperature_2m": ("temperature_c", "°C"),
    "relative_humidity_2m": ("relative_humidity_pct", "%"),
    "precipitation": ("precipitation_mm", "mm"),
    "rain": ("rain_mm", "mm"),
    "showers": ("showers_mm", "mm"),
    "snowfall": ("snowfall_cm", "cm"),
    "precipitation_probability": ("precipitation_probability_pct", "%"),
    "cloud_cover": ("cloud_cover_pct", "%"),
    "wind_speed_10m": ("wind_speed_kmh", "km/h"),
    "cape": ("cape_j_per_kg", "J/kg"),
    "freezing_level_height": ("freezing_level_height_m", "m"),
    "weather_code": ("weather_code", "wmo code"),
}


class ForecastResponseError(ValueError):
    """The provider response cannot be safely associated with the run."""


def parse_forecast(
    payload: object,
    batch: Sequence[locations.ActiveLocation],
    start: datetime,
    end: datetime,
) -> list[weather.HourlyWeather]:
    # JSON changes from a single object to an ordered list for multiple locations.
    forecasts = [payload] if isinstance(payload, dict) else payload
    if not isinstance(forecasts, list) or len(forecasts) != len(batch):
        raise ForecastResponseError("Expected one forecast for each requested location.")

    times = [start + index * HOUR for index in range((end - start) // HOUR)]
    epoch_seconds = [int(time.timestamp()) for time in times]
    rows: list[weather.HourlyWeather] = []
    for forecast, location in zip(forecasts, batch, strict=True):
        if not isinstance(forecast, dict):
            raise ForecastResponseError("Expected a UTC forecast object.")
        utc_offset = forecast.get("utc_offset_seconds")
        if type(utc_offset) is not int or utc_offset != 0:
            raise ForecastResponseError("Expected a zero UTC offset.")
        hourly = forecast.get("hourly")
        units = forecast.get("hourly_units")
        if not isinstance(hourly, dict) or not isinstance(units, dict) or units.get("time") != "unixtime":
            raise ForecastResponseError("Missing hourly values or their timestamp unit.")
        provider_times = hourly.get("time")
        if (not isinstance(provider_times, list) or provider_times != epoch_seconds
                or any(type(value) is not int for value in provider_times)):
            raise ForecastResponseError("Forecast times are missing, duplicated, or misaligned.")

        columns: dict[str, list[float | int | None]] = {}
        for provider_field, (column, unit) in FIELDS.items():
            if provider_field not in hourly:
                continue
            values = hourly[provider_field]
            if units.get(provider_field) != unit:
                raise ForecastResponseError(f"Unexpected unit for {provider_field}.")
            if not isinstance(values, list) or len(values) != len(times):
                raise ForecastResponseError(f"Incorrect number of values for {provider_field}.")
            if any(value is not None and type(value) not in (int, float) for value in values):
                raise ForecastResponseError(f"Non-numeric values for {provider_field}.")
            columns[column] = values
        if not any(value is not None for values in columns.values() for value in values):
            raise ForecastResponseError("Open-Meteo returned no measurements for a location.")

        for index, timestamp in enumerate(times):
            rows.append(weather.HourlyWeather(
                location_id=location["location_id"],
                forecast_time=timestamp,
                **{column: values[index] for column, values in columns.items()},
            ))
    return rows


async def fetch_batch(
    client: httpx.AsyncClient,
    batch: Sequence[locations.ActiveLocation],
    start: datetime,
    end: datetime,
) -> list[weather.HourlyWeather]:
    params = {
        "latitude": ",".join(str(location["latitude"]) for location in batch),
        "longitude": ",".join(str(location["longitude"]) for location in batch),
        "hourly": ",".join(FIELDS),
        "timezone": "GMT",
        "timeformat": "unixtime",
        "temperature_unit": "celsius",
        "wind_speed_unit": "kmh",
        "precipitation_unit": "mm",
        "cell_selection": "nearest",
        # The provider's end hour is inclusive. Pin the window for every batch.
        "start_hour": start.strftime("%Y-%m-%dT%H:%M"),
        "end_hour": (end - HOUR).strftime("%Y-%m-%dT%H:%M"),
    }
    for attempt in range(HTTP_RETRIES + 1):
        delay = 0.5 * 2**attempt
        try:
            response = await client.get(FORECAST_URL, params=params)
            response.raise_for_status()
            break
        except httpx.HTTPStatusError as error:
            status = error.response.status_code
            if attempt == HTTP_RETRIES or (status not in (408, 429) and status < 500):
                raise
            retry_after = error.response.headers.get("Retry-After", "")
            if retry_after.isdecimal():
                seconds = int(retry_after)
                if seconds > 10:
                    raise
                delay = max(delay, seconds)
        except httpx.RequestError:
            if attempt == HTTP_RETRIES:
                raise
        await asyncio.sleep(delay)

    try:
        payload = response.json()
    except ValueError as error:
        raise ForecastResponseError("Open-Meteo returned invalid JSON.") from error
    return parse_forecast(payload, batch, start, end)


async def active_locations(db: Database) -> list[locations.ActiveLocation]:
    active: list[locations.ActiveLocation] = []
    for offset in range(0, sys.maxsize, PAGE_SIZE):
        page = await locations.list_active_locations(db, limit=PAGE_SIZE, offset=offset)
        active.extend(page)
        if len(page) < PAGE_SIZE:
            return active
    raise RuntimeError("Active location list exceeded its supported size.")


async def refresh(
    db: Database,
    client: httpx.AsyncClient,
    *,
    force: bool = False,
    batch_size: int = BATCH_SIZE,
) -> str:
    active = await active_locations(db)
    if not active:
        return "No active locations to refresh."
    location_ids = {location["location_id"] for location in active}
    if len(location_ids) != len(active):
        raise ValueError("The active location list changed during refresh. Retry the command.")

    fetched_at = datetime.now(UTC)
    start = fetched_at.replace(minute=0, second=0, microsecond=0)
    end = start + db.settings.forecast_hours * HOUR
    if not force and await weather.is_forecast_fresh(
        db, location_ids=location_ids, start_time=start, end_time=end,
    ):
        return "An unexpired forecast already covers the requested locations and hours."

    run_id = await weather.create_forecast_run(
        db,
        forecast_start=start,
        forecast_end=end,
        fetched_at=fetched_at,
        expires_at=fetched_at + timedelta(seconds=db.settings.cache_ttl_seconds),
        metadata={"location_count": len(active), "forecast_hours": db.settings.forecast_hours},
    )
    try:
        rows = []
        for offset in range(0, len(active), batch_size):
            rows.extend(await fetch_batch(client, active[offset:offset + batch_size], start, end))
        await weather.complete_forecast_run(db, run_id=run_id, rows=rows)
    except (httpx.HTTPError, ValueError, psycopg.Error, DatabaseUnavailable, asyncio.CancelledError) as error:
        try:
            await weather.fail_forecast_run(db, run_id=run_id, reason=type(error).__name__)
        except (psycopg.Error, DatabaseUnavailable):
            print(f"Could not record failure for pending run {run_id}.", file=sys.stderr)
        raise
    return f"Completed forecast run {run_id} with {len(rows)} hourly rows."


async def _run(settings: Settings, *, force: bool, batch_size: int) -> str:
    async with (
        Database(settings) as db,
        httpx.AsyncClient(timeout=httpx.Timeout(20.0, connect=5.0)) as client,
    ):
        return await refresh(db, client, force=force, batch_size=batch_size)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--force", action="store_true", help="Refresh even if the cache covers the request")
    parser.add_argument("--batch-size", type=int, default=BATCH_SIZE, help="Coordinates per request, 1–100")
    args = parser.parse_args()
    if not 1 <= args.batch_size <= 100:
        parser.error("--batch-size must be between 1 and 100")
    try:
        print(run_async(_run(Settings(), force=args.force, batch_size=args.batch_size)))
    except ForecastResponseError as error:
        print(f"Open-Meteo forecast rejected. {error}", file=sys.stderr)
        return 1
    except ValidationError:
        print("Invalid configuration or weather values. Check the backend settings and provider.", file=sys.stderr)
        return 1
    except httpx.HTTPStatusError as error:
        print(f"Open-Meteo request failed (HTTP {error.response.status_code}).", file=sys.stderr)
        return 1
    except httpx.RequestError:
        print("Could not reach Open-Meteo within the retry limit.", file=sys.stderr)
        return 1
    except ValueError as error:
        print(f"Forecast validation failed ({type(error).__name__}).", file=sys.stderr)
        return 1
    except (psycopg.Error, DatabaseUnavailable):
        print("Forecast persistence failed. Check the database connection and migrations.", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 130
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
