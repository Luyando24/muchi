# Restore Guide

Repeatable, non-destructive restore of the source backup into an empty self-hosted Supabase PostgreSQL database. Companion to `migration-guide.md`.

## Safety model

- The restore never issues `DROP`, `TRUNCATE` or `DELETE` against destination data.
- The destination must be empty. `restore-preflight.mjs` blocks if `public` has any relation or if `auth.users`, `storage.buckets` or `storage.objects` contain rows.
- `ALLOW_NON_EMPTY_DESTINATION=yes` exists only for an explicitly approved situation; even then the scripts do not drop or truncate. Existing objects can cause conflicts and the restore fails rather than overwriting.
- Every destructive-looking step (schema/data restore, sequence resync, role apply) runs in a transaction with `ON_ERROR_STOP=1`.
- Logs and psql errors are sanitized: password material, URL userinfo and SCRAM strings are replaced with `[REDACTED]` before printing.
- Source project is only read from; restore never touches the source.

## Prerequisites

- `SELF_HOSTED_DB_URL` set in `migration/env/migration.env` (or process env) for the destination PostgreSQL 17.x database.
- A complete source backup directory produced by `dump-source.sh` (or built from a Supabase dashboard backup with `build-dashboard-snapshot.mjs`), containing `roles.sql`, `extensions.sql`, `schema.sql`, `data.sql`, `additional-objects.sql`, `schema-audit.json` and `checksums.sha256`.
- `psql` on PATH (>= source major version) and Node.js.
- Destination extensions available (`citext`, `pg_stat_statements`, `pgcrypto`, `supabase_vault`, `uuid-ossp`).
- For storage restore: destination Storage API URL and service-role key.

## Backup artifact usage

Current authoritative snapshot: `migration/backups/source/20261228T024731Z` (built 2026-12-28 from the Supabase dashboard backup downloaded while the source project was paused; captures the last active state; 135 tables / 498,960 rows in `data.sql`; 374 storage objects / 1,241,914,543 bytes; all `checksums.sha256` verified). The earlier `migration/backups/source/20261224T093535Z` snapshot remains available as fallback. Both have the same layout below.

| Artifact | Restore role |
| --- | --- |
| `roles.sql` | Parsed by `reconcile-roles.mjs`; reconciled statements written to `roles.apply.sql` and applied to destination. PostgreSQL 18 `\restrict`/`\unrestrict` markers are ignored by the parser. |
| `extensions.sql` | Applied before `schema.sql`; creates source extension schemas and extensions idempotently (`public.citext` is referenced by table DDL). |
| `schema.sql` | Applied as-is after ensuring `extensions` schema exists. Created by `pg_dump --schema-only --schema=public`, so managed schemas (`auth`, `storage`, etc.) are excluded. |
| `data.sql` | Applied with triggers/FK checks suppressed; contains `public`, `auth` and `storage` rows as `COPY` blocks (excludes `auth.schema_migrations`, `storage.migrations`). |
| `additional-objects.sql` | Guarded SQL for `supabase_realtime` publication membership, `pg_cron` jobs and event triggers. In the 2026-12-28 snapshot, event-trigger creation is additionally guarded by function existence (`to_regprocedure`) and uses schema-qualified function names (`extensions.*`). |
| `migration-history.sql` | Optional `supabase_migrations.schema_migrations` INSERTs; restored after ensuring the schema/table. |
| `schema-audit.json` | Source version and catalog baseline used for compatibility checks and later verification. |
| `managed-schema-reference.sql` | Reference only; not executed by the restore. Used to compare `auth`/`storage` managed schema versions if troubleshooting. |
| `storage/` | Restored separately with `migrate-storage.mjs restore`. |
| `checksums.sha256` | Verified before any changes when present. |

## Restore procedure

### 1. Preflight (read-only)

```bash
node migration/scripts/restore-preflight.mjs \
  --backup-dir migration/backups/source/<timestamp>
```

Checks:

1. `roles.sql`, `extensions.sql`, `schema.sql`, `data.sql` exist and are non-empty.
2. Destination connection works; records destination server version/database/user.
3. PostgreSQL major version: blocks if destination major is lower than source major from `schema-audit.json`; warns if higher.
4. Empty destination:
   - Counts relations in `public` (`r`, `p`, `v`, `m`, `S`) and reports up to 15 names.
   - Counts `auth.users`, `storage.buckets`, `storage.objects` when those tables exist.
   - Any non-empty result is blocking unless `ALLOW_NON_EMPTY_DESTINATION=yes` is set explicitly; even then it is a warning, not a destructive cleanup.
5. Extension availability: compares source audit `extensions` against destination `pg_available_extensions`; missing extensions block.
6. Data targets: parses `COPY` and `INSERT` targets/columns from `data.sql` and verifies those tables/columns exist in destination `public`/`auth`/`storage` schemas. Missing targets block - this catches Auth/Storage managed schema version drift before loading.

Writes `<backup-dir>/restore-preflight-report.json`. Exit code non-zero on blockers; no database changes are made by preflight.

### 2. Full restore

```bash
bash migration/scripts/restore-database.sh \
  --backup-dir migration/backups/source/<timestamp>
```

Sequence performed:

1. **Checksum verification**: `sha256sum -c checksums.sha256` inside the backup directory if present.
2. **Preflight**: runs the checks above; aborts before changes on failure.
3. **Roles**:
   - `node migration/scripts/reconcile-roles.mjs --backup-dir <dir>` (supports `--dry-run`) reads `roles.sql` and destination `pg_roles`/`pg_auth_members`, then writes `roles.apply.sql` plus `roles-reconcile-report.json`.
   - Rules:
     - `CREATE ROLE name`: applied only if the role is absent on destination; existing roles are skipped and recorded.
     - `ALTER ROLE name`: applied only for roles created in this run. Attributes/passwords of existing self-hosted infrastructure roles (`supabase_auth_admin`, `authenticator`, `anon`, `authenticated`, `service_role`, etc.) are preserved, so self-hosted credentials are not overwritten.
     - `GRANT role TO member [WITH ADMIN OPTION]`: applied only for missing memberships; duplicates skipped.
     - Other statements are preserved and shown in the report.
   - `roles.apply.sql` is applied with `psql --single-transaction`.
   - Review `roles-reconcile-report.json` for skipped/changed statements. Preflight already blocks destination compatibility issues before this step.
4. **Extensions**: `CREATE EXTENSION` statements in `extensions.sql` applied in one transaction (before schema).
5. **Schema**: `CREATE SCHEMA IF NOT EXISTS extensions;` then `schema.sql` via `psql --single-transaction`. This restores application tables, functions, triggers, indexes, constraints, RLS policies, grants/default privileges and other user-schema objects from the `public` schema dump.
6. **Data**: `data.sql` is loaded via `psql --single-transaction` with `PGOPTIONS="-c session_replication_role=replica"`. This suppresses user triggers and foreign-key checks during load so rows are not transformed, duplicated by triggers, or rejected due to load order. The dump itself sets and resets session replication role; restore wraps it with the same setting for safety. Any error rolls back the data transaction.
7. **Sequence resync**: a `DO` block finds sequences owned by columns in `public`, `auth` and `storage` (`pg_depend` deptype `a`/`i`) and calls `setval` to the column max (or `setval(seq, 1, false)` when the table is empty). Applied in its own transaction.
8. **Additional objects**: runs `additional-objects.sql` when it has non-comment content. Generated statements are guarded:
   - Realtime: `supabase_realtime` publication and table membership guarded in `DO` blocks (source has 0 member tables).
   - `pg_cron` jobs: only emitted/executed when the extension is present; source has no `pg_cron` jobs.
   - Event triggers: guarded creation by name (source has 6 platform triggers; existing destination triggers are kept).
9. **Migration history**: if `migration-history.sql` contains `INSERT INTO`, creates `supabase_migrations` schema and `supabase_migrations.schema_migrations (version text primary key, statements text[], name text, created_by text, idempotency_key text, rollback text[])` if missing, then applies the history inserts in a transaction.
10. **Analyze**: `ANALYZE;`.
11. Writes `<backup-dir>/restore-report.json` (restore time, destination host, order, `triggers_suppressed_during_data_load: true`, `destructive_statements_executed: false`).

## Why the restore is split this way

- The Supabase CLI `db dump` requires Docker, which is unavailable on this machine; `pg_dumpall --roles-only` and `pg_dump --schema-only --schema=public` cover roles/schema, and `dump-data-psql.mjs` + `psql` streams `data.sql` COPY blocks from a single REPEATABLE READ snapshot with `statement_timeout = 0` (avoiding the source's 2-minute timeout on large tables). PostgreSQL 18 `\restrict`/`\unrestrict` markers are stripped so artifacts load with PostgreSQL 17 or 18 clients.
- When the source project is paused (as on 2026-12-28), `build-dashboard-snapshot.mjs` converts the Supabase dashboard backup (decompressed `pg_dumpall` cluster SQL + extracted storage archive) into the same artifact layout: it extracts `public`/`auth`/`storage` COPY data, rebuilds the storage manifest from `storage.objects` rows and downloaded files, regenerates `additional-objects.sql`, and reuses schema/roles/migration-history artifacts from a verified base snapshot after confirming they match the dashboard dump. See `migration-guide.md` Step 4 for the commands.
- `extensions.sql` is applied before `schema.sql` because `pg_dump` omits `CREATE EXTENSION` while table DDL references `public.citext`.
- Managed schema DDL (for `auth` and `storage`) comes from the self-hosted stack itself, so `managed-schema-reference.sql` is kept only for compatibility comparison. Preflight's `data.sql` target check protects against schema drift.
- `additional-objects.sql` captures objects the standard dumps omit: publication membership, `pg_cron` jobs, event triggers.
- Vault secrets are not included in dumps (only a count in the audit; source count is 0).

## Storage restore procedure

```bash
node migration/scripts/migrate-storage.mjs restore \
  --dir migration/backups/source/<timestamp>/storage --dry-run

node migration/scripts/migrate-storage.mjs restore \
  --dir migration/backups/source/<timestamp>/storage
```

Behavior:

- Requires `SELF_HOSTED_SUPABASE_URL` and `SELF_HOSTED_SUPABASE_SERVICE_ROLE_KEY`.
- Reads `manifest.json`; creates missing buckets with source config (public flag, size limit, allowed MIME types, cache control). Existing bucket config mismatch is reported; `--update-bucket-config` updates it (not applied in dry-run).
- Lists existing destination objects to resume safely.
- Verifies local file size and SHA-256 against the manifest before each upload.
- Existing destination object with same size: skipped. Existing with different size: error unless `--overwrite`. Upload uses `contentType` from manifest (default `application/octet-stream`), optional `cacheControl`, retries 3 times.
- With file-backed self-hosted Storage, the DB restore only restores `storage.objects` metadata rows -- the files on the storage backend are still missing, so a plain restore lists all objects as existing and skips them. Use `--overwrite` to upload the actual files (content is verified against the local manifest before upload).
- Writes `migration/artifacts/storage-restore-report.json`; exits non-zero on failures. Re-running resumes idempotently (skipping already-uploaded same-size objects).
- Never deletes extra destination objects; verification reports them as warnings for review.

## Failure handling and repeatability

- Steps 3-4 and 5 and 6-8 are individually transactional. A failed step exits non-zero and prints sanitized error output.
- If failure occurs after roles/schema were applied, the destination is no longer empty. Do not immediately rerun restore into the same database. Inspect the failure; typical fixes are destination version/extension mismatch or schema drift, then reset the destination to an empty test database only with explicit approval (or use a fresh instance).
- Checksum mismatch means the backup is corrupted - abort and re-create the backup from source (read-only).
- Storage restore is safe to re-run; DB restore is designed for an empty destination and blocks otherwise.
- After database + storage restore, run `node migration/scripts/verify-migration.mjs` before any cutover. See `verification-report.md`.
- If the live source project is unreachable (paused/deleted), run the same verification in baseline mode against the authoritative snapshot:
  `node migration/scripts/verify-migration.mjs --baseline migration/backups/source/<snapshot-id>`
  It compares the destination with `schema-audit.json`, `data.sql`, `storage/manifest.json` and `migration/artifacts/source-audit.json` instead of querying the live source; the report records `mode: baseline`.

## Manual items not restored by scripts

- Auth service environment/config: JWT secret/signing keys, SMTP, site/redirect URLs, rate limits, CAPTCHA, MFA/TOTP, OAuth providers, email templates.
- Storage service environment/service keys and global service limits.
- Edge Functions and their secrets (none found in repo; confirm source).
- Realtime service configuration (publication membership is restored if present in `additional-objects.sql`).
- Vault secret values (manual re-entry if count > 0).
- Dashboard webhooks and any platform-level settings.
- Application environment variables (see `migration/env/app.self-hosted.env.example`; cutover only after verification passes and explicit approval).

## Troubleshooting

- **Port 5432 required**: use direct/session connections for dumps and restore; the 6543 transaction pooler can break dumps/session settings. If the direct DB host is IPv6-only/unreachable, the Supabase session pooler on port 5432 works.
- **`data.sql` target table/column missing**: self-hosted Auth/Storage schema version differs from source. Align service versions/images with source (GoTrue v2.200.0, Storage v1.112.1-node-26.15.1) or use a compatible managed schema before restoring; do not edit production dumps casually.
- **Non-empty destination**: verify you pointed at the correct empty database. `ALLOW_NON_EMPTY_DESTINATION=yes` is not a cleanup mechanism.
- **Extension missing**: install extension files on destination PostgreSQL and re-run preflight. `pg_cron` jobs are skipped if extension is absent (recorded; configure if required).
- **Role errors**: inspect `roles-reconcile-report.json`; existing destination roles are intentionally not altered. Missing prerequisite roles should be created by the self-hosted stack configuration, not overwritten.
- **Storage config mismatch**: confirm whether the existing destination bucket is intentionally configured; use `--update-bucket-config` only after review.
