import test from 'node:test'
import assert from 'node:assert/strict'
import { getSeriesSynopsisBlocks } from '../src/utils/seriesSynopsis.mjs'

test('uses the only non-empty source', () => {
  assert.deepEqual(getSeriesSynopsisBlocks('Sinopsis', null), ['Sinopsis'])
  assert.deepEqual(getSeriesSynopsisBlocks('', 'Descripción'), ['Descripción'])
})

test('keeps distinct sources in synopsis then description order', () => {
  const synopsis = 'Un texto largo de sinopsis con dos líneas.\nLa segunda línea debe conservarse.'
  const description = 'Una descripción larga e independiente.\nTambién conserva su salto de línea.'
  assert.deepEqual(
    getSeriesSynopsisBlocks(synopsis, description),
    [synopsis, description]
  )
})

test('deduplicates equal text while preserving the displayed synopsis', () => {
  assert.deepEqual(
    getSeriesSynopsisBlocks('  Historia\nprincipal ', 'historia   PRINCIPAL'),
    ['  Historia\nprincipal ']
  )
})

test('keeps only the longer complete containing text', () => {
  assert.deepEqual(
    getSeriesSynopsisBlocks('Una historia completa y extensa.', 'historia completa'),
    ['Una historia completa y extensa.']
  )
  assert.deepEqual(
    getSeriesSynopsisBlocks('historia completa', 'Una historia completa y extensa.'),
    ['Una historia completa y extensa.']
  )
})

test('treats null, undefined, empty and whitespace-only values as empty', () => {
  assert.deepEqual(getSeriesSynopsisBlocks(null, undefined), [])
  assert.deepEqual(getSeriesSynopsisBlocks(' \n\t ', ''), [])
})
