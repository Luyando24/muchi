#!/usr/bin/env node
/**
 * Reconciles a source `roles.sql` backup (supabase db dump --role-only) with the
 * destination cluster so it can be applied without clobbering self-hosted
 * infrastructure roles.
 *
 * Rules:
 *   - CREATE ROLE <name>: kept only when <name> does not already exist on destination.
 *   - ALTER ROLE <name>:  kept only for roles created by this run; existing
 *                         infrastructure roles (postgres, anon, authenticated,
 *                         service_role, supabase_auth_admin, authenticator, ...)
 *                         keep their destination attributes and passwords.
 *   - GRANT <role> TO <member>: kept when the membership is not already present;
 *                         duplicate memberships are dropped.
 *   - Other statements are preserved.
 *
 * Outputs:
 *   <backup-dir>/roles.apply.sql
 *   <backup-dir>/roles-reconcile-report.json
 *
 * Usage:
 *   node migration/scripts/reconcile-roles.mjs --backup-dir <dir> [--dry-run]
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadMigrationEnv, runPsql, redact, rel } from './lib/env.mjs';

loadMigrationEnv();

function log(message) {
  console.log(redact(message));
}

function fail(message, code = 1) {
  console.error(redact(message));
  process.exit(code);
}

function normalizeIdent(raw) {
  let value = String(raw || '').trim();
  if (value.startsWith('"') && value.endsWith('"')) {
    value = value.slice(1, -1).replace(/""/g, '"');
  } else {
    value = value.toLowerCase();
  }
  return value;
}

function splitIdentList(text) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) result.push(current.trim());
  return result.map(normalizeIdent).filter(Boolean);
}

function splitStatements(sql) {
  const statements = [];
  let current = '';
  let inSingleQuote = false;
  let inDollarTag = null;
  let inLineComment = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inLineComment) {
      current += ch;
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inDollarTag) {
      current += ch;
      if (sql.startsWith(inDollarTag, i)) {
        current += sql.slice(i + 1, i + inDollarTag.length);
        i += inDollarTag.length - 1;
        inDollarTag = null;
      }
      continue;
    }
    if (inSingleQuote) {
      current += ch;
      if (ch === "'" && next === "'") {
        current += next;
        i++;
      } else if (ch === "'") {
        inSingleQuote = false;
      }
      continue;
    }
    if (ch === '-' && next === '-') {
      inLineComment = true;
      current += ch;
      continue;
    }
    if (ch === "'") {
      inSingleQuote = true;
      current += ch;
      continue;
    }
    if (ch === '$') {
      const match = sql.slice(i).match(/^\$[A-Za-z0-9_]*\$/);
      if (match) {
        inDollarTag = match[0];
        current += match[0];
        i += match[0].length - 1;
        continue;
      }
    }
    if (ch === ';') {
      const trimmed = current.trim();
      if (trimmed) statements.push(trimmed + ';');
      current = '';
      continue;
    }
    current += ch;
  }
  const leftover = current.trim();
  if (leftover && !leftover.split(/\r?\n/).every((l) => l.trim() === '' || l.trim().startsWith('--'))) {
    statements.push(leftover + ';');
  }
  return statements;
}

function stripLeadingComments(statement) {
  return statement
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
    .trim();
}

function queryJson(dbUrl, sql) {
  const res = runPsql(dbUrl, ['-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql]);
  if (!res.ok) {
    throw new Error(`Destination query failed: ${redact(res.stderr).slice(0, 300)}`);
  }
  const text = res.stdout.trim() || '[]';
  return JSON.parse(text);
}

async function main() {
  const args = process.argv.slice(2);
  const flagValue = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : null;
  };
  const backupDir = flagValue('--backup-dir');
  const dryRun = args.includes('--dry-run');
  if (!backupDir) fail('Usage: node migration/scripts/reconcile-roles.mjs --backup-dir <dir> [--dry-run]', 2);
  const dbUrl = process.env.SELF_HOSTED_DB_URL;
  if (!dbUrl) fail('Missing SELF_HOSTED_DB_URL.');

  const rolesPath = path.join(backupDir, 'roles.sql');
  if (!fs.existsSync(rolesPath)) fail(`roles.sql not found in ${backupDir}`);
  // Older/newer pg_dump versions wrap dumps with \restrict/\unrestrict meta-commands.
  const sql = fs
    .readFileSync(rolesPath, 'utf8')
    .split(/\r?\n/)
    .filter((line) => !/^\\(un)?restrict(\s|$)/.test(line))
    .join('\n');

  const destRoles = new Set(
    queryJson(dbUrl, "SELECT coalesce(json_agg(rolname), '[]')::text FROM pg_roles WHERE rolname NOT LIKE 'pg\\_%'").map((n) =>
      normalizeIdent(n)
    )
  );
  const destMemberships = new Set(
    queryJson(
      dbUrl,
      "SELECT coalesce(json_agg(r.rolname || '=>' || m.rolname), '[]')::text FROM pg_auth_members am JOIN pg_roles r ON r.oid = am.roleid JOIN pg_roles m ON m.oid = am.member WHERE r.rolname NOT LIKE 'pg\\_%' AND m.rolname NOT LIKE 'pg\\_%'"
    ).map((entry) => String(entry).toLowerCase())
  );

  const statements = splitStatements(sql);
  const kept = [];
  const report = {
    generated_at: new Date().toISOString(),
    source_role_statements: statements.length,
    kept_statements: 0,
    skipped_existing_creates: [],
    skipped_existing_alters: [],
    skipped_existing_memberships: [],
    created_roles: [],
    kept_membership_grants: 0,
    other_statements: 0,
  };
  const createdByRun = new Set();

  for (const rawStatement of statements) {
    const statement = stripLeadingComments(rawStatement);
    if (!statement) continue;

    // Ignore transaction wrapper statements if present.
    if (/^(BEGIN|COMMIT)\b/i.test(statement)) {
      kept.push(rawStatement);
      continue;
    }

    const createMatch = statement.match(/^CREATE\s+ROLE\s+("(?:[^"]|"")+"|[^\s;]+)/i);
    if (createMatch) {
      const name = normalizeIdent(createMatch[1]);
      if (destRoles.has(name)) {
        report.skipped_existing_creates.push(name);
        continue;
      }
      createdByRun.add(name);
      report.created_roles.push(name);
      kept.push(rawStatement);
      continue;
    }

    const alterMatch = statement.match(/^ALTER\s+ROLE\s+("(?:[^"]|"")+"|[^\s;]+)/i);
    if (alterMatch) {
      const name = normalizeIdent(alterMatch[1]);
      if (destRoles.has(name) && !createdByRun.has(name)) {
        report.skipped_existing_alters.push(name);
        continue;
      }
      kept.push(rawStatement);
      continue;
    }

    const grantMatch = statement.match(/^GRANT\s+(.+?)\s+TO\s+([\s\S]+?)\s*;?$/i);
    if (grantMatch && !/\sON\s+/i.test(statement)) {
      const roles = splitIdentList(grantMatch[1]);
      const membersPart = grantMatch[2]
        .replace(/\s+(?:WITH\s+(?:ADMIN\s+OPTION|INHERIT\s+(?:TRUE|FALSE)|SET\s+(?:TRUE|FALSE|INHERIT\s+(?:TRUE|FALSE)|ADMIN\s+OPTION))|GRANTED\s+BY\b)[\s\S]*$/i, '')
        .replace(/\s+(?:ADMIN\s+OPTION|INHERIT\s+(?:TRUE|FALSE))\b[\s\S]*$/i, '')
        .trim();
      const members = splitIdentList(membersPart);
      const missing = [];
      for (const role of roles) {
        for (const member of members) {
          const key = `${role}=>${member}`;
          if (!destMemberships.has(key.toLowerCase())) missing.push(key);
        }
      }
      if (missing.length === 0) {
        report.skipped_existing_memberships.push(`${roles.join(',')}=>${members.join(',')}`);
        continue;
      }
      report.kept_membership_grants++;
      kept.push(rawStatement);
      continue;
    }

    report.other_statements++;
    kept.push(rawStatement);
  }

  report.kept_statements = kept.length;
  report.created_roles.sort();
  report.skipped_existing_creates = Array.from(new Set(report.skipped_existing_creates)).sort();
  report.skipped_existing_alters = Array.from(new Set(report.skipped_existing_alters)).sort();
  report.skipped_existing_memberships_count = report.skipped_existing_memberships.length;
  delete report.skipped_existing_memberships;

  const outSql = path.join(backupDir, 'roles.apply.sql');
  const outReport = path.join(backupDir, 'roles-reconcile-report.json');
  if (!dryRun) {
    fs.writeFileSync(outSql, kept.join('\n') + '\n');
    fs.writeFileSync(outReport, JSON.stringify(report, null, 2));
  }
  log(
    `Roles reconcile: ${report.created_roles.length} role(s) to create, ` +
    `${report.skipped_existing_creates.length} existing create(s) skipped, ` +
    `${report.skipped_existing_alters.length} existing alter(s) skipped, ` +
    `${report.kept_membership_grants} new membership grant(s), ` +
    `${report.skipped_existing_memberships_count} existing membership grant(s) skipped.`
  );
  if (!dryRun) {
    log(`Wrote ${rel(outSql)} and ${rel(outReport)}`);
    log(`Preserved destination credentials/attributes for existing roles: ${report.skipped_existing_alters.join(', ') || '(none)'}`);
  }
}

main().catch((err) => fail(err.message));
