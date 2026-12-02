DO $migration$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'postgis') THEN
        -- Keep a new install in a schema the migration role can grant access to.
        CREATE SCHEMA signalscout_geo;
        CREATE EXTENSION postgis WITH SCHEMA signalscout_geo;
    END IF;
END
$migration$;

CREATE SCHEMA signalscout;
REVOKE ALL ON SCHEMA signalscout FROM PUBLIC;
