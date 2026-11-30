import test from 'node:test'
import assert from 'node:assert/strict'
import { getFirstReadableChapterNumber, getFirstReadableChapterPath } from '../src/lib/home/chapterLink.mjs'

test('el CTA usa el capítulo 0 si es el primero publicado y gratuito', () => {
  const series = { chapters: [{ number: 2 }, { number: 0 }, { number: 1 }] }
  assert.equal(getFirstReadableChapterNumber(series), 0)
  assert.equal(getFirstReadableChapterPath('serie-prueba', series), '/manhwa/serie-prueba/capitulo/0')
})

test('el CTA no adivina capítulos cuando la lista falta o llega incompleta', () => {
  assert.equal(getFirstReadableChapterPath('serie-prueba', { chapterCount: 80 }), null)
  assert.equal(getFirstReadableChapterPath('serie-prueba', { chapters: [] }), null)
})

test('el CTA omite capítulos premium y conserva números decimales válidos', () => {
  const series = { chapters: [{ number: 0, isPremium: true }, { number: '0.5' }, { number: 1 }] }
  assert.equal(getFirstReadableChapterNumber(series), '0.5')
  assert.equal(getFirstReadableChapterPath('serie-prueba', series), '/manhwa/serie-prueba/capitulo/0.5')
})
