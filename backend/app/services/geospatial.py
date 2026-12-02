"""Distances, supported-region checks, forecast grid, and candidate destinations."""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from app import config

REGION_CENTER = (config.REGION_CENTER_LATITUDE, config.REGION_CENTER_LONGITUDE)
MILES_PER_DEGREE_LATITUDE = 69.0


def distance_miles(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Great-circle (haversine) distance between (lat, lon) pairs."""
    lat1, lon1 = map(math.radians, a)
    lat2, lon2 = map(math.radians, b)
    h = (
        math.sin((lat2 - lat1) / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    )
    return 2 * config.EARTH_RADIUS_MILES * math.asin(math.sqrt(min(1.0, h)))


def region_for(latitude: float, longitude: float) -> str | None:
    """Id of the nearest supported region containing the point, or None."""
    distances = {
        region: distance_miles(center, (latitude, longitude))
        for region, center in config.REGION_CENTERS.items()
    }
    region = min(distances, key=distances.__getitem__)
    return region if distances[region] <= config.MAX_RADIUS_MILES else None


def within_supported_region(latitude: float, longitude: float) -> bool:
    return region_for(latitude, longitude) is not None


@dataclass(frozen=True)
class GridPoint:
    id: str
    latitude: float
    longitude: float
    polygon: tuple[tuple[float, float], ...]  # [lon, lat] ring, closed


def forecast_grid(
    center: tuple[float, float] = REGION_CENTER,
    radius_miles: float = config.MAX_RADIUS_MILES,
    resolution_miles: float = config.DEFAULT_GRID_RESOLUTION_MILES,
) -> list[GridPoint]:
    """Square display cells whose centers lie within `radius_miles` of `center`."""
    latitude0, longitude0 = center
    d_lat = resolution_miles / MILES_PER_DEGREE_LATITUDE
    d_lon = resolution_miles / (MILES_PER_DEGREE_LATITUDE * math.cos(math.radians(latitude0)))
    steps = math.ceil(radius_miles / resolution_miles)
    cells: list[GridPoint] = []
    for row in range(-steps, steps + 1):
        for column in range(-steps, steps + 1):
            latitude = latitude0 + row * d_lat
            longitude = longitude0 + column * d_lon
            if distance_miles(center, (latitude, longitude)) > radius_miles:
                continue
            south, west = latitude - d_lat / 2, longitude - d_lon / 2
            north, east = south + d_lat, west + d_lon
            cells.append(GridPoint(
                id=f"cell-{row}-{column}",
                latitude=round(latitude, 5),
                longitude=round(longitude, 5),
                polygon=((west, south), (east, south), (east, north), (west, north), (west, south)),
            ))
    return cells


@dataclass(frozen=True)
class CandidateLocation:
    id: str
    name: str
    latitude: float
    longitude: float


@lru_cache(maxsize=4)
def load_candidates(path: Path = config.CANDIDATE_LOCATIONS_PATH) -> tuple[CandidateLocation, ...]:
    """Candidate coordinates from the local dataset that fall inside the supported region."""
    records = json.loads(path.read_text(encoding="utf-8"))
    candidates: list[CandidateLocation] = []
    for record in records:
        latitude, longitude = record.get("latitude"), record.get("longitude")
        if not all(isinstance(v, (int, float)) and math.isfinite(v) for v in (latitude, longitude)):
            continue
        if not within_supported_region(latitude, longitude):
            continue
        candidates.append(CandidateLocation(
            id=str(record["id"]), name=str(record["name"]), latitude=latitude, longitude=longitude
        ))
    return tuple(candidates)
