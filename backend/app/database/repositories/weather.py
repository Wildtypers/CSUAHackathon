import re
from collections import defaultdict
from collections.abc import Collection, Sequence
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any, TypedDict, cast
from uuid import UUID

from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field, field_validator

from ..client import Database
from . import _validation

_WRITE_BATCH_SIZE = 500


class WeatherMeasurements(TypedDict):
    temperature_c: Decimal | None
    relative_humidity_pct: Decimal | None
    precipitation_mm: Decimal | None
    rain_mm: Decimal | None
    showers_mm: Decimal | None
    snowfall_cm: Decimal | None
    precipitation_probability_pct: Decimal | None
    cloud_cover_pct: Decimal | None
    wind_speed_kmh: Decimal | None
    cape_j_per_kg: Decimal | None
    freezing_level_height_m: Decimal | None
    weather_code: int | None


class HourlyWeatherRow(WeatherMeasurements):
    hourly_weather_id: UUID
    location_id: UUID
    forecast_run_id: UUID
    forecast_time: datetime
    created_at: datetime
    provider: str
    weather_model: str | None
    fetched_at: datetime
    expires_at: datetime
    is_stale: bool


class HourlyWeather(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    location_id: UUID
    forecast_time: datetime
    temperature_c: float | None = None
    relative_humidity_pct: float | None = Field(default=None, ge=0, le=100)
    precipitation_mm: float | None = Field(default=None, ge=0)
    rain_mm: float | None = Field(default=None, ge=0)
    showers_mm: float | None = Field(default=None, ge=0)
    snowfall_cm: float | None = Field(default=None, ge=0)
    precipitation_probability_pct: float | None = Field(default=None, ge=0, le=100)
    cloud_cover_pct: float | None = Field(default=None, ge=0, le=100)
    wind_speed_kmh: float | None = Field(default=None, ge=0)
    cape_j_per_kg: float | None = Field(default=None, ge=0)
    freezing_level_height_m: float | None = None
    weather_code: int | None = Field(default=None, ge=0)

    @field_validator("forecast_time")
    @classmethod
    def validate_forecast_time(cls, value: datetime) -> datetime:
        return _validation.utc_hour(value)


async def create_forecast_run(
    db: Database,
    *,
    forecast_start: datetime,
    forecast_end: datetime,
    fetched_at: datetime,
    expires_at: datetime,
    provider: str = "open-meteo",
    weather_model: str | None = None,
    metadata: dict[str, Any] | None = None,
) -> UUID:
    forecast_start, forecast_end = _validation.forecast_range(forecast_start, forecast_end)
    fetched_at = _validation.utc_datetime(fetched_at)
    expires_at = _validation.utc_datetime(expires_at)
    if expires_at <= fetched_at:
        raise ValueError("Forecast expiration must follow its fetched timestamp.")
    if not re.fullmatch(r"[a-z][a-z0-9_-]{0,63}", provider):
        raise ValueError("Provider must be a lowercase identifier of at most 64 characters.")
    if weather_model is not None and not weather_model.strip():
        raise ValueError("Weather model must be nonempty when supplied.")

    rows = await db.fetch_all(
        """
        INSERT INTO signalscout.forecast_runs
            (
                provider, weather_model, fetched_at, forecast_start, forecast_end,
                expires_at, status, metadata
            )
        VALUES (%s, %s, %s, %s, %s, %s, 'pending', %s)
        RETURNING id
        """,
        (provider, weather_model, fetched_at, forecast_start, forecast_end,
         expires_at, Jsonb(metadata or {})),
    )
    return cast(UUID, rows[0]["id"])


_UPSERT_HOURLY_WEATHER = """
    INSERT INTO signalscout.hourly_weather (
        location_id, forecast_run_id, forecast_time, temperature_c,
        relative_humidity_pct, precipitation_mm, rain_mm, showers_mm, snowfall_cm,
        precipitation_probability_pct, cloud_cover_pct, wind_speed_kmh,
        cape_j_per_kg, freezing_level_height_m, weather_code
    )
    VALUES (
        %(location_id)s, %(forecast_run_id)s, %(forecast_time)s, %(temperature_c)s,
        %(relative_humidity_pct)s, %(precipitation_mm)s, %(rain_mm)s,
        %(showers_mm)s, %(snowfall_cm)s,
        %(precipitation_probability_pct)s, %(cloud_cover_pct)s, %(wind_speed_kmh)s,
        %(cape_j_per_kg)s, %(freezing_level_height_m)s, %(weather_code)s
    )
    ON CONFLICT (location_id, forecast_run_id, forecast_time) DO UPDATE SET
        temperature_c = excluded.temperature_c,
        relative_humidity_pct = excluded.relative_humidity_pct,
        precipitation_mm = excluded.precipitation_mm,
        rain_mm = excluded.rain_mm,
        showers_mm = excluded.showers_mm,
        snowfall_cm = excluded.snowfall_cm,
        precipitation_probability_pct = excluded.precipitation_probability_pct,
        cloud_cover_pct = excluded.cloud_cover_pct,
        wind_speed_kmh = excluded.wind_speed_kmh,
        cape_j_per_kg = excluded.cape_j_per_kg,
        freezing_level_height_m = excluded.freezing_level_height_m,
        weather_code = excluded.weather_code
"""


def _validate_coverage(rows: Sequence[HourlyWeather], start: datetime, end: datetime) -> None:
    hourly_count = (end - start) // timedelta(hours=1)
    expected = {start + timedelta(hours=hour) for hour in range(hourly_count)}
    submitted: dict[UUID, set[datetime]] = defaultdict(set)
    for row in rows:
        recorded = submitted[row.location_id]
        if row.forecast_time in recorded:
            raise ValueError("Forecast contains duplicate hours for a location.")
        recorded.add(row.forecast_time)
    if not submitted or any(actual != expected for actual in submitted.values()):
        raise ValueError("Each submitted location must contain every hour in the forecast run.")


async def complete_forecast_run(
    db: Database, *, run_id: UUID, rows: Sequence[HourlyWeather]
) -> None:
    """Persist all hours and publish the pending run in one transaction."""
    async with db.transaction() as connection, connection.cursor() as cursor:
        await cursor.execute(
            """
            SELECT forecast_start, forecast_end
            FROM signalscout.forecast_runs
            WHERE id = %s AND status = 'pending'
            FOR UPDATE
            """,
            (run_id,),
        )
        run = await cursor.fetchone()
        if run is None:
            raise ValueError("Forecast run does not exist or is no longer pending.")

        start, end = _validation.forecast_range(run["forecast_start"], run["forecast_end"])
        _validate_coverage(rows, start, end)
        for offset in range(0, len(rows), _WRITE_BATCH_SIZE):
            await cursor.executemany(
                _UPSERT_HOURLY_WEATHER,
                [
                    {**row.model_dump(), "forecast_run_id": run_id}
                    for row in rows[offset:offset + _WRITE_BATCH_SIZE]
                ],
            )

        await cursor.execute(
            "UPDATE signalscout.forecast_runs SET status = 'completed' WHERE id = %s",
            (run_id,),
        )


async def fail_forecast_run(db: Database, *, run_id: UUID, reason: str) -> None:
    if not re.fullmatch(r"[A-Za-z0-9_.-]{1,80}", reason):
        raise ValueError("Forecast failure reason must be a short error classification.")

    async with db.transaction() as connection:
        await connection.execute(
            """
            UPDATE signalscout.forecast_runs
            SET status = 'failed',
                metadata = metadata || jsonb_build_object('failure_reason', %s::text)
            WHERE id = %s AND status = 'pending'
            """,
            (reason, run_id),
        )


async def get_latest_hourly_forecast(
    db: Database, location_id: UUID, start_time: datetime, end_time: datetime
) -> list[HourlyWeatherRow]:
    """Return the newest complete location forecast, including its staleness flag."""
    start_time, end_time = _validation.forecast_range(start_time, end_time)
    rows = await db.fetch_all(
        "SELECT * FROM signalscout.get_latest_hourly_forecast(%s, %s, %s)",
        (location_id, start_time, end_time),
    )
    return cast(list[HourlyWeatherRow], rows)


async def is_forecast_fresh(
    db: Database,
    *,
    location_ids: Collection[UUID],
    start_time: datetime,
    end_time: datetime,
    provider: str = "open-meteo",
) -> bool:
    """Check whether one unexpired run covers the full active location-hour set."""
    start_time, end_time = _validation.forecast_range(start_time, end_time)
    location_ids = list(set(location_ids))
    if not location_ids:
        return False
    expected = len(location_ids) * ((end_time - start_time) // timedelta(hours=1))
    rows = await db.fetch_all(
        """
        SELECT EXISTS (
            SELECT 1
            FROM signalscout.forecast_runs AS run
            WHERE run.provider = %s
              AND run.status = 'completed'
              AND run.expires_at > statement_timestamp()
              AND run.forecast_start <= %s AND run.forecast_end >= %s
              AND (
                  SELECT count(*)
                  FROM signalscout.hourly_weather AS weather
                  WHERE weather.forecast_run_id = run.id
                    AND weather.location_id = ANY(%s::uuid[])
                    AND weather.forecast_time >= %s AND weather.forecast_time < %s
              ) = %s
        ) AS is_fresh
        """,
        (provider, start_time, end_time, location_ids, start_time, end_time, expected),
    )
    return cast(bool, rows[0]["is_fresh"])
