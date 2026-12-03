import test from 'node:test';
import assert from 'node:assert/strict';

const { readSessionSnapshot, toSessionSnapshot, writeSessionSnapshot } = await import('../src/lib/sessionSnapshot.mjs');

function storageWith(value = null) {
  let stored = value;
  return {
    getItem: () => stored,
    setItem: (_key, next) => { stored = next; },
    removeItem: () => { stored = null; },
    value: () => stored,
  };
}

test('session snapshot keeps only visual identity fields', () => {
  assert.deepEqual(toSessionSnapshot({ id: 42, display_name: 'Luna', avatar_url: '/luna.webp', vip: true }), {
    id: '42', name: 'Luna', avatarUrl: '/luna.webp',
  });
});

test('session snapshot is replaced on account changes and cleared on logout', () => {
  const storage = storageWith();
  writeSessionSnapshot({ id: 1, name: 'Ana', avatar: '/ana.webp' }, storage);
  assert.deepEqual(readSessionSnapshot(storage), { id: '1', name: 'Ana', avatarUrl: '/ana.webp' });
  writeSessionSnapshot({ id: 2, username: 'Beto' }, storage);
  assert.deepEqual(readSessionSnapshot(storage), { id: '2', name: 'Beto', avatarUrl: null });
  writeSessionSnapshot(null, storage);
  assert.equal(readSessionSnapshot(storage), null);
});

test('invalid snapshot data is ignored', () => {
  assert.equal(readSessionSnapshot(storageWith('{not-json')), null);
  assert.equal(readSessionSnapshot(storageWith('{"name":"missing id"}')), null);
});
