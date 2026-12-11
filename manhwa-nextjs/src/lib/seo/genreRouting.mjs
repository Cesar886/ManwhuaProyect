export function canonicalGenreSlug(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export const CANONICAL_GENRE_SLUGS = new Set([
  'accion', 'romance', 'fantasia', 'drama', 'comedia', 'escolar',
  'artes-marciales', 'terror', 'ciencia-ficcion', 'aventura',
  'supernatural', 'misterio', 'historico', 'venganza', 'isekai', 'sistema', 'webtoon',
])

export function canonicalGenrePathname(pathname) {
  const match = /^\/genero\/([^/]+)$/.exec(pathname)
  if (!match) return null
  const decodedSlug = decodeURIComponent(match[1])
  const canonicalSlug = canonicalGenreSlug(decodedSlug)
  return canonicalSlug && canonicalSlug !== decodedSlug
    ? `/genero/${canonicalSlug}`
    : null
}
