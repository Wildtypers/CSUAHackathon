from collections.abc import Sequence
from decimal import Decimal
from typing import Any, Literal, TypedDict, cast
from uuid import UUID

from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field

from ..client import Database
from . import _validation

LocationType = Literal["destination", "grid_point"]
_WRITE_BATCH_SIZE = 500


class GeographicLocation(TypedDict):
    location_id: UUID
    name: str | None
    latitude: float
    longitude: float
    location_type: LocationType


class ActiveLocation(GeographicLocation):
    source: str
    source_id: str | None
    source_url: str | None
    metadata: dict[str, Any]


class NearbyLocation(GeographicLocation):
    distance_miles: float


class NearestGridPoint(NearbyLocation):
    grid_resolution_km: Decimal | None


class GridPoint(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    source: str = Field(default="signalscout-grid", min_length=1, max_length=100)
    source_id: str = Field(min_length=1, max_length=200)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    metadata: dict[str, Any] = Field(default_factory=dict)


async def list_active_locations(
    db: Database, *, limit: int = 500, offset: int = 0
) -> list[ActiveLocation]:
    _validation.pagination(limit, offset)
    rows = await db.fetch_all(
        "SELECT * FROM signalscout.list_active_locations(%s, %s)", (limit, offset)
    )
    return cast(list[ActiveLocation], rows)


async def find_locations_within_radius(
    db: Database,
    latitude: float,
    longitude: float,
    radius_miles: float,
    location_type: LocationType | None = None,
    *,
    limit: int = 100,
    offset: int = 0,
) -> list[NearbyLocation]:
    _validation.coordinates(latitude, longitude)
    _validation.radius_miles(radius_miles, maximum=db.settings.max_radius_miles)
    _validation.pagination(limit, offset)
    if location_type not in (None, "destination", "grid_point"):
        raise ValueError("Location type must be destination or grid_point.")

    rows = await db.fetch_all(
        "SELECT * FROM signalscout.find_locations_within_radius(%s, %s, %s, %s, %s, %s)",
        (latitude, longitude, radius_miles, location_type, limit, offset),
    )
    return cast(list[NearbyLocation], rows)


async def find_nearest_grid_point(
    db: Database,
    latitude: float,
    longitude: float,
    *,
    max_distance_miles: float | None = None,
) -> NearestGridPoint | None:
    """Return the sampled point, distance and grid spacing for a nearest-grid estimate."""
    _validation.coordinates(latitude, longitude)
    maximum = db.settings.max_radius_miles
    distance = maximum if max_distance_miles is None else max_distance_miles
    _validation.radius_miles(distance, maximum=maximum)

    rows = await db.fetch_all(
        "SELECT * FROM signalscout.find_nearest_grid_point(%s, %s, %s)",
        (latitude, longitude, distance),
    )
    return cast(NearestGridPoint, rows[0]) if rows else None


_UPSERT_GRID_POINTS = """
    INSERT INTO signalscout.locations
        (location_type, coordinates, source, source_id, metadata)
    VALUES (
        'grid_point',
        signalscout.make_location_point(%s, %s),
        %s, %s, %s
    )
    ON CONFLICT (coordinates) WHERE location_type = 'grid_point'
    DO UPDATE SET metadata = excluded.metadata, is_active = true
"""


async def upsert_grid_points(db: Database, rows: Sequence[GridPoint]) -> int:
    if not rows:
        return 0

    async with db.transaction() as connection, connection.cursor() as cursor:
        for offset in range(0, len(rows), _WRITE_BATCH_SIZE):
            await cursor.executemany(
                _UPSERT_GRID_POINTS,
                [
                    (
                        point.latitude,
                        point.longitude,
                        point.source,
                        point.source_id,
                        Jsonb(point.metadata),
                    )
                    for point in rows[offset:offset + _WRITE_BATCH_SIZE]
                ],
            )
    return len(rows)
