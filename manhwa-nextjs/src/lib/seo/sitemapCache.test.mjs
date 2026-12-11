import test from 'node:test'
import assert from 'node:assert/strict'
import { createSitemapCache } from './sitemapCache.mjs'

test('shares one catalog load across concurrent sitemap requests', async () => {
  let loads = 0
  const get = createSitemapCache(async () => {
    loads++
    await new Promise(resolve => setTimeout(resolve, 1))
    return ['chapter']
  })

  const [first, second] = await Promise.all([get(), get()])
  assert.deepEqual(first, ['chapter'])
  assert.strictEqual(first, second)
  assert.equal(loads, 1)
  await get()
  assert.equal(loads, 1)
})

test('serves the last good catalog when a refresh fails', async () => {
  let loads = 0
  const get = createSitemapCache(async () => {
    if (++loads === 1) return ['series']
    throw new Error('temporary API failure')
  }, 0)

  assert.deepEqual(await get(), ['series'])
  assert.deepEqual(await get(), ['series'])
  assert.equal(loads, 2)
})

test('does not cache an initial API failure', async () => {
  let loads = 0
  const get = createSitemapCache(async () => {
    if (++loads === 1) throw new Error('temporary API failure')
    return ['series']
  })

  await assert.rejects(get(), /temporary API failure/)
  assert.deepEqual(await get(), ['series'])
})
