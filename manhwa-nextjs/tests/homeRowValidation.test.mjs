import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCatalogFallback, selectValidRows } from '../src/lib/homeRowValidation.mjs';

const buckets = [5, 15, 35, 75, 150, 250];
const catalog = buckets.flatMap((count, bucket) => Array.from({ length: 20 }, (_, i) => ({
  slug: `b${bucket}-${i}`, title: `Serie ${bucket}-${i}`, language: 'es', chapterCount: count,
  isAdult: false, updatedAt: new Date(2026, 1, i + 1).toISOString(),
})));

test('PostgreSQL fallback supplies only the approved 200+ row without history or IA', () => {
  const rows = buildCatalogFallback(catalog, 'es');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, 'Manhwas de 200 capítulos o más');
  assert.ok(rows[0].series.every((series) => series.chapterCount >= 200));
  assert.ok(rows.every((row) => row.series.length >= 3));
  assert.equal(new Set(rows.flatMap((row) => row.series.map((s) => s.slug))).size,
    rows.reduce((n, row) => n + row.series.length, 0));
  assert.equal(buildCatalogFallback(catalog, 'en').length, 0);
});

test('bad or duplicate rows cannot replace a valid row', () => {
  const good = { query: 'Buenos', title: 'Buenos', series: catalog.slice(0, 4) };
  const bad = { query: 'Malos', title: 'Malos', series: [catalog[0], { ...catalog[1], isAdult: true }, { ...catalog[2], chapterCount: 0 }] };
  const rows = selectValidRows([good, bad, good], 'es', 8);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].query, 'Buenos');
});
