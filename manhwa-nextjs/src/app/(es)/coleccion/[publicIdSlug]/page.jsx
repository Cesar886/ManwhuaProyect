import { notFound, permanentRedirect, redirect } from 'next/navigation';
import { SITE_URL } from '@/config';
import { collectionApi, CollectionApiError, collectionPath, minimumTitles } from '@/lib/collections/server';
import SharedCollectionClient from '@/components/collections/SharedCollectionClient';
import CollectionRouteError from '@/components/collections/CollectionRouteError';

export const dynamic = 'force-dynamic';

const publicRedirect = (path) => process.env.NODE_ENV === 'production' ? new URL(path, SITE_URL).href : path;

async function load(publicIdSlug) {
  const match = /^([A-Za-z0-9]{8})-(.+)$/.exec(publicIdSlug);
  if (!match) return null;
  return { collection: (await collectionApi(`collections/${match[1]}`))?.collection, requested: publicIdSlug };
}

export async function generateMetadata({ params }) {
  const { publicIdSlug } = await params;
  let loaded;
  try { loaded = await load(publicIdSlug); }
  catch (error) {
    if (!(error instanceof CollectionApiError)) throw error;
    return { title: 'Colección no disponible | Manhwa Imperial', robots: { index: false, follow: false } };
  }
  const c = loaded?.collection;
  if (!c) notFound();
  if (loaded.requested !== `${c.publicId}-${c.slug}`) {
    if (c.visibility === 'public') permanentRedirect(publicRedirect(collectionPath(c)));
    redirect(publicRedirect(collectionPath(c)));
  }
  if (c.type === 'favorites') redirect(publicRedirect(`/u/${encodeURIComponent(c.creator.username)}/favoritos`));
  const indexable = c.visibility === 'public' && c.manhwasCount >= minimumTitles;
  const canonical = `${SITE_URL}${collectionPath(c)}`;
  return {
    title: `${c.name} | Manhwa Imperial`,
    description: c.description || `Colección de @${c.creator.username} en Manhwa Imperial.`,
    robots: { index: indexable, follow: indexable },
    ...(indexable ? {
      alternates: { canonical, languages: { es: canonical, en: `${SITE_URL}${collectionPath(c, 'en')}` } },
      openGraph: { title: c.name, description: c.description || `Colección de @${c.creator.username}`,
        url: canonical, type: 'website', images: c.coverUrl ? [{ url: c.coverUrl }] : undefined },
    } : {}),
  };
}

export default async function CollectionPage({ params }) {
  const { publicIdSlug } = await params;
  let loaded;
  try { loaded = await load(publicIdSlug); }
  catch (error) {
    if (!(error instanceof CollectionApiError)) throw error;
    return <CollectionRouteError lang="es" />;
  }
  if (!loaded?.collection) notFound();
  const c = loaded.collection;
  if (loaded.requested !== `${c.publicId}-${c.slug}`) {
    if (c.visibility === 'public') permanentRedirect(publicRedirect(collectionPath(c)));
    redirect(publicRedirect(collectionPath(c)));
  }
  if (c.type === 'favorites') redirect(publicRedirect(`/u/${encodeURIComponent(c.creator.username)}/favoritos`));
  return <SharedCollectionClient collection={c} lang="es" />;
}
