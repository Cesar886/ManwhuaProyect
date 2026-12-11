import { SITE_URL } from '@/config'
import { fetchAllSeriesForSitemap } from '@/lib/seo/fetchSeries'
import { getAllPosts } from '@/lib/blog/posts'
import { buildUrlset, urlEntry, urlEntryWithAlternates, xmlResponse, xmlServiceUnavailable } from '@/lib/seo/xml'
import { collectionApi } from '@/lib/collections/server'
import {
  filterAvailableSeries,
  getSeriesLanguages,
  DEFAULT_LANG,
} from '@/utils/adultContent'

export const revalidate = 3600 // 1 hora — la lista de series cambia poco frecuentemente
export const dynamic = 'force-dynamic'

// ──────────────────────────────────────────────────────────────────
// Páginas estáticas públicas con equivalente en ambos idiomas
// (emiten hreflang alternates entre sí)
// ──────────────────────────────────────────────────────────────────
const BILINGUAL_STATIC_PAGES = [
  { es: '/',           en: '/en',     priority: '1.0', freq: 'daily'   },
  { es: '/biblioteca', en: '/en/library', priority: '0.8', freq: 'daily' },
  // Legales: lastmod fijo — no cambian con frecuencia
  { es: '/acerca-de',               en: '/en/about',            priority: '0.4', freq: 'monthly', lastmod: '2025-01-01' },
  { es: '/dmca',                    en: '/en/dmca',             priority: '0.3', freq: 'yearly',  lastmod: '2025-01-01' },
  { es: '/terminos-de-servicio',    en: '/en/terms-of-service', priority: '0.3', freq: 'yearly',  lastmod: '2025-01-01' },
  { es: '/politica-de-privacidad',  en: '/en/privacy-policy',   priority: '0.3', freq: 'yearly',  lastmod: '2025-01-01' },
  { es: '/aviso-legal',             en: '/en/legal-notice',     priority: '0.3', freq: 'yearly',  lastmod: '2025-01-01' },
]

// Páginas solo en ES (sin equivalente EN en el repo actual)
const ES_ONLY_PAGES = [
  { path: '/ranking/series',      priority: '0.8', freq: 'daily'  },
  { path: '/buscar',              priority: '0.5', freq: 'weekly' },
  { path: '/blog',                priority: '0.6', freq: 'weekly' },
  { path: '/blog/autor/redaccion', priority: '0.4', freq: 'monthly', lastmod: '2026-06-12' },
]

// Géneros con página dedicada (src/app/(es)/genero/[genre]/page.jsx)
const GENRE_SLUGS = [
  'accion', 'romance', 'fantasia', 'drama', 'comedia', 'escolar',
  'artes-marciales', 'terror', 'ciencia-ficcion', 'aventura',
  'supernatural', 'misterio', 'historico', 'venganza', 'isekai', 'sistema',
]

function bilingualAlternates(esPath, enPath) {
  return [
    { hreflang: 'es',        href: `${SITE_URL}${esPath}` },
    { hreflang: 'en',        href: `${SITE_URL}${enPath}` },
    { hreflang: 'x-default', href: `${SITE_URL}${esPath}` },
  ]
}

function seriesAlternates(slug, languages) {
  const alt = []
  if (languages.includes('es')) {
    alt.push({ hreflang: 'es', href: `${SITE_URL}/manhwa/${slug}` })
  }
  if (languages.includes('en')) {
    alt.push({ hreflang: 'en', href: `${SITE_URL}/en/manhwa/${slug}` })
  }
  if (alt.length > 0) {
    const def = alt.find(a => a.hreflang === 'es') || alt[0]
    alt.push({ hreflang: 'x-default', href: def.href })
  }
  return alt
}

export async function GET() {
  let allSeries
  try {
    allSeries = filterAvailableSeries(await fetchAllSeriesForSitemap())
    if (allSeries.length === 0) {
      return xmlServiceUnavailable('Series sitemap data temporarily unavailable')
    }
  } catch {
    return xmlServiceUnavailable('Series sitemap data temporarily unavailable')
  }
  const urls = []

  // 1) Páginas bilingües (con hreflang)
  for (const p of BILINGUAL_STATIC_PAGES) {
    const lm = p.lastmod || null
    const alt = bilingualAlternates(p.es, p.en)
    urls.push(urlEntryWithAlternates(`${SITE_URL}${p.es}`, lm, p.freq, p.priority, alt))
    urls.push(urlEntryWithAlternates(`${SITE_URL}${p.en}`, lm, p.freq, p.priority, alt))
  }

  // 2) Páginas solo ES
  for (const p of ES_ONLY_PAGES) {
    urls.push(urlEntry(`${SITE_URL}${p.path}`, p.lastmod || null, p.freq, p.priority))
  }

  // Documentos públicos para agentes de IA; ambos se sirven desde /public.
  urls.push(urlEntry(`${SITE_URL}/llms.txt`, null, 'monthly', '0.3'))
  urls.push(urlEntry(`${SITE_URL}/llms-full.txt`, null, 'monthly', '0.3'))

  // 3) Páginas de género (solo existen en ES actualmente)
  for (const slug of GENRE_SLUGS) {
    urls.push(urlEntry(`${SITE_URL}/genero/${slug}`, null, 'weekly', '0.6'))
  }

  // 4) Posts del blog
  for (const post of getAllPosts()) {
    const lastmod = post.updatedAt || post.publishedAt
    urls.push(urlEntry(`${SITE_URL}/blog/${post.slug}`, lastmod, 'monthly', '0.6'))
  }

  // 5) Series — una entrada por idioma, con alternates que apuntan entre sí
  for (const s of allSeries) {
    if (!s?.slug) continue
    const sourceLastmod = s.lastUpdated || s.updatedAt || s.updated_at
    const parsedLastmod = sourceLastmod ? new Date(sourceLastmod) : null
    const lastmod = parsedLastmod && !Number.isNaN(parsedLastmod.valueOf())
      ? parsedLastmod.toISOString()
      : null

    const langs = getSeriesLanguages(s)
    const effectiveLangs = langs.length > 0 ? langs : [DEFAULT_LANG]
    const alt = seriesAlternates(s.slug, effectiveLangs)

    if (effectiveLangs.includes('es')) {
      urls.push(urlEntryWithAlternates(
        `${SITE_URL}/manhwa/${s.slug}`, lastmod, 'daily', '0.9', alt,
      ))
    }
    if (effectiveLangs.includes('en')) {
      urls.push(urlEntryWithAlternates(
        `${SITE_URL}/en/manhwa/${s.slug}`, lastmod, 'daily', '0.9', alt,
      ))
    }
  }

  // Colecciones con al menos MIN_INDEXABLE_COLLECTION_TITLES títulos visibles.
  for (let page = 1; ; page++) {
    const data = await collectionApi(`collections/indexable?page=${page}`)
    if (!data) return xmlServiceUnavailable('Collection sitemap data temporarily unavailable')
    for (const c of data.collections) {
      const esPath = c.type === 'favorites'
        ? `/u/${encodeURIComponent(c.username)}/favoritos`
        : `/coleccion/${c.publicId}-${c.slug}`
      const enPath = c.type === 'favorites'
        ? `/en/u/${encodeURIComponent(c.username)}/favorites`
        : `/en/collection/${c.publicId}-${c.slug}`
      const alt = bilingualAlternates(esPath, enPath)
      const parsedLastmod = c.updatedAt ? new Date(c.updatedAt) : null
      const lastmod = parsedLastmod && !Number.isNaN(parsedLastmod.valueOf())
        ? parsedLastmod.toISOString()
        : null
      urls.push(urlEntryWithAlternates(`${SITE_URL}${esPath}`, lastmod, 'weekly', '0.5', alt))
      urls.push(urlEntryWithAlternates(`${SITE_URL}${enPath}`, lastmod, 'weekly', '0.5', alt))
    }
    if (!data.hasMore) break
  }

  return xmlResponse(buildUrlset(urls, { withXhtml: true }))
}
