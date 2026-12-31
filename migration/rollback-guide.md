# Rollback Guide

Restores the production application to the original Supabase Cloud project. The original cloud project (`qlzmdmfkrpxhvdjdsbgo`, Muchi) is kept intact throughout the migration and is never modified, dropped or cleaned up by the migration scripts.

## Rollback principles

- **Original cloud is the fallback of record.** Source dumps, storage downloads and audits are read-only. Database roles, schema, data, Auth users, buckets and files on the cloud project remain as they were.
- **No rollback action touches the source project destructively.** Do not delete source buckets, users, tables, branches or backups. Do not run `supabase link`, `supabase db push`, `db reset` or project deletion.
- **Do not delete the self-hosted destination or its backups during rollback.** Keep them for investigation/reconciliation. Any cleanup is a separate, explicit, approved operation.
- **Secrets stay out of git.** Restore previous deployment env values from the deployment secret store or environment history; never paste keys into docs or commits.

## When to roll back

Roll back the application if any of these occur after a cutover:

- Verification report is not `PASSED` and cutover was started in error.
- Login failures, mass session invalidation, missing users, elevated Auth errors.
- Missing or corrupt data, failed critical queries/RPCs, RLS/permission regressions.
- Storage download/upload failures (for example missing private report card PDFs).
- Real-time, cron or application errors traced to the self-hosted stack.
- Cutover approval is withdrawn.

Before cutover, no rollback of production is needed: production still points at the cloud project.

## Scenario A: Rollback before cutover (normal case)

No production change has occurred. The cloud project continues serving the application.

1. Stop any further migration steps (restore/verification/cutover).
2. Leave the self-hosted destination as-is for diagnosis (do not delete data or backups).
3. Keep `migration/backups/` and `migration/artifacts/` for audit trail (both gitignored).
4. If destination testing wrote data, record it separately; do not merge it into cloud without an explicit reconciliation plan.
5. Resume migration only after the blocking issue is fixed and the verification report passes.

## Scenario B: Rollback after app cutover

Goal: point the application back to the original cloud project while preserving both data sets.

### 1. Freeze and assess

1. Announce/stop writes if possible (maintenance window or pause affected operations) to bound data written to self-hosted during the cutover window.
2. Record the cutover time and list any writes made on the self-hosted stack since cutover (new/updated grades, users, PDFs, school assets, enrollments). Do not discard them.
3. Confirm the source cloud project is reachable and unchanged (auth login, REST health, storage list). Source data from before the migration is still the authoritative production state.

### 2. Restore application environment to source values

Use the deployment secret store's previous values (or the pre-cutover environment snapshot) for these variables:

| Variable | Rollback value |
| --- | --- |
| `VITE_SUPABASE_URL` | Original source project URL (`https://qlzmdmfkrpxhvdjdsbgo.supabase.co`) |
| `VITE_SUPABASE_ANON_KEY` | Original source anon key |
| `SUPABASE_URL` | Original source project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Original source service-role key (server-side only) |
| `VITE_APP_URL` / `APP_URL` | Unchanged production domain |
| `REPORT_CARD_PDF_BUCKET` | `report-card-pdfs` (unchanged) |
| `NRC_SALT`, `FEEDING_FEEDBACK_SALT`, `GROQ_API_KEY`, `DATABASE_URL`/`DIRECT_URL` (if used) | Unchanged |
| Mobile `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Original source values, then rebuild mobile app if a build was cut over |

Actions:

- For Vercel/Netlify/container deployments, either roll back to the last deployment that used the cloud env or update env vars and redeploy. Remember Vite variables are build-time: rebuild the frontend, do not only restart the server.
- Rebuild the frontend with the cloud URL/anon key and redeploy the backend with cloud service-role key. Restart the production server.
- Confirm no self-hosted URL/key remains in any deployment environment, build artifact or CDN cache.

### 3. Verify rollback

- Load the application and confirm API requests target the source host.
- Sign in with a known user; verify existing sessions still work (the cloud Auth service and JWT keys were never changed).
- Open critical screens: school dashboard, gradebook, master score sheet, report cards, promotions.
- Download a private `report-card-pdfs` file and load a public `school-assets` file from the cloud project.
- Verify critical RPCs work (`get_email_by_identifier`, `get_my_school_id`, report card cache/progress).
- Monitor Auth/API/Storage errors for at least one normal usage cycle.

### 4. Reconcile writes made on self-hosted (if any)

If the application accepted writes while pointed at self-hosted:

1. Freeze the self-hosted stack (or leave it read-only) and take a fresh backup of the self-hosted database and storage.
2. Compare rows/users/files modified after cutover against the cloud state. Export only the delta.
3. Apply any required delta to the cloud project through a reviewed, non-destructive plan with explicit approval. Do not overwrite cloud rows blindly, and do not drop tables/users.
4. If reconciliation is not possible, preserve the self-hosted backup and notify affected users; do not delete the self-hosted data.

### 5. Preserve evidence

- Keep `migration/backups/`, `migration/artifacts/` and deployment logs until the migration is closed.
- Keep the source project intact; keep the self-hosted destination and backups until explicit cleanup approval.
- Record the failure reason and the rollback time/action in your incident notes.

## What rollback does NOT do

- Does not modify, restore into, or delete anything in the original cloud project.
- Does not delete the self-hosted database, storage buckets or backups.
- Does not revert `supabase/config.toml`, `supabase/.temp/*`, repository migrations or `supabase link` state. The project reference remains `qlzmdmfkrpxhvdjdsbgo` and must not be relinked.
- Does not migrate data written to self-hosted after cutover automatically; that is a separate approved reconciliation.
- Does not restore secrets into git.

## Rollback checklist

- [ ] Incident/rollback reason recorded; cutover halted.
- [ ] Writes made on self-hosted since cutover identified and preserved.
- [ ] Previous deployment env values (or last cloud-pointing deployment) restored in secret store.
- [ ] Frontend rebuilt with `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` pointing to source; backend redeployed with `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` pointing to source.
- [ ] Mobile app rebuilt if it was cut over.
- [ ] Known-user sign-in, session continuity, critical screens, PDF/asset download and RPC checks passed against cloud.
- [ ] Error monitoring clean after rollback.
- [ ] Self-hosted stack and backups preserved; any delta reconciliation approved separately.
- [ ] Source cloud project untouched and still linked (`supabase/.temp/project-ref` unchanged).
