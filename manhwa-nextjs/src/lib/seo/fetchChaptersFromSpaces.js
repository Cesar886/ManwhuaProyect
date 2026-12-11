import { SERVER_API_BASE, SITE_URL } from '@/config'
import { isAdultSeries, getSeriesLanguages, DEFAULT_LANG } from '@/utils/adultContent'
import { createSitemapCache } from './sitemapCache.mjs'


// Series actualizadas en los últimos 14 días se consideran "recientes"
const RECENT_DAYS = 14

const loadChapters = async () => {
  try {
    const url = `${SERVER_API_BASE}/spaces/manhwas`
    const res = await fetch(url, {
      signal: AbortSignal.timeout(10_000),
      headers: {
        'Accept': 'application/json',
        'Origin': SITE_URL,
      },
    })

    if (!res.ok) {
      console.error('[SITEMAP] Error obteniendo series desde Spaces:', res.status)
      throw new Error(`API responded ${res.status}`)
    }

    const result = await res.json()
    const series = result.data?.series || result.series || []

    if (!Array.isArray(series) || series.length === 0) {
      throw new Error('API returned no chapters for sitemap')
    }

    const recentCutoff = Date.now() - RECENT_DAYS * 24 * 60 * 60 * 1000

    // Ordenar series por fecha de actualización DESC:
    // así los capítulos nuevos quedan en la página 1 del sitemap
    const sorted = [...series]
      .filter(s => s.slug && (s.chapterCount || 0) > 0 && !isAdultSeries(s))
      .sort((a, b) => {
        const aTime = new Date(a.lastUpdated || a.updatedAt || a.updated_at || 0).getTime()
        const bTime = new Date(b.lastUpdated || b.updatedAt || b.updated_at || 0).getTime()
        return bTime - aTime
      })

    const allChapters = []

    for (const serie of sorted) {
      const count = serie.chapterCount
      const lastMod = serie.lastUpdated || serie.updatedAt || serie.updated_at || null
      const isRecentSeries = new Date(lastMod || 0).getTime() >= recentCutoff
      // Idiomas disponibles de la serie. Legacy sin `language` → [DEFAULT_LANG]
      // para no perder URLs del sitemap.
      const langs = getSeriesLanguages(serie)
      const seriesLangs = langs.length > 0 ? langs : [DEFAULT_LANG]

      // Capítulos en orden DESC dentro de cada serie (el más nuevo primero)
      for (let n = count; n >= 1; n--) {
        allChapters.push({
          seriesSlug: serie.slug,
          chapterNumber: n,
          lastModified: lastMod,
          // El último capítulo de una serie actualizada recientemente es "nuevo"
          isLatest: isRecentSeries && n === count,
          // Todos los capítulos de una serie activa reciben prioridad intermedia
          isRecent: isRecentSeries,
          // Idiomas en los que la serie debe aparecer en el sitemap
          languages: seriesLangs,
        })
      }
    }

    console.log(`[SITEMAP] ${sorted.length} series → ${allChapters.length} capítulos`)
    if (allChapters.length === 0) {
      throw new Error('API returned no chapters for sitemap')
    }
    return { available: true, totalChapters: allChapters.length, allChapters }
  } catch (error) {
    console.error('[SITEMAP] Error en fetchAllChaptersFromSpaces:', error.message)
    throw error
  }
}

const getCachedChapters = createSitemapCache(loadChapters)

export async function fetchAllChaptersFromSpaces() {
  try {
    return await getCachedChapters()
  } catch {
    return { available: false, totalChapters: 0, allChapters: [] }
  }
}
