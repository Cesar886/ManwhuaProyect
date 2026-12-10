'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import Header from '@/components/Header';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/api/client';
import { getLocalizedPath } from '@/utils/i18nRoutes';
import styles from './NotificationsPage.module.css';

const copy = {
  es: {
    eyebrow: 'TU ACTIVIDAD', title: 'Notificaciones', subtitle: 'Las novedades de tu cuenta, en un solo lugar.',
    signIn: 'Inicia sesión para ver tus notificaciones.', signInButton: 'Iniciar sesión',
    empty: 'Todo al día', emptyDetail: 'Cuando haya novedades para ti, aparecerán aquí.',
    error: 'No se pudieron cargar las notificaciones.', retry: 'Reintentar', refresh: 'Actualizar',
    open: 'Ver detalle',
  },
  en: {
    eyebrow: 'YOUR ACTIVITY', title: 'Notifications', subtitle: 'Updates about your account, all in one place.',
    signIn: 'Sign in to see your notifications.', signInButton: 'Sign in',
    empty: 'All caught up', emptyDetail: 'Updates for you will appear here.',
    error: 'Notifications could not be loaded.', retry: 'Try again', refresh: 'Refresh',
    open: 'View details',
  },
};

function notificationPath(item, lang) {
  if (item.type === 'new_follower' && item.data?.followerUsername) {
    return `/users/${encodeURIComponent(item.data.followerUsername)}`;
  }
  if (item.type === 'request_update') return getLocalizedPath('/pedidos', lang);
  const path = item.url;
  if (typeof path !== 'string' || !/^\/(?!\/)[a-zA-Z0-9/_?=&.%#-]+$/.test(path)) return null;
  return getLocalizedPath(path, lang);
}

export default function NotificationsPage({ lang = 'es' }) {
  const t = copy[lang] || copy.es;
  const { user, authStatus, loading: authLoading, openLogin } = useAuth();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const userId = user?.id;

  const refresh = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(false);
    try {
      const result = await api.get('notifications', '', { cache: false });
      setItems(result?.data?.notifications || []);
      if (result?.data?.notifications?.some((item) => !item.read_at)) {
        try {
          await api.post('notifications', 'mark-all-read');
          window.dispatchEvent(new Event('notifications:read'));
        } catch {
          // Keep the loaded list visible; the unread count will retry later.
        }
      }
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (userId) void refresh();
    else setItems([]);
  }, [userId, refresh]);

  const waitingForAuth = authLoading || authStatus === 'loading';

  return <>
    <Header lang={lang} />
    <main className={styles.main}>
      <div className={styles.intro}>
        <div className={styles.heading}>
          <span className={styles.eyebrow}>{t.eyebrow}</span>
          <h1>{t.title}</h1>
          <p>{t.subtitle}</p>
        </div>
        {userId && <button className={styles.refresh} onClick={refresh} disabled={loading}>{t.refresh}</button>}
      </div>

      {waitingForAuth || (userId && loading && !items.length) ? (
        <div className={styles.state} role="status"><span className={styles.spinner} /></div>
      ) : !userId ? (
        <div className={styles.state}>
          <p>{t.signIn}</p>
          <button className={styles.primaryButton} onClick={openLogin}>{t.signInButton}</button>
        </div>
      ) : error ? (
        <div className={styles.state} role="alert">
          <p>{t.error}</p>
          <button className={styles.primaryButton} onClick={refresh}>{t.retry}</button>
        </div>
      ) : items.length === 0 ? (
        <div className={styles.state}>
          <h2>{t.empty}</h2>
          <p>{t.emptyDetail}</p>
        </div>
      ) : (
        <ul className={styles.list}>
          {items.map((item) => {
            const href = notificationPath(item, lang);
            const date = new Date(item.created_at);
            const time = Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'es-MX', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
            return <li key={item.id} className={styles.item}>
              <div className={styles.itemBody}>
                <div className={styles.itemTop}><h2>{item.title}</h2><time dateTime={item.created_at}>{time}</time></div>
                <p>{item.message}</p>
                {href && <Link href={href} className={styles.itemLink}>{t.open}</Link>}
              </div>
            </li>;
          })}
        </ul>
      )}
    </main>
  </>;
}
