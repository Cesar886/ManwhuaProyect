const LOCAL = process.env.NEXT_PUBLIC_API_URL_LOCAL
const PROD = process.env.NEXT_PUBLIC_API_URL_PROD
const MODE = process.env.NODE_ENV

export const API_BASE = MODE === 'production'
  ? (PROD || LOCAL)
  : (LOCAL || 'http://localhost:3000/api')

/**
 * URL interna para fetches SSR en el servidor.
 * En producción apunta a localhost:3000 (Express directo, sin pasar por Cloudflare).
 * En el browser siempre se usa API_BASE (la URL pública).
 * Se configura con la variable de entorno INTERNAL_API_URL (sin prefijo NEXT_PUBLIC_
 * para que sea exclusiva del servidor y leída en runtime, sin necesidad de rebuild).
 */
const serverApiBase =
  typeof window === 'undefined' && MODE === 'production'
    ? (process.env.INTERNAL_API_URL || 'http://127.0.0.1:3000')
      .replace(/127\.0\.0\.1:5173\b/, '127.0.0.1:3000')
      .replace(/localhost:5173\b/, '127.0.0.1:3000')
      .replace(/\/$/, '')
    : (API_BASE || '').replace(/\/$/, '')

export const SERVER_API_BASE = serverApiBase.endsWith('/api')
  ? serverApiBase
  : `${serverApiBase}/api`

export const PRODUCTION_SITE_URL = 'https://manhwa.website'

const configuredSiteUrl = (process.env['NEXT_PUBLIC_' + 'SITE_URL'] || '').trim().replace(/\/+$/, '')
const isLocalSiteUrl = /^(https?:\/\/)?(localhost|127\.0\.0\.1)(:\d+)?(?:\/|$)/i.test(configuredSiteUrl)

export const SITE_URL = (
  process.env.NODE_ENV === 'production' && isLocalSiteUrl
) || !configuredSiteUrl
  ? PRODUCTION_SITE_URL
  : configuredSiteUrl

export const SITE_NAME = 'Manhwa Imperial'

export const CHAPTERS_PER_SITEMAP = 1000

export const apiUrl = (path = '') => {
  const base = (API_BASE || '').replace(/\/$/, '')
  const p = String(path).replace(/^\//, '')
  return p ? `${base}/${p}` : base
}

export default API_BASE

const _baseHasApi = (API_BASE || '').replace(/\/$/, '').endsWith('/api')
const apiPrefix = _baseHasApi ? '' : 'api/'

export const ENDPOINTS = {
  auth: apiUrl(`${apiPrefix}auth`),
  users: apiUrl(`${apiPrefix}users`),
  series: apiUrl(`${apiPrefix}series`),
  chapters: apiUrl(`${apiPrefix}chapters`),
  comments: apiUrl(`${apiPrefix}comments`),
  webhooks: apiUrl(`${apiPrefix}webhooks`),
  collections: apiUrl(`${apiPrefix}collections`),
  requests: apiUrl(`${apiPrefix}requests`),
  bookmarks: apiUrl(`${apiPrefix}bookmarks`),
  genres: apiUrl(`${apiPrefix}genres`),
  search: apiUrl(`${apiPrefix}search`),
  admin: apiUrl(`${apiPrefix}admin`),
  upload: apiUrl(`${apiPrefix}upload`),
  spaces: apiUrl(`${apiPrefix}spaces`),
  progress: apiUrl(`${apiPrefix}progress`),
  achievements: apiUrl(`${apiPrefix}achievements`),
  donations: apiUrl(`${apiPrefix}donations`),
  stripe: apiUrl(`${apiPrefix}stripe`),
  presence: apiUrl(`${apiPrefix}presence`),
  track: apiUrl(`${apiPrefix}track`),
  wall: apiUrl(`${apiPrefix}wall`),
  notifications: apiUrl(`${apiPrefix}notifications`),
}

export const endpoint = (name, subpath = '') => {
  const base = ENDPOINTS[name]
  if (!base) throw new Error(`Endpoint desconocido: ${name}`)
  const s = String(subpath).replace(/^\/+|\/+$/g, '')
  return s ? `${base}/${s}` : base
}
