import { headers } from 'next/headers';
import { cache } from 'react';
import { SERVER_API_BASE, SITE_URL } from '@/config';

const apiBase = `${SERVER_API_BASE.replace(/\/$/, '')}${SERVER_API_BASE.endsWith('/api') ? '' : '/api'}`;

export class CollectionApiError extends Error {
  constructor(status, cause) {
    super(`Collection API request failed (${status || 'network error'})`, { cause });
    this.name = 'CollectionApiError';
    this.status = status || 503;
  }
}

export const collectionApi = cache(async (path) => {
  const incoming = await headers();
  // The API runs behind the same trusted local proxy as Next.js. Forward the
  // Cloudflare visitor address so its rate limiter remains per visitor rather
  // than grouping every SSR request under 127.0.0.1. Do not send an API key:
  // public collection reads must not turn a visitor request into an unlimited
  // privileged backend request.
  const clientIp = incoming.get('cf-connecting-ip');
  let response;
  try {
    response = await fetch(`${apiBase}/${path}`, {
      headers: {
        cookie: incoming.get('cookie') || '',
        origin: SITE_URL,
        ...(clientIp ? { 'cf-connecting-ip': clientIp } : {}),
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(8_000),
    });
  } catch (error) {
    throw new CollectionApiError(503, error);
  }
  if (response.status === 404) return null;
  if (!response.ok) throw new CollectionApiError(response.status);
  const body = await response.json();
  return body?.data || null;
});

export const collectionPath = (collection, lang = 'es') =>
  `${lang === 'en' ? '/en/collection' : '/coleccion'}/${collection.publicId}-${collection.slug}`;

export const minimumTitles = Math.max(1, Number.parseInt(process.env.MIN_INDEXABLE_COLLECTION_TITLES, 10) || 5);
