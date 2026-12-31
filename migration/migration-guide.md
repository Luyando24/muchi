# Migration Guide

Runbook for migrating the linked Supabase Cloud project (`qlzmdmfkrpxhvdjdsbgo`, Muchi) to a self-hosted Supabase stack. Prepared 2026-12-24.

## Guardrails

- Do not run `supabase link` or change the existing project reference.
- Do not run `supabase db reset`, `supabase db push` or any destructive command against the source project.
- The source project stays intact and is only read from. No production cutover happens until the automated verification report shows `PASSED` and the cutover is explicitly approved.
- No credentials are hardcoded. Values come from `migration/env/migration.env`, which is gitignored and never committed.
- Backups, generated artifacts and filled env files are gitignored (`.gitignore` covers `migration/backups/`, `migration/env/*.env`, `migration/artifacts/`).
- Destination database must be empty before restore. The restore scripts never drop or truncate existing objects; non-empty destinations block in preflight unless explicitly overridden after review.

## Execution status

- Phase 1 live DB audit completed 2026-12-24 via read-only session-pooler connection (results in `migration-inventory.md`).
- Phase 2 backup completed 2026-12-24 at `migration/backups/source/20261224T093535Z` using local PostgreSQL 18.6 client tools (`pg_dumpall`/`pg_dump`/`psql`) and storage download (366 objects / 1,148,700,220 bytes). Kept as fallback.
- On 2026-12-28 the source project was paused for non-payment (API/pooler unreachable). The Supabase dashboard "Download backups" export was downloaded (`db_cluster-28-12-2026@02-47-31.backup.gz` and `qlzmdmfkrpxhvdjdsbgo.storage.zip`) and converted into the refreshed authoritative snapshot `migration/backups/source/20261228T024731Z` using `migration/scripts/build-dashboard-snapshot.mjs` (see `metadata.json`; `storage_backup_status: ok`; all 10 `checksums.sha256` entries verified). This snapshot captures the last active state: 135 tables / 498,960 rows in `data.sql` (407,950,283 bytes), 374 storage objects / 1,241,914,543 bytes (`school-assets` public 128 objects / 18,262,618 bytes; `report-card-pdfs` private 246 objects / 1,223,651,925 bytes), 17,133 auth users, 46 migration-history versions. `schema.sql`, `roles.sql`, `migration-history.sql`, `managed-schema-reference.sql` and `schema-audit.*` were reused from the 20261224T093535Z snapshot after verifying the dashboard dump matches (schema blocks identical, migration history versions identical, role statements identical modulo password hashes). `additional-objects.sql` and `storage/manifest.json` were regenerated from the dashboard dump; `schema-audit.json` row counts/auth fingerprint are from the 2026-12-24 live audit.
- `data.sql` is a single REPEATABLE READ snapshot of `COPY` blocks (in the 2026-12-24 backup produced by chunked `psql` after `statement_timeout = 0`; in the 2026-12-28 snapshot extracted from the dashboard cluster dump), covering `public`, `auth` and `storage` rows and excluding `auth.schema_migrations` and `storage.migrations`.
- Phases 3-8 (destination preflight, restore, verification, cutover) have not run: all `SELF_HOSTED_*` values are still placeholders. No restore or cutover is performed automatically. `verify-migration.mjs` compares against the live source API/DB, so verification cannot pass while the source project is paused; resume the source or approve a backup-baseline comparison first.

## Prerequisites

Commands required on the machine running the scripts:

- `node` (matches existing repo environment, Node v24+)
- `pg_dump`, `pg_dumpall` and `psql` (PostgreSQL 18.6 client tools available locally; `pg_dump` must be at least the source server major version 17)
- `sed` and `sha256sum` (Git Bash provides them on Windows)
- `supabase` CLI is optional; its `db dump` requires Docker Desktop, which was not available during this migration.

Repository dependencies (`@supabase/supabase-js`, `dotenv`, `pg` if needed) are already installed.

## Step 1: Configure migration environment

```bash
cp migration/env/migration.env.example migration/env/migration.env
chmod 600 migration/env/migration.env
```

Fill in every placeholder in `migration/env/migration.env`:

| Variable | Purpose |
| --- | --- |
| `SOURCE_SUPABASE_URL` | Source project API URL (`https://qlzmdmfkrpxhvdjdsbgo.supabase.co`) |
| `SOURCE_SUPABASE_ANON_KEY` | Source anon key (only if needed for API calls) |
| `SOURCE_SUPABASE_SERVICE_ROLE_KEY` | Source service-role key (read-only audit and storage backup) |
| `SOURCE_DB_URL` | Direct/session Postgres URL on port 5432 with URL-encoded password. If the direct `db.<ref>.supabase.co` host is IPv6-only/unreachable, use the project's session pooler (`<region>.pooler.supabase.com:5432`, user `postgres.<ref>`) with `?sslmode=require`. |
| `SELF_HOSTED_SUPABASE_URL` | Destination API URL |
| `SELF_HOSTED_SUPABASE_ANON_KEY` | Destination anon key |
| `SELF_HOSTED_SUPABASE_SERVICE_ROLE_KEY` | Destination service-role key |
| `SELF_HOSTED_DB_URL` | Destination Postgres URL (PostgreSQL 17.x) |

Optional tuning variables: `STORAGE_CONCURRENCY` (default 3), `SKIP_STORAGE` (set `1` to skip storage download, not recommended for production migration), `MIGRATION_ENV_FILE` (alternate env file path). Use single-quoted values. Never paste real values into logs, docs or chat.

`migrate-storage.mjs` and `verify-migration.mjs` also fall back to repo `.env` / `.env.local` for source credentials if the migration env omits them. Supplying everything in `migration/env/migration.env` is preferred for a repeatable run.

## Step 2: Baseline audit (read-only)

Without database access:

```bash
node migration/scripts/audit-source.mjs
```

Writes `migration/artifacts/source-audit.json` and `migration/artifacts/source-storage-manifest.json`. This is the audit already summarized in `migration-inventory.md` (106 relations, 430,768 records, 17,131 auth users, 2 buckets / 367 files / 1.16 GB).

With `SOURCE_DB_URL` available, run the full schema/catalog audit of the source before dumping:

```bash
node migration/scripts/schema-audit.mjs source \
  --json migration/artifacts/source-schema-audit.json \
  --raw migration/artifacts/source-schema-audit.txt
```

Review the output for the previously unknown catalog items: roles, DDL/constraints/indexes, functions/triggers, RLS policies, grants, extensions, publications, cron jobs, Vault count, storage/auth row counts and auth password fingerprint. This is also the audit used later for comparison against the destination.

## Step 3: Pre-migration destination checks

Complete these before restoring data:

1. **PostgreSQL version**: destination must be PostgreSQL 17.x (source is 17.6.1.054). A lower major version is blocked by `restore-preflight.mjs`; a higher major version is reported as a warning and needs compatibility testing.
2. **Extensions**: destination must offer every extension found in the source schema audit (`citext`, `pg_stat_statements`, `pgcrypto`, `supabase_vault`, `uuid-ossp`). Preflight checks `pg_available_extensions` and blocks on missing ones; `extensions.sql` creates them in their original schemas before the schema restore.
3. **Self-hosted service versions**: match or verify compatibility with source GoTrue `v2.200.0`, PostgREST `v14.5`, Storage API `v1.112.1-node-26.15.1`. The data dump includes `auth.*` and `storage.*` rows, so large managed-schema version drift can cause column mismatches. Preflight checks that every table/column targeted by `data.sql` exists on the destination.
4. **Auth configuration parity** (self-hosted Auth env; mirrors observed source settings):
   - Signups enabled; email confirmation/autoconfirm off (`mailer_autoconfirm: false`, `phone_autoconfirm: false`).
   - Email provider enabled; all users are `authenticated`/email with confirmed status; no phone users and no MFA factors.
   - JWT secret / signing keys configured so existing sessions remain valid after cutover. Do not generate arbitrary replacements without approval; forced logout conflicts with the no-logout constraint.
   - SMTP server, sender/admin address, password-reset behavior.
   - Site URL and additional redirect URLs for the production domain.
   - Rate limits, CAPTCHA, MFA/TOTP, OAuth provider credentials, email templates.
   - `supabase/config.toml` is local CLI configuration only (`site_url` is `http://127.0.0.1:3000`, redirect URLs are localhost, SMTP/OAuth/MFA are commented out). Do not use it as the self-hosted production Auth config.
5. **Storage configuration**: self-hosted Storage service must be enabled with service key configured. Bucket-level config is restored from the manifest:
   - `school-assets`: public, 5,242,880 byte limit, MIME types png/jpeg/jpg/svg+xml/webp.
   - `report-card-pdfs`: private, no size limit, MIME types application/pdf and application/json.
   - Local config's global 50 MiB limit is not a match for the private PDF bucket; review any service-wide limits before upload.
6. **Realtime / Edge Runtime**: Realtime enabled if the restored publication is needed. No Edge Functions exist in the repository; confirm none are deployed on the source project (Management API/dashboard).
7. **Destination database emptiness**: use a fresh/empty database for restore. Do not point restore at a database with existing production data unless explicitly approved; scripts never drop/truncate.
8. **Disk space**: storage backup is ~1.16 GB (plus working overhead); ensure sufficient local disk and destination storage capacity.

Record the destination configuration review before proceeding.

## Step 4: Dump source (Phase 2)

```bash
bash migration/scripts/dump-source.sh
```

Outputs `migration/backups/source/<UTC timestamp>/`:

| Artifact | Content |
| --- | --- |
| `roles.sql` | Cluster roles and memberships (`pg_dumpall --roles-only`; PostgreSQL 18 `\restrict` markers stripped) |
| `extensions.sql` | Source extensions in their original schemas (`CREATE SCHEMA IF NOT EXISTS` + `CREATE EXTENSION IF NOT EXISTS`); applied before `schema.sql` |
| `schema.sql` | `public` schema objects (`pg_dump --schema-only --no-owner --schema=public`; includes tables, views, functions, triggers, indexes, RLS policies, grants; excludes managed schemas; `CREATE SCHEMA public` normalized to `IF NOT EXISTS`) |
| `data.sql` | All data including `auth.*` and `storage.*` rows. Generated by `dump-data-psql.mjs` + `psql` as a single REPEATABLE READ snapshot of pg_dump-compatible `COPY` blocks (excludes `auth.schema_migrations` and `storage.migrations`), because the source role's 2-minute `statement_timeout` cancels large `pg_dump` table COPYs (surfaced by the pooler as SSL EOF). |
| `managed-schema-reference.sql` | `auth`/`storage` schema snapshot from `pg_dump` (reference only) |
| `additional-objects.sql` | Guarded idempotent SQL for Realtime publication membership, cron jobs and event triggers |
| `migration-history.sql` | `supabase_migrations.schema_migrations` rows (reference / optional restore) |
| `schema-audit.json` / `.txt` | Full source catalog audit |
| `storage/` | `manifest.json` + all bucket files with SHA-256 |
| `checksums.sha256` | Checksums for SQL/JSON artifacts and storage manifest |
| `metadata.json` | Timestamps, source host, versions, storage status |

Behavior and options:

- Refuses to write into a non-empty existing backup directory unless `OVERWRITE_BACKUP=1`.
- Uses a session connection on port 5432 (direct host or session pooler); warns if `SOURCE_DB_URL` uses the 6543 transaction pooler.
- Passes the database password only through `PG*` libpq environment variables, never in process arguments.
- `BACKUP_TS=<timestamp>` / `BACKUP_DIR=<path>` override the timestamp/location.
- `SKIP_STORAGE=1` skips storage download; if storage backup fails the script exits non-zero and the backup is incomplete.
- If storage failed separately, re-run: `node migration/scripts/migrate-storage.mjs backup --dir "<backup-dir>/storage"`. The manifest will be completed; re-run checksums only if you rely on manual checksum verification (or rerun the whole dump into a new directory).
- Exit code is non-zero if storage backup failed. Treat any warning/failure as blocking until resolved.
- Backups contain credentials and production data; keep them local/restricted and out of version control.

### Alternative when the source project is paused/unreachable (dashboard backup)

Download "Database backup" and "Storage objects" from the Supabase dashboard, then build a restore-compatible snapshot directory:

```bash
gzip -dc "migration/backups/source/db_cluster-<...>.backup.gz" \
  > "migration/backups/source/<timestamp>/db-cluster.sql"
mkdir -p "migration/backups/source/<timestamp>/storage"
unzip -q "migration/backups/source/<ref>.storage.zip" \
  -d "migration/backups/source/<timestamp>/storage"
node migration/scripts/build-dashboard-snapshot.mjs \
  --dump "migration/backups/source/<timestamp>/db-cluster.sql" \
  --storage "migration/backups/source/<timestamp>/storage" \
  --base "migration/backups/source/20261224T093535Z" \
  --out "migration/backups/source/<timestamp>" \
  --timestamp <YYYYMMDDTHHMMSSZ>
```

The builder reuses schema/roles/migration-history artifacts from `--base` only after verifying the dashboard dump matches (schema blocks identical, migration history versions identical, role statements identical modulo password hashes); it aborts on schema drift. It rebuilds `data.sql`, `additional-objects.sql` and `storage/manifest.json`, then writes `checksums.sha256` and `metadata.json`. Verify with `sha256sum -c checksums.sha256` inside the snapshot directory. `db-cluster.sql` is an intermediate decompressed dump and can be deleted after the snapshot is built.

## Step 5: Restore storage (Phase 5 - Storage)

Dry run first:

```bash
node migration/scripts/migrate-storage.mjs restore \
  --dir migration/backups/source/<timestamp>/storage --dry-run
```

Review reported bucket creation/config mismatches and planned uploads, then:

```bash
node migration/scripts/migrate-storage.mjs restore \
  --dir migration/backups/source/<timestamp>/storage
```

Flags:

- `--update-bucket-config`: align existing destination bucket config with source (only after review).
- `--overwrite`: replace destination objects on collision; without it, existing same-size objects are skipped and different-size collisions fail. Never use blindly if destination already has data.

The script verifies local file size and SHA-256 against the manifest before upload, retries uploads, and writes `migration/artifacts/storage-restore-report.json`. It creates missing buckets with source config. Destination needs `SELF_HOSTED_SUPABASE_URL` and `SELF_HOSTED_SUPABASE_SERVICE_ROLE_KEY`.

## Step 6: Restore database (Phase 4)

Optionally run preflight only (read-only):

```bash
node migration/scripts/restore-preflight.mjs \
  --backup-dir migration/backups/source/<timestamp>
```

Then run the guarded restore:

```bash
bash migration/scripts/restore-database.sh \
  --backup-dir migration/backups/source/<timestamp>
```

Exact behavior and recovery notes are in `restore-guide.md`. Summary of order:

1. Verify backup checksums.
2. Preflight: required files, destination connection, PostgreSQL major version, empty destination, extension availability, `data.sql` target tables/columns.
3. Reconcile roles and apply: creates missing roles/memberships, skips destination infrastructure roles and preserves their existing passwords/attributes.
4. Apply `extensions.sql` (source extensions in original schemas; required before schema because `public` DDL references `public.citext`).
5. Create `extensions` schema if needed; apply `schema.sql`.
6. Load `data.sql` with `session_replication_role=replica` (suppresses triggers and FK checks) inside a single transaction.
7. Resynchronize owned sequences in `public`, `auth`, `storage`.
8. Apply `additional-objects.sql` (publication membership, cron jobs, event triggers; guarded).
9. Ensure `supabase_migrations.schema_migrations` and restore migration history rows if present.
10. `ANALYZE`, write `restore-report.json`.

If the destination is not empty, restore aborts before changes unless `ALLOW_NON_EMPTY_DESTINATION=yes` is set explicitly after approval. The script never drops or truncates; an opt-in non-empty restore may still conflict with existing objects and fail its transaction.

## Step 7: Post-restore service configuration (Phase 5)

The database restore copies data, not service deployment configuration. Complete these in the self-hosted stack before verification/cutover:

- **Auth**: apply the reviewed JWT secret / signing keys, SMTP, redirect/site URLs, rate limits, CAPTCHA, MFA and OAuth settings. Verify a known user can sign in with existing credentials and that existing sessions/refresh tokens refresh successfully (no forced logout).
- **Storage**: ensure self-hosted Storage uses the same service-role/JWT secret, bucket limits match restored configs, and downloads work for a private PDF and public school asset.
- **Edge Functions**: confirm source has no deployed functions. If any are discovered, package/migrate them and their secrets separately before cutover.
- **Realtime**: confirm self-hosted Realtime is connected to the restored `supabase_realtime` publication and service env matches Auth/DB. Application code currently shows no Realtime subscriptions in `client/` or `server/`.
- **Scheduled jobs / webhooks**: cron jobs and event triggers are restored from `additional-objects.sql` when extensions exist on destination. Verify pg_cron is enabled if source jobs exist. Dashboard-configured webhooks must be recreated manually.
- **Vault**: if source Vault secrets exist (audit reports count), re-enter secret values manually in destination Vault. Values are not dumped.
- **Migration history**: optional `supabase_migrations.schema_migrations` rows restored for parity; do not run `supabase db push` against source.

## Step 8: Automated verification (Phase 6)

```bash
node migration/scripts/verify-migration.mjs
```

Env: both source (`SOURCE_SUPABASE_URL` + service key) and destination (`SELF_HOSTED_SUPABASE_URL` + service key), plus `SOURCE_DB_URL` and `SELF_HOSTED_DB_URL` for database section. Without both DB URLs the report is `INCOMPLETE` and exits non-zero. Optional: `VERIFY_STORAGE_SAMPLE` (default 10), `VERIFY_STORAGE_DEEP=1` (checksum every storage object), `VERIFY_AUTH_CONCURRENCY` (default 4).

The script compares:

- API schema: relations and RPCs from OpenAPI; row counts for every source relation (exact, estimated, fallback).
- Auth: user totals, confirmed/unconfirmed/email/phone/MFA aggregates, role/provider distributions, user ID sets, and settings (signup, autoconfirm, SAML, external providers, SMS provider).
- Storage: bucket configs, all object paths/sizes/MIME types, deterministic checksum sample plus largest objects (or all with deep mode).
- Database catalog: PostgreSQL major version, roles/attributes/memberships, extensions, tables, views, columns, constraints, indexes, functions, triggers, event triggers, RLS policies, sequences, publications/publication tables, grants/default privileges, cron jobs, Vault count, migration history, auth password-hash fingerprint, row counts in `public`/`auth`/`storage`.
- Critical queries: deterministic REST samples from core tables (`schools`, `classes`, `subjects`, `profiles`, `enrollments`, `student_subjects`, `student_grades`, `attendance`) compared by canonical digest.

It writes `migration/artifacts/verification-report.json` and regenerates `migration/verification-report.md`, and exits 0 only when `overall_status === "passed"`. Any critical failure or incomplete section exits non-zero. See `verification-report.md` for the current status and manual checks. Do not treat `FAILED` or `INCOMPLETE` as success and do not proceed to cutover.

Manual checks still required after automated pass: browser login with a known account, password reset email flow, JWT/session refresh, upload/download of a logo and a private report PDF, report card generation, write smoke test on a staging clone (grade edit, promotion), Realtime connection if used, Edge Functions confirmation.

## Step 9: Application cutover (Phase 7 - only after PASSED and explicit approval)

This step is intentionally not executed by any script. After the verification report is `PASSED` and cutover is explicitly approved:

1. Prepare destination application env from `migration/env/app.self-hosted.env.example` in the deployment secret store:
   - `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (frontend build-time)
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (server-side only)
   - `VITE_APP_URL`, `APP_URL` (production domain)
   - `REPORT_CARD_PDF_BUCKET=report-card-pdfs`
   - Keep `NRC_SALT`, `FEEDING_FEEDBACK_SALT`, `GROQ_API_KEY`, `DATABASE_URL`/`DIRECT_URL` (if used) unchanged.
   - Mobile builds use `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
2. Rebuild frontend (Vite env is baked in at build time) and redeploy backend with new env. Restart services.
3. Smoke test production login, dashboard load, gradebook, report card PDF download, logo upload, critical RPCs (`get_email_by_identifier`, promotion helpers, report card cache).
4. Keep the original cloud project running and intact per the rollback guide. Do not delete source backups or change `supabase link`.

## Cutover gate

Cutover requires all of:

- Backup completed with checksums verified and storage backup status `ok`.
- Database and storage restore completed without errors.
- `migration/verification-report.md` shows `Overall status: PASSED` (all sections passed, no critical failures, no missing DB inputs).
- Manual checks signed off.
- Explicit user approval for production cutover.

If any gate fails, do not cut over; follow `rollback-guide.md` (pre-cutover rollback is simply leaving production on the cloud project).
