"""Generate or write a deterministic geographic sampling grid."""

import argparse
import math
import sys

import psycopg
from pydantic import ValidationError

from backend.app.config import MAX_RADIUS_MILES, Settings
from backend.app.database.client import Database, DatabaseUnavailable, run_async
from backend.app.database.repositories import locations

SAN_FRANCISCO = (37.7749, -122.4194)
KM_PER_MILE = 1.609344
EARTH_RADIUS_KM = 6371.0088
MAX_CANDIDATE_CELLS = 25_000


def distance_km(first: tuple[float, float], second: tuple[float, float]) -> float:
    latitude, longitude = map(math.radians, first)
    other_latitude, other_longitude = map(math.radians, second)
    a = (
        math.sin((other_latitude - latitude) / 2) ** 2
        + math.cos(latitude)
        * math.cos(other_latitude)
        * math.sin((other_longitude - longitude) / 2) ** 2
    )
    return 2 * EARTH_RADIUS_KM * math.asin(math.sqrt(min(1, a)))


def _grid_coordinate(east_km: float, north_km: float) -> tuple[float, float]:
    """Project lattice offsets from San Francisco onto a sphere."""
    base_latitude, base_longitude = map(math.radians, SAN_FRANCISCO)
    bearing = math.atan2(east_km, north_km)
    angular_distance = math.hypot(east_km, north_km) / EARTH_RADIUS_KM
    latitude = math.asin(
        math.sin(base_latitude) * math.cos(angular_distance)
        + math.cos(base_latitude) * math.sin(angular_distance) * math.cos(bearing)
    )
    longitude = base_longitude + math.atan2(
        math.sin(bearing) * math.sin(angular_distance) * math.cos(base_latitude),
        math.cos(angular_distance) - math.sin(base_latitude) * math.sin(latitude),
    )
    return round(math.degrees(latitude), 6), round(math.degrees(longitude), 6)


def generate_grid(
    latitude: float,
    longitude: float,
    radius_miles: float,
    spacing_km: float,
) -> list[locations.GridPoint]:
    if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
        raise ValueError("Center must use valid latitude and longitude.")
    if not 0 < radius_miles <= MAX_RADIUS_MILES:
        raise ValueError(f"Radius must be greater than 0 and at most {MAX_RADIUS_MILES} miles.")
    if not math.isfinite(spacing_km) or spacing_km <= 0:
        raise ValueError("Grid spacing must be a finite positive number.")

    region_radius = MAX_RADIUS_MILES * KM_PER_MILE
    search_radius = radius_miles * KM_PER_MILE
    center = (latitude, longitude)
    if distance_km(SAN_FRANCISCO, center) > region_radius + search_radius:
        return []

    axis_steps = region_radius / spacing_km
    max_steps = (math.isqrt(MAX_CANDIDATE_CELLS) - 1) // 2
    if axis_steps >= max_steps + 1:
        raise ValueError("Spacing is too fine for this regional grid. Choose a larger spacing.")
    steps = math.floor(axis_steps)

    points = []
    for row in range(-steps, steps + 1):
        for column in range(-steps, steps + 1):
            point = _grid_coordinate(column * spacing_km, row * spacing_km)
            if (
                distance_km(SAN_FRANCISCO, point) > region_radius
                or distance_km(center, point) > search_radius
            ):
                continue
            point_latitude, point_longitude = point
            points.append(locations.GridPoint(
                source_id=f"{point_latitude:+.6f},{point_longitude:+.6f}",
                latitude=point_latitude,
                longitude=point_longitude,
                metadata={"resolution_km": spacing_km},
            ))
    return points


async def _write_grid(settings: Settings, points: list[locations.GridPoint]) -> int:
    async with Database(settings) as database:
        return await locations.upsert_grid_points(database, points)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--latitude", type=float, help="Center latitude")
    parser.add_argument("--longitude", type=float, help="Center longitude")
    parser.add_argument("--radius-miles", type=float, help="Search radius in miles")
    parser.add_argument("--spacing-km", type=float, help="Nominal grid spacing in kilometers")
    parser.add_argument("--dry-run", action="store_true", help="Report the count without writing")
    args = parser.parse_args()
    try:
        settings = Settings()
    except ValidationError:
        parser.error("Check the backend environment variables in backend/.env.example.")

    latitude = settings.default_latitude if args.latitude is None else args.latitude
    longitude = settings.default_longitude if args.longitude is None else args.longitude
    radius = settings.max_radius_miles if args.radius_miles is None else args.radius_miles
    spacing = settings.grid_resolution_km if args.spacing_km is None else args.spacing_km
    if radius > settings.max_radius_miles:
        parser.error(f"Radius exceeds MAX_RADIUS_MILES ({settings.max_radius_miles:g}).")
    try:
        points = generate_grid(latitude, longitude, radius, spacing)
    except ValueError as error:
        parser.error(str(error))

    print(f"Generated {len(points)} grid points at {spacing:g} km nominal spacing.")
    if args.dry_run or not points:
        return 0

    try:
        count = run_async(_write_grid(settings, points))
    except (DatabaseUnavailable, psycopg.Error):
        print("Grid write failed. Check DATABASE_URL and the database migrations.", file=sys.stderr)
        return 1
    print(f"Upserted {count} grid points.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
