'use client'

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  IconClock,
  IconTrendingUp,
  IconRefresh,
} from '@tabler/icons-react';
import { PremiumSkeletonGrid } from '@/components/PremiumSkeleton';
import ManhwaCover from '@/components/ManhwaCover';
import styles from './Home.module.css';
import { getCoverUrls, normalizeImageUrl } from '@/utils/imageUtils';
import { endpoint } from '@/config';
import Header from '@/components/Header';
import { getImageAlt, getAnchorText } from '@/lib/seo/constants';
import { slugifyQuery, getSearchHistory, historyNamespace } from '@/utils/iaSearchHistory';
import { filterAvailableSeries, filterAvailableSeriesForLang, filterByLanguage } from '@/utils/adultContent';
import { useAuth } from '@/contexts/AuthContext';
import { getRecentProgress } from '@/api/progress';
import { getLastViewedSeries } from '@/utils/lastViewed';
import { useLang } from '@/hooks/useLang';
import { buildCatalogFallback, buildReadingRows, selectValidRows } from '@/lib/homeRowValidation.mjs';
import { readHomeRows, writeHomeRows, readPublicHomeRows, writePublicHomeRows } from '@/lib/homeStorage.mjs';
import { getLocalizedPath } from '@/utils/i18nRoutes';
import { getFirstReadableChapterPath } from '@/lib/home/chapterLink.mjs';
import HomeAd from './HomeAd';
import { ownerAnnouncements } from './ownerAnnouncements';

// Portadas verificadas para registros locales que no tienen URL en ninguna
// columna ni en las recomendaciones cargadas por la home.
const HOME_COVER_FALLBACKS = {
  'academia-privada-laprossa-spin-off-de-el-hijo-menor-del-maestro-de-la-espada': 'https://media.imagesolymp.xyz/comics/covers/1039/Academia-privada-laprossa-xl.webp',
  'anillo-maligno': 'https://media.imagesolymp.xyz/comics/covers/1359/anillo-maligno-xdzkwa6j-xl.webp',
}
const HOME_CAROUSEL_FEEDBACK_KEY = 'home_carousel_feedback_v1'
const NO_CLICK_PENALTY_MIN_VIEWS = 3
const PERSONALIZED_ALGO_NAME = 'home_personalized_carousel_v2'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const isUuid = (value) => UUID_RE.test(String(value || '').trim())

const TRACK_RECO_IMPRESSION_URL = endpoint('track', 'recommendation-impression')
const TRACK_RECO_CLICK_URL = endpoint('track', 'recommendation-click')
const TRACK_RECO_FEEDBACK_URL = endpoint('track', 'recommendation-feedback-summary')

function readCarouselFeedbackMap() {
  if (typeof window === 'undefined') return {}

  try {
    const raw = window.localStorage.getItem(HOME_CAROUSEL_FEEDBACK_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeCarouselFeedbackMap(map) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(HOME_CAROUSEL_FEEDBACK_KEY, JSON.stringify(map || {}))
  } catch {
    // ignorar errores de storage para no romper render
  }
}

function carouselFeedbackKey(query) {
  const normalized = String(query || '').trim().toLowerCase()
  if (!normalized) return ''
  return slugifyQuery(normalized)
}

function getOptimizedHeroImage(url, width) {
  if (!url) return ''
  if (process.env.NODE_ENV === 'development') return url

  try {
    const imageUrl = new URL(url)
    if (imageUrl.hostname !== 'oni.ntr-files.online') return url

    return `/_next/image?url=${encodeURIComponent(url)}&w=${width}&q=55`
  } catch {
    return url
  }
}

function getSeriesSynopsis(series, lang = 'es') {
  if (!series) return ''

  const language = lang === 'en' ? 'en' : 'es'
  const candidates = [
    series[`synopsis_${language}`], series[`synopsis${language.toUpperCase()}`], series[`synopsis${language[0].toUpperCase()}${language.slice(1)}`],
    series[`description_${language}`], series[`description${language.toUpperCase()}`], series[`description${language[0].toUpperCase()}${language.slice(1)}`],
    series.synopsis, series.sinopsis, series.description, series.descripcion,
    series.shortSynopsis, series.short_synopsis, series.shortDescription, series.short_description,
    series.metaDescription, series.meta_description, series.summary, series.overview,
  ]

  for (const candidate of candidates) {
    const value = typeof candidate === 'string'
      ? candidate
      : candidate && typeof candidate === 'object'
        ? candidate[language] || candidate.es || candidate.en || ''
        : ''
    const text = String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
    if (text) return text.slice(0, 420)
  }

  return ''
}

function updateCarouselFeedback(query, updater) {
  const key = carouselFeedbackKey(query)
  if (!key) return null

  const map = readCarouselFeedbackMap()
  const current = map[key] || { views: 0, clicks: 0, lastViewAt: 0, lastClickAt: 0 }
  map[key] = updater(current)
  writeCarouselFeedbackMap(map)
  return map[key]
}

function getPenaltyFactorByFeedback(query, persistentFeedback = null) {
  const key = carouselFeedbackKey(query)
  if (!key) return 1

  const map = readCarouselFeedbackMap()
  const localStats = map[key] || { views: 0, clicks: 0 }

  const persistent = (persistentFeedback && typeof persistentFeedback === 'object')
    ? (persistentFeedback[String(query || '').trim().toLowerCase()] || null)
    : null

  const persistentViews = Math.max(0, Number(persistent?.impressions) || 0)
  const persistentClicks = Math.max(0, Number(persistent?.clicks) || 0)

  const stats = {
    views: Math.max(0, Number(localStats.views) || 0) + persistentViews,
    clicks: Math.max(0, Number(localStats.clicks) || 0) + persistentClicks,
    noClickLast3: Math.max(0, Number(persistent?.noClickLast3) || 0),
    recentSample: Math.max(0, Number(persistent?.recentSample) || 0),
  }

  const views = Math.max(0, Number(stats.views) || 0)
  const clicks = Math.max(0, Number(stats.clicks) || 0)

  if (stats.recentSample >= 3 && stats.noClickLast3 >= 3) return 0.15

  if (views >= NO_CLICK_PENALTY_MIN_VIEWS && clicks === 0) return 0.2

  if (views >= NO_CLICK_PENALTY_MIN_VIEWS) {
    const ctr = clicks / Math.max(1, views)
    if (ctr < 0.08) return 0.55
    if (ctr < 0.15) return 0.75
  }

  return 1
}

function rankRowsWithFeedback(rows, persistentFeedback = null) {
  if (!Array.isArray(rows)) return []

  return rows
    .map((row, idx) => {
      const baseScore = Number(row?.rowScore) || (rows.length - idx)
      const penalty = getPenaltyFactorByFeedback(row?.query, persistentFeedback)
      return {
        ...row,
        _baseScore: baseScore,
        _penalty: penalty,
        _adjustedScore: Number((baseScore * penalty).toFixed(4)),
      }
    })
    .sort((a, b) => b._adjustedScore - a._adjustedScore)
}

function trackCarouselClickEvent({ query, seriesSlug, seriesTitle, position }) {
  const payload = {
    event_name: 'click_on_carousel_item',
    carousel_query: String(query || ''),
    series_slug: String(seriesSlug || ''),
    series_title: String(seriesTitle || ''),
    position: Number(position) || 0,
    timestamp: new Date().toISOString(),
  }

  if (typeof window !== 'undefined') {
    try {
      if (typeof window.gtag === 'function') {
        window.gtag('event', 'click_on_carousel_item', {
          carousel_query: payload.carousel_query,
          series_slug: payload.series_slug,
          position: payload.position,
        })
      }

      window.dispatchEvent(new CustomEvent('click_on_carousel_item', { detail: payload }))
    } catch {
      // No-op
    }
  }

}

async function fetchPersistentFeedbackByQuery(queries = []) {
  const normalizedQueries = Array.from(new Set(
    (Array.isArray(queries) ? queries : [])
      .map((q) => String(q || '').trim().toLowerCase())
      .filter(Boolean)
  )).slice(0, 30)

  if (normalizedQueries.length === 0) return {}

  try {
    const url = `${TRACK_RECO_FEEDBACK_URL}?queries=${encodeURIComponent(normalizedQueries.join(','))}`
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers: { 'Accept': 'application/json' },
    })

    if (!res.ok) return {}
    const json = await res.json().catch(() => ({}))
    return json?.success && json?.feedback && typeof json.feedback === 'object' ? json.feedback : {}
  } catch {
    return {}
  }
}

function sendPersistentRecommendationImpression({ impressionId, seriesId, query, rowType, rowScore, position }) {
  if (!isUuid(seriesId) || !isUuid(impressionId)) return

  const payload = {
    recommendation_impression_id: impressionId,
    recommended_series_id: seriesId,
    algoritmo_origen: PERSONALIZED_ALGO_NAME,
    banner_position: Number(position) || 1,
    mostrado_en: new Date().toISOString(),
    recommendation_context: {
      carousel_query: String(query || '').trim().toLowerCase(),
      carousel_type: String(rowType || 'personalized').trim(),
      row_score: Number(rowScore) || 0,
    },
  }

  fetch(TRACK_RECO_IMPRESSION_URL, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => {})
}

function sendPersistentRecommendationClick({ impressionId, seriesId }) {
  if (!isUuid(seriesId) || !isUuid(impressionId)) return

  const payload = {
    recommendation_impression_id: impressionId,
    recommended_series_id: seriesId,
    algoritmo_origen: PERSONALIZED_ALGO_NAME,
    clicked_at: new Date().toISOString(),
  }

  fetch(TRACK_RECO_CLICK_URL, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => {})
}

// ============================================================================
// RATING HELPERS
// Distintos endpoints devuelven el rating bajo nombres distintos (rating,
// ratingAverage, rating_average, score…) y a veces dentro de `series`.
// Este helper acepta cualquiera de ellos y devuelve un string listo para
// mostrar, o null si no hay rating útil (< 0.1 → se considera "sin votos").
// ============================================================================
function getSeriesRating(item) {
  if (!item || typeof item !== 'object') return null
  const candidates = [
    item.rating,
    item.ratingAverage,
    item.rating_average,
    item.score,
    item.series?.rating,
    item.series?.ratingAverage,
    item.series?.rating_average,
  ]
  for (const c of candidates) {
    const n = Number(c)
    if (Number.isFinite(n) && n >= 0.1) {
      // Normaliza a escala 5: si viene en 10, lo convertimos a /5.
      const normalized = n > 5 ? n / 2 : n
      const clamped = Math.min(5, Math.max(0, normalized))
      return clamped.toFixed(1)
    }
  }
  return null
}

function RatingBadge({ value, className }) {
  if (!value) return null
  return (
    <span className={className} aria-label={`Rating ${value} de 5`}>
      <svg
        viewBox="0 0 24 24"
        width="10"
        height="10"
        fill="currentColor"
        aria-hidden="true"
      >
        <path d="M12 2l2.9 6.9L22 10l-5.5 4.8L18.2 22 12 18.3 5.8 22l1.7-7.2L2 10l7.1-1.1L12 2z" />
      </svg>
      {value}
    </span>
  )
}

// ============================================================================
// COMPONENTE CLIENTE - Recibe datos iniciales del Server Component (SSR)
// Si no hay datos iniciales, los carga client-side como fallback
// ============================================================================

function InitialSeriesLinks({ title, series, className }) {
  if (!Array.isArray(series) || series.length === 0) return null
  return (
    <section className={className} aria-label={title}>
      <h2 className={styles.initialSectionTitle}>{title}</h2>
      <div className={styles.initialSeriesLinks}>
        {series.map(item => (
          <Link key={item.slug} href={`/manhwa/${item.slug}`} className={styles.initialSeriesLink}>
            {item.title}
          </Link>
        ))}
      </div>
    </section>
  )
}

export default function HomeClient({ initialSeries = [], initialRecent = [], initialPopular = [], lang: propLang }) {
  const { lang: detectedLang, t } = useLang();
  const lang = propLang || detectedLang;
  const homeSeoTitle = lang === 'en' ? t.home.h1 : 'Manhwa Imperial: manhwa web en español'
  const homeSeoIntro = lang === 'en'
    ? 'Explore the catalog by title, genre, popular picks and recent updates.'
    : 'Manhwa Imperial reúne series de manhwa para explorar en español. Busca un título, recorre el catálogo por género y descubre las lecturas populares o las actualizaciones recientes. En la ficha de cada serie puedes consultar su sinopsis y los capítulos disponibles.'
  const activeOwnerAnnouncements = ownerAnnouncements.filter((announcement) =>
    !announcement.expiresAt || Date.now() <= new Date(announcement.expiresAt).getTime()
  )
  const { user, loading: authLoading, authStatus } = useAuth()
  const canTrackRecommendations = authStatus === 'authenticated' && Boolean(user?.id)
  const homeScope = authLoading ? '' : `${user?.id ? `user:${user.id}` : 'guest'}:${lang}`
  
  const [series, setSeries] = useState(initialSeries)
  const availableSeries = useMemo(() => filterAvailableSeries(series), [series])
  const heroCandidateSeries = useMemo(
    () => availableSeries.filter((item) => item?.slug && item?.title),
    [availableSeries],
  )
  const surpriseCandidateSeries = useMemo(
    () => availableSeries.filter((item) => item?.slug),
    [availableSeries],
  )
  const [loading, setLoading] = useState(initialSeries.length === 0)
  const [error, setError] = useState(null)
  const [isFromCache, setIsFromCache] = useState(false)
  const [popularState, setPopularState] = useState({ scope: '', rows: [] })
  const popularCategories = useMemo(
    () => popularState.scope === homeScope ? popularState.rows : [],
    [popularState, homeScope],
  )
  const [popularLoading, setPopularLoading] = useState(true)
  const [recentReads, setRecentReads] = useState([])
  const [recentLoading, setRecentLoading] = useState(true)
  const [smartRecommendationState, setSmartRecommendation] = useState({
    loading: false,
    sourceTitle: '',
    sourceSlug: '',
    aiQuery: '',
    sourceMode: 'daily',
    items: [],
  })
  const [personalizedState, setPersonalizedState] = useState({ scope: '', rows: [] })
  const [personalizedLoading, setPersonalizedLoading] = useState(true)
  const [persistentFeedbackByQuery, setPersistentFeedbackByQuery] = useState({})
  const [top10, setTop10] = useState({ loading: true, country: null, series: [] })
  const [heroIndex, setHeroIndex] = useState(0)
  const [heroDir, setHeroDir] = useState(1)
  const smartRecommendation = smartRecommendationState.scope === homeScope
    ? smartRecommendationState
    : { loading: false, sourceTitle: '', sourceSlug: '', aiQuery: '', sourceMode: 'daily', items: [] }
  const personalizedRows = useMemo(
    () => personalizedState.scope === homeScope ? personalizedState.rows : [],
    [personalizedState, homeScope],
  )
  // Las recomendaciones a veces traen una portada para una serie que el
  // catálogo inicial y el Top 10 recibieron sin ninguna URL.
  const homeCoversBySlug = useMemo(() => {
    const covers = new Map()
    const add = (item) => {
      if (!item?.slug) return
      const urls = getCoverUrls(item)
      if (urls.length === 0) return
      const slug = String(item.slug)
      covers.set(slug, [...new Set([...(covers.get(slug) || []), ...urls])])
    }
    popularCategories.forEach((row) => (row.series || []).forEach(add))
    personalizedRows.forEach((row) => (row.series || []).forEach(add))
    smartRecommendation.items.forEach(add)
    Object.entries(HOME_COVER_FALLBACKS).forEach(([slug, url]) => {
      covers.set(slug, [...new Set([...(covers.get(slug) || []), url])])
    })
    return covers
  }, [popularCategories, personalizedRows, smartRecommendation.items])
  const seenCarouselImpressionsRef = useRef(new Set())
  const seenCarouselItemImpressionsRef = useRef(new Set())
  const impressionIdByItemRef = useRef({})
  const lastPersonalizedRequestRef = useRef('')

  // Solo carga client-side si el server no pudo proveer datos (fallback)
  useEffect(() => {
    if (initialSeries.length > 0) return

    let cancelled = false
    const load = async () => {
      try {
        const url = endpoint('spaces', 'manhwas')
        const res = await fetch(url, {
          credentials: 'include',
          headers: {
            'Accept': 'application/json',
            'Cache-Control': 'max-age=300',
          },
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const result = await res.json()
        const rawData = result.data?.series || result.series || []
        // Filtrar por disponibilidad + por idioma según URL (/en → 'en', / → 'es')
        const data = filterAvailableSeriesForLang(rawData, lang)
        if (!cancelled) {
          // Preservar covers de initialSeries si el fetch no los trae
          const initMap = new Map(initialSeries.map(s => [s.slug, s]))
          const merged = data.map(s => {
            const init = initMap.get(s.slug)
            if (!init) return s
            return {
              ...s,
              cover:         s.cover         || init.cover,
              coverUrl:      s.coverUrl      || init.coverUrl,
              cover_url:     s.cover_url     || init.cover_url,
              coverUrlWeb:   s.coverUrlWeb   || init.coverUrlWeb,
              cover_url_web: s.cover_url_web || init.cover_url_web,
              coverUrlTmo: s.coverUrlTmo || init.coverUrlTmo,
              cover_url_tmo: s.cover_url_tmo || init.cover_url_tmo,
              coverUrlOni: s.coverUrlOni || init.coverUrlOni,
              cover_url_oni: s.cover_url_oni || init.cover_url_oni,
            }
          })
          setSeries(merged)
          setError(null)
        }
      } catch (err) {
        if (!cancelled) setError(err.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => { cancelled = true }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Leer filas públicas ya validadas por la API contra PostgreSQL.
  useEffect(() => {
    let cancelled = false
    const loadPopular = async () => {
      if (!homeScope) return
      const saved = readPublicHomeRows(window.localStorage, homeScope, lang)
      if (saved.length) setPopularState({ scope: homeScope, rows: saved })
      try {
        setPopularLoading(true)
        const res = await fetch(`/api/popular-home?lang=${lang}`, {
          headers: { 'Accept': 'application/json', 'X-Lang': lang },
          cache: 'no-store',
        })
        if (!res.ok || cancelled) return
        let data
        try {
          const json = await res.json()
          data = json?.data
          if (!cancelled && Array.isArray(data)) {
            const rows = selectValidRows(data, lang, 10)
            const complete = Boolean(json?.complete && rows.length === 10
              && rows.filter((row) => row.type === 'popular').length === 5
              && rows.filter((row) => row.type === 'similar').length === 5)
            if (complete) {
              writePublicHomeRows(window.localStorage, homeScope, lang, rows)
              setPopularState({ scope: homeScope, rows })
            } else if (!saved.length) {
              setPopularState({ scope: homeScope, rows })
            }
          }
        } catch { return }
      } catch {
        // Un fallo transitorio conserva la última respuesta completa del ámbito actual.
      } finally {
        if (!cancelled) setPopularLoading(false)
      }
    }
    loadPopular()
    return () => { cancelled = true }
  }, [lang, homeScope])

  useEffect(() => {
    let cancelled = false

    if (!user) {
      setRecentReads([])
      setRecentLoading(false)
      return undefined
    }

    const loadRecentReads = async () => {
      setRecentLoading(true)

      try {
        const recent = await getRecentProgress(6)
        const recentList = Array.isArray(recent) ? recent : []

        if (!cancelled) {
          setRecentReads(recentList)
        }
      } catch {
        if (!cancelled) {
          setRecentReads([])
        }
      } finally {
        if (!cancelled) setRecentLoading(false)
      }
    }

    loadRecentReads()

    return () => { cancelled = true }
  }, [user, user?.id])

  // Una fila de respaldo del catálogo: disponible sin historial, IA ni cuota diaria.
  useEffect(() => {
    if (!homeScope || (user && recentLoading)) return
    const catalog = filterAvailableSeriesForLang(availableSeries, lang)
    const recentSlug = user ? String(recentReads[0]?.series?.slug || recentReads[0]?.slug || '') : ''
    const viewedSlug = !user ? String(getLastViewedSeries()?.slug || '') : ''
    const source = catalog.find((item) => item.slug === (recentSlug || viewedSlug))
    const genreNames = (item) => new Set((Array.isArray(item?.genres) ? item.genres : [])
      .map((genre) => String(typeof genre === 'string' ? genre : genre?.name || '').trim().toLowerCase())
      .filter(Boolean))
    const sourceGenres = genreNames(source)
    const related = sourceGenres.size >= 2 ? catalog
      .filter((item) => item.slug !== source.slug
        && [...genreNames(item)].filter((genre) => sourceGenres.has(genre)).length >= 2)
      .sort((a, b) => {
        const overlap = (item) => [...genreNames(item)].filter((genre) => sourceGenres.has(genre)).length
        return overlap(b) - overlap(a) || Number(b.chapterCount || 0) - Number(a.chapterCount || 0)
      }).slice(0, 8) : []
    const isRelated = related.length >= 3
    const items = isRelated ? related : []
    setSmartRecommendation({
      scope: homeScope,
      loading: false,
      sourceTitle: isRelated ? source.title : '',
      sourceSlug: isRelated ? source.slug : '',
      aiQuery: '',
      sourceMode: isRelated ? 'history' : '',
      items: items.length >= 3 ? items : [],
    })
  }, [availableSeries, homeScope, lang, user, recentReads, recentLoading])

  useEffect(() => {
    let cancelled = false

    const loadPersonalizedRows = async () => {
      if (!homeScope || (user && recentLoading)) return
      const storedHistory = getSearchHistory(8, { lang, namespace: historyNamespace(user, authLoading) })
      const readingSlugs = user
        ? recentReads.map((entry) => entry?.series?.slug || entry?.slug).filter(Boolean)
        : [getLastViewedSeries()?.slug].filter(Boolean)
      const used = new Set()
      const readingRows = storedHistory.length === 0
        ? buildReadingRows(availableSeries, readingSlugs, lang, used, 2)
        : []
      const immediate = [...readingRows,
        ...buildCatalogFallback(availableSeries, lang, used, 8 - readingRows.length)]
      const historyQueries = Array.isArray(storedHistory)
        ? storedHistory
          .map((entry) => ({
            query: String(entry?.query || '').trim(),
            ts: Number(entry?.ts) || Date.now(),
          }))
          .filter((entry) => entry.query)
        : []

      const requestSignature = JSON.stringify([homeScope, historyQueries.map((entry) => entry.query), readingSlugs, canTrackRecommendations])
      if (lastPersonalizedRequestRef.current === requestSignature) {
        setPersonalizedState((previous) => previous.scope === homeScope && previous.rows.length > 0
          ? previous : { scope: homeScope, rows: immediate })
        return
      }
      lastPersonalizedRequestRef.current = requestSignature
      let saved = []
      if (historyQueries.length > 0) {
        try { saved = readHomeRows(localStorage, homeScope, lang) }
        catch { /* almacenamiento bloqueado */ }
      }
      setPersonalizedState({ scope: homeScope, rows: saved.length ? saved : immediate })
      setPersonalizedLoading(false)

      const fetchRows = async (attempt = 0) => {
        try {
          const res = await fetch(`/api/personalized-home?lang=${lang}`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'X-Lang': lang,
            },
            credentials: 'same-origin',
            cache: 'no-store',
            body: JSON.stringify({ history: historyQueries, readingSlugs, lang }),
          })
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          const json = await res.json().catch(() => ({}))
          const rows = selectValidRows(json?.data, lang, 8)
          if (cancelled || rows.length === 0) return
          const queryList = rows.map((r) => String(r?.query || '').trim().toLowerCase()).filter(Boolean)
          const feedback = canTrackRecommendations
            ? await fetchPersistentFeedbackByQuery(queryList)
            : {}
          const ranked = rankRowsWithFeedback(rows, feedback)

          if (!cancelled) {
            setPersistentFeedbackByQuery((prev) => ({ ...prev, ...feedback }))
            const hasPersonalizedRows = ranked.some((row) => row.source !== 'postgresql')
            if ((hasPersonalizedRows && ranked.length >= saved.length) || saved.length === 0) {
              setPersonalizedState({ scope: homeScope, rows: ranked })
            }
            if (hasPersonalizedRows && historyQueries.length > 0) {
              try { writeHomeRows(localStorage, homeScope, lang, ranked) }
              catch { /* cuota llena o almacenamiento bloqueado */ }
            }
          }
        } catch {
          if (attempt < 1 && !cancelled) {
            await new Promise((resolve) => setTimeout(resolve, 700))
            return fetchRows(attempt + 1)
          }
        }
      }
      await fetchRows()
      if (!cancelled) setPersonalizedLoading(false)
    }

    loadPersonalizedRows()

    return () => {
      cancelled = true
    }
  }, [lang, homeScope, user, authLoading, canTrackRecommendations, recentReads, recentLoading, availableSeries])

  // ── Top 10 por país (estilo Netflix) ────────────────────────────────
  // Robustez:
  //  - AbortController: cancela el fetch si el componente se desmonta o lang cambia.
  //  - Retry con backoff exponencial (3 intentos) para errores transitorios (5xx, red).
  //  - Dedup cliente por slug/id por si el backend devuelve duplicados.
  //  - Normaliza rank y filtra items sin slug/title (no romper el render).
  useEffect(() => {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null
    let cancelled = false
    let attempt = 0

    const isRetriableError = (err, res) => {
      if (err?.name === 'AbortError') return false
      if (!res) return true // network error
      // A 429 is an intentional quota response. Retrying it from every home
      // mount multiplies traffic while the visitor is already throttled.
      return res.status >= 500
    }

    const loadTop10 = async () => {
      const url = `${endpoint('series', 'top10-by-country')}?lang=${encodeURIComponent(lang)}`

      while (attempt < 3 && !cancelled) {
        let res = null
        try {
          setTop10((prev) => ({ ...prev, loading: prev.series.length === 0 }))
          res = await fetch(url, {
            credentials: 'include',
            signal: ctrl?.signal,
            headers: {
              'Accept': 'application/json',
              'X-Lang': lang,
            },
          })

          if (!res.ok) {
            if (!isRetriableError(null, res) || attempt >= 2) break
            attempt++
            await new Promise((r) => setTimeout(r, 400 * 2 ** attempt))
            continue
          }

          const json = await res.json().catch(() => null)
          if (cancelled) return
          if (!json?.success) {
            // Respuesta no success → no reintentar (es un 200 intencional).
            setTop10({ loading: false, country: null, series: [] })
            return
          }

          const rawItems = Array.isArray(json.data?.series) ? json.data.series : []
          const seen = new Set()
          const items = rawItems
            .filter((it) => it && it.slug && it.title)
            .filter((it) => {
              const key = String(it.id || it.slug)
              if (seen.has(key)) return false
              seen.add(key)
              return true
            })
            .slice(0, 10)
            .map((it, idx) => ({ ...it, rank: it.rank || idx + 1 }))

          setTop10({
            loading: false,
            country:
              json.data?.country
              || json.data?.countryCode
              || json.data?.country_code
              || json.data?.detectedCountry
              || null,
            series: items,
          })
          return
        } catch (err) {
          if (err?.name === 'AbortError') return
          if (!isRetriableError(err, null) || attempt >= 2) break
          attempt++
          await new Promise((r) => setTimeout(r, 400 * 2 ** attempt))
        }
      }

      // Se agotaron retries: dejar estado neutro — la UI oculta la sección.
      if (!cancelled) setTop10({ loading: false, country: null, series: [] })
    }

    loadTop10()
    return () => {
      cancelled = true
      try { ctrl?.abort() } catch { /* noop */ }
    }
  }, [lang])

  // Etiqueta amable del país ("México", "United States", etc.) vía Intl.
  const top10CountryLabel = (() => {
    const raw = String(top10.country || '').trim()

    const resolveRegionName = (value) => {
      if (!value) return null
      try {
        const regionLocale = lang === 'en' ? 'en' : 'es'
        const dn = new Intl.DisplayNames([regionLocale], { type: 'region' })
        return dn.of(value) || value
      } catch {
        return value
      }
    }

    if (raw) {
      const normalized = raw.toUpperCase()
      if (/^[A-Z]{2}$/.test(normalized)) {
        return resolveRegionName(normalized)
      }
      return raw
    }

    return null
  })()

  const top10Title = top10CountryLabel
    ? (lang === 'en'
      ? `Top 10 Manhwas in ${top10CountryLabel}`
      : `Top 10 Manhwas en ${top10CountryLabel}`)
    : (lang === 'en' ? 'Top 10 Global Manhwas' : 'Top 10 Manhwas Globales')

  useEffect(() => {
    if (!Array.isArray(personalizedRows) || personalizedRows.length === 0) return

    for (let i = 0; i < personalizedRows.length; i++) {
      const row = personalizedRows[i]
      const query = String(row?.query || '').trim()
      const key = carouselFeedbackKey(query)
      if (!key || seenCarouselImpressionsRef.current.has(key)) continue

      seenCarouselImpressionsRef.current.add(key)
      updateCarouselFeedback(query, (current) => ({
        ...current,
        views: (Number(current.views) || 0) + 1,
        lastViewAt: Date.now(),
      }))
    }
  }, [personalizedRows])

  useEffect(() => {
    if (!canTrackRecommendations || !Array.isArray(personalizedRows) || personalizedRows.length === 0) return

    for (let rowIdx = 0; rowIdx < personalizedRows.length; rowIdx++) {
      const row = personalizedRows[rowIdx]
      const rowQuery = String(row?.query || '').trim().toLowerCase()
      if (!rowQuery) continue

      const rowSeries = filterAvailableSeries(Array.isArray(row?.series) ? row.series : []).slice(0, 10)

      for (let itemIdx = 0; itemIdx < rowSeries.length; itemIdx++) {
        const item = rowSeries[itemIdx]
        const seriesId = String(item?.id || '').trim()
        if (!isUuid(seriesId)) continue

        const itemKey = `${user.id}::${carouselFeedbackKey(rowQuery)}::${seriesId}`
        if (seenCarouselItemImpressionsRef.current.has(itemKey)) continue
        seenCarouselItemImpressionsRef.current.add(itemKey)

        const impressionId = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`

        if (isUuid(impressionId)) {
          impressionIdByItemRef.current[itemKey] = impressionId
          sendPersistentRecommendationImpression({
            impressionId,
            seriesId,
            query: rowQuery,
            rowType: row?.type,
            rowScore: row?._adjustedScore || row?.rowScore,
            position: itemIdx + 1,
          })
        }
      }
    }
  }, [personalizedRows, canTrackRecommendations, user?.id])

  const handlePersonalizedItemClick = useCallback((row, item, itemIndex) => {
    const query = String(row?.query || '').trim()
    if (!query) return

    updateCarouselFeedback(query, (current) => ({
      ...current,
      clicks: (Number(current.clicks) || 0) + 1,
      lastClickAt: Date.now(),
    }))

    trackCarouselClickEvent({
      query,
      seriesSlug: item?.slug,
      seriesTitle: item?.title,
      position: itemIndex + 1,
    })

    const queryKey = carouselFeedbackKey(query.toLowerCase())
    const seriesId = String(item?.id || '').trim()
    const itemKey = `${user?.id}::${queryKey}::${seriesId}`

    let knownImpressionId = impressionIdByItemRef.current[itemKey]
    if (canTrackRecommendations && isUuid(seriesId) && !isUuid(knownImpressionId)) {
      const fallbackImpressionId = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
        ? crypto.randomUUID()
        : ''
      if (isUuid(fallbackImpressionId)) {
        knownImpressionId = fallbackImpressionId
        impressionIdByItemRef.current[itemKey] = fallbackImpressionId
        sendPersistentRecommendationImpression({
          impressionId: fallbackImpressionId,
          seriesId,
          query: query.toLowerCase(),
          rowType: row?.type,
          rowScore: row?._adjustedScore || row?.rowScore,
          position: itemIndex + 1,
        })
      }
    }

    if (canTrackRecommendations && isUuid(seriesId) && isUuid(knownImpressionId)) {
      sendPersistentRecommendationClick({
        impressionId: knownImpressionId,
        seriesId,
      })
    }

    setPersistentFeedbackByQuery((prev) => ({
      ...prev,
      [String(query || '').trim().toLowerCase()]: {
        ...(prev[String(query || '').trim().toLowerCase()] || {}),
        impressions: Number(prev[String(query || '').trim().toLowerCase()]?.impressions) || 0,
        clicks: (Number(prev[String(query || '').trim().toLowerCase()]?.clicks) || 0) + 1,
      },
    }))
  }, [canTrackRecommendations, user?.id])


  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const url = endpoint('spaces', 'manhwas?refresh=true')
      const res = await fetch(url, {
        credentials: 'include',
        headers: {
          'Cache-Control': 'no-cache',
        },
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const result = await res.json()
      setSeries(result.data?.series || result.series || [])
      setIsFromCache(false)
      setError(null)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  const router = useRouter()
  const heroTouchStartX = useRef(null)

  // Pool real de series (9) + 1 slide de Sorpréndeme al final
  const realHeroPool = heroCandidateSeries.slice(0, 9)
  const heroTotal = realHeroPool.length > 0 ? realHeroPool.length + 1 : 0
  const isSurpriseSlide = heroTotal > 0 && heroIndex === realHeroPool.length

  const heroGoTo = useCallback((idx, dir = 1) => {
    setHeroDir(dir)
    setHeroIndex(idx)
  }, [])

  const heroNext = useCallback(() => {
    if (heroTotal < 2) return
    heroGoTo((heroIndex + 1) % heroTotal, 1)
  }, [heroIndex, heroTotal, heroGoTo])

  const heroPrev = useCallback(() => {
    if (heroTotal < 2) return
    heroGoTo((heroIndex - 1 + heroTotal) % heroTotal, -1)
  }, [heroIndex, heroTotal, heroGoTo])

  const handleHeroTouchStart = useCallback((e) => {
    heroTouchStartX.current = e.touches[0].clientX
  }, [])

  const handleHeroTouchEnd = useCallback((e) => {
    if (heroTouchStartX.current === null) return
    const delta = heroTouchStartX.current - e.changedTouches[0].clientX
    heroTouchStartX.current = null
    if (Math.abs(delta) < 40) return
    if (delta > 0) heroNext(); else heroPrev()
  }, [heroNext, heroPrev])

  const handleSurprise = useCallback(() => {
    const pool = surpriseCandidateSeries
    if (pool.length === 0) return
    const pick = pool[Math.floor(Math.random() * pool.length)]
    router.push(getLocalizedPath(`/manhwa/${pick.slug}`, lang))
  }, [surpriseCandidateSeries, lang, router])

  useEffect(() => {
    if (heroTotal < 2) return
    const interval = setInterval(() => {
      setHeroDir(1)
      setHeroIndex(prev => (prev + 1) % heroTotal)
    }, 8000)
    return () => clearInterval(interval)
  }, [heroTotal])

  const heroSeries = isSurpriseSlide ? null : (realHeroPool[heroIndex] || null)
  const heroSynopsis = getSeriesSynopsis(heroSeries, lang)
  const heroCover = heroSeries
    ? normalizeImageUrl(heroSeries.cover_url || heroSeries.cover_url_web || heroSeries.cover_url_tmo || heroSeries.cover_url_oni || heroSeries.coverUrl || heroSeries.coverUrlWeb || heroSeries.coverUrlTmo || heroSeries.coverUrlOni || heroSeries.cover) || ''
    : ''
  // La portada se muestra a ~239 px en escritorio; 256 px cubre esa caja
  // sin descargar la variante de 384 px en pantallas de densidad normal.
  const heroBackgroundCover = getOptimizedHeroImage(heroCover, 828)

  const pickAiCardCover = useCallback((items = [], seed = '') => {
    const covers = (Array.isArray(items) ? items : [])
      .map((item) => normalizeImageUrl(
        item?.cover ||
        item?.coverUrl ||
        item?.cover_url ||
        item?.coverUrlWeb ||
        item?.cover_url_web ||
        ''
      ))
      .filter(Boolean)

    if (covers.length === 0) return ''

    const key = String(seed || '')
    let hash = 0
    for (let i = 0; i < key.length; i++) {
      hash = ((hash << 5) - hash + key.charCodeAt(i)) | 0
    }

    const index = Math.abs(hash) % covers.length
    return covers[index]
  }, [])

  const aiDailySeed = new Date().toISOString().slice(0, 10)

  // Mostrar skeleton mientras se cargan los datos (solo si no hubo datos SSR)
  if (loading && series.length === 0) {
    return (
      <div className={styles.pageWrapper}>
        <main className={styles.content}>
          <Header title={t.common.home} lang={lang} />
          <header className={styles.seoHeader}>
            <h1 className={styles.seoH1}>{homeSeoTitle}</h1>
            <p className={styles.seoIntro}>{homeSeoIntro}</p>
            <nav aria-label="Explorar Manhwa Imperial" className={styles.seoLinks}>
              <Link href={getLocalizedPath('/biblioteca', lang)}>{lang === 'en' ? 'Manhwa library' : 'Biblioteca de manhwas'}</Link>
              <Link href="/ranking/series">{lang === 'en' ? 'Popular manhwa' : 'Manhwas populares'}</Link>
              <Link href={getLocalizedPath('/genero/accion', lang)}>{lang === 'en' ? 'Action manhwa' : 'Manhwa de acción'}</Link>
              <Link href={getLocalizedPath('/genero/romance', lang)}>{lang === 'en' ? 'Romance manhwa' : 'Manhwa de romance'}</Link>
            </nav>
          </header>

          <section>
            <div className={styles.sectionHeader}>
              <div className={styles.sectionIcon}>
                <IconTrendingUp size={22} />
              </div>
              <h2 className={styles.sectionTitle}>{t.home.sections.popular}</h2>
            </div>
            <div className={styles.cardsRow}>
              <PremiumSkeletonGrid count={12} />
            </div>
          </section>

          <section>
            <div className={styles.sectionHeader}>
              <div className={styles.sectionIcon}>
                <IconClock size={22} />
              </div>
              <h2 className={styles.sectionTitle}>{t.home.sections.latest}</h2>
            </div>
            <div className={styles.gridReleases}>
              <PremiumSkeletonGrid count={6} />
            </div>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className={styles.pageWrapper}>
      <main className={styles.content}>
        <Header title={t.common.home} lang={lang} />

        {/* ================================================================== */}
        {/* HERO BANNER — Slides + Sorpréndeme integrado, swipe + flechas    */}
        {/* ================================================================== */}
        {heroTotal > 0 && (
          <div
            className={styles.heroBanner}
            onTouchStart={handleHeroTouchStart}
            onTouchEnd={handleHeroTouchEnd}
          >
            {/* Línea de acento animada */}
            <div className={styles.heroAccentLine} />

            {/* Fondo dinámico — cambia con la serie activa */}
            {heroCover && !isSurpriseSlide && (
              <div className={styles.heroBgLayers} aria-hidden="true">
                <div className={styles.heroBgBlur}>
                  <ManhwaCover src={heroSeries} fallbackSrc={[heroSeries.cover_url_web, heroSeries.cover_url_tmo, heroSeries.cover_url_oni, heroSeries.coverUrlWeb, heroSeries.coverUrlTmo, heroSeries.coverUrlOni, ...(homeCoversBySlug.get(String(heroSeries.slug)) || [])].map(normalizeImageUrl).filter(Boolean)} slug={heroSeries.slug} alt="" className={styles.heroBgImage} priority />
                </div>
              </div>
            )}
            {isSurpriseSlide && <div className={styles.heroBgSurprise} />}
            <div className={styles.heroDimLayer} />

            {/* Flechas de navegación */}
            {heroTotal > 1 && (
              <>
                <button className={`${styles.heroArrow} ${styles.heroArrowLeft}`} onClick={heroPrev} aria-label="Anterior">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="15 18 9 12 15 6" />
                  </svg>
                </button>
                <button className={`${styles.heroArrow} ${styles.heroArrowRight}`} onClick={heroNext} aria-label="Siguiente">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="9 6 15 12 9 18" />
                  </svg>
                </button>
              </>
            )}

            {/* Contenido animado — key cambia en cada slide → CSS @keyframes se dispara */}
            <div key={heroIndex} className={styles.heroContent} data-dir={heroDir}>

              {isSurpriseSlide ? (
                /* ── Slide de Sorpréndeme ──────────────────────────────── */
                <>
                  <div className={styles.heroInfo}>
                    <div className={styles.heroTagRow}>
                      <span className={`${styles.heroTag} ${styles.heroTagSurprise}`}>
                        <span className={styles.heroTagIcon}>🎲</span>
                        Ruleta
                      </span>
                    </div>
                    <h2 className={styles.heroTitle}>¿No sabes qué leer?</h2>
                    <p className={styles.heroSurpriseSubtitle}>El universo elige por ti — un manhwa al azar de toda la colección</p>
                    <div className={styles.heroActions}>
                      <button className={styles.heroBtn} onClick={handleSurprise}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="16 3 21 3 21 8"/>
                          <line x1="4" y1="20" x2="21" y2="3"/>
                          <polyline points="21 16 21 21 16 21"/>
                          <line x1="15" y1="15" x2="21" y2="21"/>
                        </svg>
                        Sorpréndeme
                      </button>
                    </div>
                  </div>

                  {/* Portadas misterio apiladas */}
                  <div className={styles.surpriseFan} aria-hidden="true">
                    {availableSeries.slice(1, 4).map((s, i) => {
                      const c = getCoverUrls(s)[0] || homeCoversBySlug.get(String(s.slug))?.[0] || ''
                      return c ? (
                        <div key={s.slug} className={styles.surpriseFanCard} style={{ '--fi': i }}>
                          <ManhwaCover src={s} fallbackSrc={[s.cover_url_web, s.cover_url_tmo, s.cover_url_oni, s.coverUrlWeb, s.coverUrlTmo, s.coverUrlOni, ...(homeCoversBySlug.get(String(s.slug)) || [])].map(normalizeImageUrl).filter(Boolean)} slug={s.slug} alt="" className={styles.heroCoverImg} sizes="120px" />
                        </div>
                      ) : null
                    })}
                    <div className={styles.surpriseFanMask} />
                  </div>
                </>
              ) : (
                /* ── Slide normal de serie ─────────────────────────────── */
                <>
                  <div className={styles.heroInfo}>
                    <div className={styles.heroTagRow}>
                      <span className={styles.heroTag}>
                        <span className={styles.heroTagPulse} />
                        Destacado
                      </span>
                      <span className={styles.heroCounter}>
                        <span className={styles.heroCounterCurrent}>{String(heroIndex + 1).padStart(2, '0')}</span>
                        {' / '}
                        {String(heroTotal).padStart(2, '0')}
                      </span>
                    </div>
                    <h2 className={styles.heroTitle}>{heroSeries.title}</h2>
                    {heroSynopsis && <p className={styles.heroSynopsis}>{heroSynopsis}</p>}
                    {Array.isArray(heroSeries.genres) && heroSeries.genres.length > 0 && (
                      <div className={styles.heroGenres}>
                          {heroSeries.genres.slice(0, 3).map((g) => {
                          const label = g?.name || g
                          return label ? <span key={label} className={styles.heroGenreTag}>{label}</span> : null
                        })}
                      </div>
                    )}
                    {(heroSeries.chapterCount || 0) > 0 && (
                      <p className={styles.heroMeta}>
                        <span className={styles.heroMetaDot} />
                        <span className={styles.heroChapterLabel}>Capítulo:</span>
                        <span>{heroSeries.chapterCount}</span>
                        <span className={styles.heroChapterSuffix}> {t.home.chaptersShort}</span>
                      </p>
                    )}
                    {(heroSeries.sourceName || heroSeries.scan || heroSeries.source) && (
                      <span className={styles.heroSourcePill}>
                        {heroSeries.sourceName || heroSeries.scan || heroSeries.source}
                      </span>
                    )}
                    <div className={styles.heroActions}>
                      {getFirstReadableChapterPath(heroSeries.slug, heroSeries, lang) && (
                        <Link href={getLocalizedPath(getFirstReadableChapterPath(heroSeries.slug, heroSeries, lang), lang)} className={styles.heroBtn}>
                          <svg width="14" height="14" viewBox="0 0 10 10" fill="currentColor"><polygon points="0,0 10,5 0,10" /></svg>
                          <span>Empezar a leer</span>
                        </Link>
                      )}
                      <Link href={getLocalizedPath(`/manhwa/${heroSeries.slug}`, lang)} className={styles.heroBtnSecondary}>
                        Ver ficha
                      </Link>
                    </div>
                  </div>

                  <Link href={getLocalizedPath(`/manhwa/${heroSeries.slug}`, lang)} className={styles.heroCoverWrap} tabIndex={-1}>
                    <ManhwaCover src={heroSeries} fallbackSrc={[heroSeries.cover_url_web, heroSeries.cover_url_tmo, heroSeries.cover_url_oni, heroSeries.coverUrlWeb, heroSeries.coverUrlTmo, heroSeries.coverUrlOni, ...(homeCoversBySlug.get(String(heroSeries.slug)) || [])].map(normalizeImageUrl).filter(Boolean)} slug={heroSeries.slug} alt={getImageAlt.cover(heroSeries.title, lang)} className={styles.heroCoverImg} priority sizes="(max-width: 640px) 130px, (max-width: 1024px) 160px, 270px" />
                    <div className={styles.heroCoverGlow} style={{ backgroundImage: `url(${heroBackgroundCover})` }} />
                  </Link>
                </>
              )}
            </div>

            {/* Barra de progreso inferior */}
            {heroTotal > 1 && (
              <div className={styles.heroProgressBar}>
                {Array.from({ length: Math.min(heroTotal, 7) }).map((_, i) => (
                  <button
                    key={i}
                    className={`${styles.heroProgressSeg} ${i < heroIndex ? styles.heroProgressSegActive : ''} ${i === heroIndex ? styles.heroProgressSegCurrent : ''}`}
                    onClick={() => heroGoTo(i, i > heroIndex ? 1 : -1)}
                    aria-label={`Slide ${i + 1}`}
                  />
                ))}
              </div>
            )}
          </div>
        )}

{/* ================================================================== */}
        {/* ANUNCIO JOINGROUPS - Directorio de Grupos y Clanes                 */}
        {/* ================================================================== */}
        <a
          href="https://www.joingroups.lat/"
          target="_blank"
          rel="noopener noreferrer"
          className={styles.promoBanner}
          aria-label="Encuentra o publica grupos de WhatsApp y clanes en JoinGroups"
        >
          <div className={styles.promoBannerGlow} aria-hidden="true" />
          <div className={styles.promoBannerLeft}>
            <div className={styles.promoIconWrap} aria-hidden="true">
              {/* Ícono representativo de comunidades/grupos */}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="22" height="22">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
                <circle cx="9" cy="7" r="4"></circle>
                <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
                <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
              </svg>
            </div>
            <div className={styles.promoBannerText}>
              <span className={styles.promoBannerTitle}>¡Descubre las mejores comunidades!</span>
              <span className={styles.promoBannerSub}>Únete o publica grupos de WhatsApp y clanes de Clash Royale</span>
            </div>
          </div>
          <span className={styles.promoBannerCta}>
            Explorar
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </span>
        </a>

        {activeOwnerAnnouncements.length > 0 && (
          <section className={styles.ownerAnnouncements} aria-labelledby="owner-announcements-title">
            <div className={styles.ownerAnnouncementsHeading}>
              <span className={styles.ownerAnnouncementsEyebrow}>{lang === 'en' ? 'FROM OUR TEAM' : 'DE NUESTRO EQUIPO'}</span>
              <h2 id="owner-announcements-title">{lang === 'en' ? 'Our announcements' : 'Nuestros anuncios'}</h2>
            </div>
            <div className={styles.ownerAnnouncementsGrid}>
              {activeOwnerAnnouncements.map((announcement) => {
                const href = lang === 'en' && announcement.hrefEn ? announcement.hrefEn : announcement.href
                const isExternal = /^https?:\/\//i.test(href)
                const AnnouncementLink = isExternal ? 'a' : Link
                return (
                  <AnnouncementLink
                    key={announcement.id}
                    href={href}
                    className={styles.ownerAnnouncementCard}
                    {...(isExternal ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                  >
                    <span className={styles.ownerAnnouncementIcon} aria-hidden="true">{announcement.icon || '✦'}</span>
                    <span className={styles.ownerAnnouncementBody}>
                      <strong>{announcement.title[lang] || announcement.title.es}</strong>
                      <span>{announcement.description[lang] || announcement.description.es}</span>
                      {announcement.code && <span className={styles.ownerAnnouncementCode}>{lang === 'en' ? 'Code' : 'Código'}: {announcement.code}</span>}
                    </span>
                    <span className={styles.ownerAnnouncementAction}>
                      {announcement.action[lang] || announcement.action.es}
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m9 18 6-6-6-6" />
                      </svg>
                    </span>
                  </AnnouncementLink>
                )
              })}
            </div>
          </section>
        )}

        {isFromCache && (
          <div className={styles.cacheNotice}>
            <button
              onClick={refresh}
              disabled={loading}
              className={styles.inlineBtn}
            >
              <IconRefresh size={14} style={{ animation: loading ? 'spin 1s linear infinite' : 'none' }} />
              {loading ? t.home.updating : t.home.refreshContent}
            </button>
          </div>
        )}

        {error && lang !== 'en' && (
          <div className={styles.errorMessage}>
            <p>{error}</p>
          </div>
        )}

        {/* ================================================================== */}
        {/* TOP 10 — Estilo Netflix (hoy, por país del visitante)            */}
        {/* ================================================================== */}
        {(top10.loading || top10.series.length > 0) && (
          <section className={styles.top10Section} aria-label="Top 10 Manhwas">
            <div className={styles.top10Header}>
              <div className={styles.top10Titles}>
                <h2 className={styles.top10Title}>{top10Title}</h2>
              </div>
            </div>

            <div className={styles.top10Scroll}>
              {top10.loading && top10.series.length === 0 && (
                Array.from({ length: 10 }).map((_, i) => (
                  <div key={`sk-${i}`} className={styles.top10Item} aria-hidden="true">
                    <span className={styles.top10Rank} data-rank={i + 1}>{i + 1}</span>
                    <div className={`${styles.top10Card} ${styles.top10Skeleton}`} />
                  </div>
                ))
              )}

              {!top10.loading && top10.series.map((item, i) => {
                const cover = normalizeImageUrl(
                  item.coverUrl || item.cover_url || item.cover || item.coverUrlWeb || item.cover_url_web
                ) || ''
                const mv = item.movement // 'new' | 'up' | 'down' | 'stable' | undefined
                const delta = item.movementDelta || 0
                const mvBadge = mv === 'new'
                  ? <span className={styles.top10MovNew}>NEW</span>
                  : mv === 'up'
                    ? <span className={styles.top10MovUp}>▲{delta > 1 ? delta : ''}</span>
                    : mv === 'down'
                      ? <span className={styles.top10MovDown}>▼{delta > 1 ? delta : ''}</span>
                      : null
                return (
                  <Link
                    href={getLocalizedPath(`/manhwa/${item.slug}`, lang)}
                    key={item.id || item.slug}
                    className={styles.top10Item}
                  >
                    <span className={styles.top10Rank} data-rank={i + 1}>{i + 1}</span>
                    <div className={styles.top10Card}>
                      <ManhwaCover
                        src={item}
                        fallbackSrc={[item.cover_url_web, item.cover_url_tmo, item.cover_url_oni, item.coverUrlWeb, item.cover_url_web, item.coverUrlTmo, item.cover_url_tmo, item.coverUrlOni, item.cover_url_oni, item.cover, item.coverUrl, item.cover_url, cover, ...(homeCoversBySlug.get(String(item.slug)) || [])].map(normalizeImageUrl).filter(Boolean)}
                        slug={item.slug}
                        alt={getImageAlt.cover(item.title, lang)}
                        className={styles.top10Img}
                        priority={i < 3}
                        sizes="(max-width: 480px) 105px, (max-width: 768px) 120px, 140px"
                      />
                      {mvBadge && <div className={styles.top10MovBadge}>{mvBadge}</div>}
                      <RatingBadge value={getSeriesRating(item)} className={styles.top10RatingBadge} />
                      <div className={styles.top10CardOverlay}>
                        <h3 className={styles.top10CardTitle}>{item.title}</h3>
                        {item.chapterCount > 0 && (
                          <span className={styles.top10CardMeta}>
                            {item.chapterCount} {t.home.chaptersShort}
                          </span>
                        )}
                      </div>
                    </div>
                  </Link>
                )
              })}
            </div>
          </section>
        )}

        {(top10.loading || top10.series.length > 0) && <HomeAd />}

        <div className={styles.querySectionsWrapper}>

        {user && recentLoading && (
          <section className={styles.querySection}>
            <div className={styles.queryRow}>
              <div className={styles.queryHeader}>
                <h2 className={styles.queryName}>{t.home.continueReading}</h2>
                <Link href={getLocalizedPath('/perfil', lang)} className={styles.queryLink}>
                  {t.home.viewHistory} →
                </Link>
              </div>
              <div className={styles.queryScroll}>
                <PremiumSkeletonGrid count={6} />
              </div>
            </div>
          </section>
        )}

        {user && !recentLoading && recentReads.length > 0 && (
          <section className={styles.querySection}>
            <div className={styles.queryRow}>
              <div className={styles.queryHeader}>
                <h2 className={styles.queryName}>{t.home.continueReading}</h2>
                <Link href={getLocalizedPath('/perfil', lang)} className={styles.queryLink}>
                  {t.home.viewHistory} →
                </Link>
              </div>

              <div className={styles.queryScroll}>
                {recentReads.slice(0, 6).map((item, i) => {
                  const slug = item.series?.slug || item.slug || ''
                  const title = item.series?.title || item.title || slug
                  const chapter = item.chapter?.number || item.chapterNum || item.chapter_num || item.latestChapter || item.lastChapter || ''
                  const progress = Math.min(100, Math.max(0, Number(item.progress) || 0))
                  const catalogSeries = availableSeries.find((seriesItem) => seriesItem.slug === slug)
                  const recentSeries = item.series || item
                  return (
                    <Link
                      href={slug ? getLocalizedPath(`/manhwa/${slug}`, lang) : '#'}
                      key={`${slug || title}-${i}`}
                      className={styles.queryItem}
                    >
                      <div className={styles.popularCard}>
                        <ManhwaCover
                          src={recentSeries}
                          fallbackSrc={[catalogSeries?.cover_url, catalogSeries?.cover_url_web, catalogSeries?.cover_url_tmo, catalogSeries?.cover_url_oni, catalogSeries?.coverUrl, catalogSeries?.coverUrlWeb, catalogSeries?.coverUrlTmo, catalogSeries?.coverUrlOni, item.cover_url_web, item.cover_url_tmo, item.cover_url_oni, item.coverUrlWeb, item.coverUrlTmo, item.coverUrlOni, item.cover, ...(homeCoversBySlug.get(String(slug)) || [])].map(normalizeImageUrl).filter(Boolean)}
                          slug={slug}
                          alt={getImageAlt.cover(title, lang)}
                          className={styles.popularImg}
                          priority={i < 4}
                          sizes="(max-width: 480px) 105px, (max-width: 768px) 120px, 140px"
                        />
                        {chapter && (
                          <span className={styles.chapterBadge}>
                            {t.home.chapterAbbrev}{chapter}
                          </span>
                        )}
                        <span className={styles.statusBadge}>
                          {progress > 0 ? `${progress}%` : t.home.story}
                        </span>
                        <RatingBadge value={getSeriesRating(item)} className={styles.ratingBadge} />
                        <h3 className={styles.titleLink}>{title}</h3>
                        <div style={{ position: 'absolute', left: 8, right: 8, bottom: 8, height: 4, borderRadius: 999, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                          <div style={{ width: `${progress}%`, height: '100%', background: 'linear-gradient(90deg, var(--imperial-cyan), var(--imperial-gold))' }} />
                        </div>
                      </div>
                    </Link>
                  )
                })}
              </div>
            </div>
          </section>
        )}

        {smartRecommendation.loading && (
          <section className={styles.querySection}>
            <div className={styles.queryRow}>
              <div className={styles.queryScroll}>
                <PremiumSkeletonGrid count={6} />
              </div>
            </div>
          </section>
        )}

        {personalizedLoading && personalizedRows.length === 0 && (
          <section className={styles.querySection}>
            <div className={styles.queryRow}>
              <div className={styles.queryHeader}>
                <h2 className={styles.queryName}>{t.home.personalizedForYou}</h2>
              </div>
              <div className={styles.queryScroll}>
                <PremiumSkeletonGrid count={6} />
              </div>
            </div>
          </section>
        )}

        {personalizedRows.length > 0 && (
          <section className={styles.querySection}>
            {personalizedRows.map((row, rowIdx) => {
              const rowQuery = String(row?.query || '').trim()
              const querySlug = rowQuery ? slugifyQuery(rowQuery) : ''
              const rowTitle = String(row?.title || '').trim()
              const rowSubtitle = String(row?.subtitle || '').trim()
              const rowSeries = filterByLanguage(
                filterAvailableSeries(Array.isArray(row?.series) ? row.series : []),
                lang,
              )
              const rowCardCover = pickAiCardCover(
                rowSeries,
                `${aiDailySeed}-${querySlug || rowQuery || String(rowIdx)}`
              )

              if (!rowTitle || rowSeries.length < 3) return null

              return (
                <div key={`${row.type || 'row'}-${rowIdx}-${querySlug || rowIdx}`} className={styles.queryRow}>
                  <div className={styles.queryHeader}>
                    <div>
                      <h2 className={styles.queryName}>{rowTitle}</h2>
                      {rowSubtitle && (
                        <p style={{ margin: '0.15rem 0 0', color: 'var(--text-muted)', fontSize: '0.85rem' }}>{rowSubtitle}</p>
                      )}
                    </div>
                    {querySlug && row.source !== 'postgresql' && (
                      <Link href={getLocalizedPath(`/busqueda-ia/${querySlug}`, lang)} className={styles.queryLink}>
                        {t.home.seeFullAiList} →
                      </Link>
                    )}
                  </div>

                  <div className={styles.queryScroll}>
                    {rowSeries.slice(0, 10).map((item, i) => (
                      <Link
                        href={getLocalizedPath(`/manhwa/${item.slug}`, lang)}
                        key={item.id || item.slug}
                        className={styles.queryItem}
                        onClick={() => handlePersonalizedItemClick(row, item, i)}
                      >
                        <div className={styles.popularCard}>
                          <ManhwaCover
                            src={item}
                            fallbackSrc={[item.coverUrlWeb, item.cover_url_web, item.coverUrlTmo, item.cover_url_tmo, item.coverUrlOni, item.cover_url_oni, item.cover, item.coverUrl, item.cover_url, ...(homeCoversBySlug.get(String(item.slug)) || [])].map(normalizeImageUrl).filter(Boolean)}
                            slug={item.slug}
                            alt={getImageAlt.cover(item.title, lang)}
                            className={styles.popularImg}
                            priority={false}
                            sizes="(max-width: 480px) 105px, (max-width: 768px) 120px, 140px"
                          />
                          {item.chapterCount > 0 && (
                            <span className={styles.chapterBadge}>
                              {item.chapterCount} {t.home.chaptersShort}
                            </span>
                          )}
                          <span className={styles.statusBadge}>
                            {item.contentType || item.content_type || 'Manhwa'}
                          </span>
                          <RatingBadge value={getSeriesRating(item)} className={styles.ratingBadge} />
                          <h3 className={styles.titleLink}>{item.title}</h3>
                        </div>
                      </Link>
                    ))}
                    {querySlug && row.source !== 'postgresql' && (
                      <Link
                        href={getLocalizedPath(`/busqueda-ia/${querySlug}`, lang)}
                        className={`${styles.queryItem} ${styles.aiMoreItem}`}
                      >
                        <div
                          className={`${styles.popularCard} ${styles.aiMoreCard}`}
                          style={rowCardCover ? { '--ai-more-bg': `url(${rowCardCover})` } : undefined}
                        >
                          <span className={styles.aiMoreIconWrap} aria-hidden="true">
                            <svg className={styles.aiMoreIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M12 3l1.9 5.8a2 2 0 001.3 1.3L21 12l-5.8 1.9a2 2 0 00-1.3 1.3L12 21l-1.9-5.8a2 2 0 00-1.3-1.3L3 12l5.8-1.9a2 2 0 001.3-1.3L12 3z" />
                            </svg>
                          </span>
                          <span className={styles.aiMoreBadge}>IA Imperial</span>
                          <p className={styles.aiMoreMicro}>{t.common?.viewAll || (lang === 'en' ? 'View all' : 'Ver todo')}</p>
                        </div>
                      </Link>
                    )}
                  </div>
                </div>
              )
            })}
          </section>
        )}

        {!smartRecommendation.loading && smartRecommendation.items.length > 0 && (
          <section className={styles.querySection}>
            <div className={styles.queryRow}>
              <div className={styles.queryHeader}>
                <h2 className={styles.queryName}>{smartRecommendation.sourceTitle
                  ? (lang === 'en' ? `Similar to ${smartRecommendation.sourceTitle}` : `Similares a ${smartRecommendation.sourceTitle}`)
                  : (lang === 'en' ? 'Manhwas with available chapters' : 'Manhwas con capítulos disponibles')}</h2>
              </div>

              <div className={styles.queryScroll}>
                {smartRecommendation.items.map((item, i) => (
                  <Link
                    href={getLocalizedPath(`/manhwa/${item.slug}`, lang)}
                    key={item.id || item.slug}
                    className={styles.queryItem}
                  >
                    <div className={styles.popularCard}>
                      <ManhwaCover
                        src={item}
                        fallbackSrc={[item.coverUrlWeb, item.cover_url_web, item.coverUrlTmo, item.cover_url_tmo, item.coverUrlOni, item.cover_url_oni, item.cover, item.coverUrl, item.cover_url, ...(homeCoversBySlug.get(String(item.slug)) || [])].map(normalizeImageUrl).filter(Boolean)}
                        slug={item.slug}
                        alt={getImageAlt.cover(item.title, lang)}
                        className={styles.popularImg}
                        priority={false}
                        sizes="(max-width: 480px) 105px, (max-width: 768px) 120px, 140px"
                      />
                      {item.chapterCount > 0 && (
                        <span className={styles.chapterBadge}>
                          {item.chapterCount} {t.home.chaptersShort}
                        </span>
                      )}
                      <span className={styles.statusBadge}>
                        {item.contentType || item.content_type || 'Manhwa'}
                      </span>
                      <RatingBadge value={getSeriesRating(item)} className={styles.ratingBadge} />
                      <h3 className={styles.titleLink}>{item.title}</h3>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* ================================================================== */}
        {/* BÚSQUEDAS POPULARES - Filas Netflix-style (cargado client-side) */}
        {/* ================================================================== */}
        {popularLoading && popularCategories.length === 0 && (
          <section className={styles.querySection}>
            {Array.from({ length: 3 }, (_, rowIdx) => (
              <div key={rowIdx} className={styles.queryRow}>
                <div className={styles.queryHeader}>
                  <div style={{
                    height: '1.25rem',
                    width: '12rem',
                    borderRadius: '0.375rem',
                    background: 'var(--skeleton-base, rgba(255,255,255,0.06))',
                    backgroundImage: 'linear-gradient(110deg, transparent 25%, var(--skeleton-shimmer, rgba(255,255,255,0.06)) 50%, transparent 75%)',
                    backgroundSize: '300% 100%',
                    animation: 'shimmer 3.5s cubic-bezier(0.4, 0, 0.6, 1) infinite',
                  }} />
                </div>
                <div className={styles.queryScroll}>
                  <PremiumSkeletonGrid count={6} />
                </div>
              </div>
            ))}
          </section>
        )}
        {popularCategories.length > 0 && (
          <section className={styles.querySection}>
            {popularCategories
              .filter((cat) => filterAvailableSeriesForLang(cat.series || [], lang).length >= 3)
              .map((cat, catIdx, visibleCategories) => {
                const slug = slugifyQuery(cat.query);
                const safeTitle = cat.type === 'similar' && cat.originTitleVerified && cat.originTitle
                  ? (lang === 'en' ? `Similar to ${cat.originTitle}` : `Similares a ${cat.originTitle}`)
                  : cat.type === 'popular' && cat.title
                    ? cat.title
                    : (lang === 'en' ? 'Popular recommendations' : 'Recomendaciones populares');
                const catSeries = filterAvailableSeriesForLang(cat.series || [], lang);
                const catCardCover = pickAiCardCover(
                  catSeries,
                  `${aiDailySeed}-${slug || cat.query || String(catIdx)}`
                );
                return (
                  <div key={`popular-group-${cat.query}`}>
                    <div className={styles.queryRow}>
                  <div className={styles.queryHeader}>
                    <h2 className={styles.queryName}>{safeTitle}</h2>
                    {/* SEO: Anchor text descriptivo — nunca "Ver más" solo */}
                    <Link href={getLocalizedPath(`/busqueda-ia/${slug}`, lang)} className={styles.queryLink}>
                      {lang === 'en' ? 'Explore recommendations' : 'Explorar recomendaciones'} →
                    </Link>
                  </div>
                  <div className={styles.queryScroll}>
                    {catSeries.map((item, i) => (
                      <Link
                        href={getLocalizedPath(`/manhwa/${item.slug}`, lang)}
                        key={item.id || item.slug}
                        className={styles.queryItem}
                      >
                        <div className={styles.popularCard}>
                          <ManhwaCover
                            src={item}
                            fallbackSrc={[item.cover, ...(homeCoversBySlug.get(String(item.slug)) || [])].map(normalizeImageUrl).filter(Boolean)}
                            slug={item.slug}
                            alt={getImageAlt.cover(item.title, lang)}
                            className={styles.popularImg}
                            priority={false}
                            sizes="(max-width: 480px) 105px, (max-width: 768px) 120px, 140px"
                          />
                          {item.chapterCount > 0 && (
                            <span className={styles.chapterBadge}>
                              {item.chapterCount} {t.home.chaptersShort}
                            </span>
                          )}
                          <span className={styles.statusBadge}>
                            {item.contentType || 'Manhwa'}
                          </span>
                          <RatingBadge value={getSeriesRating(item)} className={styles.ratingBadge} />
                          <h3 className={styles.titleLink}>{item.title}</h3>
                        </div>
                      </Link>
                    ))}
                    <Link
                      href={getLocalizedPath(`/busqueda-ia/${slug}`, lang)}
                      className={`${styles.queryItem} ${styles.aiMoreItem}`}
                    >
                      <div
                        className={`${styles.popularCard} ${styles.aiMoreCard}`}
                        style={catCardCover ? { '--ai-more-bg': `url(${catCardCover})` } : undefined}
                      >
                        <span className={styles.aiMoreIconWrap} aria-hidden="true">
                          <svg className={styles.aiMoreIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 3l1.9 5.8a2 2 0 001.3 1.3L21 12l-5.8 1.9a2 2 0 00-1.3 1.3L12 21l-1.9-5.8a2 2 0 00-1.3-1.3L3 12l5.8-1.9a2 2 0 001.3-1.3L12 3z" />
                          </svg>
                        </span>
                        <span className={styles.aiMoreBadge}>IA Imperial</span>
                        <p className={styles.aiMoreMicro}>Ver todo</p>
                      </div>
                    </Link>
                  </div>
                    </div>
                    {(catIdx + 1) % 3 === 0 && catIdx < visibleCategories.length - 1 && <HomeAd />}
                  </div>
                );
              })}
          </section>
        )}

        {lang === 'en' && !popularLoading && !personalizedLoading && popularCategories.length === 0 && personalizedRows.length === 0 && smartRecommendation.items.length === 0 && (
          <section className={styles.querySection} role="status">
            <div className={styles.queryRow}>
              <h2 className={styles.queryName}>English recommendations are not available yet</h2>
              <p>Please try again later. Only series with available English chapters will appear here.</p>
            </div>
          </section>
        )}

        </div>

        {/* ================================================================== */}
        {/* TIP IA - Banner informativo sobre el buscador inteligente          */}
        {/* ================================================================== */}
        <section className={styles.iaTipBanner}>
          <div className={styles.iaTipIcon}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3l1.912 5.813a2 2 0 001.275 1.275L21 12l-5.813 1.912a2 2 0 00-1.275 1.275L12 21l-1.912-5.813a2 2 0 00-1.275-1.275L3 12l5.813-1.912a2 2 0 001.275-1.275L12 3z" />
            </svg>
          </div>
          <div className={styles.iaTipContent}>
            <p className={styles.iaTipTitle}>{t.home.aiTip.title}</p>
            <p className={styles.iaTipText}>
              {t.home.aiTip.text}
            </p>
          </div>
        </section>

        <section className={styles.seoBottomContent} aria-label="Explorar el catálogo de manhwa">
          <header className={styles.seoHeader}>
            <h1 className={styles.seoH1}>{homeSeoTitle}</h1>
            <p className={styles.seoIntro}>{homeSeoIntro}</p>
            <nav aria-label="Explorar Manhwa Imperial" className={styles.seoLinks}>
              <Link href={getLocalizedPath('/biblioteca', lang)}>{lang === 'en' ? 'Manhwa library' : 'Biblioteca de manhwas'}</Link>
              <Link href="/ranking/series">{lang === 'en' ? 'Popular manhwa' : 'Manhwas populares'}</Link>
              <Link href={getLocalizedPath('/genero/accion', lang)}>{lang === 'en' ? 'Action manhwa' : 'Manhwa de acción'}</Link>
              <Link href={getLocalizedPath('/genero/romance', lang)}>{lang === 'en' ? 'Romance manhwa' : 'Manhwa de romance'}</Link>
            </nav>
          </header>

          <div className={styles.initialCatalogSections}>
            <InitialSeriesLinks title="Populares" series={initialPopular} className={styles.initialCatalogSection} />
            <InitialSeriesLinks title="Actualizaciones recientes" series={initialRecent} className={styles.initialCatalogSection} />
          </div>
        </section>

      </main>
    </div>
  );
}
