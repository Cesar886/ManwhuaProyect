const normalized = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
const entries = (value) => (Array.isArray(value) ? value : value == null ? [] : [value])
  .map((item) => normalized(typeof item === 'object' ? item?.name || item?.slug || item?.label : item)).filter(Boolean)
const numeric = (value) => { const number = Number(value); return Number.isFinite(number) ? number : 0 }
const dateOf = (value) => { const date = Date.parse(value || ''); return Number.isFinite(date) ? date : 0 }
const updated = (item) => dateOf(item.lastChapterAt || item.lastUpdated || item.updatedAt || item.updated_at)
const created = (item) => dateOf(item.createdAt || item.created_at)
const chapters = (item) => numeric(item.chapterCount ?? item.chaptersCount ?? item.chapters_count ?? item.totalChapters ?? item.total_chapters ?? (Array.isArray(item.chapters) ? item.chapters.length : 0))
const views = (item) => numeric(item.viewCount ?? item.views ?? item.stats?.viewCount ?? item.stats?.views)
const rating = (item) => numeric(item.rating ?? item.averageRating ?? item.stats?.rating)
const status = (item) => normalized(item.status || item.publicationStatus)
const completed = (item) => ['completed', 'complete', 'completado', 'finished', 'finalizado'].includes(status(item))
const paused = (item) => ['hiatus', 'paused', 'en pausa', 'en_pausa', 'on hold'].includes(status(item))
const typeOf = (item) => normalized(item.contentType || item.type || item.seriesType || item.format || 'manhwa')
const languageOf = (item) => normalized(item.language || item.lang || item.idioma)
const matchesAny = (selected, values) => !selected?.length || selected.some((choice) => values.includes(normalized(choice)))
const textOf = (item) => normalized([item.title, item.synopsis, item.description, item.metaDescription].filter(Boolean).join(' '))
const dateSince = (days, now) => now - days * 86400000
const dateFilter = (value, time, now) => {
  if (!time) return false
  const today = new Date(now)
  const startOfDay = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()
  if (value === 'hoy') return time >= startOfDay
  if (value === 'esta_semana') return time >= dateSince(7, now)
  if (value === 'este_mes') return time >= new Date(today.getFullYear(), today.getMonth(), 1).getTime()
  if (value === 'ultimos_3') return time >= new Date(today.getFullYear(), today.getMonth() - 3, 1).getTime()
  if (value === 'este_anio') return time >= new Date(today.getFullYear(), 0, 1).getTime()
  return true
}
const originAliases = {
  corea: ['corea', 'korea', 'kr', 'coreano', 'korean'],
  japon: ['japon', 'japan', 'jp', 'japanese', 'japones'],
  china: ['china', 'cn', 'chinese', 'chino'],
  hk: ['hk', 'hong kong', 'hongkonés'],
  occidente: ['occidente', 'western', 'west', 'us', 'usa', 'united states', 'europa', 'europe'],
  otro: ['otro', 'other'],
}
const languageAliases = {
  espanol: ['es', 'espanol', 'spanish', 'spa'],
  ingles: ['en', 'ingles', 'english', 'eng'],
  portugues: ['pt', 'portugues', 'portuguese', 'por'],
  frances: ['fr', 'frances', 'french', 'fra'],
}
const matchesAlias = (selected, actual, aliases) => !selected?.length || selected.some((choice) => {
  const key = normalized(choice).replace(/[^a-z ]/g, '').trim().split(' ').at(-1)
  return (aliases[key] || [key]).includes(actual)
})

export function filterLibrarySeries(series, filters = {}, now = Date.now()) {
  const { generos = [], tags = [], tipos = [], demografias = [], origen = [], idioma = [], opciones = [] } = filters
  const yearRange = filters.anios || [2000, new Date(now).getFullYear()]
  const scoreRange = filters.score || [0, 10]
  const chapterRange = filters.caps || [1, 500]
  const yearActive = yearRange[0] > 2000 || yearRange[1] < new Date(now).getFullYear()
  const scoreActive = scoreRange[0] > 0 || scoreRange[1] < 10
  const chapterActive = chapterRange[0] > 1 || chapterRange[1] < 500
  return series.filter((item) => {
    const itemGenres = entries(item.genres)
    if (!matchesAny(generos, itemGenres)) return false
    const itemTags = [...entries(item.tags), ...entries(item.narrativeTropes), ...entries(item.officialHashtags), ...entries(item.themes)]
    if (tags.length && !tags.some((tag) => itemTags.includes(normalized(tag)) || textOf(item).includes(normalized(tag)))) return false
    if (tipos.length && !tipos.some((type) => typeOf(item) === normalized(type))) return false
    if (!matchesAny(demografias, entries(item.demography || item.targetDemographic || item.demographic))) return false
    if (filters.estado && filters.estado !== 'todos') {
      const expected = {
        en_emision: ['ongoing', 'publishing', 'en emision', 'en_emision'],
        completado: ['completed', 'complete', 'completado', 'finished', 'finalizado'],
        en_pausa: ['hiatus', 'paused', 'en pausa', 'en_pausa', 'on hold'],
        cancelado: ['cancelled', 'canceled', 'cancelado'],
        proximo: ['upcoming', 'announced', 'proximo', 'coming soon'],
      }[filters.estado] || []
      if (!expected.includes(status(item))) return false
    }
    const publicationYear = numeric(item.releaseYear || item.publicationYear || item.year)
    if (yearActive && (!publicationYear || publicationYear < yearRange[0] || publicationYear > yearRange[1])) return false
    const value = rating(item)
    if (scoreActive && (!value || value < scoreRange[0] || value > scoreRange[1])) return false
    const count = chapters(item)
    if (chapterActive && (count < chapterRange[0] || (chapterRange[1] < 500 && count > chapterRange[1]))) return false
    const country = normalized(item.country || item.origin || item.countryOfOrigin)
    if (!matchesAlias(origen, country, originAliases)) return false
    if (!matchesAlias(idioma, languageOf(item), languageAliases)) return false
    if (filters.actualizacion && filters.actualizacion !== 'cualquier_fecha' && !dateFilter(filters.actualizacion, updated(item), now)) return false
    if (opciones.includes('Solo con portada') && ![item.cover, item.coverUrl, item.cover_url, item.coverUrlWeb, item.cover_url_web, item.coverUrlTmo, item.cover_url_tmo, item.coverUrlOni, item.cover_url_oni].some(Boolean)) return false
    if (opciones.includes('Solo completados') && !completed(item)) return false
    if (opciones.includes('Excluir hiatus') && paused(item)) return false
    if (opciones.includes('Nuevos esta semana') && !dateFilter('esta_semana', updated(item), now)) return false
    if (opciones.includes('Traducción al español') && !matchesAlias(['Español'], languageOf(item), languageAliases)) return false
    if (opciones.includes('Populares (+1k vistas)') && views(item) < 1000) return false
    if (opciones.includes('Full color') && !(item.isFullColor === true || entries(item.colorScheme || item.artStyle).some((value) => value.includes('color')))) return false
    if (opciones.includes('Formato vertical') && !(item.isVertical === true || entries(item.publicationFormat || item.format).some((value) => value.includes('vertical') || value.includes('webtoon')))) return false
    return true
  })
}

export function sortLibrarySeries(series, orden) {
  if (!orden || orden === 'Según la pestaña') return [...series]
  if (orden === 'Más populares') return [...series].sort((a, b) => views(b) - views(a))
  const compare = {
    'Más recientes': (a, b) => created(b) - created(a),
    'Más valorados': (a, b) => rating(b) - rating(a),
    'Más capítulos': (a, b) => chapters(b) - chapters(a),
    Actualizados: (a, b) => updated(b) - updated(a),
    'A-Z': (a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'es'),
    'Z-A': (a, b) => String(b.title || '').localeCompare(String(a.title || ''), 'es'),
  }[orden]
  return compare ? [...series].sort(compare) : [...series]
}
