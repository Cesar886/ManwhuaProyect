import { NextResponse } from 'next/server'
import { SITE_URL } from './config'
import { CANONICAL_GENRE_SLUGS, canonicalGenrePathname, canonicalGenreSlug } from './lib/seo/genreRouting.mjs'

const PROTECTED_ROUTES = ['/pedidos']
const BOT_PATTERNS = /googlebot|bingbot|yandex|duckduckbot|slurp|baiduspider/i

// Rutas "canónicas" por idioma — se usan para sugerir el banner de cambio de idioma
// IMPORTANTE: solo listar rutas que TIENEN equivalente real en el otro idioma.
// Si aparece aquí una ruta sin equivalente (ej. /genero, /tag), el banner de
// idioma llevaría al usuario a un 404.
const ES_PATHS = ['/home', '/manhwa', '/populares', '/biblioteca', '/mangas']
const EN_PATHS = ['/en/home', '/en/manhwa', '/en/popular', '/en/library', '/en/manga']

const LANG_COOKIE = 'preferred_lang'
const internalApiBase = () => {
  const rawBase = process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_URL_LOCAL || 'http://127.0.0.1:3000'
  const base = rawBase.replace(/(?:localhost|127\.0\.0\.1):5173\b/, '127.0.0.1:3000').replace(/\/$/, '')
  return base.endsWith('/api') ? base : `${base}/api`
}

const internalApiHeaders = (request) => ({
  cookie: request.headers.get('cookie') || '',
  origin: SITE_URL,
  // The API trusts this header only when the socket is its local proxy. This
  // keeps its rate limit scoped to the original Cloudflare visitor instead of
  // giving browser-triggered SSR requests a privileged bypass.
  ...(request.headers.get('cf-connecting-ip')
    ? { 'cf-connecting-ip': request.headers.get('cf-connecting-ip') }
    : {}),
})

function redirectUrl(request, pathname) {
  const requestUrl = new URL(request.url)
  // Standalone Next sees its loopback upstream as localhost:3001. Never put
  // that internal address in a visitor-facing Location header.
  const base = process.env.NODE_ENV === 'production' ? SITE_URL : requestUrl.origin
  return new URL(`${pathname}${requestUrl.search}`, base)
}

// Segmentos ES que tienen página EN equivalente (para redirect por cookie)
// IMPORTANTE: solo incluir segmentos donde la ruta /en/<en-segment> existe
// realmente en src/app/en/. No agregar aquí 'genero' ni 'colecciones' porque
// /en/genre y /en/collections NO existen aún → causarían 404 en redirect.
const ES_TO_EN_SEGMENT = {
  '': 'home',        // / → /en/home
  'home': 'home',
  'biblioteca': 'library',
  'populares': 'popular',
  'manhwa': 'manhwa',
  'acerca-de': 'about',
  'dmca': 'dmca',
  'terminos-de-servicio': 'terms-of-service',
  'politica-de-privacidad': 'privacy-policy',
  'aviso-legal': 'legal-notice',
  'mangas': 'manga',
}

// Segmentos EN que tienen equivalente ES (para redirect ES-cookie → ES)
const EN_SEGMENT_TO_ES = {
  'home': 'home',
  'library': 'biblioteca',
  'popular': 'populares',
  'manhwa': 'manhwa',
  'about': 'acerca-de',
  'dmca': 'dmca',
  'terms-of-service': 'terminos-de-servicio',
  'privacy-policy': 'politica-de-privacidad',
  'legal-notice': 'aviso-legal',
  'manga': 'mangas',
}

function getEnEquivalent(pathname) {
  // /manhwa/slug/capitulo/N → /en/manhwa/slug/chapter/N
  if (pathname.startsWith('/manhwa/') && pathname.includes('/capitulo/')) {
    return '/en' + pathname.replace('/capitulo/', '/chapter/')
  }
  const firstSegment = pathname.split('/')[1] || ''
  const enSegment = ES_TO_EN_SEGMENT[firstSegment]
  if (enSegment === undefined) return null  // no EN equivalent
  const rest = pathname.slice(firstSegment.length + 1)  // includes leading /
  return `/en/${enSegment}${rest}`
}

function getEsEquivalent(pathname) {
  // /en/manhwa/slug/chapter/N → /manhwa/slug/capitulo/N
  const withoutEn = pathname.slice(3)  // remove /en
  if (withoutEn.startsWith('/manhwa/') && withoutEn.includes('/chapter/')) {
    return withoutEn.replace('/chapter/', '/capitulo/')
  }
  const firstEnSegment = withoutEn.split('/')[1] || ''
  const esSegment = EN_SEGMENT_TO_ES[firstEnSegment]
  if (esSegment === undefined) return null
  const rest = withoutEn.slice(firstEnSegment.length + 1)
  return `/${esSegment}${rest}`
}

export async function middleware(request) {
  const { pathname } = request.nextUrl
  const { headers } = request
  const userAgent = headers.get('user-agent') || ''
  const token = request.cookies.get('token')?.value

  const forward = () => NextResponse.next()

  // Responder antes del streaming evita que una página de género inexistente
  // termine como un falso 200 cuando el Server Component llama notFound().
  // También cubre URLs percent-encoded; Next redirects no las normaliza de
  // forma consistente antes de comparar su regla estática.
  const canonicalGenrePath = canonicalGenrePathname(pathname)
  if (canonicalGenrePath) {
    return NextResponse.redirect(redirectUrl(request, canonicalGenrePath), 308)
  }
  const genreMatch = /^\/genero\/([^/]+)$/.exec(pathname)
  if (genreMatch && !CANONICAL_GENRE_SLUGS.has(canonicalGenreSlug(decodeURIComponent(genreMatch[1])))) {
    return new NextResponse('Género no encontrado', {
      status: 404,
      headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
    })
  }
  const hiddenCollection = () => new NextResponse('Colección no encontrada', {
    status: 404,
    headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  })
  const unavailableCollection = () => {
    // Let the route's error.jsx render inside the normal layout. A streamed
    // error may have HTTP 200, so explicitly keep temporary failures out of
    // search indexes and shared caches.
    const response = NextResponse.next()
    response.headers.set('Cache-Control', 'private, no-store')
    response.headers.set('X-Robots-Tag', 'noindex, nofollow')
    return response
  }

  // Resolve collection misses and old slugs before App Router starts streaming;
  // otherwise Next sends HTTP 200 even when the page later calls notFound/redirect.
  // A temporary API failure must reach the route error boundary, never become 404.
  const collectionMatch = /^\/(?:en\/collection|coleccion)\/([^/]+)$/.exec(pathname)
  if (collectionMatch) {
    const match = /^([A-Za-z0-9]{8})-(.+)$/.exec(collectionMatch[1])
    if (!match) return hiddenCollection()
    try {
      const response = await fetch(`${internalApiBase()}/collections/${match[1]}`, {
        headers: internalApiHeaders(request), cache: 'no-store', signal: AbortSignal.timeout(8_000),
      })
      if ([401, 403, 404].includes(response.status)) return hiddenCollection()
      if (!response.ok) return unavailableCollection()
      if (response.ok) {
        const collection = (await response.json())?.data?.collection
        if (collection?.type === 'favorites' && collection.creator?.username) {
          const en = pathname.startsWith('/en/')
          const url = redirectUrl(request, `${en ? '/en' : ''}/u/${encodeURIComponent(collection.creator.username)}/${en ? 'favorites' : 'favoritos'}`)
          const redirect = NextResponse.redirect(url, collection.visibility === 'public' ? 308 : 307)
          redirect.headers.set('Cache-Control', 'private, no-store')
          return redirect
        }
        if (collection && collectionMatch[1] !== `${collection.publicId}-${collection.slug}`) {
          const url = redirectUrl(request, `${pathname.startsWith('/en/') ? '/en/collection' : '/coleccion'}/${collection.publicId}-${collection.slug}`)
          const redirect = NextResponse.redirect(url, collection.visibility === 'public' ? 308 : 307)
          redirect.headers.set('Cache-Control', 'private, no-store')
          return redirect
        }
      }
    } catch { return unavailableCollection() }
  }

  if (/^\/(?:en\/my-collections|mis-colecciones)\/(?:__favorites__|favorites)$/.test(pathname)) {
    const en = pathname.startsWith('/en/')
    let username = null
    if (token) {
      try {
        const response = await fetch(`${internalApiBase()}/auth/me`, {
          headers: internalApiHeaders(request), cache: 'no-store',
        })
        if (response.ok) username = (await response.json())?.data?.user?.username
      } catch { /* Send the visitor to their private collections panel. */ }
    }
    const url = redirectUrl(request, username
      ? `${en ? '/en' : ''}/u/${encodeURIComponent(username)}/${en ? 'favorites' : 'favoritos'}`
      : en ? '/en/my-collections' : '/mis-colecciones')
    const response = NextResponse.redirect(url, 307)
    response.headers.set('Cache-Control', 'private, no-store')
    return response
  }

  const manageMatch = /^\/(?:en\/my-collections|mis-colecciones)\/([^/]+)$/.exec(pathname)
  if (manageMatch) {
    if (!token) return hiddenCollection()
    try {
      const response = await fetch(`${internalApiBase()}/collections/mine`, {
        headers: internalApiHeaders(request), cache: 'no-store',
      })
      if (response.status === 401 || response.status === 403) return hiddenCollection()
      if (response.ok) {
        const mine = (await response.json())?.data?.collections || []
        if (!mine.some(c => c.publicId === manageMatch[1] || c.legacySlug === manageMatch[1])) return hiddenCollection()
      }
    } catch { /* The page handles API errors. */ }
  }

  const favoritesMatch = /^\/(?:en\/)?u\/([^/]+)\/(?:favoritos|favorites)$/.exec(pathname)
  if (favoritesMatch) {
    try {
      const response = await fetch(`${internalApiBase()}/users/${encodeURIComponent(favoritesMatch[1])}/bookmarks?limit=1`, {
        headers: internalApiHeaders(request), cache: 'no-store',
      })
      if (response.status === 404) return hiddenCollection()
    } catch { /* The page handles API errors. */ }
  }

  // 1. Protección de rutas privadas
  const isProtected = PROTECTED_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(route + '/')
  )

  if (isProtected && !token) {
    const url = redirectUrl(request, pathname.startsWith('/en') ? '/en' : '/')
    return NextResponse.redirect(url)
  }

  // 2. Bots: nunca redirigir, dejar pasar con headers
  if (BOT_PATTERNS.test(userAgent)) {
    return forward()
  }

  // 3. Cookie de preferencia: redirigir al idioma guardado si está en el otro
  const langCookie = request.cookies.get(LANG_COOKIE)?.value
  const isRootEs = pathname === '/' || pathname === '/home'
  const isRootEn = pathname === '/en' || pathname === '/en/home'

  // Para evitar secuestro de navegación (ej. /biblioteca -> /en/library),
  // solo aplicamos redirect por cookie en la ruta raíz.
  if (langCookie === 'en' && !pathname.startsWith('/en') && isRootEs) {
    const target = getEnEquivalent(pathname)
    if (target) {
      const url = redirectUrl(request, target)
      return NextResponse.redirect(url)
    }
    return forward()
  }
  if (langCookie === 'es' && pathname.startsWith('/en') && isRootEn) {
    const target = getEsEquivalent(pathname)
    if (target) {
      const url = redirectUrl(request, target)
      return NextResponse.redirect(url)
    }
    return forward()
  }
  if (langCookie) return forward()

  // 4. Detectar idioma del navegador
  const acceptLang = headers.get('accept-language') || ''
  const prefersEnglish = acceptLang.startsWith('en')
  const prefersSpanish = acceptLang.startsWith('es')

  // 5. Sugerir cambio de idioma (sólo un header; el cliente decide si mostrar banner)
  const response = forward()

  if (prefersEnglish && ES_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'))) {
    response.headers.set('x-suggest-lang', 'en')
  } else if (prefersSpanish && EN_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'))) {
    response.headers.set('x-suggest-lang', 'es')
  }

  return response
}

export const config = {
  matcher: ['/((?!_next|api|favicon|images|fonts|logo|og-image|sw.js|opensearch.xml).*)'],
}
