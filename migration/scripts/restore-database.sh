#!/usr/bin/env bash
# Restores a source backup (created by dump-source.sh) into an EMPTY self-hosted
# Supabase Postgres database. Never drops, truncates or overwrites existing data:
# if the destination is not empty the preflight blocks unless
# ALLOW_NON_EMPTY_DESTINATION=yes is set explicitly after review.
#
# Restore order:
#   1. checksum verification of backup artifacts
#   2. preflight (connection, PG version, emptiness, extensions, data targets)
#   3. roles (reconciled: preserves destination infrastructure role credentials)
#   4. extensions (source extensions in original schemas; required before schema)
#   5. schema (public schema DDL)
#   6. data (COPY/INSERT with session_replication_role=replica to suppress triggers)
#   7. sequence resync (public/auth/storage)
#   8. additional objects (Realtime publication, cron jobs, event triggers)
#   9. Supabase migration history rows (optional, idempotent)
#
# Usage:
#   bash migration/scripts/restore-database.sh --backup-dir migration/backups/source/<ts>
#
# Env: SELF_HOSTED_DB_URL (required), ALLOW_NON_EMPTY_DESTINATION=yes (opt-in)
# The destination password is passed to libpq through PG* environment variables,
# never process arguments.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIGRATION_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
REPO_ROOT="$(cd "$MIGRATION_DIR/.." && pwd)"
ENV_FILE="${MIGRATION_ENV_FILE:-$MIGRATION_DIR/env/migration.env}"

if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

die() { echo "ERROR: $*" >&2; exit 1; }
need_cmd() { command -v "$1" >/dev/null 2>&1 || die "Missing required command: $1"; }

need_cmd node
need_cmd psql
need_cmd sha256sum

[[ -n "${SELF_HOSTED_DB_URL:-}" ]] || die "SELF_HOSTED_DB_URL is not set. Add it to migration/env/migration.env."
[[ "$SELF_HOSTED_DB_URL" == postgres://* || "$SELF_HOSTED_DB_URL" == postgresql://* ]] || die "SELF_HOSTED_DB_URL must be a postgres:// or postgresql:// URL."

BACKUP_DIR="${BACKUP_DIR:-}"
if [[ "${1:-}" == "--backup-dir" ]]; then
  BACKUP_DIR="${2:-}"
fi
[[ -n "$BACKUP_DIR" ]] || die "Usage: restore-database.sh --backup-dir migration/backups/source/<timestamp>"
[[ -d "$BACKUP_DIR" ]] || die "Backup directory not found: $BACKUP_DIR"
BACKUP_DIR="$(cd "$BACKUP_DIR" && pwd)"

# shellcheck source=lib/db-env.sh
source "$SCRIPT_DIR/lib/db-env.sh"
load_pg_env SELF_HOSTED_DB_URL || die "SELF_HOSTED_DB_URL could not be parsed."
DEST_HOST="$PGHOST"

echo "Restoring backup ${BACKUP_DIR#$REPO_ROOT/} into destination host $DEST_HOST ..."

# Sanitizing psql wrapper: captures output, redacts password material from errors.
TMP_OUT="$(mktemp)"
TMP_ERR="$(mktemp)"
TMP_SEQ="$(mktemp)"
cleanup() { rm -f "$TMP_OUT" "$TMP_ERR" "$TMP_SEQ"; }
trap cleanup EXIT

sanitize() {
  sed -E \
    -e "s/PASSWORD '[^']*'/PASSWORD '[REDACTED]'/g" \
    -e "s/PASSWORD \"[^\"]*\"/PASSWORD \"[REDACTED]\"/g" \
    -e "s#(postgres(ql)?://[^:/@]+:)[^@/]+@#\\1[REDACTED]@#g" \
    -e "s/SCRAM-SHA-256\\\$[^'\" ]+/[REDACTED]/g"
}

run_psql_safe() {
  local label="$1"; shift
  local errfile="$TMP_ERR"
  : > "$TMP_OUT"
  : > "$errfile"
  local rc=0
  psql -X -q -v ON_ERROR_STOP=1 "$@" >"$TMP_OUT" 2>"$errfile" || rc=$?
  if [[ $rc -ne 0 ]]; then
    echo "ERROR during $label (psql exit $rc):" >&2
    sanitize < "$errfile" | tail -40 >&2
    return $rc
  fi
  echo "  ok: $label"
}

# --- 1. Backup artifact checksums -------------------------------------------
echo "[1/9] Verifying backup checksums..."
if [[ -f "$BACKUP_DIR/checksums.sha256" ]]; then
  if ! (cd "$BACKUP_DIR" && sha256sum -c checksums.sha256 >/dev/null 2>"$TMP_ERR"); then
    echo "ERROR: backup checksum verification failed:" >&2
    sanitize < "$TMP_ERR" >&2
    exit 1
  fi
  echo "  ok: checksums verified"
else
  echo "  WARNING: no checksums.sha256 in backup; continuing without artifact checksum verification" >&2
fi

# --- 2. Preflight ------------------------------------------------------------
echo "[2/9] Running preflight..."
if ! node "$SCRIPT_DIR/restore-preflight.mjs" --backup-dir "$BACKUP_DIR"; then
  die "Preflight failed. Fix blocking issues before restoring. No changes were made."
fi

# --- 3. Roles ----------------------------------------------------------------
echo "[3/9] Reconciling and applying roles..."
node "$SCRIPT_DIR/reconcile-roles.mjs" --backup-dir "$BACKUP_DIR"
run_psql_safe "roles restore" --single-transaction -f "$BACKUP_DIR/roles.apply.sql"

# --- 4. Extensions (before schema: public.citext etc. are referenced by DDL) --
echo "[4/9] Restoring extensions..."
if [[ -s "$BACKUP_DIR/extensions.sql" ]]; then
  run_psql_safe "extensions restore" --single-transaction -f "$BACKUP_DIR/extensions.sql"
else
  echo "  WARNING: extensions.sql missing or empty; relying on destination defaults" >&2
fi

# --- 5. Schema ---------------------------------------------------------------
echo "[5/9] Restoring schema..."
run_psql_safe "ensure extensions schema" -c "CREATE SCHEMA IF NOT EXISTS extensions;"
run_psql_safe "schema restore" --single-transaction -f "$BACKUP_DIR/schema.sql"

# --- 6. Data (triggers suppressed) ------------------------------------------
echo "[6/9] Restoring data (triggers suppressed via session_replication_role=replica)..."
: > "$TMP_OUT"
: > "$TMP_ERR"
DATA_RC=0
PGOPTIONS="-c session_replication_role=replica" psql -X -q -v ON_ERROR_STOP=1 \
  --single-transaction -f "$BACKUP_DIR/data.sql" >"$TMP_OUT" 2>"$TMP_ERR" || DATA_RC=$?
if [[ $DATA_RC -ne 0 ]]; then
  echo "ERROR during data restore (psql exit $DATA_RC):" >&2
  sanitize < "$TMP_ERR" | tail -40 >&2
  exit 1
fi
echo "  ok: data restore"

# --- 7. Sequence resync ------------------------------------------------------
echo "[7/9] Resynchronizing sequences..."
cat > "$TMP_SEQ" <<'SQL'
DO $$
DECLARE
  r record;
  v bigint;
  seq regclass;
BEGIN
  FOR r IN
    SELECT ns.nspname AS schema_name, c.relname AS seq_name,
           t.relname AS table_name, a.attname AS column_name
    FROM pg_class c
    JOIN pg_namespace ns ON ns.oid = c.relnamespace
    JOIN pg_depend d ON d.objid = c.oid AND d.deptype IN ('a', 'i')
    JOIN pg_class t ON t.oid = d.refobjid
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = d.refobjsubid
    WHERE c.relkind = 'S' AND ns.nspname IN ('public', 'auth', 'storage')
    GROUP BY 1, 2, 3, 4
  LOOP
    EXECUTE format('SELECT max(%I) FROM %I.%I', r.column_name, r.schema_name, r.table_name) INTO v;
    seq := format('%I.%I', r.schema_name, r.seq_name)::regclass;
    IF v IS NULL THEN
      PERFORM setval(seq, 1, false);
    ELSE
      PERFORM setval(seq, GREATEST(v, 1), true);
    END IF;
  END LOOP;
END $$;
SQL
run_psql_safe "sequence resync" --single-transaction -f "$TMP_SEQ"

# --- 8. Additional objects ---------------------------------------------------
echo "[8/9] Restoring additional objects..."
if [[ -s "$BACKUP_DIR/additional-objects.sql" ]] && grep -qvE '^\s*(--|$)' "$BACKUP_DIR/additional-objects.sql"; then
  run_psql_safe "additional objects restore" -f "$BACKUP_DIR/additional-objects.sql"
else
  echo "  ok: no additional objects to restore"
fi

# --- 9. Migration history (optional metadata) --------------------------------
echo "[9/9] Restoring Supabase migration history..."
if [[ -f "$BACKUP_DIR/migration-history.sql" ]] && grep -q "INSERT INTO" "$BACKUP_DIR/migration-history.sql"; then
  run_psql_safe "ensure supabase_migrations schema" -c "CREATE SCHEMA IF NOT EXISTS supabase_migrations; CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text PRIMARY KEY, statements text[], name text, created_by text, idempotency_key text, rollback text[]);"
  run_psql_safe "migration history restore" --single-transaction -f "$BACKUP_DIR/migration-history.sql"
else
  echo "  ok: no migration history rows to restore"
fi

run_psql_safe "analyze" -c "ANALYZE;"

mkdir -p "$MIGRATION_DIR/artifacts"
BACKUP_DIR="$BACKUP_DIR" DEST_HOST="$DEST_HOST" node <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const report = {
  restored_at: new Date().toISOString(),
  destination_host: process.env.DEST_HOST,
  backup_dir: path.basename(process.env.BACKUP_DIR),
  order: ['roles', 'extensions', 'schema', 'data', 'sequences', 'additional_objects', 'migration_history'],
  triggers_suppressed_during_data_load: true,
  destructive_statements_executed: false,
};
const out = path.join(process.env.BACKUP_DIR, 'restore-report.json');
fs.writeFileSync(out, JSON.stringify(report, null, 2));
NODE

echo "Database restore complete. Next: restore storage, then run migration/scripts/verify-migration.mjs before cutover."
