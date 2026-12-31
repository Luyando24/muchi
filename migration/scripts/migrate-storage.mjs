#!/usr/bin/env node
/**
 * Storage backup / restore for Supabase Storage.
 *
 * Commands:
 *   node migration/scripts/migrate-storage.mjs backup  --dir migration/backups/source/<ts>/storage
 *   node migration/scripts/migrate-storage.mjs restore --dir migration/backups/source/<ts>/storage [--overwrite] [--dry-run]
 *
 * backup: lists all buckets/objects on the source project, downloads every object
 *         preserving bucket + object path, records sha256 and bucket config in
 *         <dir>/manifest.json.
 * restore: reads <dir>/manifest.json, ensures destination buckets exist with the
 *          same config, verifies local file checksums, and uploads each object to
 *          the destination. Existing objects with the same size are skipped unless
 *          --overwrite is passed; different-size collisions are reported as errors
 *          unless --overwrite is passed.
 *
 * Env:
 *   Source: SOURCE_SUPABASE_URL (or VITE_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL),
 *           SOURCE_SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SERVICE_ROLE_KEY)
 *   Dest:   SELF_HOSTED_SUPABASE_URL, SELF_HOSTED_SUPABASE_SERVICE_ROLE_KEY
 *   Optional: STORAGE_CONCURRENCY (default 3)
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import {
  MIGRATION_DIR,
  loadMigrationEnv,
  redact,
  rel,
} from './lib/env.mjs';

loadMigrationEnv();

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
const CONCURRENCY = Math.max(1, Number(process.env.STORAGE_CONCURRENCY || 3));

function log(message) {
  console.log(redact(message));
}

function fail(message, code = 1) {
  console.error(redact(message));
  process.exit(code);
}

function makeClient(url, key, label) {
  if (!url || !key) {
    fail(`Missing ${label} credentials (${label === 'source' ? 'SOURCE_SUPABASE_URL/SOURCE_SUPABASE_SERVICE_ROLE_KEY' : 'SELF_HOSTED_SUPABASE_URL/SELF_HOSTED_SUPABASE_SERVICE_ROLE_KEY'}).`);
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function safeBucketDir(baseDir, bucketId) {
  if (!bucketId || /[\\/]/.test(bucketId) || bucketId === '.' || bucketId === '..') {
    throw new Error(`Unsafe bucket id: ${bucketId}`);
  }
  const dir = path.resolve(baseDir, bucketId);
  if (!dir.startsWith(path.resolve(baseDir) + path.sep)) {
    throw new Error(`Unsafe bucket path for ${bucketId}`);
  }
  return dir;
}

function safeFilePath(bucketDir, objectPath) {
  const parts = String(objectPath).split('/');
  if (
    !objectPath ||
    objectPath.startsWith('/') ||
    objectPath.includes('\\') ||
    parts.some((p) => p === '' || p === '.' || p === '..')
  ) {
    throw new Error(`Unsafe object path: ${objectPath}`);
  }
  const file = path.resolve(bucketDir, ...parts);
  if (!file.startsWith(path.resolve(bucketDir) + path.sep)) {
    throw new Error(`Object path escapes bucket dir: ${objectPath}`);
  }
  return file;
}

async function mapConcurrent(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length || 1) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

async function listBucketObjects(client, bucketId) {
  const files = [];
  const queue = [''];
  const pageSize = 1000;

  while (queue.length > 0) {
    const prefix = queue.shift();
    let offset = 0;
    for (;;) {
      const { data, error } = await client.storage
        .from(bucketId)
        .list(prefix, {
          limit: pageSize,
          offset,
          sortBy: { column: 'name', order: 'asc' },
        });
      if (error) throw new Error(`listing ${bucketId} failed: ${error.message}`);
      const rows = Array.isArray(data) ? data : [];
      for (const row of rows) {
        if (!row || !row.name) continue;
        const full = prefix ? `${prefix}/${row.name}` : row.name;
        if (row.id == null) {
          queue.push(full);
        } else {
          files.push({
            bucket_id: bucketId,
            path: full,
            size: row.metadata?.size ?? null,
            mimetype: row.metadata?.mimetype ?? null,
            cache_control: row.metadata?.cacheControl ?? null,
            updated_at: row.updated_at ?? row.created_at ?? null,
          });
        }
      }
      if (rows.length < pageSize) break;
      offset += pageSize;
    }
  }
  return files;
}

async function withRetry(label, attempts, fn) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastError = err;
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
      }
    }
  }
  throw new Error(`${label}: ${lastError?.message || lastError}`);
}

function bucketConfig(bucket) {
  const config = {
    id: bucket.id || bucket.name,
    name: bucket.name || bucket.id,
    public: !!bucket.public,
    file_size_limit: bucket.file_size_limit ?? null,
    allowed_mime_types: bucket.allowed_mime_types ?? null,
  };
  return config;
}

async function listBuckets(client) {
  const { data, error } = await client.storage.listBuckets();
  if (error) throw new Error(`listBuckets failed: ${error.message}`);
  return data || [];
}

async function downloadObject(client, bucketId, objectPath) {
  const { data, error } = await client.storage.from(bucketId).download(objectPath);
  if (error || !data) throw new Error(error?.message || 'download returned no data');
  return Buffer.from(await data.arrayBuffer());
}

async function cmdBackup(args) {
  const dirFlag = args.indexOf('--dir');
  if (dirFlag < 0 || !args[dirFlag + 1]) fail('backup requires --dir <storage-backup-dir>', 2);
  const outDir = path.resolve(args[dirFlag + 1]);
  const client = makeClient(SOURCE_URL, SOURCE_KEY, 'source');

  log(`Listing source storage buckets...`);
  const buckets = await listBuckets(client);
  const manifest = {
    generated_at: new Date().toISOString(),
    source_host: (() => {
      try { return new URL(SOURCE_URL).hostname; } catch { return 'unknown'; }
    })(),
    buckets: [],
    objects: [],
  };

  fs.mkdirSync(outDir, { recursive: true });

  for (const bucket of buckets) {
    const config = bucketConfig(bucket);
    const bucketDir = safeBucketDir(outDir, config.id);
    fs.mkdirSync(bucketDir, { recursive: true });
    const files = await listBucketObjects(client, config.id);
    log(`Bucket ${config.id}: ${files.length} objects (${files.reduce((s, f) => s + (Number(f.size) || 0), 0)} bytes)`);
    manifest.buckets.push({ ...config, object_count: files.length });
    manifest.objects.push(...files);
  }

  let completed = 0;
  let failedCount = 0;
  const failures = [];

  await mapConcurrent(manifest.objects, CONCURRENCY, async (obj) => {
    const bucketDir = safeBucketDir(outDir, obj.bucket_id);
    const filePath = safeFilePath(bucketDir, obj.path);
    try {
      const buffer = await withRetry(`download ${obj.bucket_id}/${obj.path}`, 3, () =>
        downloadObject(client, obj.bucket_id, obj.path)
      );
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, buffer);
      obj.local_file = path.relative(outDir, filePath).replace(/\\/g, '/');
      obj.size = buffer.length;
      obj.sha256 = sha256(buffer);
      completed++;
      if (completed % 25 === 0) {
        log(`Downloaded ${completed}/${manifest.objects.length} objects...`);
      }
    } catch (err) {
      failedCount++;
      obj.error = redact(err.message).slice(0, 300);
      failures.push({ bucket_id: obj.bucket_id, path: obj.path, error: obj.error });
    }
  });

  const manifestPath = path.join(outDir, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  const totalBytes = manifest.objects.reduce((s, o) => s + (Number(o.size) || 0), 0);
  log(`Wrote ${rel(manifestPath)}`);
  log(`Storage backup: ${completed} downloaded, ${failedCount} failed, ${totalBytes} bytes.`);
  if (failedCount > 0) {
    log(`Failed objects: ${JSON.stringify(failures.slice(0, 20))}`);
    process.exit(1);
  }
}

async function cmdRestore(args) {
  const flagValue = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : null;
  };
  const dir = flagValue('--dir');
  if (!dir) fail('restore requires --dir <storage-backup-dir>', 2);
  const backupDir = path.resolve(dir);
  const manifestPath = path.join(backupDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) fail(`Manifest not found: ${manifestPath}`);
  const overwrite = args.includes('--overwrite');
  const dryRun = args.includes('--dry-run');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const client = makeClient(DEST_URL, DEST_KEY, 'destination');

  const report = {
    started_at: new Date().toISOString(),
    dry_run: dryRun,
    overwrite,
    buckets_created: [],
    buckets_updated: [],
    bucket_config_mismatches: [],
    uploaded: 0,
    skipped_existing: 0,
    failed: 0,
    bytes_uploaded: 0,
    failures: [],
  };

  const existingBuckets = await listBuckets(client);
  const existingById = new Map(existingBuckets.map((b) => [b.id || b.name, b]));

  for (const cfg of manifest.buckets) {
    const existing = existingById.get(cfg.id);
    if (!existing) {
      if (dryRun) {
        log(`[dry-run] create bucket ${cfg.id}`);
      } else {
        const { error } = await client.storage.createBucket(cfg.id, {
          public: cfg.public,
          fileSizeLimit: cfg.file_size_limit ?? undefined,
          allowedMimeTypes: cfg.allowed_mime_types ?? undefined,
        });
        if (error) fail(`Creating bucket ${cfg.id} failed: ${error.message}`);
        log(`Created bucket ${cfg.id}`);
      }
      report.buckets_created.push(cfg.id);
      continue;
    }
    const sameConfig =
      !!existing.public === !!cfg.public &&
      (existing.file_size_limit ?? null) === (cfg.file_size_limit ?? null) &&
      JSON.stringify(existing.allowed_mime_types ?? null) === JSON.stringify(cfg.allowed_mime_types ?? null);
    if (!sameConfig) {
      report.bucket_config_mismatches.push({
        bucket: cfg.id,
        expected: cfg,
        actual: bucketConfig(existing),
      });
      if (args.includes('--update-bucket-config') && !dryRun) {
        const { error } = await client.storage.updateBucket(cfg.id, {
          public: cfg.public,
          fileSizeLimit: cfg.file_size_limit ?? undefined,
          allowedMimeTypes: cfg.allowed_mime_types ?? undefined,
        });
        if (error) fail(`Updating bucket ${cfg.id} failed: ${error.message}`);
        report.buckets_updated.push(cfg.id);
        log(`Updated bucket config for ${cfg.id}`);
      } else {
        log(`WARNING: bucket ${cfg.id} exists with different config (use --update-bucket-config to align)`);
      }
    }
  }

  // Existing destination object sizes for resume/collision handling.
  const destExisting = new Map();
  for (const cfg of manifest.buckets) {
    try {
      const files = await listBucketObjects(client, cfg.id);
      for (const f of files) destExisting.set(`${f.bucket_id}/${f.path}`, f);
    } catch (err) {
      report.failures.push({ bucket: cfg.id, error: redact(err.message).slice(0, 300) });
      report.failed++;
    }
  }

  await mapConcurrent(manifest.objects, CONCURRENCY, async (obj) => {
    const key = `${obj.bucket_id}/${obj.path}`;
    try {
      const bucketDir = safeBucketDir(backupDir, obj.bucket_id);
      const filePath = safeFilePath(bucketDir, obj.path);
      if (!fs.existsSync(filePath)) throw new Error('local backup file missing');
      const buffer = fs.readFileSync(filePath);
      const digest = sha256(buffer);
      if (obj.sha256 && digest !== obj.sha256) {
        throw new Error('local backup checksum mismatch');
      }
      if (obj.size != null && buffer.length !== obj.size) {
        throw new Error(`local backup size mismatch (${buffer.length} != ${obj.size})`);
      }

      const existing = destExisting.get(key);
      if (existing) {
        const sameSize = Number(existing.size) === buffer.length;
        if (sameSize && !overwrite) {
          report.skipped_existing++;
          return;
        }
        if (!overwrite) {
          throw new Error(`destination object exists with different size (${existing.size} vs ${buffer.length}); pass --overwrite to replace`);
        }
      }

      if (dryRun) {
        report.uploaded++;
        report.bytes_uploaded += buffer.length;
        return;
      }

      await withRetry(`upload ${key}`, 3, async () => {
        const { error } = await client.storage.from(obj.bucket_id).upload(obj.path, buffer, {
          contentType: obj.mimetype || 'application/octet-stream',
          upsert: !!existing || overwrite,
          ...(obj.cache_control ? { cacheControl: String(obj.cache_control) } : {}),
        });
        if (error) throw new Error(error.message);
      });
      report.uploaded++;
      report.bytes_uploaded += buffer.length;
      if ((report.uploaded + report.skipped_existing) % 25 === 0) {
        log(`Processed ${report.uploaded + report.skipped_existing}/${manifest.objects.length} objects...`);
      }
    } catch (err) {
      report.failed++;
      const failure = { bucket_id: obj.bucket_id, path: obj.path, error: redact(err.message).slice(0, 300) };
      report.failures.push(failure);
    }
  });

  report.finished_at = new Date().toISOString();
  report.total_objects = manifest.objects.length;
  const reportPath = path.join(MIGRATION_DIR, 'artifacts', 'storage-restore-report.json');
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  log(`Wrote ${rel(reportPath)}`);
  log(
    `Storage restore: ${report.uploaded} uploaded, ${report.skipped_existing} skipped (existing), ` +
    `${report.failed} failed, ${report.bytes_uploaded} bytes.`
  );
  if (report.failed > 0) {
    log(`Failures (first 20): ${JSON.stringify(report.failures.slice(0, 20))}`);
    process.exit(1);
  }
}

const [command, ...rest] = process.argv.slice(2);
if (command === 'backup') {
  cmdBackup(rest).catch((err) => fail(err.message));
} else if (command === 'restore') {
  cmdRestore(rest).catch((err) => fail(err.message));
} else {
  console.error('Usage: node migration/scripts/migrate-storage.mjs <backup|restore> --dir <storage-backup-dir> [flags]');
  process.exit(2);
}
