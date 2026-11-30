import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');

test('new worker deletes old caches and does not intercept home rows', async () => {
  const listeners = new Map();
  const deleted = [];
  const context = {
    self: {
      location: { origin: 'https://example.test' },
      addEventListener(name, handler) { listeners.set(name, handler); },
      clients: { claim: async () => {} },
    },
    caches: { keys: async () => ['mi-public-api-v1', 'mi-pages-v2', 'mi-pages-v3', 'mi-pages-v4', 'mi-offline-chapters-v1'], delete: async (name) => deleted.push(name) },
    URL, Request, Response, Headers, setTimeout, clearTimeout, console,
  };
  vm.runInNewContext(source, context);
  let activation;
  listeners.get('activate')({ waitUntil(promise) { activation = promise; } });
  await activation;
  assert.deepEqual(deleted, ['mi-public-api-v1', 'mi-pages-v2', 'mi-pages-v3', 'mi-pages-v4', 'mi-offline-chapters-v1']);
  let intercepted = false;
  listeners.get('fetch')({ request: new Request('https://example.test/api/popular-home?lang=es'),
    respondWith() { intercepted = true; } });
  assert.equal(intercepted, false);
});

test('worker does not intercept third-party scripts', () => {
  const listeners = new Map();
  const context = {
    self: {
      location: { origin: 'https://example.test' },
      addEventListener(name, handler) { listeners.set(name, handler); },
    },
    URL, Request, Response, Headers, setTimeout, clearTimeout, console,
  };
  vm.runInNewContext(source, context);
  let intercepted = false;
  listeners.get('fetch')({ request: new Request('https://www.googletagmanager.com/gtm.js'),
    respondWith() { intercepted = true; } });
  assert.equal(intercepted, false);
});

test('worker never stores private HTML or intercepts collection pages', async () => {
  const listeners = new Map();
  const stored = [];
  const context = {
    self: {
      location: { origin: 'https://example.test' },
      addEventListener(name, handler) { listeners.set(name, handler); },
    },
    caches: {
      open: async () => ({ put: async (...args) => stored.push(args), keys: async () => [] }),
    },
    fetch: async () => new Response('<main>private</main>', {
      headers: { 'Content-Type': 'text/html', 'Cache-Control': 'private, no-store' },
    }),
    URL, Request, Response, Headers, AbortController, setTimeout, clearTimeout, console,
  };
  vm.runInNewContext(source, context);
  const request = (pathname) => ({
    method: 'GET', url: `https://example.test${pathname}`, mode: 'navigate',
    headers: new Headers({ Accept: 'text/html' }),
  });
  let intercepted = false;
  listeners.get('fetch')({ request: request('/coleccion/ABCDEFGH-actual'),
    respondWith() { intercepted = true; } });
  assert.equal(intercepted, false);

  let responsePromise;
  listeners.get('fetch')({ request: request('/acerca-de'),
    respondWith(promise) { responsePromise = promise; },
    waitUntil() { throw new Error('private HTML must not be cached'); },
  });
  assert.equal((await responsePromise).status, 200);
  assert.equal(stored.length, 0);
});

test('intentional external image cache handles a network failure', async () => {
  const listeners = new Map();
  const context = {
    self: {
      location: { origin: 'https://example.test' },
      addEventListener(name, handler) { listeners.set(name, handler); },
    },
    caches: { open: async () => ({ match: async () => null }) },
    fetch: async () => { throw new Error('offline'); },
    URL, Request, Response, Headers, setTimeout, clearTimeout, console,
  };
  vm.runInNewContext(source, context);
  let responsePromise;
  listeners.get('fetch')({ request: {
    method: 'GET', url: 'https://images.example.test/cover.jpg', destination: 'image',
  }, respondWith(promise) { responsePromise = promise; } });
  assert.equal((await responsePromise).status, 503);
});

test('slow HTML navigation waits for the network instead of aborting after 3 seconds', async () => {
  const listeners = new Map();
  let completeFetch;
  let fetchOptions;
  const context = {
    self: {
      location: { origin: 'https://example.test' },
      addEventListener(name, handler) { listeners.set(name, handler); },
    },
    fetch: (_request, options) => {
      fetchOptions = options;
      return new Promise((resolve) => { completeFetch = resolve; });
    },
    setTimeout() { throw new Error('navigation must not have an artificial timeout'); },
    URL, Request, Response, Headers, console,
  };
  vm.runInNewContext(source, context);
  let responsePromise;
  listeners.get('fetch')({ request: {
    method: 'GET', url: 'https://example.test/acerca-de', mode: 'navigate',
    headers: new Headers({ Accept: 'text/html' }),
  }, respondWith(promise) { responsePromise = promise; }, waitUntil() {} });
  assert.equal(fetchOptions, undefined);
  completeFetch(new Response('online', { headers: { 'Cache-Control': 'private, no-store' } }));
  assert.equal(await (await responsePromise).text(), 'online');
});
