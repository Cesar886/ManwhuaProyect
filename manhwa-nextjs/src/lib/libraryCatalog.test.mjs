import test from 'node:test'
import assert from 'node:assert/strict'
import { sortForReader } from './libraryCatalog.mjs'

const catalog = [
  { slug: 'favorito-accion', title: 'Favorito acción', genres: ['Acción', 'Murim'], updatedAt: '2026-01-01' },
  { slug: 'nuevo-accion', title: 'Nuevo acción', genres: ['Acción', 'Murim'], updatedAt: '2026-01-02' },
  { slug: 'favorito-romance', title: 'Favorito romance', genres: ['Romance', 'Escolar'], updatedAt: '2026-01-03' },
  { slug: 'nuevo-romance', title: 'Nuevo romance', genres: ['Romance', 'Escolar'], updatedAt: '2026-01-04' },
  { slug: 'general', title: 'General', genres: ['Acción'], updatedAt: '2026-01-05' },
]

test('favoritos de cada cuenta cambian el orden y no se recomiendan como descubrimiento', () => {
  const action = sortForReader(catalog, [], [], [], ['favorito-accion'])
  const romance = sortForReader(catalog, [], [], [], ['favorito-romance'])
  assert.equal(action[0].slug, 'nuevo-accion')
  assert.equal(romance[0].slug, 'nuevo-romance')
  assert.equal(action.at(-1).slug, 'favorito-accion')
  assert.equal(romance.at(-1).slug, 'favorito-romance')
})

test('sin señales se prioriza lo reciente, no el orden arbitrario del catálogo', () => {
  assert.equal(sortForReader(catalog)[0].slug, 'general')
})

test('las filas genéricas de respaldo no se interpretan como interés del lector', () => {
  const generic = [{ type: 'catalog_fallback', source: 'postgresql', series: [{ slug: 'favorito-accion' }] }]
  assert.deepEqual(
    sortForReader(catalog, [], [], generic).map((item) => item.slug),
    sortForReader(catalog).map((item) => item.slug),
  )
})

test('una búsqueda concreta influye aunque incluya palabras de relleno', () => {
  const result = sortForReader(catalog, [{ query: 'Recomiéndame manhwas de romance escolar' }])
  assert.equal(result[0].slug, 'nuevo-romance')
})
