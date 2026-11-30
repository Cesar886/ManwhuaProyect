import HomeClient from './HomeClient'
import { generateFAQJsonLdForHome, generateHomePageJsonLd } from '@/lib/seo/jsonld'
import { filterAvailableSeriesForLang } from '@/utils/adultContent'
import { extractSeries, fetchInternalJson } from '@/lib/seo/serverFetch'

// La home se renderiza en runtime; el contenido SSR no se fabrica durante build.
export const dynamic = 'force-dynamic'

// ============================================================================
// SERVER COMPONENT - Fetches initial data para SSR
// Beneficios:
//   - LCP image está en el HTML inicial → browser puede hacer preload
//   - fetchpriority="high" es efectivo desde el primer render
//   - El catálogo inicial se revalida cada 5 minutos; la página es dinámica.
//
// Las filas públicas se cargan en el cliente desde PostgreSQL para no bloquear SSR.
// ============================================================================

async function getInitialSeries() {
  try {
    // La ruta Spaces puede esperar decenas de segundos a la precarga en desarrollo.
    // La lista de series responde desde BD rápidamente y trae las cuatro variantes.
    const result = await fetchInternalJson('/series?limit=100&sort=updated_at&order=desc', { revalidate: 300, requireNonEmpty: true })
    return extractSeries(result)
  } catch (error) {
    // Keep the page usable when the API is temporarily unavailable. HomeClient
    // retries the same request in the browser once the page has rendered.
    console.error('[home] No se pudieron cargar las series iniciales:', error)
    return []
  }
}

async function addHeroChapters(series) {
  const hero = series.find(item => item?.slug)
  if (!hero) return series

  try {
    // Pedimos orden ascendente: el primer capítulo puede ser el 0 y la API
    // pagina el resto. No se inventa un número cuando la respuesta es parcial.
    const result = await fetchInternalJson(`/series/${encodeURIComponent(hero.slug)}/chapters?order=asc&limit=100`, { revalidate: 300 })
    const chapters = result?.data?.chapters
    if (!Array.isArray(chapters)) return series
    return [{ ...hero, chapters }, ...series.filter(item => item !== hero)]
  } catch (error) {
    console.error('[home] No se pudieron cargar los capítulos del hero:', error)
    return series
  }
}

function getNumericValue(series, keys) {
  for (const key of keys) {
    const value = Number(series?.[key])
    if (Number.isFinite(value) && value > 0) return value
  }
  return 0
}

function selectInitialPopular(series) {
  return series
    .map(item => ({
      item,
      score: getNumericValue(item, ['views', 'viewCount', 'view_count', 'reads', 'readCount', 'read_count', 'favoritesCount', 'favorites_count']),
    }))
    .filter(({ item, score }) => item?.slug && item?.title && score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map(({ item }) => item)
}

function getFirstCover(series) {
  for (const s of series) {
    const url = s?.cover_url || s?.cover_url_web || s?.cover_url_tmo || s?.cover_url_oni || s?.coverUrl || s?.coverUrlWeb || s?.coverUrlTmo || s?.coverUrlOni || s?.cover || s?.image
    if (url && s?.slug) return url
    if (s?.slug) return `https://oni.ntr-files.online/public/archivos/mangas/${encodeURIComponent(s.slug)}/cover.jpg`
  }
  return null
}

async function prioritizeSeriesWithAvailableOniCover(series) {
  const candidates = series.slice(0, 30).filter((item) => item?.slug && !(
    item.cover_url || item.cover_url_web || item.cover_url_tmo || item.cover_url_oni ||
    item.coverUrl || item.coverUrlWeb || item.coverUrlTmo || item.coverUrlOni
  ))
  if (candidates.length === 0) return series

  const checks = await Promise.all(candidates.map(async (item) => {
    const coverUrl = `https://oni.ntr-files.online/public/archivos/mangas/${encodeURIComponent(item.slug)}/cover.jpg`
    try {
      const response = await fetch(coverUrl, {
        method: 'HEAD',
        signal: AbortSignal.timeout(4000),
        next: { revalidate: 3600 },
      })
      return response.ok ? item.slug : null
    } catch {
      return null
    }
  }))
  const availableSlug = checks.find(Boolean)
  if (!availableSlug) return series

  const index = series.findIndex((item) => item.slug === availableSlug)
  if (index <= 0) return series
  return [series[index], ...series.slice(0, index), ...series.slice(index + 1)]
}

function getHeroPreloadUrl(url) {
  if (!url) return ''
  if (process.env.NODE_ENV === 'development') return url

  try {
    const imageUrl = new URL(url)
    if (imageUrl.hostname !== 'oni.ntr-files.online') return url

    return `/_next/image?url=${encodeURIComponent(url)}&w=828&q=55`
  } catch {
    return url
  }
}

export default async function Home() {
  const fetchedSeries = filterAvailableSeriesForLang(await getInitialSeries(), 'es')
  const prioritizedSeries = await prioritizeSeriesWithAvailableOniCover(fetchedSeries)
  const initialSeries = await addHeroChapters(prioritizedSeries)
  // Estas listas solo se derivan del catálogo público devuelto en esta petición;
  // nunca incluyen historial, geolocalización ni personalización del visitante.
  const initialRecent = initialSeries.filter(item => item?.slug && item?.title).slice(0, 6)
  const initialPopular = selectInitialPopular(initialSeries)
  const firstCover = getFirstCover(initialSeries)

  return (
    <>
      {/* Preload del cover hero para mejorar LCP */}
      {firstCover && (
        <link rel="preload" as="image" href={getHeroPreloadUrl(firstCover)} fetchPriority="high" />
      )}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(generateHomePageJsonLd()) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(generateFAQJsonLdForHome()) }}
      />
      <HomeClient initialSeries={initialSeries} initialRecent={initialRecent} initialPopular={initialPopular} />
    </>
  )
}
