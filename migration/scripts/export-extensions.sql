-- Generates idempotent SQL that recreates the source extensions (excluding
-- plpgsql) in their original schemas. Must be applied BEFORE schema.sql because
-- table/function DDL references extension types (for example public.citext).
--
-- Usage:
--   psql -X -A -t -q -v ON_ERROR_STOP=1 -f migration/scripts/export-extensions.sql > extensions.sql

\set ON_ERROR_STOP on

SELECT format(
  'CREATE SCHEMA IF NOT EXISTS %I;',
  n.nspname
) || E'\n' || format(
  'CREATE EXTENSION IF NOT EXISTS %I WITH SCHEMA %I;',
  e.extname,
  n.nspname
)
FROM pg_extension e
JOIN pg_namespace n ON n.oid = e.extnamespace
WHERE e.extname <> 'plpgsql'
ORDER BY e.extname;
