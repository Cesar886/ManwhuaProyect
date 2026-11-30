import test from 'node:test'
import assert from 'node:assert/strict'
import { canonicalGenrePathname, canonicalGenreSlug } from '../src/lib/seo/genreRouting.mjs'

test('los slugs con tilde se normalizan a una URL canónica sin tilde', () => {
  assert.equal(canonicalGenreSlug('acción'), 'accion')
  assert.equal(canonicalGenreSlug('fantasía'), 'fantasia')
  assert.equal(canonicalGenreSlug('histórico'), 'historico')
})

test('una URL canónica permanece estable al volver a normalizarla', () => {
  for (const slug of ['accion', 'fantasia', 'historico']) {
    assert.equal(canonicalGenreSlug(canonicalGenreSlug(slug)), slug)
  }
})

test('las variantes codificadas redirigen una vez y conservan la ruta canónica', () => {
  assert.equal(canonicalGenrePathname('/genero/acci%C3%B3n'), '/genero/accion')
  assert.equal(canonicalGenrePathname('/genero/fantas%C3%ADa'), '/genero/fantasia')
  assert.equal(canonicalGenrePathname('/genero/accion'), null)
})
