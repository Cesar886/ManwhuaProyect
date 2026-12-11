#!/usr/bin/env node

// Restore missing cover URLs in the local development database from the
// published catalog. Existing cover fields are never overwritten.
const path = require('node:path');
const { isIP } = require('node:net');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { pool } = require('../src/config/database');

const host = String(process.env.DB_HOST || 'localhost').toLowerCase();
const isLoopback = host === 'localhost' || host === '::1'
  || (isIP(host) === 4 && host.split('.')[0] === '127');

const missingCoverCondition = `
  NULLIF(BTRIM(s.cover_url), '') IS NULL
  AND NULLIF(BTRIM(s.cover_url_web), '') IS NULL
  AND NULLIF(BTRIM(s.cover_url_tmo), '') IS NULL
  AND NULLIF(BTRIM(s.cover_url_oni), '') IS NULL
`;

async function restoreFromChapterPages(client) {
  const result = await client.query(`
    SELECT s.slug FROM series AS s
    WHERE s.deleted_at IS NULL AND s.chapter_count > 0 AND ${missingCoverCondition}
  `);
  const slugs = result.rows.map((row) => row.slug);
  const found = [];
  let cursor = 0;

  async function worker() {
    while (cursor < slugs.length) {
      const slug = slugs[cursor++];
      try {
        const response = await fetch(`http://127.0.0.1:3000/api/spaces/manhwas/${encodeURIComponent(slug)}/cover`, {
          headers: { Accept: 'application/json', Origin: 'http://localhost:5173' },
          signal: AbortSignal.timeout(12000),
        });
        if (!response.ok) continue;
        const payload = await response.json();
        const raw = payload?.data?.coverUrl;
        if (!raw) continue;
        const url = new URL(raw);
        if (url.protocol !== 'https:') continue;
        const image = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(8000) });
        if (image.ok && image.headers.get('content-type')?.startsWith('image/')) {
          found.push({ slug, url: url.href });
        }
      } catch {
        // La serie seguirá usando el placeholder si no existe una imagen válida.
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(4, slugs.length) }, worker));
  if (found.length === 0) return { recovered: 0, unresolved: slugs.length };

  const updated = await client.query(`
    UPDATE series AS s
    SET cover_url = source.url
    FROM jsonb_to_recordset($1::jsonb) AS source(slug text, url text)
    WHERE s.slug = source.slug AND s.deleted_at IS NULL AND ${missingCoverCondition}
  `, [JSON.stringify(found)]);
  return { recovered: updated.rowCount, unresolved: slugs.length - updated.rowCount };
}

async function main() {
  if (!isLoopback) throw new Error('Este script solo puede modificar una base de datos local.');

  const response = await fetch('https://manhwa.website/api/spaces/manhwas', {
    headers: { Accept: 'application/json', Origin: 'https://manhwa.website' },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`El catálogo público respondió ${response.status}`);

  const payload = await response.json();
  const catalog = payload?.data?.series;
  if (!Array.isArray(catalog) || catalog.length === 0) {
    throw new Error('El catálogo público no devolvió series.');
  }

  const covers = catalog.flatMap((series) => {
    const raw = series.cover_url || series.cover_url_web || series.cover_url_tmo
      || series.cover_url_oni || series.coverUrl || series.cover;
    if (!series.slug || !raw) return [];
    try {
      const url = new URL(raw);
      return url.protocol === 'https:' ? [{ slug: series.slug, url: url.href }] : [];
    } catch {
      return [];
    }
  });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(`
      UPDATE series AS s
      SET cover_url = source.url
      FROM jsonb_to_recordset($1::jsonb) AS source(slug text, url text)
      WHERE s.slug = source.slug
        AND s.deleted_at IS NULL
        AND ${missingCoverCondition}
    `, [JSON.stringify(covers)]);
    await client.query('COMMIT');
    console.log(`Portadas recuperadas en la base local: ${result.rowCount}`);
    if (process.argv.includes('--chapter-fallback')) {
      const chapter = await restoreFromChapterPages(client);
      console.log(`Imágenes de capítulo recuperadas: ${chapter.recovered}; sin imagen disponible: ${chapter.unresolved}`);
    }
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => pool.end());
