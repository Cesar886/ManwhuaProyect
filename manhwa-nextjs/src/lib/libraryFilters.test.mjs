import test from 'node:test'
import assert from 'node:assert/strict'
import { filterLibrarySeries, sortLibrarySeries } from './libraryFilters.mjs'

const now = Date.parse('2026-12-11T12:00:00Z')
const catalog = [
  { slug: 'a', title: 'Acción antigua', language: 'es', genres: ['Acción'], status: 'ongoing', contentType: 'manhwa', chapterCount: 30, rating: 8, viewCount: 20, releaseYear: 2020, lastUpdated: '2026-12-10T12:00:00Z' },
  { slug: 'b', title: 'Romance nuevo', language: 'es', genres: ['Romance'], status: 'completed', contentType: 'webtoon', chapterCount: 220, rating: 9, viewCount: 2000, releaseYear: 2026, lastUpdated: '2026-12-11T08:00:00Z' },
  { slug: 'c', title: 'Unknown', language: 'en', genres: [], status: 'ongoing', chapterCount: 3, rating: 0, viewCount: 0 },
]

test('combines catalog filters without an IA query', () => {
  const result = filterLibrarySeries(catalog, { generos: ['Romance'], estado: 'completado', caps: [100, 500], score: [8.5, 10] }, now)
  assert.deepEqual(result.map((item) => item.slug), ['b'])
})

test('missing metadata cannot masquerade as a match', () => {
  assert.deepEqual(filterLibrarySeries(catalog, { generos: ['Acción'] }, now).map((item) => item.slug), ['a'])
  assert.deepEqual(filterLibrarySeries(catalog, { score: [7, 10] }, now).map((item) => item.slug), ['a', 'b'])
})

test('date, language and popularity filters use catalog data', () => {
  assert.deepEqual(filterLibrarySeries(catalog, { idioma: ['Inglés'] }, now).map((item) => item.slug), ['c'])
  assert.deepEqual(filterLibrarySeries(catalog, { actualizacion: 'hoy', opciones: ['Populares (+1k vistas)'] }, now).map((item) => item.slug), ['b'])
})

test('sorting leaves tab order alone by default and sorts when requested', () => {
  assert.deepEqual(sortLibrarySeries(catalog, 'Según la pestaña').map((item) => item.slug), ['a', 'b', 'c'])
  assert.deepEqual(sortLibrarySeries(catalog, 'Más capítulos').map((item) => item.slug), ['b', 'a', 'c'])
  assert.deepEqual(catalog.map((item) => item.slug), ['a', 'b', 'c'])
})
