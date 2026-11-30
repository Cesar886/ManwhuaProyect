const STORAGE_KEY = 'mi-offline-chapters-v1';

export function chapterDownloadId(slug, chapter) {
  return `${slug}::${chapter}`;
}

export function getDownloadedChapters() {
  if (typeof window === 'undefined') return {};
  try {
    return JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveDownloadedChapters(chapters) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(chapters));
  window.dispatchEvent(new CustomEvent('mi-offline-chapters-changed'));
}

export function rememberDownloadedChapter(chapter) {
  const chapters = getDownloadedChapters();
  chapters[chapterDownloadId(chapter.slug, chapter.chapter)] = chapter;
  saveDownloadedChapters(chapters);
}

export function forgetDownloadedChapter(slug, chapter) {
  const chapters = getDownloadedChapters();
  delete chapters[chapterDownloadId(slug, chapter)];
  saveDownloadedChapters(chapters);
}

function sendWorkerCommand(message, onProgress) {
  if (!('serviceWorker' in navigator)) {
    return Promise.reject(new Error('Las descargas offline no son compatibles con este navegador.'));
  }

  return navigator.serviceWorker.ready.then((registration) => new Promise((resolve, reject) => {
    const worker = registration.waiting || registration.active || registration.installing;
    if (!worker) {
      reject(new Error('El modo offline todavía no está listo. Intenta de nuevo.'));
      return;
    }

    const channel = new MessageChannel();
    const timeout = window.setTimeout(() => reject(new Error('La descarga tardó demasiado. Intenta de nuevo.')), 120000);
    channel.port1.onmessage = (event) => {
      const data = event.data || {};
      if (data.type === 'PROGRESS') onProgress?.(data);
      if (data.type === 'DONE') {
        window.clearTimeout(timeout);
        resolve(data);
      }
      if (data.type === 'ERROR') {
        window.clearTimeout(timeout);
        reject(new Error(data.message || 'No se pudo guardar el capítulo.'));
      }
    };
    worker.postMessage(message, [channel.port2]);
  }));
}

export function downloadChapter({ slug, chapter, pageUrl, imageUrls, onProgress }) {
  return sendWorkerCommand({
    type: 'DOWNLOAD_CHAPTER',
    slug,
    chapter: String(chapter),
    pageUrl,
    imageUrls,
  }, onProgress);
}

export function removeDownloadedChapter({ slug, chapter, pageUrl, imageUrls }) {
  return sendWorkerCommand({
    type: 'DELETE_CHAPTER',
    slug,
    chapter: String(chapter),
    pageUrl,
    imageUrls,
  });
}
