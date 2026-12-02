"""Ranks candidate destinations by predicted suitability during required hours."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from app import config
from app.models.starlink.scoring import risk_level
from app.schemas.connectivity import (
    DestinationRecommendation,
    HourlyPrediction,
    RecommendRequest,
    RiskPeriod,
)
from app.services.geospatial import CandidateLocation, distance_miles

USER_ZONE = ZoneInfo(config.USER_TIME_ZONE)
RANKING_RULE = (
    "Destinations with complete forecasts for every required hour rank by highest minimum "
    "suitability, then highest average suitability, then shortest straight-line distance. "
    "Destinations with incomplete forecasts are listed afterwards without a rank."
)


class NoRequiredHoursError(ValueError):
    pass


def in_required_window(time: datetime, request: RecommendRequest) -> bool:
    """True when the forecast hour ending at `time` lies inside the user's window.

    Each hourly record covers [time − 1 h, time]. The interval start, in Pacific
    time, must fall on a selected date and within [start_hour, end_hour).
    """
    start = (time - timedelta(hours=1)).astimezone(USER_ZONE)
    return (
        request.start_date <= start.date() <= request.end_date
        and request.start_hour <= start.hour < request.end_hour
    )


def required_times(all_times: list[datetime], request: RecommendRequest) -> list[datetime]:
    return sorted({time for time in all_times if in_required_window(time, request)})


def _format_time(time: datetime) -> str:
    local = time.astimezone(USER_ZONE)
    return local.strftime("%a %-I %p PT")


def elevated_risk_periods(required: list[HourlyPrediction]) -> list[RiskPeriod]:
    periods: list[RiskPeriod] = []
    for hour in required:
        if hour.score is None or hour.score >= config.ELEVATED_RISK_THRESHOLD:
            continue
        last = periods[-1] if periods else None
        if last and hour.time - last.end == timedelta(hours=1):
            last.end = hour.time
            last.hours += 1
            last.minimum_score = min(last.minimum_score, hour.score)
        else:
            periods.append(RiskPeriod(
                start=hour.interval_start, end=hour.time, hours=1, minimum_score=hour.score
            ))
    return periods


@dataclass
class CandidateForecast:
    candidate: CandidateLocation
    hourly: list[HourlyPrediction]
    ground_elevation_m: float | None
    error: str | None = None


def summarize_destination(
    item: CandidateForecast,
    window: list[datetime],
    request: RecommendRequest,
) -> DestinationRecommendation:
    candidate = item.candidate
    distance = distance_miles(
        (request.start.latitude, request.start.longitude), (candidate.latitude, candidate.longitude)
    )
    window_set = set(window)
    required = [hour for hour in item.hourly if hour.time in window_set]
    scored = [hour for hour in required if hour.score is not None]
    complete = item.error is None and len(required) == len(window) and len(scored) == len(window)
    scores = [hour.score for hour in scored if hour.score is not None]
    average = round(sum(scores) / len(scores), 1) if scores else None
    minimum = round(min(scores), 1) if scores else None
    best = max(scored, key=lambda hour: (hour.score, -hour.time.timestamp()), default=None)
    periods = elevated_risk_periods(required)
    warning_types = sorted({warning.type for hour in required for warning in hour.warnings})

    return DestinationRecommendation(
        id=candidate.id,
        name=candidate.name,
        latitude=candidate.latitude,
        longitude=candidate.longitude,
        distance_miles=round(distance, 2),
        rank=None,
        data_complete=complete,
        required_hours=len(window),
        scored_hours=len(scored),
        average_score=average,
        minimum_score=minimum,
        trip_risk_level=risk_level(minimum) if complete else "Unknown",
        best_time=best.time if best else None,
        elevated_risk_periods=periods,
        warning_types=warning_types,
        explanation="",
        ground_elevation_m=item.ground_elevation_m,
        hourly=item.hourly,
    )


def _explain(destination: DestinationRecommendation, total_ranked: int, error: str | None) -> str:
    if error:
        return f"Forecast unavailable for this location ({error}). Not ranked."
    if not destination.data_complete:
        missing = destination.required_hours - destination.scored_hours
        return (
            f"Rainfall data is missing for {missing} of {destination.required_hours} required "
            "hours, so this location is not ranked."
        )
    parts = [
        f"Ranked {destination.rank} of {total_ranked} by minimum suitability across "
        f"{destination.required_hours} required hours (minimum {destination.minimum_score:.1f}, "
        f"average {destination.average_score:.1f})."
    ]
    elevated_hours = sum(period.hours for period in destination.elevated_risk_periods)
    threshold = config.ELEVATED_RISK_THRESHOLD
    if elevated_hours:
        first = destination.elevated_risk_periods[0]
        parts.append(
            f"{elevated_hours} required hour(s) score below {threshold:.0f}, "
            f"starting {_format_time(first.start)}."
        )
    else:
        parts.append(f"No required hours score below {threshold:.0f}.")
    parts.append(f"{destination.distance_miles:.1f} mi straight-line from the start.")
    return " ".join(parts)


def rank_destinations(
    items: list[CandidateForecast], request: RecommendRequest
) -> tuple[list[datetime], list[DestinationRecommendation]]:
    origin = (request.start.latitude, request.start.longitude)
    eligible = [
        item for item in items
        if distance_miles(origin, (item.candidate.latitude, item.candidate.longitude))
        <= request.radius_miles
    ]
    all_times = [hour.time for item in eligible for hour in item.hourly]
    window = required_times(all_times, request)
    if eligible and not window:
        raise NoRequiredHoursError(
            "No forecast hours fall within the selected dates and required hours."
        )

    summaries = [(summarize_destination(item, window, request), item.error) for item in eligible]
    complete = sorted(
        (pair for pair in summaries if pair[0].data_complete),
        key=lambda pair: (
            -(pair[0].minimum_score or 0),
            -(pair[0].average_score or 0),
            pair[0].distance_miles,
            pair[0].id,
        ),
    )
    incomplete = sorted(
        (pair for pair in summaries if not pair[0].data_complete),
        key=lambda pair: (pair[0].distance_miles, pair[0].id),
    )
    for rank, (destination, _) in enumerate(complete, start=1):
        destination.rank = rank
    ordered: list[DestinationRecommendation] = []
    for destination, error in complete + incomplete:
        destination.explanation = _explain(destination, len(complete), error)
        ordered.append(destination)
    return window, ordered
