'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { IconCheck, IconDownload, IconTrash, IconX } from '@tabler/icons-react';
import {
  chapterDownloadId,
  downloadChapter,
  forgetDownloadedChapter,
  getDownloadedChapters,
  rememberDownloadedChapter,
  removeDownloadedChapter,
} from '@/lib/offlineChapters';
import styles from './OfflineChapterButton.module.css';

export default function OfflineChapterButton({ slug, chapter, pages, title, lang = 'es' }) {
  const id = useMemo(() => chapterDownloadId(slug, chapter), [slug, chapter]);
  const [downloaded, setDownloaded] = useState(false);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');

  const refresh = useCallback(() => {
    setDownloaded(Boolean(getDownloadedChapters()[id]));
  }, [id]);

  useEffect(() => {
    refresh();
    window.addEventListener('mi-offline-chapters-changed', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('mi-offline-chapters-changed', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [refresh]);

  const imageUrls = useMemo(() => pages.map((page) => page?.url).filter(Boolean), [pages]);

  const handleClick = async (event) => {
    event.stopPropagation();
    if (progress !== null || imageUrls.length === 0) return;
    setError('');
    const pageUrl = `${window.location.origin}${window.location.pathname}`;

    try {
      if (downloaded) {
        setProgress(0);
        await removeDownloadedChapter({ slug, chapter, pageUrl, imageUrls });
        forgetDownloadedChapter(slug, chapter);
        setDownloaded(false);
      } else {
        setProgress(0);
        if (navigator.storage?.persist) await navigator.storage.persist().catch(() => false);
        await downloadChapter({
          slug,
          chapter,
          pageUrl,
          imageUrls,
          onProgress: ({ completed, total }) => setProgress(Math.round((completed / total) * 100)),
        });
        rememberDownloadedChapter({
          slug,
          chapter: String(chapter),
          title,
          pageUrl,
          imageCount: imageUrls.length,
          downloadedAt: new Date().toISOString(),
        });
        setDownloaded(true);
      }
    } catch (err) {
      setError(err.message || (lang === 'en' ? 'Download failed.' : 'No se pudo descargar.'));
    } finally {
      setProgress(null);
    }
  };

  const label = progress !== null
    ? `${progress}%`
    : downloaded
      ? (lang === 'en' ? 'Remove offline chapter' : 'Eliminar capítulo descargado')
      : (lang === 'en' ? 'Download full chapter' : 'Descargar capítulo completo');

  return (
    <div className={styles.wrapper}>
      <button
        type="button"
        className={`${styles.button} ${downloaded ? styles.downloaded : ''}`}
        onClick={handleClick}
        aria-label={label}
        title={label}
        disabled={progress !== null || imageUrls.length === 0}
      >
        {progress !== null ? <span className={styles.progress}>{progress}</span>
          : downloaded ? <IconTrash size={18} /> : <IconDownload size={18} />}
        {downloaded && progress === null && <IconCheck className={styles.check} size={10} />}
      </button>
      {error && (
        <div className={styles.error} role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} aria-label="Cerrar"><IconX size={12} /></button>
        </div>
      )}
    </div>
  );
}
