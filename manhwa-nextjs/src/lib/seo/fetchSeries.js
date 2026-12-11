import { SERVER_API_BASE, SITE_URL } from '@/config'
import { fetchInternalJson } from './serverFetch'
import { currentVisitorApiHeaders } from '@/lib/visitorApiHeaders'
import { createSitemapCache } from './sitemapCache.mjs'


/** Headers comunes para todos los fetches SSR internos */
const sseHeaders = () => ({
  'Accept': 'application/json',
  'Origin': SITE_URL,
})

export async function fetchSeriesForSEO(slug) {
  // PostgreSQL conserva la metadata editorial, pero Spaces es la única fuente
  // de verdad para disponibilidad y cantidad de capítulos. No dejes que un
  // fallo transitorio de uno de los backends rompa el lector, especialmente
  // cuando el navegador está abriendo una copia descargada sin conexión.
  const [databaseResult, spacesResult] = await Promise.allSettled([
    fetchInternalJson(`/series/${slug}`, { revalidate: 1800, allowNotFound: true }),
    fetchInternalJson(`/spaces/manhwas/${slug}`, { revalidate: 1800, allowNotFound: true }),
  ])

  const databasePayload = databaseResult.status === 'fulfilled' ? databaseResult.value : null
  const spacesPayload = spacesResult.status === 'fulfilled' ? spacesResult.value : null
  const databaseSeries = databasePayload?.data?.series || databasePayload?.data || databasePayload || null
  const spacesSeries = spacesPayload?.data || spacesPayload || null

  // Ambos 404 siguen representando un slug inexistente. Si fallan por red o
  // 5xx, devolver null permite que el cliente use la descarga local.
  if (!databaseSeries && !spacesSeries) {
    if (databaseResult.status === 'rejected' || spacesResult.status === 'rejected') {
      console.warn(`[SEO] No se pudo cargar la serie "${slug}"; se continúa sin metadata remota.`)
    }
    return null
  }

    const chapters = Array.isArray(spacesSeries?.chapters)
      ? spacesSeries.chapters
      : []

    const series = {
      ...(databaseSeries || {}),
      ...(spacesSeries || {}),
      chapters,
      chapterCount: chapters.length,
      latestChapters: chapters.slice(0, 5),
    }

    if (series.stats && typeof series.stats === 'object') {
      series.stats = { ...series.stats, chapterCount: chapters.length }
    }

    // Normalizar flags al nivel superior para compatibilidad
    if (series.flags && typeof series.flags === 'object') {
      for (const [key, value] of Object.entries(series.flags)) {
        if (series[key] === undefined) {
          series[key] = value
        }
      }
    }

  return series
}

/**
 * Obtener rating específico de un capítulo para JSON-LD
 * Retorna { rating, ratingCount } o null si no hay datos
 */
export async function fetchChapterRatingForSEO(slug, chapterNum) {
  try {
    const url = `${SERVER_API_BASE}/chapters/${slug}/${chapterNum}/rating`
    const res = await fetch(url, {
      next: { revalidate: 600 },
      headers: { ...sseHeaders(), ...await currentVisitorApiHeaders() },
    })

    if (!res.ok) return null
    const result = await res.json()
    if (result.success && result.data?.rating && result.data?.ratingCount > 0) {
      return {
        rating: parseFloat(result.data.rating),
        ratingCount: parseInt(result.data.ratingCount, 10),
      }
    }
    return null
  } catch {
    return null
  }
}

const loadSeriesForSitemap = async () => {
  try {
    const url = `${SERVER_API_BASE}/spaces/manhwas`
    const res = await fetch(url, {
      signal: AbortSignal.timeout(10_000),
      headers: sseHeaders(),
    })

    if (!res.ok) {
      throw new Error(`API responded ${res.status}`)
    }

    const result = await res.json()
    const series = result.data?.series || result.series || result.data || []
    const sitemapSeries = Array.isArray(series) ? series.filter(s => s.slug) : []
    if (sitemapSeries.length === 0) {
      throw new Error('API returned no series for sitemap')
    }
    return sitemapSeries
  } catch (error) {
    console.error('[SITEMAP] Error en fetchAllSeriesForSitemap:', error.message)
    throw error
  }
}

export const fetchAllSeriesForSitemap = createSitemapCache(loadSeriesForSitemap)
