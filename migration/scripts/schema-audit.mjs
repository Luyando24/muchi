#!/usr/bin/env node
/**
 * Runs migration/scripts/audit-schema.sql against a database and returns the
 * parsed JSON payloads. Also usable as a CLI:
 *
 *   node migration/scripts/schema-audit.mjs source --json <out.json> --raw <out.txt>
 *   node migration/scripts/schema-audit.mjs dest   --json <out.json> --raw <out.txt>
 *
 * Reads SOURCE_DB_URL / SELF_HOSTED_DB_URL from env (or migration/env/migration.env).
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  SCRIPTS_DIR,
  loadMigrationEnv,
  runPsql,
  redact,
  rel,
} from './lib/env.mjs';

const AUDIT_SQL = path.join(SCRIPTS_DIR, 'audit-schema.sql');
const BEGIN_MARKER = 'SCHEMA_AUDIT_BEGIN';
const END_MARKER = 'SCHEMA_AUDIT_END';

export function parseSchemaAuditOutput(text) {
  const result = {};
  let inside = false;
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (line === BEGIN_MARKER) {
      inside = true;
      continue;
    }
    if (line === END_MARKER) {
      inside = false;
      break;
    }
    if (!inside) continue;
    const tab = line.indexOf('\t');
    if (tab < 0) continue;
    const key = line.slice(0, tab).trim();
    const payload = line.slice(tab + 1);
    if (!key) continue;
    try {
      result[key] = JSON.parse(payload);
    } catch {
      result[key] = { parse_error: true };
    }
  }
  return result;
}

export function runSchemaAudit(dbUrl, options = {}) {
  if (!dbUrl) {
    throw new Error('No database URL supplied for schema audit');
  }
  if (!fs.existsSync(AUDIT_SQL)) {
    throw new Error(`Audit SQL not found: ${AUDIT_SQL}`);
  }
  const run = runPsql(
    dbUrl,
    ['-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-f', AUDIT_SQL],
    { timeoutMs: options.timeoutMs || 900000, maxBuffer: 256 * 1024 * 1024 }
  );
  if (!run.ok) {
    throw new Error(`Schema audit failed (${run.error || `exit ${run.status}`}): ${redact(run.stderr).slice(0, 500)}`);
  }
  const data = parseSchemaAuditOutput(run.stdout);
  const keys = Object.keys(data);
  if (keys.length === 0 || !data.server_version) {
    throw new Error('Schema audit produced no parsable output');
  }
  return { raw: run.stdout, data };
}

async function main() {
  loadMigrationEnv();
  const args = process.argv.slice(2);
  const mode = args[0];
  if (mode !== 'source' && mode !== 'dest') {
    console.error('Usage: node migration/scripts/schema-audit.mjs <source|dest> [--json <file>] [--raw <file>]');
    process.exit(2);
  }
  const flag = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : null;
  };
  const dbUrl = mode === 'source' ? process.env.SOURCE_DB_URL : process.env.SELF_HOSTED_DB_URL;
  if (!dbUrl) {
    console.error(`Missing ${mode === 'source' ? 'SOURCE_DB_URL' : 'SELF_HOSTED_DB_URL'}.`);
    process.exit(2);
  }
  const { raw, data } = runSchemaAudit(dbUrl);
  const jsonOut = flag('--json');
  const rawOut = flag('--raw');
  if (jsonOut) {
    fs.mkdirSync(path.dirname(jsonOut), { recursive: true });
    fs.writeFileSync(jsonOut, JSON.stringify(data, null, 2));
    console.log(`Wrote ${rel(jsonOut)}`);
  }
  if (rawOut) {
    fs.mkdirSync(path.dirname(rawOut), { recursive: true });
    fs.writeFileSync(rawOut, raw);
    console.log(`Wrote ${rel(rawOut)}`);
  }
  if (!jsonOut && !rawOut) {
    console.log(JSON.stringify(data, null, 2));
  }
  console.log(
    `Audited ${mode} database: ${data.tables?.length ?? 0} public tables, ` +
    `${data.functions?.length ?? 0} functions, ${data.rls_policies?.length ?? 0} RLS policies.`
  );
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  main().catch((err) => {
    console.error(redact(err.message));
    process.exit(1);
  });
}
