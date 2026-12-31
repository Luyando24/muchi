-- Generates idempotent, guarded SQL for objects not covered by the schema dump
-- (pg_cron jobs, Realtime publication membership and event triggers).
-- Extensions are exported separately by export-extensions.sql and applied
-- before the schema. Read-only against the source database.
--
-- Usage:
--   psql -X -A -t -q -v ON_ERROR_STOP=1 -f migration/scripts/export-additional-objects.sql > additional-objects.sql

\set ON_ERROR_STOP on

-- Realtime publication and its table membership
SELECT 'DO $mig$ BEGIN ' ||
  'IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = ''supabase_realtime'') THEN ' ||
  'CREATE PUBLICATION supabase_realtime; END IF; END $mig$;'
WHERE EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime');

SELECT format(
  'DO $mig$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = %L AND schemaname = %L AND tablename = %L) THEN ALTER PUBLICATION %I ADD TABLE %I.%I; END IF; END $mig$;',
  pubname,
  schemaname,
  tablename,
  pubname,
  schemaname,
  tablename
)
FROM pg_publication_tables
WHERE pubname = 'supabase_realtime'
ORDER BY schemaname, tablename;

-- pg_cron jobs (guarded; skipped with NOTICE when pg_cron is not installed)
CREATE OR REPLACE FUNCTION pg_temp.cron_lines() RETURNS SETOF text
LANGUAGE plpgsql AS $fn$
BEGIN
  IF to_regclass('cron.job') IS NULL THEN
    RETURN QUERY SELECT '-- pg_cron not installed on source; no cron jobs exported';
    RETURN;
  END IF;
  RETURN QUERY EXECUTE $q$
    SELECT 'DO $mig$ BEGIN IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = ''pg_cron'') THEN EXECUTE format(''SELECT cron.schedule(%L, %L, %L)'', ' ||
      quote_literal(coalesce(jobname, 'job_' || jobid::text)) || ', ' ||
      quote_literal(schedule) || ', ' ||
      quote_literal(command) || '); ' ||
      CASE WHEN active THEN 'ELSE RAISE NOTICE ''pg_cron missing: skipped job %'', ' || quote_literal(coalesce(jobname, 'job_' || jobid::text)) || '; END IF; END $mig$;'
    FROM cron.job
    ORDER BY jobid
  $q$;
END;
$fn$;

SELECT pg_temp.cron_lines();

-- Event triggers (guarded by name)
SELECT format(
  'DO $mig$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_event_trigger WHERE evtname = %L) THEN EXECUTE %L; END IF; END $mig$;',
  evtname,
  format(
    'CREATE EVENT TRIGGER %I ON %s%s EXECUTE FUNCTION %s;',
    evtname,
    evtevent,
    CASE WHEN evttags IS NOT NULL THEN ' WHEN TAG IN (' || (SELECT string_agg(quote_literal(t), ', ') FROM unnest(evttags) t) || ')' ELSE '' END,
    evtfoid::regprocedure::text
  )
)
FROM pg_event_trigger
ORDER BY evtname;
