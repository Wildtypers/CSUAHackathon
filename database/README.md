# SignalScout database

SignalScout stores Bay Area destinations and forecast grid points in PostgreSQL with PostGIS. A forecast run records one acquisition batch, hourly weather belongs to that run, and versioned connectivity predictions reference the weather used to generate them. FastAPI owns the server-side connection pool. [Schema, relationships, and queries](./schema.md)

`supabase/migrations/` is the schema history. The initial migration enables PostGIS in `signalscout_geo` when it is absent. The migrations use the installed extension namespace when PostGIS already exists elsewhere. `supabase/seed.sql` loads only sourced geographic reference points and destinations.

## Local setup

Run these PowerShell commands from the repository root. Install Python 3.11 or newer, the Supabase CLI, Docker for the local Supabase stack, and the PostgreSQL `psql` client for SQL tests. Use Supabase CLI v3 for the hosted commands in this guide. The repository already contains the configuration that `supabase init` normally creates. [Supabase CLI installation and local setup](https://supabase.com/docs/guides/local-development)

```powershell
supabase --version
supabase config validate
supabase start
supabase status
py -m venv .venv
$python = ".\.venv\Scripts\python.exe"
& $python -m pip install -r backend/requirements-dev.txt
```

The local stack applies migrations and geographic seeds on first start. For a disposable local stack, `supabase db reset` recreates the database and reapplies them. The local CLI config uses PostgreSQL 17. Match the major version to the hosted project when testing parity. Local PostgREST is disabled because the backend uses direct PostgreSQL connections. [Supabase CLI config](https://supabase.com/docs/guides/local-development/cli/config)

## Server configuration

Copy `backend/.env.example` to `backend/.env` and fill in the server-only connection string, or set the environment variables in the backend process. For a local smoke test, use the local database URL printed by `supabase status`. Provision a dedicated login for ongoing use.

| Variable | Default or expected value |
| --- | --- |
| `DATABASE_URL` | Required PostgreSQL connection string |
| `DATABASE_POOL_MIN_SIZE` | `1` |
| `DATABASE_POOL_MAX_SIZE` | `5` |
| `DEFAULT_LATITUDE` | `37.7749` |
| `DEFAULT_LONGITUDE` | `-122.4194` |
| `MAX_RADIUS_MILES` | `50` |
| `GRID_RESOLUTION_KM` | `5` |
| `FORECAST_HOURS` | `72` |
| `CACHE_TTL_SECONDS` | `900` |
| `FORECAST_RETENTION_DAYS` | `7`, used to choose the explicit retention cutoff |
| `APP_ENV` | `development` |

For a persistent backend with IPv6, use the direct connection string from the Supabase **Connect** dialog. IPv4-only deployments can use the session pooler on port 5432, with the username `signalscout_app.<project-ref>` for the example login below. Use the connection host shown by Supabase and configure `sslmode=verify-full` and `sslrootcert` for the project's certificate. Percent-encode credentials embedded in a URI. [Supabase PostgreSQL connection options](https://supabase.com/docs/guides/database/connecting-to-postgres)

```powershell
& $python -m database.scripts.verify_connection
& $python -m backend.app.main
```

`GET http://127.0.0.1:8000/api/health` checks the database through the application pool. The repositories provide locations and nearest grid, weather, connectivity, heatmap, recommendation, and comparison queries for subsequent API route work.

## Supabase project setup

Create a project in the Supabase dashboard and record its project reference and database password securely. From the repository root, log in and link it. Review the dry run before applying migrations. These commands target the linked hosted database.

```powershell
supabase login
supabase link --project-ref <project-ref>
supabase db push --remote --dry-run
supabase db push --remote
supabase migration list --remote
```

Use a migration-capable connection for schema changes and retention. Provision a separate application login as the database administrator. Set its password through `psql` with `\password signalscout_app` or an equivalent protected credential workflow.

```sql
CREATE ROLE signalscout_app LOGIN INHERIT;
GRANT signalscout_runtime TO signalscout_app;
```

Use that login in the backend's `DATABASE_URL`. In the dashboard's Table Editor, select the `signalscout` schema. In SQL Editor, the initial tables and PostGIS schema can be inspected with the following.

```sql
SELECT schemaname, tablename
FROM pg_tables
WHERE schemaname = 'signalscout'
ORDER BY tablename;

SELECT n.nspname AS postgis_schema, e.extversion
FROM pg_extension e
JOIN pg_namespace n ON n.oid = e.extnamespace
WHERE e.extname = 'postgis';
```

### SQL Editor alternative for a new project

Open a fresh project's SQL Editor as the database owner. Run each file in `supabase/migrations/` in timestamp order, and verify that each succeeds. Run `supabase/seed.sql` when geographic seeding is desired. If switching to CLI-managed changes later, link the project, confirm the applied files match this checkout, and mark the five manually applied versions in the migration history before the next push.

```powershell
supabase migration repair --remote --status applied 20261201000100 20261201000200 20261201000300 20261201000400 20261201000500
supabase migration list --remote
supabase db push --remote --dry-run
```

Use the same migration files for both workflows. [Supabase local and hosted CLI workflow](https://supabase.com/docs/guides/local-development/cli-workflows) · [Migration repair reference](https://supabase.com/docs/reference/cli/introduction)

## Seed and refresh

The geographic seed is repeatable and holds no simulated forecasts. The grid command defaults to a 50-mile radius around San Francisco at roughly 5 km spacing. Grid rows can sample the coastal region, including water. Recommendations query destination records. Grid spacing describes sampling density and is independent of forecast accuracy.

The 12 seeds include U.S. Census city internal points and park-agency destinations. The seed file records the source and point type for each location. A custom grid still clips to the supported 50-mile Bay Area region.

```powershell
& $python -m database.scripts.seed_locations
& $python -m database.scripts.generate_grid --dry-run
& $python -m database.scripts.generate_grid
& $python -m database.scripts.refresh_forecasts
```

Use `--latitude`, `--longitude`, `--radius-miles`, and `--spacing-km` to preview a different grid with `--dry-run`. For forecast refresh, `--batch-size` sets the number of coordinates per request (default 40, range 1–100). An unexpired run covering all active locations and hours satisfies the request unless `--force` is set.

Refresh requests a fixed UTC range from Open-Meteo. A completed run appears to readers only after all weather writes succeed. Failed refreshes leave previous completed runs available with their original freshness flags. Suitability will be unknown until the prediction repository receives scores from a prediction engine. [Open-Meteo forecast API](https://open-meteo.com/en/docs)

Run refresh manually or through an external scheduler within the provider's non-commercial usage limits. Cache expiry controls freshness. A full default grid produces about 58,000 hourly rows per run, so cadence and retention determine storage needs. [Open-Meteo API terms](https://open-meteo.com/en/terms)

## Security and retention

The `signalscout` schema is private to PostgreSQL clients with explicit grants. Keep it outside the hosted Data API's exposed schemas. Application tables use RLS and SQL functions execute with the caller's permissions. The runtime role can read and write forecast data through parameterized SQL. Migration and deletion privileges belong to an administrator. Put `DATABASE_URL` only in server-side configuration. If PostGIS already exists in a managed schema and the migration role lacks grant rights there, have the schema owner grant `USAGE` to `signalscout_runtime`. [Supabase database access controls](https://supabase.com/docs/guides/api/securing-your-api)

Run retention explicitly as an administrator after choosing `FORECAST_RETENTION_DAYS`. The example uses seven days after expiry and protects the newest completed run for each provider. First preview the rows by substituting a `SELECT` for the `DELETE` with the same filter. A delete removes the chosen runs, their weather, and their associated predictions.

```sql
WITH newest AS (
    SELECT DISTINCT ON (provider) id
    FROM signalscout.forecast_runs
    WHERE status = 'completed'
    ORDER BY provider, fetched_at DESC, id DESC
)
DELETE FROM signalscout.forecast_runs AS r
WHERE r.expires_at < now() - make_interval(days => 7)
  AND r.id NOT IN (SELECT id FROM newest);
```

## Validation and limits

```powershell
& $python -m pytest backend/tests database/tests
psql -X -h 127.0.0.1 -p 54322 -U postgres -d postgres -v ON_ERROR_STOP=1 -f database/tests/test_queries.sql
```

Use a disposable local database for the SQL suite. It inserts synthetic rows in a transaction, exercises the queries and permissions, and rolls back. Run the opt-in Python database lifecycle test by setting `TEST_DATABASE_URL` to a migrated, disposable loopback database whose name starts with `signalscout_test`. That test writes fixture records.

Weather belongs to a completed run with the requested range covered for that location. Missing values remain null and expired results are marked stale. Forecast timestamps are UTC instants. Ranking interprets the daily required hours in `America/Los_Angeles`.

The seed points represent geographic references and destinations. Site access, installation eligibility, and sky obstructions are unverified. Nearest-grid lookup reports the sample's distance and nominal resolution. Predictions are model estimates of environmental suitability. The frontend still uses its local demonstration data.
