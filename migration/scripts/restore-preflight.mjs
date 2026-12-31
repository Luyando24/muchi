#!/usr/bin/env node
/**
 * Pre-flight checks for restoring a source backup into the self-hosted database.
 * Read-only against the destination. Exits non-zero on blocking issues.
 *
 * Usage:
 *   node migration/scripts/restore-preflight.mjs --backup-dir <dir>
 *
 * Env: SELF_HOSTED_DB_URL (required)
 *      ALLOW_NON_EMPTY_DESTINATION=yes (only with explicit approval; the restore
 *      never drops or truncates existing objects)
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadMigrationEnv, runPsql, redact, rel } from './lib/env.mjs';

loadMigrationEnv();

function log(message) {
  console.log(redact(message));
}

function queryJson(dbUrl, sql) {
  const res = runPsql(dbUrl, ['-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql]);
  if (!res.ok) throw new Error(`Query failed: ${redact(res.stderr).slice(0, 400)}`);
  const text = res.stdout.trim();
  return text ? JSON.parse(text) : null;
}

function parseDataTargets(dataSqlPath) {
  const tables = new Map(); // table -> Set(columns) (empty set for INSERT-only)
  let currentCopy = null;

  const handleLine = (rawLine) => {
    const line = rawLine.trim();
    if (!line || line.startsWith('--')) return;

    const copyMatch = line.match(/^COPY\s+((?:"[^"]+"|[A-Za-z_][\w$]*)(?:\.(?:"[^"]+"|[A-Za-z_][\w$]*))?)\s*\(([^)]*)\)\s+FROM\s+stdin;/i);
    if (copyMatch) {
      const table = copyMatch[1].replace(/"/g, '').toLowerCase();
      const cols = copyMatch[2].split(',').map((c) => c.trim().replace(/^"|"$/g, '').toLowerCase());
      if (!tables.has(table)) tables.set(table, new Set());
      const set = tables.get(table);
      for (const col of cols) set.add(col);
      currentCopy = table;
      return;
    }
    if (currentCopy && line === '\\.') {
      currentCopy = null;
      return;
    }
    if (currentCopy) return;

    const insertMatch = line.match(/^INSERT\s+INTO\s+((?:"[^"]+"|[A-Za-z_][\w$]*)(?:\.(?:"[^"]+"|[A-Za-z_][\w$]*))?)/i);
    if (insertMatch) {
      const table = insertMatch[1].replace(/"/g, '').toLowerCase();
      if (!tables.has(table)) tables.set(table, new Set());
    }
  };

  const fd = fs.openSync(dataSqlPath, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const buf = Buffer.alloc(4 * 1024 * 1024);
    let pos = 0;
    let rest = null;
    while (pos < size) {
      const bytes = fs.readSync(fd, buf, 0, Math.min(buf.length, size - pos), pos);
      if (bytes <= 0) break;
      pos += bytes;
      let view = buf.subarray(0, bytes);
      if (rest) {
        view = Buffer.concat([rest, view]);
        rest = null;
      }
      let start = 0;
      let idx;
      while ((idx = view.indexOf(0x0a, start)) >= 0) {
        handleLine(view.subarray(start, idx).toString('utf8'));
        start = idx + 1;
      }
      if (start < view.length) rest = Buffer.from(view.subarray(start));
    }
    if (rest) handleLine(rest.toString('utf8'));
  } finally {
    fs.closeSync(fd);
  }
  return tables;
}

/**
 * Parses CREATE TABLE blocks for public tables from schema.sql, since the
 * destination is still empty at preflight time and schema.sql will create them.
 */
function parseSchemaTables(schemaSqlPath) {
  const tables = new Map(); // "public.tbl" -> Set(columns)
  const content = fs.readFileSync(schemaSqlPath, 'utf8');
  const lines = content.split(/\r?\n/);
  let current = null;
  const unquote = (s) => s.trim().replace(/^"|"$/g, '').toLowerCase();
  for (const raw of lines) {
    const line = raw.trim();
    if (!current) {
      const m = line.match(/^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?(public\.(?:"[^"]+"|[A-Za-z_][\w$]*))\s*\(/i);
      if (m) {
        current = unquote(m[1]);
        if (!tables.has(current)) tables.set(current, new Set());
      }
      continue;
    }
    if (line.startsWith(')')) {
      current = null;
      continue;
    }
    if (!line) continue;
    if (/^(CONSTRAINT|PRIMARY\s+KEY|UNIQUE|CHECK|FOREIGN\s+KEY|EXCLUDE|LIKE)\b/i.test(line)) continue;
    const col = line.match(/^("([^"]+)"|[A-Za-z_][\w$]*)/);
    if (col) tables.get(current).add((col[2] || col[1]).toLowerCase());
  }
  return tables;
}

function parseMajor(versionText) {
  const m = String(versionText || '').match(/^(\d+)/);
  return m ? Number(m[1]) : null;
}

async function main() {
  const args = process.argv.slice(2);
  const flagValue = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : null;
  };
  const backupDir = flagValue('--backup-dir');
  if (!backupDir) {
    console.error('Usage: node migration/scripts/restore-preflight.mjs --backup-dir <dir>');
    process.exit(2);
  }
  const dbUrl = process.env.SELF_HOSTED_DB_URL;
  if (!dbUrl) {
    console.error('Missing SELF_HOSTED_DB_URL.');
    process.exit(2);
  }

  const report = {
    generated_at: new Date().toISOString(),
    backup_dir: path.resolve(backupDir),
    blocking_issues: [],
    warnings: [],
    info: {},
  };
  const block = (msg) => report.blocking_issues.push(msg);
  const warn = (msg) => report.warnings.push(msg);

  for (const file of ['roles.sql', 'extensions.sql', 'schema.sql', 'data.sql']) {
    const full = path.join(backupDir, file);
    if (!fs.existsSync(full)) block(`Required backup file missing: ${file}`);
    else if (fs.statSync(full).size === 0) block(`Required backup file is empty: ${file}`);
  }
  if (report.blocking_issues.length > 0) {
    finish(report);
    return;
  }

  // Connection + version
  const serverInfo = queryJson(
    dbUrl,
    "SELECT json_build_object('version', current_setting('server_version'), 'database', current_database(), 'user', current_user)::text"
  );
  report.info.destination_server_version = serverInfo.version;
  report.info.destination_database = serverInfo.database;
  const destMajor = parseMajor(serverInfo.version);

  const sourceAuditPath = path.join(backupDir, 'schema-audit.json');
  let sourceVersion = null;
  if (fs.existsSync(sourceAuditPath)) {
    try {
      const audit = JSON.parse(fs.readFileSync(sourceAuditPath, 'utf8'));
      sourceVersion = audit.server_version || null;
      report.info.source_server_version = sourceVersion;
    } catch {
      warn('Could not parse source schema-audit.json');
    }
  }
  const sourceMajor = parseMajor(sourceVersion);
  if (sourceMajor && destMajor) {
    if (destMajor < sourceMajor) {
      block(`Destination PostgreSQL major version ${destMajor} is older than source major version ${sourceMajor}. Use PostgreSQL ${sourceMajor}.x.`);
    } else if (destMajor > sourceMajor) {
      warn(`Destination PostgreSQL major version ${destMajor} differs from source ${sourceMajor}; verify behavior after restore.`);
    }
  }

  // Empty destination check
  const publicRelations = queryJson(
    dbUrl,
    `SELECT json_build_object(
      'count', (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','S')),
      'names', (SELECT coalesce(json_agg(relname ORDER BY relname), '[]') FROM (
                  SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                  WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','S')
                  ORDER BY c.relname LIMIT 15) x)
    )::text`
  );
  const countIfExists = (qualifiedTable) => {
    const [schema, table] = qualifiedTable.split('.');
    const exists = queryJson(
      dbUrl,
      `SELECT json_build_object('exists', to_regclass('${qualifiedTable}') IS NOT NULL)::text`
    );
    if (!exists.exists) return -1;
    const res = runPsql(dbUrl, ['-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-c', `SELECT count(*) FROM "${schema}"."${table}";`]);
    if (!res.ok) return -1;
    return Number(res.stdout.trim());
  };
  const emptiness = {
    public_relations: publicRelations.count,
    public_relation_names: publicRelations.names,
    auth_users: countIfExists('auth.users'),
    storage_buckets: countIfExists('storage.buckets'),
    storage_objects: countIfExists('storage.objects'),
  };
  report.info.destination_state = emptiness;
  const nonEmpty =
    emptiness.public_relations > 0 ||
    emptiness.auth_users > 0 ||
    emptiness.storage_buckets > 0 ||
    emptiness.storage_objects > 0;
  if (nonEmpty) {
    const allowed = String(process.env.ALLOW_NON_EMPTY_DESTINATION || '').toLowerCase() === 'yes';
    const msg =
      `Destination is not empty (public relations=${emptiness.public_relations}, ` +
      `auth.users=${emptiness.auth_users}, storage.buckets=${emptiness.storage_buckets}, ` +
      `storage.objects=${emptiness.storage_objects}). Restore does not drop or truncate existing objects.`;
    if (allowed) warn(`${msg} Proceeding because ALLOW_NON_EMPTY_DESTINATION=yes; conflicts will abort the restore transaction.`);
    else block(`${msg} Use an empty self-hosted database or explicitly set ALLOW_NON_EMPTY_DESTINATION=yes after review.`);
  }

  // Extensions availability
  if (fs.existsSync(sourceAuditPath)) {
    try {
      const audit = JSON.parse(fs.readFileSync(sourceAuditPath, 'utf8'));
      const required = (audit.extensions || []).map((e) => e.name).filter((n) => n && n !== 'plpgsql');
      if (required.length > 0) {
        const quoted = required.map((n) => `'${n.replace(/'/g, "''")}'`).join(',');
        const available = queryJson(
          dbUrl,
          `SELECT coalesce(json_agg(json_build_object('name', name, 'default_version', default_version)), '[]')::text
           FROM pg_available_extensions WHERE name IN (${quoted})`
        );
        const availableNames = new Set(available.map((e) => e.name));
        const missing = required.filter((n) => !availableNames.has(n));
        report.info.required_extensions = required;
        report.info.available_source_extensions = available;
        if (missing.length > 0) {
          block(`Destination PostgreSQL does not provide required extension(s): ${missing.join(', ')}. Install them in the self-hosted Postgres image before restore.`);
        }
      }
    } catch (err) {
      warn(`Could not verify extensions: ${err.message}`);
    }
  }

  // Data target tables/columns present on destination. Public tables are
  // validated against schema.sql (applied before data during restore); managed
  // schema tables (auth/storage) must already exist on destination.
  const dataTargets = parseDataTargets(path.join(backupDir, 'data.sql'));
  report.info.data_target_table_count = dataTargets.size;
  if (dataTargets.size > 0) {
    const schemaTables = fs.existsSync(path.join(backupDir, 'schema.sql'))
      ? parseSchemaTables(path.join(backupDir, 'schema.sql'))
      : new Map();
    report.info.schema_public_table_count = schemaTables.size;
    const destColumns = queryJson(
      dbUrl,
      `SELECT coalesce(json_object_agg(tbl, cols), '{}')::text FROM (
         SELECT table_schema || '.' || table_name AS tbl,
                json_agg(column_name ORDER BY ordinal_position) AS cols
         FROM information_schema.columns
         WHERE table_schema IN ('auth', 'storage')
         GROUP BY table_schema, table_name
       ) s`
    );
    const missingTables = [];
    const missingColumns = [];
    for (const [table, cols] of dataTargets) {
      const isPublic = table.startsWith('public.');
      let targetCols;
      if (isPublic) {
        const parsed = schemaTables.get(table);
        targetCols = parsed ? Array.from(parsed) : null;
      } else {
        targetCols = destColumns[table] || null;
      }
      if (!targetCols) {
        missingTables.push(table);
        continue;
      }
      const targetSet = new Set(targetCols.map((c) => c.toLowerCase()));
      for (const col of cols) {
        if (!targetSet.has(col)) missingColumns.push(`${table}.${col}`);
      }
    }
    report.info.missing_data_target_tables = missingTables;
    report.info.missing_data_target_columns = missingColumns;
    if (missingTables.length > 0) {
      block(`Missing table(s) referenced by data.sql (public: absent from schema.sql; auth/storage: absent on destination managed schema): ${missingTables.slice(0, 20).join(', ')}${missingTables.length > 20 ? ` (+${missingTables.length - 20} more)` : ''}`);
    }
    if (missingColumns.length > 0) {
      block(`Tables are missing column(s) referenced by data.sql (public: schema.sql mismatch; auth/storage: managed schema version mismatch): ${missingColumns.slice(0, 20).join(', ')}${missingColumns.length > 20 ? ` (+${missingColumns.length - 20} more)` : ''}`);
    }
  }

  finish(report);
}

function finish(report) {
  const reportPath = path.join(report.backup_dir, 'restore-preflight-report.json');
  try {
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  } catch {
    // Ignore write failure; console summary still printed.
  }
  const ok = report.blocking_issues.length === 0;
  log(`Preflight ${ok ? 'passed' : 'FAILED'} for ${rel(path.resolve(report.backup_dir))}`);
  if (report.info.destination_server_version) {
    log(`Destination PostgreSQL ${report.info.destination_server_version}, data target tables: ${report.info.data_target_table_count ?? 'n/a'}`);
  }
  for (const w of report.warnings) log(`WARNING: ${w}`);
  for (const b of report.blocking_issues) log(`BLOCKER: ${b}`);
  if (fs.existsSync(path.dirname(reportPath))) log(`Wrote ${rel(reportPath)}`);
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error(redact(err.message));
  process.exit(1);
});
