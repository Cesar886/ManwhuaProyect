import test from 'node:test';
import assert from 'node:assert/strict';
import { readHomeRows, writeHomeRows, readPublicHomeRows, writePublicHomeRows } from '../src/lib/homeStorage.mjs';

const rows = Array.from({ length: 8 }, (_, row) => ({
  title: `Group ${row}`, query: `Group ${row}`, source: 'saved_search',
  series: Array.from({ length: 3 }, (_, i) => ({
    slug: `series-${row}-${i}`, title: `Series ${row}-${i}`, language: 'es', chapterCount: 4,
  })),
}));

function storage() {
  const data = new Map();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}

test('scope isolates users and languages and rejects partial overwrites', () => {
  const store = storage();
  assert.equal(writeHomeRows(store, 'user-a:es', 'es', rows), true);
  assert.equal(readHomeRows(store, 'user-b:es', 'es').length, 0);
  assert.equal(readHomeRows(store, 'user-a:en', 'en').length, 0);
  assert.equal(writeHomeRows(store, 'user-a:es', 'es', rows.slice(0, 2)), false);
  assert.equal(readHomeRows(store, 'user-a:es', 'es').length, 8);
  assert.equal(writeHomeRows(store, 'user-b:es', 'es', rows.slice(0, 2)), true);
  assert.equal(readHomeRows(store, 'user-b:es', 'es').length, 2);
  assert.equal(writeHomeRows(store, 'user-b:es', 'es', [{ ...rows[0], source: 'postgresql' }]), false);
});

test('corrupt, blocked and full storage degrades to the catalog fallback path', () => {
  const corrupt = { getItem: () => '{bad', setItem() {} };
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('full'); } };
  assert.deepEqual(readHomeRows(corrupt, 'guest:es', 'es'), []);
  assert.deepEqual(readHomeRows(blocked, 'guest:es', 'es'), []);
  assert.equal(writeHomeRows(blocked, 'guest:es', 'es', rows), false);
});

test('public rows keep a complete answer per user and language after a partial result', () => {
  const store = storage();
  const complete = Array.from({ length: 10 }, (_, row) => ({
    type: row % 2 ? 'similar' : 'popular', query: `Query ${row}`,
    series: Array.from({ length: 3 }, (_, i) => ({
      slug: `public-${row}-${i}`, title: `Series ${row}-${i}`, language: 'es', chapterCount: 4,
    })),
  }));
  assert.equal(writePublicHomeRows(store, 'user-a:es', 'es', complete), true);
  assert.equal(writePublicHomeRows(store, 'user-a:es', 'es', complete.slice(0, 9)), false);
  assert.equal(readPublicHomeRows(store, 'user-a:es', 'es').length, 10);
  assert.equal(readPublicHomeRows(store, 'user-b:es', 'es').length, 0);
  assert.equal(readPublicHomeRows(store, 'user-a:en', 'en').length, 0);
  assert.deepEqual(readPublicHomeRows({ getItem: () => '{bad' }, 'user-a:es', 'es'), []);
  assert.equal(writePublicHomeRows({ setItem() { throw new Error('full'); } }, 'user-a:es', 'es', complete), false);
});
