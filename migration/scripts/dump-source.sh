#!/usr/bin/env bash
# Creates a complete, timestamped backup of the source Supabase Cloud project
# using local PostgreSQL client tools (pg_dumpall / pg_dump / psql). This avoids
# the Supabase CLI's Docker requirement while producing equivalent artifacts.
#
# Backups written to migration/backups/source/<UTC timestamp>/:
#   roles.sql                     cluster roles + memberships (pg_dumpall --roles-only)
#   extensions.sql                CREATE EXTENSION statements in original schemas (apply before schema)
#   schema.sql                    public schema objects (pg_dump --schema-only --schema=public)
#   data.sql                      public + auth + storage rows (pg_dump --data-only --use-copy style)
#   managed-schema-reference.sql  auth/storage schema snapshot for compatibility review (reference only)
#   additional-objects.sql        cron jobs, Realtime publication membership, event triggers
#   migration-history.sql         supabase_migrations.schema_migrations rows (reference / optional restore)
#   schema-audit.txt / .json      full read-only catalog audit from audit-schema.sql
#   storage/                      bucket config + downloaded object files + manifest.json
#   checksums.sha256              checksums for the SQL/JSON artifacts (excluding large storage blobs)
#   metadata.json                 timestamps, source host, versions, storage status
#
# Credentials are read from env or migration/env/migration.env (never committed/logged).
# The database password is passed to libpq through PG* environment variables, never argv.
# Required: SOURCE_DB_URL (direct/session connection, port 5432)
# Optional storage backup: SOURCE_SUPABASE_URL + SOURCE_SUPABASE_SERVICE_ROLE_KEY
#   (or VITE_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY from repo env files).
# Set SKIP_STORAGE=1 to skip downloading storage files.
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
need_cmd pg_dump
need_cmd pg_dumpall
need_cmd psql
need_cmd sed
need_cmd sha256sum

[[ -n "${SOURCE_DB_URL:-}" ]] || die "SOURCE_DB_URL is not set. Add it to migration/env/migration.env (see migration.env.example)."
[[ "$SOURCE_DB_URL" == postgres://* || "$SOURCE_DB_URL" == postgresql://* ]] || die "SOURCE_DB_URL must be a postgres:// or postgresql:// URL."

if [[ "$SOURCE_DB_URL" == *":6543/"* ]]; then
  echo "WARNING: SOURCE_DB_URL uses port 6543 (transaction pooler). A direct/session connection (port 5432) is recommended for consistent dumps." >&2
fi

# shellcheck source=lib/db-env.sh
source "$SCRIPT_DIR/lib/db-env.sh"
load_pg_env SOURCE_DB_URL || die "SOURCE_DB_URL could not be parsed."

SRC_HOST="$PGHOST"
TS="${BACKUP_TS:-$(date -u +%Y%m%dT%H%M%SZ)}"
BACKUP_DIR="${BACKUP_DIR:-$MIGRATION_DIR/backups/source/$TS}"

if [[ -d "$BACKUP_DIR" ]] && [[ -n "$(ls -A "$BACKUP_DIR" 2>/dev/null || true)" ]] && [[ "${OVERWRITE_BACKUP:-0}" != "1" ]]; then
  die "Backup directory already exists and is not empty: $BACKUP_DIR (set OVERWRITE_BACKUP=1 to reuse it)."
fi
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR" 2>/dev/null || true

# pg_dump 18 emits \restrict/\unrestrict meta-commands; strip them so backup
# artifacts stay loadable with both PostgreSQL 17 and 18 clients.
strip_restrict() {
  sed -E '/^\\(un)?restrict( |$)/d'
}

echo "Backing up source database host $SRC_HOST to ${BACKUP_DIR#$REPO_ROOT/} ..."

# --- Preconditions -----------------------------------------------------------
if ! PG_VERSION="$(psql -X -v ON_ERROR_STOP=1 -Atqc "SELECT current_setting('server_version');" 2>/tmp/muchi-psql-err.$$)"; then
  ERR="$(cat /tmp/muchi-psql-err.$$ 2>/dev/null || true)"; rm -f /tmp/muchi-psql-err.$$
  die "Cannot connect to source database: ${ERR:-psql failed}"
fi
rm -f /tmp/muchi-psql-err.$$
PSQL_VERSION="$(psql --version 2>/dev/null | head -1)"
PG_DUMP_VERSION="$(pg_dump --version 2>/dev/null | head -1)"
echo "Connected: PostgreSQL $PG_VERSION | $PSQL_VERSION | $PG_DUMP_VERSION"

# Fails the script cleanly when a dump pipeline fails, removing the partial file.
dump_failed() { rm -f "$2"; die "$1"; }

# --- 1. Roles ----------------------------------------------------------------
echo "[1/8] Dumping roles..."
if ! pg_dumpall --roles-only 2>"$BACKUP_DIR/.roles.err" | strip_restrict > "$BACKUP_DIR/roles.sql.part"; then
  ERR="$(head -3 "$BACKUP_DIR/.roles.err" 2>/dev/null | tr '\n' ' ')"
  rm -f "$BACKUP_DIR/.roles.err" "$BACKUP_DIR/roles.sql.part"
  rm -f "$BACKUP_DIR/.roles.err"
  die "roles dump failed: ${ERR:-pg_dumpall failed}"
fi
rm -f "$BACKUP_DIR/.roles.err"
mv "$BACKUP_DIR/roles.sql.part" "$BACKUP_DIR/roles.sql"
[[ -s "$BACKUP_DIR/roles.sql" ]] || die "roles.sql is empty"

# --- 2. Extensions (must be restored before schema) --------------------------
echo "[2/8] Exporting extensions..."
psql -X -A -t -q -v ON_ERROR_STOP=1 \
  -f "$SCRIPT_DIR/export-extensions.sql" > "$BACKUP_DIR/extensions.sql"
[[ -s "$BACKUP_DIR/extensions.sql" ]] || die "extensions.sql is empty"

# --- 3. Schema (public schema objects) ---------------------------------------
echo "[3/8] Dumping public schema..."
if ! pg_dump --schema-only --no-owner --schema=public 2>"$BACKUP_DIR/.schema.err" \
  | strip_restrict \
  | sed -e 's/^CREATE SCHEMA public;$/CREATE SCHEMA IF NOT EXISTS public;/' \
  > "$BACKUP_DIR/schema.sql.part"; then
  ERR="$(head -3 "$BACKUP_DIR/.schema.err" 2>/dev/null | tr '\n' ' ')"
  rm -f "$BACKUP_DIR/.schema.err" "$BACKUP_DIR/schema.sql.part"
  die "schema dump failed: ${ERR:-pg_dump failed}"
fi
rm -f "$BACKUP_DIR/.schema.err"
mv "$BACKUP_DIR/schema.sql.part" "$BACKUP_DIR/schema.sql"
[[ -s "$BACKUP_DIR/schema.sql" ]] || die "schema.sql is empty"

# --- 4. Data (public + auth + storage rows, COPY format) ---------------------
# Uses psql COPY streaming instead of pg_dump because the source role has a
# 2-minute statement_timeout that cancels large table COPYs (surfaced by the
# session pooler as an SSL EOF). The generated script disables statement_timeout
# for its session and dumps a single consistent REPEATABLE READ snapshot.
echo "[4/8] Dumping data (auth, storage and application tables)..."
if ! DUMP_DATA_MANIFEST="$BACKUP_DIR/.data-dump-manifest.json" \
  node "$SCRIPT_DIR/dump-data-psql.mjs" > "$BACKUP_DIR/.data-dump.psql" 2>"$BACKUP_DIR/.data-gen.err"; then
  ERR="$(head -3 "$BACKUP_DIR/.data-gen.err" 2>/dev/null | tr '\n' ' ')"
  rm -f "$BACKUP_DIR/.data-gen.err" "$BACKUP_DIR/.data-dump.psql" "$BACKUP_DIR/.data-dump-manifest.json"
  die "data dump script generation failed: ${ERR:-unknown error}"
fi
rm -f "$BACKUP_DIR/.data-gen.err"
set +e
psql -X -q -v ON_ERROR_STOP=1 -f "$BACKUP_DIR/.data-dump.psql" 2>"$BACKUP_DIR/.data.err" \
  | sed -E -e 's/\r$//' -e 's/^__MUCHI_COPY_END_MARKER_4F2A9C__$/\\./' > "$BACKUP_DIR/data.sql.part"
RC_ARRAY=("${PIPESTATUS[@]}")
DATA_RC="${RC_ARRAY[0]:-1}"
SED_RC="${RC_ARRAY[1]:-1}"
set -e
if [[ "$DATA_RC" -ne 0 || "$SED_RC" -ne 0 ]]; then
  ERR="$(head -3 "$BACKUP_DIR/.data.err" 2>/dev/null | tr '\n' ' ')"
  rm -f "$BACKUP_DIR/.data.err" "$BACKUP_DIR/.data-dump.psql" "$BACKUP_DIR/.data-dump-manifest.json" "$BACKUP_DIR/data.sql.part"
  die "data dump failed (psql exit $DATA_RC, sed exit $SED_RC): ${ERR:-psql failed}"
fi
rm -f "$BACKUP_DIR/.data.err" "$BACKUP_DIR/.data-dump.psql" "$BACKUP_DIR/.data-dump-manifest.json"
mv "$BACKUP_DIR/data.sql.part" "$BACKUP_DIR/data.sql"
[[ -s "$BACKUP_DIR/data.sql" ]] || die "data.sql is empty"

# --- 5. Managed schema reference (auth + storage) ---------------------------
echo "[5/8] Dumping managed schema reference (auth, storage)..."
if pg_dump --schema-only --no-owner --no-privileges \
  --schema=auth --schema=storage 2>"$BACKUP_DIR/.managed-schema.err" \
  | strip_restrict > "$BACKUP_DIR/managed-schema-reference.sql.part"; then
  rm -f "$BACKUP_DIR/.managed-schema.err"
  mv "$BACKUP_DIR/managed-schema-reference.sql.part" "$BACKUP_DIR/managed-schema-reference.sql"
else
  echo "WARNING: pg_dump of auth/storage reference failed: $(head -3 "$BACKUP_DIR/.managed-schema.err" 2>/dev/null | tr '\n' ' ')" >&2
  rm -f "$BACKUP_DIR/.managed-schema.err" "$BACKUP_DIR/managed-schema-reference.sql.part"
  echo "-- managed schema reference dump failed; see migration logs" > "$BACKUP_DIR/managed-schema-reference.sql"
fi

# --- 6. Additional objects (cron, publications, event triggers) --------------
echo "[6/8] Exporting additional objects..."
psql -X -A -t -q -v ON_ERROR_STOP=1 \
  -f "$SCRIPT_DIR/export-additional-objects.sql" > "$BACKUP_DIR/additional-objects.sql"

# Migration history (optional metadata)
HAS_MIG="$(psql -X -A -t -q -v ON_ERROR_STOP=1 \
  -c "SELECT CASE WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN 'no' ELSE 'yes' END;" 2>/dev/null | tr -d '[:space:]' || echo no)"
if [[ "$HAS_MIG" == "yes" ]]; then
  echo "[6/8] Dumping supabase_migrations history..."
  if ! pg_dump --data-only --column-inserts \
    --table=supabase_migrations.schema_migrations 2>"$BACKUP_DIR/.mig.err" \
    | strip_restrict > "$BACKUP_DIR/migration-history.sql.part"; then
    echo "WARNING: migration history dump failed: $(head -2 "$BACKUP_DIR/.mig.err" 2>/dev/null | tr '\n' ' ')" >&2
    rm -f "$BACKUP_DIR/migration-history.sql.part"
    echo "-- migration history dump failed" > "$BACKUP_DIR/migration-history.sql"
  else
    mv "$BACKUP_DIR/migration-history.sql.part" "$BACKUP_DIR/migration-history.sql"
  fi
  rm -f "$BACKUP_DIR/.mig.err"
else
  echo "[6/8] No supabase_migrations.schema_migrations table; writing empty reference."
  echo "-- no supabase_migrations.schema_migrations table on source" > "$BACKUP_DIR/migration-history.sql"
fi

# --- 7. Schema/object audit --------------------------------------------------
echo "[7/8] Running schema audit..."
node "$SCRIPT_DIR/schema-audit.mjs" source \
  --json "$BACKUP_DIR/schema-audit.json" \
  --raw "$BACKUP_DIR/schema-audit.txt"

# --- 8. Storage backup -------------------------------------------------------
STORAGE_STATUS="skipped"
if [[ "${SKIP_STORAGE:-0}" == "1" ]]; then
  echo "[8/8] Skipping storage backup (SKIP_STORAGE=1)."
else
  echo "[8/8] Backing up storage bucket configs and files..."
  if node "$SCRIPT_DIR/migrate-storage.mjs" backup --dir "$BACKUP_DIR/storage"; then
    STORAGE_STATUS="ok"
  else
    STORAGE_STATUS="failed"
    echo "ERROR: storage backup failed. Re-run: node migration/scripts/migrate-storage.mjs backup --dir \"$BACKUP_DIR/storage\"" >&2
  fi
fi

# --- Checksums + metadata ----------------------------------------------------
(
  cd "$BACKUP_DIR"
  : > checksums.sha256
  for f in roles.sql extensions.sql schema.sql data.sql managed-schema-reference.sql additional-objects.sql migration-history.sql schema-audit.json schema-audit.txt storage/manifest.json; do
    if [[ -f "$f" ]]; then
      sha256sum "$f" >> checksums.sha256
    fi
  done
)

BACKUP_DIR="$BACKUP_DIR" BACKUP_TS="$TS" SRC_HOST="$SRC_HOST" PG_VERSION="$PG_VERSION" \
CLI_VERSION="${SUPABASE_CLI_VERSION:-}" PSQL_VERSION="$PSQL_VERSION" PG_DUMP_VERSION="$PG_DUMP_VERSION" \
STORAGE_STATUS="$STORAGE_STATUS" \
node <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const dir = process.env.BACKUP_DIR;
const files = [];
for (const name of [
  'roles.sql', 'extensions.sql', 'schema.sql', 'data.sql', 'managed-schema-reference.sql',
  'additional-objects.sql', 'migration-history.sql', 'schema-audit.json',
  'schema-audit.txt', 'checksums.sha256', 'storage/manifest.json',
]) {
  const full = path.join(dir, name);
  if (fs.existsSync(full)) {
    files.push({ name, bytes: fs.statSync(full).size });
  }
}
const meta = {
  created_at: new Date().toISOString(),
  timestamp: process.env.BACKUP_TS,
  source_host: process.env.SRC_HOST,
  server_version: process.env.PG_VERSION,
  supabase_cli_version: process.env.CLI_VERSION || null,
  psql_version: process.env.PSQL_VERSION,
  pg_dump_version: process.env.PG_DUMP_VERSION,
  dump_method: 'local PostgreSQL client tools (pg_dumpall/pg_dump/psql)',
  storage_backup_status: process.env.STORAGE_STATUS,
  files,
  contains_sensitive_data: true,
  notes: [
    'roles.sql and data.sql contain credential material and production data. Keep this directory private and out of version control.',
  ],
};
fs.writeFileSync(path.join(dir, 'metadata.json'), JSON.stringify(meta, null, 2));
NODE

echo "Backup complete: ${BACKUP_DIR#$REPO_ROOT/}"
echo "Storage backup status: $STORAGE_STATUS"
if [[ "$STORAGE_STATUS" == "failed" ]]; then
  exit 1
fi
