'use client';

import RouteError from '@/components/RouteError';

export default function CollectionRouteError({ error, lang = 'es' }) {
  return <RouteError
    error={error}
    reset={() => window.location.reload()}
    title={lang === 'en' ? 'Could not load this collection' : 'No se pudo cargar esta colección'}
  />;
}
