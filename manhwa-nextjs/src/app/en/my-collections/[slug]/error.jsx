'use client';

import CollectionRouteError from '@/components/collections/CollectionRouteError';

export default function ManagedCollectionError({ error, reset }) {
  return <CollectionRouteError error={error} reset={reset} lang="en" />;
}
