import { canonicalGenreSlug } from './genreRouting.mjs'

export { canonicalGenreSlug }

export function genreLabel(slug) {
  return canonicalGenreSlug(slug)
    .split('-')
    .filter(Boolean)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}
