import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const AI_BASE_URL = (process.env.NEXT_PUBLIC_AI_API_URL || 'https://ai.manhwa.website/api/read')
  .replace(/\/api\/read\/?$/, '');
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const lang = params.get('lang') === 'en' ? 'en' : 'es';
  const query = (params.get('q') || '').trim().slice(0, 220);
  const upstreamUrl = new URL(`${AI_BASE_URL}/api/search-suggestions`);
  upstreamUrl.searchParams.set('lang', lang);
  if (query) upstreamUrl.searchParams.set('q', query);

  try {
    const response = await fetch(upstreamUrl, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`search_suggestions_http_${response.status}`);
    const data = await response.json();
    if (!data || data.success !== true) throw new Error('search_suggestions_bad_payload');
    return NextResponse.json(data, { headers: NO_STORE });
  } catch (error) {
    console.warn('[search-suggestions] AI unavailable', { message: error?.message });
    return NextResponse.json({ success: false }, { status: 503, headers: NO_STORE });
  }
}
