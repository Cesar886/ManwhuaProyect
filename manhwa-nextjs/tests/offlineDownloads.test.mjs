import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { OFFLINE_LIMITS } from '../src/lib/offlineConfig.mjs';
import { countsTowardsLimit, hasCapacity } from '../src/lib/offlineRules.mjs';

const source = fs.readFileSync(new URL('../src/lib/offlineDownloads.js', import.meta.url), 'utf8')
  .replace(/^import .*;\n/gm, '').replace(/\bexport (const|function|async function)\b/g, '$1');

function harness({ quota = 1000000, usage = 0, delayPage = null, delayTransfers = false } = {}) {
  const stores = new Map();
  const cachesByName = new Map();
  const local = new Map();
  const calls = [];
  let releasePage;
  let delayed = false;
  const heldTransfers = [];
  const indexedDB = {
    open() {
      const request = {};
      queueMicrotask(() => {
        const db = {
          createObjectStore(name) { stores.set(name, new Map()); },
          transaction(name) {
            let pending = 0;
            let aborted = false;
            const tx = { abort() { aborted = true; queueMicrotask(() => tx.onabort?.()); }, objectStore() {
              const values = stores.get(name);
              const perform = (fn) => {
                const operation = {};
                pending += 1;
                queueMicrotask(() => {
                  if (aborted) return;
                  operation.result = fn(); operation.onsuccess?.();
                  pending -= 1;
                  queueMicrotask(() => { if (!pending && !aborted) tx.oncomplete?.(); });
                });
                return operation;
              };
              return {
                get: (key) => perform(() => values.get(key)),
                getAll: () => perform(() => [...values.values()]),
                put: (value) => perform(() => { values.set(value.id ?? value.key, structuredClone(value)); return value.id ?? value.key; }),
                delete: (key) => perform(() => values.delete(key)),
              };
            } };
            return tx;
          },
          close() {},
        };
        request.result = db;
        if (!stores.size) request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  };
  const caches = {
    async open(name) {
      if (!cachesByName.has(name)) cachesByName.set(name, new Map());
      const cache = cachesByName.get(name);
      return {
        match: async (key) => cache.get(String(key)) || null,
        put: async (key, value) => { cache.set(String(key), value); },
        delete: async (key) => cache.delete(String(key)),
      };
    },
  };
  const fetch = async (url) => {
    const path = String(url);
    calls.push(path);
    if (path.endsWith('/entitlement')) return Response.json({ data: { userId: 7 } });
    const chapterNumber = path.match(/offline\/([^/]+)/)?.[1] || '1';
    const folder = `cap-${chapterNumber.padStart(4, '0')}`;
    if (path.endsWith('/manifest')) return Response.json({ data: { userId: 7, totalBytes: 100, pages: [
      { number: 1, url: `https://spaces.test/serie/${folder}/1.webp`, bytes: 50 },
      { number: 2, url: `https://spaces.test/serie/${folder}/2.webp`, bytes: 50 },
    ] } });
    if (path.includes('/pages/')) {
      if (delayPage && !delayed && path.endsWith(`/pages/${delayPage}`)) {
        delayed = true;
        await new Promise((resolve) => { releasePage = resolve; });
      }
      if (delayTransfers && path.endsWith('/pages/1')) await new Promise((resolve) => { heldTransfers.push(resolve); });
      return new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/webp' } });
    }
    return new Response('<html><main>reader</main></html>', { headers: { 'Content-Type': 'text/html' } });
  };
  const context = {
    indexedDB, caches, fetch, hasCapacity, countsTowardsLimit, OFFLINE_LIMITS,
    endpoint: (_name, path) => `https://api.test/${path}`,
    navigator: { onLine: true, serviceWorker: { controller: {}, ready: Promise.resolve(), register: async () => ({ active: {} }) }, storage: { estimate: async () => ({ quota, usage }), persist: async () => true } },
    window: { indexedDB, caches },
    localStorage: { getItem: (key) => local.get(key) || null, setItem: (key, value) => local.set(key, value), removeItem: (key) => local.delete(key) },
    location: { origin: 'https://app.test' },
    URL, Response, Blob, Set, Map, Promise, Date, console,
  };
  vm.runInNewContext(`${source}\nthis.api = { setOfflineUser, enqueueChapters, listDownloads, verifiedDownloads, pauseDownloads, continueDownloads, removeDownload };`, context);
  const waitFor = async (predicate) => {
    for (let i = 0; i < 500; i += 1) {
      if (await predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    throw new Error('Timed out waiting for queue');
  };
  return { ...context.api, calls, cachesByName, waitFor, release: () => releasePage?.(), releaseTransfers: () => heldTransfers.splice(0).forEach((release) => release()), setOnline: (value) => { context.navigator.onLine = value; } };
}

const chapter = { userId: '7', slug: 'serie', title: 'Serie', chapters: [{ number: 1 }] };

test('guest cannot enqueue and offline mode waits for connection', async () => {
  const h = harness();
  await assert.rejects(h.enqueueChapters({ ...chapter, userId: null }), /Inicia sesión/);
  await h.setOfflineUser({ id: 7 });
  h.setOnline(false);
  await assert.rejects(h.enqueueChapters(chapter), /Conéctate/);
});

test('complete chapter needs every cached page; browser eviction clears check', async () => {
  const h = harness();
  await h.setOfflineUser({ id: 7 });
  await h.enqueueChapters(chapter);
  await h.waitFor(async () => (await h.listDownloads('7'))[0]?.status === 'downloaded');
  assert.equal((await h.listDownloads('7'))[0].completed, 2);
  const cache = h.cachesByName.get('mi-user-downloads-7');
  cache.delete('https://spaces.test/serie/cap-0001/2.webp');
  assert.equal((await h.verifiedDownloads('7'))[0].completed, 1);
  cache.delete('https://spaces.test/serie/cap-0001/1.webp');
  assert.equal((await h.verifiedDownloads('7'))[0].completed, 0);
});

test('a missing reader document is no longer shown as a ready download', async () => {
  const h = harness();
  await h.setOfflineUser({ id: 7 });
  await h.enqueueChapters(chapter);
  await h.waitFor(async () => (await h.listDownloads('7'))[0]?.status === 'downloaded');
  const cache = h.cachesByName.get('mi-user-downloads-7');
  cache.delete('https://app.test/manhwa/serie/capitulo/1');
  const record = (await h.verifiedDownloads('7'))[0];
  assert.equal(record.status, 'error');
  assert.match(record.error, /página para leer/);
});

test('interrupted chapter resumes missing pages only', async () => {
  const h = harness({ delayPage: 2 });
  await h.setOfflineUser({ id: 7 });
  await h.enqueueChapters(chapter);
  await h.waitFor(async () => h.calls.some((url) => url.endsWith('/pages/2')));
  h.pauseDownloads();
  h.release();
  await h.waitFor(async () => (await h.listDownloads('7'))[0]?.status === 'downloading');
  h.continueDownloads('7');
  await h.waitFor(async () => (await h.listDownloads('7'))[0]?.status === 'downloaded');
  assert.equal(h.calls.filter((url) => url.endsWith('/pages/1')).length, 1);
});

test('insufficient space fails before media transfer', async () => {
  const h = harness({ quota: 1000, usage: 950 });
  await h.setOfflineUser({ id: 7 });
  await h.enqueueChapters(chapter);
  await h.waitFor(async () => (await h.listDownloads('7'))[0]?.status === 'error');
  assert.match((await h.listDownloads('7'))[0].error, /espacio/);
  assert.equal(h.calls.some((url) => url.includes('/pages/')), false);
});

test('device reserves at most 300 chapters, including queued chapters', async () => {
  const h = harness({ delayTransfers: true });
  await h.setOfflineUser({ id: 7 });
  await assert.rejects(h.enqueueChapters({ ...chapter, chapters: Array.from({ length: 301 }, (_, index) => ({ number: index + 1 })) }), /Límite de 300/);
  assert.equal((await h.listDownloads('7')).length, 0);
  await h.enqueueChapters({ ...chapter, chapters: Array.from({ length: 300 }, (_, index) => ({ number: index + 1 })) });
  assert.equal((await h.listDownloads('7')).length, 300);
  await assert.rejects(h.enqueueChapters({ ...chapter, chapters: [{ number: 301 }] }), /Límite de 300/);
  h.pauseDownloads();
  h.releaseTransfers();
});

test('queue runs two chapters at once and leaves the third queued', async () => {
  const h = harness({ delayTransfers: true });
  await h.setOfflineUser({ id: 7 });
  await h.enqueueChapters({ ...chapter, chapters: [{ number: 1 }, { number: 2 }, { number: 3 }] });
  await h.waitFor(async () => (await h.listDownloads('7')).filter((item) => item.status === 'downloading').length === 2);
  const statuses = (await h.listDownloads('7')).map((item) => item.status);
  assert.equal(statuses.filter((status) => status === 'queued').length, 1);
  h.pauseDownloads();
  h.releaseTransfers();
});

test('next queued chapter starts when a chapter finishes', async () => {
  const h = harness();
  await h.setOfflineUser({ id: 7 });
  await h.enqueueChapters({ ...chapter, chapters: [{ number: 1 }, { number: 2 }, { number: 3 }] });
  await h.waitFor(async () => (await h.listDownloads('7')).every((item) => item.status === 'downloaded'));
  assert.equal((await h.listDownloads('7')).length, 3);
});
