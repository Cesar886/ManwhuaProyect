/** Keep public sitemap catalogs available during brief API failures. */
export function createSitemapCache(load, ttlMs = 30 * 60 * 1000) {
  let cached
  let updatedAt = 0
  let inFlight

  return async function get() {
    if (cached !== undefined && Date.now() - updatedAt < ttlMs) return cached

    if (!inFlight) {
      inFlight = Promise.resolve().then(load).then(value => {
        cached = value
        updatedAt = Date.now()
        return value
      }).catch(error => {
        if (cached !== undefined) return cached
        throw error
      }).finally(() => {
        inFlight = undefined
      })
    }

    return inFlight
  }
}
