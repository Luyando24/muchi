#!/usr/bin/env node
/**
 * Read-only audit of the source (Supabase Cloud) project.
 *
 * Uses the REST/OpenAPI, Auth Admin and Storage APIs with the service-role key.
 * Never prints or writes secrets, emails or user PII; only structure, counts
 * and aggregate auth statistics.
 *
 * Env (loaded from repo .env + .env.local, or files listed in SOURCE_ENV_FILE):
 *   SOURCE_SUPABASE_URL (or VITE_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL)
 *   SOURCE_SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SERVICE_ROLE_KEY)
 *
 * Optional:
 *   AUDIT_OUT  output JSON path (default migration/artifacts/source-audit.json)
 *   STORAGE_MANIFEST_OUT path for object manifest
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');

function loadEnv() {
  const files = process.env.SOURCE_ENV_FILE
    ? process.env.SOURCE_ENV_FILE.split(',').map((f) => f.trim()).filter(Boolean)
    : [path.join(repoRoot, '.env'), path.join(repoRoot, '.env.local')];
  for (const file of files) {
    if (fs.existsSync(file)) {
      dotenv.config({ path: file, override: file.endsWith('.env.local'), quiet: true });
    }
  }
}

loadEnv();

const SUPABASE_URL = (
  process.env.SOURCE_SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  ''
).replace(/\/+$/, '');
const SERVICE_KEY =
  process.env.SOURCE_SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  '';

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('Missing source credentials.');
  console.error(
    'Set SOURCE_SUPABASE_URL/VITE_SUPABASE_URL and SOURCE_SUPABASE_SERVICE_ROLE_KEY/SUPABASE_SERVICE_ROLE_KEY.'
  );
  process.exit(2);
}

const AUTH_HEADERS = {
  apikey: SERVICE_KEY,
  Authorization: `Bearer ${SERVICE_KEY}`,
};

const AUDIT_OUT =
  process.env.AUDIT_OUT ||
  path.join(repoRoot, 'migration', 'artifacts', 'source-audit.json');
const STORAGE_MANIFEST_OUT =
  process.env.STORAGE_MANIFEST_OUT ||
  path.join(repoRoot, 'migration', 'artifacts', 'source-storage-manifest.json');

const PHASE_LIMITS = {
  storageMaxFiles: Number(process.env.STORAGE_MAX_FILES || 100000),
  httpConcurrency: Number(process.env.AUDIT_CONCURRENCY || 4),
};

function safeHost(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return 'invalid-url';
  }
}

async function fetchJson(url, options = {}, timeoutMs = 30000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const text = await res.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    return { ok: res.ok, status: res.status, headers: res.headers, body, text };
  } finally {
    clearTimeout(timer);
  }
}

async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length || 1) }, async () => {
    while (index < items.length) {
      const current = index++;
      results[current] = await fn(items[current], current);
    }
  });
  await Promise.all(workers);
  return results;
}

async function fetchOpenApi() {
  const res = await fetchJson(`${SUPABASE_URL}/rest/v1/`, { headers: AUTH_HEADERS }, 60000);
  if (!res.ok || !res.body) {
    throw new Error(`OpenAPI request failed (${res.status})`);
  }
  return res.body;
}

function classifyPaths(openApi) {
  const paths = Object.keys(openApi.paths || {});
  const rpc = paths
    .filter((p) => p.startsWith('/rpc/'))
    .map((p) => ({
      name: p.slice('/rpc/'.length),
      methods: Object.keys(openApi.paths[p] || {}).map((m) => m.toUpperCase()),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const tablePaths = paths
    .filter((p) => p !== '/' && !p.startsWith('/rpc/'))
    .map((p) => p.replace(/^\//, ''))
    .sort();

  return { rpc, tablePaths };
}

async function countTable(table) {
  // HEAD with count=exact avoids transferring rows.
  const attempt = async (mode) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?select=*`, {
        method: 'HEAD',
        headers: {
          ...AUTH_HEADERS,
          Prefer: `count=${mode}`,
          Range: '0-0',
        },
        signal: controller.signal,
      });
      const contentRange = res.headers.get('content-range') || '';
      const match = contentRange.match(/\/(\d+|\*)$/);
      const count = match && match[1] !== '*' ? Number(match[1]) : null;
      if (res.status === 401 || res.status === 403 || res.status === 404) {
        return { ok: false, status: res.status, count: null, error: `HTTP ${res.status}`, mode };
      }
      return {
        ok: res.ok || res.status === 206,
        status: res.status,
        count,
        mode,
      };
    } catch (err) {
      return { ok: false, status: 0, count: null, error: err.message, mode };
    } finally {
      clearTimeout(timer);
    }
  };

  const exact = await attempt('exact');
  if (exact.ok && exact.count !== null) {
    return { ...exact, count_type: 'exact' };
  }
  if (exact.status === 401 || exact.status === 403 || exact.status === 404) {
    return exact;
  }
  const estimated = await attempt('estimated');
  if (estimated.ok && estimated.count !== null) {
    return { ...estimated, count_type: 'estimated' };
  }
  return {
    ok: false,
    status: exact.status || estimated.status || 0,
    count: null,
    error: 'count unavailable (REST count timed out or was rejected)',
    mode: 'exact+estimated',
  };
}

async function auditTables(openApi, tablePaths) {
  const definitions = openApi.definitions || openApi.components?.schemas || {};
  const names = Array.from(
    new Set([
      ...tablePaths,
      ...Object.keys(definitions),
    ])
  ).sort();

  const counts = await mapWithConcurrency(names, PHASE_LIMITS.httpConcurrency, async (name) => {
    const def = definitions[name] || {};
    const properties = def.properties || {};
    return {
      table: name,
      ...(await countTable(name)),
      columns: Object.keys(properties).sort(),
      exposed_via_api: tablePaths.includes(name),
    };
  });

  return counts.sort((a, b) => a.table.localeCompare(b.table));
}

async function auditAuth() {
  const settingsRes = await fetchJson(`${SUPABASE_URL}/auth/v1/settings`, {
    headers: AUTH_HEADERS,
  });
  const s = settingsRes.body || {};
  const settings = {
    signup_disabled: s.disable_signup ?? null,
    mailer_autoconfirm: s.mailer_autoconfirm ?? null,
    phone_autoconfirm: s.phone_autoconfirm ?? null,
    sms_provider: s.sms_provider ?? null,
    saml_enabled: s.saml_enabled ?? null,
    external_providers_enabled: Object.entries(s.external || {})
      .filter(([, enabled]) => enabled)
      .map(([name]) => name)
      .sort(),
  };

  const providers = {};
  const roles = {};
  let confirmed = 0;
  let unconfirmed = 0;
  let withMfa = 0;
  let withPhone = 0;
  let withEmail = 0;
  let total = 0;
  const perPage = 50;

  const firstUrl = `${SUPABASE_URL}/auth/v1/admin/users?page=1&perPage=${perPage}`;
  const first = await fetchJson(firstUrl, { headers: AUTH_HEADERS }, 60000);
  if (!first.ok) {
    throw new Error(`Auth admin listUsers failed on page 1 (${first.status})`);
  }
  const headerTotal = parseInt(first.headers.get('x-total-count') || '', 10);
  const linkHeader = first.headers.get('link') || '';
  const lastMatch = linkHeader.match(/[?&]page=(\d+)[^>]*>;\s*rel="last"/);
  let lastPage = Number.isNaN(headerTotal)
    ? null
    : Math.max(1, Math.ceil(headerTotal / perPage));
  if (lastMatch) {
    lastPage = Math.max(lastPage || 1, parseInt(lastMatch[1], 10));
  }

  const pages = [];
  if (lastPage) {
    for (let p = 1; p <= Math.min(lastPage, 5000); p++) pages.push(p);
  } else {
    // Fallback: walk until an empty page.
    let p = 1;
    for (;;) {
      pages.push(p);
      if ((first.body?.users || []).length < perPage) break;
      p++;
      if (p > 5000) break;
    }
  }

  const pageResults = await mapWithConcurrency(pages, 4, async (page) => {
    if (page === 1) return first.body?.users || [];
    const res = await fetchJson(
      `${SUPABASE_URL}/auth/v1/admin/users?page=${page}&perPage=${perPage}`,
      { headers: AUTH_HEADERS },
      60000
    );
    if (!res.ok) return null;
    return Array.isArray(res.body?.users) ? res.body.users : [];
  });

  for (const users of pageResults) {
    if (!users) continue;
    for (const user of users) {
      total++;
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
  }

  return {
    settings,
    users: {
      total,
      reported_total: Number.isNaN(headerTotal) ? null : headerTotal,
      confirmed,
      unconfirmed,
      with_email: withEmail,
      with_phone: withPhone,
      with_mfa_factors: withMfa,
      roles,
      providers,
    },
  };
}

async function listBucketObjectsRecursive(bucketId) {
  const files = [];
  let truncated = false;
  const queue = [''];
  const pageSize = 1000;

  while (queue.length > 0) {
    const prefix = queue.shift();
    let offset = 0;
    for (;;) {
      if (files.length >= PHASE_LIMITS.storageMaxFiles) {
        truncated = true;
        return { files, truncated };
      }
      const res = await fetchJson(
        `${SUPABASE_URL}/storage/v1/object/list/${encodeURIComponent(bucketId)}`,
        {
          method: 'POST',
          headers: { ...AUTH_HEADERS, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prefix,
            limit: pageSize,
            offset,
            sortBy: { column: 'name', order: 'asc' },
          }),
        },
        60000
      );
      if (!res.ok) {
        throw new Error(`storage list failed for bucket ${bucketId} (${res.status})`);
      }
      const rows = Array.isArray(res.body) ? res.body : [];
      for (const row of rows) {
        if (!row || !row.name) continue;
        const full = prefix ? `${prefix}/${row.name}` : row.name;
        if (row.id == null) {
          // Folder placeholder
          queue.push(full);
        } else {
          files.push({
            bucket_id: bucketId,
            path: full,
            size: row.metadata?.size ?? null,
            mimetype: row.metadata?.mimetype ?? null,
            updated_at: row.updated_at ?? row.created_at ?? null,
          });
        }
      }
      if (rows.length < pageSize) break;
      offset += pageSize;
    }
  }
  return { files, truncated };
}

async function auditStorage() {
  const bucketsRes = await fetchJson(`${SUPABASE_URL}/storage/v1/bucket`, {
    headers: AUTH_HEADERS,
  });
  if (!bucketsRes.ok || !Array.isArray(bucketsRes.body)) {
    return {
      error: `Could not list buckets (HTTP ${bucketsRes.status})`,
      buckets: [],
      manifest: [],
    };
  }

  const buckets = [];
  const manifest = [];
  for (const bucket of bucketsRes.body) {
    const id = bucket.id || bucket.name;
    const info = {
      id,
      name: bucket.name || id,
      public: !!bucket.public,
      file_size_limit: bucket.file_size_limit ?? null,
      allowed_mime_types: bucket.allowed_mime_types ?? null,
      created_at: bucket.created_at ?? null,
      updated_at: bucket.updated_at ?? null,
      object_count: null,
      total_bytes: null,
      listing_error: null,
      listing_truncated: false,
    };
    try {
      const { files, truncated } = await listBucketObjectsRecursive(id);
      info.object_count = files.length;
      info.total_bytes = files.reduce((sum, f) => sum + (Number(f.size) || 0), 0);
      info.listing_truncated = truncated;
      manifest.push(...files);
    } catch (err) {
      info.listing_error = err.message;
    }
    buckets.push(info);
  }
  return { buckets, manifest };
}

function readRepoMetadata() {
  const supabaseDir = path.join(repoRoot, 'supabase');
  const tempDir = path.join(supabaseDir, '.temp');
  const read = (file) => {
    try {
      return fs.readFileSync(file, 'utf8').trim();
    } catch {
      return null;
    }
  };
  let linked = null;
  try {
    const parsed = JSON.parse(read(path.join(tempDir, 'linked-project.json')) || '{}');
    linked = { ref: parsed.ref || null, name: parsed.name || null };
  } catch {
    linked = null;
  }

  const migrationsDir = path.join(supabaseDir, 'migrations');
  let migrationFiles = [];
  try {
    migrationFiles = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  } catch {
    migrationFiles = [];
  }
  const edgeFunctionsDir = path.join(supabaseDir, 'functions');
  const edgeFunctionsPresent = fs.existsSync(edgeFunctionsDir);

  return {
    linked_project: linked,
    project_ref_file: read(path.join(tempDir, 'project-ref')),
    versions: {
      postgres: read(path.join(tempDir, 'postgres-version')),
      gotrue: read(path.join(tempDir, 'gotrue-version')),
      postgrest: read(path.join(tempDir, 'rest-version')),
      storage: read(path.join(tempDir, 'storage-version')),
      cli_latest: read(path.join(tempDir, 'cli-latest')),
    },
    migration_files_count: migrationFiles.length,
    latest_migrations: migrationFiles.slice(-10),
    edge_functions_directory_present: edgeFunctionsPresent,
    db_password_present_in_env: !!(
      process.env.SOURCE_DB_URL ||
      process.env.SUPABASE_DB_PASSWORD ||
      process.env.DATABASE_URL
    ),
  };
}

async function main() {
  console.log(`Auditing source project at ${safeHost(SUPABASE_URL)} (read-only)...`);
  const openApi = await fetchOpenApi();
  const { rpc, tablePaths } = classifyPaths(openApi);
  console.log(`OpenAPI exposed tables: ${tablePaths.length}, RPC functions: ${rpc.length}`);

  const tables = await auditTables(openApi, tablePaths);
  const totalRecords = tables.reduce((sum, t) => sum + (t.count || 0), 0);
  console.log(`Counted ${tables.length} relations, ${totalRecords} total records`);

  const auth = await auditAuth();
  console.log(`Auth users: ${auth.users.total}`);

  const storage = await auditStorage();
  console.log(
    `Storage buckets: ${storage.buckets.length}, files: ${storage.manifest.length}`
  );

  const audit = {
    generated_at: new Date().toISOString(),
    source: {
      host: safeHost(SUPABASE_URL),
      ssl: SUPABASE_URL.startsWith('https://'),
    },
    repo: readRepoMetadata(),
    database: {
      exposed_table_paths: tablePaths.length,
      relation_count: tables.length,
      total_records: totalRecords,
      tables,
      rpc_functions: rpc,
    },
    auth,
    storage: {
      buckets: storage.buckets,
      total_files: storage.manifest.length,
      total_bytes: storage.buckets.reduce((s, b) => s + (b.total_bytes || 0), 0),
    },
    inaccessible_without_database_credentials: [
      'Database roles and role memberships (pg_roles / pg_auth_members)',
      'Primary keys, foreign keys, unique constraints, check constraints',
      'Indexes and index definitions',
      'Functions/procedures bodies, triggers and trigger definitions',
      'Row Level Security enablement and policies',
      'Table/column/schema grants and default privileges',
      'Installed PostgreSQL extensions and their versions',
      'Database settings, cron jobs (pg_cron), webhooks, Vault secrets, publication membership',
      'Storage metadata tables (storage.buckets/storage.objects) raw rows',
      'Auth schema tables (auth.users hashes, auth.identities, auth.mfa_factors) raw rows',
      'Edge Function deployments and secrets (Supabase Management API / CLI)',
    ],
    errors: tables.filter((t) => !t.ok || t.count === null).map((t) => ({
      table: t.table,
      status: t.status,
      error: t.error || 'count unavailable',
    })),
  };

  fs.mkdirSync(path.dirname(AUDIT_OUT), { recursive: true });
  fs.writeFileSync(AUDIT_OUT, JSON.stringify(audit, null, 2));
  fs.writeFileSync(
    STORAGE_MANIFEST_OUT,
    JSON.stringify({ generated_at: audit.generated_at, objects: storage.manifest }, null, 2)
  );

  console.log(`Wrote ${path.relative(repoRoot, AUDIT_OUT)}`);
  console.log(`Wrote ${path.relative(repoRoot, STORAGE_MANIFEST_OUT)}`);
  if (audit.errors.length > 0) {
    console.log(`Warnings: ${audit.errors.length} relation count(s) unavailable`);
  }
}

main().catch((err) => {
  console.error('Audit failed:', err.message);
  process.exit(1);
});
