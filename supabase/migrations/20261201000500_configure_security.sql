DO $migration$
DECLARE
    table_name text;
    browser_role text;
    postgis_schema name;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'signalscout_runtime') THEN
        CREATE ROLE signalscout_runtime NOLOGIN NOBYPASSRLS;
    ELSIF EXISTS (
        SELECT 1 FROM pg_catalog.pg_roles
        WHERE rolname = 'signalscout_runtime'
          AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)
    ) THEN
        RAISE EXCEPTION 'signalscout_runtime must be a non-privileged, NOLOGIN group role';
    END IF;

    REVOKE ALL ON SCHEMA signalscout FROM PUBLIC;
    REVOKE ALL ON ALL TABLES IN SCHEMA signalscout FROM PUBLIC;
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA signalscout FROM PUBLIC;

    FOREACH browser_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'authenticator'] LOOP
        IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = browser_role) THEN
            EXECUTE format('REVOKE ALL ON SCHEMA signalscout FROM %I', browser_role);
            EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA signalscout FROM %I', browser_role);
            EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA signalscout FROM %I', browser_role);
        END IF;
    END LOOP;

    SELECT n.nspname INTO STRICT postgis_schema
    FROM pg_catalog.pg_extension AS e
    JOIN pg_catalog.pg_namespace AS n ON n.oid = e.extnamespace
    WHERE e.extname = 'postgis';

    IF NOT has_schema_privilege('signalscout_runtime', postgis_schema, 'USAGE') THEN
        EXECUTE format('GRANT USAGE ON SCHEMA %I TO signalscout_runtime', postgis_schema);
    END IF;
    IF NOT has_schema_privilege('signalscout_runtime', postgis_schema, 'USAGE') THEN
        RAISE EXCEPTION USING ERRCODE = '42501',
            MESSAGE = format('signalscout_runtime needs USAGE on the PostGIS schema %I', postgis_schema),
            HINT = 'Apply this migration as a role holding USAGE WITH GRANT OPTION on that schema.';
    END IF;
    GRANT USAGE ON SCHEMA signalscout TO signalscout_runtime;
    GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA signalscout TO signalscout_runtime;
    GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA signalscout TO signalscout_runtime;

    FOREACH table_name IN ARRAY ARRAY['locations', 'forecast_runs', 'hourly_weather', 'connectivity_predictions'] LOOP
        EXECUTE format('ALTER TABLE signalscout.%I ENABLE ROW LEVEL SECURITY', table_name);
        EXECUTE format(
            'CREATE POLICY runtime_select ON signalscout.%I FOR SELECT TO signalscout_runtime USING (true)',
            table_name
        );
        EXECUTE format(
            'CREATE POLICY runtime_insert ON signalscout.%I FOR INSERT TO signalscout_runtime WITH CHECK (true)',
            table_name
        );
        EXECUTE format(
            'CREATE POLICY runtime_update ON signalscout.%I FOR UPDATE TO signalscout_runtime USING (true) WITH CHECK (true)',
            table_name
        );
    END LOOP;
END
$migration$;
