const normalize = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
const genres = (series) => (Array.isArray(series?.genres) ? series.genres : [])
  .map((genre) => normalize(typeof genre === 'string' ? genre : genre?.name)).filter(Boolean)
const timestamp = (value) => { const date = Date.parse(value || ''); return Number.isFinite(date) ? date : 0 }
const slugOf = (item) => String(item?.slug || '')
const dateOf = (item) => timestamp(item.lastUpdated || item.updatedAt || item.updated_at || item.createdAt || item.created_at)

export function sortNewest(series) {
  return [...series].sort((a, b) => dateOf(b) - dateOf(a) || String(a.title || '').localeCompare(String(b.title || '')))
}

const searchStopWords = new Set([
  'manhwa', 'manhwas', 'manhua', 'manhuas', 'webtoon', 'webtoons', 'comic', 'comics',
  'recomienda', 'recomiendame', 'recomendaciones', 'quiero', 'busco', 'buscar',
  'dame', 'leer', 'lectura', 'serie', 'series', 'sobre', 'para', 'con', 'sin',
  'the', 'and', 'for', 'with', 'recommend', 'recommendations', 'read', 'find',
])

function searchTerms(searches) {
  return (Array.isArray(searches) ? searches : []).slice(0, 8).map((entry) =>
    normalize(entry?.query || entry).split(/[^a-z0-9]+/)
      .filter((word) => word.length >= 3 && !searchStopWords.has(word)))
    .filter((words) => words.length)
}

export function sortForReader(series, searches = [], readingSlugs = [], aiRows = [], favoriteSlugs = []) {
  const catalog = Array.isArray(series) ? series : []
  const bySlug = new Map(catalog.map((item) => [slugOf(item), item]))
  const read = [...new Set((Array.isArray(readingSlugs) ? readingSlugs : []).filter(Boolean).map(String))].slice(0, 20)
  const favorites = [...new Set((Array.isArray(favoriteSlugs) ? favoriteSlugs : []).filter(Boolean).map(String))].slice(0, 50)
  const seen = new Set([...read, ...favorites])
  const terms = searchTerms(searches)

  // Los géneros muy comunes aportan menos que una afinidad concreta.
  const frequency = new Map()
  catalog.forEach((item) => new Set(genres(item)).forEach((genre) =>
    frequency.set(genre, (frequency.get(genre) || 0) + 1)))
  const genreWeights = new Map()
  const addAffinity = (slugs, weight) => slugs.forEach((slug, index) => {
    const item = bySlug.get(slug)
    if (!item) return
    const recency = Math.max(0.4, 1 - index / Math.max(slugs.length, 1))
    new Set(genres(item)).forEach((genre) => {
      const specificity = Math.log(1 + catalog.length / (1 + (frequency.get(genre) || 0)))
      genreWeights.set(genre, (genreWeights.get(genre) || 0) + weight * recency * specificity)
    })
  })
  addAffinity(read, 3)
  addAffinity(favorites, 5)

  const aiWeights = new Map()
  ;(Array.isArray(aiRows) ? aiRows : []).forEach((row, rowIndex) => {
    // Las filas de respaldo son genéricas y no prueban una preferencia.
    if (row?.type === 'catalog_fallback' || row?.type === 'reading_genre' || row?.source === 'postgresql') return
    ;(row?.series || []).forEach((item, itemIndex) => {
      const slug = slugOf(item)
      if (slug) aiWeights.set(slug, Math.max(aiWeights.get(slug) || 0, 9 - rowIndex - itemIndex / 10))
    })
  })

  const newestRank = new Map(sortNewest(catalog).map((item, index) => [slugOf(item), index]))
  const scored = catalog.map((item, index) => {
    const itemGenres = new Set(genres(item))
    const haystack = normalize([item.title, item.description, item.synopsis, ...itemGenres].join(' '))
    const searchScore = terms.reduce((sum, words, position) => {
      const matched = words.filter((word) => haystack.includes(word)).length
      return sum + (matched ? (8 - Math.min(position, 5)) * matched / words.length : 0)
    }, 0)
    const readingScore = [...itemGenres].reduce((sum, genre) => sum + (genreWeights.get(genre) || 0), 0)
    const recentScore = Math.max(0, 2 - (newestRank.get(slugOf(item)) || 0) / 20)
    return { item, index, score: searchScore + readingScore + (aiWeights.get(slugOf(item)) || 0) + recentScore - (seen.has(slugOf(item)) ? 1000 : 0) }
  })
  scored.sort((a, b) => b.score - a.score || a.index - b.index)
  return scored.map(({ item }) => item)
}
