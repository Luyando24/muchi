#!/usr/bin/env node
/**
 * Automated migration verification: compares the source Supabase Cloud project
 * with the self-hosted destination across REST/PostgREST schema, row counts,
 * Auth, Storage (config + metadata + content checksums) and, when DB URLs are
 * provided, the full database catalog, RLS, grants, triggers, functions,
 * extensions, roles, row counts and auth password-hash fingerprint.
 *
 * Writes:
 *   migration/artifacts/verification-report.json
 *   migration/verification-report.md
 *
 * Exit code: 0 only when overall_status === "passed". "failed" or "incomplete"
 * both exit 1 so a failed/incomplete check can never be mistaken for success.
 *
 * Env:
 *   Source: SOURCE_SUPABASE_URL (or VITE_SUPABASE_URL), SOURCE_SUPABASE_SERVICE_ROLE_KEY
 *           (or SUPABASE_SERVICE_ROLE_KEY), optional SOURCE_DB_URL
 *   Dest:   SELF_HOSTED_SUPABASE_URL, SELF_HOSTED_SUPABASE_SERVICE_ROLE_KEY,
 *           optional SELF_HOSTED_DB_URL
 *   Tuning: VERIFY_STORAGE_SAMPLE (default 10), VERIFY_STORAGE_DEEP=1,
 *           VERIFY_AUTH_CONCURRENCY (default 4)
 *
 * Baseline mode (used when the live source project is unreachable):
 *   node verify-migration.mjs --baseline migration/backups/source/<snapshot-id>
 *   or VERIFY_BASELINE_DIR=<snapshot-id or path>
 *   Compares the self-hosted destination against the authoritative snapshot
 *   (schema-audit.json, data.sql, storage/manifest.json) plus
 *   migration/artifacts/source-audit.json instead of querying the live source.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { MIGRATION_DIR, REPO_ROOT, loadMigrationEnv, redact, rel } from './lib/env.mjs';
import { loadBaseline, canonicalizeFunctionDefinition } from './lib/baseline.mjs';
import { runSchemaAudit } from './schema-audit.mjs';

loadMigrationEnv();

const argv = process.argv.slice(2);
function argValue(flag) {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] || '' : '';
}
const BASELINE_ARG = argValue('--baseline') || process.env.VERIFY_BASELINE_DIR || '';
const BASELINE_MODE = Boolean(BASELINE_ARG);
const BASELINE_DIR = BASELINE_MODE ? path.resolve(BASELINE_ARG) : '';
let baseline = null;

const SOURCE_URL = (
  process.env.SOURCE_SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  ''
).replace(/\/+$/, '');
const SOURCE_KEY =
  process.env.SOURCE_SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  '';
const DEST_URL = (process.env.SELF_HOSTED_SUPABASE_URL || '').replace(/\/+$/, '');
const DEST_KEY = process.env.SELF_HOSTED_SUPABASE_SERVICE_ROLE_KEY || '';
const SOURCE_DB_URL = process.env.SOURCE_DB_URL || '';
const DEST_DB_URL = process.env.SELF_HOSTED_DB_URL || '';
const STORAGE_SAMPLE = Math.max(0, Number(process.env.VERIFY_STORAGE_SAMPLE || 10));
const STORAGE_DEEP = process.env.VERIFY_STORAGE_DEEP === '1';
const AUTH_CONCURRENCY = Math.max(1, Number(process.env.VERIFY_AUTH_CONCURRENCY || 4));

// Runtime activity tables that grow naturally while the app runs against the
// destination (auth logins/sessions, scheduled reminder email dispatch).
// Destination growth beyond the snapshot is benign; any shrink stays critical.
const AUTH_ACTIVITY_TABLES = new Set([
  'auth.sessions',
  'auth.refresh_tokens',
  'auth.audit_log_entries',
  'auth.mfa_amr_claims',
  'auth.one_time_tokens',
  'auth.flow_state',
]);
const APPEND_ONLY_LOG_TABLES = new Set(['public.email_logs']);
function isRuntimeActivityTable(table) {
  return AUTH_ACTIVITY_TABLES.has(table) || APPEND_ONLY_LOG_TABLES.has(table);
}

const report = {
  generated_at: new Date().toISOString(),
  mode: BASELINE_MODE ? 'baseline' : 'live',
  baseline_dir: BASELINE_MODE ? rel(BASELINE_DIR) : null,
  source_host: BASELINE_MODE ? `baseline:${path.basename(BASELINE_DIR)}` : hostOf(SOURCE_URL),
  destination_host: hostOf(DEST_URL),
  overall_status: 'incomplete',
  summary: { passed: 0, failed: 0, incomplete: 0 },
  critical_failures: [],
  warnings: [],
  missing_inputs: [],
  manual_actions: [],
  sections: {},
};

function hostOf(url) {
  try {
    return url ? new URL(url).hostname : null;
  } catch {
    return 'invalid-url';
  }
}

function log(message) {
  console.log(redact(message));
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = canonicalize(value[key]);
    return out;
  }
  return value;
}

function digestRows(rows) {
  return sha256(Buffer.from(JSON.stringify(canonicalize(rows))));
}

function newSection(name) {
  const section = { name, status: 'passed', failures: [], warnings: [], notes: [] };
  report.sections[name] = section;
  return section;
}

function sectionFailure(section, message) {
  section.failures.push(message);
  report.critical_failures.push({ section: section.name, message });
}

function sectionWarning(section, message) {
  section.warnings.push(message);
  report.warnings.push({ section: section.name, message });
}

function sectionNote(section, message) {
  section.notes.push(message);
}

function finalizeSection(section) {
  section.status = section.failures.length > 0 ? 'failed' : 'passed';
}

async function mapConcurrent(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length || 1) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 60000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url, key, timeoutMs = 60000) {
  const res = await fetchWithTimeout(
    url,
    { headers: { apikey: key, Authorization: `Bearer ${key}` } },
    timeoutMs
  );
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return { ok: res.ok, status: res.status, headers: res.headers, body, text };
}

// ---------------------------------------------------------------------------
// 1. PostgREST OpenAPI + row counts
// ---------------------------------------------------------------------------
async function fetchOpenApi(baseUrl, key) {
  const res = await fetchJson(`${baseUrl}/rest/v1/`, key, 90000);
  if (!res.ok || !res.body) throw new Error(`OpenAPI request failed (HTTP ${res.status})`);
  return res.body;
}

function classifyOpenApi(openApi) {
  const paths = Object.keys(openApi.paths || {});
  return {
    relations: paths
      .filter((p) => p !== '/' && !p.startsWith('/rpc/'))
      .map((p) => p.replace(/^\//, ''))
      .sort(),
    rpc: paths
      .filter((p) => p.startsWith('/rpc/'))
      .map((p) => p.slice('/rpc/'.length))
      .sort(),
  };
}

async function countRelation(baseUrl, key, relation) {
  const attempt = async (mode) => {
    try {
      const res = await fetchWithTimeout(
        `${baseUrl}/rest/v1/${relation}?select=*`,
        {
          method: 'HEAD',
          headers: {
            apikey: key,
            Authorization: `Bearer ${key}`,
            Prefer: `count=${mode}`,
            Range: '0-0',
          },
        },
        60000
      );
      const contentRange = res.headers.get('content-range') || '';
      const match = contentRange.match(/\/(\d+|\*)$/);
      const count = match && match[1] !== '*' ? Number(match[1]) : null;
      return {
        status: res.status,
        ok: res.ok || res.status === 206,
        count,
        mode,
      };
    } catch (err) {
      return { status: 0, ok: false, count: null, mode, error: redact(err.message) };
    }
  };

  const exact = await attempt('exact');
  if (exact.ok && exact.count !== null) return { exists: true, count: exact.count, count_type: 'exact' };
  if (exact.status === 404) return { exists: false, count: null, error: 'HTTP 404' };
  if (exact.status === 401 || exact.status === 403) {
    return { exists: true, count: null, error: `HTTP ${exact.status}` };
  }
  const estimated = await attempt('estimated');
  if (estimated.ok && estimated.count !== null) {
    return { exists: true, count: estimated.count, count_type: 'estimated' };
  }
  // Distinguish "relation does not exist" from "count too expensive" with a 1-row GET.
  try {
    const res = await fetchWithTimeout(
      `${baseUrl}/rest/v1/${relation}?select=*&limit=1`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` } },
      60000
    );
    if (res.status === 404) return { exists: false, count: null, error: 'HTTP 404' };
    return {
      exists: res.ok,
      count: null,
      error: `count unavailable (HTTP ${exact.status || estimated.status || res.status})`,
    };
  } catch (err) {
    return { exists: true, count: null, error: redact(err.message) };
  }
}

async function checkApiSchema() {
  const section = newSection('api_schema_and_counts');
  if (BASELINE_MODE) return checkApiSchemaBaseline(section);
  let srcOpen;
  let dstOpen;
  try {
    srcOpen = await fetchOpenApi(SOURCE_URL, SOURCE_KEY);
    dstOpen = await fetchOpenApi(DEST_URL, DEST_KEY);
  } catch (err) {
    sectionFailure(section, `OpenAPI fetch failed: ${redact(err.message)}`);
    finalizeSection(section);
    return;
  }

  const src = classifyOpenApi(srcOpen);
  const dst = classifyOpenApi(dstOpen);

  const diffSet = (srcList, dstList) => {
    const s = new Set(srcList);
    const d = new Set(dstList);
    return {
      missing: srcList.filter((x) => !d.has(x)),
      extra: dstList.filter((x) => !s.has(x)),
    };
  };

  const relDiff = diffSet(src.relations, dst.relations);
  if (relDiff.missing.length > 0) {
    sectionFailure(section, `REST relations missing on destination (${relDiff.missing.length}): ${relDiff.missing.slice(0, 20).join(', ')}${relDiff.missing.length > 20 ? ' ...' : ''}`);
  }
  if (relDiff.extra.length > 0) {
    sectionWarning(section, `Extra REST relations on destination (${relDiff.extra.length}): ${relDiff.extra.slice(0, 20).join(', ')}`);
  }
  const rpcDiff = diffSet(src.rpc, dst.rpc);
  if (rpcDiff.missing.length > 0) {
    sectionFailure(section, `RPC functions missing on destination (${rpcDiff.missing.length}): ${rpcDiff.missing.join(', ')}`);
  }
  if (rpcDiff.extra.length > 0) {
    sectionWarning(section, `Extra RPC functions on destination (${rpcDiff.extra.length}): ${rpcDiff.extra.join(', ')}`);
  }

  sectionNote(section, `Source relations: ${src.relations.length}, RPCs: ${src.rpc.length}; destination relations: ${dst.relations.length}, RPCs: ${dst.rpc.length}`);

  log(`Comparing row counts for ${src.relations.length} relations...`);
  const counts = await mapConcurrent(src.relations, 4, async (relation) => {
    const [srcCount, dstCount] = await Promise.all([
      countRelation(SOURCE_URL, SOURCE_KEY, relation),
      countRelation(DEST_URL, DEST_KEY, relation),
    ]);
    return { relation, srcCount, dstCount };
  });

  let matched = 0;
  let estimated = 0;
  for (const { relation, srcCount, dstCount } of counts) {
    if (!srcCount.exists) {
      sectionWarning(section, `Relation ${relation}: source count unavailable (${srcCount.error || 'not found'})`);
      continue;
    }
    if (!dstCount.exists) {
      sectionFailure(section, `Relation ${relation}: missing on destination`);
      continue;
    }
    if (srcCount.count === null && dstCount.count === null) {
      sectionWarning(section, `Relation ${relation}: count unavailable on both sides (${srcCount.error || 'timeout'}); existence verified only`);
      continue;
    }
    if (srcCount.count === null) {
      sectionWarning(section, `Relation ${relation}: source count unavailable (${srcCount.error || 'timeout'})`);
      continue;
    }
    if (dstCount.count === null) {
      sectionFailure(section, `Relation ${relation}: destination count unavailable (${dstCount.error || 'timeout'}) while source count is ${srcCount.count}`);
      continue;
    }
    if (dstCount.count_type === 'estimated' || srcCount.count_type === 'estimated') estimated++;
    if (srcCount.count !== dstCount.count) {
      sectionFailure(section, `Row count mismatch for ${relation}: source=${srcCount.count}, destination=${dstCount.count}`);
    } else {
      matched++;
    }
  }
  sectionNote(section, `Row counts matched: ${matched}/${counts.length}${estimated ? ` (${estimated} using estimated count plan)` : ''}`);
  finalizeSection(section);
}

async function checkApiSchemaBaseline(section) {
  let dstOpen;
  try {
    dstOpen = await fetchOpenApi(DEST_URL, DEST_KEY);
  } catch (err) {
    sectionFailure(section, `OpenAPI fetch failed: ${redact(err.message)}`);
    finalizeSection(section);
    return;
  }

  const sourceAudit = baseline.sourceAudit;
  const schemaAudit = baseline.schemaAudit;
  let expectedRelations = null;
  let expectedRpc = null;
  let relationsMissingBaseline = false;
  if (sourceAudit?.database?.tables?.length) {
    expectedRelations = sourceAudit.database.tables
      .filter((t) => t.exposed_via_api !== false)
      .map((t) => t.table)
      .sort();
    if (Array.isArray(sourceAudit.database.rpc_functions)) {
      expectedRpc = sourceAudit.database.rpc_functions
        .map((r) => (typeof r === 'string' ? r : r.name))
        .sort();
    }
  } else if (schemaAudit?.tables && schemaAudit?.views) {
    expectedRelations = [
      ...schemaAudit.tables.map((t) => t.name),
      ...schemaAudit.views.map((v) => v.name),
    ].sort();
    relationsMissingBaseline = true;
    sectionNote(section, 'Baseline source-audit.json unavailable: REST relations derived from schema-audit tables+views; RPC list comparison skipped.');
    sectionWarning(section, 'Baseline RPC function list unavailable (source-audit.json missing); RPC comparison not run.');
  } else {
    sectionFailure(section, 'Baseline files missing: neither source-audit.json nor schema-audit.json can define expected REST relations.');
    finalizeSection(section);
    return;
  }
  sectionNote(section, `Baseline source: ${sourceAudit?.generated_at ? `source-audit.json (${sourceAudit.generated_at})` : 'schema-audit.json tables+views'}`);

  const dst = classifyOpenApi(dstOpen);
  const diffSet = (expectedList, dstList) => {
    const e = new Set(expectedList);
    const d = new Set(dstList);
    return {
      missing: expectedList.filter((x) => !d.has(x)),
      extra: dstList.filter((x) => !e.has(x)),
    };
  };

  const relDiff = diffSet(expectedRelations, dst.relations);
  if (relDiff.missing.length > 0) {
    sectionFailure(section, `REST relations missing on destination (${relDiff.missing.length}): ${relDiff.missing.slice(0, 20).join(', ')}${relDiff.missing.length > 20 ? ' ...' : ''}`);
  }
  if (relDiff.extra.length > 0) {
    sectionWarning(section, `Extra REST relations on destination (${relDiff.extra.length}): ${relDiff.extra.slice(0, 20).join(', ')}`);
  }
  if (expectedRpc) {
    const rpcDiff = diffSet(expectedRpc, dst.rpc);
    if (rpcDiff.missing.length > 0) {
      sectionFailure(section, `RPC functions missing on destination (${rpcDiff.missing.length}): ${rpcDiff.missing.join(', ')}`);
    }
    if (rpcDiff.extra.length > 0) {
      sectionWarning(section, `Extra RPC functions on destination (${rpcDiff.extra.length}): ${rpcDiff.extra.join(', ')}`);
    }
  }
  sectionNote(section, `Baseline relations: ${expectedRelations.length}, RPCs: ${expectedRpc ? expectedRpc.length : 'n/a'}; destination relations: ${dst.relations.length}, RPCs: ${dst.rpc.length}`);

  const tableCounts = baseline.data.tableCounts;
  const expectedTables = expectedRelations.filter((r) => tableCounts[`public.${r}`] !== undefined);
  const viewRelations = expectedRelations.filter((r) => tableCounts[`public.${r}`] === undefined);
  log(`Comparing row counts for ${expectedTables.length} baseline tables...`);
  const counts = await mapConcurrent(expectedTables, 4, async (relation) => ({
    relation,
    expected: tableCounts[`public.${relation}`],
    dstCount: await countRelation(DEST_URL, DEST_KEY, relation),
  }));

  let matched = 0;
  let estimated = 0;
  let grown = 0;
  for (const { relation, expected, dstCount } of counts) {
    if (!dstCount.exists) {
      sectionFailure(section, `Relation ${relation}: missing on destination`);
      continue;
    }
    if (dstCount.count === null) {
      sectionFailure(section, `Relation ${relation}: destination count unavailable (${dstCount.error || 'timeout'}) while baseline count is ${expected}`);
      continue;
    }
    if (dstCount.count_type === 'estimated') estimated++;
    if (dstCount.count !== expected) {
      if (isRuntimeActivityTable(`public.${relation}`) && dstCount.count > expected) {
        grown++;
        sectionNote(section, `Log table ${relation} grew on destination: baseline=${expected}, destination=${dstCount.count} (runtime activity after snapshot; no rows removed)`);
      } else {
        sectionFailure(section, `Row count mismatch for ${relation}: baseline=${expected}, destination=${dstCount.count}`);
      }
    } else {
      matched++;
    }
  }
  sectionNote(section, `Row counts matched: ${matched}/${counts.length}${grown ? `, runtime log tables grown: ${grown}` : ''}${estimated ? ` (${estimated} using estimated count plan)` : ''}`);

  // Views have no COPY block in data.sql; verify existence and record destination counts.
  for (const view of viewRelations) {
    const dstCount = await countRelation(DEST_URL, DEST_KEY, view);
    if (!dstCount.exists) {
      sectionFailure(section, `View ${view}: missing on destination`);
    } else if (dstCount.count === null) {
      sectionNote(section, `View ${view}: destination count unavailable (${dstCount.error || 'timeout'}); existence verified`);
    } else {
      sectionNote(section, `View ${view}: destination rows=${dstCount.count} (baseline row count not stored for views)`);
    }
  }
  finalizeSection(section);
  if (relationsMissingBaseline && section.status === 'passed') section.status = 'incomplete';
}

// ---------------------------------------------------------------------------
// 2. Auth users + settings
// ---------------------------------------------------------------------------
function normalizeAuthSettings(body) {
  const s = body || {};
  return {
    signup_disabled: s.disable_signup ?? null,
    mailer_autoconfirm: s.mailer_autoconfirm ?? null,
    phone_autoconfirm: s.phone_autoconfirm ?? null,
    saml_enabled: s.saml_enabled ?? null,
    external_providers_enabled: Object.entries(s.external || {})
      .filter(([, enabled]) => enabled)
      .map(([name]) => name)
      .sort(),
    sms_provider: s.sms_provider ?? null,
  };
}

async function collectAuth(baseUrl, key) {
  const settingsRes = await fetchJson(`${baseUrl}/auth/v1/settings`, key, 60000);
  if (!settingsRes.ok) throw new Error(`Auth settings request failed (HTTP ${settingsRes.status})`);

  const perPage = 50;
  const first = await fetchJson(`${baseUrl}/auth/v1/admin/users?page=1&perPage=${perPage}`, key, 90000);
  if (!first.ok || !Array.isArray(first.body?.users)) {
    throw new Error(`Auth admin listUsers failed on page 1 (HTTP ${first.status})`);
  }
  const headerTotal = parseInt(first.headers.get('x-total-count') || '', 10);
  const linkHeader = first.headers.get('link') || '';
  const lastMatch = linkHeader.match(/[?&]page=(\d+)[^>]*>;\s*rel="last"/);
  let lastPage = Number.isNaN(headerTotal) ? null : Math.max(1, Math.ceil(headerTotal / perPage));
  if (lastMatch) lastPage = Math.max(lastPage || 1, parseInt(lastMatch[1], 10));

  const pages = [];
  if (lastPage) {
    for (let p = 1; p <= Math.min(lastPage, 5000); p++) pages.push(p);
  } else {
    let p = 1;
    for (;;) {
      pages.push(p);
      if ((first.body?.users || []).length < perPage) break;
      p++;
      if (p > 5000) break;
    }
  }

  let completed = 0;
  const pageResults = await mapConcurrent(pages, AUTH_CONCURRENCY, async (page) => {
    if (page === 1) {
      completed++;
      return first.body?.users || [];
    }
    const res = await fetchJson(`${baseUrl}/auth/v1/admin/users?page=${page}&perPage=${perPage}`, key, 90000);
    completed++;
    if (completed % 100 === 0) log(`  auth pages fetched: ${completed}/${pages.length}`);
    if (!res.ok) return null;
    return Array.isArray(res.body?.users) ? res.body.users : [];
  });

  const failedPages = [];
  const ids = new Set();
  const roles = {};
  const providers = {};
  let total = 0;
  let confirmed = 0;
  let unconfirmed = 0;
  let withEmail = 0;
  let withPhone = 0;
  let withMfa = 0;

  pageResults.forEach((users, idx) => {
    if (!users) {
      failedPages.push(pages[idx]);
      return;
    }
    for (const user of users) {
      total++;
      if (user.id) ids.add(user.id);
      const role = user.role || 'unknown';
      roles[role] = (roles[role] || 0) + 1;
      if (user.email_confirmed_at || user.phone_confirmed_at) confirmed++;
      else unconfirmed++;
      if (user.email) withEmail++;
      if (user.phone) withPhone++;
      if (Array.isArray(user.factors) && user.factors.length > 0) withMfa++;
      const userProviders =
        user.app_metadata?.providers ||
        (user.app_metadata?.provider ? [user.app_metadata.provider] : []);
      for (const provider of userProviders) {
        providers[provider] = (providers[provider] || 0) + 1;
      }
    }
  });

  return {
    settings: normalizeAuthSettings(settingsRes.body),
    summary: {
      total,
      reported_total: Number.isNaN(headerTotal) ? null : headerTotal,
      confirmed,
      unconfirmed,
      with_email: withEmail,
      with_phone: withPhone,
      with_mfa_factors: withMfa,
      roles,
      providers,
      pages: pages.length,
      failed_pages: failedPages.length,
    },
    ids,
  };
}

function compareAuth(section, src, dst, sourceLabel) {
  if (src.summary.failed_pages > 0) {
    sectionFailure(section, `${sourceLabel} auth listing had ${src.summary.failed_pages} failed page(s); comparison is incomplete`);
  }
  if (dst.summary.failed_pages > 0) {
    sectionFailure(section, `Destination auth listing had ${dst.summary.failed_pages} failed page(s); comparison is incomplete`);
  }

  const countFields = ['total', 'confirmed', 'unconfirmed', 'with_email', 'with_phone', 'with_mfa_factors'];
  for (const field of countFields) {
    if (src.summary[field] !== dst.summary[field]) {
      sectionFailure(section, `Auth users ${field} mismatch: ${sourceLabel}=${src.summary[field]}, destination=${dst.summary[field]}`);
    }
  }
  if (src.summary.reported_total != null && dst.summary.reported_total != null && src.summary.reported_total !== dst.summary.reported_total) {
    sectionFailure(section, `Auth reported total mismatch: ${sourceLabel}=${src.summary.reported_total}, destination=${dst.summary.reported_total}`);
  }

  for (const field of ['roles', 'providers']) {
    const keys = new Set([...Object.keys(src.summary[field]), ...Object.keys(dst.summary[field])]);
    for (const key of keys) {
      const a = src.summary[field][key] || 0;
      const b = dst.summary[field][key] || 0;
      if (a !== b) sectionFailure(section, `Auth ${field} mismatch for "${key}": ${sourceLabel}=${a}, destination=${b}`);
    }
  }

  if (src.ids.size > 0 && dst.ids.size > 0) {
    let missing = 0;
    for (const id of src.ids) if (!dst.ids.has(id)) missing++;
    let extra = 0;
    for (const id of dst.ids) if (!src.ids.has(id)) extra++;
    sectionNote(section, `User ID sets compared: ${sourceLabel}=${src.ids.size}, destination=${dst.ids.size}, missing_on_destination=${missing}, extra_on_destination=${extra}`);
    if (missing > 0) sectionFailure(section, `${missing} ${sourceLabel} auth user UUID(s) are missing on the destination`);
    if (extra > 0) sectionWarning(section, `${extra} extra auth user UUID(s) exist on the destination`);
  }

  if (!src.settings) {
    sectionWarning(section, `${sourceLabel} Auth settings unavailable; settings comparison not run.`);
    return false;
  }
  const settingsFields = ['signup_disabled', 'mailer_autoconfirm', 'phone_autoconfirm', 'saml_enabled', 'external_providers_enabled'];
  for (const field of settingsFields) {
    const a = JSON.stringify(src.settings[field]);
    const b = JSON.stringify(dst.settings[field]);
    if (a !== b) {
      sectionFailure(section, `Auth setting "${field}" differs: ${sourceLabel}=${a}, destination=${b}. Reconcile self-hosted Auth env configuration.`);
    }
  }
  if ((src.settings.sms_provider || null) !== (dst.settings.sms_provider || null)) {
    sectionWarning(section, `Auth sms_provider differs: ${sourceLabel}=${src.settings.sms_provider}, destination=${dst.settings.sms_provider}`);
  }
  return true;
}

function baselineAuthSettings() {
  const s = baseline.sourceAudit?.auth?.settings;
  if (!s) return null;
  return {
    signup_disabled: s.signup_disabled ?? null,
    mailer_autoconfirm: s.mailer_autoconfirm ?? null,
    phone_autoconfirm: s.phone_autoconfirm ?? null,
    saml_enabled: s.saml_enabled ?? null,
    external_providers_enabled: Array.isArray(s.external_providers_enabled)
      ? [...s.external_providers_enabled].sort()
      : null,
    sms_provider: s.sms_provider ?? null,
  };
}

async function checkAuth() {
  const section = newSection('auth');
  if (BASELINE_MODE) return checkAuthBaseline(section);
  log('Comparing Auth users and settings (paginated)...');
  let src;
  let dst;
  try {
    src = await collectAuth(SOURCE_URL, SOURCE_KEY);
  } catch (err) {
    sectionFailure(section, `Source auth audit failed: ${redact(err.message)}`);
    finalizeSection(section);
    return;
  }
  try {
    dst = await collectAuth(DEST_URL, DEST_KEY);
  } catch (err) {
    sectionFailure(section, `Destination auth audit failed: ${redact(err.message)}`);
    finalizeSection(section);
    return;
  }
  const settingsCompared = compareAuth(section, src, dst, 'source');
  sectionNote(section, `Users: source=${src.summary.total}, destination=${dst.summary.total}`);
  finalizeSection(section);
  if (!settingsCompared && section.status === 'passed') section.status = 'incomplete';
}

async function checkAuthBaseline(section) {
  log('Comparing destination Auth users and settings against baseline snapshot...');
  let dst;
  try {
    dst = await collectAuth(DEST_URL, DEST_KEY);
  } catch (err) {
    sectionFailure(section, `Destination auth audit failed: ${redact(err.message)}`);
    finalizeSection(section);
    return;
  }
  const baselineAuth = baseline.data.auth;
  const src = {
    summary: baselineAuth.summary,
    ids: baselineAuth.ids,
    settings: baselineAuthSettings(),
  };
  if (!src.settings) {
    sectionNote(section, 'Baseline Auth settings unavailable (source-audit.json missing); settings comparison skipped.');
  } else {
    sectionNote(section, `Baseline Auth settings from source-audit.json (${baseline.sourceAudit?.generated_at || 'unknown date'})`);
  }
  const settingsCompared = compareAuth(section, src, dst, 'baseline');
  sectionNote(section, `Users: baseline=${src.summary.total} (derived from data.sql), destination=${dst.summary.total}`);
  finalizeSection(section);
  if (!settingsCompared && section.status === 'passed') section.status = 'incomplete';
}

// ---------------------------------------------------------------------------
// 3. Storage config + objects + checksum samples
// ---------------------------------------------------------------------------
function makeStorageClient(url, key) {
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function listBuckets(client) {
  const { data, error } = await client.storage.listBuckets();
  if (error) throw new Error(error.message);
  return data || [];
}

async function listObjects(client, bucketId) {
  const files = [];
  const queue = [''];
  const pageSize = 1000;
  while (queue.length > 0) {
    const prefix = queue.shift();
    let offset = 0;
    for (;;) {
      const { data, error } = await client.storage.from(bucketId).list(prefix, {
        limit: pageSize,
        offset,
        sortBy: { column: 'name', order: 'asc' },
      });
      if (error) throw new Error(error.message);
      const rows = Array.isArray(data) ? data : [];
      for (const row of rows) {
        if (!row || !row.name) continue;
        const full = prefix ? `${prefix}/${row.name}` : row.name;
        if (row.id == null) queue.push(full);
        else {
          files.push({
            bucket_id: bucketId,
            path: full,
            size: row.metadata?.size ?? null,
            mimetype: row.metadata?.mimetype ?? null,
          });
        }
      }
      if (rows.length < pageSize) break;
      offset += pageSize;
    }
  }
  return files;
}

async function downloadHash(client, bucketId, objectPath) {
  const { data, error } = await client.storage.from(bucketId).download(objectPath);
  if (error || !data) throw new Error(error?.message || 'download returned no data');
  const buffer = Buffer.from(await data.arrayBuffer());
  return { sha256: sha256(buffer), size: buffer.length };
}

function bucketConfigEqual(a, b) {
  const norm = (bkt) => ({
    public: !!bkt.public,
    file_size_limit: bkt.file_size_limit == null ? null : Number(bkt.file_size_limit),
    allowed_mime_types: bkt.allowed_mime_types == null ? null : [...bkt.allowed_mime_types].sort(),
  });
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

function chooseSample(objects, limit) {
  if (objects.length === 0 || limit <= 0) return [];
  if (limit >= objects.length) return objects.map((o) => o.path);
  const sorted = [...objects].sort((a, b) => a.path.localeCompare(b.path));
  const picked = new Map();
  for (let i = 0; i < limit; i++) {
    const index = Math.floor((i * (sorted.length - 1)) / (limit - 1 || 1));
    picked.set(sorted[index].path, sorted[index]);
  }
  const largest = [...objects].sort((a, b) => (Number(b.size) || 0) - (Number(a.size) || 0))[0];
  if (largest) picked.set(largest.path, largest);
  return Array.from(picked.values()).slice(0, limit + 1).map((o) => o.path);
}

async function checkStorage() {
  const section = newSection('storage');
  if (BASELINE_MODE) return checkStorageBaseline(section);
  log('Comparing Storage buckets, object metadata and checksums...');
  let srcClient;
  let dstClient;
  try {
    srcClient = makeStorageClient(SOURCE_URL, SOURCE_KEY);
    dstClient = makeStorageClient(DEST_URL, DEST_KEY);
  } catch (err) {
    sectionFailure(section, `Storage client init failed: ${redact(err.message)}`);
    finalizeSection(section);
    return;
  }

  let srcBuckets;
  let dstBuckets;
  try {
    srcBuckets = await listBuckets(srcClient);
  } catch (err) {
    sectionFailure(section, `Source listBuckets failed: ${redact(err.message)}`);
    finalizeSection(section);
    return;
  }
  try {
    dstBuckets = await listBuckets(dstClient);
  } catch (err) {
    sectionFailure(section, `Destination listBuckets failed: ${redact(err.message)}`);
    finalizeSection(section);
    return;
  }

  const srcMap = new Map(srcBuckets.map((b) => [b.id, b]));
  const dstMap = new Map(dstBuckets.map((b) => [b.id, b]));
  for (const [id, b] of srcMap) {
    const other = dstMap.get(id);
    if (!other) {
      sectionFailure(section, `Storage bucket missing on destination: ${id}`);
      continue;
    }
    if (!bucketConfigEqual(b, other)) {
      sectionFailure(
        section,
        `Storage bucket config mismatch for ${id}: source=${JSON.stringify({ public: b.public, file_size_limit: b.file_size_limit, allowed_mime_types: b.allowed_mime_types })}, destination=${JSON.stringify({ public: other.public, file_size_limit: other.file_size_limit, allowed_mime_types: other.allowed_mime_types })}`
      );
    }
  }
  for (const id of dstMap.keys()) {
    if (!srcMap.has(id)) sectionWarning(section, `Extra storage bucket on destination: ${id}`);
  }

  let totalSrcBytes = 0;
  let totalDstBytes = 0;
  let totalSrcObjects = 0;
  let totalDstObjects = 0;

  for (const [bucketId, srcBucket] of srcMap) {
    if (!dstMap.has(bucketId)) continue;
    let srcObjects;
    let dstObjects;
    try {
      srcObjects = await listObjects(srcClient, bucketId);
    } catch (err) {
      sectionFailure(section, `Source listing failed for bucket ${bucketId}: ${redact(err.message)}`);
      continue;
    }
    try {
      dstObjects = await listObjects(dstClient, bucketId);
    } catch (err) {
      sectionFailure(section, `Destination listing failed for bucket ${bucketId}: ${redact(err.message)}`);
      continue;
    }
    totalSrcObjects += srcObjects.length;
    totalDstObjects += dstObjects.length;
    totalSrcBytes += srcObjects.reduce((s, o) => s + (Number(o.size) || 0), 0);
    totalDstBytes += dstObjects.reduce((s, o) => s + (Number(o.size) || 0), 0);

    const srcPaths = new Map(srcObjects.map((o) => [o.path, o]));
    const dstPaths = new Map(dstObjects.map((o) => [o.path, o]));
    const missing = [];
    const extra = [];
    const sizeMismatches = [];
    const mimeMismatches = [];
    for (const [p, o] of srcPaths) {
      const d = dstPaths.get(p);
      if (!d) {
        missing.push(p);
        continue;
      }
      if (Number(o.size) !== Number(d.size)) sizeMismatches.push(`${p} (${o.size} != ${d.size})`);
      const srcMime = o.mimetype || 'application/octet-stream';
      const dstMime = d.mimetype || 'application/octet-stream';
      if (srcMime !== dstMime) mimeMismatches.push(`${p} (${o.mimetype} != ${d.mimetype})`);
    }
    for (const p of dstPaths.keys()) if (!srcPaths.has(p)) extra.push(p);

    if (missing.length > 0) {
      sectionFailure(section, `Bucket ${bucketId}: ${missing.length} object(s) missing on destination: ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? ' ...' : ''}`);
    }
    if (extra.length > 0) {
      sectionWarning(section, `Bucket ${bucketId}: ${extra.length} extra object(s) on destination: ${extra.slice(0, 10).join(', ')}${extra.length > 10 ? ' ...' : ''}`);
    }
    if (sizeMismatches.length > 0) {
      sectionFailure(section, `Bucket ${bucketId}: ${sizeMismatches.length} object size mismatch(es): ${sizeMismatches.slice(0, 10).join('; ')}${sizeMismatches.length > 10 ? ' ...' : ''}`);
    }
    if (mimeMismatches.length > 0) {
      sectionFailure(section, `Bucket ${bucketId}: ${mimeMismatches.length} object MIME mismatch(es): ${mimeMismatches.slice(0, 10).join('; ')}${mimeMismatches.length > 10 ? ' ...' : ''}`);
    }

    // Content checksum verification
    const sample = STORAGE_DEEP ? srcObjects.map((o) => o.path) : chooseSample(srcObjects, STORAGE_SAMPLE);
    let checked = 0;
    let mismatched = 0;
    const sampleResults = await mapConcurrent(sample, 3, async (objectPath) => {
      try {
        const [a, b] = await Promise.all([
          downloadHash(srcClient, bucketId, objectPath),
          downloadHash(dstClient, bucketId, objectPath),
        ]);
        if (a.sha256 !== b.sha256 || a.size !== b.size) {
          mismatched++;
          sectionFailure(section, `Bucket ${bucketId}: content checksum mismatch for ${objectPath}`);
        }
        checked++;
      } catch (err) {
        mismatched++;
        sectionFailure(section, `Bucket ${bucketId}: checksum verification failed for ${objectPath}: ${redact(err.message)}`);
      }
    });
    void sampleResults;
    sectionNote(section, `Bucket ${bucketId}: source objects=${srcObjects.length}, destination objects=${dstObjects.length}, checksums matched=${checked - mismatched}/${sample.length}${STORAGE_DEEP ? ' (deep)' : ' (sampled)'}`);
  }

  if (totalSrcObjects !== totalDstObjects) {
    sectionFailure(section, `Storage object count mismatch: source=${totalSrcObjects}, destination=${totalDstObjects}`);
  }
  if (totalSrcBytes !== totalDstBytes) {
    sectionFailure(section, `Storage total bytes mismatch: source=${totalSrcBytes}, destination=${totalDstBytes}`);
  }
  sectionNote(section, `Total objects: ${totalSrcObjects}; total bytes: ${totalSrcBytes}`);
  finalizeSection(section);
}

async function checkStorageBaseline(section) {
  log('Comparing destination Storage buckets, object metadata and checksums against baseline manifest...');
  const manifest = baseline.storageManifest;
  if (!manifest || !Array.isArray(manifest.buckets) || !Array.isArray(manifest.objects)) {
    sectionFailure(section, 'Baseline storage manifest missing or malformed (storage/manifest.json).');
    finalizeSection(section);
    return;
  }
  let dstClient;
  try {
    dstClient = makeStorageClient(DEST_URL, DEST_KEY);
  } catch (err) {
    sectionFailure(section, `Storage client init failed: ${redact(err.message)}`);
    finalizeSection(section);
    return;
  }
  let dstBuckets;
  try {
    dstBuckets = await listBuckets(dstClient);
  } catch (err) {
    sectionFailure(section, `Destination listBuckets failed: ${redact(err.message)}`);
    finalizeSection(section);
    return;
  }

  const srcBuckets = manifest.buckets;
  const srcMap = new Map(srcBuckets.map((b) => [b.id || b.name, b]));
  const dstMap = new Map(dstBuckets.map((b) => [b.id || b.name, b]));
  for (const [id, b] of srcMap) {
    const other = dstMap.get(id);
    if (!other) {
      sectionFailure(section, `Storage bucket missing on destination: ${id}`);
      continue;
    }
    if (!bucketConfigEqual(b, other)) {
      sectionFailure(
        section,
        `Storage bucket config mismatch for ${id}: baseline=${JSON.stringify({ public: b.public, file_size_limit: b.file_size_limit, allowed_mime_types: b.allowed_mime_types })}, destination=${JSON.stringify({ public: other.public, file_size_limit: other.file_size_limit, allowed_mime_types: other.allowed_mime_types })}`
      );
    }
  }
  for (const id of dstMap.keys()) {
    if (!srcMap.has(id)) sectionWarning(section, `Extra storage bucket on destination: ${id}`);
  }

  let totalBaselineBytes = 0;
  let totalDstBytes = 0;
  let totalBaselineObjects = 0;
  let totalDstObjects = 0;

  for (const [bucketId] of srcMap) {
    if (!dstMap.has(bucketId)) continue;
    const baselineObjects = manifest.objects
      .filter((o) => o.bucket_id === bucketId)
      .map((o) => ({
        bucket_id: bucketId,
        path: o.path,
        size: o.size,
        mimetype: o.mimetype,
        sha256: o.sha256,
      }));
    let dstObjects;
    try {
      dstObjects = await listObjects(dstClient, bucketId);
    } catch (err) {
      sectionFailure(section, `Destination listing failed for bucket ${bucketId}: ${redact(err.message)}`);
      continue;
    }
    totalBaselineObjects += baselineObjects.length;
    totalDstObjects += dstObjects.length;
    totalBaselineBytes += baselineObjects.reduce((s, o) => s + (Number(o.size) || 0), 0);
    totalDstBytes += dstObjects.reduce((s, o) => s + (Number(o.size) || 0), 0);

    const srcPaths = new Map(baselineObjects.map((o) => [o.path, o]));
    const dstPaths = new Map(dstObjects.map((o) => [o.path, o]));
    const missing = [];
    const extra = [];
    const sizeMismatches = [];
    const mimeMismatches = [];
    for (const [p, o] of srcPaths) {
      const d = dstPaths.get(p);
      if (!d) {
        missing.push(p);
        continue;
      }
      if (Number(o.size) !== Number(d.size)) sizeMismatches.push(`${p} (${o.size} != ${d.size})`);
      const srcMime = o.mimetype || 'application/octet-stream';
      const dstMime = d.mimetype || 'application/octet-stream';
      if (srcMime !== dstMime) mimeMismatches.push(`${p} (${o.mimetype} != ${d.mimetype})`);
    }
    for (const p of dstPaths.keys()) if (!srcPaths.has(p)) extra.push(p);

    if (missing.length > 0) {
      sectionFailure(section, `Bucket ${bucketId}: ${missing.length} object(s) missing on destination: ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? ' ...' : ''}`);
    }
    if (extra.length > 0) {
      sectionWarning(section, `Bucket ${bucketId}: ${extra.length} extra object(s) on destination: ${extra.slice(0, 10).join(', ')}${extra.length > 10 ? ' ...' : ''}`);
    }
    if (sizeMismatches.length > 0) {
      sectionFailure(section, `Bucket ${bucketId}: ${sizeMismatches.length} object size mismatch(es): ${sizeMismatches.slice(0, 10).join('; ')}${sizeMismatches.length > 10 ? ' ...' : ''}`);
    }
    if (mimeMismatches.length > 0) {
      sectionFailure(section, `Bucket ${bucketId}: ${mimeMismatches.length} object MIME mismatch(es): ${mimeMismatches.slice(0, 10).join('; ')}${mimeMismatches.length > 10 ? ' ...' : ''}`);
    }

    const sample = STORAGE_DEEP
      ? baselineObjects.map((o) => o.path)
      : chooseSample(baselineObjects, STORAGE_SAMPLE);
    let checked = 0;
    let mismatched = 0;
    await mapConcurrent(sample, 3, async (objectPath) => {
      try {
        const expected = srcPaths.get(objectPath);
        if (!expected?.sha256) {
          sectionWarning(section, `Bucket ${bucketId}: manifest has no checksum for ${objectPath}; content checksum skipped`);
          return;
        }
        const actual = await downloadHash(dstClient, bucketId, objectPath);
        if (actual.sha256 !== expected.sha256 || (expected.size != null && actual.size !== Number(expected.size))) {
          mismatched++;
          sectionFailure(section, `Bucket ${bucketId}: content checksum mismatch against manifest for ${objectPath}`);
        }
        checked++;
      } catch (err) {
        mismatched++;
        sectionFailure(section, `Bucket ${bucketId}: checksum verification failed for ${objectPath}: ${redact(err.message)}`);
      }
    });
    sectionNote(section, `Bucket ${bucketId}: baseline objects=${baselineObjects.length}, destination objects=${dstObjects.length}, checksums matched=${checked - mismatched}/${sample.length}${STORAGE_DEEP ? ' (deep)' : ' (sampled)'}`);
  }

  if (totalBaselineObjects !== totalDstObjects) {
    sectionFailure(section, `Storage object count mismatch: baseline=${totalBaselineObjects}, destination=${totalDstObjects}`);
  }
  if (totalBaselineBytes !== totalDstBytes) {
    sectionFailure(section, `Storage total bytes mismatch: baseline=${totalBaselineBytes}, destination=${totalDstBytes}`);
  }
  sectionNote(section, `Total objects: baseline=${totalBaselineObjects}, destination=${totalDstObjects}; total bytes: baseline=${totalBaselineBytes}, destination=${totalDstBytes}`);
  finalizeSection(section);
}

// ---------------------------------------------------------------------------
// 4. Database catalog / roles / RLS / grants / row counts
// ---------------------------------------------------------------------------
function indexBy(arr, keyFn) {
  const map = new Map();
  for (const item of arr || []) {
    const key = keyFn(item);
    if (!map.has(key)) map.set(key, item);
  }
  return map;
}

function fmtKeys(keys) {
  const list = keys.slice(0, 15).join(', ');
  return keys.length > 15 ? `${list} ... (+${keys.length - 15} more)` : list;
}

function compareKeyed(section, label, srcArr, dstArr, keyFn, fields, options = {}) {
  const sourceLabel = options.sourceLabel || 'source';
  const src = indexBy(srcArr, keyFn);
  const dst = indexBy(dstArr, keyFn);
  const missing = [];
  const extra = [];
  const allowedExtra = [];
  const changed = [];
  for (const [key, s] of src) {
    const d = dst.get(key);
    if (!d) {
      missing.push(key);
      continue;
    }
    const diffs = fields.filter((f) => JSON.stringify(s[f] ?? null) !== JSON.stringify(d[f] ?? null));
    if (diffs.length > 0) changed.push(`${key} [${diffs.join(', ')}]`);
  }
  for (const key of dst.keys()) {
    if (src.has(key)) continue;
    if (options.allowExtra && options.allowExtra(key)) allowedExtra.push(key);
    else extra.push(key);
  }

  if (missing.length > 0) {
    sectionFailure(section, `${label}: ${missing.length} object(s) missing on destination: ${fmtKeys(missing)}`);
  }
  if (changed.length > 0) {
    sectionFailure(section, `${label}: ${changed.length} object(s) differ from ${sourceLabel}: ${fmtKeys(changed)}`);
  }
  if (extra.length > 0) {
    if (options.extraCritical) sectionFailure(section, `${label}: ${extra.length} unexpected extra object(s) on destination: ${fmtKeys(extra)}`);
    else sectionWarning(section, `${label}: ${extra.length} extra object(s) on destination: ${fmtKeys(extra)}`);
  }
  if (allowedExtra.length > 0) {
    sectionNote(section, `${label}: ${allowedExtra.length} allowed platform-extension object(s) on destination: ${fmtKeys(allowedExtra)}`);
  }
  sectionNote(section, `${label}: ${sourceLabel}=${src.size}, destination=${dst.size}, matched=${src.size - missing.length - changed.length}`);
}

async function checkDatabase() {
  const section = newSection('database_schema_and_objects');
  if (BASELINE_MODE) return checkDatabaseBaseline(section);
  if (!SOURCE_DB_URL) {
    report.missing_inputs.push('SOURCE_DB_URL (required for database schema/roles/RLS comparison)');
  }
  if (!DEST_DB_URL) {
    report.missing_inputs.push('SELF_HOSTED_DB_URL (required for database schema/roles/RLS comparison)');
  }
  if (!SOURCE_DB_URL || !DEST_DB_URL) {
    section.status = 'incomplete';
    sectionNote(section, 'Database-level verification skipped: missing source or destination DB URL.');
    return;
  }

  log('Running schema/catalog audit on source and destination databases...');
  let srcAudit;
  let dstAudit;
  try {
    srcAudit = runSchemaAudit(SOURCE_DB_URL).data;
  } catch (err) {
    sectionFailure(section, `Source schema audit failed: ${redact(err.message)}`);
    finalizeSection(section);
    return;
  }
  try {
    dstAudit = runSchemaAudit(DEST_DB_URL).data;
  } catch (err) {
    sectionFailure(section, `Destination schema audit failed: ${redact(err.message)}`);
    finalizeSection(section);
    return;
  }
  compareDatabase(section, srcAudit, dstAudit, 'source');
}

async function checkDatabaseBaseline(section) {
  if (!DEST_DB_URL) {
    report.missing_inputs.push('SELF_HOSTED_DB_URL (required for database schema/roles/RLS comparison)');
    section.status = 'incomplete';
    sectionNote(section, 'Database-level verification skipped: missing destination DB URL.');
    return;
  }
  if (!baseline.schemaAudit) {
    sectionFailure(section, 'Baseline schema-audit.json is missing or unreadable in the baseline directory.');
    finalizeSection(section);
    return;
  }
  log('Running schema/catalog audit on destination database and comparing with baseline snapshot audit...');
  let dstAudit;
  try {
    dstAudit = runSchemaAudit(DEST_DB_URL).data;
  } catch (err) {
    sectionFailure(section, `Destination schema audit failed: ${redact(err.message)}`);
    finalizeSection(section);
    return;
  }
  const baselineAudit = structuredClone(baseline.schemaAudit);
  baselineAudit.table_row_counts = baseline.data.tableCounts;
  baselineAudit.auth_security = {
    users_total: baseline.data.auth.summary.total,
    users_with_password: baseline.data.auth.usersWithPassword,
    password_fingerprint: baseline.data.auth.passwordFingerprint,
  };
  compareDatabase(section, baselineAudit, dstAudit, 'baseline', { schemaFunctions: baseline.schemaFunctions });
}

// Dropped columns leave attnum gaps in a live catalog while a pg_dump/restore
// recreates columns compactly; compare relative column order per table instead
// of raw attnum.
function normalizeColumnPositions(columns) {
  const sorted = [...(columns || [])].sort((x, y) => Number(x.position) - Number(y.position));
  const counts = new Map();
  return sorted.map((column) => {
    const next = (counts.get(column.table) || 0) + 1;
    counts.set(column.table, next);
    return { ...column, position: next };
  });
}

function compareFunctions(section, srcArr, dstArr, options = {}) {
  const sourceLabel = options.sourceLabel || 'source';
  const schemaFunctions = options.schemaFunctions || null;
  const keyFn = (f) => `${f.name}(${f.arguments})`;
  const src = indexBy(srcArr, keyFn);
  const dst = indexBy(dstArr, keyFn);
  const missing = [];
  const extra = [];
  const changed = [];
  const canonicalFields = [
    'returns', 'language', 'security_definer', 'volatility', 'strict',
    'leakproof', 'window', 'parallel', 'cost', 'rows', 'config', 'body',
  ];
  let matchedCanonical = 0;
  let matchedMd5 = 0;

  for (const [key, s] of src) {
    const d = dst.get(key);
    if (!d) {
      missing.push(key);
      continue;
    }
    const srcCanonical = schemaFunctions ? schemaFunctions.get(key) : null;
    if (srcCanonical && typeof d.definition === 'string' && d.definition.length > 0) {
      const dstCanonical = canonicalizeFunctionDefinition(d.definition);
      if (!dstCanonical) {
        changed.push(`${key} [definition unparseable]`);
        continue;
      }
      const diffs = canonicalFields.filter(
        (f) => JSON.stringify(srcCanonical[f] ?? null) !== JSON.stringify(dstCanonical[f] ?? null)
      );
      if (!!s.security_definer !== !!d.security_definer) diffs.push('security_definer (audit flag)');
      if (s.kind !== d.kind) diffs.push('kind');
      if (diffs.length > 0) changed.push(`${key} [${diffs.join(', ')}]`);
      else matchedCanonical++;
    } else {
      const diffs = ['kind', 'security_definer', 'definition_md5'].filter(
        (f) => JSON.stringify(s[f] ?? null) !== JSON.stringify(d[f] ?? null)
      );
      if (diffs.length > 0) changed.push(`${key} [${diffs.join(', ')}]`);
      else matchedMd5++;
    }
  }
  for (const key of dst.keys()) if (!src.has(key)) extra.push(key);

  if (missing.length > 0) {
    sectionFailure(section, `functions: ${missing.length} object(s) missing on destination: ${fmtKeys(missing)}`);
  }
  if (changed.length > 0) {
    sectionFailure(section, `functions: ${changed.length} object(s) differ from ${sourceLabel}: ${fmtKeys(changed)}`);
  }
  if (extra.length > 0) {
    sectionFailure(section, `functions: ${extra.length} unexpected extra object(s) on destination: ${fmtKeys(extra)}`);
  }
  sectionNote(
    section,
    `functions: ${sourceLabel}=${src.size}, destination=${dst.size}, matched=${src.size - missing.length - changed.length}` +
      (schemaFunctions ? ` (schema-definition=${matchedCanonical}, md5=${matchedMd5})` : '')
  );
}

function compareDatabase(section, a, b, sourceLabel, options = {}) {
  const srcMajor = String(a.server_version || '').split('.')[0];
  const dstMajor = String(b.server_version || '').split('.')[0];
  sectionNote(section, `PostgreSQL ${sourceLabel}=${a.server_version}, destination=${b.server_version}`);
  if (srcMajor !== dstMajor) {
    sectionWarning(section, `PostgreSQL major version differs (${sourceLabel} ${a.server_version}, destination ${b.server_version})`);
  }

  // Roles
  const srcRoles = indexBy(a.roles, (r) => r.name);
  const dstRoles = indexBy(b.roles, (r) => r.name);
  const missingRoles = [];
  const extraRoles = [];
  const roleAttrDiffsCritical = [];
  const roleAttrDiffsWarning = [];
  const criticalRoles = new Set(['service_role', 'authenticated', 'anon', 'authenticator', 'supabase_auth_admin']);
  for (const [name, s] of srcRoles) {
    const d = dstRoles.get(name);
    if (!d) {
      missingRoles.push(name);
      continue;
    }
    const attrs = ['superuser', 'inherit', 'createrole', 'createdb', 'login', 'replication', 'bypassrls'];
    const diffs = attrs.filter((f) => !!s[f] !== !!d[f]);
    if (diffs.length > 0) {
      const entry = `${name} [${diffs.join(', ')}]`;
      if (criticalRoles.has(name)) roleAttrDiffsCritical.push(entry);
      else roleAttrDiffsWarning.push(entry);
    }
  }
  for (const name of dstRoles.keys()) if (!srcRoles.has(name)) extraRoles.push(name);
  if (missingRoles.length > 0) sectionFailure(section, `Roles missing on destination: ${fmtKeys(missingRoles)}`);
  if (roleAttrDiffsCritical.length > 0) sectionFailure(section, `Critical role attribute differences: ${fmtKeys(roleAttrDiffsCritical)}`);
  if (roleAttrDiffsWarning.length > 0) sectionWarning(section, `Role attribute differences on pre-existing infrastructure roles: ${fmtKeys(roleAttrDiffsWarning)}`);
  sectionNote(section, `Roles: ${sourceLabel}=${srcRoles.size}, destination=${dstRoles.size}, extra_destination_infrastructure_roles=${extraRoles.length}`);

  // Role memberships (source memberships must exist on destination)
  const memberKey = (m) => `${m.role}=>${m.member}`;
  const srcMembers = indexBy(a.role_members, memberKey);
  const dstMembers = indexBy(b.role_members, memberKey);
  const missingMembers = [...srcMembers.keys()].filter((k) => !dstMembers.has(k));
  if (missingMembers.length > 0) {
    sectionFailure(section, `Role memberships missing on destination: ${fmtKeys(missingMembers)}`);
  }
  const extraMembers = [...dstMembers.keys()].filter((k) => !srcMembers.has(k));
  if (extraMembers.length > 0) {
    sectionWarning(section, `Extra role memberships on destination: ${fmtKeys(extraMembers)}`);
  }
  sectionNote(section, `Role memberships: ${sourceLabel}=${srcMembers.size}, destination=${dstMembers.size}`);

  // Extensions (source extensions must be installed; version differences are warnings)
  const srcExts = indexBy(a.extensions, (e) => e.name);
  const dstExts = indexBy(b.extensions, (e) => e.name);
  for (const [name, s] of srcExts) {
    const d = dstExts.get(name);
    if (!d) {
      sectionFailure(section, `Extension missing on destination: ${name}`);
    } else if (s.version !== d.version || s.schema !== d.schema) {
      sectionWarning(section, `Extension difference for ${name}: ${sourceLabel} version/schema=${s.version}/${s.schema}, destination=${d.version}/${d.schema}`);
    }
  }
  sectionNote(section, `Extensions: ${sourceLabel}=[${[...srcExts.keys()].sort().join(', ')}], destination=[${[...dstExts.keys()].sort().join(', ')}]`);

  // Public schema objects
  const keyedOpts = (extraCritical) => ({ extraCritical, sourceLabel });
  compareKeyed(section, 'tables', a.tables, b.tables, (t) => t.name, ['kind', 'rls_enabled', 'rls_forced'], keyedOpts(true));
  compareKeyed(section, 'views', a.views, b.views, (v) => v.name, ['kind', 'definition_md5'], keyedOpts(true));
  compareKeyed(section, 'columns', normalizeColumnPositions(a.columns), normalizeColumnPositions(b.columns), (c) => `${c.table}.${c.column}`, ['position', 'type', 'not_null', 'default', 'identity', 'generated'], keyedOpts(true));
  compareKeyed(section, 'constraints', a.constraints, b.constraints, (c) => `${c.table}.${c.name}`, ['type', 'definition', 'validated'], keyedOpts(true));
  compareKeyed(section, 'indexes', a.indexes, b.indexes, (i) => `${i.table}.${i.name}`, ['definition'], keyedOpts(true));
  compareFunctions(section, a.functions, b.functions, { sourceLabel, schemaFunctions: options.schemaFunctions });
  compareKeyed(section, 'triggers', a.triggers, b.triggers, (t) => `${t.table}.${t.name}`, ['enabled', 'definition'], keyedOpts(true));
  compareKeyed(section, 'event_triggers', a.event_triggers, b.event_triggers, (t) => t.name, ['event', 'enabled', 'definition_md5'], {
    ...keyedOpts(true),
    // pg_graphql installs these event triggers on self-hosted instances.
    allowExtra: (name) => /^graphql_watch_/.test(name),
  });
  compareKeyed(section, 'rls_policies', a.rls_policies, b.rls_policies, (p) => `${p.table}.${p.name}`, ['permissive', 'roles', 'cmd', 'qual', 'with_check'], keyedOpts(true));
  compareKeyed(section, 'sequences', a.sequences, b.sequences, (s) => s.name, ['data_type', 'start', 'min', 'max', 'increment', 'cycle'], keyedOpts(true));
  compareKeyed(section, 'publications', a.publications, b.publications, (p) => p.name, ['all_tables', 'insert', 'update', 'delete', 'truncate'], keyedOpts(false));
  compareKeyed(section, 'publication_tables', a.publication_tables, b.publication_tables, (p) => `${p.publication}.${p.schema}.${p.table}`, [], keyedOpts(false));

  // Grants: source grants must all exist on destination; extra grants are warnings
  const grantKey = (g) => `${g.kind || ''}|${g.object || g.schema || ''}|${g.grantee}|${g.privilege}`;
  const srcRelGrants = indexBy(a.grants_relations, grantKey);
  const dstRelGrants = indexBy(b.grants_relations, grantKey);
  const missingRelGrants = [...srcRelGrants.keys()].filter((k) => !dstRelGrants.has(k));
  if (missingRelGrants.length > 0) {
    sectionFailure(section, `Relation grants missing on destination: ${fmtKeys(missingRelGrants)}`);
  }
  const extraRelGrants = [...dstRelGrants.keys()].filter((k) => !srcRelGrants.has(k));
  if (extraRelGrants.length > 0) sectionWarning(section, `Extra relation grants on destination: ${fmtKeys(extraRelGrants)}`);

  const fnGrantKey = (g) => `${g.object}|${g.grantee}|${g.privilege}`;
  compareKeyed(section, 'function grants', a.grants_functions, b.grants_functions, fnGrantKey, [], keyedOpts(false));
  compareKeyed(section, 'schema grants', a.grants_schemas, b.grants_schemas, (g) => `${g.grantee}|${g.privilege}`, [], keyedOpts(false));
  compareKeyed(section, 'default privileges', a.default_privileges, b.default_privileges, (g) => `${g.owner}|${g.schema}|${g.object_type}|${g.grantee}|${g.privilege}`, [], keyedOpts(false));

  // Cron jobs
  if (a.cron_jobs === null) {
    sectionNote(section, `pg_cron not detected on ${sourceLabel}; no cron jobs compared.`);
  } else {
    compareKeyed(section, 'cron jobs', a.cron_jobs, b.cron_jobs || [], (j) => j.name || '(unnamed)', ['schedule', 'command', 'active'], keyedOpts(false));
  }

  // Vault secrets count only (values are never read or copied by these scripts)
  const srcVault = a.vault_secrets?.count ?? null;
  const dstVault = b.vault_secrets?.count ?? null;
  if (srcVault !== null) {
    if (dstVault === null) {
      sectionFailure(section, `Vault extension/secrets table missing on destination while ${sourceLabel} has ${srcVault} secret(s)`);
    } else if (srcVault !== dstVault) {
      sectionFailure(section, `Vault secret count differs: ${sourceLabel}=${srcVault}, destination=${dstVault}. Re-enter secrets manually in destination Vault.`);
    }
  }

  // Auth security summary (password hash fingerprint, without exposing hashes)
  if (a.auth_security && b.auth_security) {
    for (const field of ['users_total', 'users_with_password', 'password_fingerprint']) {
      if (a.auth_security[field] !== b.auth_security[field]) {
        sectionFailure(section, `Auth security check "${field}" differs between ${sourceLabel} and destination (password hashes/users mismatch or filtering)`);
      }
    }
    sectionNote(section, `Auth users=${a.auth_security.users_total}, with_password=${a.auth_security.users_with_password}, hash fingerprint match=${a.auth_security.password_fingerprint === b.auth_security.password_fingerprint}`);
  }

  // Migration history (optional metadata)
  if (Array.isArray(a.migration_history)) {
    const srcHist = [...a.migration_history].sort();
    const dstHist = Array.isArray(b.migration_history) ? [...b.migration_history].sort() : [];
    if (JSON.stringify(srcHist) !== JSON.stringify(dstHist)) {
      sectionWarning(section, `Supabase migration history differs: ${sourceLabel}=${srcHist.length} versions, destination=${dstHist.length} versions`);
    }
  }

  // Row counts across public/auth/storage tables
  const ignoreCountTables = new Set([
    'auth.schema_migrations',
    'storage.migrations',
    'supabase_functions.migrations',
    'supabase_migrations.schema_migrations',
  ]);
  const srcCounts = a.table_row_counts || {};
  const dstCounts = b.table_row_counts || {};
  const allTables = Array.from(new Set([...Object.keys(srcCounts), ...Object.keys(dstCounts)])).sort();
  let matchedTables = 0;
  let activityGrowthTables = 0;
  let countMismatches = 0;
  for (const table of allTables) {
    if (ignoreCountTables.has(table)) continue;
    const s = srcCounts[table];
    const d = dstCounts[table];
    if (s === undefined) {
      if (table.startsWith('public.')) sectionFailure(section, `Unexpected extra table on destination: ${table}`);
      else sectionWarning(section, `Extra table on destination: ${table}`);
      continue;
    }
    if (d === undefined) {
      sectionFailure(section, `Table missing on destination: ${table}`);
      continue;
    }
    if (typeof s !== 'number' || typeof d !== 'number') {
      sectionWarning(section, `Row count unavailable for ${table}: ${sourceLabel}=${s}, destination=${d}`);
      continue;
    }
    if (s !== d) {
      if (isRuntimeActivityTable(table) && d > s) {
        activityGrowthTables++;
        sectionNote(section, `Runtime activity table grew on destination: ${table} ${sourceLabel}=${s} -> destination=${d} (post-snapshot activity; no rows removed)`);
      } else {
        countMismatches++;
        sectionFailure(section, `Table row count mismatch for ${table}: ${sourceLabel}=${s}, destination=${d}`);
      }
    } else {
      matchedTables++;
    }
  }
  sectionNote(section, `Table row counts matched: ${matchedTables} table(s); runtime activity growth: ${activityGrowthTables} table(s); mismatches: ${countMismatches}`);

  // Managed schema object inventory (informational; managed by platform versions)
  const srcManaged = a.managed_schema_objects?.length ?? 0;
  const dstManaged = b.managed_schema_objects?.length ?? 0;
  if (srcManaged !== dstManaged) {
    sectionWarning(section, `Managed auth/storage schema object count differs: ${sourceLabel}=${srcManaged}, destination=${dstManaged} (GoTrue/Storage version differences)`);
  }

  finalizeSection(section);
}

// ---------------------------------------------------------------------------
// 5. Critical application queries (REST samples compared by digest)
// ---------------------------------------------------------------------------
const CRITICAL_QUERIES = [
  { name: 'schools', path: 'schools?select=id,academic_year,current_term,country,district&order=id.asc&limit=10' },
  { name: 'classes', path: 'classes?select=id,school_id,name,level&order=id.asc&limit=10' },
  { name: 'subjects', path: 'subjects?select=id,school_id,name,code&order=id.asc&limit=10' },
  { name: 'profiles', path: 'profiles?select=id,current_role,school_id&order=id.asc&limit=10' },
  { name: 'enrollments', path: 'enrollments?select=id,student_id,class_id,academic_year,status&order=id.asc&limit=10' },
  { name: 'student_subjects', path: 'student_subjects?select=id,student_id,subject_id,academic_year&order=id.asc&limit=10' },
  { name: 'student_grades', path: 'student_grades?select=id,subject_id,term,academic_year,exam_type,test_type,percentage,grade&order=id.asc&limit=10' },
  { name: 'attendance', path: 'attendance?select=id,student_id,class_id,date,status&order=id.asc&limit=10' },
];

function describeFirstRowDiff(expected, actual) {
  const n = Math.min(expected.length, actual.length);
  for (let i = 0; i < n; i++) {
    const e = expected[i] || {};
    const a = actual[i] || {};
    for (const key of new Set([...Object.keys(e), ...Object.keys(a)])) {
      if (JSON.stringify(e[key] ?? null) !== JSON.stringify(a[key] ?? null)) {
        return `first difference at row ${i} column "${key}": baseline=${JSON.stringify(e[key] ?? null)}, destination=${JSON.stringify(a[key] ?? null)}`;
      }
    }
  }
  if (expected.length !== actual.length) {
    return `row count differs: baseline=${expected.length}, destination=${actual.length}`;
  }
  return null;
}

async function checkCriticalQueries() {
  const section = newSection('critical_queries');
  if (BASELINE_MODE) return checkCriticalQueriesBaseline(section);
  for (const query of CRITICAL_QUERIES) {
    try {
      const [srcRes, dstRes] = await Promise.all([
        fetchJson(`${SOURCE_URL}/rest/v1/${query.path}`, SOURCE_KEY, 60000),
        fetchJson(`${DEST_URL}/rest/v1/${query.path}`, DEST_KEY, 60000),
      ]);
      if (!srcRes.ok || !Array.isArray(srcRes.body)) {
        sectionFailure(section, `Critical query "${query.name}" failed on source (HTTP ${srcRes.status})`);
        continue;
      }
      if (!dstRes.ok || !Array.isArray(dstRes.body)) {
        sectionFailure(section, `Critical query "${query.name}" failed on destination (HTTP ${dstRes.status})`);
        continue;
      }
      const srcDigest = digestRows(srcRes.body);
      const dstDigest = digestRows(dstRes.body);
      if (srcDigest !== dstDigest) {
        sectionFailure(section, `Critical query "${query.name}": result digest mismatch (source rows=${srcRes.body.length}, destination rows=${dstRes.body.length})`);
      } else {
        sectionNote(section, `Critical query "${query.name}": matched (${srcRes.body.length} sampled rows)`);
      }
    } catch (err) {
      sectionFailure(section, `Critical query "${query.name}" error: ${redact(err.message)}`);
    }
  }
  finalizeSection(section);
}

async function checkCriticalQueriesBaseline(section) {
  for (const query of CRITICAL_QUERIES) {
    try {
      const dstRes = await fetchJson(`${DEST_URL}/rest/v1/${query.path}`, DEST_KEY, 60000);
      if (!dstRes.ok || !Array.isArray(dstRes.body)) {
        sectionFailure(section, `Critical query "${query.name}" failed on destination (HTTP ${dstRes.status})`);
        continue;
      }
      const expected = baseline.data.criticalRows[query.name] || [];
      const expectedDigest = digestRows(expected);
      const dstDigest = digestRows(dstRes.body);
      if (expectedDigest !== dstDigest) {
        const detail = describeFirstRowDiff(expected, dstRes.body);
        sectionFailure(
          section,
          `Critical query "${query.name}": result digest mismatch against baseline (baseline rows=${expected.length}, destination rows=${dstRes.body.length})${detail ? `; ${detail}` : ''}`
        );
      } else {
        sectionNote(section, `Critical query "${query.name}": matched baseline (${expected.length} rows, derived from data.sql)`);
      }
    } catch (err) {
      sectionFailure(section, `Critical query "${query.name}" error: ${redact(err.message)}`);
    }
  }
  finalizeSection(section);
}

// ---------------------------------------------------------------------------
// Report generation
// ---------------------------------------------------------------------------
function computeOverall() {
  const sections = Object.values(report.sections);
  report.summary = {
    passed: sections.filter((s) => s.status === 'passed').length,
    failed: sections.filter((s) => s.status === 'failed').length,
    incomplete: sections.filter((s) => s.status === 'incomplete' || !s.status || s.status === 'skipped').length,
  };
  if (report.critical_failures.length > 0) report.overall_status = 'failed';
  else if (sections.some((s) => s.status === 'incomplete' || s.status === 'skipped')) report.overall_status = 'incomplete';
  else if (sections.length === 0) report.overall_status = 'incomplete';
  else report.overall_status = 'passed';
}

function renderMarkdown(r) {
  const lines = [];
  lines.push('# Migration Verification Report');
  lines.push('');
  lines.push(`Generated: ${r.generated_at}`);
  lines.push('');
  lines.push(`**Overall status: ${r.overall_status.toUpperCase()}**`);
  lines.push('');
  lines.push(`- Verification mode: ${r.mode === 'baseline' ? 'baseline snapshot (live source project not queried)' : 'live source comparison'}`);
  lines.push(`- Source host: \`${r.source_host || 'n/a'}\``);
  if (r.mode === 'baseline') lines.push(`- Baseline directory: \`${r.baseline_dir}\``);
  lines.push(`- Destination host: \`${r.destination_host || 'n/a'}\``);
  lines.push(`- Sections: passed=${r.summary.passed}, failed=${r.summary.failed}, incomplete=${r.summary.incomplete}`);
  lines.push('');
  if (r.mode === 'baseline') {
    lines.push('Baseline mode compares the destination against the authoritative migration snapshot (`schema-audit.json`, `data.sql`, `storage/manifest.json`) and the live read-only source audit (`migration/artifacts/source-audit.json`), because the source project was unreachable.');
    lines.push('');
  }
  lines.push('Cutover must NOT proceed unless this report shows `PASSED`. Do not treat `INCOMPLETE` as success.');
  lines.push('');
  lines.push('## Section summary');
  lines.push('');
  lines.push('| Section | Status | Critical failures | Warnings | Notes |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const s of Object.values(r.sections)) {
    lines.push(`| ${s.name} | ${s.status} | ${s.failures.length} | ${s.warnings.length} | ${s.notes.length} |`);
  }
  lines.push('');

  lines.push('## Critical failures');
  lines.push('');
  if (r.critical_failures.length === 0) lines.push('None.');
  else for (const f of r.critical_failures) lines.push(`- **${f.section}**: ${f.message}`);
  lines.push('');

  lines.push('## Warnings and informational discrepancies');
  lines.push('');
  if (r.warnings.length === 0) lines.push('None.');
  else for (const w of r.warnings) lines.push(`- **${w.section}**: ${w.message}`);
  lines.push('');

  if (r.missing_inputs.length > 0) {
    lines.push('## Missing inputs (checks not run)');
    lines.push('');
    for (const m of r.missing_inputs) lines.push(`- ${m}`);
    lines.push('');
  }

  lines.push('## Section details');
  lines.push('');
  for (const s of Object.values(r.sections)) {
    lines.push(`### ${s.name} (${s.status})`);
    lines.push('');
    for (const n of s.notes) lines.push(`- ${n}`);
    for (const f of s.failures) lines.push(`- FAILURE: ${f}`);
    for (const w of s.warnings) lines.push(`- WARNING: ${w}`);
    if (s.notes.length + s.failures.length + s.warnings.length === 0) lines.push('- No entries.');
    lines.push('');
  }

  lines.push('## Manual checks still required');
  lines.push('');
  lines.push('- Browser login with a known account and one password reset on the self-hosted stack (verifies GoTrue SMTP, redirect URLs and JWT secrets).');
  lines.push('- Self-hosted JWT secret / signing keys must match the deployed self-hosted stack keys used by the app env; original cloud signing keys are not copied by SQL dumps.');
  lines.push('- OAuth providers (if ever enabled), SMTP server credentials, Auth rate limits, CAPTCHA, MFA TOTP settings and redirect URLs must be mirrored in the self-hosted Auth env (dashboard config was email-only on source).');
  lines.push('- Edge Functions: confirm via Supabase dashboard/Management API that no deployed functions exist and migrate secrets if any are found.');
  lines.push('- Realtime: verify self-hosted Realtime service is subscribed to the migrated publication tables and app subscriptions connect.');
  lines.push('- Vault secrets must be re-entered manually if the count check reported any.');
  lines.push('- Run a write smoke test on a staging clone (grade edit, PDF generation/download, logo upload) before production cutover.');
  lines.push('');
  return lines.join('\n') + '\n';
}

function criticalSelectSpec() {
  const spec = {};
  for (const query of CRITICAL_QUERIES) {
    const [table, qs] = query.path.split('?');
    const params = new URLSearchParams(qs || '');
    spec[table] = (params.get('select') || 'id').split(',').filter(Boolean);
  }
  return spec;
}

async function main() {
  const missing = [];
  if (!BASELINE_MODE) {
    if (!SOURCE_URL) missing.push('SOURCE_SUPABASE_URL (or VITE_SUPABASE_URL)');
    if (!SOURCE_KEY) missing.push('SOURCE_SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SERVICE_ROLE_KEY)');
  }
  if (!DEST_URL) missing.push('SELF_HOSTED_SUPABASE_URL');
  if (!DEST_KEY) missing.push('SELF_HOSTED_SUPABASE_SERVICE_ROLE_KEY');
  if (missing.length > 0) {
    console.error(`Missing required environment values: ${missing.join(', ')}`);
    process.exit(2);
  }

  if (BASELINE_MODE) {
    if (!fs.existsSync(BASELINE_DIR)) {
      console.error(`Baseline directory not found: ${BASELINE_DIR}`);
      process.exit(2);
    }
    try {
      log(`Loading baseline snapshot ${rel(BASELINE_DIR)} (parsing data.sql)...`);
      baseline = await loadBaseline(BASELINE_DIR, { criticalSelects: criticalSelectSpec() });
    } catch (err) {
      console.error(`Failed to load baseline: ${redact(err.message)}`);
      process.exit(2);
    }
    const missingBaseline = [];
    if (!baseline.schemaAudit) missingBaseline.push('schema-audit.json');
    if (!baseline.storageManifest) missingBaseline.push('storage/manifest.json');
    if (missingBaseline.length > 0) {
      console.error(`Baseline snapshot is missing required file(s): ${missingBaseline.join(', ')}`);
      process.exit(2);
    }
  }

  log(`Verifying ${BASELINE_MODE ? 'baseline' : 'source'} ${report.source_host} -> destination ${report.destination_host}`);
  const sections = [
    ['api_schema_and_counts', checkApiSchema],
    ['auth', checkAuth],
    ['storage', checkStorage],
    ['database_schema_and_objects', checkDatabase],
    ['critical_queries', checkCriticalQueries],
  ];
  for (const [name, fn] of sections) {
    try {
      await fn();
    } catch (err) {
      const existing = report.sections[name] || newSection(name);
      sectionFailure(existing, `Unexpected error: ${redact(err.message)}`);
      finalizeSection(existing);
    }
  }

  computeOverall();
  // Ensure skipped/not-executed sections exist as incomplete rather than missing.
  for (const [name] of sections) {
    if (!report.sections[name]) {
      const s = newSection(name);
      s.status = 'incomplete';
      s.notes.push('Section did not run.');
    }
  }
  computeOverall();

  const artifactsDir = path.join(MIGRATION_DIR, 'artifacts');
  fs.mkdirSync(artifactsDir, { recursive: true });
  const jsonPath = path.join(artifactsDir, 'verification-report.json');
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
  const mdPath = path.join(MIGRATION_DIR, 'verification-report.md');
  fs.writeFileSync(mdPath, renderMarkdown(report));

  log(`Wrote ${rel(jsonPath)}`);
  log(`Wrote ${rel(mdPath)}`);
  log(`Overall status: ${report.overall_status.toUpperCase()} (critical failures: ${report.critical_failures.length}, warnings: ${report.warnings.length})`);
  if (report.critical_failures.length > 0) {
    log('Critical failures:');
    for (const f of report.critical_failures.slice(0, 20)) log(`  - [${f.section}] ${f.message}`);
  }
  if (report.missing_inputs.length > 0) {
    log(`Missing inputs: ${report.missing_inputs.join('; ')}`);
  }
  process.exit(report.overall_status === 'passed' ? 0 : 1);
}

main().catch((err) => {
  console.error(redact(err.message));
  process.exit(1);
});
