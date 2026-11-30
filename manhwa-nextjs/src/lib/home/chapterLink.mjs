/**
 * Returns the earliest chapter that the anonymous reader can open from the
 * chapter data already received.  A missing or partial list is deliberately
 * not guessed: callers should link to the series page in that case.
 */
export function getFirstReadableChapterNumber(series) {
  const chapters = Array.isArray(series?.chapters) ? series.chapters : []

  return chapters
    .filter((chapter) => chapter
      && chapter.number !== undefined
      && Number.isFinite(Number(chapter.number))
      && !chapter.isPremium)
    .sort((a, b) => Number(a.number) - Number(b.number))[0]?.number
}

export function getFirstReadableChapterPath(slug, series, lang = 'es') {
  const number = getFirstReadableChapterNumber(series)
  if (number === undefined || !slug) return null
  const segment = lang === 'en' ? 'chapter' : 'capitulo'
  return `/manhwa/${encodeURIComponent(slug)}/${segment}/${encodeURIComponent(number)}`
}
