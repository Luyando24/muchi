import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));

export const SCRIPTS_DIR = path.resolve(LIB_DIR, '..');
export const MIGRATION_DIR = path.resolve(SCRIPTS_DIR, '..');
export const REPO_ROOT = path.resolve(MIGRATION_DIR, '..');

/**
 * Loads env files with this precedence (highest wins):
 *   process.env > migration/env/migration.env > repo .env.local > repo .env
 * Never logs values.
 */
export function loadMigrationEnv() {
  const existingProcess = { ...process.env };
  const merged = {};
  const files = [
    path.join(REPO_ROOT, '.env'),
    path.join(REPO_ROOT, '.env.local'),
    process.env.MIGRATION_ENV_FILE || path.join(MIGRATION_DIR, 'env', 'migration.env'),
  ];
  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    try {
      Object.assign(merged, dotenv.parse(fs.readFileSync(file)));
    } catch {
      // Ignore unreadable/unparseable file; required vars are validated by callers.
    }
  }
  Object.assign(merged, existingProcess);
  Object.assign(process.env, merged);
  return merged;
}

function secretCandidates() {
  const values = new Set();
  for (const [key, value] of Object.entries(process.env)) {
    if (!value || value.length < 6) continue;
    if (!/(KEY|SECRET|PASSWORD|TOKEN|URL|DATABASE)/i.test(key)) continue;
    values.add(value);
    try {
      if (value.includes('://')) {
        const u = new URL(value);
        if (u.password) {
          values.add(u.password);
          values.add(decodeURIComponent(u.password));
          values.add(encodeURIComponent(decodeURIComponent(u.password)));
        }
      }
    } catch {
      // Not a URL; already added raw value.
    }
  }
  return Array.from(values).sort((a, b) => b.length - a.length);
}

/** Removes credential material from text before it is printed or written. */
export function redact(text) {
  if (text === null || text === undefined) return '';
  let out = String(text);
  for (const secret of secretCandidates()) {
    if (!secret) continue;
    if (out.includes(secret)) out = out.split(secret).join('[REDACTED]');
  }
  return out;
}

export function parseDbUrl(rawUrl) {
  if (!rawUrl) throw new Error('Database URL is empty');
  let u;
  try {
    u = new URL(rawUrl);
  } catch {
    throw new Error('Database URL is not a valid URL');
  }
  if (u.protocol !== 'postgres:' && u.protocol !== 'postgresql:') {
    throw new Error('Database URL must start with postgres:// or postgresql://');
  }
  return {
    host: u.hostname.replace(/^\[|\]$/g, ''),
    port: u.port || '5432',
    user: decodeURIComponent(u.username || 'postgres'),
    password: decodeURIComponent(u.password || ''),
    database: decodeURIComponent((u.pathname || '').replace(/^\//, '')) || 'postgres',
    sslmode: u.searchParams.get('sslmode') || '',
    hostLabel: u.hostname.replace(/^\[|\]$/g, ''),
  };
}

export function runCommand(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    timeout: options.timeoutMs || 600000,
    maxBuffer: options.maxBuffer || 64 * 1024 * 1024,
    input: options.input,
    env: options.env || process.env,
    cwd: options.cwd,
  });
  return {
    ok: !result.error && result.status === 0,
    status: result.status,
    signal: result.signal,
    stdout: result.stdout || '',
    stderr: redact(result.stderr || ''),
    error: result.error ? redact(result.error.message) : null,
  };
}

export function runPsql(dbUrl, args, options = {}) {
  const conn = parseDbUrl(dbUrl);
  const env = { ...process.env, PGPASSWORD: conn.password };
  if (conn.sslmode) env.PGSSLMODE = conn.sslmode;
  const result = runCommand(
    options.psqlPath || 'psql',
    ['-X', '-h', conn.host, '-p', conn.port, '-U', conn.user, '-d', conn.database, ...args],
    { ...options, env }
  );
  return { ...result, stderr: redact(result.stderr), stdout: result.stdout };
}

export function rel(target) {
  return path.relative(REPO_ROOT, target).replace(/\\/g, '/');
}
