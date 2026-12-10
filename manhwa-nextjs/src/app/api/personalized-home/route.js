import { NextResponse } from 'next/server';
import { buildCatalogFallback, buildReadingRows, selectValidRows, validSeries } from '@/lib/homeRowValidation.mjs';
import { SERVER_API_BASE, SITE_URL } from '@/config';
import { visitorApiHeaders } from '@/lib/visitorApiHeaders';

export const dynamic = 'force-dynamic';

const AI_BASE_URL = (process.env.NEXT_PUBLIC_AI_API_URL || 'https://ai.manhwaimperial.site/api/read').replace('/api/read', '');
const API_BASE = (SERVER_API_BASE || 'http://127.0.0.1:3000/api').replace(/\/$/, '');
const CATALOG_URL = `${API_BASE}${API_BASE.endsWith('/api') ? '' : '/api'}/spaces/manhwas`;
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };

function response(data, lang, status = 200) {
  return NextResponse.json({ data, lang }, { status, headers });
}

function historyFrom(body) {
  if (!Array.isArray(body?.history)) return [];
  const seen = new Set();
  return body.history.map((entry) => ({ query: String(entry?.query || '').trim(), ts: Number(entry?.ts) || Date.now() }))
    .filter((entry) => {
      const key = entry.query.toLocaleLowerCase();
      if (key.length < 3 || key.length > 220 || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 8);
}

async function fetchCatalog(request) {
  const res = await fetch(CATALOG_URL, {
    headers: { Accept: 'application/json', Origin: SITE_URL, ...visitorApiHeaders(request) },
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`catalog_http_${res.status}`);
  const json = await res.json();
  const series = json?.data?.series;
  if (!Array.isArray(series)) throw new Error('catalog_bad_payload');
  return series;
}

async function fetchAi(history, lang) {
  if (history.length === 0) return [];
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${AI_BASE_URL}/api/personalized-carousels`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Lang': lang },
        body: JSON.stringify({ history, limitRows: 8, limitItems: 15, lang }),
        cache: 'no-store',
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) {
        const json = await res.json();
        return Array.isArray(json?.carousels) ? json.carousels : [];
      }
      console.warn('[personalized-home] AI HTTP', { status: res.status, attempt });
      if (attempt || ![429, 502, 503, 504].includes(res.status)) return [];
      const retryHeader = res.headers.get('Retry-After');
      const retrySeconds = Number(retryHeader);
      const retryDate = Date.parse(retryHeader || '');
      const waitMs = retryHeader && Number.isFinite(retrySeconds) && retrySeconds >= 0
        ? retrySeconds * 1000
        : Number.isFinite(retryDate) ? Math.max(0, retryDate - Date.now()) : 750;
      if (waitMs > 2000) return []; // respeta la ventana y usa PostgreSQL ahora
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    } catch (error) {
      console.warn('[personalized-home] AI failed', { message: error?.message, attempt });
      if (attempt) return [];
      await new Promise((resolve) => setTimeout(resolve, 750));
    }
  }
  return [];
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const lang = body?.lang === 'en' || new URL(request.url).searchParams.get('lang') === 'en' ? 'en' : 'es';
  const history = historyFrom(body);
  const readingSlugs = Array.isArray(body?.readingSlugs)
    ? body.readingSlugs.map((slug) => String(slug || '').trim()).filter((slug) => slug.length > 0 && slug.length <= 300).slice(0, 8)
    : [];
  let catalog;
  try {
    catalog = await fetchCatalog(request);
  } catch (error) {
    console.error('[personalized-home] Catalog unavailable', { message: error?.message });
    return response([], lang, 503);
  }
  const bySlug = new Map(catalog.filter((s) => validSeries(s, lang)).map((s) => [String(s.slug), s]));
  const raw = await fetchAi(history, lang);
  const candidates = raw.map((row) => ({
    ...row,
    series: (Array.isArray(row?.series) ? row.series : []).map((item) => bySlug.get(String(item?.slug || ''))).filter(Boolean),
  }));
  const used = new Set();
  const aiRows = selectValidRows(candidates, lang, 8, used);
  const readingRows = history.length === 0 ? buildReadingRows(catalog, readingSlugs, lang, used, 2) : [];
  const fallback = buildCatalogFallback(catalog, lang, used, 8 - aiRows.length - readingRows.length);
  const data = [...aiRows, ...readingRows, ...fallback].slice(0, 8);
  if (data.length < 8) console.warn('[personalized-home] Missing rows', { lang, count: data.length, catalog: bySlug.size });
  return response(data, lang);
}
