-- PostGIS may already be installed in a different schema.
DO $migration$
DECLARE
    postgis_schema name;
BEGIN
    SELECT n.nspname INTO STRICT postgis_schema
    FROM pg_catalog.pg_extension AS e
    JOIN pg_catalog.pg_namespace AS n ON n.oid = e.extnamespace
    WHERE e.extname = 'postgis';

    EXECUTE format($table$
        CREATE TABLE signalscout.locations (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            name text,
            location_type text NOT NULL CHECK (location_type IN ('destination', 'grid_point')),
            coordinates %1$I.geography(Point, 4326) NOT NULL,
            elevation_m numeric CHECK (elevation_m > '-Infinity'::numeric AND elevation_m < 'Infinity'::numeric),
            source text NOT NULL CHECK (btrim(source) <> ''),
            source_id text CHECK (btrim(source_id) <> ''),
            source_url text,
            metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
            is_active boolean NOT NULL DEFAULT true,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT locations_source_record_key UNIQUE (source, source_id),
            CONSTRAINT locations_coordinate_range CHECK (
                NOT %1$I.ST_IsEmpty(coordinates::%1$I.geometry)
                AND %1$I.ST_X(coordinates::%1$I.geometry) BETWEEN -180 AND 180
                AND %1$I.ST_Y(coordinates::%1$I.geometry) BETWEEN -90 AND 90
            )
        )
    $table$, postgis_schema);
END
$migration$;

CREATE TABLE signalscout.forecast_runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    provider text NOT NULL DEFAULT 'open-meteo' CHECK (btrim(provider) <> ''),
    weather_model text CHECK (btrim(weather_model) <> ''),
    fetched_at timestamptz NOT NULL DEFAULT now() CHECK (isfinite(fetched_at)),
    forecast_start timestamptz NOT NULL,
    forecast_end timestamptz NOT NULL,
    expires_at timestamptz NOT NULL CHECK (isfinite(expires_at) AND expires_at >= fetched_at),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'failed')),
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
    CONSTRAINT forecast_runs_hourly_bounds CHECK (
        isfinite(forecast_start) AND isfinite(forecast_end)
        AND forecast_start = date_trunc('hour', forecast_start, 'UTC')
        AND forecast_end = date_trunc('hour', forecast_end, 'UTC')
        AND forecast_end > forecast_start
    )
);

CREATE TABLE signalscout.hourly_weather (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    location_id uuid NOT NULL REFERENCES signalscout.locations(id) ON DELETE RESTRICT,
    forecast_run_id uuid NOT NULL REFERENCES signalscout.forecast_runs(id) ON DELETE CASCADE,
    forecast_time timestamptz NOT NULL CHECK (
        isfinite(forecast_time) AND forecast_time = date_trunc('hour', forecast_time, 'UTC')
    ),
    temperature_c numeric CHECK (temperature_c > '-Infinity'::numeric AND temperature_c < 'Infinity'::numeric),
    relative_humidity_pct numeric CHECK (relative_humidity_pct BETWEEN 0 AND 100),
    precipitation_mm numeric CHECK (precipitation_mm >= 0 AND precipitation_mm < 'Infinity'::numeric),
    rain_mm numeric CHECK (rain_mm >= 0 AND rain_mm < 'Infinity'::numeric),
    showers_mm numeric CHECK (showers_mm >= 0 AND showers_mm < 'Infinity'::numeric),
    snowfall_cm numeric CHECK (snowfall_cm >= 0 AND snowfall_cm < 'Infinity'::numeric),
    precipitation_probability_pct numeric CHECK (precipitation_probability_pct BETWEEN 0 AND 100),
    cloud_cover_pct numeric CHECK (cloud_cover_pct BETWEEN 0 AND 100),
    wind_speed_kmh numeric CHECK (wind_speed_kmh >= 0 AND wind_speed_kmh < 'Infinity'::numeric),
    cape_j_per_kg numeric CHECK (cape_j_per_kg >= 0 AND cape_j_per_kg < 'Infinity'::numeric),
    freezing_level_height_m numeric CHECK (
        freezing_level_height_m > '-Infinity'::numeric AND freezing_level_height_m < 'Infinity'::numeric
    ),
    weather_code integer CHECK (weather_code >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT hourly_weather_location_run_time_key UNIQUE (location_id, forecast_run_id, forecast_time)
);

CREATE TABLE signalscout.connectivity_predictions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hourly_weather_id uuid NOT NULL REFERENCES signalscout.hourly_weather(id) ON DELETE CASCADE,
    equipment_type text NOT NULL CHECK (equipment_type ~ '^[a-z][a-z0-9_-]{0,31}$'),
    model_version text NOT NULL CHECK (length(btrim(model_version)) BETWEEN 1 AND 64),
    suitability_score numeric CHECK (suitability_score BETWEEN 0 AND 100),
    risk_level text NOT NULL DEFAULT 'unknown' CHECK (risk_level IN ('low', 'moderate', 'elevated', 'high', 'unknown')),
    estimated_attenuation_db numeric CHECK (
        estimated_attenuation_db >= 0 AND estimated_attenuation_db < 'Infinity'::numeric
    ),
    sky_obstruction_score numeric CHECK (sky_obstruction_score BETWEEN 0 AND 100),
    risk_factors jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(risk_factors) = 'object'),
    explanation text,
    generated_at timestamptz NOT NULL DEFAULT now() CHECK (isfinite(generated_at)),
    CONSTRAINT connectivity_predictions_weather_equipment_model_key
        UNIQUE (hourly_weather_id, equipment_type, model_version)
);
