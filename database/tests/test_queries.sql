-- Run on an isolated PostgreSQL database as its migration owner after migrating.
-- Synthetic weather exists only in this transaction.
BEGIN;

DO $test$
DECLARE
    origin uuid := 'e0c17b84-7a24-4380-a823-000000000001';
    other uuid := 'e0c17b84-7a24-4380-a823-000000000002';
    grid uuid := 'e0c17b84-7a24-4380-a823-000000000003';
    distant uuid := 'e0c17b84-7a24-4380-a823-000000000004';
    run_complete uuid := 'e0c17b84-7a24-4380-a823-000000000011';
    run_partial uuid := 'e0c17b84-7a24-4380-a823-000000000012';
    run_failed uuid := 'e0c17b84-7a24-4380-a823-000000000013';
    run_pending uuid := 'e0c17b84-7a24-4380-a823-000000000014';
    start_at timestamptz := '2025-11-02 16:00:00+00';
    end_at timestamptz := '2025-11-02 20:00:00+00';
    hour_at timestamptz := '2025-11-02 17:00:00+00';
    original_weather_id uuid;
    upserted_weather_id uuid;
    result record;
    heatmap jsonb;
BEGIN
    INSERT INTO signalscout.locations (id, name, location_type, coordinates, source, source_id, metadata) VALUES
        (origin, 'Synthetic test destination A', 'destination', signalscout.make_location_point(37.7749, -122.4194), 'sql-test', 'destination-a', '{}'),
        (other, 'Synthetic test destination B', 'destination', signalscout.make_location_point(37.8716, -122.2727), 'sql-test', 'destination-b', '{}'),
        (grid, NULL, 'grid_point', signalscout.make_location_point(37.7751, -122.4195), 'sql-test', 'grid', '{"resolution_km": 5}'),
        (distant, 'Synthetic distant point', 'destination', signalscout.make_location_point(38.5816, -121.4944), 'sql-test', 'distant', '{}');

    BEGIN
        PERFORM signalscout.make_location_point(-122.4194, 37.7749);
        RAISE EXCEPTION 'Swapped coordinate ordering was accepted';
    EXCEPTION WHEN invalid_parameter_value THEN NULL;
    END;

    BEGIN
        INSERT INTO signalscout.locations (location_type, coordinates, source, source_id)
        VALUES ('destination', signalscout.make_location_point(37.8, -122.4), 'sql-test', 'destination-a');
        RAISE EXCEPTION 'Duplicate source record was accepted';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO signalscout.locations (location_type, coordinates, source, source_id)
        VALUES ('grid_point', signalscout.make_location_point(37.7751, -122.4195), 'other-test-source', 'same-grid-coordinate');
        RAISE EXCEPTION 'Duplicate grid coordinates were accepted';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;

    SELECT * INTO STRICT result
    FROM signalscout.find_locations_within_radius(37.7749, -122.4194, 12, 'destination', 500)
    WHERE location_id = origin;
    IF result.latitude IS DISTINCT FROM 37.7749 OR result.longitude IS DISTINCT FROM -122.4194
        OR result.distance_miles IS DISTINCT FROM 0 THEN
        RAISE EXCEPTION 'Geography coordinate order or origin distance is wrong';
    END IF;
    IF NOT EXISTS (
        SELECT FROM signalscout.find_locations_within_radius(37.7749, -122.4194, 12, 'destination', 500)
        WHERE location_id = other AND distance_miles BETWEEN 9 AND 12
    ) OR EXISTS (
        SELECT FROM signalscout.find_locations_within_radius(37.7749, -122.4194, 50, 'destination', 500)
        WHERE location_id = distant OR location_id = grid
    ) THEN
        RAISE EXCEPTION 'Radius or location type filtering is wrong';
    END IF;
    SELECT * INTO STRICT result FROM signalscout.find_nearest_grid_point(37.7751, -122.4195, 1);
    IF result.location_id IS DISTINCT FROM grid OR result.distance_miles IS DISTINCT FROM 0
        OR result.grid_resolution_km IS DISTINCT FROM 5 THEN
        RAISE EXCEPTION 'Nearest-grid lookup chose an unexpected point';
    END IF;

    BEGIN
        INSERT INTO signalscout.forecast_runs (provider, forecast_start, forecast_end, expires_at)
        VALUES ('sql-test', start_at, start_at, now() + interval '1 hour');
        RAISE EXCEPTION 'Empty forecast run was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    INSERT INTO signalscout.forecast_runs
        (id, provider, fetched_at, forecast_start, forecast_end, expires_at, status)
    VALUES
        (run_complete, 'sql-test', now() - interval '30 minutes', start_at, end_at, now() - interval '15 minutes', 'completed'),
        (run_partial, 'sql-test', now() - interval '10 minutes', start_at, end_at, now() + interval '5 minutes', 'completed'),
        (run_failed, 'sql-test', now() - interval '5 minutes', start_at, end_at, now() + interval '10 minutes', 'failed'),
        (run_pending, 'sql-test', now(), start_at, end_at, now() + interval '15 minutes', 'pending');

    BEGIN
        INSERT INTO signalscout.hourly_weather (location_id, forecast_run_id, forecast_time)
        VALUES (gen_random_uuid(), run_complete, hour_at);
        RAISE EXCEPTION 'Weather without a location was accepted';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO signalscout.hourly_weather (location_id, forecast_run_id, forecast_time)
        VALUES (origin, run_complete, hour_at + interval '1 minute');
        RAISE EXCEPTION 'Weather outside the hourly grid was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO signalscout.hourly_weather (location_id, forecast_run_id, forecast_time, relative_humidity_pct, snowfall_cm)
        VALUES (origin, run_complete, hour_at, 101, -1);
        RAISE EXCEPTION 'Invalid weather values were accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    INSERT INTO signalscout.hourly_weather (location_id, forecast_run_id, forecast_time, rain_mm)
    SELECT entry.location_id, entry.run_id, times.forecast_time, entry.rain_mm
    FROM (VALUES
        (origin, run_complete, 0::numeric),
        (other, run_complete, 0::numeric),
        (origin, run_failed, 99::numeric),
        (origin, run_pending, 77::numeric)
    ) AS entry(location_id, run_id, rain_mm)
    CROSS JOIN generate_series(start_at, end_at - interval '1 hour', interval '1 hour') AS times(forecast_time);
    INSERT INTO signalscout.hourly_weather (location_id, forecast_run_id, forecast_time)
    VALUES (origin, run_partial, hour_at), (grid, run_complete, hour_at);

    SELECT id INTO STRICT original_weather_id
    FROM signalscout.hourly_weather
    WHERE location_id = origin AND forecast_run_id = run_complete AND forecast_time = hour_at;
    INSERT INTO signalscout.hourly_weather (location_id, forecast_run_id, forecast_time, rain_mm, snowfall_cm)
    VALUES (origin, run_complete, hour_at, 0, NULL)
    ON CONFLICT (location_id, forecast_run_id, forecast_time) DO UPDATE
    SET rain_mm = excluded.rain_mm, snowfall_cm = excluded.snowfall_cm
    RETURNING id INTO upserted_weather_id;
    IF upserted_weather_id IS DISTINCT FROM original_weather_id THEN
        RAISE EXCEPTION 'Weather upsert changed the weather ID';
    END IF;

    IF (
        SELECT count(*) FROM signalscout.get_latest_hourly_forecast(origin, start_at, end_at)
        WHERE forecast_run_id = run_complete AND is_stale
    ) <> 4 OR EXISTS (
        SELECT FROM signalscout.get_latest_hourly_forecast(origin, start_at, end_at)
        WHERE forecast_run_id <> run_complete
    ) THEN
        RAISE EXCEPTION 'Latest weather used pending, failed, or incomplete forecast data';
    END IF;
    SELECT * INTO STRICT result
    FROM signalscout.get_latest_hourly_forecast(origin, hour_at, hour_at + interval '1 hour');
    IF result.forecast_run_id IS DISTINCT FROM run_partial OR result.is_stale IS DISTINCT FROM false
        OR result.rain_mm IS NOT NULL THEN
        RAISE EXCEPTION 'Latest covering weather failed to preserve missing values and freshness';
    END IF;

    BEGIN
        INSERT INTO signalscout.connectivity_predictions
            (hourly_weather_id, equipment_type, model_version, suitability_score, risk_level)
        VALUES (original_weather_id, 'starlink', 'sql-test-v1', 101, 'low');
        RAISE EXCEPTION 'An out-of-range suitability score was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    INSERT INTO signalscout.connectivity_predictions
        (hourly_weather_id, equipment_type, model_version, suitability_score, risk_level)
    SELECT id, 'starlink', 'sql-test-v1',
        CASE
            WHEN location_id = origin AND forecast_time = hour_at THEN 90
            WHEN location_id = origin AND forecast_time = hour_at + interval '1 hour' THEN 70
            WHEN location_id = origin THEN 20
            ELSE 76
        END,
        CASE WHEN location_id = origin AND forecast_time <> hour_at THEN 'elevated' ELSE 'low' END
    FROM signalscout.hourly_weather
    WHERE forecast_run_id = run_complete AND location_id IN (origin, other);

    SELECT * INTO STRICT result FROM signalscout.get_connectivity_forecast(origin, 'starlink', 'sql-test-v1', start_at, end_at)
    WHERE forecast_time = hour_at;
    IF result.suitability_score IS DISTINCT FROM 90 OR result.rain_mm IS DISTINCT FROM 0
        OR result.snowfall_cm IS NOT NULL OR result.forecast_run_id IS DISTINCT FROM run_complete
        OR result.is_stale IS DISTINCT FROM true OR result.data_status IS DISTINCT FROM 'stale' THEN
        RAISE EXCEPTION 'Connectivity forecast did not join the original weather and prediction';
    END IF;

    SELECT * INTO STRICT result
    FROM signalscout.get_ranked_locations(
        37.7749, -122.4194, 15, start_at, end_at, 9, 11, 'starlink', 'sql-test-v1', 500
    )
    WHERE location_id = origin;
    IF result.rank IS DISTINCT FROM 1 OR result.average_suitability IS DISTINCT FROM 80
        OR result.minimum_suitability IS DISTINCT FROM 70 OR result.elevated_risk_hours IS DISTINCT FROM 1
        OR result.scored_hours IS DISTINCT FROM 2 OR result.expected_hours IS DISTINCT FROM 2
        OR result.forecast_completeness IS DISTINCT FROM 1 THEN
        RAISE EXCEPTION 'Recommendation ranking did not select required Pacific hours: %', result;
    END IF;

    heatmap := signalscout.get_connectivity_heatmap(
        -122.42, 37.774, -122.419, 37.776, hour_at, 'starlink', 'sql-test-v1'
    );
    IF heatmap ->> 'type' IS DISTINCT FROM 'FeatureCollection' OR NOT EXISTS (
        SELECT FROM jsonb_array_elements(heatmap -> 'features') AS feature
        WHERE feature -> 'geometry' -> 'coordinates' = '[-122.4195,37.7751]'::jsonb
            AND feature -> 'properties' -> 'suitability_score' = 'null'::jsonb
            AND feature -> 'properties' ->> 'risk_level' = 'unknown'
    ) THEN
        RAISE EXCEPTION 'Heatmap failed to represent the grid geometry and unavailable prediction';
    END IF;

    BEGIN
        DELETE FROM signalscout.locations WHERE id = origin;
        RAISE EXCEPTION 'A location with forecast history could be deleted';
    EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN NULL;
    END;
    DELETE FROM signalscout.forecast_runs WHERE id = run_complete;
    IF EXISTS (SELECT FROM signalscout.hourly_weather WHERE forecast_run_id = run_complete)
        OR EXISTS (SELECT FROM signalscout.connectivity_predictions WHERE hourly_weather_id = original_weather_id) THEN
        RAISE EXCEPTION 'Deleting a forecast run did not remove its dependent weather and predictions';
    END IF;
END;
$test$;

DO $test$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated NOLOGIN;
    END IF;
    IF EXISTS (
        SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'signalscout' AND c.relkind = 'r' AND NOT c.relrowsecurity
    ) OR has_schema_privilege('anon', 'signalscout', 'USAGE')
        OR has_schema_privilege('authenticated', 'signalscout', 'USAGE')
        OR has_function_privilege(
            'anon', 'signalscout.find_locations_within_radius(double precision,double precision,double precision,text,integer,integer)', 'EXECUTE'
        ) OR has_table_privilege('authenticated', 'signalscout.locations', 'SELECT')
        OR has_table_privilege('signalscout_runtime', 'signalscout.forecast_runs', 'DELETE') THEN
        RAISE EXCEPTION 'RLS or role privileges do not match the access contract';
    END IF;
END;
$test$;

SET LOCAL ROLE signalscout_runtime;
SELECT count(*) FROM signalscout.find_locations_within_radius(37.7749, -122.4194, 50, 'destination');
RESET ROLE;

SET LOCAL ROLE anon;
DO $test$
BEGIN
    BEGIN
        PERFORM count(*) FROM signalscout.locations;
        RAISE EXCEPTION 'Anonymous table access was allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM signalscout.find_locations_within_radius(37.7749, -122.4194, 50);
        RAISE EXCEPTION 'Anonymous function execution was allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END;
$test$;
RESET ROLE;

ROLLBACK;
