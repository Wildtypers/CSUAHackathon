DO $migration$
DECLARE
    postgis_schema name;
BEGIN
    SELECT n.nspname INTO STRICT postgis_schema
    FROM pg_catalog.pg_extension AS e
    JOIN pg_catalog.pg_namespace AS n ON n.oid = e.extnamespace
    WHERE e.extname = 'postgis';

    -- Resolve spatial types and operators against the installed extension.
    -- Each spatial function captures this path; application objects are qualified.
    PERFORM set_config('search_path', format('pg_catalog, %I, pg_temp', postgis_schema), true);

    CREATE FUNCTION signalscout.set_location_updated_at()
    RETURNS trigger
    LANGUAGE plpgsql SECURITY INVOKER
    SET search_path = pg_catalog, pg_temp
    AS $function$
    BEGIN
        NEW.updated_at := statement_timestamp();
        RETURN NEW;
    END
    $function$;

    CREATE TRIGGER locations_set_updated_at
        BEFORE UPDATE ON signalscout.locations
        FOR EACH ROW EXECUTE FUNCTION signalscout.set_location_updated_at();

    CREATE FUNCTION signalscout.make_location_point(
        p_latitude double precision,
        p_longitude double precision
    )
    RETURNS geography
    LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER
    SET search_path FROM CURRENT
    AS $function$
    BEGIN
        IF p_latitude IS NULL OR NOT (p_latitude BETWEEN -90 AND 90)
            OR p_longitude IS NULL OR NOT (p_longitude BETWEEN -180 AND 180) THEN
            RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid latitude or longitude';
        END IF;
        RETURN ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)::geography;
    END
    $function$;

    CREATE FUNCTION signalscout.check_page(p_limit integer, p_offset integer, p_max_limit integer)
    RETURNS void
    LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER
    SET search_path = pg_catalog, pg_temp
    AS $function$
    BEGIN
        IF p_limit IS NULL OR NOT (p_limit BETWEEN 1 AND p_max_limit)
            OR p_offset IS NULL OR p_offset < 0 THEN
            RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid result limit or offset';
        END IF;
    END
    $function$;

    CREATE FUNCTION signalscout.list_active_locations(
        p_result_limit integer DEFAULT 500,
        p_result_offset integer DEFAULT 0
    )
    RETURNS TABLE (
        location_id uuid, name text, latitude double precision, longitude double precision,
        location_type text, source text, source_id text, source_url text, metadata jsonb
    )
    LANGUAGE plpgsql STABLE SECURITY INVOKER
    SET search_path FROM CURRENT
    AS $function$
    BEGIN
        PERFORM signalscout.check_page(p_result_limit, p_result_offset, 500);
        RETURN QUERY
        SELECT l.id, l.name, ST_Y(l.coordinates::geometry), ST_X(l.coordinates::geometry),
               l.location_type, l.source, l.source_id, l.source_url, l.metadata
        FROM signalscout.locations AS l
        WHERE l.is_active
        ORDER BY l.id
        LIMIT p_result_limit OFFSET p_result_offset;
    END
    $function$;

    CREATE FUNCTION signalscout.locations_in_radius(
        p_latitude double precision,
        p_longitude double precision,
        p_radius_miles double precision,
        p_location_type text
    )
    RETURNS TABLE (
        location_id uuid, name text, latitude double precision, longitude double precision,
        location_type text, distance_miles double precision
    )
    LANGUAGE plpgsql STABLE SECURITY INVOKER
    SET search_path FROM CURRENT
    AS $function$
    DECLARE
        origin geography := signalscout.make_location_point(p_latitude, p_longitude);
        meters_per_mile constant double precision := 1609.344;
    BEGIN
        IF p_radius_miles IS NULL OR NOT (p_radius_miles > 0 AND p_radius_miles <= 50) THEN
            RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Radius must be greater than 0 and at most 50 miles';
        END IF;
        IF p_location_type IS NOT NULL AND p_location_type NOT IN ('destination', 'grid_point') THEN
            RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid location type';
        END IF;

        RETURN QUERY
        SELECT l.id, l.name, ST_Y(l.coordinates::geometry), ST_X(l.coordinates::geometry),
               l.location_type, ST_Distance(origin, l.coordinates, true) / meters_per_mile
        FROM signalscout.locations AS l
        WHERE l.is_active
          AND (p_location_type IS NULL OR l.location_type = p_location_type)
          AND ST_DWithin(l.coordinates, origin, p_radius_miles * meters_per_mile, true);
    END
    $function$;

    CREATE FUNCTION signalscout.find_locations_within_radius(
        p_latitude double precision,
        p_longitude double precision,
        p_radius_miles double precision,
        p_location_type text DEFAULT NULL,
        p_result_limit integer DEFAULT 100,
        p_result_offset integer DEFAULT 0
    )
    RETURNS TABLE (
        location_id uuid, name text, latitude double precision, longitude double precision,
        location_type text, distance_miles double precision
    )
    LANGUAGE plpgsql STABLE SECURITY INVOKER
    SET search_path = pg_catalog, pg_temp
    AS $function$
    BEGIN
        PERFORM signalscout.check_page(p_result_limit, p_result_offset, 500);
        RETURN QUERY
        SELECT candidate.*
        FROM signalscout.locations_in_radius(p_latitude, p_longitude, p_radius_miles, p_location_type) AS candidate
        ORDER BY candidate.distance_miles, candidate.location_id
        LIMIT p_result_limit OFFSET p_result_offset;
    END
    $function$;

    CREATE FUNCTION signalscout.find_nearest_grid_point(
        p_latitude double precision,
        p_longitude double precision,
        p_max_distance_miles double precision DEFAULT 50
    )
    RETURNS TABLE (
        location_id uuid, name text, latitude double precision, longitude double precision,
        location_type text, distance_miles double precision, grid_resolution_km numeric
    )
    LANGUAGE sql STABLE SECURITY INVOKER
    SET search_path = pg_catalog, pg_temp
    AS $function$
        SELECT nearest.*,
               CASE WHEN jsonb_typeof(l.metadata->'resolution_km') = 'number'
                    THEN (l.metadata->>'resolution_km')::numeric END
        FROM signalscout.find_locations_within_radius(p_latitude, p_longitude, p_max_distance_miles, 'grid_point', 1)
             AS nearest
        JOIN signalscout.locations AS l ON l.id = nearest.location_id
    $function$;

    CREATE FUNCTION signalscout.check_forecast_range(p_start_time timestamptz, p_end_time timestamptz)
    RETURNS void
    LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER
    SET search_path = pg_catalog, pg_temp
    AS $function$
    BEGIN
        IF p_start_time IS NULL OR p_end_time IS NULL OR NOT isfinite(p_start_time) OR NOT isfinite(p_end_time)
            OR p_start_time <> date_trunc('hour', p_start_time, 'UTC')
            OR p_end_time <> date_trunc('hour', p_end_time, 'UTC')
            OR p_end_time <= p_start_time OR p_end_time - p_start_time > interval '72 hours' THEN
            RAISE EXCEPTION USING ERRCODE = '22023',
                MESSAGE = 'Forecast bounds must be UTC-hour aligned and span 1 to 72 hours';
        END IF;
    END
    $function$;

    CREATE FUNCTION signalscout.check_model(p_equipment_type text, p_model_version text)
    RETURNS void
    LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER
    SET search_path = pg_catalog, pg_temp
    AS $function$
    BEGIN
        IF p_equipment_type IS NULL OR p_equipment_type !~ '^[a-z][a-z0-9_-]{0,31}$'
            OR p_model_version IS NULL OR NOT (length(btrim(p_model_version)) BETWEEN 1 AND 64) THEN
            RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid equipment type or model version';
        END IF;
    END
    $function$;

    CREATE FUNCTION signalscout.latest_location_run(
        p_location_id uuid,
        p_start_time timestamptz,
        p_end_time timestamptz
    )
    RETURNS uuid
    LANGUAGE sql STABLE SECURITY INVOKER
    SET search_path = pg_catalog, pg_temp
    AS $function$
        SELECT r.id
        FROM signalscout.forecast_runs AS r
        WHERE r.status = 'completed'
          AND r.forecast_start <= p_start_time AND r.forecast_end >= p_end_time
          AND (
              SELECT count(*)
              FROM signalscout.hourly_weather AS w
              WHERE w.location_id = p_location_id AND w.forecast_run_id = r.id
                AND w.forecast_time >= p_start_time AND w.forecast_time < p_end_time
          ) = extract(epoch FROM p_end_time - p_start_time) / 3600
        ORDER BY r.fetched_at DESC, r.id DESC
        LIMIT 1
    $function$;

    CREATE FUNCTION signalscout.get_latest_hourly_forecast(
        p_location_id uuid,
        p_start_time timestamptz,
        p_end_time timestamptz
    )
    RETURNS TABLE (
        hourly_weather_id uuid, location_id uuid, forecast_run_id uuid, forecast_time timestamptz,
        temperature_c numeric, relative_humidity_pct numeric, precipitation_mm numeric, rain_mm numeric,
        showers_mm numeric, snowfall_cm numeric, precipitation_probability_pct numeric, cloud_cover_pct numeric,
        wind_speed_kmh numeric, cape_j_per_kg numeric, freezing_level_height_m numeric, weather_code integer,
        created_at timestamptz, provider text, weather_model text, fetched_at timestamptz, expires_at timestamptz,
        is_stale boolean
    )
    LANGUAGE plpgsql STABLE SECURITY INVOKER
    SET search_path = pg_catalog, pg_temp
    AS $function$
    DECLARE
        run_id uuid;
    BEGIN
        PERFORM signalscout.check_forecast_range(p_start_time, p_end_time);
        IF p_location_id IS NULL THEN
            RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Location ID is required';
        END IF;
        run_id := signalscout.latest_location_run(p_location_id, p_start_time, p_end_time);

        RETURN QUERY
        SELECT w.id, w.location_id, w.forecast_run_id, w.forecast_time, w.temperature_c,
               w.relative_humidity_pct, w.precipitation_mm, w.rain_mm, w.showers_mm, w.snowfall_cm,
               w.precipitation_probability_pct, w.cloud_cover_pct, w.wind_speed_kmh, w.cape_j_per_kg,
               w.freezing_level_height_m, w.weather_code, w.created_at, r.provider, r.weather_model,
               r.fetched_at, r.expires_at, r.expires_at <= now()
        FROM signalscout.hourly_weather AS w
        JOIN signalscout.forecast_runs AS r ON r.id = w.forecast_run_id
        WHERE w.location_id = p_location_id AND w.forecast_run_id = run_id
          AND w.forecast_time >= p_start_time AND w.forecast_time < p_end_time
        ORDER BY w.forecast_time;
    END
    $function$;

    CREATE FUNCTION signalscout.get_connectivity_forecast(
        p_location_id uuid,
        p_equipment_type text,
        p_model_version text,
        p_start_time timestamptz,
        p_end_time timestamptz
    )
    RETURNS TABLE (
        hourly_weather_id uuid, location_id uuid, forecast_run_id uuid, forecast_time timestamptz,
        temperature_c numeric, relative_humidity_pct numeric, precipitation_mm numeric, rain_mm numeric,
        showers_mm numeric, snowfall_cm numeric, precipitation_probability_pct numeric, cloud_cover_pct numeric,
        wind_speed_kmh numeric, cape_j_per_kg numeric, freezing_level_height_m numeric, weather_code integer,
        created_at timestamptz, provider text, weather_model text, fetched_at timestamptz, expires_at timestamptz,
        is_stale boolean, equipment_type text, model_version text,
        suitability_score numeric, risk_level text, estimated_attenuation_db numeric, sky_obstruction_score numeric,
        risk_factors jsonb, explanation text, generated_at timestamptz, data_status text
    )
    LANGUAGE plpgsql STABLE SECURITY INVOKER
    SET search_path = pg_catalog, pg_temp
    AS $function$
    BEGIN
        PERFORM signalscout.check_model(p_equipment_type, p_model_version);
        RETURN QUERY
        SELECT w.*, p_equipment_type, p_model_version, p.suitability_score, coalesce(p.risk_level, 'unknown'),
               p.estimated_attenuation_db, p.sky_obstruction_score, p.risk_factors, p.explanation, p.generated_at,
               CASE WHEN p.suitability_score IS NULL THEN 'unavailable'
                    WHEN w.is_stale THEN 'stale' ELSE 'available' END
        FROM signalscout.get_latest_hourly_forecast(p_location_id, p_start_time, p_end_time) AS w
        LEFT JOIN signalscout.connectivity_predictions AS p ON p.hourly_weather_id = w.hourly_weather_id
            AND p.equipment_type = p_equipment_type AND p.model_version = p_model_version
        ORDER BY w.forecast_time;
    END
    $function$;

    CREATE FUNCTION signalscout.get_connectivity_heatmap(
        p_west double precision,
        p_south double precision,
        p_east double precision,
        p_north double precision,
        p_forecast_time timestamptz,
        p_equipment_type text,
        p_model_version text,
        p_result_limit integer DEFAULT 2000
    )
    RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY INVOKER
    SET search_path FROM CURRENT
    AS $function$
    DECLARE
        result jsonb;
    BEGIN
        IF p_west IS NULL OR p_east IS NULL OR p_south IS NULL OR p_north IS NULL
            OR NOT (p_west BETWEEN -180 AND 180 AND p_east BETWEEN -180 AND 180 AND p_west < p_east
                AND p_south BETWEEN -90 AND 90 AND p_north BETWEEN -90 AND 90 AND p_south < p_north) THEN
            RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid geographic bounding box';
        END IF;
        IF p_forecast_time IS NULL OR NOT isfinite(p_forecast_time)
            OR p_forecast_time <> date_trunc('hour', p_forecast_time, 'UTC') THEN
            RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Forecast time must be aligned to a UTC hour';
        END IF;
        PERFORM signalscout.check_model(p_equipment_type, p_model_version);
        PERFORM signalscout.check_page(p_result_limit, 0, 5000);

        WITH filtered_grid AS MATERIALIZED (
            SELECT l.id, l.coordinates, l.metadata
            FROM signalscout.locations AS l
            WHERE l.is_active AND l.location_type = 'grid_point'
              AND l.coordinates::geometry && ST_MakeEnvelope(p_west, p_south, p_east, p_north, 4326)
            ORDER BY l.id
            LIMIT p_result_limit + 1
        ), visible_grid AS (
            SELECT * FROM filtered_grid AS g ORDER BY g.id LIMIT p_result_limit
        ), selected_run AS (
            -- Reuse one weather run for this entire regional snapshot.
            SELECT r.id, r.provider, r.weather_model, r.fetched_at, r.expires_at
            FROM signalscout.forecast_runs AS r
            WHERE r.status = 'completed' AND r.forecast_start <= p_forecast_time AND r.forecast_end > p_forecast_time
              AND EXISTS (
                  SELECT 1
                  FROM signalscout.hourly_weather AS w
                  JOIN visible_grid AS g ON g.id = w.location_id
                  WHERE w.forecast_run_id = r.id AND w.forecast_time = p_forecast_time
              )
            ORDER BY r.fetched_at DESC, r.id DESC
            LIMIT 1
        )
        SELECT jsonb_build_object(
            'type', 'FeatureCollection',
            'truncated', (SELECT count(*) > p_result_limit FROM filtered_grid),
            'features', coalesce(jsonb_agg(jsonb_build_object(
                'type', 'Feature',
                'id', g.id,
                'geometry', ST_AsGeoJSON(g.coordinates::geometry, 9, 0)::jsonb,
                'properties', jsonb_build_object(
                    'location_id', g.id, 'grid_resolution_km', g.metadata->'resolution_km',
                    'forecast_time', p_forecast_time, 'forecast_run_id', w.forecast_run_id, 'provider', r.provider,
                    'weather_model', r.weather_model, 'fetched_at', r.fetched_at, 'expires_at', r.expires_at,
                    'is_stale', r.expires_at <= now(), 'equipment_type', p_equipment_type,
                    'model_version', p_model_version, 'suitability_score', p.suitability_score,
                    'risk_level', coalesce(p.risk_level, 'unknown'),
                    'data_status', CASE WHEN p.suitability_score IS NULL THEN 'unavailable'
                                        WHEN r.expires_at <= now() THEN 'stale' ELSE 'available' END
                )
            ) ORDER BY g.id), '[]'::jsonb)
        ) INTO result
        FROM visible_grid AS g
        LEFT JOIN signalscout.hourly_weather AS w
            ON w.location_id = g.id AND w.forecast_run_id = (SELECT id FROM selected_run)
            AND w.forecast_time = p_forecast_time
        LEFT JOIN selected_run AS r ON r.id = w.forecast_run_id
        LEFT JOIN signalscout.connectivity_predictions AS p ON p.hourly_weather_id = w.id
            AND p.equipment_type = p_equipment_type AND p.model_version = p_model_version;

        RETURN result;
    END
    $function$;

    CREATE FUNCTION signalscout.get_ranked_locations(
        p_origin_latitude double precision,
        p_origin_longitude double precision,
        p_radius_miles double precision,
        p_start_time timestamptz,
        p_end_time timestamptz,
        p_required_start_hour integer,
        p_required_end_hour integer,
        p_equipment_type text,
        p_model_version text,
        p_result_limit integer DEFAULT 100,
        p_result_offset integer DEFAULT 0
    )
    RETURNS TABLE (
        location_id uuid, name text, latitude double precision, longitude double precision,
        distance_miles double precision, average_suitability numeric, minimum_suitability numeric,
        elevated_risk_hours integer, expected_hours integer, scored_hours integer,
        forecast_completeness numeric, rank bigint, forecast_run_id uuid, is_stale boolean
    )
    LANGUAGE plpgsql STABLE SECURITY INVOKER
    SET search_path = pg_catalog, pg_temp
    AS $function$
    BEGIN
        PERFORM signalscout.check_forecast_range(p_start_time, p_end_time);
        PERFORM signalscout.check_model(p_equipment_type, p_model_version);
        PERFORM signalscout.check_page(p_result_limit, p_result_offset, 500);
        IF p_required_start_hour IS NULL OR p_required_end_hour IS NULL
            OR NOT (p_required_start_hour BETWEEN 0 AND 23) OR NOT (p_required_end_hour BETWEEN 0 AND 24)
            OR p_required_start_hour = p_required_end_hour THEN
            RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid required start or end hour';
        END IF;

        RETURN QUERY
        WITH candidates AS MATERIALIZED (
            SELECT candidate.*, signalscout.latest_location_run(candidate.location_id, p_start_time, p_end_time) AS run_id
            FROM signalscout.locations_in_radius(p_origin_latitude, p_origin_longitude, p_radius_miles, 'destination')
                 AS candidate
        ), time_slots AS (
            SELECT slot.forecast_time, extract(hour FROM slot.forecast_time AT TIME ZONE 'America/Los_Angeles') AS local_hour
            FROM generate_series(p_start_time, p_end_time - interval '1 hour', interval '1 hour') AS slot(forecast_time)
        ), required AS (
            SELECT t.forecast_time FROM time_slots AS t
            WHERE CASE WHEN p_required_start_hour < p_required_end_hour
                       THEN t.local_hour >= p_required_start_hour AND t.local_hour < p_required_end_hour
                       ELSE t.local_hour >= p_required_start_hour OR t.local_hour < p_required_end_hour END
        ), statistics AS (
            SELECT c.location_id, c.name, c.latitude, c.longitude, c.distance_miles, c.run_id,
                   avg(p.suitability_score) AS average_score, min(p.suitability_score) AS minimum_score,
                   count(*) FILTER (WHERE p.risk_level IN ('elevated', 'high'))::integer AS risk_hours,
                   count(q.forecast_time)::integer AS total_hours,
                   count(p.suitability_score)::integer AS valid_hours
            FROM candidates AS c
            LEFT JOIN required AS q ON true
            LEFT JOIN signalscout.hourly_weather AS w
                ON w.location_id = c.location_id AND w.forecast_run_id = c.run_id AND w.forecast_time = q.forecast_time
            LEFT JOIN signalscout.connectivity_predictions AS p ON p.hourly_weather_id = w.id
                AND p.equipment_type = p_equipment_type AND p.model_version = p_model_version
            GROUP BY c.location_id, c.name, c.latitude, c.longitude, c.distance_miles, c.run_id
        ), ranked AS (
            SELECT s.*, row_number() OVER (
                ORDER BY s.valid_hours DESC, s.average_score DESC NULLS LAST, s.minimum_score DESC NULLS LAST,
                         s.risk_hours, s.distance_miles, s.location_id
            ) AS position
            FROM statistics AS s
        )
        SELECT s.location_id, s.name, s.latitude, s.longitude, s.distance_miles,
               round(s.average_score, 2), s.minimum_score, s.risk_hours, s.total_hours, s.valid_hours,
               coalesce(round(s.valid_hours::numeric / nullif(s.total_hours, 0), 4), 0),
               CASE WHEN s.valid_hours > 0 THEN s.position END, s.run_id, r.expires_at <= now()
        FROM ranked AS s
        LEFT JOIN signalscout.forecast_runs AS r ON r.id = s.run_id
        ORDER BY s.position
        LIMIT p_result_limit OFFSET p_result_offset;
    END
    $function$;
END
$migration$;
