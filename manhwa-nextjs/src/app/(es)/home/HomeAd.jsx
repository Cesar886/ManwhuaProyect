'use client'

import { useEffect, useRef } from 'react'
import { useAuth } from '@/contexts/AuthContext'

const AD_SCRIPT_URL = 'https://bauval.org/22/280fe1a5410d7ce5594949258d04c1ed'

export default function HomeAd() {
  const containerRef = useRef(null)
  const auth = useAuth()
  const user = auth?.user
  const premiumUntil = user?.premiumUntil ?? user?.premium_until
  const isVip = user?.role === 'vip'
    || (Boolean(user?.isPremium || user?.is_premium || user?.premium || user?.vip || user?.isVip)
      && (!premiumUntil || new Date(premiumUntil) > new Date()))
  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin'
  const shouldHideAd = Boolean(auth?.loading || isVip || isAdmin)

  useEffect(() => {
    if (shouldHideAd) return undefined
    const container = containerRef.current
    if (!container) return undefined

    let cancelled = false
    let script = null
    let timeoutId = null
    let finishLoad = null

    // The provider reads and deletes window.atOptions while executing. Queue
    // placements so concurrently mounted ads cannot consume each other's config.
    const previousAd = window.__manhwaAdQueue || Promise.resolve()
    const currentAd = previousAd.catch(() => {}).then(() => new Promise((resolve) => {
      if (cancelled || !container.isConnected) return resolve()

      window.atOptions = {
        key: '280fe1a5410d7ce5594949258d04c1ed',
        format: 'iframe',
        height: 60,
        width: 468,
        params: {},
      }

      script = document.createElement('script')
      script.async = false
      script.setAttribute('data-cfasync', 'false')
      script.src = AD_SCRIPT_URL

      const finish = () => {
        if (timeoutId) window.clearTimeout(timeoutId)
        resolve()
      }
      finishLoad = finish
      script.addEventListener('load', finish, { once: true })
      script.addEventListener('error', finish, { once: true })
      timeoutId = window.setTimeout(finish, 15000)
      container.appendChild(script)
    }))
    window.__manhwaAdQueue = currentAd

    return () => {
      cancelled = true
      finishLoad?.()
      script?.remove()
      container.replaceChildren()
    }
  }, [shouldHideAd])

  if (shouldHideAd) return null

  return (
    <div
      ref={containerRef}
      aria-label="Anuncio"
      style={{ display: 'flex', justifyContent: 'center', width: '100%', minHeight: 60, margin: '20px 0', overflow: 'hidden' }}
    />
  )
}
