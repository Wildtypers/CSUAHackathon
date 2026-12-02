from collections.abc import Sequence
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any, Literal, TypedDict, cast
from uuid import UUID

from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field, model_validator

from ..client import Database
from . import _validation
from .weather import HourlyWeatherRow

RiskLevel = Literal["low", "moderate", "elevated", "high", "unknown"]
DataStatus = Literal["available", "stale", "unavailable"]
_WRITE_BATCH_SIZE = 500


class ConnectivityForecastRow(HourlyWeatherRow):
    equipment_type: str
    model_version: str
    suitability_score: Decimal | None
    risk_level: RiskLevel
    estimated_attenuation_db: Decimal | None
    sky_obstruction_score: Decimal | None
    risk_factors: dict[str, Any] | None
    explanation: str | None
    generated_at: datetime | None
    data_status: DataStatus


class GridGeometry(TypedDict):
    type: Literal["Point"]
    coordinates: list[float]


class HeatmapProperties(TypedDict):
    location_id: str
    grid_resolution_km: float | None
    forecast_time: str
    forecast_run_id: str | None
    provider: str | None
    weather_model: str | None
    fetched_at: str | None
    expires_at: str | None
    is_stale: bool | None
    equipment_type: str
    model_version: str
    suitability_score: float | None
    risk_level: RiskLevel
    data_status: DataStatus


class HeatmapFeature(TypedDict):
    type: Literal["Feature"]
    id: str
    geometry: GridGeometry
    properties: HeatmapProperties


class Heatmap(TypedDict):
    type: Literal["FeatureCollection"]
    truncated: bool
    features: list[HeatmapFeature]


class RankedLocation(TypedDict):
    location_id: UUID
    name: str | None
    latitude: float
    longitude: float
    distance_miles: float
    average_suitability: Decimal | None
    minimum_suitability: Decimal | None
    elevated_risk_hours: int
    expected_hours: int
    scored_hours: int
    forecast_completeness: Decimal
    rank: int | None
    forecast_run_id: UUID | None
    is_stale: bool | None


class ConnectivityPrediction(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    hourly_weather_id: UUID
    equipment_type: str
    model_version: str
    suitability_score: Decimal | None = Field(default=None, ge=0, le=100)
    risk_level: RiskLevel = "unknown"
    estimated_attenuation_db: Decimal | None = Field(default=None, ge=0)
    sky_obstruction_score: Decimal | None = Field(default=None, ge=0, le=100)
    risk_factors: dict[str, Any] = Field(default_factory=dict)
    explanation: str | None = None
    generated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))

    @model_validator(mode="after")
    def validate_prediction(self) -> "ConnectivityPrediction":
        _validation.equipment_and_model(self.equipment_type, self.model_version)
        self.generated_at = _validation.utc_datetime(self.generated_at)
        return self


_UPSERT_PREDICTIONS = """
    INSERT INTO signalscout.connectivity_predictions (
        hourly_weather_id, equipment_type, model_version, suitability_score, risk_level,
        estimated_attenuation_db, sky_obstruction_score, risk_factors, explanation, generated_at
    )
    VALUES (
        %(hourly_weather_id)s, %(equipment_type)s, %(model_version)s,
        %(suitability_score)s, %(risk_level)s,
        %(estimated_attenuation_db)s, %(sky_obstruction_score)s, %(risk_factors)s, %(explanation)s,
        %(generated_at)s
    )
    ON CONFLICT (hourly_weather_id, equipment_type, model_version) DO UPDATE SET
        suitability_score = excluded.suitability_score,
        risk_level = excluded.risk_level,
        estimated_attenuation_db = excluded.estimated_attenuation_db,
        sky_obstruction_score = excluded.sky_obstruction_score,
        risk_factors = excluded.risk_factors,
        explanation = excluded.explanation,
        generated_at = excluded.generated_at
    WHERE excluded.generated_at >= connectivity_predictions.generated_at
"""


async def upsert_predictions(db: Database, rows: Sequence[ConnectivityPrediction]) -> None:
    """Write predictions atomically, preserving newer generations on retries."""
    if not rows:
        return
    async with db.transaction() as connection, connection.cursor() as cursor:
        for offset in range(0, len(rows), _WRITE_BATCH_SIZE):
            await cursor.executemany(
                _UPSERT_PREDICTIONS,
                [
                    {**prediction.model_dump(), "risk_factors": Jsonb(prediction.risk_factors)}
                    for prediction in rows[offset:offset + _WRITE_BATCH_SIZE]
                ],
            )


async def get_connectivity_forecast(
    db: Database,
    location_id: UUID,
    equipment_type: str,
    model_version: str,
    start_time: datetime,
    end_time: datetime,
) -> list[ConnectivityForecastRow]:
    _validation.equipment_and_model(equipment_type, model_version)
    start_time, end_time = _validation.forecast_range(start_time, end_time)
    rows = await db.fetch_all(
        "SELECT * FROM signalscout.get_connectivity_forecast(%s, %s, %s, %s, %s)",
        (location_id, equipment_type, model_version, start_time, end_time),
    )
    return cast(list[ConnectivityForecastRow], rows)


async def get_connectivity_heatmap(
    db: Database,
    *,
    west: float,
    south: float,
    east: float,
    north: float,
    forecast_time: datetime,
    equipment_type: str,
    model_version: str,
    limit: int = 2_000,
) -> Heatmap:
    _validation.coordinates(south, west)
    _validation.coordinates(north, east)
    if west >= east or south >= north:
        raise ValueError("Bounding box must be ordered west, south, east, north.")
    _validation.equipment_and_model(equipment_type, model_version)
    _validation.pagination(limit, offset=0, maximum=5_000)
    rows = await db.fetch_all(
        "SELECT signalscout.get_connectivity_heatmap(%s, %s, %s, %s, %s, %s, %s, %s) AS heatmap",
        (
            west, south, east, north, _validation.utc_hour(forecast_time),
            equipment_type, model_version, limit,
        ),
    )
    return cast(Heatmap, rows[0]["heatmap"])


async def get_ranked_locations(
    db: Database,
    *,
    origin_latitude: float,
    origin_longitude: float,
    radius_miles: float,
    start_time: datetime,
    end_time: datetime,
    required_start_hour: int,
    required_end_hour: int,
    equipment_type: str,
    model_version: str,
    limit: int = 100,
    offset: int = 0,
) -> list[RankedLocation]:
    _validation.coordinates(origin_latitude, origin_longitude)
    _validation.radius_miles(radius_miles, maximum=db.settings.max_radius_miles)
    _validation.pagination(limit, offset)
    _validation.equipment_and_model(equipment_type, model_version)
    start_time, end_time = _validation.forecast_range(start_time, end_time)
    if not (0 <= required_start_hour <= 23 and 0 <= required_end_hour <= 24):
        raise ValueError("Required hours must be valid local clock hours.")
    if required_start_hour == required_end_hour:
        raise ValueError("Required start and end hours must differ. Use 0 to 24 for a full day.")

    rows = await db.fetch_all(
        """
        SELECT * FROM signalscout.get_ranked_locations(
            %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s
        )
        """,
        (
            origin_latitude, origin_longitude, radius_miles, start_time, end_time,
            required_start_hour, required_end_hour, equipment_type, model_version, limit, offset,
        ),
    )
    return cast(list[RankedLocation], rows)


async def compare_forecasts(
    db: Database,
    location_ids: Sequence[UUID],
    equipment_type: str,
    model_version: str,
    start_time: datetime,
    end_time: datetime,
) -> dict[UUID, list[ConnectivityForecastRow]]:
    """Read up to three locations in one snapshot and preserve each run's provenance."""
    if not 2 <= len(location_ids) <= 3 or len(set(location_ids)) != len(location_ids):
        raise ValueError("Comparison requires two or three distinct locations.")
    _validation.equipment_and_model(equipment_type, model_version)
    start_time, end_time = _validation.forecast_range(start_time, end_time)
    rows = await db.fetch_all(
        """
        SELECT forecast.*
        FROM unnest(%s::uuid[]) AS locations(location_id)
        CROSS JOIN LATERAL signalscout.get_connectivity_forecast(
            locations.location_id, %s, %s, %s, %s
        ) AS forecast
        ORDER BY forecast.forecast_time
        """,
        (list(location_ids), equipment_type, model_version, start_time, end_time),
    )
    forecasts: dict[UUID, list[ConnectivityForecastRow]] = {
        location_id: [] for location_id in location_ids
    }
    for row in cast(list[ConnectivityForecastRow], rows):
        forecasts[row["location_id"]].append(row)
    return forecasts
