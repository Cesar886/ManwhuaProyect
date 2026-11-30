'use client';

import RouteError from '@/components/RouteError';

export default function CollectionsError({ error }) {
  return <RouteError error={error} reset={() => window.location.reload()} title="Error loading collections" />;
}
