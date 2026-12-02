import os
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
from psycopg import errors
from psycopg.conninfo import conninfo_to_dict

from backend.app.config import Settings
from backend.app.database.client import Database, run_async
from backend.app.database.repositories import locations, predictions, weather


def test_postgres_forecast_lifecycle() -> None:
    database_url = os.environ.get("TEST_DATABASE_URL")
    if not database_url:
        pytest.skip("Set TEST_DATABASE_URL to a migrated local signalscout_test database.")
    connection_options = conninfo_to_dict(database_url)
    if (
        connection_options.get("host") not in {"localhost", "127.0.0.1", "::1"}
        or connection_options.get("hostaddr", "127.0.0.1") not in {"127.0.0.1", "::1"}
        or not connection_options.get("dbname", "").startswith("signalscout_test")
    ):
        pytest.fail("Use a dedicated loopback database named signalscout_test*.")

    async def check() -> None:
        settings = Settings(database_url=database_url, _env_file=None)
        async with Database(settings) as db:
            assert await db.health_check()
            identity = uuid4()
            point = locations.GridPoint(
                source_id=str(identity),
                latitude=37.774 + identity.int % 1_000_000 / 1_000_000_000_000,
                longitude=-122.4194,
                metadata={"resolution_km": 5},
            )
            assert await locations.upsert_grid_points(db, [point]) == 1
            nearest = await locations.find_nearest_grid_point(db, point.latitude, point.longitude)
            assert nearest is not None
            assert nearest["longitude"] == point.longitude
            assert nearest["latitude"] == point.latitude
            assert nearest["distance_miles"] == pytest.approx(0)
            assert nearest["grid_resolution_km"] == pytest.approx(5)
            location_id = nearest["location_id"]
            await locations.upsert_grid_points(db, [point])
            after_upsert = await locations.find_nearest_grid_point(
                db, point.latitude, point.longitude
            )
            assert after_upsert is not None and after_upsert["location_id"] == location_id

            now = datetime.now(UTC)
            start = now.replace(minute=0, second=0, microsecond=0)
            end = start + timedelta(hours=2)

            async def create_run(fetched_at: datetime) -> UUID:
                return await weather.create_forecast_run(
                    db,
                    forecast_start=start,
                    forecast_end=end,
                    fetched_at=fetched_at,
                    expires_at=fetched_at + timedelta(minutes=15),
                )

            rows = [
                weather.HourlyWeather(location_id=location_id, forecast_time=start, rain_mm=0),
                weather.HourlyWeather(
                    location_id=location_id, forecast_time=start + timedelta(hours=1)
                ),
            ]
            previous_run = await create_run(now - timedelta(hours=2))
            await weather.complete_forecast_run(db, run_id=previous_run, rows=rows)
            failed_run = await create_run(now - timedelta(minutes=1))
            missing_location = uuid4()
            invalid_rows = rows + [
                row.model_copy(update={"location_id": missing_location}) for row in rows
            ]
            with pytest.raises(errors.ForeignKeyViolation):
                await weather.complete_forecast_run(db, run_id=failed_run, rows=invalid_rows)
            await weather.fail_forecast_run(db, run_id=failed_run, reason="provider_error")
            failure = await db.fetch_all(
                """
                SELECT status, metadata->>'failure_reason' AS reason,
                       (SELECT count(*) FROM signalscout.hourly_weather
                        WHERE forecast_run_id = run.id) AS row_count
                FROM signalscout.forecast_runs AS run WHERE id = %s
                """,
                (failed_run,),
            )
            assert failure == [{"status": "failed", "reason": "provider_error", "row_count": 0}]
            persisted = await weather.get_latest_hourly_forecast(db, location_id, start, end)
            assert [row["forecast_run_id"] for row in persisted] == [previous_run, previous_run]
            assert [row["forecast_time"] for row in persisted] == [
                entry.forecast_time for entry in rows
            ]
            assert persisted[0]["rain_mm"] == 0 and persisted[1]["rain_mm"] is None
            assert all(row["is_stale"] for row in persisted)

            current_run = await create_run(now)
            await weather.complete_forecast_run(db, run_id=current_run, rows=rows)
            assert await weather.is_forecast_fresh(
                db, location_ids=[location_id], start_time=start, end_time=end
            )
            latest = await weather.get_latest_hourly_forecast(db, location_id, start, end)
            assert [row["forecast_run_id"] for row in latest] == [current_run, current_run]
            assert not any(row["is_stale"] for row in latest)

            prediction = predictions.ConnectivityPrediction(
                hourly_weather_id=latest[0]["hourly_weather_id"],
                equipment_type="starlink",
                model_version="integration-v1",
                suitability_score=0,
                risk_level="high",
            )
            await predictions.upsert_predictions(db, [prediction])
            await predictions.upsert_predictions(db, [prediction])
            earlier_generation = prediction.model_copy(update={
                "suitability_score": Decimal("25"),
                "generated_at": prediction.generated_at - timedelta(minutes=1),
            })
            await predictions.upsert_predictions(db, [earlier_generation])
            connectivity = await predictions.get_connectivity_forecast(
                db, location_id, "starlink", "integration-v1", start, end
            )
            assert [row["data_status"] for row in connectivity] == ["available", "unavailable"]
            assert [row["suitability_score"] for row in connectivity] == [0, None]
            compared = await predictions.compare_forecasts(
                db, [location_id, missing_location], "starlink", "integration-v1", start, end
            )
            assert compared[location_id] == connectivity
            assert compared[missing_location] == []

            heatmap = await predictions.get_connectivity_heatmap(
                db,
                west=point.longitude - 0.001,
                south=point.latitude - 0.001,
                east=point.longitude + 0.001,
                north=point.latitude + 0.001,
                forecast_time=start,
                equipment_type="starlink",
                model_version="integration-v1",
            )
            feature = next(item for item in heatmap["features"] if item["id"] == str(location_id))
            assert feature["geometry"]["coordinates"] == pytest.approx(
                [point.longitude, point.latitude]
            )
            assert feature["properties"]["suitability_score"] == 0

    run_async(check())
