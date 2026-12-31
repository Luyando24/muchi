import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import crypto from 'node:crypto';
import { MIGRATION_DIR } from './env.mjs';

// Columns that PostgREST serializes as JSON numbers in the critical-query rows.
const NUMERIC_COLUMNS = {
  student_grades: new Set(['percentage']),
};

/**
 * Loads the authoritative migration snapshot so verification can run without
 * the (unreachable) live source project:
 *   - schema-audit.json: catalog/roles/RLS/grants baseline
 *   - data.sql: row counts, auth users/password fingerprint, critical query rows
 *   - storage/manifest.json: bucket configs, object metadata and checksums
 *   - source-audit.json (snapshot dir or migration/artifacts): REST relations,
 *     RPC list and Auth settings captured from the live source on 2026-12-24
 */
export async function loadBaseline(baselineDir, options = {}) {
  const dir = path.resolve(baselineDir);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new Error(`Baseline directory not found: ${dir}`);
  }
  const dataPath = path.join(dir, 'data.sql');
  if (!fs.existsSync(dataPath)) {
    throw new Error(`Baseline data.sql not found in ${dir}`);
  }
  const readJson = (file) => {
    if (!fs.existsSync(file)) return null;
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return null;
    }
  };
  const schemaAudit = readJson(path.join(dir, 'schema-audit.json'));
  const storageManifest = readJson(path.join(dir, 'storage', 'manifest.json'));
  const sourceAudit =
    readJson(path.join(dir, 'source-audit.json')) ||
    readJson(path.join(MIGRATION_DIR, 'artifacts', 'source-audit.json'));
  let schemaFunctions = null;
  const schemaSqlPath = path.join(dir, 'schema.sql');
  if (fs.existsSync(schemaSqlPath)) {
    try {
      schemaFunctions = parseSchemaFunctionDefinitions(fs.readFileSync(schemaSqlPath, 'utf8'));
    } catch {
      schemaFunctions = null;
    }
  }
  const data = await parseDataSql(dataPath, options);
  return { dir, schemaAudit, storageManifest, sourceAudit, data, schemaFunctions };
}

function findMatchingParen(text, openIndex) {
  let depth = 0;
  let quote = null;
  for (let i = openIndex; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitTopLevel(text) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let current = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim() !== '') parts.push(current);
  return parts;
}

function canonicalizeArgList(rawArgs) {
  return splitTopLevel(rawArgs)
    .map((arg) => {
      let a = arg.replace(/\s+/g, ' ').trim().toLowerCase();
      if (!a) return '';
      const defaultIdx = a.search(/\bdefault\b/);
      if (defaultIdx >= 0) a = a.slice(0, defaultIdx).trim();
      const eqIdx = a.search(/\s=\s/);
      if (eqIdx >= 0) a = a.slice(0, eqIdx).trim();
      a = a.replace(/^(inout|in|out|variadic)\s+/, '').trim();
      a = a
        .replace(/\bpublic\./g, '')
        .replace(/\s*\(\s*/g, '(')
        .replace(/\s*\)\s*/g, ')')
        .replace(/\s*,\s*/g, ', ');
      return a;
    })
    .filter(Boolean);
}

const HEADER_STARTER =
  /\b(?:returns\s+null\s+on\s+null\s+input|called\s+on\s+null\s+input|not\s+leakproof|leakproof|returns|language|security\s+(?:definer|invoker)|immutable|stable|volatile|strict|window|parallel\s+(?:safe|restricted|unsafe)|cost|rows|set)\b/gi;

function splitHeaderClauses(header) {
  const h = header.replace(/\s+/g, ' ').trim();
  if (!h) return [];
  const depth = [];
  const quoted = [];
  let d = 0;
  let quote = null;
  for (let i = 0; i < h.length; i++) {
    const ch = h[i];
    if (quote) {
      quoted[i] = true;
      depth[i] = d;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      quoted[i] = true;
      depth[i] = d;
      continue;
    }
    if (ch === '(' || ch === '[') {
      depth[i] = d;
      d++;
      continue;
    }
    if (ch === ')' || ch === ']') {
      d = Math.max(0, d - 1);
      depth[i] = d;
      continue;
    }
    depth[i] = d;
  }
  const starts = [];
  HEADER_STARTER.lastIndex = 0;
  let m;
  while ((m = HEADER_STARTER.exec(h))) {
    if (quoted[m.index] || depth[m.index] !== 0) continue;
    starts.push(m.index);
  }
  const clauses = [];
  for (let i = 0; i < starts.length; i++) {
    const end = i + 1 < starts.length ? starts[i + 1] : h.length;
    clauses.push(h.slice(starts[i], end).trim());
  }
  return clauses;
}

function parseFunctionHeader(header) {
  const out = {
    returns: '',
    language: '',
    security: 'invoker',
    volatility: 'volatile',
    strict: false,
    leakproof: false,
    window: false,
    parallel: 'unsafe',
    cost: 100,
    rows: null,
    config: [],
  };
  for (const clause of splitHeaderClauses(header)) {
    const lower = clause.toLowerCase().replace(/\s+/g, ' ').trim();
    let m;
    if ((m = /^returns\s+([\s\S]+)$/.exec(lower))) {
      out.returns = m[1]
        .replace(/\bpublic\./g, '')
        .replace(/\s*\(\s*/g, '(')
        .replace(/\s*\)\s*/g, ')')
        .replace(/\s*,\s*/g, ', ')
        .replace(/\s+/g, ' ')
        .trim();
    } else if ((m = /^language\s+(\S+)$/.exec(lower))) {
      out.language = m[1];
    } else if (/^security\s+definer$/.test(lower)) {
      out.security = 'definer';
    } else if (/^security\s+invoker$/.test(lower)) {
      out.security = 'invoker';
    } else if (/^immutable$/.test(lower)) {
      out.volatility = 'immutable';
    } else if (/^stable$/.test(lower)) {
      out.volatility = 'stable';
    } else if (/^volatile$/.test(lower)) {
      out.volatility = 'volatile';
    } else if (/^strict$/.test(lower) || /^returns\s+null\s+on\s+null\s+input$/.test(lower)) {
      out.strict = true;
    } else if (/^called\s+on\s+null\s+input$/.test(lower)) {
      out.strict = false;
    } else if (/^not\s+leakproof$/.test(lower)) {
      out.leakproof = false;
    } else if (/^leakproof$/.test(lower)) {
      out.leakproof = true;
    } else if (/^window$/.test(lower)) {
      out.window = true;
    } else if ((m = /^parallel\s+(safe|restricted|unsafe)$/.exec(lower))) {
      out.parallel = m[1];
    } else if ((m = /^cost\s+([\d.]+)$/.exec(lower))) {
      out.cost = Number(m[1]);
    } else if ((m = /^rows\s+([\d.]+)$/.exec(lower))) {
      out.rows = Number(m[1]);
    } else if ((m = /^set\s+([a-z_][\w.]*)\s*(?:to|=|from\s+current)\s*([\s\S]*)$/.exec(lower))) {
      const value = m[2].replace(/\s*,\s*/g, ', ').replace(/\s+/g, ' ').trim();
      out.config.push(`${m[1]}=${value}`);
    }
  }
  out.config.sort();
  if (out.rows === null) {
    out.rows = /^(setof\b|table\s*\()/.test(out.returns) ? 1000 : 0;
  }
  return out;
}

function canonicalizeFunctionBody(body) {
  return String(body || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/^\n+/, '')
    .replace(/\n+$/, '');
}

function buildCanonicalFunction(name, rawArgs, header, body) {
  const args = canonicalizeArgList(rawArgs);
  const parsed = parseFunctionHeader(header);
  return {
    key: `${name}(${args.join(', ')})`,
    name,
    arguments: args.join(', '),
    security_definer: parsed.security === 'definer',
    ...parsed,
    body: canonicalizeFunctionBody(body),
  };
}

/**
 * Canonicalizes a CREATE FUNCTION/`pg_get_functiondef` text into comparable
 * parts (signature, header options and body) so definitions can be compared
 * independent of dump formatting / line endings.
 */
export function canonicalizeFunctionDefinition(definitionText) {
  const src = String(definitionText || '').replace(/\r\n?/g, '\n');
  const m = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:(?:"?[A-Za-z_][A-Za-z0-9_]*"?)\.)?"?([A-Za-z_][A-Za-z0-9_]*)"?\s*\(/.exec(src);
  if (!m) return null;
  const openParen = m.index + m[0].length - 1;
  const closeParen = findMatchingParen(src, openParen);
  if (closeParen < 0) return null;
  const rawArgs = src.slice(openParen + 1, closeParen);
  const after = src.slice(closeParen + 1);
  const asMatch = /\bAS\s+(\$[A-Za-z_]*\$)/.exec(after);
  if (!asMatch) return null;
  const header = after.slice(0, asMatch.index);
  const delim = asMatch[1];
  const bodyStart = asMatch.index + asMatch[0].length;
  const bodyEnd = after.indexOf(delim, bodyStart);
  if (bodyEnd < 0) return null;
  const body = after.slice(bodyStart, bodyEnd);
  return buildCanonicalFunction(m[1].toLowerCase(), rawArgs, header, body);
}

/**
 * Extracts canonical definitions for every `CREATE FUNCTION public.*` in a
 * snapshot schema.sql (pg_dump format), keyed by `name(identity args)`.
 */
export function parseSchemaFunctionDefinitions(schemaSqlText) {
  const src = String(schemaSqlText || '').replace(/\r\n?/g, '\n');
  const map = new Map();
  const re = /CREATE\s+FUNCTION\s+public\.([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
  let m;
  while ((m = re.exec(src))) {
    const openParen = m.index + m[0].length - 1;
    const closeParen = findMatchingParen(src, openParen);
    if (closeParen < 0) continue;
    const rawArgs = src.slice(openParen + 1, closeParen);
    const after = src.slice(closeParen + 1);
    const asMatch = /\bAS\s+(\$[A-Za-z_]*\$)/.exec(after);
    if (!asMatch) continue;
    const header = after.slice(0, asMatch.index);
    const delim = asMatch[1];
    const bodyStart = asMatch.index + asMatch[0].length;
    const bodyEnd = after.indexOf(delim, bodyStart);
    if (bodyEnd < 0) continue;
    const body = after.slice(bodyStart, bodyEnd);
    const canonical = buildCanonicalFunction(m[1].toLowerCase(), rawArgs, header, body);
    map.set(canonical.key, canonical);
    re.lastIndex = closeParen + 1 + bodyEnd + delim.length;
  }
  return map;
}

function unescapeCopy(raw) {
  if (!raw.includes('\\')) return raw;
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    i++;
    const esc = raw[i];
    switch (esc) {
      case 'b': out += '\b'; break;
      case 'f': out += '\f'; break;
      case 'n': out += '\n'; break;
      case 'r': out += '\r'; break;
      case 't': out += '\t'; break;
      case 'v': out += '\v'; break;
      case '\\': out += '\\'; break;
      case 'x': {
        const hex = raw.slice(i + 1, i + 3);
        out += String.fromCharCode(parseInt(hex, 16));
        i += 2;
        break;
      }
      default: {
        if (esc >= '0' && esc <= '7') {
          let oct = esc;
          for (let k = 0; k < 2 && i + 1 < raw.length && raw[i + 1] >= '0' && raw[i + 1] <= '7'; k++) {
            oct += raw[++i];
          }
          out += String.fromCharCode(parseInt(oct, 8));
        } else if (esc !== undefined) {
          out += esc;
        }
      }
    }
  }
  return out;
}

function parseField(raw) {
  if (raw === '\\N') return null;
  return unescapeCopy(raw);
}

function parseCopyHeader(line) {
  const match = line.match(/^COPY\s+(\S+)\s+\((.+)\)\s+FROM stdin;$/);
  if (!match) return null;
  const columns = match[2].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
  return { table: match[1], columns };
}

function byIdAsc(a, b) {
  const x = String(a.id);
  const y = String(b.id);
  return x < y ? -1 : x > y ? 1 : 0;
}

function processAuthUser(line, cur, state) {
  const fields = line.split('\t');
  const value = (name) => parseField(fields[cur.idx[name]] ?? '\\N');
  const id = value('id');
  if (!id) return;
  state.total++;
  state.ids.add(id);
  const role = value('role') || 'unknown';
  state.roles[role] = (state.roles[role] || 0) + 1;
  const email = value('email');
  const phone = value('phone');
  if (email) state.withEmail++;
  if (phone) state.withPhone++;
  if (value('email_confirmed_at') || value('phone_confirmed_at')) state.confirmed++;
  const encrypted = value('encrypted_password');
  if (encrypted) state.usersWithPassword++;
  state.fingerprintPairs.push([id, `${id}:${encrypted || ''}`]);
  const metaRaw = value('raw_app_meta_data');
  let meta = null;
  if (metaRaw) {
    try {
      meta = JSON.parse(metaRaw);
    } catch {
      meta = null;
    }
  }
  const userProviders = Array.isArray(meta?.providers)
    ? meta.providers
    : meta?.provider
      ? [meta.provider]
      : [];
  for (const provider of userProviders) {
    state.providers[provider] = (state.providers[provider] || 0) + 1;
  }
}

function processCriticalRow(line, cur, rows, tableName, limit) {
  const fields = line.split('\t');
  const row = {};
  for (const column of cur.select) {
    const index = cur.idx[column];
    if (index === undefined) {
      throw new Error(`Baseline data.sql table ${cur.table} has no column "${column}"`);
    }
    const raw = parseField(fields[index] ?? '\\N');
    let value = raw;
    if (value !== null && NUMERIC_COLUMNS[tableName]?.has(column)) value = Number(value);
    row[column] = value;
  }
  if (row.id === null || row.id === undefined) return;
  if (rows.length < limit) {
    rows.push(row);
    rows.sort(byIdAsc);
  } else if (String(row.id) < String(rows[rows.length - 1].id)) {
    rows[rows.length - 1] = row;
    rows.sort(byIdAsc);
  }
}

/**
 * Streams data.sql once and derives:
 *  - tableCounts: row count per COPY block (all schemas)
 *  - auth: user summary, ID set and password-hash fingerprint (md5 over
 *          id||':'||encrypted_password ordered by id, same SQL as audit-schema)
 *  - criticalRows: top-10-by-id-ascending rows for each requested public table,
 *          shaped like the PostgREST JSON response for the critical queries
 */
export async function parseDataSql(filePath, { criticalSelects = {}, criticalLimit = 10 } = {}) {
  const tableCounts = {};
  const critical = {};
  for (const table of Object.keys(criticalSelects)) critical[table] = [];
  const authState = {
    ids: new Set(),
    roles: {},
    providers: {},
    total: 0,
    confirmed: 0,
    withEmail: 0,
    withPhone: 0,
    usersWithPassword: 0,
    fingerprintPairs: [],
    mfaUserIds: new Set(),
  };

  const stream = fs.createReadStream(filePath);
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let cur = null;
  try {
    for await (const line of rl) {
      if (!cur) {
        if (!line.startsWith('COPY ')) continue;
        const header = parseCopyHeader(line);
        if (!header) continue;
        tableCounts[header.table] = 0;
        const idx = {};
        header.columns.forEach((column, i) => {
          idx[column] = i;
        });
        let kind = null;
        let tableName = null;
        if (header.table === 'auth.users') kind = 'auth.users';
        else if (header.table === 'auth.mfa_factors') kind = 'auth.mfa_factors';
        else if (header.table.startsWith('public.')) {
          tableName = header.table.slice('public.'.length);
          if (criticalSelects[tableName] !== undefined) kind = 'critical';
        }
        cur = {
          kind,
          table: header.table,
          tableName,
          idx,
          select: kind === 'critical' ? criticalSelects[tableName] : null,
        };
        continue;
      }
      if (line === '\\.') {
        cur = null;
        continue;
      }
      tableCounts[cur.table]++;
      if (cur.kind === 'auth.users') {
        processAuthUser(line, cur, authState);
      } else if (cur.kind === 'auth.mfa_factors') {
        const fields = line.split('\t');
        const index = cur.idx.user_id;
        const userId = index === undefined ? null : parseField(fields[index] ?? '\\N');
        if (userId) authState.mfaUserIds.add(userId);
      } else if (cur.kind === 'critical') {
        processCriticalRow(line, cur, critical[cur.tableName], cur.tableName, criticalLimit);
      }
    }
  } finally {
    rl.close();
    stream.destroy();
  }

  const pairs = authState.fingerprintPairs.sort((a, b) =>
    a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0
  );
  const passwordFingerprint = crypto
    .createHash('md5')
    .update(pairs.map((p) => p[1]).join('|'), 'utf8')
    .digest('hex');
  let withMfa = 0;
  for (const userId of authState.mfaUserIds) {
    if (authState.ids.has(userId)) withMfa++;
  }

  return {
    tableCounts,
    auth: {
      summary: {
        total: authState.total,
        reported_total: authState.total,
        confirmed: authState.confirmed,
        unconfirmed: authState.total - authState.confirmed,
        with_email: authState.withEmail,
        with_phone: authState.withPhone,
        with_mfa_factors: withMfa,
        roles: authState.roles,
        providers: authState.providers,
      },
      ids: authState.ids,
      usersWithPassword: authState.usersWithPassword,
      passwordFingerprint,
    },
    criticalRows: critical,
  };
}
