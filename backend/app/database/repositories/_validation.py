import re
from datetime import UTC, datetime, timedelta
from math import isfinite

from ...config import MAX_FORECAST_HOURS


def coordinates(latitude: float, longitude: float) -> None:
    if not -90 <= latitude <= 90 or not -180 <= longitude <= 180:
        raise ValueError("Coordinates are outside WGS 84 limits.")


def radius_miles(value: float, *, maximum: float) -> None:
    if not isfinite(value) or not 0 < value <= maximum:
        raise ValueError(f"Radius must be positive and at most {maximum:g} miles.")


def pagination(limit: int, offset: int, *, maximum: int = 500) -> None:
    if not 1 <= limit <= maximum or offset < 0:
        raise ValueError(f"Limit must be from 1 to {maximum} and offset must be nonnegative.")


def utc_datetime(value: datetime) -> datetime:
    if value.utcoffset() is None:
        raise ValueError("A timestamp must include a UTC offset.")
    return value.astimezone(UTC)


def utc_hour(value: datetime) -> datetime:
    value = utc_datetime(value)
    if value.minute or value.second or value.microsecond:
        raise ValueError("Forecast timestamps must align to whole UTC hours.")
    return value


def forecast_range(start: datetime, end: datetime) -> tuple[datetime, datetime]:
    start, end = utc_hour(start), utc_hour(end)
    if not timedelta() < end - start <= timedelta(hours=MAX_FORECAST_HOURS):
        raise ValueError(f"Forecast range must be between one and {MAX_FORECAST_HOURS} hours.")
    return start, end


def equipment_and_model(equipment_type: str, model_version: str) -> None:
    if not re.fullmatch(r"[a-z][a-z0-9_-]{0,31}", equipment_type):
        raise ValueError("Equipment type must be a lowercase identifier of at most 32 characters.")
    if not model_version.strip() or len(model_version) > 64 or model_version != model_version.strip():
        raise ValueError("Use a model version of 1 to 64 characters without surrounding whitespace.")
