"use client";

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import GlobalBreadcrumbs from '@/components/GlobalBreadcrumbs';
import Footer from '@/components/Footer';
import ErrorBoundary from '@/components/ErrorBoundary';
import { useAuth } from '@/contexts/AuthContext';
import { resumeDownloads } from '@/lib/offlineDownloads';
// Rutas donde NO queremos mostrar los breadcrumbs ni el footer
const NO_BREADCRUMBS_PATHS = [
  '/login',
  '/register',
];
const NO_FOOTER_PATHS = [
  '/muro',
  '/en/wall',
];

export default function MainLayout({ children, lang }) {
  const { user, refreshUser } = useAuth();
  const pathname = usePathname() || '';
  const activeLang = lang || (pathname.startsWith('/en') ? 'en' : 'es');

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    // Install or update the worker that serves downloaded pages and images.
    let active = true;
    const onControllerChange = () => {
      if (active && process.env.NODE_ENV === 'production') window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    (async () => {
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      if (active) await registration.update();
    })().catch(error => console.warn('No se pudo actualizar el service worker.', error));
    return () => {
      active = false;
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
    };
  }, []);

  useEffect(() => {
    if (!user?.id) return undefined;
    void resumeDownloads(String(user.id));
    const onOnline = () => { void refreshUser(true).then((current) => { if (current?.id) void resumeDownloads(String(current.id)); }); };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [user?.id, refreshUser]);

  // Comprueba si la ruta actual debe ocultar los breadcrumbs y el footer
  const shouldHideBreadcrumbs = NO_BREADCRUMBS_PATHS.some(path => pathname.startsWith(path));
  const shouldHideFooter = NO_FOOTER_PATHS.some(path => pathname.startsWith(path));

  return (
    <>
      {!shouldHideBreadcrumbs && <GlobalBreadcrumbs lang={activeLang} />}
      <ErrorBoundary>
        {children}
      </ErrorBoundary>
      {!shouldHideFooter && <Footer lang={activeLang} />}
    </>
  );
}
