// Bump both names when fetch behavior changes so an older worker cannot keep
// intercepting third-party requests with the previous implementation.
const HTML_CACHE = 'mi-pages-v7';
const DOWNLOAD_CACHE_PREFIX = 'mi-user-downloads-';
const OFFLINE_DB_VERSION = 2;
const OFFLINE_URL = '/offline';
const HTML_MAX_AGE = 24 * 60 * 60 * 1000;
const HTML_MAX_ENTRIES = 50;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const request = new Request(new URL(OFFLINE_URL, self.location.origin), {
        headers: { Accept: 'text/html' },
      });
      const response = await fetch(request);
      if (!response.ok) throw new Error(`Offline page returned HTTP ${response.status}.`);
      const cache = await caches.open(HTML_CACHE);
      await cache.put(request, await addCacheMetadata(response, 0));
    } catch (error) {
      console.warn('No se pudo preparar la página offline durante la instalación del service worker.', error);
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    const obsolete = cacheNames.filter((name) => name.startsWith('mi-')
      && name !== HTML_CACHE
      && !name.startsWith(DOWNLOAD_CACHE_PREFIX));
    for (const legacy of ['manhwa-images-v5', 'mi-images-v1', 'mi-pages-v1']) {
      if (cacheNames.includes(legacy) && !obsolete.includes(legacy)) obsolete.push(legacy);
    }
    await Promise.all(obsolete.map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data?.type === 'CLEAR_CACHE') {
    event.waitUntil(caches.keys().then((names) => Promise.all(names.map((name) => caches.delete(name)))));
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'https:' && url.origin !== self.location.origin) return;

  // No interceptar scripts/estilos/fonts de terceros. Una caída de un proveedor
  // externo no debe convertirse en una promesa rechazada dentro del service worker.
  if (url.origin !== self.location.origin && request.destination !== 'image') return;

  // Las imágenes descargadas se sirven desde el dispositivo. No interceptamos
  // APIs ni otros recursos para evitar conservar datos privados o desactualizados.
  if (['image', 'script', 'style', 'font'].includes(request.destination)) {
    event.respondWith((async () => {
      const userId = await activeOfflineUser();
      const downloaded = userId ? await caches.open(`${DOWNLOAD_CACHE_PREFIX}${userId}`) : null;
      // Development chunks can change at the same URL. Keep them fresh while
      // online, then use their saved copy when the network is unavailable.
      if (request.destination !== 'image') {
        try { return await fetch(request); }
        catch { return (await downloaded?.match(request, { ignoreVary: true })) || new Response('', { status: 503, statusText: 'Offline' }); }
      }
      let cached = await downloaded?.match(request, { ignoreVary: true });
      if (!cached && url.searchParams.has('r')) {
        const originalUrl = new URL(url);
        originalUrl.searchParams.delete('r');
        cached = await downloaded?.match(originalUrl.href, { ignoreVary: true });
      }
      if (cached) return cached;
      try {
        return await fetch(request);
      } catch {
        return new Response('', { status: 503, statusText: 'Offline' });
      }
    })());
    return;
  }

  if (request.mode === 'navigate' && request.headers.get('accept')?.includes('text/html')) {
    if (url.origin !== self.location.origin || isPrivatePath(url.pathname)) return;
    if (isChapterPath(url.pathname) || isDownloadedDetailPath(url.pathname) || isDownloadsPath(url.pathname)) {
      event.respondWith((async () => {
        const userId = await activeOfflineUser();
        const downloaded = userId ? await caches.open(`${DOWNLOAD_CACHE_PREFIX}${userId}`) : null;
        try { return await fetch(request, { cache: 'no-store' }); }
        catch { return (await downloaded?.match(request, { ignoreVary: true })) || offlineResponse(); }
      })());
      return;
    }
    if (request.headers.has('cookie')) return;
    event.respondWith(networkFirstPage(event, request));
    return;
  }

  // Las filas se validan contra PostgreSQL en cada lectura. Nunca servir una
  // copia del service worker que pudiera contener series ya eliminadas.
});

function activeOfflineUser() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const request = indexedDB.open('mi-offline-v1', OFFLINE_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('chapters')) db.createObjectStore('chapters', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
    };
    request.onerror = () => resolve(null);
    request.onsuccess = () => {
      const db = request.result;
      const read = db.transaction('settings').objectStore('settings').get('activeUser');
      read.onsuccess = () => {
        const userId = read.result?.value;
        resolve(userId || null);
        db.close();
      };
      read.onerror = () => { resolve(null); db.close(); };
    };
  });
}

function isDownloadedDetailPath(pathname) {
  return /^\/(?:en\/)?manhwa\/[^/]+\/?$/i.test(pathname);
}

function isDownloadsPath(pathname) {
  return /^\/(?:en\/)?mis-descargas\/?$/i.test(pathname);
}

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data?.json() || {};
  } catch {
    payload = { body: event.data?.text() || 'Hay un capítulo nuevo disponible.' };
  }

  const title = String(payload.title || 'Manhwa Imperial').slice(0, 100);
  const options = {
    body: String(payload.body || 'Hay un capítulo nuevo disponible.').slice(0, 300),
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    data: { url: safeLocalPath(payload.url) },
    tag: payload.tag || 'manhwa-imperial-chapter',
    renotify: false,
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = new URL(safeLocalPath(event.notification.data?.url), self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
        await client.navigate(targetUrl);
        return client.focus();
      }
    }
    return self.clients.openWindow(targetUrl);
  })());
});

function isPrivatePath(pathname) {
  return /^\/(?:api|auth|register|login|perfil|profile|user-profile|users)(?:\/|$)/i.test(pathname)
    || /^\/(?:coleccion|mis-colecciones|u|en\/(?:collection|my-collections|u))(?:\/|$)/i.test(pathname)
    || /(?:analytics|collect|tracking)/i.test(pathname);
}

function isChapterPath(pathname) {
  return /^\/(?:en\/)?manhwa\/[^/]+\/(?:capitulo|chapter)\/[^/]+(?:\/|$)/i.test(pathname)
    || /^\/chapter-reader(?:\/|$)/i.test(pathname);
}

function safeLocalPath(value) {
  try {
    const url = new URL(value || '/home', self.location.origin);
    return url.origin === self.location.origin ? `${url.pathname}${url.search}${url.hash}` : '/home';
  } catch {
    return '/home';
  }
}

async function networkFirstPage(event, request) {
  try {
    // A slow collection request is still online. The previous 3-second abort
    // could show the offline page while the origin was responding normally.
    const response = await fetch(request);
    // Cache API is local to the browser but may outlive a login/logout. Only
    // explicitly cacheable public HTML is safe to replay to a later account.
    const cacheControl = response.headers.get('cache-control') || '';
    const publicCache = /(?:^|,)\s*(?:public|s-maxage=[1-9]\d*|max-age=[1-9]\d*)\b/i.test(cacheControl)
      && !/(?:^|,)\s*(?:private|no-store|no-cache)\b/i.test(cacheControl);
    if (response.status === 200 && response.type !== 'opaque' && !response.headers.has('set-cookie') && publicCache) {
      event.waitUntil(cachePage(request, response.clone()));
    }
    return response;
  } catch {
    const cached = await getFreshCachedPage(request);
    if (cached) return cached;
    const offline = await caches.match(OFFLINE_URL);
    if (offline) return offline;
    return offlineResponse();
  }
}

async function onlineOnlyPage(request) {
  try {
    return await fetch(request, { cache: 'no-store' });
  } catch {
    return (await caches.match(OFFLINE_URL)) || offlineResponse();
  }
}

function offlineResponse() {
  return new Response('Sin conexión. Descarga este capítulo desde la app antes de leerlo offline.', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

async function cachePage(request, response) {
  const cache = await caches.open(HTML_CACHE);
  await cache.put(request, await addCacheMetadata(response, 0));
  const keys = await cache.keys();
  if (keys.length > HTML_MAX_ENTRIES) {
    await Promise.all(keys.slice(0, keys.length - HTML_MAX_ENTRIES).map((key) => cache.delete(key)));
  }
}

async function getFreshCachedPage(request) {
  const cache = await caches.open(HTML_CACHE);
  const response = await cache.match(request);
  if (!response) return null;
  const cachedAt = Number(response.headers.get('x-mi-cached-at'));
  if (!cachedAt || Date.now() - cachedAt > HTML_MAX_AGE) {
    await cache.delete(request);
    return null;
  }
  return response;
}

async function addCacheMetadata(response, bytes) {
  const headers = new Headers(response.headers);
  headers.set('x-mi-cached-at', String(Date.now()));
  if (bytes > 0) headers.set('x-mi-cache-bytes', String(bytes));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
