CREATE INDEX locations_coordinates_gist
    ON signalscout.locations USING gist (coordinates);

CREATE UNIQUE INDEX locations_grid_coordinates_key
    ON signalscout.locations (coordinates)
    WHERE location_type = 'grid_point';

DO $migration$
DECLARE
    postgis_schema name;
BEGIN
    SELECT n.nspname INTO STRICT postgis_schema
    FROM pg_catalog.pg_extension AS e
    JOIN pg_catalog.pg_namespace AS n ON n.oid = e.extnamespace
    WHERE e.extname = 'postgis';

    -- GeoJSON requests use a longitude/latitude rectangle over point geometry.
    EXECUTE format(
        'CREATE INDEX locations_active_grid_bounds_gist ON signalscout.locations
         USING gist ((coordinates::%I.geometry)) WHERE is_active AND location_type = %L',
        postgis_schema, 'grid_point'
    );
END
$migration$;

CREATE INDEX forecast_runs_completed_latest_idx
    ON signalscout.forecast_runs (fetched_at DESC, id DESC)
    INCLUDE (forecast_start, forecast_end, expires_at)
    WHERE status = 'completed';

CREATE INDEX forecast_runs_expires_at_idx ON signalscout.forecast_runs (expires_at);

-- The weather uniqueness index already starts with location_id, and
-- the prediction uniqueness index already starts with hourly_weather_id.
CREATE INDEX hourly_weather_run_time_idx
    ON signalscout.hourly_weather (forecast_run_id, forecast_time);

CREATE INDEX hourly_weather_forecast_time_idx
    ON signalscout.hourly_weather (forecast_time);
