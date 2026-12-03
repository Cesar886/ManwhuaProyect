'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { IconCheck, IconDownload, IconLock, IconRefresh, IconX, IconPlayerPause, IconPlayerPlay } from '@tabler/icons-react';
import { useAuth } from '@/contexts/AuthContext';
import { OFFLINE_LIMITS } from '@/lib/offlineConfig.mjs';
import { countUsedSlots, countsTowardsLimit, nextChapters, pendingChapters, rangeChapters } from '@/lib/offlineRules.mjs';
import { cancelDownloads, continueDownloads, downloadsPaused, enqueueChapters, formatBytes, listDownloads, offlineSupported, pauseDownloads, retryDownload, subscribeDownloads, verifiedDownloads } from '@/lib/offlineDownloads';
import styles from './SeriesDownloads.module.css';

export function useSeriesDownloads({ series, slug, basePath, lang, isChapterRead }) {
  const { user, openLogin } = useAuth();
  const [allRecords, setAllRecords] = useState([]);
  const [sheet, setSheet] = useState(null);
  const [batchChoice, setBatchChoice] = useState(OFFLINE_LIMITS.batchSizes[0]);
  const [downloadChoice, setDownloadChoice] = useState('available');
  const [rangeFrom, setRangeFrom] = useState('');
  const [rangeTo, setRangeTo] = useState('');
  const [freeBytes, setFreeBytes] = useState(null);
  const [message, setMessage] = useState('');
  const [isPaused, setIsPaused] = useState(false);
  const [supported, setSupported] = useState(true);
  const dialogRef = useRef(null);
  const userId = user?.id ? String(user.id) : null;
  const allowed = (series?.chapters?.length || 0) > 0;
  const chapterSegment = lang === 'en' ? 'chapter' : 'capitulo';

  const refresh = useCallback(async (verify = false) => {
    if (!userId || !offlineSupported()) { setAllRecords([]); return; }
    setAllRecords(await (verify ? verifiedDownloads(userId) : listDownloads(userId)));
    setIsPaused(downloadsPaused());
  }, [userId, slug]);

  useEffect(() => {
    setSupported(offlineSupported());
    void refresh(true);
    const unsubscribe = subscribeDownloads((verify) => { void refresh(verify); });
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(true); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { unsubscribe(); document.removeEventListener('visibilitychange', onVisible); };
  }, [refresh]);

  useEffect(() => {
    if (!sheet) return undefined;
    dialogRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setSheet(null);
      if (event.key === 'Tab') {
        const focusable = [...dialogRef.current.querySelectorAll('button:not([disabled]), a[href]')];
        if (!focusable.length) return;
        if (event.shiftKey && document.activeElement === focusable[0]) { event.preventDefault(); focusable.at(-1).focus(); }
        if (!event.shiftKey && document.activeElement === focusable.at(-1)) { event.preventDefault(); focusable[0].focus(); }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [sheet]);

  const records = useMemo(() => allRecords.filter((item) => item.slug === slug), [allRecords, slug]);
  const byChapter = useMemo(() => new Map(records.map((record) => [record.chapter, record])), [records]);
  const pending = records.filter((record) => ['queued', 'downloading'].includes(record.status));
  const completed = records.filter((record) => record.status === 'downloaded');
  const queuedCount = pending.length;
  const totalCount = queuedCount + completed.length;
  const allDownloaded = Boolean(series?.chapters?.length)
    && series.chapters.every((chapter) => byChapter.get(String(chapter.number))?.status === 'downloaded');
  const largeSeries = (series?.chapters?.length || 0) > OFFLINE_LIMITS.largeSeriesThreshold;
  const remaining = pendingChapters(series?.chapters || [], records);
  const unread = remaining.filter((chapter) => !chapter.isRead && !isChapterRead?.(chapter.number));
  const selected = downloadChoice === 'unread'
    ? unread
    : largeSeries
      ? batchChoice === 'range' ? rangeChapters(series?.chapters || [], records, rangeFrom, rangeTo)
        : nextChapters(series?.chapters || [], records, batchChoice)
      : remaining;
  const usedSlots = countUsedSlots(allRecords);
  const availableSlots = Math.max(0, OFFLINE_LIMITS.maxChapters - usedSlots);
  const newSlots = selected.filter((chapter) => !countsTowardsLimit(byChapter.get(String(chapter.number)) || {})).length;
  const exceedsLimit = newSlots > availableSlots;
  const estimatedBytes = selected.reduce((sum, chapter) => sum + (Number(chapter.pageCount) || 20) * OFFLINE_LIMITS.estimatedBytesPerPage, 0);

  const openAll = async () => {
    setMessage('');
    setDownloadChoice('available');
    setBatchChoice(OFFLINE_LIMITS.batchSizes[0]);
    setRangeFrom('');
    setRangeTo('');
    if (!user) { openLogin(); return; }
    setSheet('all');
    const estimate = await navigator.storage?.estimate?.().catch(() => null);
    setFreeBytes(estimate?.quota ? estimate.quota - (estimate.usage || 0) : null);
  };

  const queue = async (chapters) => {
    setMessage('');
    try {
      await enqueueChapters({ userId, slug, title: series.title, coverUrl: series.coverUrl || series.cover,
        chapters, basePath, chapterSegment });
      setSheet(null);
    } catch (error) { setMessage(error.message); }
  };

  const activateChapter = (chapter) => {
    if (!user) { openLogin(); return; }
    const record = byChapter.get(String(chapter.number));
    if (record?.status === 'downloaded' || record?.status === 'queued' || record?.status === 'downloading') return;
    if (record?.status === 'error') {
      void retryDownload({ ...record, title: series.title, coverUrl: series.coverUrl || series.cover, basePath, chapterSegment });
      return;
    }
    void queue([chapter]);
  };

  const controls = allowed && (
    <div className={styles.headerGroup}>
      <Link href={lang === 'en' ? '/en/mis-descargas' : '/mis-descargas'} className={styles.myDownloads}>Mis descargas</Link>
      <button type="button" className={styles.allButton} onClick={openAll} disabled={allDownloaded}>
        {!user && <IconLock size={15} className={styles.lock} />}
        <IconDownload size={17} stroke={1.6} /> {allDownloaded ? 'Todo descargado' : 'Descargar todo'}
      </button>
    </div>
  );

  const progress = allowed && queuedCount > 0 && (
    <div className={styles.progressBox} aria-live="polite">
      <div className={styles.progressTop}><span>{completed.length} de {totalCount} capítulos</span><span className={styles.progressActions}>
        <button type="button" onClick={() => isPaused ? continueDownloads(userId) : pauseDownloads()} title={isPaused ? 'Reanudar' : 'Pausar'} aria-label={isPaused ? 'Reanudar' : 'Pausar'}>{isPaused ? <IconPlayerPlay size={17} /> : <IconPlayerPause size={17} />}</button>
        <button type="button" onClick={() => void cancelDownloads(userId, slug)} title="Cancelar" aria-label="Cancelar"><IconX size={17} /></button>
      </span></div>
      <div className={styles.track}><div style={{ width: `${totalCount ? completed.length / totalCount * 100 : 0}%` }} /></div>
    </div>
  );

  const panel = sheet && typeof document !== 'undefined' && createPortal(
    <div className={styles.backdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) setSheet(null); }}>
      <div className={styles.panel} role="dialog" aria-modal="true" aria-label="Descargar capítulos" tabIndex={-1} ref={dialogRef}>
        <div className={styles.panelTop}>
          <span className={styles.panelIcon}><IconDownload size={22} stroke={1.8} /></span>
          <div className={styles.panelHeading}>
            <h2>{largeSeries ? 'Elegir capítulos' : 'Descargar todo'}</h2>
            <p>Ten tus capítulos disponibles sin conexión</p>
          </div>
          <button type="button" onClick={() => setSheet(null)} aria-label="Cerrar"><IconX size={19} /></button>
        </div>
        <div className={styles.panelBody}>
          <fieldset className={styles.choiceGroup}>
            <legend>Descargar</legend>
            <label><input type="radio" name="download-choice" checked={downloadChoice === 'available'} onChange={() => setDownloadChoice('available')} /> {largeSeries ? 'Siguientes capítulos' : 'Todos los capítulos disponibles'}</label>
            <label><input type="radio" name="download-choice" checked={downloadChoice === 'unread'} onChange={() => setDownloadChoice('unread')} /> Solo capítulos sin leer ({unread.length})</label>
          </fieldset>
          {largeSeries && downloadChoice === 'available' && <fieldset className={styles.choiceGroup}>
            <legend> cantidad</legend>
            {OFFLINE_LIMITS.batchSizes.map((size) => <label key={size}><input type="radio" name="download-batch" checked={batchChoice === size} onChange={() => setBatchChoice(size)} /> Siguientes {size}</label>)}
            <label><input type="radio" name="download-batch" checked={batchChoice === 'range'} onChange={() => setBatchChoice('range')} /> Rango</label>
            {batchChoice === 'range' && <div className={styles.rangeFields}>
              <label>Desde <input type="number" step="any" value={rangeFrom} onChange={(event) => setRangeFrom(event.target.value)} /></label>
              <label>Hasta <input type="number" step="any" value={rangeTo} onChange={(event) => setRangeTo(event.target.value)} /></label>
            </div>}
          </fieldset>}
          <div className={styles.selectionSummary}>
            <span>Selección actual</span>
            <strong>{selected.length} capítulos</strong>
            <span>Tamaño estimado: {formatBytes(estimatedBytes)}</span>
          </div>
          <div className={styles.slotSummary}>
            <div><strong>{usedSlots}</strong><span>de {OFFLINE_LIMITS.maxChapters} usados</span></div>
            <div><strong>{availableSlots}</strong><span>espacios disponibles</span></div>
          </div>
          <div className={styles.storageLine}><span>Espacio disponible</span><strong>{freeBytes === null ? 'No disponible' : formatBytes(freeBytes)}</strong></div>
          <p className={styles.hint}>Se guardan solo en este navegador. El tamaño real puede variar.</p>
          {!supported && <p role="alert">Este navegador no admite guardado sin conexión.</p>}
          {exceedsLimit && <p role="alert" className={styles.error}>Esta selección supera el límite. Elige menos capítulos o borra descargas.</p>}
          {/iPad|iPhone|iPod/.test(navigator.userAgent) && <p className={styles.hint}>En iOS, agrega el sitio a la pantalla de inicio para una mejor experiencia sin conexión.</p>}
          {message && <p role="alert" className={styles.error}>{message}</p>}
        </div>
        <div className={styles.panelFooter}>
          <button type="button" className={styles.primary} disabled={!supported || selected.length === 0 || exceedsLimit} onClick={() => void queue(selected)}><IconDownload size={18} stroke={1.8} />{selected.length ? 'Iniciar descarga' : 'Sin capítulos para descargar'}</button>
        </div>
      </div>
    </div>, document.body
  );

  const ChapterButton = ({ chapter }) => {
    if (!allowed) return null;
    const record = byChapter.get(String(chapter.number));
    const status = record?.status || 'available';
    const label = status === 'downloaded' ? 'Descargado' : status === 'error' ? 'Reintentar descarga' : status === 'queued' ? 'En cola' : status === 'downloading' ? `Descargando ${record.completed || 0} de ${record.pages?.length || 0} páginas` : 'Descargar capítulo';
    const icon = !user ? <IconLock size={18} className={styles.lock} stroke={1.6} />
      : status === 'downloaded' ? <IconCheck size={19} />
        : status === 'error' ? <IconRefresh size={19} />
          : status === 'downloading' ? <span className={styles.ring} style={{ '--progress': `${record.pages?.length ? record.completed / record.pages.length * 100 : 0}%` }} />
            : <IconDownload size={19} stroke={1.6} />;
    return <button type="button" className={`${styles.chapterButton} ${styles[status] || ''}`} aria-label={label} title={label} onClick={(event) => { event.preventDefault(); event.stopPropagation(); activateChapter(chapter); }} disabled={status === 'queued' || status === 'downloading'}>{icon}</button>;
  };

  const notice = allowed && !sheet && message && <p role="alert" className={styles.error}>{message}</p>;
  return { controls, progress, panel, notice, ChapterButton };
}
