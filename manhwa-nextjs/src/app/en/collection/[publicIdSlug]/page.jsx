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
    return { title: 'Collection unavailable | Manhwa Imperial', robots: { index: false, follow: false } };
  }
  const c = loaded?.collection;
  if (!c) notFound();
  if (loaded.requested !== `${c.publicId}-${c.slug}`) {
    if (c.visibility === 'public') permanentRedirect(publicRedirect(collectionPath(c, 'en')));
    redirect(publicRedirect(collectionPath(c, 'en')));
  }
  if (c.type === 'favorites') redirect(publicRedirect(`/en/u/${encodeURIComponent(c.creator.username)}/favorites`));
  const indexable = c.visibility === 'public' && c.manhwasCount >= minimumTitles;
  const canonical = `${SITE_URL}${collectionPath(c, 'en')}`;
  return {
    title: `${c.name} | Manhwa Imperial`,
    description: c.description || `A collection by @${c.creator.username} on Manhwa Imperial.`,
    robots: { index: indexable, follow: indexable },
    ...(indexable ? {
      alternates: { canonical, languages: { es: `${SITE_URL}${collectionPath(c)}`, en: canonical } },
      openGraph: { title: c.name, description: c.description || `A collection by @${c.creator.username}`,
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
    return <CollectionRouteError lang="en" />;
  }
  if (!loaded?.collection) notFound();
  const c = loaded.collection;
  if (loaded.requested !== `${c.publicId}-${c.slug}`) {
    if (c.visibility === 'public') permanentRedirect(publicRedirect(collectionPath(c, 'en')));
    redirect(publicRedirect(collectionPath(c, 'en')));
  }
  if (c.type === 'favorites') redirect(publicRedirect(`/en/u/${encodeURIComponent(c.creator.username)}/favorites`));
  return <SharedCollectionClient collection={c} lang="en" />;
}
