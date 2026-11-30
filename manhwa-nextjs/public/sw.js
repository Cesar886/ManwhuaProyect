// Bump both names when fetch behavior changes so an older worker cannot keep
// intercepting third-party requests with the previous implementation.
const HTML_CACHE = 'mi-pages-v5';
const OFFLINE_CHAPTER_CACHE = 'mi-offline-chapters-v2';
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
      && name !== OFFLINE_CHAPTER_CACHE);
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
  if (event.data?.type === 'DOWNLOAD_CHAPTER') {
    event.waitUntil(downloadChapter(event.data, event.ports?.[0]));
  }
  if (event.data?.type === 'DELETE_CHAPTER') {
    event.waitUntil(deleteChapter(event.data, event.ports?.[0]));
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
      const downloaded = await caches.open(OFFLINE_CHAPTER_CACHE);
      const cached = await downloaded.match(request, { ignoreVary: true });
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
    if (isChapterPath(url.pathname)) {
      event.respondWith((async () => {
        const downloaded = await caches.open(OFFLINE_CHAPTER_CACHE);
        return (await downloaded.match(request, { ignoreVary: true })) || onlineOnlyPage(request);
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

async function downloadChapter(data, port) {
  const imageUrls = Array.isArray(data.imageUrls) ? [...new Set(data.imageUrls)] : [];
  const pageUrl = safeDownloadUrl(data.pageUrl, true);
  if (!pageUrl || imageUrls.length === 0) {
    port?.postMessage({ type: 'ERROR', message: 'El capítulo no contiene imágenes para descargar.' });
    return;
  }

  const cache = await caches.open(OFFLINE_CHAPTER_CACHE);
  const targets = [pageUrl, ...imageUrls.map((url) => safeDownloadUrl(url, false)).filter(Boolean)];
  let completed = 0;
  try {
    for (let index = 0; index < targets.length; index += 1) {
      const target = targets[index];
      const isPage = target === pageUrl;
      const request = new Request(target, isPage
        ? { credentials: 'include', headers: { Accept: 'text/html' } }
        : { mode: new URL(target).origin === self.location.origin ? 'same-origin' : 'no-cors', credentials: 'omit' });
      const response = await fetch(request);
      if (!response.ok && response.type !== 'opaque') throw new Error(`HTTP ${response.status}`);

      // Conservar también los chunks y estilos que necesita el lector.
      if (isPage) {
        const html = await response.clone().text();
        for (const asset of extractLocalAssets(html, pageUrl)) {
          if (!targets.includes(asset)) targets.push(asset);
        }
      }
      await cache.put(request, response.clone());
      completed += 1;
      port?.postMessage({ type: 'PROGRESS', completed, total: targets.length });
    }
    port?.postMessage({ type: 'DONE', completed, total: targets.length });
  } catch (error) {
    await Promise.all(targets.map((target) => cache.delete(target)));
    port?.postMessage({ type: 'ERROR', message: `La descarga se interrumpió (${error.message}).` });
  }
}

function extractLocalAssets(html, pageUrl) {
  const assets = [];
  const attributePattern = /(?:src|href)=["']([^"']+)["']/gi;
  let match;
  while ((match = attributePattern.exec(html)) !== null) {
    try {
      const url = new URL(match[1], pageUrl);
      if (url.origin === self.location.origin
        && (url.pathname.startsWith('/_next/') || url.pathname.startsWith('/icons/'))) {
        assets.push(url.href);
      }
    } catch {
      // Ignorar atributos que no sean URL válidas.
    }
  }
  return [...new Set(assets)];
}

async function deleteChapter(data, port) {
  const cache = await caches.open(OFFLINE_CHAPTER_CACHE);
  const targets = [data.pageUrl, ...(Array.isArray(data.imageUrls) ? data.imageUrls : [])]
    .map((url) => safeDownloadUrl(url, url === data.pageUrl)).filter(Boolean);
  await Promise.all(targets.map((target) => cache.delete(target)));
  port?.postMessage({ type: 'DONE', completed: targets.length, total: targets.length });
}

function safeDownloadUrl(value, requireSameOrigin) {
  try {
    const url = new URL(value, self.location.origin);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    if (requireSameOrigin && url.origin !== self.location.origin) return null;
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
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
