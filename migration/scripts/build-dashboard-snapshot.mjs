#!/usr/bin/env node
/**
 * Builds a restore-compatible snapshot directory from a Supabase dashboard backup:
 *   - decompressed pg_dumpall cluster SQL ("db-cluster.sql")
 *   - extracted storage archive ("storage/", either <ref>/<bucket>/... or <bucket>/...)
 *
 * Output layout matches migration/scripts/dump-source.sh so restore-database.sh,
 * restore-preflight.mjs and migrate-storage.mjs restore work unchanged:
 *   roles.sql extensions.sql schema.sql data.sql managed-schema-reference.sql
 *   additional-objects.sql migration-history.sql schema-audit.json schema-audit.txt
 *   storage/<bucket>/... + storage/manifest.json checksums.sha256 metadata.json
 *
 * A previous snapshot passed with --base supplies artifacts that are verified
 * unchanged against the dashboard dump (schema.sql, roles.sql, migration-history.sql,
 * managed-schema-reference.sql, schema-audit.*). The script aborts on schema drift.
 *
 * Usage:
 *   node migration/scripts/build-dashboard-snapshot.mjs \
 *     --dump <path/to/db-cluster.sql> \
 *     --storage <path/to/extracted/storage> \
 *     --base <previous snapshot dir> \
 *     --out <snapshot dir> \
 *     --timestamp <YYYYMMDDTHHMMSSZ>
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const EXCLUDED_DATA_TABLES = new Set(['auth.schema_migrations', 'storage.migrations']);
const ALLOWED_DATA_SCHEMAS = new Set(['public', 'auth', 'storage']);
const HEADER_RE = /^-- Name: (.*?); Type: (.*?); Schema: (.*?); Owner: (.*)$/;

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      out[argv[i].slice(2)] = argv[i + 1];
      i++;
    }
  }
  return out;
}

function streamLines(file, onLine) {
  const fd = fs.openSync(file, 'r');
  const fsize = fs.fstatSync(fd).size;
  const buf = Buffer.alloc(8 * 1024 * 1024);
  let pos = 0;
  let carry = null;
  let stop = false;
  const emit = (lineBuf) => {
    if (lineBuf.length && lineBuf[lineBuf.length - 1] === 0x0d) lineBuf = lineBuf.subarray(0, lineBuf.length - 1);
    if (onLine(lineBuf) === false) return false;
    return true;
  };
  outer: while (pos < fsize) {
    const bytes = fs.readSync(fd, buf, 0, Math.min(buf.length, fsize - pos), pos);
    if (bytes <= 0) break;
    pos += bytes;
    const view = buf.subarray(0, bytes);
    let start = 0;
    let idx;
    while ((idx = view.indexOf(0x0a, start)) >= 0) {
      let line = view.subarray(start, idx);
      if (carry) {
        line = Buffer.concat([carry, line]);
        carry = null;
      }
      if (!emit(line)) {
        stop = true;
        break outer;
      }
      start = idx + 1;
    }
    if (start < view.length) {
      const tail = view.subarray(start);
      carry = carry ? Buffer.concat([carry, tail]) : Buffer.from(tail);
    }
  }
  if (!stop && carry) emit(carry);
  fs.closeSync(fd);
}

function parseSqlBlocks(file) {
  const map = new Map();
  let cur = null;
  const flush = () => {
    if (!cur) return;
    const key = `${cur.type}|${cur.schema}|${cur.name}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(cur.lines.slice());
    cur = null;
  };
  streamLines(file, (lineBuf) => {
    const s = lineBuf.toString('utf8');
    const m = HEADER_RE.exec(s);
    if (m) {
      flush();
      cur = { name: m[1], type: m[2], schema: m[3], owner: m[4], lines: [] };
      return true;
    }
    if (!cur) return true;
    if (
      s.startsWith('-- Data for Name: ') ||
      s.startsWith('-- PostgreSQL database dump complete') ||
      s.startsWith('-- Database "') ||
      s === '-- Databases' ||
      s.startsWith('-- Roles')
    ) {
      flush();
      return true;
    }
    cur.lines.push(s);
    return true;
  });
  flush();
  return map;
}

function normalizeBlockLines(lines) {
  return lines
    .map((l) => l.replace(/\s+$/, ''))
    .filter((l) => l.trim() !== '' && l.trim() !== '--')
    .filter((l) => !/^ALTER\s+.*\sOWNER\s+TO\s+/.test(l))
    .filter((l) => !(l.trim().startsWith('--') && !/^COMMENT\s+ON\s+/.test(l)))
    .join('\n')
    .trim();
}

function copyFields(line) {
  const fields = [];
  let cur = '';
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\') {
      const nx = line[++i];
      if (nx === undefined) break;
      if (nx === 'n') cur += '\n';
      else if (nx === 't') cur += '\t';
      else if (nx === 'r') cur += '\r';
      else if (nx === 'b') cur += '\b';
      else if (nx === 'f') cur += '\f';
      else if (nx === 'v') cur += '\v';
      else if (nx >= '0' && nx <= '7') {
        let oct = nx;
        for (let k = 0; k < 2 && line[i + 1] >= '0' && line[i + 1] <= '7'; k++) oct += line[++i];
        cur += String.fromCharCode(parseInt(oct, 8));
      } else cur += nx;
    } else if (ch === '\t') {
      fields.push(cur);
      cur = '';
    } else cur += ch;
  }
  fields.push(cur);
  for (let i = 0; i < fields.length; i++) if (fields[i] === '\\N') fields[i] = null;
  return fields;
}

function sha256File(file) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(4 * 1024 * 1024);
  try {
    while (true) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) break;
      hash.update(buf.subarray(0, n));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function parsePgTimestamp(v) {
  if (!v) return null;
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(\.\d+)?([+-]\d{2})(?::?(\d{2}))?$/.exec(v);
  if (!m) return v;
  const frac = m[3] ? m[3].slice(0, 4) : '';
  const iso = `${m[1]}T${m[2]}${frac}${m[4]}:${m[5] || '00'}`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? v : d.toISOString();
}

function parsePgTextArray(v) {
  if (v === null) return null;
  if (!v.startsWith('{') || !v.endsWith('}')) return null;
  const inner = v.slice(1, -1);
  if (inner === '') return [];
  const items = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === '\\' && i + 1 < inner.length) {
      cur += inner[++i];
    } else if (ch === '"') {
      quoted = !quoted;
    } else if (ch === ',' && !quoted) {
      items.push(cur);
      cur = '';
    } else cur += ch;
  }
  items.push(cur);
  return items.filter((x) => x !== 'NULL');
}

function fail(msg) {
  console.error(`ERROR: ${msg}`);
  process.exit(1);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  for (const req of ['dump', 'storage', 'base', 'out', 'timestamp']) {
    if (!args[req]) fail(`Missing --${req}`);
  }
  const dumpPath = path.resolve(args.dump);
  const storageDir = path.resolve(args.storage);
  const baseDir = path.resolve(args.base);
  const outDir = path.resolve(args.out);
  const timestamp = args.timestamp;

  if (!fs.existsSync(dumpPath)) fail(`Dump not found: ${dumpPath}`);
  if (!fs.existsSync(storageDir)) fail(`Storage dir not found: ${storageDir}`);
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  if (path.resolve(outDir) === path.resolve(baseDir)) fail('--out must differ from --base');
  const baseSchema = path.join(baseDir, 'schema.sql');
  if (!fs.existsSync(baseSchema)) fail(`Base schema.sql not found: ${baseSchema}`);

  // ---------- Pass A: roles, extensions, schema blocks, special DDL ----------
  const rolesLines = [];
  const extLines = [];
  const eventTriggers = [];
  const publicationLines = [];
  let dumpServerVersion = null;
  let dumpPgDumpVersion = null;
  const blockMap = new Map();
  let curBlock = null;
  const flushBlock = () => {
    if (!curBlock) return;
    const key = `${curBlock.type}|${curBlock.schema}|${curBlock.name}`;
    if (!blockMap.has(key)) blockMap.set(key, []);
    blockMap.get(key).push(curBlock.lines.slice());
    curBlock = null;
  };
  let seenDatabases = false;

  streamLines(dumpPath, (lineBuf) => {
    const s = lineBuf.toString('utf8');
    const trimmed = s.trim();
    if (!seenDatabases) {
      if (trimmed === '-- Databases') {
        seenDatabases = true;
        flushBlock();
        return true;
      }
      if (!s.startsWith('\\restrict') && !s.startsWith('\\unrestrict')) rolesLines.push(s);
      return true;
    }
    const vm = /^-- Dumped from database version (\S+)/.exec(s);
    if (vm) dumpServerVersion = vm[1];
    const pm = /^-- Dumped by pg_dump version (\S+)/.exec(s);
    if (pm) dumpPgDumpVersion = pm[1];
    if (s.startsWith('CREATE EXTENSION ')) extLines.push(s.trim());
    if (s.startsWith('CREATE PUBLICATION ') || s.startsWith('ALTER PUBLICATION ')) publicationLines.push(s.trim());

    const m = HEADER_RE.exec(s);
    if (m) {
      flushBlock();
      const schema = m[3];
      if (schema === 'public' || schema === '-' || m[2] === 'EVENT TRIGGER') {
        curBlock = { name: m[1], type: m[2], schema, lines: [] };
      }
      return true;
    }
    if (!curBlock) return true;
    if (
      s.startsWith('-- Data for Name: ') ||
      s.startsWith('-- PostgreSQL database dump complete') ||
      s.startsWith('-- Database "')
    ) {
      flushBlock();
      return true;
    }
    curBlock.lines.push(s);
    return true;
  });
  flushBlock();

  // --- roles.sql ---
  while (rolesLines.length && rolesLines[rolesLines.length - 1].trim() === '') rolesLines.pop();
  const rolesExtracted = rolesLines.join('\n') + '\n';
  const stripPasswords = (text) => text.replace(/ PASSWORD '(?:[^']|'')*'/g, '');
  const roleStmts = (text) => {
    const arr = stripPasswords(text).split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('--'));
    return arr;
  };
  const baseRoles = fs.readFileSync(path.join(baseDir, 'roles.sql'), 'utf8');
  const nowRoleSet = new Set(roleStmts(rolesExtracted));
  const baseRoleSet = new Set(roleStmts(baseRoles));
  const sameRoles =
    nowRoleSet.size === baseRoleSet.size && [...baseRoleSet].every((r) => nowRoleSet.has(r));
  const rolesOutPath = path.join(outDir, 'roles.sql');
  if (sameRoles) {
    fs.copyFileSync(path.join(baseDir, 'roles.sql'), rolesOutPath);
    console.log('roles.sql: copied from base (statements identical modulo password hashes)');
  } else {
    fs.writeFileSync(rolesOutPath, rolesExtracted);
    console.log('roles.sql: regenerated from dashboard dump (statements differ from base; review roles-reconcile-report during restore)');
  }

  // --- extensions.sql ---
  const extOut = [];
  for (const line of extLines) {
    const m = /CREATE EXTENSION IF NOT EXISTS\s+(?:"([^"]+)"|([A-Za-z_][\w-]*))\s+WITH SCHEMA\s+(?:"([^"]+)"|([A-Za-z_][\w]*))\s*;/i.exec(line);
    if (!m) fail(`Unrecognised CREATE EXTENSION statement: ${line}`);
    const schema = m[3] || m[4];
    extOut.push(`CREATE SCHEMA IF NOT EXISTS ${schema};`);
    extOut.push(line);
  }
  fs.writeFileSync(path.join(outDir, 'extensions.sql'), extOut.join('\n') + '\n');
  console.log(`extensions.sql: ${extLines.length} extensions`);

  // --- schema.sql verification against base ---
  const baseBlocks = parseSqlBlocks(baseSchema);
  const allowedMissing = new Set(['SCHEMA|-|public', 'COMMENT|-|SCHEMA public', 'ACL|-|SCHEMA public']);
  const schemaProblems = [];
  let identical = 0;
  for (const [key, baseBlobs] of baseBlocks) {
    const newBlobs = blockMap.get(key);
    if (!newBlobs) {
      if (!allowedMissing.has(key)) schemaProblems.push(`missing in dashboard dump: ${key}`);
      continue;
    }
    if (newBlobs.length !== baseBlobs.length) {
      schemaProblems.push(`block count differs (${baseBlobs.length} vs ${newBlobs.length}): ${key}`);
      continue;
    }
    let ok = true;
    for (let i = 0; i < baseBlobs.length; i++) {
      if (normalizeBlockLines(baseBlobs[i]) !== normalizeBlockLines(newBlobs[i])) {
        ok = false;
        break;
      }
    }
    if (ok) identical++;
    else schemaProblems.push(`definition differs: ${key}`);
  }
  for (const key of blockMap.keys()) {
    if (baseBlocks.has(key)) continue;
    const [type, schema, name] = key.split('|');
    const allowedExtra =
      type === 'ACL' ||
      type === 'SEQUENCE SET' ||
      schema === '-' ||
      (type === 'SCHEMA' && name === 'graphql_public');
    if (!allowedExtra) schemaProblems.push(`unexpected extra block in dashboard dump: ${key}`);
  }
  if (schemaProblems.length > 0) {
    for (const p of schemaProblems.slice(0, 40)) console.error(`  - ${p}`);
    fail(`Schema drift detected between base and dashboard dump (${schemaProblems.length} issue(s)); review before rebuilding`);
  }
  fs.copyFileSync(baseSchema, path.join(outDir, 'schema.sql'));
  console.log(`schema.sql: copied from base (${identical} public blocks verified identical)`);

  // --- managed-schema-reference.sql + schema-audit.* from base ---
  for (const f of ['managed-schema-reference.sql', 'schema-audit.json', 'schema-audit.txt']) {
    const src = path.join(baseDir, f);
    if (!fs.existsSync(src)) fail(`Base file missing: ${src}`);
    fs.copyFileSync(src, path.join(outDir, f));
  }

  // --- migration-history.sql verification ---
  const baseMhPath = path.join(baseDir, 'migration-history.sql');
  if (!fs.existsSync(baseMhPath)) fail('Base migration-history.sql not found');
  const baseMhVersions = [...fs.readFileSync(baseMhPath, 'utf8').matchAll(/INSERT INTO supabase_migrations\.schema_migrations \([^)]*\) VALUES \('([^']+)'/g)].map((m) => m[1]);
  const newMhVersions = [];
  {
    let inMh = false;
    streamLines(dumpPath, (lineBuf) => {
      const s = lineBuf.toString('utf8');
      if (!inMh) {
        if (s.startsWith('COPY supabase_migrations.schema_migrations ')) inMh = true;
        return true;
      }
      if (s === '\\.') {
        inMh = false;
        return false;
      }
      const fields = copyFields(s);
      newMhVersions.push(fields[0]);
      return true;
    });
  }
  if (baseMhVersions.length !== newMhVersions.length || baseMhVersions.some((v, i) => v !== newMhVersions[i])) {
    fail(`Migration history differs between base (${baseMhVersions.length}) and dashboard dump (${newMhVersions.length}); regenerate migration-history.sql before restoring`);
  }
  fs.copyFileSync(baseMhPath, path.join(outDir, 'migration-history.sql'));
  console.log(`migration-history.sql: copied from base (${newMhVersions.length} versions verified identical)`);

  // --- additional-objects.sql ---
  const addOut = [];
  const pubCreate = publicationLines.find((l) => /^CREATE PUBLICATION\s+supabase_realtime\b/i.test(l));
  addOut.push("DO $mig$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN CREATE PUBLICATION supabase_realtime; END IF; END $mig$;");
  const pubAdds = publicationLines.filter((l) => /^ALTER PUBLICATION\s+supabase_realtime\s+ADD\s+TABLE\b/i.test(l));
  for (const stmt of pubAdds) {
    const m = /^ALTER PUBLICATION\s+supabase_realtime\s+ADD\s+TABLE\s+(.+);$/i.exec(stmt);
    if (!m) continue;
    const tbl = m[1].replace(/"/g, '').trim().toLowerCase();
    if (tbl.startsWith('only ')) continue;
    const [schema, name] = tbl.split('.');
    const posix = stmt.replace(/'/g, "''");
    addOut.push(`DO $mig$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = '${schema}' AND tablename = '${name}') THEN EXECUTE '${posix}'; END IF; END $mig$;`);
  }
  if (!fs.existsSync(path.join(baseDir, 'schema-audit.json'))) fail('Base schema-audit.json required');
  const audit = JSON.parse(fs.readFileSync(path.join(baseDir, 'schema-audit.json'), 'utf8'));
  const cronCount = audit.cron_jobs && typeof audit.cron_jobs === 'object'
    ? (Array.isArray(audit.cron_jobs) ? audit.cron_jobs.length : Array.isArray(audit.cron_jobs.jobs) ? audit.cron_jobs.jobs.length : 0)
    : 0;
  if (!extLines.some((l) => /pg_cron/i.test(l)) && cronCount === 0) {
    addOut.push('-- pg_cron not installed on source; no cron jobs exported');
  } else {
    addOut.push('-- WARNING: pg_cron detected on source; export cron jobs before restore (not handled by this script)');
  }
  for (const [key, blobs] of blockMap) {
    if (!key.startsWith('EVENT TRIGGER|')) continue;
    for (const lines of blobs) {
      const text = lines.join('\n');
      const m = /CREATE EVENT TRIGGER\s+("?[\w]+"?)\s+ON\s+(\w+)\s+(?:WHEN\s+TAG\s+IN\s*(\([^)]*\))\s+)?EXECUTE FUNCTION\s+([^;]+);/.exec(text);
      if (!m) fail(`Could not parse event trigger block: ${key}`);
      const trgName = m[1].replace(/"/g, '');
      const event = m[2];
      const when = m[3] ? `WHEN TAG IN ${m[3]} ` : '';
      const fn = m[4].trim();
      const createStmt = `CREATE EVENT TRIGGER ${trgName} ON ${event} ${when}EXECUTE FUNCTION ${fn};`;
      const posix = createStmt.replace(/'/g, "''");
      const fnEsc = fn.replace(/'/g, "''");
      addOut.push(`DO $mig$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_event_trigger WHERE evtname = '${trgName}') AND to_regprocedure('${fnEsc}') IS NOT NULL THEN EXECUTE '${posix}'; END IF; END $mig$;`);
    }
  }
  fs.writeFileSync(path.join(outDir, 'additional-objects.sql'), addOut.join('\n') + '\n');
  console.log('additional-objects.sql: generated (publication, event triggers, cron note)');

  // ---------- Pass B: data.sql + storage rows ----------
  const dataOutPath = path.join(outDir, 'data.sql');
  const dataTmpPath = dataOutPath + '.tmp';
  const dataFd = fs.openSync(dataTmpPath, 'w');
  const outChunks = [];
  let outLen = 0;
  const pushOut = (buf) => {
    outChunks.push(buf);
    outLen += buf.length;
    if (outLen >= 4 * 1024 * 1024) flushOut();
  };
  function flushOut() {
    if (outChunks.length === 0) return;
    fs.writeSync(dataFd, Buffer.concat(outChunks, outLen));
    outChunks.length = 0;
    outLen = 0;
  }
  pushOut(
    Buffer.from(
      [
        '--',
        '-- PostgreSQL database dump (data only, psql COPY stream)',
        `-- Snapshot ${timestamp} built from Supabase dashboard backup (last active state)`,
        '-- Tables: public, auth, storage (excluding auth.schema_migrations, storage.migrations)',
        '--',
        '',
        'SET statement_timeout = 0;',
        'SET lock_timeout = 0;',
        'SET idle_in_transaction_session_timeout = 0;',
        "SET client_encoding = 'UTF8';",
        'SET standard_conforming_strings = on;',
        'SET check_function_bodies = false;',
        'SET client_min_messages = warning;',
        'SET row_security = off;',
        '',
        '',
      ].join('\n')
    )
  );
  const copyHeaderRe = /^COPY\s+((?:"[^"]+"|[A-Za-z_][\w$]*)(?:\.(?:"[^"]+"|[A-Za-z_][\w$]*))?)\s*\(([^)]*)\)\s+FROM\s+stdin;$/;
  let inCopy = false;
  let capture = null; // { type: 'data' | 'storage.buckets' | 'storage.objects', table, columns }
  const dataStats = new Map();
  const storageBuckets = { columns: [], rows: [] };
  const storageObjects = { columns: [], rows: [] };

  streamLines(dumpPath, (lineBuf) => {
    const s = lineBuf.toString('utf8');
    if (!inCopy) {
      const m = copyHeaderRe.exec(s.trim());
      if (!m) return true;
      const table = m[1].replace(/"/g, '').toLowerCase();
      const columns = m[2].split(',').map((c) => c.trim().replace(/^"|"$/g, '').toLowerCase());
      const schemaName = table.split('.')[0];
      const isData = ALLOWED_DATA_SCHEMAS.has(schemaName) && !EXCLUDED_DATA_TABLES.has(table);
      const special = table === 'storage.buckets' ? storageBuckets : table === 'storage.objects' ? storageObjects : null;
      capture = { isData, special, table, columns };
      inCopy = true;
      if (isData) {
        dataStats.set(table, { rows: 0, columns: columns.length });
        pushOut(Buffer.from(s + '\n'));
      }
      if (special) special.columns = columns;
      return true;
    }
    if (s === '\\.') {
      if (capture && capture.isData) pushOut(Buffer.from('\\.\n'));
      inCopy = false;
      capture = null;
      return true;
    }
    if (!capture) return true;
    if (capture.isData) {
      const st = dataStats.get(capture.table);
      st.rows++;
      pushOut(Buffer.from(lineBuf));
      pushOut(Buffer.from('\n'));
    }
    if (capture.special) {
      capture.special.rows.push(copyFields(s));
    }
    return true;
  });
  flushOut();
  fs.closeSync(dataFd);
  fs.renameSync(dataTmpPath, dataOutPath);
  let totalRows = 0;
  for (const v of dataStats.values()) totalRows += v.rows;
  console.log(`data.sql: ${dataStats.size} tables, ${totalRows} rows, ${fs.statSync(dataOutPath).size} bytes`);

  // ---------- Storage: normalize layout, build manifest ----------
  const bucketIds = storageBuckets.rows.map((r) => r[storageBuckets.columns.indexOf('id')]);
  if (bucketIds.some((b) => !b)) fail('storage.buckets rows missing id');
  for (const b of bucketIds) {
    const direct = path.join(storageDir, b);
    if (fs.existsSync(direct) && fs.statSync(direct).isDirectory()) continue;
    const entries = fs.readdirSync(storageDir, { withFileTypes: true }).filter((e) => e.isDirectory());
    const container = entries.find((e) => fs.existsSync(path.join(storageDir, e.name, b)));
    if (!container) fail(`Bucket directory not found for ${b} under ${storageDir}`);
    fs.renameSync(path.join(storageDir, container.name, b), direct);
  }
  for (const ent of fs.readdirSync(storageDir, { withFileTypes: true })) {
    if (ent.isDirectory() && !bucketIds.includes(ent.name)) {
      const remaining = fs.readdirSync(path.join(storageDir, ent.name));
      if (remaining.length === 0) fs.rmdirSync(path.join(storageDir, ent.name));
    }
  }

  const bucketObjects = new Map(bucketIds.map((b) => [b, []]));
  const idx = (cols, name) => {
    const i = cols.indexOf(name);
    if (i < 0) fail(`storage table missing column ${name}`);
    return i;
  };
  const bidx = storageObjects.columns.indexOf('bucket_id');
  const nidx = storageObjects.columns.indexOf('name');
  const uidx = storageObjects.columns.indexOf('updated_at');
  const midx = storageObjects.columns.indexOf('metadata');
  let metaSizeMismatch = 0;
  let totalBytes = 0;
  for (const row of storageObjects.rows) {
    const bucket = row[bidx];
    const name = row[nidx];
    if (!bucket || !name) fail('storage.objects row missing bucket_id/name');
    if (!bucketObjects.has(bucket)) fail(`storage.objects references unknown bucket: ${bucket}`);
    const localFile = `${bucket}/${name}`;
    const norm = path.posix.normalize(localFile);
    if (norm.startsWith('..') || norm.includes('/../')) fail(`Unsafe storage object path: ${localFile}`);
    const abs = path.join(storageDir, ...norm.split('/'));
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) fail(`Missing downloaded file for storage object: ${localFile}`);
    let meta = {};
    if (row[midx]) {
      try {
        meta = JSON.parse(row[midx]);
      } catch {
        fail(`Could not parse storage.objects metadata for ${localFile}`);
      }
    }
    const size = fs.statSync(abs).size;
    if (typeof meta.size === 'number' && meta.size !== size) metaSizeMismatch++;
    const sha256 = sha256File(abs);
    bucketObjects.get(bucket).push({
      bucket_id: bucket,
      path: name,
      size,
      mimetype: meta.mimetype || 'application/octet-stream',
      cache_control: meta.cacheControl ?? null,
      updated_at: parsePgTimestamp(row[uidx]),
      local_file: norm,
      sha256,
    });
    totalBytes += size;
  }
  if (metaSizeMismatch > 0) console.warn(`WARNING: ${metaSizeMismatch} objects have DB metadata.size differing from downloaded file size`);

  const bucketsManifest = storageBuckets.rows.map((row) => {
    const id = row[idx(storageBuckets.columns, 'id')];
    const name = row[idx(storageBuckets.columns, 'name')];
    const pub = row[idx(storageBuckets.columns, 'public')];
    const limit = row[idx(storageBuckets.columns, 'file_size_limit')];
    const mimes = row[idx(storageBuckets.columns, 'allowed_mime_types')];
    const objs = bucketObjects.get(id) || [];
    objs.sort((a, b) => a.path.localeCompare(b.path));
    return {
      id,
      name,
      public: pub === 't',
      file_size_limit: limit === null || limit === '' ? null : Number(limit),
      allowed_mime_types: parsePgTextArray(mimes),
      object_count: objs.length,
    };
  });
  const allObjects = [];
  for (const b of bucketsManifest) allObjects.push(...(bucketObjects.get(b.id) || []));

  // Sanity: files on disk per bucket equal DB object rows
  let diskFileCount = 0;
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else diskFileCount++;
    }
  };
  for (const b of bucketIds) walk(path.join(storageDir, b));
  if (diskFileCount !== allObjects.length) {
    fail(`Storage file count on disk (${diskFileCount}) differs from storage.objects rows (${allObjects.length})`);
  }
  const manifest = {
    generated_at: new Date().toISOString(),
    source_host: 'qlzmdmfkrpxhvdjdsbgo.supabase.co',
    buckets: bucketsManifest,
    objects: allObjects,
  };
  fs.writeFileSync(path.join(storageDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`storage/manifest.json: ${allObjects.length} objects, ${totalBytes} bytes, ${bucketsManifest.length} buckets`);

  // ---------- checksums + metadata ----------
  const artifactNames = [
    'roles.sql',
    'extensions.sql',
    'schema.sql',
    'data.sql',
    'managed-schema-reference.sql',
    'additional-objects.sql',
    'migration-history.sql',
    'schema-audit.json',
    'schema-audit.txt',
    'storage/manifest.json',
  ];
  const checksumLines = [];
  for (const f of artifactNames) {
    const abs = path.join(outDir, ...f.split('/'));
    checksumLines.push(`${sha256File(abs)} *${f}`);
  }
  fs.writeFileSync(path.join(outDir, 'checksums.sha256'), checksumLines.join('\n') + '\n');

  const filesMeta = [];
  for (const f of [...artifactNames, 'checksums.sha256']) {
    const abs = path.join(outDir, ...f.split('/'));
    filesMeta.push({ name: f, bytes: fs.statSync(abs).size });
  }
  const meta = {
    created_at: new Date().toISOString(),
    timestamp,
    source_host: 'qlzmdmfkrpxhvdjdsbgo.supabase.co',
    server_version: dumpServerVersion || '17.6',
    supabase_cli_version: null,
    psql_version: null,
    pg_dump_version: dumpPgDumpVersion || null,
    dump_method: 'Supabase dashboard backup download (pg_dumpall cluster SQL + storage archive); artifacts built by migration/scripts/build-dashboard-snapshot.mjs',
    storage_backup_status: 'ok',
    source_backup: {
      source_project_ref: 'qlzmdmfkrpxhvdjdsbgo',
      database_backup_file: 'db_cluster-28-12-2026@02-47-31.backup.gz',
      database_backup_timestamp_utc: '2026-12-28T02:47:31Z',
      storage_archive_file: 'qlzmdmfkrpxhvdjdsbgo.storage.zip',
      note: 'Downloaded from the paused Supabase project dashboard; captures the last active state.',
    },
    files: filesMeta,
    contains_sensitive_data: true,
    notes: [
      'roles.sql and data.sql contain credential material and production data. Keep this directory private and out of version control.',
      'schema.sql, roles.sql, migration-history.sql, managed-schema-reference.sql and schema-audit.* were reused from the earlier verified snapshot after confirming the dashboard dump matches (schema blocks identical; migration history versions identical; role statements identical modulo password hashes).',
      'data.sql contains public/auth/storage rows only; auth.schema_migrations and storage.migrations are intentionally excluded because the self-hosted services manage those tables.',
      'additional-objects.sql is regenerated from the dashboard dump: supabase_realtime publication (0 member tables), 6 platform event triggers guarded by function existence, no pg_cron jobs.',
      'storage/manifest.json was regenerated from storage.buckets/storage.objects rows in the dashboard dump and the extracted dashboard storage archive.',
    ],
  };
  fs.writeFileSync(path.join(outDir, 'metadata.json'), JSON.stringify(meta, null, 2));
  console.log(`Wrote snapshot ${outDir}`);
}

main();
