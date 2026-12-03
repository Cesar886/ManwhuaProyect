'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { IconAlertCircle, IconArrowUpRight, IconBook2, IconChevronDown, IconCircleCheck, IconClock, IconDeviceMobile, IconDownload, IconPhoto, IconRefresh, IconTrash, IconWifiOff } from '@tabler/icons-react';
import Header from '@/components/Header';
import ManhwaCover from '@/components/ManhwaCover';
import { useAuth } from '@/contexts/AuthContext';
import { OFFLINE_LIMITS } from '@/lib/offlineConfig.mjs';
import { countUsedSlots } from '@/lib/offlineRules.mjs';
import { formatBytes, getOfflineIdentity, listDownloads, offlineSupported, removeDownload, retryDownload, subscribeDownloads, verifiedDownloads } from '@/lib/offlineDownloads';
import styles from './MyDownloads.module.css';

const labels = {
  es: { title: 'Mis descargas', subtitle: 'Tu biblioteca para leer sin conexión', ready: 'Listos para leer', space: 'Espacio usado', used: 'usados de', local: 'Las descargas se guardan solo en este navegador.', offline: 'Sin conexión. Puedes abrir los capítulos listos.', ios: 'En iPhone o iPad, agrega el sitio a la pantalla de inicio para una mejor lectura sin conexión.', unsupported: 'Este navegador no admite guardado sin conexión.', login: 'Inicia sesión para ver tus capítulos guardados.', loginAction: 'Iniciar sesión', empty: 'Todavía no hay capítulos descargados.', cleared: 'El navegador borró las descargas. Vuelve a guardar tus capítulos.', chapters: 'capítulos listos', chapter: 'Capítulo', readyStatus: 'Disponible sin conexión', queued: 'En cola', downloading: 'Descargando', retry: 'Reintentar', delete: 'Borrar', deleteSeries: 'Borrar serie', pending: 'Pendiente', confirmDeleteTitle: '¿Eliminar esta obra?', confirmDeleteBody: 'Se eliminarán todos los capítulos descargados de esta obra de este dispositivo.', cancel: 'Cancelar', confirmDelete: 'Sí, eliminar' },
  en: { title: 'My downloads', subtitle: 'Your library for offline reading', ready: 'Ready to read', space: 'Space used', used: 'used of', local: 'Downloads are saved only in this browser.', offline: 'You are offline. Saved chapters are ready to read.', ios: 'On iPhone or iPad, add this site to your home screen for better offline reading.', unsupported: 'This browser does not support offline storage.', login: 'Sign in to see your saved chapters.', loginAction: 'Sign in', empty: 'No chapters downloaded yet.', cleared: 'The browser removed your downloads. Save your chapters again.', chapters: 'chapters ready', chapter: 'Chapter', readyStatus: 'Available offline', queued: 'Queued', downloading: 'Downloading', retry: 'Retry', delete: 'Delete', deleteSeries: 'Delete series', pending: 'Pending', confirmDeleteTitle: 'Delete this title?', confirmDeleteBody: 'All downloaded chapters for this title will be removed from this device.', cancel: 'Cancel', confirmDelete: 'Yes, delete' },
};

export default function MyDownloads({ lang = 'es' }) {
  const t = labels[lang] || labels.es;
  const { user, openLogin, loading: authLoading, authStatus } = useAuth();
  const [offlineIdentity, setOfflineIdentity] = useState(null);
  const [supported, setSupported] = useState(true);
  const [online, setOnline] = useState(true);
  const [showIosHint, setShowIosHint] = useState(false);
  const [records, setRecords] = useState([]);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [expandedSlugs, setExpandedSlugs] = useState(() => new Set());
  const [confirmGroup, setConfirmGroup] = useState(null);

  useEffect(() => {
    void getOfflineIdentity().then(setOfflineIdentity).catch(() => setOfflineIdentity(null));
    setSupported(offlineSupported());
    setOnline(navigator.onLine);
    setShowIosHint(/iPad|iPhone|iPod/.test(navigator.userAgent) && !navigator.standalone);
    const onConnection = () => setOnline(navigator.onLine);
    window.addEventListener('online', onConnection);
    window.addEventListener('offline', onConnection);
    return () => { window.removeEventListener('online', onConnection); window.removeEventListener('offline', onConnection); };
  }, [user]);

  const isAuthLoading = authLoading || authStatus === 'loading';
  const identity = isAuthLoading ? null : user || offlineIdentity;
  const userId = identity?.id ? String(identity.id) : null;
  const refresh = useCallback(async (verify = false) => {
    if (!userId) { setRecords([]); return; }
    try { setRecords(await (verify ? verifiedDownloads(userId) : listDownloads(userId))); setError(''); }
    catch (cause) { setError(cause.message); }
  }, [userId]);

  useEffect(() => {
    void refresh(true);
    const unsubscribe = subscribeDownloads((verify) => { void refresh(verify); });
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(true); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { unsubscribe(); document.removeEventListener('visibilitychange', onVisible); };
  }, [refresh]);

  useEffect(() => {
    if (!confirmGroup) return undefined;
    const onKeyDown = (event) => { if (event.key === 'Escape') setConfirmGroup(null); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [confirmGroup]);

  const groups = useMemo(() => {
    const map = new Map();
    for (const record of records) {
      if (!map.has(record.slug)) map.set(record.slug, { title: record.title || record.slug, slug: record.slug, coverUrl: record.coverUrl || '', chapters: [], bytes: 0, ready: 0 });
      const group = map.get(record.slug);
      group.chapters.push(record);
      if (!group.coverUrl && record.coverUrl) group.coverUrl = record.coverUrl;
      group.bytes += Number(record.bytes || 0);
      if (record.status === 'downloaded') group.ready += 1;
    }
    return [...map.values()].sort((a, b) => a.title.localeCompare(b.title));
  }, [records]);

  const perform = async (key, action) => {
    setBusyId(key);
    try { await action(); await refresh(true); }
    catch (cause) { setError(cause.message); }
    finally { setBusyId(null); }
  };
  const toggleGroup = (slug) => setExpandedSlugs((current) => {
    const next = new Set(current);
    if (next.has(slug)) next.delete(slug); else next.add(slug);
    return next;
  });
  const deleteGroup = () => {
    if (!confirmGroup) return;
    const group = confirmGroup;
    setConfirmGroup(null);
    void perform(group.slug, async () => { for (const item of group.chapters) await removeDownload(item); });
  };
  const retry = (item) => perform(item.id, () => retryDownload(item));

  const used = countUsedSlots(records);
  const ready = records.filter((record) => record.status === 'downloaded').length;
  const bytes = records.reduce((sum, record) => sum + Number(record.bytes || 0), 0);
  const hadDownloads = userId && typeof localStorage !== 'undefined' && localStorage.getItem('mi-had-downloads:' + userId);

  return <><Header lang={lang} /><main className={styles.main}>
    <div className={styles.intro}><div className={styles.titleIcon}><IconDownload size={22} stroke={1.6} /></div><div><h1>{t.title}</h1><p>{t.subtitle}</p></div></div>
    {userId && <section className={styles.summary} aria-label={t.title}>
      <div className={styles.stat}><span>{t.ready}</span><strong>{ready}</strong></div>
      <div className={styles.stat}><span>{t.space}</span><strong>{formatBytes(bytes)}</strong></div>
      <div className={styles.capacity}><div><span>{used} {t.used} {OFFLINE_LIMITS.maxChapters}</span><span>{Math.round(used / OFFLINE_LIMITS.maxChapters * 100)}%</span></div><progress max={OFFLINE_LIMITS.maxChapters} value={used} aria-label={used + ' ' + t.used + ' ' + OFFLINE_LIMITS.maxChapters} /></div>
    </section>}
    <p className={styles.note}>{!online && <IconWifiOff size={16} stroke={1.7} aria-hidden="true" />}{online ? t.local : t.offline}</p>
    {showIosHint && <p className={styles.note}><IconDeviceMobile size={16} stroke={1.7} aria-hidden="true" />{t.ios}</p>}
    {!supported ? <div className={styles.empty}><IconAlertCircle size={30} stroke={1.5} /><p>{t.unsupported}</p></div>
      : isAuthLoading ? <div className={styles.empty} aria-label="Cargando sesión"><span className={styles.downloadsSkeleton} aria-hidden="true" /></div>
      : !userId ? <div className={styles.empty}><IconDownload size={30} stroke={1.5} /><p>{t.login}</p><button className={styles.loginButton} type="button" onClick={openLogin}>{t.loginAction}</button></div>
        : groups.length === 0 ? <div className={styles.empty}><IconBook2 size={30} stroke={1.5} /><p>{hadDownloads ? t.cleared : t.empty}</p></div>
          : <div className={styles.groups}>{groups.map((group) => {
            const isExpanded = expandedSlugs.has(group.slug);
            return <section key={group.slug} className={styles.group}>
            <button type="button" className={styles.seriesCoverButton} onClick={() => toggleGroup(group.slug)} aria-expanded={isExpanded} aria-controls={`download-chapters-${group.slug}`}>
            <div className={styles.seriesCover}>
              <ManhwaCover src={group.coverUrl} slug={group.slug} alt={group.title} className={styles.seriesCoverImage} fallbackContent={<span className={styles.coverFallback}><IconPhoto size={28} stroke={1.35} /><span>{group.title}</span></span>} />
              <span className={styles.coverBadge} aria-label={`${group.chapters.length} ${t.chapters}`}>{group.chapters.length}</span>
            </div>
            </button>
            <div className={styles.groupHead}>
              <button type="button" className={styles.groupToggleButton} onClick={() => toggleGroup(group.slug)} aria-expanded={isExpanded} aria-controls={`download-chapters-${group.slug}`}>
                <div className={styles.groupTitle}><h2>{group.title}</h2><p>{group.chapters.length} {group.chapters.length === 1 ? t.chapter.toLowerCase() : t.chapters}</p></div>
                <IconChevronDown className={styles.expandIcon + (isExpanded ? ' ' + styles.isExpanded : '')} size={19} stroke={1.7} aria-hidden="true" />
              </button>
              <button type="button" className={styles.iconButton} disabled={busyId === group.slug} onClick={() => setConfirmGroup(group)} title={t.deleteSeries} aria-label={t.deleteSeries + ': ' + group.title}><IconTrash size={19} stroke={1.5} /></button>
            </div>
            {isExpanded && <ul id={`download-chapters-${group.slug}`} className={styles.chapters}>{[...group.chapters].sort((a, b) => Number(a.chapter) - Number(b.chapter)).map((item) => {
              const isReady = item.status === 'downloaded';
              const isError = item.status === 'error' || item.status === 'blocked';
              const StatusIcon = isReady ? IconCircleCheck : isError ? IconAlertCircle : IconClock;
              const status = isReady ? t.readyStatus + ' · ' + formatBytes(item.bytes) : isError ? (item.error || t.pending) : item.status === 'queued' ? t.queued : t.downloading + ' · ' + (item.completed || 0) + ' / ' + (item.pages?.length || 0);
              return <li key={item.id} className={styles.chapter}>
                <span className={styles.chapterIcon + (isReady ? ' ' + styles.isReady : isError ? ' ' + styles.isError : '')}><StatusIcon size={20} stroke={1.6} /></span>
                <div className={styles.chapterText}>{isReady ? <a href={item.pageUrl} className={styles.chapterLink}>{t.chapter} {item.chapter}<IconArrowUpRight size={15} stroke={1.6} aria-hidden="true" /></a> : <strong>{t.chapter} {item.chapter}</strong>}<span className={isError ? styles.errorText : ''}>{status}</span></div>
                {isError && online && <button type="button" className={styles.iconButton} disabled={busyId === item.id} onClick={() => void retry(item)} title={t.retry} aria-label={t.retry + ' ' + t.chapter + ' ' + item.chapter}><IconRefresh size={18} stroke={1.6} /></button>}
                <button type="button" className={styles.iconButton} disabled={busyId === item.id} onClick={() => void perform(item.id, () => removeDownload(item))} title={t.delete} aria-label={t.delete + ' ' + t.chapter + ' ' + item.chapter}><IconTrash size={18} stroke={1.5} /></button>
              </li>;
            })}</ul>}
          </section>;
          })}</div>}
    {error && <p role="alert" className={styles.pageError}><IconAlertCircle size={17} /> {error}</p>}
  </main>
  {confirmGroup && <div className={styles.modalBackdrop} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setConfirmGroup(null); }}>
    <section className={styles.confirmModal} role="dialog" aria-modal="true" aria-labelledby="confirm-download-delete-title">
      <div className={styles.confirmIcon}><IconTrash size={22} stroke={1.7} /></div>
      <h2 id="confirm-download-delete-title">{t.confirmDeleteTitle}</h2>
      <p><strong>{confirmGroup.title}</strong><br />{t.confirmDeleteBody}</p>
      <div className={styles.modalActions}>
        <button type="button" className={styles.cancelButton} onClick={() => setConfirmGroup(null)}>{t.cancel}</button>
        <button type="button" className={styles.confirmButton} disabled={busyId === confirmGroup.slug} onClick={deleteGroup}>{t.confirmDelete}</button>
      </div>
    </section>
  </div>}
  </>;
}
