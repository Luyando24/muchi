# Migration Verification Report

Generated: 2026-12-29T04:11:22.878Z

**Overall status: PASSED**

- Verification mode: baseline snapshot (live source project not queried)
- Source host: `baseline:20261228T024731Z`
- Baseline directory: `migration/backups/source/20261228T024731Z`
- Destination host: `supabase.muchiapp.com`
- Sections: passed=5, failed=0, incomplete=0

Baseline mode compares the destination against the authoritative migration snapshot (`schema-audit.json`, `data.sql`, `storage/manifest.json`) and the live read-only source audit (`migration/artifacts/source-audit.json`), because the source project was unreachable.

Cutover must NOT proceed unless this report shows `PASSED`. Do not treat `INCOMPLETE` as success.

## Section summary

| Section | Status | Critical failures | Warnings | Notes |
| --- | --- | --- | --- | --- |
| api_schema_and_counts | passed | 0 | 0 | 10 |
| auth | passed | 0 | 1 | 3 |
| storage | passed | 0 | 0 | 3 |
| database_schema_and_objects | passed | 0 | 7 | 28 |
| critical_queries | passed | 0 | 0 | 8 |

## Critical failures

None.

## Warnings and informational discrepancies

- **auth**: Auth sms_provider differs: baseline=twilio, destination=
- **database_schema_and_objects**: Extra role memberships on destination: anon=>supabase_realtime_admin, authenticated=>supabase_realtime_admin, service_role=>supabase_realtime_admin, supabase_functions_admin=>postgres
- **database_schema_and_objects**: Extra relation grants on destination: r|academic_records|supabase_admin|INSERT, r|academic_records|supabase_admin|SELECT, r|academic_records|supabase_admin|UPDATE, r|academic_records|supabase_admin|DELETE, r|academic_records|supabase_admin|TRUNCATE, r|academic_records|supabase_admin|REFERENCES, r|academic_records|supabase_admin|TRIGGER, r|academic_records|supabase_admin|MAINTAIN, r|accommodation_allocations|supabase_admin|INSERT, r|accommodation_allocations|supabase_admin|MAINTAIN, r|accommodation_allocations|supabase_admin|TRIGGER, r|accommodation_allocations|supabase_admin|REFERENCES, r|accommodation_allocations|supabase_admin|TRUNCATE, r|accommodation_allocations|supabase_admin|DELETE, r|accommodation_allocations|supabase_admin|UPDATE ... (+836 more)
- **database_schema_and_objects**: function grants: 22 extra object(s) on destination: delete_license_income()|supabase_admin|EXECUTE, finalise_teacher_promotion(p_case_id uuid, p_decision text, p_decision_notes text, p_effective_date date, p_decided_by uuid)|supabase_admin|EXECUTE, get_email_by_identifier(p_identifier text)|supabase_admin|EXECUTE, get_email_by_staff_number(p_staff_number text)|supabase_admin|EXECUTE, get_email_by_student_number(p_student_number text)|supabase_admin|EXECUTE, get_my_school_id()|supabase_admin|EXECUTE, get_school_grade_combos(p_school_id uuid, p_class_ids uuid[])|supabase_admin|EXECUTE, get_system_report_card_progress(p_pdf_bucket text, p_min_pdf_bytes bigint)|supabase_admin|EXECUTE, handle_new_user()|supabase_admin|EXECUTE, handle_teacher_deletion_snapshot()|supabase_admin|EXECUTE, is_school_admin()|supabase_admin|EXECUTE, is_system_admin()|supabase_admin|EXECUTE, process_school_promotions(p_school_id uuid, p_target_academic_year text, p_promotions jsonb)|supabase_admin|EXECUTE, record_fee_payment_to_finance()|supabase_admin|EXECUTE, record_license_income()|supabase_admin|EXECUTE ... (+7 more)
- **database_schema_and_objects**: default privileges: 48 extra object(s) on destination: postgres|supabase_functions|r|postgres|INSERT, postgres|supabase_functions|r|postgres|SELECT, postgres|supabase_functions|r|postgres|UPDATE, postgres|supabase_functions|r|postgres|DELETE, postgres|supabase_functions|r|postgres|TRUNCATE, postgres|supabase_functions|r|postgres|REFERENCES, postgres|supabase_functions|r|postgres|TRIGGER, postgres|supabase_functions|r|postgres|MAINTAIN, postgres|supabase_functions|r|anon|INSERT, postgres|supabase_functions|r|anon|SELECT, postgres|supabase_functions|r|anon|UPDATE, postgres|supabase_functions|r|anon|DELETE, postgres|supabase_functions|r|anon|TRUNCATE, postgres|supabase_functions|r|anon|REFERENCES, postgres|supabase_functions|r|anon|TRIGGER ... (+33 more)
- **database_schema_and_objects**: Extra table on destination: storage.iceberg_namespaces
- **database_schema_and_objects**: Extra table on destination: storage.iceberg_tables
- **database_schema_and_objects**: Managed auth/storage schema object count differs: baseline=37, destination=39 (GoTrue/Storage version differences)

## Section details

### api_schema_and_counts (passed)

- Baseline source: source-audit.json (2026-12-24T07:46:45.795Z)
- Baseline relations: 106, RPCs: 11; destination relations: 106, RPCs: 11
- Log table email_logs grew on destination: baseline=18519, destination=18522 (runtime activity after snapshot; no rows removed)
- Row counts matched: 99/100, runtime log tables grown: 1
- View attendance_analytics_by_school: destination rows=15 (baseline row count not stored for views)
- View gender_grade_distribution_by_school: destination rows=166 (baseline row count not stored for views)
- View grade_analytics_by_school: destination rows=37 (baseline row count not stored for views)
- View school_profile_counts: destination rows=26 (baseline row count not stored for views)
- View student_demographics_by_school: destination rows=447 (baseline row count not stored for views)
- View subject_averages_by_school: destination rows=258 (baseline row count not stored for views)

### auth (passed)

- Baseline Auth settings from source-audit.json (2026-12-24T07:46:45.795Z)
- User ID sets compared: baseline=17133, destination=17133, missing_on_destination=0, extra_on_destination=0
- Users: baseline=17133 (derived from data.sql), destination=17133
- WARNING: Auth sms_provider differs: baseline=twilio, destination=

### storage (passed)

- Bucket school-assets: baseline objects=128, destination objects=128, checksums matched=11/11 (sampled)
- Bucket report-card-pdfs: baseline objects=246, destination objects=246, checksums matched=11/11 (sampled)
- Total objects: baseline=374, destination=374; total bytes: baseline=1241914543, destination=1241914543

### database_schema_and_objects (passed)

- PostgreSQL baseline=17.6, destination=17.6
- Roles: baseline=16, destination=17, extra_destination_infrastructure_roles=1
- Role memberships: baseline=11, destination=15
- Extensions: baseline=[citext, pg_stat_statements, pgcrypto, plpgsql, supabase_vault, uuid-ossp], destination=[citext, pg_graphql, pg_net, pg_stat_statements, pgcrypto, plpgsql, supabase_vault, uuid-ossp]
- tables: baseline=100, destination=100, matched=100
- views: baseline=6, destination=6, matched=6
- columns: baseline=1109, destination=1109, matched=1109
- constraints: baseline=347, destination=347, matched=347
- indexes: baseline=231, destination=231, matched=231
- functions: baseline=67, destination=67, matched=67 (schema-definition=22, md5=45)
- triggers: baseline=16, destination=16, matched=16
- event_triggers: 2 allowed platform-extension object(s) on destination: graphql_watch_ddl, graphql_watch_drop
- event_triggers: baseline=6, destination=8, matched=6
- rls_policies: baseline=125, destination=125, matched=125
- sequences: baseline=1, destination=1, matched=1
- publications: baseline=1, destination=1, matched=1
- publication_tables: baseline=0, destination=0, matched=0
- function grants: baseline=383, destination=405, matched=383
- schema grants: baseline=7, destination=7, matched=7
- default privileges: baseline=300, destination=348, matched=300
- pg_cron not detected on baseline; no cron jobs compared.
- Auth users=17133, with_password=17133, hash fingerprint match=true
- Runtime activity table grew on destination: auth.audit_log_entries baseline=0 -> destination=1 (post-snapshot activity; no rows removed)
- Runtime activity table grew on destination: auth.mfa_amr_claims baseline=2473 -> destination=2474 (post-snapshot activity; no rows removed)
- Runtime activity table grew on destination: auth.refresh_tokens baseline=24884 -> destination=24885 (post-snapshot activity; no rows removed)
- Runtime activity table grew on destination: auth.sessions baseline=2473 -> destination=2474 (post-snapshot activity; no rows removed)
- Runtime activity table grew on destination: public.email_logs baseline=18519 -> destination=18522 (post-snapshot activity; no rows removed)
- Table row counts matched: 130 table(s); runtime activity growth: 5 table(s); mismatches: 0
- WARNING: Extra role memberships on destination: anon=>supabase_realtime_admin, authenticated=>supabase_realtime_admin, service_role=>supabase_realtime_admin, supabase_functions_admin=>postgres
- WARNING: Extra relation grants on destination: r|academic_records|supabase_admin|INSERT, r|academic_records|supabase_admin|SELECT, r|academic_records|supabase_admin|UPDATE, r|academic_records|supabase_admin|DELETE, r|academic_records|supabase_admin|TRUNCATE, r|academic_records|supabase_admin|REFERENCES, r|academic_records|supabase_admin|TRIGGER, r|academic_records|supabase_admin|MAINTAIN, r|accommodation_allocations|supabase_admin|INSERT, r|accommodation_allocations|supabase_admin|MAINTAIN, r|accommodation_allocations|supabase_admin|TRIGGER, r|accommodation_allocations|supabase_admin|REFERENCES, r|accommodation_allocations|supabase_admin|TRUNCATE, r|accommodation_allocations|supabase_admin|DELETE, r|accommodation_allocations|supabase_admin|UPDATE ... (+836 more)
- WARNING: function grants: 22 extra object(s) on destination: delete_license_income()|supabase_admin|EXECUTE, finalise_teacher_promotion(p_case_id uuid, p_decision text, p_decision_notes text, p_effective_date date, p_decided_by uuid)|supabase_admin|EXECUTE, get_email_by_identifier(p_identifier text)|supabase_admin|EXECUTE, get_email_by_staff_number(p_staff_number text)|supabase_admin|EXECUTE, get_email_by_student_number(p_student_number text)|supabase_admin|EXECUTE, get_my_school_id()|supabase_admin|EXECUTE, get_school_grade_combos(p_school_id uuid, p_class_ids uuid[])|supabase_admin|EXECUTE, get_system_report_card_progress(p_pdf_bucket text, p_min_pdf_bytes bigint)|supabase_admin|EXECUTE, handle_new_user()|supabase_admin|EXECUTE, handle_teacher_deletion_snapshot()|supabase_admin|EXECUTE, is_school_admin()|supabase_admin|EXECUTE, is_system_admin()|supabase_admin|EXECUTE, process_school_promotions(p_school_id uuid, p_target_academic_year text, p_promotions jsonb)|supabase_admin|EXECUTE, record_fee_payment_to_finance()|supabase_admin|EXECUTE, record_license_income()|supabase_admin|EXECUTE ... (+7 more)
- WARNING: default privileges: 48 extra object(s) on destination: postgres|supabase_functions|r|postgres|INSERT, postgres|supabase_functions|r|postgres|SELECT, postgres|supabase_functions|r|postgres|UPDATE, postgres|supabase_functions|r|postgres|DELETE, postgres|supabase_functions|r|postgres|TRUNCATE, postgres|supabase_functions|r|postgres|REFERENCES, postgres|supabase_functions|r|postgres|TRIGGER, postgres|supabase_functions|r|postgres|MAINTAIN, postgres|supabase_functions|r|anon|INSERT, postgres|supabase_functions|r|anon|SELECT, postgres|supabase_functions|r|anon|UPDATE, postgres|supabase_functions|r|anon|DELETE, postgres|supabase_functions|r|anon|TRUNCATE, postgres|supabase_functions|r|anon|REFERENCES, postgres|supabase_functions|r|anon|TRIGGER ... (+33 more)
- WARNING: Extra table on destination: storage.iceberg_namespaces
- WARNING: Extra table on destination: storage.iceberg_tables
- WARNING: Managed auth/storage schema object count differs: baseline=37, destination=39 (GoTrue/Storage version differences)

### critical_queries (passed)

- Critical query "schools": matched baseline (10 rows, derived from data.sql)
- Critical query "classes": matched baseline (10 rows, derived from data.sql)
- Critical query "subjects": matched baseline (10 rows, derived from data.sql)
- Critical query "profiles": matched baseline (10 rows, derived from data.sql)
- Critical query "enrollments": matched baseline (10 rows, derived from data.sql)
- Critical query "student_subjects": matched baseline (10 rows, derived from data.sql)
- Critical query "student_grades": matched baseline (10 rows, derived from data.sql)
- Critical query "attendance": matched baseline (10 rows, derived from data.sql)

## Manual checks still required

- Browser login with a known account and one password reset on the self-hosted stack (verifies GoTrue SMTP, redirect URLs and JWT secrets).
- Self-hosted JWT secret / signing keys must match the deployed self-hosted stack keys used by the app env; original cloud signing keys are not copied by SQL dumps.
- OAuth providers (if ever enabled), SMTP server credentials, Auth rate limits, CAPTCHA, MFA TOTP settings and redirect URLs must be mirrored in the self-hosted Auth env (dashboard config was email-only on source).
- Edge Functions: confirm via Supabase dashboard/Management API that no deployed functions exist and migrate secrets if any are found.
- Realtime: verify self-hosted Realtime service is subscribed to the migrated publication tables and app subscriptions connect.
- Vault secrets must be re-entered manually if the count check reported any.
- Run a write smoke test on a staging clone (grade edit, PDF generation/download, logo upload) before production cutover.

