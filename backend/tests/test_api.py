from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.schemas.connectivity import ConnectivityResponse, HeatmapResponse, RecommendResponse
from app.services.weather import WeatherService
from tests.conftest import FakeOpenMeteo, open_meteo_location


def current_hour() -> datetime:
    return datetime.now(UTC).replace(minute=0, second=0, microsecond=0)


@pytest.fixture
def fake() -> FakeOpenMeteo:
    start = current_hour()
    rain = [0.0, 1.0, 5.0, 12.0] * 18
    return FakeOpenMeteo(lambda lat, lon: open_meteo_location(lat, lon, start=start, rain=rain))


@pytest.fixture
def client(fake: FakeOpenMeteo):
    app = create_app()
    with TestClient(app) as test_client:
        app.state.weather = WeatherService(fake.client())
        yield test_client


def test_health(client):
    body = client.get("/api/health").json()
    assert body["status"] == "ok"
    assert body["model_version"]


def test_connectivity_returns_valid_schema(client):
    response = client.get("/api/connectivity", params={"latitude": 37.7749, "longitude": -122.4194})
    assert response.status_code == 200
    data = ConnectivityResponse.model_validate(response.json())
    assert len(data.hourly) == 72
    assert data.model.version
    assert data.sky_obstruction == "unknown"
    assert data.hourly[0].score == 100
    assert data.hourly[3].score < data.hourly[2].score < data.hourly[1].score < 100
    assert data.hourly[3].uplink_attenuation_db > data.hourly[3].downlink_attenuation_db
    assert data.hourly[3].uplink_specific_attenuation_db_per_km > 0
    assert data.hourly[0].downlink_specific_attenuation_db_per_km == 0
    assert response.json()["hourly"][0]["time"].endswith("Z")


def test_connectivity_rejects_coordinates_outside_region(client):
    # Fresno lies outside both the San Francisco and Los Angeles regions.
    response = client.get("/api/connectivity", params={"latitude": 36.7378, "longitude": -119.7871})
    assert response.status_code == 422


def test_connectivity_accepts_los_angeles(client):
    response = client.get("/api/connectivity", params={"latitude": 34.05, "longitude": -118.24})
    assert response.status_code == 200, response.text
    data = ConnectivityResponse.model_validate(response.json())
    assert data.region == "los-angeles"
    assert data.distance_from_region_center_miles < 1


def test_connectivity_rejects_invalid_coordinates(client):
    assert client.get("/api/connectivity", params={"latitude": 95, "longitude": 0}).status_code == 422
    assert client.get("/api/connectivity", params={"latitude": "nan", "longitude": 0}).status_code == 422


def test_connectivity_reports_upstream_failure(client, fake):
    fake.fail_with = 502
    response = client.get("/api/connectivity", params={"latitude": 37.7, "longitude": -122.3})
    assert response.status_code == 503


def test_heatmap_cells_align_with_times(client, fake):
    response = client.get("/api/heatmap")
    assert response.status_code == 200
    data = HeatmapResponse.model_validate(response.json())
    assert 50 <= len(data.cells) <= 100
    assert len(data.times) == 72
    assert all(len(cell.scores) == len(data.times) for cell in data.cells)
    assert all(cell.available for cell in data.cells)
    assert len(fake.requests) == 2  # batched


def test_recommend_ranks_destinations(client):
    tomorrow = (datetime.now(UTC) + timedelta(days=1)).date().isoformat()
    response = client.post("/api/recommend", json={
        "start_date": tomorrow, "end_date": tomorrow, "start_hour": 9, "end_hour": 17,
        "radius_miles": 30,
    })
    assert response.status_code == 200, response.text
    data = RecommendResponse.model_validate(response.json())
    assert data.destinations
    assert len(data.window.required_times) == 8
    ranked = [d for d in data.destinations if d.rank is not None]
    keys = [(-d.minimum_score, -d.average_score, d.distance_miles) for d in ranked]
    assert keys == sorted(keys)
    assert all(d.distance_miles <= 30 for d in data.destinations)


def test_heatmap_defaults_to_san_francisco(client):
    data = HeatmapResponse.model_validate(client.get("/api/heatmap").json())
    assert data.region == "san-francisco"
    assert (data.center.latitude, data.center.longitude) == (37.7749, -122.4194)


def test_heatmap_los_angeles_region(client):
    response = client.get("/api/heatmap", params={"region": "los-angeles"})
    assert response.status_code == 200, response.text
    data = HeatmapResponse.model_validate(response.json())
    assert data.region == "los-angeles"
    assert (data.center.latitude, data.center.longitude) == (34.0522, -118.2437)
    assert 50 <= len(data.cells) <= 100
    assert all(33 < cell.latitude < 35 for cell in data.cells)
    # Every grid point is scored for every forecast hour.
    assert all(cell.available for cell in data.cells)
    assert all(len(cell.scores) == len(data.times) == 72 for cell in data.cells)
    assert all(score is not None for cell in data.cells for score in cell.scores)


def test_heatmap_rejects_unknown_region(client):
    assert client.get("/api/heatmap", params={"region": "sacramento"}).status_code == 422


def test_recommend_from_los_angeles(client):
    tomorrow = (datetime.now(UTC) + timedelta(days=1)).date().isoformat()
    response = client.post("/api/recommend", json={
        "start": {"latitude": 34.0522, "longitude": -118.2437},
        "start_date": tomorrow, "end_date": tomorrow, "start_hour": 9, "end_hour": 17,
    })
    assert response.status_code == 200, response.text
    data = RecommendResponse.model_validate(response.json())
    assert len(data.destinations) == 23
    assert all(d.latitude < 35 and d.distance_miles <= 50 for d in data.destinations)
    # Every LA destination gets a trip score and a score for each hour.
    assert all(d.data_complete and d.rank is not None for d in data.destinations)
    assert all(d.average_score is not None and d.minimum_score is not None for d in data.destinations)
    assert all(hour.score is not None for d in data.destinations for hour in d.hourly)


@pytest.mark.parametrize("latitude, longitude", [
    (34.0195, -118.4912),  # Santa Monica
    (34.1478, -118.1445),  # Pasadena
    (33.7701, -118.1937),  # Long Beach
])
def test_connectivity_scores_los_angeles_points(client, latitude, longitude):
    response = client.get("/api/connectivity", params={"latitude": latitude, "longitude": longitude})
    assert response.status_code == 200, response.text
    data = ConnectivityResponse.model_validate(response.json())
    assert data.region == "los-angeles"
    assert len(data.hourly) == 72
    assert all(hour.score is not None for hour in data.hourly)


def test_recommend_rejects_origin_outside_regions(client):
    tomorrow = (datetime.now(UTC) + timedelta(days=1)).date().isoformat()
    response = client.post("/api/recommend", json={
        "start": {"latitude": 36.7378, "longitude": -119.7871},
        "start_date": tomorrow, "end_date": tomorrow, "start_hour": 9, "end_hour": 17,
    })
    assert response.status_code == 422


def test_recommend_validates_window(client):
    response = client.post("/api/recommend", json={
        "start_date": "2026-12-02", "end_date": "2026-12-01", "start_hour": 9, "end_hour": 17,
    })
    assert response.status_code == 422
    response = client.post("/api/recommend", json={
        "start_date": "2030-01-01", "end_date": "2030-01-02", "start_hour": 9, "end_hour": 17,
    })
    assert response.status_code == 422
