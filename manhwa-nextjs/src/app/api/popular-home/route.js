import { NextResponse } from 'next/server';
import { SERVER_API_BASE, SITE_URL } from '@/config';
import { selectValidRows } from '@/lib/homeRowValidation.mjs';
import { createHash } from 'node:crypto';
import { visitorApiHeaders } from '@/lib/visitorApiHeaders';

export const dynamic = 'force-dynamic';

const API_BASE = (SERVER_API_BASE || 'http://127.0.0.1:3000/api').replace(/\/$/, '');
const HOME_ROWS_URL = process.env.HOME_ROWS_API_URL || `${API_BASE}${API_BASE.endsWith('/api') ? '' : '/api'}/home-rows/public`;
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(request) {
  const lang = new URL(request.url).searchParams.get('lang') === 'en' ? 'en' : 'es';
  const started = Date.now();
  try {
    const response = await fetch(`${HOME_ROWS_URL}?lang=${lang}&adult=false`, {
      headers: { Accept: 'application/json', Origin: SITE_URL, ...visitorApiHeaders(request) },
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`home_rows_http_${response.status}`);
    const payload = await response.json();
    const selected = selectValidRows(payload?.data, lang, 10);
    const popular = selected.filter((row) => row.type === 'popular').length;
    const similar = selected.filter((row) => row.type === 'similar').length;
    const complete = Boolean(payload?.complete && selected.length === 10 && popular === 5 && similar === 5);
    if (!complete) {
      console.warn('[popular-home] Incomplete', { lang, popular, similar, durationMs: Date.now() - started });
    }
    if (complete) {
      const etag = `"${createHash('sha256').update(JSON.stringify(selected)).digest('hex')}"`;
      const cacheHeaders = { 'Cache-Control': 'public, max-age=0, s-maxage=0, must-revalidate', ETag: etag };
      if (request.headers.get('if-none-match') === etag) {
        return new NextResponse(null, { status: 304, headers: cacheHeaders });
      }
      return NextResponse.json({ data: selected, complete, lang }, { headers: cacheHeaders });
    }
    return NextResponse.json({ data: selected, complete, lang }, { headers: NO_STORE });
  } catch (error) {
    console.error('[popular-home] PostgreSQL reader failed', { lang, durationMs: Date.now() - started, message: error?.message });
    return NextResponse.json({ data: [], complete: false, lang }, { status: 503, headers: NO_STORE });
  }
}
