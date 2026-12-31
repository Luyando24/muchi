# Migration Inventory

Read-only audit of the linked Supabase Cloud project. Prepared 2026-12-24 before any backup, restore or cutover action.

## Scope and audit status

- Source project: `Muchi` (ref `qlzmdmfkrpxhvdjdsbgo`)
- Source project state: untouched; all audit operations were read-only API calls and read-only SQL.
- Audit sources used:
  - Supabase REST/OpenAPI (`/rest/v1/`) with the source service-role key for relations, RPCs and row counts.
  - Auth Admin API (`/auth/v1/admin/users`, `/auth/v1/settings`) for aggregate user statistics and settings.
  - Storage API via the service-role client for bucket configuration and full object listing.
  - Repository `supabase/migrations/` (129 migration files) for the expected application schema.
- **Live database catalog audit completed 2026-12-24** using a read-only `psql` session through the source **session pooler** (`aws-1-eu-west-1.pooler.supabase.com:5432`, session mode). The direct `db.<ref>.supabase.co` endpoint is IPv6-only and not reachable from this network. Catalog results below come from the live source database.
- **Source availability update (2026-12-28)**: the linked source project is paused for non-payment, so API and pooler connections fail while paused; the source remains untouched. The Supabase dashboard backup download (database cluster SQL + storage archive) was converted into snapshot `migration/backups/source/20261228T024731Z`, which captures the last active state (17,133 auth users, 374 storage objects / 1,241,914,543 bytes, 498,960 data rows; schema blocks verified identical to the 2026-12-24 audit). The 20261224T093535Z snapshot remains as fallback. See `migration-guide.md` and `verification-report.md`.

## Source platform versions

| Component | Source version |
| --- | --- |
| PostgreSQL | 17.6.1.054 |
| GoTrue (Auth) | v2.200.0 |
| PostgREST | v14.5 |
| Storage API | v1.112.1-node-26.15.1 |
| Supabase CLI (latest reported) | v2.100.1 |

Target self-hosted PostgreSQL must be 17.x (major version must not be lower than source). Self-hosted Auth/Storage/PostgREST versions should match or be verified compatible with the managed schema tables restored from the source data dump.

## Database and API inventory

### Relations (tables and views exposed through the API)

- API-exposed relations: **106**
- Relations with at least one row: **43**
- Relations with zero rows: **61**
- Relations whose REST count could not be determined: **2** (`gender_grade_distribution_by_school`, `report_card_cache`; both returned HTTP 500 for count requests)
- Total records counted across relations: **430,768**

Largest relations by row count:

| Relation | Rows |
| --- | ---: |
| student_grades | 349,147 |
| email_logs | 18,511 |
| profiles | 17,089 |
| enrollments | 16,721 |
| student_subjects | 15,246 |
| attendance | 10,146 |
| class_subjects | 1,990 |
| student_demographics_by_school | 447 |
| subjects | 370 |
| subject_averages_by_school | 258 |
| classes | 243 |
| departments | 134 |
| ministry_calendar | 95 |
| grading_scales | 68 |
| grade_analytics_by_school | 37 |
| business_transactions | 36 |
| system_settings | 34 |
| school_licenses | 28 |
| school_profile_counts | 26 |
| schools | 26 |
| announcements | 16 |
| attendance_analytics_by_school | 15 |
| products | 12 |
| prospects | 10 |
| email_templates | 8 |

Remaining populated relations (each 1-7 rows, 18 relations): `school_types`, `countries`, `school_categories`, `subscription_plans`, `website_content`, `accommodation_applications`, `timetables`, `calendar_events`, `email_automation_rules`, `grading_weights`, `population_projections`, `blog_posts`, `email_smtp_config`, `feeding_program_feedback`, `feeding_program_meals`, `feeding_program_procurements`, `site_settings`, `teacher_cpd`.

Zero-row relations (61, listed for completeness when planning verification): `academic_records`, `accommodation_allocations`, `accommodation_blocks`, `accommodation_rooms`, `activity_logs`, `admission_periods`, `approvals`, `assignments`, `class_enrollments`, `couple_reunion_applications`, `fee_payments`, `fee_structures`, `feeding_program_deliveries`, `feeding_program_inventory`, `finance_records`, `infrastructure_assessments`, `invoice_items`, `invoices`, `license_codes`, `notifications`, `order_items`, `orders`, `parents`, `payments`, `product_reviews`, `report_cards`, `reports`, `school_contact_logs`, `school_contacts`, `school_infrastructure_scores`, `school_settings`, `school_tasks`, `school_vacancies`, `school_websites`, `staff_users`, `student_applications`, `student_invoices`, `student_parents`, `students`, `submissions`, `sync_ingest`, `teacher_career_history`, `teacher_leaves`, `teacher_mortality`, `teacher_performance_reviews`, `teacher_promotion_cases`, `teacher_training_assignments`, `teacher_training_programs`, `teacher_transfers`, `teachers`, `term_grades`, `time_slots`, `timetable_entries`, `tuckshop_products`, `tuckshop_sale_items`, `tuckshop_sales`, `tuckshop_staff`, `website_components`, `website_media`, `website_pages`, `website_themes`.

Full machine-readable relation list, columns and per-relation counts are regenerated by `node migration/scripts/audit-source.mjs` into `migration/artifacts/source-audit.json` (gitignored; may contain sensitive operational metadata, keep local).

### RPC functions exposed through PostgREST (11)

`finalise_teacher_promotion`, `get_email_by_identifier`, `get_email_by_staff_number`, `get_email_by_student_number`, `get_my_school_id`, `get_school_grade_combos`, `get_system_report_card_progress`, `is_school_admin`, `is_system_admin`, `process_school_promotions`, `upsert_report_card_cache`.

### Schema objects declared in repository migrations

Counted from `supabase/migrations/*.sql` (129 files):

- `CREATE TABLE` statements: 67
- `CREATE [OR REPLACE] FUNCTION` statements: 38 (definitions can be replaced across migrations; final live count comes from the DB audit)
- `CREATE [OR REPLACE] TRIGGER` statements: 21
- `CREATE [UNIQUE] INDEX` statements: 75
- `CREATE POLICY` statements: 195
- Extensions created: `uuid-ossp`

Repository migration history includes three files dated 2026-12-20 (`20261220000000_process_school_promotions.sql`, `20261220000001_alumni_leaver_status.sql`, `20261220000002_school_final_grade.sql`) that are not confirmed applied to the linked cloud project. No `supabase db push` or migration command may be run against the source; the live DB audit and `supabase_migrations.schema_migrations` dump will record actual applied state.

### Live database catalog audit (completed 2026-12-24)

Summary from `migration/scripts/schema-audit.mjs source` (`migration/artifacts/source-schema-audit.json`, gitignored):

| Catalog item | Live count / detail |
| --- | ---: |
| Public tables | 100 |
| Public views | 6 (`attendance_analytics_by_school`, `gender_grade_distribution_by_school`, `grade_analytics_by_school`, `school_profile_counts`, `student_demographics_by_school`, `subject_averages_by_school`) |
| API relations total | 106 (100 tables + 6 views, matches REST inventory) |
| Columns (public) | 1,109 |
| Constraints (pkey, unique, FK, check, exclusion) | 347 |
| Indexes | 231 |
| Functions/procedures (public) | 67 |
| Triggers | 16 (across 14 tables) |
| Event triggers | 6 (platform-managed: `issue_graphql_placeholder`, `issue_pg_cron_access`, `issue_pg_graphql_access`, `issue_pg_net_access`, `pgrst_ddl_watch`, `pgrst_drop_watch`) |
| RLS policies | 125 across 72 tables |
| Relation grants / function grants / schema grants / default privileges | 3,388 / 383 / 7 / 300 |
| Sequences | 1 |
| Roles / role memberships | 16 / 11 |
| Schemas | 10 (`auth`, `extensions`, `graphql`, `graphql_public`, `pgbouncer`, `public`, `realtime`, `storage`, `supabase_migrations`, `vault`) |
| Installed extensions | `citext` 1.6 (public), `pg_stat_statements` 1.11 (extensions), `pgcrypto` 1.3 (extensions), `plpgsql` 1.0 (pg_catalog), `supabase_vault` 0.3.1 (vault), `uuid-ossp` 1.1 (extensions) |
| Realtime publication | `supabase_realtime` exists; 0 member tables |
| `pg_cron` jobs | None (extension not installed) |
| Vault secrets | 0 |
| Migration history rows | 46 recorded in `supabase_migrations.schema_migrations` (latest recorded version `20260615111321`; the three 2026-12-20 repository migrations are not recorded as applied) |
| Auth tables (live row counts) | `auth.users` 17,131; `auth.identities` 17,131; `auth.sessions` 2,453; `auth.refresh_tokens` 24,753; `auth.schema_migrations` 85; all 17,131 users have a password set (MD5 fingerprint captured for verification, not printed) |
| Storage tables (live row counts) | `storage.buckets` 2; `storage.objects` 367; `storage.migrations` 84 |
| Public row count total (catalog) | 430,627 (REST counted 430,768 including views/approx differences; see note below) |

Roles on source: `anon`, `authenticated`, `authenticator`, `cli_login_postgres`, `dashboard_user`, `pgbouncer`, `postgres`, `service_role`, `supabase_admin`, `supabase_auth_admin`, `supabase_etl_admin`, `supabase_privileged_role`, `supabase_read_only_user`, `supabase_realtime_admin`, `supabase_replication_admin`, `supabase_storage_admin`.

Note: `report_card_cache` is a public table and `gender_grade_distribution_by_school` is a view; their REST `count` requests returned HTTP 500 during the API audit, so the catalog row counts from the database audit should be used for these two during verification rather than relying only on REST count responses.

Repository vs live differences: repository migrations declare 67 tables (live has 100 public tables including platform/history-era tables and 6 views), 38 `create function` statements (live 67 functions/procedures), 21 `create trigger` statements (live 16 triggers), 195 `create policy` statements (live 125 policies). The repository `supabase/migrations/` history is therefore not a complete reflection of the live database; the database dump and live schema audit are the source of truth for migration.

## Authentication inventory

Aggregates from the Auth Admin API:

| Metric | Value |
| --- | ---: |
| Total users | 17,131 |
| Reported total | 17,131 |
| Confirmed users | 17,131 |
| Unconfirmed users | 0 |
| Users with email | 17,131 |
| Users with phone | 0 |
| Users with MFA factors | 0 |
| Role distribution | `authenticated`: 17,131 |
| Provider distribution | `email`: 17,131 |

Auth settings observed:

- Signups enabled (`signup_disabled: false`)
- Email autoconfirm disabled (`mailer_autoconfirm: false`) and phone autoconfirm disabled
- External providers enabled: `email` only
- SMS provider configured field: `twilio` (phone signup/phone users are absent)
- SAML disabled

Migrated through the data dump (not the Auth API):

- `auth.users` rows including password hashes, `auth.identities`, `auth.sessions`, `auth.refresh_tokens` and all other `auth.*` tables included in `data.sql`.
- Verification compares `auth_security` metadata (`users_total`, `users_with_password`, and an MD5 fingerprint of `id:encrypted_password` ordered by id) between source and destination without printing password hashes.
- Session continuity: the self-hosted Auth service must validate existing sessions and refresh tokens. Configure the self-hosted JWT secret / signing keys appropriately before cutover; these are deployment configuration, not copied by SQL dumps. Do not invent values; obtain them from the source project's Auth configuration or plan for re-authentication with explicit approval (re-authentication would violate the no-forced-logout constraint).

Auth configuration that must be mirrored manually in the self-hosted stack (not in the database dump):

- JWT secret / signing keys and JWT expiry (source uses default 3600s unless configured otherwise in dashboard)
- SMTP server credentials and sender/admin address (source has email confirmations off, but password reset/invite mail still depends on SMTP)
- Site URL and additional redirect URLs
- Rate limits, CAPTCHA, MFA TOTP/WebAuthn, OAuth provider credentials
- Email templates and OTP settings

## Storage inventory

| Bucket | Public | File size limit | Allowed MIME types | Objects | Bytes |
| --- | --- | ---: | --- | ---: | ---: |
| `school-assets` | yes | 5,242,880 | `image/png`, `image/jpeg`, `image/jpg`, `image/svg+xml`, `image/webp` | 128 | 18,262,618 |
| `report-card-pdfs` | no | none | `application/pdf`, `application/json` | 239 | 1,140,356,316 |
| **Total** | | | | **367** | **1,158,618,934** |

- File MIME types observed across all 367 objects: `image/png` (18), `image/jpeg` (23), `image/webp` (87), `application/pdf` (239). No objects have a null MIME type.
- `report-card-pdfs` is private and accounts for almost all storage volume (~1.06 GiB).
- Storage backup downloads every object to `migration/backups/source/<timestamp>/storage/` with `manifest.json` (bucket config, object path, size, mimetype, cache control, local file, SHA-256). Restore recreates buckets with the same config and uploads objects preserving paths.
- Storage manifest with individual object paths is kept local (`migration/artifacts/` and `migration/backups/` are gitignored) because paths can contain operational/student information.

## Edge Functions

- No `supabase/functions/` directory exists in the repository (`edge_functions_directory_present: false`).
- No `supabase.functions.invoke` or `functions.invoke` calls were found in `client/` or `server/`.
- Edge Function deployments and secrets cannot be listed without a Supabase Management API token / dashboard access. Confirm that the source project has no deployed functions before relying on this finding; the verification report includes this as a manual check.

## Realtime

- Realtime is enabled in the local `supabase/config.toml`. The live audit confirms the `supabase_realtime` publication exists with **0 member tables**. `export-additional-objects.sql` still emits guarded publication/membership SQL so the restore stays correct if membership is added before the final dump.
- No `.channel(...)` / `postgres_changes` subscriptions were found in `client/` or `server/`. App-level Realtime dependency appears absent, but the self-hosted Realtime service still needs to be running for platform parity.

## Scheduled jobs, webhooks and Vault

Live audit results (2026-12-24):

- `pg_cron`: **not installed** on source (`cron.jobs` absent); `additional-objects.sql` writes a comment-only record and restore skips jobs.
- Event triggers: 6 platform-managed triggers (`issue_graphql_placeholder`, `issue_pg_cron_access`, `issue_pg_graphql_access`, `issue_pg_net_access`, `pgrst_ddl_watch`, `pgrst_drop_watch`); exported by `export-additional-objects.sql` with name guards so existing destination triggers are not duplicated.
- Vault secrets: **0** secrets on source; nothing to re-enter.
- Webhooks configured in the Supabase dashboard: not in the database dump; confirm in dashboard/Management API.
- `supabase_migrations.schema_migrations`: 46 rows, latest recorded version `20260615111321`; dumped separately as metadata and restored idempotently. The three repo migrations dated 2026-12-20 are not recorded as applied on source and must not be pushed.

## Application integration inventory

Environment variables used by the current application:

| Consumer | Variables |
| --- | --- |
| Frontend (`client/lib/supabase.ts`) | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (build-time) |
| Backend (`server/lib/supabase.ts`, `server/services/pdfGenerationService.ts`) | `SUPABASE_URL` or `VITE_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (server-side only) |
| PDF storage bucket override | `REPORT_CARD_PDF_BUCKET` (defaults to `report-card-pdfs`) |
| Mobile (`mobile/lib/supabase.ts`) | `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` (build-time) |
| Application | `VITE_APP_URL`, `APP_URL` |
| Kept unchanged | `NRC_SALT`, `FEEDING_FEEDBACK_SALT`, `GROQ_API_KEY`, `DATABASE_URL`/`DIRECT_URL` if used |

Integration notes:

- `server/services/pdfGenerationService.ts` only rewrites upload hosts ending in `.supabase.co`; a self-hosted URL works without code changes.
- The server service-role key must never be exposed in the browser bundle or `VITE_*` variables.
- Local `supabase/config.toml` is a CLI local-development configuration, not a substitute for the self-hosted deployment's environment. Notable local defaults that differ from live settings include `site_url = http://127.0.0.1:3000`, `additional_redirect_urls` pointing at localhost, the global `storage.file_size_limit = 50MiB`, and commented-out SMTP/OAuth/MFA settings. Live Auth and Storage configuration must be mirrored explicitly in the self-hosted deployment.
- `supabase/config.toml` project_id, ports, schemas (`public`, `graphql_public`), `extra_search_path` (`public`, `extensions`), `max_rows = 1000`, `db.major_version = 17` are the local CLI reference values.

## Missing inputs and access required before execution

1. **`SOURCE_DB_URL`** - provided and configured (session pooler `aws-1-eu-west-1.pooler.supabase.com:5432` with `sslmode=require`, because the direct `db.<ref>.supabase.co` host is IPv6-only and unreachable from this network). Live DB audit completed; source backup runs with local PostgreSQL client tools. The DB password was exposed in chat during setup and should be rotated after migration completes (update `SOURCE_DB_URL` afterwards).
2. **Self-hosted destination access** (still placeholders in `migration/env/migration.env`):
   - `SELF_HOSTED_SUPABASE_URL`
   - `SELF_HOSTED_SUPABASE_ANON_KEY`
   - `SELF_HOSTED_SUPABASE_SERVICE_ROLE_KEY`
   - `SELF_HOSTED_DB_URL` (PostgreSQL 17.x, empty application database before restore)
   - Destination service configuration access (or exported env) to mirror Auth: JWT secret/signing keys, SMTP, redirect URLs, rate limits, CAPTCHA, MFA/TOTP, OAuth providers; and to confirm Storage, Realtime and Edge Runtime services.
3. **Edge Functions confirmation**: Supabase Management API token or dashboard confirmation that no functions are deployed (or a list plus secrets if any exist).
4. **Vault secrets**: none required - live audit reports 0 Vault secrets.
5. **Explicit approval** to proceed past planning: after reviewing this inventory and the migration guide, approve backup/dump execution; after restore and a PASSED verification report, explicitly approve production cutover. The original cloud project must remain intact throughout.
6. **Destination prerequisites**: empty database for restore (or explicit approval of any non-empty destination; the restore scripts never drop/truncate), required extensions available (`citext`, `pg_stat_statements`, `pgcrypto`, `supabase_vault`, `uuid-ossp`), and deployment access for final application env updates.

## Security handling

- No credentials, keys or connection strings are written into this document or other generated docs.
- Filled env files (`migration/env/*.env`), backups and generated artifacts are gitignored. Backups contain production data and credential material (`roles.sql`, `data.sql`) and must stay on restricted storage.
- Scripts redact credential-like values from logs and sanitize psql errors before printing.
