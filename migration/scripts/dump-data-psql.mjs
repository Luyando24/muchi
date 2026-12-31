#!/usr/bin/env node
/**
 * Builds a psql script that streams all rows of `public`, `auth` and `storage`
 * tables as pg_dump-compatible COPY blocks on stdout.
 *
 * Why psql instead of pg_dump: the source role has statement_timeout=2min and
 * the session pooler surfaces the resulting cancel as an SSL EOF on large
 * tables. The generated script sets statement_timeout=0 in its own session and
 * dumps every table in one REPEATABLE READ transaction for a consistent
 * snapshot.
 *
 * Output (stdout of this script, consumed by psql):
 *   SET statement_timeout=0; BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
 *   \echo COPY "schema"."table" ("col", ...) FROM stdin;
 *   COPY (SELECT "col", ... FROM "schema"."table") TO STDOUT;
 *   \echo __MUCHI_COPY_END_MARKER_4F2A9C__   (rewritten to the COPY \. terminator)
 *
 * Usage:
 *   node migration/scripts/dump-data-psql.mjs > data-dump.psql
 */
import fs from 'node:fs';
import { loadMigrationEnv, runPsql, redact } from './lib/env.mjs';

loadMigrationEnv();

const dbUrl = process.env.SOURCE_DB_URL;
if (!dbUrl) {
  console.error('Missing SOURCE_DB_URL.');
  process.exit(2);
}

const quoteIdent = (value) => `"${String(value).replace(/"/g, '""')}"`;

function queryJson(sql) {
  const res = runPsql(dbUrl, ['-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql]);
  if (!res.ok) {
    console.error(redact(`Source query failed: ${res.stderr.slice(0, 400)}`));
    process.exit(1);
  }
  const text = res.stdout.trim();
  return text ? JSON.parse(text) : [];
}

const tables = queryJson(`
  SELECT coalesce(json_agg(row_to_json(t) ORDER BY t.schema_name, t.table_name), '[]')::text
  FROM (
    SELECT n.nspname AS schema_name,
           c.relname AS table_name,
           pg_total_relation_size(c.oid) AS total_bytes,
           GREATEST(c.reltuples, 1)::bigint AS est_rows,
           (
             SELECT json_agg(a.attname ORDER BY a.attnum)
             FROM pg_attribute a
             WHERE a.attrelid = c.oid
               AND a.attnum > 0
               AND NOT a.attisdropped
               AND a.attgenerated = ''
           ) AS columns,
           (
             SELECT a.attname
             FROM pg_index i
             JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
             WHERE i.indrelid = c.oid
               AND i.indisprimary
               AND i.indnkeyatts = 1
           ) AS pk_column
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname IN ('public', 'auth', 'storage')
      AND c.relkind = 'r'
      AND NOT (n.nspname = 'auth' AND c.relname = 'schema_migrations')
      AND NOT (n.nspname = 'storage' AND c.relname = 'migrations')
  ) t
`);

const CHUNK_TARGET_BYTES = Number(process.env.DUMP_CHUNK_BYTES || 4 * 1024 * 1024);
const CHUNK_GROWTH_MARGIN = 1.15;

function queryScalar(sql) {
  const res = runPsql(dbUrl, ['-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql]);
  if (!res.ok) {
    console.error(redact(`Source query failed: ${res.stderr.slice(0, 400)}`));
    process.exit(1);
  }
  return Number(res.stdout.trim());
}

const lines = [];
lines.push('\\set ON_ERROR_STOP on');
lines.push('SET statement_timeout = 0;');
lines.push('SET lock_timeout = 0;');
lines.push('SET idle_in_transaction_session_timeout = 0;');
lines.push("SET client_encoding = 'UTF8';");
lines.push('SET standard_conforming_strings = on;');
lines.push('SET row_security = off;');
lines.push('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;');
lines.push('');
lines.push('\\echo --');
lines.push('\\echo -- PostgreSQL database dump (data only, psql COPY stream)');
lines.push('\\echo --');
lines.push('\\echo');
lines.push('\\echo SET statement_timeout = 0;');
lines.push('\\echo SET lock_timeout = 0;');
lines.push("\\echo SET client_encoding = 'UTF8';");
lines.push('\\echo SET standard_conforming_strings = on;');
lines.push('\\echo SET check_function_bodies = false;');
lines.push('\\echo SET client_min_messages = warning;');
lines.push('\\echo SET row_security = off;');
lines.push('\\echo');

function emitCopy(qualified, columnList, selectSql) {
  lines.push(`\\echo COPY ${qualified} (${columnList}) FROM stdin;`);
  lines.push(`${selectSql};`);
  // psql \echo cannot emit a literal backslash-dot line; the dump script's
  // sed filter rewrites this sentinel to the COPY terminator.
  lines.push('\\echo __MUCHI_COPY_END_MARKER_4F2A9C__');
  lines.push('\\echo');
}

for (const table of tables) {
  if (!Array.isArray(table.columns) || table.columns.length === 0) continue;
  const qualified = `${quoteIdent(table.schema_name)}.${quoteIdent(table.table_name)}`;
  const columnList = table.columns.map(quoteIdent).join(', ');

  if (table.total_bytes > CHUNK_TARGET_BYTES && table.pk_column) {
    const pk = quoteIdent(table.pk_column);
    const actualRows = queryScalar(`SELECT count(*) FROM ${qualified};`);
    const avgRowBytes = Math.max(1, Number(table.total_bytes) / Math.max(1, Number(table.est_rows)));
    const chunkLimit = Math.max(1, Math.floor(CHUNK_TARGET_BYTES / avgRowBytes));
    const chunkCount = Math.max(1, Math.ceil((actualRows * CHUNK_GROWTH_MARGIN) / chunkLimit) + 1);
    for (let chunk = 0; chunk < chunkCount; chunk++) {
      emitCopy(
        qualified,
        columnList,
        `COPY (SELECT ${columnList} FROM ${qualified} ORDER BY ${pk} LIMIT ${chunkLimit} OFFSET ${chunk * chunkLimit}) TO STDOUT`
      );
    }
  } else {
    emitCopy(qualified, columnList, `COPY (SELECT ${columnList} FROM ${qualified}) TO STDOUT`);
  }
}

lines.push('COMMIT;');
lines.push('');

process.stdout.write(lines.join('\n'));

if (process.env.DUMP_DATA_MANIFEST) {
  fs.writeFileSync(
    process.env.DUMP_DATA_MANIFEST,
    JSON.stringify(
      {
        generated_at: new Date().toISOString(),
        table_count: tables.length,
        tables: tables.map((t) => ({
          schema: t.schema_name,
          table: t.table_name,
          columns: t.columns,
        })),
      },
      null,
      2
    )
  );
}
