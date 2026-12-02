from datetime import UTC, date, datetime, timedelta

from app.services.geospatial import (
    CandidateLocation,
    distance_miles,
    forecast_grid,
    load_candidates,
    region_for,
    within_supported_region,
)
from app.services.prediction import predict_location
from app.services.recommendation import (
    CandidateForecast,
    in_required_window,
    rank_destinations,
)
from app.schemas.connectivity import RecommendRequest
from app.services.weather import parse_location_forecast
from tests.conftest import START, open_meteo_location

SF = (37.7749, -122.4194)


def request(**overrides) -> RecommendRequest:
    values = dict(
        start={"latitude": SF[0], "longitude": SF[1]},
        radius_miles=50,
        start_date=date(2026, 12, 1),
        end_date=date(2026, 12, 1),
        start_hour=9,
        end_hour=12,
    )
    values.update(overrides)
    return RecommendRequest(**values)


def candidate_forecast(cid: str, lat: float, lon: float, rain: list[float | None]) -> CandidateForecast:
    hours = len(rain)
    payload = open_meteo_location(lat, lon, hours=hours, rain=rain, showers=[0.0] * hours)
    forecast = parse_location_forecast(payload, START)
    return CandidateForecast(
        candidate=CandidateLocation(cid, cid.title(), lat, lon),
        hourly=predict_location(forecast),
        ground_elevation_m=forecast.ground_elevation_m,
    )


def test_distance_is_haversine_miles():
    assert distance_miles(SF, SF) == 0
    # SF to Oakland City Hall ≈ 8.3 mi straight line
    assert 7.5 < distance_miles(SF, (37.8053, -122.2725)) < 9
    assert within_supported_region(37.8053, -122.2725)
    assert not within_supported_region(38.5816, -121.4944)  # Sacramento


def test_los_angeles_region_is_supported():
    assert region_for(34.0522, -118.2437) == "los-angeles"
    assert region_for(33.7701, -118.1937) == "los-angeles"  # Long Beach
    assert region_for(37.8053, -122.2725) == "san-francisco"
    assert region_for(36.7378, -119.7871) is None  # Fresno


def test_candidates_cover_both_regions():
    regions = {region_for(c.latitude, c.longitude) for c in load_candidates()}
    assert regions == {"san-francisco", "los-angeles"}


def test_grid_has_50_to_100_points_within_radius():
    grid = forecast_grid()
    assert 50 <= len(grid) <= 100
    assert all(distance_miles(SF, (p.latitude, p.longitude)) <= 50 for p in grid)
    assert all(p.polygon[0] == p.polygon[-1] for p in grid)


def test_candidates_are_inside_region():
    candidates = load_candidates()
    assert candidates
    assert all(within_supported_region(c.latitude, c.longitude) for c in candidates)


def test_required_window_uses_interval_start_in_pacific_time():
    req = request()
    # Record ending 17:00 UTC covers 08:00–09:00 PST → outside 9–12.
    assert not in_required_window(datetime(2026, 12, 1, 17, tzinfo=UTC), req)
    # Record ending 18:00 UTC covers 09:00–10:00 PST → inside.
    assert in_required_window(datetime(2026, 12, 1, 18, tzinfo=UTC), req)
    # Record ending 20:00 UTC covers 11:00–12:00 PST → inside; 21:00 → 12:00–13:00 outside.
    assert in_required_window(datetime(2026, 12, 1, 20, tzinfo=UTC), req)
    assert not in_required_window(datetime(2026, 12, 1, 21, tzinfo=UTC), req)


def test_ranking_by_minimum_then_average_then_distance():
    # START is 08:00 PST; indexes 2, 3, 4 end at 10, 11, 12 PST → required 9–12.
    dry = [0.0] * 8
    one_burst = [0.0, 0.0, 6.0, 0.0, 0.0, 0.0, 0.0, 0.0]
    steady = [0.0, 0.0, 2.0, 2.0, 2.0, 0.0, 0.0, 0.0]
    items = [
        candidate_forecast("burst", 37.80, -122.40, one_burst),
        candidate_forecast("steady", 37.79, -122.41, steady),
        candidate_forecast("dry-far", 38.10, -122.40, dry),
        candidate_forecast("dry-near", 37.78, -122.42, dry),
    ]
    window, ranked = rank_destinations(items, request())
    assert window == [START + timedelta(hours=h) for h in (2, 3, 4)]
    assert [d.id for d in ranked] == ["dry-near", "dry-far", "steady", "burst"]
    assert [d.rank for d in ranked] == [1, 2, 3, 4]
    assert ranked[0].minimum_score == 100
    assert "Ranked 1 of 4" in ranked[0].explanation


def test_radius_filter_excludes_distant_candidates():
    items = [
        candidate_forecast("near", 37.78, -122.42, [0.0] * 8),
        candidate_forecast("far", 38.10, -122.40, [0.0] * 8),
    ]
    _, ranked = rank_destinations(items, request(radius_miles=10))
    assert [d.id for d in ranked] == ["near"]


def test_incomplete_forecasts_are_flagged_and_unranked():
    items = [
        candidate_forecast("gap", 37.78, -122.42, [0.0, 0.0, None, 0.0, 0.0, 0.0, 0.0, 0.0]),
        candidate_forecast("ok", 37.79, -122.42, [0.0] * 8),
    ]
    _, ranked = rank_destinations(items, request())
    assert ranked[0].id == "ok" and ranked[0].rank == 1
    gap = ranked[1]
    assert gap.rank is None and not gap.data_complete
    assert gap.trip_risk_level == "Unknown"
    assert "missing" in gap.explanation


def test_elevated_risk_periods_are_grouped():
    rain = [0.0, 0.0, 15.0, 15.0, 0.0, 0.0, 0.0, 0.0]
    _, ranked = rank_destinations([candidate_forecast("wet", 37.78, -122.42, rain)], request())
    periods = ranked[0].elevated_risk_periods
    assert len(periods) == 1
    assert periods[0].hours == 2
    assert periods[0].start == START + timedelta(hours=1)
