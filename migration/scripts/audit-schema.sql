-- Read-only schema / object audit used for migration inventory and destination
-- verification. Emits JSON payloads as `key<TAB>json` lines between markers so
-- Node verification can parse them without exposing secrets or row contents.
--
-- Usage:
--   psql "$SOURCE_DB_URL" -X -A -t -q -v ON_ERROR_STOP=1 -f migration/scripts/audit-schema.sql
--   psql "$SELF_HOSTED_DB_URL" -X -A -t -q -v ON_ERROR_STOP=1 -f migration/scripts/audit-schema.sql
--
-- Requires a role that can read catalogs (postgres/superuser). Creates only
-- session-local (pg_temp) helper functions.

\set ON_ERROR_STOP on
SET search_path TO public, pg_catalog;

CREATE OR REPLACE FUNCTION pg_temp.emit_json(q text) RETURNS json
LANGUAGE plpgsql AS $fn$
DECLARE
  r json;
BEGIN
  EXECUTE q INTO r;
  RETURN r;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$fn$;

CREATE OR REPLACE FUNCTION pg_temp.row_counts(schemas text[]) RETURNS json
LANGUAGE plpgsql AS $fn$
DECLARE
  r record;
  n bigint;
  out jsonb := '{}'::jsonb;
BEGIN
  FOR r IN
    SELECT ns.nspname AS s, c.relname AS t
    FROM pg_class c
    JOIN pg_namespace ns ON ns.oid = c.relnamespace
    WHERE ns.nspname = ANY(schemas) AND c.relkind IN ('r', 'p')
    ORDER BY ns.nspname, c.relname
  LOOP
    BEGIN
      EXECUTE format('SELECT count(*) FROM %I.%I', r.s, r.t) INTO n;
      out := out || jsonb_build_object(r.s || '.' || r.t, n);
    EXCEPTION WHEN OTHERS THEN
      out := out || jsonb_build_object(r.s || '.' || r.t, 'error:' || SQLSTATE);
    END;
  END LOOP;
  RETURN out::json;
END;
$fn$;

\echo SCHEMA_AUDIT_BEGIN

SELECT 'server_version' || E'\t' || to_json(current_setting('server_version'))::text;

SELECT 'roles' || E'\t' || coalesce(json_agg(json_build_object(
  'name', r.rolname,
  'superuser', r.rolsuper,
  'inherit', r.rolinherit,
  'createrole', r.rolcreaterole,
  'createdb', r.rolcreatedb,
  'login', r.rolcanlogin,
  'replication', r.rolreplication,
  'bypassrls', r.rolbypassrls
) ORDER BY r.rolname), '[]'::json)::text
FROM pg_roles r
WHERE r.rolname NOT LIKE 'pg\_%';

SELECT 'role_members' || E'\t' || coalesce(json_agg(json_build_object(
  'role', r.rolname,
  'member', m.rolname,
  'admin_option', am.admin_option
) ORDER BY r.rolname, m.rolname), '[]'::json)::text
FROM pg_auth_members am
JOIN pg_roles r ON r.oid = am.roleid
JOIN pg_roles m ON m.oid = am.member
WHERE r.rolname NOT LIKE 'pg\_%' AND m.rolname NOT LIKE 'pg\_%';

SELECT 'schemas' || E'\t' || coalesce(json_agg(n.nspname ORDER BY n.nspname), '[]'::json)::text
FROM pg_namespace n
WHERE n.nspname NOT LIKE 'pg\_%' AND n.nspname <> 'information_schema';

SELECT 'extensions' || E'\t' || coalesce(json_agg(json_build_object(
  'name', e.extname,
  'version', e.extversion,
  'schema', n.nspname
) ORDER BY e.extname), '[]'::json)::text
FROM pg_extension e
JOIN pg_namespace n ON n.oid = e.extnamespace;

SELECT 'tables' || E'\t' || coalesce(json_agg(json_build_object(
  'name', c.relname,
  'kind', c.relkind,
  'rls_enabled', c.relrowsecurity,
  'rls_forced', c.relforcerowsecurity
) ORDER BY c.relname), '[]'::json)::text
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p');

SELECT 'views' || E'\t' || coalesce(json_agg(json_build_object(
  'name', c.relname,
  'kind', c.relkind,
  'definition_md5', md5(pg_get_viewdef(c.oid))
) ORDER BY c.relname), '[]'::json)::text
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('v', 'm');

SELECT 'columns' || E'\t' || coalesce(json_agg(json_build_object(
  'table', c.relname,
  'column', a.attname,
  'position', a.attnum,
  'type', format_type(a.atttypid, a.atttypmod),
  'not_null', a.attnotnull,
  'default', pg_get_expr(ad.adbin, ad.adrelid),
  'identity', a.attidentity,
  'generated', a.attgenerated
) ORDER BY c.relname, a.attnum), '[]'::json)::text
FROM pg_attribute a
JOIN pg_class c ON c.oid = a.attrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
  AND a.attnum > 0
  AND NOT a.attisdropped;

SELECT 'constraints' || E'\t' || coalesce(json_agg(json_build_object(
  'table', c.relname,
  'name', con.conname,
  'type', con.contype,
  'definition', pg_get_constraintdef(con.oid),
  'validated', con.convalidated
) ORDER BY c.relname, con.conname), '[]'::json)::text
FROM pg_constraint con
JOIN pg_class c ON c.oid = con.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND con.contype IN ('p', 'u', 'f', 'c', 'x');

SELECT 'indexes' || E'\t' || coalesce(json_agg(json_build_object(
  'table', tablename,
  'name', indexname,
  'definition', indexdef
) ORDER BY tablename, indexname), '[]'::json)::text
FROM pg_indexes
WHERE schemaname = 'public';

SELECT 'functions' || E'\t' || coalesce(json_agg(json_build_object(
  'name', p.proname,
  'arguments', pg_get_function_identity_arguments(p.oid),
  'kind', p.prokind,
  'security_definer', p.prosecdef,
  'definition_md5', md5(pg_get_functiondef(p.oid)),
  'definition', pg_get_functiondef(p.oid)
) ORDER BY p.proname, pg_get_function_identity_arguments(p.oid)), '[]'::json)::text
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prokind IN ('f', 'p');

SELECT 'triggers' || E'\t' || coalesce(json_agg(json_build_object(
  'table', c.relname,
  'name', t.tgname,
  'enabled', t.tgenabled,
  'definition', pg_get_triggerdef(t.oid)
) ORDER BY c.relname, t.tgname), '[]'::json)::text
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND NOT t.tgisinternal;

SELECT 'event_triggers' || E'\t' || coalesce(json_agg(json_build_object(
  'name', evtname,
  'event', evtevent,
  'enabled', evtenabled,
  'definition_md5', md5(
    format(
      'CREATE EVENT TRIGGER %I ON %s%s EXECUTE FUNCTION %s',
      evtname,
      evtevent,
      CASE WHEN evttags IS NOT NULL THEN ' WHEN TAG IN (' || (SELECT string_agg(quote_literal(t), ', ') FROM unnest(evttags) t) || ')' ELSE '' END,
      evtfoid::regprocedure::text
    )
  )
) ORDER BY evtname), '[]'::json)::text
FROM pg_event_trigger;

SELECT 'rls_policies' || E'\t' || coalesce(json_agg(json_build_object(
  'table', tablename,
  'name', policyname,
  'permissive', permissive,
  'roles', roles,
  'cmd', cmd,
  'qual', qual,
  'with_check', with_check
) ORDER BY tablename, policyname), '[]'::json)::text
FROM pg_policies
WHERE schemaname = 'public';

SELECT 'grants_relations' || E'\t' || coalesce(json_agg(json_build_object(
  'kind', c.relkind,
  'object', c.relname,
  'grantee', coalesce(r.rolname, 'PUBLIC'),
  'privilege', a.privilege_type
) ORDER BY c.relname, 3, 4), '[]'::json)::text
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN LATERAL aclexplode(
  coalesce(c.relacl, acldefault(CASE WHEN c.relkind = 'S' THEN 's'::"char" ELSE 'r'::"char" END, c.relowner))
) a
LEFT JOIN pg_roles r ON r.oid = a.grantee
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'S');

SELECT 'grants_functions' || E'\t' || coalesce(json_agg(json_build_object(
  'object', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
  'grantee', coalesce(r.rolname, 'PUBLIC'),
  'privilege', a.privilege_type
) ORDER BY p.proname, 2, 3), '[]'::json)::text
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f'::"char", p.proowner))) a
LEFT JOIN pg_roles r ON r.oid = a.grantee
WHERE n.nspname = 'public';

SELECT 'grants_schemas' || E'\t' || coalesce(json_agg(json_build_object(
  'grantee', coalesce(r.rolname, 'PUBLIC'),
  'privilege', a.privilege_type
) ORDER BY 1, 2), '[]'::json)::text
FROM pg_namespace n
CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl, acldefault('n'::"char", n.nspowner))) a
LEFT JOIN pg_roles r ON r.oid = a.grantee
WHERE n.nspname = 'public';

SELECT 'default_privileges' || E'\t' || coalesce(json_agg(json_build_object(
  'owner', owner.rolname,
  'schema', coalesce(n.nspname, ''),
  'object_type', d.defaclobjtype,
  'grantee', coalesce(grantee.rolname, 'PUBLIC'),
  'privilege', a.privilege_type
) ORDER BY 1, 2, 3, 4, 5), '[]'::json)::text
FROM pg_default_acl d
JOIN pg_roles owner ON owner.oid = d.defaclrole
LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace
CROSS JOIN LATERAL aclexplode(d.defaclacl) a
LEFT JOIN pg_roles grantee ON grantee.oid = a.grantee;

SELECT 'publications' || E'\t' || coalesce(json_agg(json_build_object(
  'name', pubname,
  'all_tables', puballtables,
  'insert', pubinsert,
  'update', pubupdate,
  'delete', pubdelete,
  'truncate', pubtruncate
) ORDER BY pubname), '[]'::json)::text
FROM pg_publication;

SELECT 'publication_tables' || E'\t' || coalesce(json_agg(json_build_object(
  'publication', pubname,
  'schema', schemaname,
  'table', tablename
) ORDER BY pubname, schemaname, tablename), '[]'::json)::text
FROM pg_publication_tables;

SELECT 'sequences' || E'\t' || coalesce(json_agg(json_build_object(
  'name', sequencename,
  'data_type', data_type::text,
  'start', start_value,
  'min', min_value,
  'max', max_value,
  'increment', increment_by,
  'cycle', cycle
) ORDER BY sequencename), '[]'::json)::text
FROM pg_sequences
WHERE schemaname = 'public';

SELECT 'cron_jobs' || E'\t' || coalesce(pg_temp.emit_json($q$
  SELECT coalesce(json_agg(json_build_object(
    'name', jobname,
    'schedule', schedule,
    'command', command,
    'active', active
  ) ORDER BY jobid), '[]')
  FROM cron.job
$q$), 'null'::json)::text;

SELECT 'vault_secrets' || E'\t' || coalesce(pg_temp.emit_json($q$
  SELECT json_build_object('count', count(*)) FROM vault.secrets
$q$), 'null'::json)::text;

SELECT 'storage_buckets' || E'\t' || coalesce(pg_temp.emit_json($q$
  SELECT coalesce(json_agg(json_build_object(
    'id', id,
    'name', name,
    'public', public,
    'file_size_limit', file_size_limit,
    'allowed_mime_types', allowed_mime_types
  ) ORDER BY id), '[]')
  FROM storage.buckets
$q$), 'null'::json)::text;

SELECT 'migration_history' || E'\t' || coalesce(pg_temp.emit_json($q$
  SELECT coalesce(json_agg(version ORDER BY version), '[]')
  FROM supabase_migrations.schema_migrations
$q$), 'null'::json)::text;

SELECT 'auth_security' || E'\t' || coalesce(pg_temp.emit_json($q$
  SELECT json_build_object(
    'users_total', count(*),
    'users_with_password', count(*) FILTER (WHERE encrypted_password IS NOT NULL AND encrypted_password <> ''),
    'password_fingerprint', md5(coalesce(
      string_agg(id::text || ':' || coalesce(encrypted_password, ''), '|' ORDER BY id),
      ''
    ))
  ) FROM auth.users
$q$), 'null'::json)::text;

SELECT 'table_row_counts' || E'\t' || pg_temp.row_counts(ARRAY['public', 'auth', 'storage'])::text;

SELECT 'managed_schema_objects' || E'\t' || coalesce(pg_temp.emit_json($q$
  SELECT coalesce(json_agg(json_build_object(
    'schema', n.nspname,
    'name', c.relname,
    'kind', c.relkind
  ) ORDER BY n.nspname, c.relname), '[]')
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname IN ('auth', 'storage') AND c.relkind IN ('r', 'p', 'v', 'm')
$q$), 'null'::json)::text;

\echo SCHEMA_AUDIT_END
