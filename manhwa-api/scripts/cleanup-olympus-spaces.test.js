'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeKeyFromUrl, classifySeries, assertSafePrefix, selectPrefixKeys, isReferencedOutsideTarget, parseCsv } = require('./cleanup-olympus-spaces');

test('detects only Olympus and retains deleted records; separates mixed origins', () => {
  const { target, excluded } = classifySeries([
    { slug:'dead', origins:['Olympus'], deleted_at:'2025-01-01' },
    { slug:'mixed', origins:['Olympus','TMO'] },
    { slug:'other', origins:['TMO'] },
    { slug:'case', origins:['olYMPus library'] }
  ]);
  assert.deepEqual(target.map(x => x.slug), ['dead','case']);
  assert.deepEqual(excluded.map(x => [x.slug,x.other_origins]), [['mixed',['TMO']]]);
});

test('maps Spaces virtual host and path-style URLs, ignores external origins', () => {
  const config = { bucket:'assets', endpoint:'https://sfo3.digitaloceanspaces.com' };
  assert.equal(normalizeKeyFromUrl('https://assets.sfo3.digitaloceanspaces.com/series/cap-0001/1.webp',config), 'series/cap-0001/1.webp');
  assert.equal(normalizeKeyFromUrl('https://sfo3.digitaloceanspaces.com/assets/series/cover.webp',config), 'series/cover.webp');
  assert.equal(normalizeKeyFromUrl('https://media.imagesolymp.xyz/x.jpg',config), null);
});

test('requires slash-terminated, unambiguous series prefix', () => {
  assert.equal(assertSafePrefix('slug',['slug','slug-long']), 'slug/');
  assert.throws(() => assertSafePrefix('',['slug']));
  assert.throws(() => assertSafePrefix('slug/path',['slug/path']));
});

test('selects orphan objects only under this exact series prefix', () => {
  const objects = [
    { Key:'olympus-story/cap-0001/1.webp' },
    { Key:'olympus-story/cover.webp' },
    { Key:'olympus-story-extra/cap-0001/1.webp' },
    { Key:'other/cap-0001/1.webp' }
  ];
  assert.deepEqual(selectPrefixKeys('olympus-story', objects, ['olympus-story','olympus-story-extra']).map(x => x.Key), [
    'olympus-story/cap-0001/1.webp', 'olympus-story/cover.webp'
  ]);
});

test('protects a candidate key referenced by any series outside the deletion target', () => {
  const config = { bucket:'assets', endpoint:'https://sfo3.digitaloceanspaces.com' };
  const rows = [
    { id:'olympus', urls:new Set(['https://assets.sfo3.digitaloceanspaces.com/olympus-story/cover.webp']) },
    { id:'ordinary', urls:new Set(['https://assets.sfo3.digitaloceanspaces.com/olympus-story/cover.webp']) }
  ];
  assert.equal(isReferencedOutsideTarget('olympus-story/cover.webp','olympus',rows,new Set(['olympus']),config), true);
  assert.equal(isReferencedOutsideTarget('olympus-story/other.webp','olympus',rows,new Set(['olympus']),config), false);
});

test('reads reviewed CSV including quoted commas and escaped quotes', () => {
  assert.deepEqual(parseCsv('"series","slug","key"\n"Title, ""A""","s","s/1.webp"\n'),
    [{series:'Title, "A"', slug:'s', key:'s/1.webp'}]);
});
