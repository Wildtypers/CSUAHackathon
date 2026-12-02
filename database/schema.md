# SignalScout PostgreSQL schema

All application tables and query functions live in the private `signalscout` schema. The files in [supabase/migrations](../supabase/migrations/) define the executable schema. PostGIS may live in its own `signalscout_geo` schema or in the schema where it was already installed.

## Relationships

```mermaid
erDiagram
    LOCATIONS ||--o{ HOURLY_WEATHER : "has forecasts"
    FORECAST_RUNS ||--o{ HOURLY_WEATHER : "contains"
    HOURLY_WEATHER ||--o{ CONNECTIVITY_PREDICTIONS : "is input to"

    LOCATIONS {
        uuid id PK
        text location_type
        geography coordinates
    }
    FORECAST_RUNS {
        uuid id PK
        timestamptz fetched_at
        timestamptz forecast_start
        timestamptz forecast_end
        text status
    }
    HOURLY_WEATHER {
        uuid id PK
        uuid location_id FK
        uuid forecast_run_id FK
        timestamptz forecast_time
    }
    CONNECTIVITY_PREDICTIONS {
        uuid id PK
        uuid hourly_weather_id FK
        text equipment_type
        text model_version
        numeric suitability_score
    }
```

| Parent → child | Deletion behavior |
| --- | --- |
| `locations` → `hourly_weather` | Restricted while weather references the location. Set `is_active = false` to retire a sample without losing history. |
| `forecast_runs` → `hourly_weather` | Cascades when an administrator deliberately removes a run. |
| `hourly_weather` → `connectivity_predictions` | Cascades because predictions retain the exact weather row as their provenance. |

## locations

| Column | Type | Meaning or constraint |
| --- | --- | --- |
| `id` | UUID | Primary key, defaults to `gen_random_uuid()` |
| `name` | text, nullable | Display name. Grid points can be unnamed. |
| `location_type` | text | `destination` or `grid_point` |
| `coordinates` | geography(Point, 4326) | WGS 84 point, required and nonempty. Longitude comes first inside PostGIS and GeoJSON. |
| `elevation_m` | numeric, nullable | Elevation in meters when known |
| `source` | text | Required source identifier |
| `source_id` | text, nullable | Unique with `source` when present |
| `source_url` | text, nullable | Record or dataset provenance |
| `metadata` | JSONB | Object, defaults to `{}`. Grid rows record nominal `resolution_km`. |
| `is_active` | boolean | Defaults to true |
| `created_at` | timestamptz | Creation instant |
| `updated_at` | timestamptz | Maintained by the update trigger |

The geography GiST index supports radius and nearest searches. A partial GiST expression index over point geometry supports the active-grid bounding-box query. A partial unique index on grid coordinates prevents duplicate grid samples across source IDs. Use `make_location_point(latitude, longitude)` to validate raw input before PostGIS constructs its geography.

## forecast_runs

| Column | Type | Meaning or constraint |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `provider` | text | Required provider, defaults to `open-meteo` |
| `weather_model` | text, nullable | Provider-supplied model name when known |
| `fetched_at` | timestamptz | Application acquisition time |
| `forecast_start` | timestamptz | First valid hour, inclusive |
| `forecast_end` | timestamptz | Exclusive end, strictly later than start |
| `expires_at` | timestamptz | Cache expiry, at or after fetch time |
| `status` | text | `pending`, `completed` or `failed`. Defaults to `pending`. |
| `metadata` | JSONB | Acquisition or failure details, stored as an object |

Forecast bounds are finite UTC hour instants. The partial completed-run index orders by fetch time and ID. An expiry index serves explicit retention queries.

## hourly_weather

| Column | Type | Meaning or constraint |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `location_id` | UUID | Required FK to `locations.id` |
| `forecast_run_id` | UUID | Required FK to `forecast_runs.id` |
| `forecast_time` | timestamptz | Finite, UTC hour-aligned forecast valid time |
| `temperature_c` | numeric, nullable | Degrees Celsius |
| `relative_humidity_pct` | numeric, nullable | Percent, 0–100 |
| `precipitation_mm` | numeric, nullable | Hourly precipitation in millimeters |
| `rain_mm` | numeric, nullable | Hourly rain in millimeters |
| `showers_mm` | numeric, nullable | Hourly showers in millimeters |
| `snowfall_cm` | numeric, nullable | Hourly snowfall in centimeters |
| `precipitation_probability_pct` | numeric, nullable | Percent, 0–100 |
| `cloud_cover_pct` | numeric, nullable | Percent, 0–100 |
| `wind_speed_kmh` | numeric, nullable | Kilometers per hour |
| `cape_j_per_kg` | numeric, nullable | Convective available potential energy in J/kg |
| `freezing_level_height_m` | numeric, nullable | Freezing level height in meters |
| `weather_code` | integer, nullable | Nonnegative weather code from the provider |
| `created_at` | timestamptz | Row creation instant |

The unique key `(location_id, forecast_run_id, forecast_time)` anchors batch upserts and location queries. Separate indexes cover `(forecast_run_id, forecast_time)` and `forecast_time`. Accumulation, wind, and CAPE values are nonnegative. Missing measurements remain null. The write repository validates the timestamps against the pending run's bounds and commits the weather upsert with the run's completion.

## connectivity_predictions

| Column | Type | Meaning or constraint |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `hourly_weather_id` | UUID | Required FK to `hourly_weather.id` |
| `equipment_type` | text | Lowercase identifier starting with a letter, up to 32 characters |
| `model_version` | text | Nonblank version identifier, up to 64 characters after trimming |
| `suitability_score` | numeric, nullable | Environmental suitability, 0–100 |
| `risk_level` | text | `low`, `moderate`, `elevated`, `high`, or `unknown` |
| `estimated_attenuation_db` | numeric, nullable | Nonnegative estimated attenuation in dB |
| `sky_obstruction_score` | numeric, nullable | 0–100 when assessed |
| `risk_factors` | JSONB | Object, defaults to `{}` |
| `explanation` | text, nullable | Interpretation of the model output |
| `generated_at` | timestamptz | Generation instant |

The unique key `(hourly_weather_id, equipment_type, model_version)` enables upserts and indexes the weather FK. The schema accepts future equipment identifiers. Scores reflect environmental suitability as estimated by the named model.

## Query contracts

Read functions use invoker permissions and bounded result sets. Radius and nearest-grid results show straight-line distance. Daily required hours in ranking use Pacific time, while stored forecast times are timezone-aware UTC instants. Range queries accept UTC-hour-aligned, half-open bounds with a maximum span of 72 hours.

| Function | Behavior |
| --- | --- |
| `find_locations_within_radius` | Active points within at most 50 miles, optionally filtered by type. Returns coordinates and distance, with limit and offset. |
| `find_nearest_grid_point` | Closest active sample within the specified distance, with the sample coordinate, distance and nominal resolution. |
| `get_latest_hourly_forecast` | All hours from the newest completed run with every requested hour for the location. Returns no rows when a single run cannot cover it. Expired runs remain readable with `is_stale`. |
| `get_connectivity_forecast` | Joins the selected weather run to the requested model and equipment. Returns weather even when the prediction is unavailable, with `data_status` describing prediction availability and freshness. |
| `get_connectivity_heatmap` | Bounded GeoJSON FeatureCollection of active grid samples. Picks one recent completed run for the visible set and returns unavailable states for samples without the necessary data. The `truncated` field flags a clipped result. |
| `get_ranked_locations` | Ranks destinations by scored-hour coverage, average and minimum suitability during required hours, fewer elevated or high-risk hours, and shorter distance. Reports the selected run, freshness, and completeness from 0 to 1. Candidates without scores return a null rank. |

```sql
SELECT *
FROM signalscout.find_locations_within_radius(37.7749, -122.4194, 25, 'destination', 50, 0);

SELECT location_id, distance_miles, grid_resolution_km
FROM signalscout.find_nearest_grid_point(37.8044, -122.2712, 10);

WITH bounds AS (
    SELECT date_trunc('hour', now(), 'UTC') AS start_at
)
SELECT result.*
FROM bounds,
LATERAL signalscout.get_ranked_locations(
    37.7749, -122.4194, 25,
    bounds.start_at, bounds.start_at + interval '24 hours',
    9, 17, 'starlink', 'v1'
) AS result;
```

See the [setup guide](./README.md) for runtime grants, deployment, and retention.
