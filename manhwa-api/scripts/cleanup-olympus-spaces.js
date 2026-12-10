#!/usr/bin/env node
'use strict';

// Carefully scoped DigitalOcean Spaces cleanup. PostgreSQL is read-only by design.
const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');
const { Client } = require('pg');
const {
  S3Client, ListObjectsV2Command, DeleteObjectsCommand,
  GetBucketVersioningCommand, HeadObjectCommand
} = require('@aws-sdk/client-s3');

const ENV_FILE = process.env.OLYMPUS_ENV_FILE || path.resolve(__dirname, '../.env');
dotenv.config({ path: ENV_FILE, quiet: true });

const CSV_PATH = path.resolve(process.cwd(), 'olympus-spaces-review.csv');
const LOG_PATH = path.resolve(process.cwd(), 'olympus-spaces-delete.jsonl');
const MAX_DELETE = 1000;
const IMAGE_FIELDS = ['cover_url', 'cover_url_web', 'cover_url_tmo', 'cover_url_oni', 'banner_url'];

function csvEscape(value) { return '"' + String(value ?? '').replaceAll('"', '""') + '"'; }
function parseCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted && c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
    else if (c === '"') quoted = !quoted;
    else if (c === ',' && !quoted) { row.push(cell); cell = ''; }
    else if ((c === '\n' || c === '\r') && !quoted) {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const headers = rows.shift() || [];
  return rows.map(values => Object.fromEntries(headers.map((h, i) => [h, values[i] || ''])));
}
function normalizeKeyFromUrl(value, { bucket, endpoint }) {
  if (!value) return null;
  if (!/^https?:\/\//i.test(value)) return value.replace(/^\/+/, '') || null;
  let url;
  try { url = new URL(value); } catch { return null; }
  const endpointHost = new URL(endpoint).host.toLowerCase();
  const host = url.host.toLowerCase();
  let keyPath = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
  if (host === endpointHost) {
    if (keyPath.startsWith(bucket + '/')) keyPath = keyPath.slice(bucket.length + 1);
    else return null;
  } else if (host === (bucket + '.' + endpointHost).toLowerCase()) {
    // Virtual-hosted Spaces URL.
  } else {
    return null; // external URLs, including Olympus media, are intentionally ignored.
  }
  return keyPath || null;
}
function classifySeries(rows) {
  const target = [], excluded = [];
  for (const row of rows) {
    const origins = Array.isArray(row.origins) ? row.origins : [];
    const hits = origins.filter(x => /olympus/i.test(String(x)));
    if (!hits.length) continue;
    const others = origins.filter(x => !/olympus/i.test(String(x)));
    (others.length ? excluded : target).push({ ...row, other_origins: others });
  }
  return { target, excluded };
}
function assertSafePrefix(slug, allSlugs) {
  if (!slug || slug.includes('/') || slug === '.' || slug === '..') throw new Error('Slug inseguro; se cancela.');
  const prefix = slug + '/';
  if (allSlugs.some(other => other !== slug && (other + '/').startsWith(prefix))) {
    throw new Error('Prefijo ambiguo; se cancela.');
  }
  return prefix;
}
function selectPrefixKeys(slug, objects, allSlugs) {
  const prefix = assertSafePrefix(slug, allSlugs);
  return objects.filter(obj => obj.Key?.startsWith(prefix));
}
function isReferencedOutsideTarget(key, ownerId, allSeries, targetIds, config) {
  return allSeries.some(other => other.id !== ownerId && !targetIds.has(other.id)
    && [...other.urls].some(url => normalizeKeyFromUrl(url, config) === key));
}
async function listPrefix(s3, bucket, prefix) {
  const out = []; let token;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }));
    out.push(...(page.Contents || [])); token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return out;
}
function makeClient() {
  for (const k of ['DB_HOST','DB_USER','DB_PASSWORD','DO_SPACES_KEY','DO_SPACES_SECRET','DO_SPACES_BUCKET','DO_SPACES_ENDPOINT','DO_SPACES_REGION']) {
    if (!process.env[k]) throw new Error('Falta una variable requerida en manhwa-api/.env: ' + k);
  }
  const db = new Client({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME || 'manhwa_db', user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    options: '-c default_transaction_read_only=on',
    application_name: 'olympus_spaces_cleanup_read_only'
  });
  const s3 = new S3Client({
    endpoint: process.env.DO_SPACES_ENDPOINT, region: process.env.DO_SPACES_REGION,
    credentials: { accessKeyId: process.env.DO_SPACES_KEY, secretAccessKey: process.env.DO_SPACES_SECRET }
  });
  return { db, s3 };
}
async function querySelection(db) {
  // Run in an explicit transaction after verifying the server enforced read-only mode.
  await db.query('BEGIN READ ONLY');
  const mode = await db.query('SHOW default_transaction_read_only');
  if (mode.rows[0]?.default_transaction_read_only !== 'on') throw new Error('PostgreSQL no confirmó modo read-only.');
  const identity = await db.query('SELECT current_database() AS database, inet_server_addr()::text AS server_address, inet_server_port() AS server_port');
  const result = await db.query(`
    SELECT s.id::text, s.title, s.slug, s.origins, s.deleted_at,
           s.cover_url, s.cover_url_web, s.cover_url_tmo, s.cover_url_oni, s.banner_url,
           c.id AS chapter_id, cp.image_url
    FROM series s
    LEFT JOIN chapters c ON c.series_id = s.id
    LEFT JOIN chapter_pages cp ON cp.chapter_id = c.id
    ORDER BY s.slug, c.number, cp.page_number
  `);
  await db.query('COMMIT');
  return { rows: result.rows, identity: identity.rows[0] };
}
async function run() {
  const execute = process.argv.includes('--execute');
  const { db, s3 } = makeClient();
  const bucket = process.env.DO_SPACES_BUCKET;
  await db.connect();
  try {
    const { rows, identity } = await querySelection(db);
    // Extract unique series plus page URLs from joined read-only rows.
    const byId = new Map();
    for (const r of rows) {
      if (!byId.has(r.id)) byId.set(r.id, {
        id: r.id, title: r.title, slug: r.slug, origins: r.origins || [],
        deleted_at: r.deleted_at, urls: new Set()
      });
      if (r.image_url) byId.get(r.id).urls.add(r.image_url);
      for (const f of IMAGE_FIELDS) if (r[f]) byId.get(r.id).urls.add(r[f]);
    }
    const { target, excluded } = classifySeries([...byId.values()]);
    if (target.length + excluded.length === 0) {
      throw new Error(`La conexión a ${identity.database} en ${process.env.DB_HOST}:${Number(process.env.DB_PORT || 5432)} leyó ${byId.size} series y no encontró ninguna Olympus; se cancela el dry-run.`);
    }
    const targetIds = new Set(target.map(s => s.id));
    const allSlugs = [...byId.values()].map(x => x.slug);
    const keyOwners = new Map(), external = new Set();
    for (const s of target) {
      const prefix = assertSafePrefix(s.slug, allSlugs);
      const objects = await listPrefix(s3, bucket, prefix);
      const urlConfig = { bucket, endpoint: process.env.DO_SPACES_ENDPOINT };
      for (const obj of selectPrefixKeys(s.slug, objects, allSlugs)) {
        if (isReferencedOutsideTarget(obj.Key, s.id, [...byId.values()], targetIds, urlConfig)) continue;
        keyOwners.set(obj.Key, { series: s, size: Number(obj.Size || 0), source: 'prefijo' });
      }
      for (const url of s.urls) {
        const key = normalizeKeyFromUrl(url, urlConfig);
        if (key === null) { if (/^https?:\/\//i.test(url)) external.add(url); continue; }
        // Protect any Spaces key referenced by a non-target or excluded series.
        const owners = [...byId.values()].filter(other => other.id !== s.id && [...other.urls].some(u =>
          normalizeKeyFromUrl(u, { bucket, endpoint: process.env.DO_SPACES_ENDPOINT }) === key
        ));
        if (owners.length) continue;
        let size = keyOwners.get(key)?.size;
        if (size === undefined) {
          try { size = (await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))).ContentLength || 0; }
          catch (e) { if (['NotFound','NoSuchKey','404'].includes(e.name) || e.$metadata?.httpStatusCode === 404) continue; throw e; }
        }
        keyOwners.set(key, { series: s, size: Number(size), source: 'referencia' });
      }
    }
    const csvRows = [['series','slug','key']];
    for (const [key, item] of [...keyOwners].sort(([a],[b]) => a.localeCompare(b))) {
      csvRows.push([item.series.title, item.series.slug, key]);
    }
    const csv = csvRows.map(row => row.map(csvEscape).join(',')).join('\n') + '\n';

    if (!execute) {
      fs.writeFileSync(CSV_PATH, csv, { mode: 0o600 });
      const totalBytes = [...keyOwners.values()].reduce((n, x) => n + x.size, 0);
      const noFiles = target.filter(s => ![...keyOwners.values()].some(x => x.series.id === s.id));
      const versioning = await s3.send(new GetBucketVersioningCommand({ Bucket: bucket }));
      console.log(JSON.stringify({
        mode: 'dry-run',
        database: {
          configured_host: process.env.DB_HOST,
          configured_port: Number(process.env.DB_PORT || 5432),
          configured_name: process.env.DB_NAME || 'manhwa_db',
          connected_name: identity.database,
          server_address: identity.server_address,
          server_port: identity.server_port,
          total_series: byId.size,
          olympus_series: target.length + excluded.length
        },
        csv: CSV_PATH, series: target.length, keys: keyOwners.size,
        bytes: totalBytes, mebibytes: Number((totalBytes / 1048576).toFixed(2)),
        excluded_mixed_origins: excluded.map(s => ({ title:s.title, slug:s.slug, other_origins:s.other_origins })),
        series_without_files: noFiles.map(s => ({ title:s.title, slug:s.slug })),
        external_urls_ignored: external.size, bucket_versioning_status: versioning.Status || 'Disabled'
      }, null, 2));
      return;
    }

    if (!fs.existsSync(CSV_PATH)) throw new Error('No existe el CSV revisado; primero ejecuta dry-run.');
    const reviewed = parseCsv(fs.readFileSync(CSV_PATH, 'utf8'));
    const valid = new Set(keyOwners.keys());
    const keys = [...new Set(reviewed.map(x => x.key).filter(Boolean))];
    const previouslyDeleted = new Set(fs.existsSync(LOG_PATH) ? fs.readFileSync(LOG_PATH,'utf8').split('\n').filter(Boolean).flatMap(line => {
      try { const x = JSON.parse(line); return x.status === 'deleted' ? [x.key] : []; } catch { return []; }
    }) : []);
    const knownSlugs = new Set(target.map(s => s.slug));
    if (keys.some(key => {
      const row = reviewed.find(x => x.key === key);
      return !row || !knownSlugs.has(row.slug) || !key.startsWith(row.slug + '/')
        || (!valid.has(key) && !previouslyDeleted.has(key));
    })) throw new Error('El CSV incluye keys ajenas a la selección validada actual.');
    const answer = await askConfirmation();
    const expected = 'BORRAR ' + keys.length;
    if (answer !== expected) throw new Error('Confirmación incorrecta; no se borró nada.');
    const pending = keys.filter(k => !previouslyDeleted.has(k));
    for (let i = 0; i < pending.length; i += MAX_DELETE) {
      const batch = pending.slice(i, i + MAX_DELETE);
      let remaining = batch;
      for (let attempt = 1; remaining.length && attempt <= 4; attempt++) {
        const response = await s3.send(new DeleteObjectsCommand({
          Bucket: bucket, Delete: { Quiet: false, Objects: remaining.map(Key => ({ Key })) }
        }));
        const errors = new Map((response.Errors || []).map(e => [e.Key, e]));
        const deleted = new Set((response.Deleted || []).map(e => e.Key));
        for (const key of remaining) {
          const error = errors.get(key);
          const status = deleted.has(key) ? 'deleted' : error ? 'error' : 'unknown';
          fs.appendFileSync(LOG_PATH, JSON.stringify({ at:new Date().toISOString(), key, status, attempt, error:error?.Message || null }) + '\n', { mode:0o600 });
        }
        remaining = remaining.filter(k => !deleted.has(k));
        if (remaining.length && attempt < 4) await new Promise(r => setTimeout(r, 500 * 2 ** (attempt - 1)));
      }
    }
    let remainingCount = 0;
    for (const s of target) remainingCount += (await listPrefix(s3,bucket,s.slug + '/')).length;
    console.log(JSON.stringify({mode:'execute', attempted:keys.length, remaining_objects_in_series_prefixes:remainingCount, log:LOG_PATH},null,2));
  } finally { await db.end(); s3.destroy(); }
}
function askConfirmation() {
  return new Promise(resolve => {
    process.stdout.write('Para borrar, escribe exactamente BORRAR <número de keys>: ');
    process.stdin.setEncoding('utf8'); process.stdin.once('data', x => resolve(x.trim()));
  });
}
if (require.main === module) run().catch(e => { console.error('Error:', e.message); process.exitCode = 1; });
module.exports = { normalizeKeyFromUrl, classifySeries, assertSafePrefix, selectPrefixKeys, isReferencedOutsideTarget, parseCsv };
