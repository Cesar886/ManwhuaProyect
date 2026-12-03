import { endpoint } from '@/config';
import { OFFLINE_LIMITS } from './offlineConfig.mjs';
import { countsTowardsLimit, hasCapacity } from './offlineRules.mjs';

const DB_NAME = 'mi-offline-v1';
const DB_VERSION = 2;
const CACHE_PREFIX = 'mi-user-downloads-';
const OFFLINE_IDENTITY_KEY = 'offlineIdentity';
const OFFLINE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const listeners = new Set();
let running = false;
let rerunUserId = null;
let paused = false;
let cancelled = new Set();

const offlineLog = (message, details = {}) => {
  if (typeof process === 'undefined' || process.env.NODE_ENV !== 'production') {
    console.info(`[offline-downloads] ${message}`, details);
  }
};

export const offlineSupported = () => typeof window !== 'undefined'
  && 'indexedDB' in window && 'caches' in window && 'serviceWorker' in navigator;
export const downloadKey = (userId, slug, chapter) => `${userId}:${slug}:${chapter}`;
export const cacheName = (userId) => `${CACHE_PREFIX}${userId}`;
export const formatBytes = (bytes) => `${(Number(bytes || 0) / 1048576).toFixed(1)} MB`;

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      const hasStore = (name) => db.objectStoreNames?.contains?.(name) || false;
      if (!hasStore('chapters')) db.createObjectStore('chapters', { keyPath: 'id' });
      if (!hasStore('settings')) db.createObjectStore('settings', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transact(storeName, mode, action) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const request = action(tx.objectStore(storeName));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}
const read = (store, key) => transact(store, 'readonly', (object) => object.get(key));
const write = (store, value) => transact(store, 'readwrite', (object) => object.put(value));
const remove = (store, key) => transact(store, 'readwrite', (object) => object.delete(key));
const all = (store) => transact(store, 'readonly', (object) => object.getAll());
const emit = (verify = false) => listeners.forEach((listener) => listener(verify));
export function subscribeDownloads(listener) { listeners.add(listener); return () => listeners.delete(listener); }

export async function setOfflineUser(user) {
  if (!offlineSupported()) return;
  const id = user?.id ? String(user.id) : null;
  if (!id) paused = true;
  else paused = false;
  await write('settings', { key: 'activeUser', value: id });
  if (id) {
    await write('settings', {
      key: OFFLINE_IDENTITY_KEY,
      value: {
        id,
        name: user.name || user.displayName || user.display_name || user.username || '',
        avatar: user.avatar || user.avatarUrl || user.avatar_url || null,
        vipExpiresAt: user.premiumUntil || user.premium_until || null,
        lastValidatedAt: Date.now(),
      },
    });
  } else {
    await remove('settings', OFFLINE_IDENTITY_KEY);
  }
  emit();
}

export async function getOfflineIdentity() {
  if (!offlineSupported()) return null;
  const entry = await read('settings', OFFLINE_IDENTITY_KEY);
  const identity = entry?.value;
  if (!identity?.id || !identity.lastValidatedAt) return null;
  if (Date.now() - Number(identity.lastValidatedAt) > OFFLINE_WINDOW_MS) return null;
  if (identity.vipExpiresAt && Date.now() > new Date(identity.vipExpiresAt).getTime()) return null;
  return identity;
}

export function offlineIdentityWindowMs() { return OFFLINE_WINDOW_MS; }

export async function listDownloads(userId) {
  if (!offlineSupported() || !userId) return [];
  return (await all('chapters')).filter((item) => item.userId === String(userId));
}
export async function getDownload(userId, slug, chapter) {
  if (!offlineSupported() || !userId) return null;
  return (await read('chapters', downloadKey(userId, slug, chapter))) || null;
}

export async function verifiedDownloads(userId) {
  const cache = await caches.open(cacheName(userId));
  const records = await listDownloads(userId);
  if (navigator.onLine) {
    await Promise.all(records.filter((record) => record.status === 'downloaded' && record.coverUrl)
      .map((record) => cacheCover(cache, record.coverUrl)));
  }
  const verified = await Promise.all(records.map(async (record) => {
    if (record.status !== 'downloaded' && !(record.status === 'error' && record.completed > 0)) return record;
    const cached = await Promise.all((record.pages || []).map((page) => cache.match(page.url)));
    const completed = cached.filter(Boolean).length;
    const readerReady = record.status !== 'downloaded' || !record.pageUrl
      || !!(await cache.match(new URL(record.pageUrl, location.origin).href));
    const complete = record.pages?.length > 0 && completed === record.pages.length && readerReady;
    if (complete && record.status === 'downloaded') return record;
    if (record.status === 'error' && completed === record.completed) return record;
    const bytes = completed === record.pages?.length ? record.bytes : (record.pages || []).reduce((sum, page, index) => sum + (cached[index] ? Number(page.bytes || 0) : 0), 0);
    const next = { ...record, completed, bytes, status: 'error',
      error: record.status === 'downloaded' ? (readerReady ? 'El navegador borró los datos. Descarga de nuevo.' : 'Falta la página para leer sin conexión. Descarga de nuevo.') : record.error };
    await write('chapters', next);
    return next;
  }));
  return verified;
}

async function apiJson(path) {
  const response = await fetch(endpoint('spaces', path), { credentials: 'include', cache: 'no-store' });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) { const error = new Error(result.message || `Error ${response.status}`); error.status = response.status; throw error; }
  return result.data;
}

export async function validateOfflineAccess(userId, slug) {
  offlineLog('validando entitlement', { userId: String(userId), slug });
  if (!navigator.onLine) throw new Error('Conéctate para iniciar o reanudar la descarga.');
  const value = await apiJson(`manhwas/${encodeURIComponent(slug)}/offline/entitlement`);
  offlineLog('entitlement recibido', value);
  if (String(value.userId) !== String(userId)) throw new Error('La sesión cambió. Inicia sesión de nuevo.');
  return value;
}

export async function enqueueChapters({ userId, slug, title, coverUrl, chapters, basePath = '/manhwa', chapterSegment = 'capitulo' }) {
  offlineLog('iniciando cola', { userId: String(userId), slug, chapters: chapters.map((chapter) => chapter.number) });
  if (!offlineSupported()) throw new Error('Este navegador no admite guardado sin conexión.');
  if (!userId) throw new Error('Inicia sesión para descargar.');
  await validateOfflineAccess(userId, slug);
  await verifiedDownloads(userId);
  const ids = await reserveChapters({ userId, slug, title, coverUrl, chapters, basePath, chapterSegment });
  offlineLog('capítulos reservados en IndexedDB', { ids });
  ids.forEach((id) => cancelled.delete(id));
  paused = false;
  emit();
  void resumeDownloads(userId);
}

// A single IndexedDB write transaction makes the device limit safe across tabs.
async function reserveChapters({ userId, slug, title, coverUrl, chapters, basePath, chapterSegment }) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('chapters', 'readwrite');
    const store = tx.objectStore('chapters');
    const request = store.getAll();
    const queuedIds = [];
    let reservationError = null;
    request.onsuccess = () => {
      try {
        const current = request.result.filter((item) => item.userId === String(userId));
        const existing = new Map(current.map((item) => [item.id, item]));
        const unique = [...new Map(chapters.map((chapter) => [downloadKey(userId, slug, chapter.number), chapter])).entries()];
        const requested = unique.filter(([id]) => !['downloaded', 'queued', 'downloading'].includes(existing.get(id)?.status));
        const addedSlots = requested.filter(([id]) => !countsTowardsLimit(existing.get(id) || {})).length;
        if (current.filter(countsTowardsLimit).length + addedSlots > OFFLINE_LIMITS.maxChapters) {
          throw new Error(`Límite de ${OFFLINE_LIMITS.maxChapters} capítulos en este dispositivo. Borra algunos en Mis descargas.`);
        }
        for (const [id, chapter] of requested) {
          const previous = existing.get(id);
          store.put({
            ...previous, id, userId: String(userId), slug, chapter: String(chapter.number), title, coverUrl,
            status: 'queued', completed: previous?.completed || 0, bytes: previous?.bytes || 0,
            pages: previous?.pages || [], error: '',
            pageUrl: `${basePath}/${slug}/${chapterSegment}/${chapter.number}`,
            detailUrl: `${basePath}/${slug}`,
            queuedAt: previous?.queuedAt || Date.now(),
          });
          queuedIds.push(id);
        }
      } catch (error) { reservationError = error; tx.abort(); }
    };
    tx.oncomplete = () => { db.close(); resolve(queuedIds); };
    tx.onabort = () => { db.close(); reject(reservationError || tx.error || new Error('No se pudo guardar la cola.')); };
    tx.onerror = () => { reservationError ||= tx.error; };
  });
}

export function pauseDownloads() { paused = true; emit(); }
export function continueDownloads(userId) { paused = false; emit(); void resumeDownloads(userId); }
export function downloadsPaused() { return paused; }

// Retry an errored chapter in place. Keeping the same record preserves any
// partial cache, while changing the state to queued makes the worker pick it
// up immediately instead of waiting for a new batch reservation.
export async function retryDownload(record) {
  if (!record?.userId || !record?.slug || !record?.chapter) throw new Error('Descarga inválida.');
  cancelled.delete(record.id);
  await write('chapters', {
    ...record,
    status: 'queued',
    error: '',
    queuedAt: Date.now(),
  });
  paused = false;
  emit();
  offlineLog('reintentando capítulo', { id: record.id, slug: record.slug, chapter: record.chapter });
  void resumeDownloads(String(record.userId));
}

export async function cancelDownloads(userId, slug = null) {
  paused = true;
  const records = await listDownloads(userId);
  for (const record of records.filter((item) => (!slug || item.slug === slug) && ['queued', 'downloading'].includes(item.status))) {
    cancelled.add(record.id);
    await removeDownload(record);
  }
  paused = false;
  emit();
  void resumeDownloads(userId);
}

export async function removeDownload(record) {
  cancelled.add(record.id);
  const cache = await caches.open(cacheName(record.userId));
  await Promise.all((record.pages || []).map((page) => cache.delete(page.url)));
  await cache.delete(new URL(record.pageUrl, location.origin).href);
  await remove('chapters', record.id);
  const remaining = await listDownloads(record.userId);
  if (!remaining.some((item) => item.slug === record.slug && item.status === 'downloaded')) {
    await cache.delete(new URL(record.detailUrl, location.origin).href);
    if (record.coverUrl) {
      try { await cache.delete(new URL(record.coverUrl, location.origin).href); } catch { /* URL legacy inválida. */ }
    }
  }
  if (remaining.length === 0) localStorage.removeItem(`mi-had-downloads:${record.userId}`);
  emit();
}

async function cacheDocument(cache, path) {
  const url = new URL(path, location.origin).href;
  const response = await fetch(url, { credentials: 'include', headers: { Accept: 'text/html' }, cache: 'no-store' });
  if (!response.ok) throw new Error('No se pudo preparar la lectura sin conexión.');
  const html = await response.clone().text();
  await cache.put(url, response);
  const assets = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
    .map((match) => { try { return new URL(match[1], url); } catch { return null; } })
    .filter((asset) => asset?.origin === location.origin && (asset.pathname.startsWith('/_next/') || asset.pathname.startsWith('/icons/')));
  await Promise.all([...new Set(assets.map((asset) => asset.href))].map(async (asset) => {
    if (await cache.match(asset)) return;
    const fetched = await fetch(asset);
    if (!fetched.ok && new URL(asset).pathname.startsWith('/_next/static/')) throw new Error('No se pudo preparar la lectura sin conexión.');
    if (fetched.ok) await cache.put(asset, fetched);
  }));
}

async function cacheCover(cache, coverUrl) {
  if (!coverUrl) return;
  try {
    const url = new URL(coverUrl, location.origin);
    if (!['http:', 'https:'].includes(url.protocol)) return;
    const response = await fetch(url.href, { mode: 'no-cors', cache: 'no-store' });
    if (response.ok || response.type === 'opaque') await cache.put(url.href, response);
  } catch {
    // La lectura offline no debe fallar si el proveedor de portadas no responde.
  }
}

async function ensureOfflineWorker() {
  const worker = navigator.serviceWorker;
  offlineLog('registrando Service Worker', { controller: Boolean(worker.controller) });
  const registration = await worker.register('/sw.js', { scope: '/' });
  await worker.ready;
  offlineLog('Service Worker listo', {
    controller: Boolean(worker.controller),
    active: Boolean(registration.active),
    waiting: Boolean(registration.waiting),
    installing: Boolean(registration.installing),
  });

  // A new worker can be active while this page is still uncontrolled. That is
  // enough to fill the Cache Storage during this download; the worker will
  // control the page on the next navigation (clients.claim() handles it after
  // activation). Requiring controller here made every first download fail.
  if (!worker.controller && registration.waiting) {
    registration.waiting.postMessage({ type: 'SKIP_WAITING' });
  }
  if (!worker.controller || !registration.active) {
    offlineLog('Service Worker activo; la pestaña aún no está controlada', { controller: Boolean(worker.controller), active: Boolean(registration.active) });
  } else {
    offlineLog('Service Worker controla la pestaña');
  }
  if (!registration.active) throw new Error('No se pudo activar la lectura sin conexión.');
}

async function runChapter(record) {
  const { userId, slug, chapter } = record;
  offlineLog('procesando capítulo', { id: record.id, userId, slug, chapter });
  await validateOfflineAccess(userId, slug);
  await ensureOfflineWorker();
  offlineLog('solicitando manifest', { slug, chapter });
  const manifest = await apiJson(`manhwas/${encodeURIComponent(slug)}/offline/${encodeURIComponent(chapter)}/manifest`);
  offlineLog('manifest recibido', { chapter, pages: manifest.pages?.length, userId: manifest.userId });
  if (!manifest.pages?.length || String(manifest.userId) !== userId) throw new Error('Manifiesto no válido.');
  const estimate = await navigator.storage?.estimate?.();
  if (!hasCapacity(estimate, manifest.totalBytes || manifest.pages.length * OFFLINE_LIMITS.estimatedBytesPerPage)) {
    throw new Error('No hay espacio suficiente en este dispositivo.');
  }
  await navigator.storage?.persist?.().catch(() => false);
  const cache = await caches.open(cacheName(userId));
  record = { ...record, status: 'downloading', pages: manifest.pages, totalBytes: manifest.totalBytes, error: '' };
  await write('chapters', record); emit();
  let bytes = 0;
  const done = new Set();
  // Bound page transfers independently of the number of active chapters.
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < manifest.pages.length && !paused && !cancelled.has(record.id)) {
      if ((await read('settings', 'activeUser'))?.value !== userId) return;
      const index = nextIndex++;
      const page = manifest.pages[index];
      const cached = await cache.match(page.url);
      if (cached) { bytes += Number(page.bytes || 0); done.add(index); continue; }
      const response = await fetch(endpoint('spaces', `manhwas/${encodeURIComponent(slug)}/offline/${encodeURIComponent(chapter)}/pages/${index + 1}`), { credentials: 'include', cache: 'no-store' });
      offlineLog('página recibida', { chapter, page: index + 1, status: response.status, contentType: response.headers.get('content-type') });
      if (cancelled.has(record.id) || paused || (await read('settings', 'activeUser'))?.value !== userId) return;
      if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) throw new Error(`No se pudo guardar la página ${index + 1}.`);
      const blob = await response.blob();
      if (!blob.size) throw new Error(`La página ${index + 1} está vacía.`);
      if (cancelled.has(record.id) || paused) return;
      await cache.put(page.url, new Response(blob, { headers: { 'Content-Type': blob.type || 'image/webp' } }));
      bytes += blob.size;
      done.add(index);
      const current = await read('chapters', record.id);
      if (current && !cancelled.has(record.id)) {
        current.completed = done.size;
        current.bytes = bytes;
        await write('chapters', current); emit();
      }
    }
  };
  await Promise.all(Array.from({ length: OFFLINE_LIMITS.concurrentPagesPerChapter }, () => worker()));
  if (cancelled.has(record.id) || paused || (await read('settings', 'activeUser'))?.value !== userId) return;
  if (!(await Promise.all(manifest.pages.map((page) => cache.match(page.url)))).every(Boolean)) throw new Error('Faltan páginas del capítulo.');
  await cacheCover(cache, record.coverUrl);
  await cacheDocument(cache, record.detailUrl);
  await cacheDocument(cache, record.pageUrl);
  await cacheDocument(cache, record.detailUrl.startsWith('/en/') ? '/en/mis-descargas' : '/mis-descargas');
  const current = await read('chapters', record.id);
  if (!current || cancelled.has(record.id)) return;
  await write('chapters', { ...current, status: 'downloaded', completed: manifest.pages.length, bytes, downloadedAt: Date.now() });
  localStorage.setItem(`mi-had-downloads:${userId}`, '1');
  emit();
}

export async function resumeDownloads(userId) {
  if (!offlineSupported() || !userId || paused || !navigator.onLine) return;
  if (running) { rerunUserId = String(userId); return; }
  running = true;
  const claimed = new Set();
  const chapterWorker = async () => {
    while (!paused && navigator.onLine) {
      if ((await read('settings', 'activeUser'))?.value !== String(userId)) return;
      const records = (await listDownloads(userId)).filter((item) => ['queued', 'downloading'].includes(item.status) && !cancelled.has(item.id) && !claimed.has(item.id)).sort((a, b) => a.queuedAt - b.queuedAt);
      if (!records.length) return;
      const record = records[0];
      claimed.add(record.id);
      try { await runChapter(record); }
      catch (error) {
        offlineLog('error descargando capítulo', { id: record.id, slug: record.slug, chapter: record.chapter, name: error?.name, message: error?.message, stack: error?.stack });
        const current = await read('chapters', record.id);
        if (current && !cancelled.has(record.id)) {
          await write('chapters', { ...current, status: 'error', error: error.name === 'QuotaExceededError' ? 'Sin espacio disponible.' : error.message });
          emit();
        }
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: OFFLINE_LIMITS.concurrentChapters }, () => chapterWorker()));
  } finally {
    running = false;
    const requested = rerunUserId;
    rerunUserId = null;
    if (requested) void resumeDownloads(requested);
  }
}
