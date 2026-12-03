'use client'

import Link from 'next/link'
import { useOnlineStatus } from '@/hooks/useOnlineStatus'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import { IconWifiOff, IconX } from '@tabler/icons-react'

/**
 * Banner que aparece cuando el usuario pierde conexión.
 * Se monta en el layout principal (MainLayout o providers).
 */
export default function OfflineBanner() {
  const isOnline = useOnlineStatus()
  const pathname = usePathname() || ''
  const [dismissed, setDismissed] = useState(false)

  const isDownloadsPage = pathname === '/mis-descargas' || pathname === '/en/mis-descargas'
  const isDownloadedChapter = /^\/((en)\/)?manhwa\/[^/]+\/(capitulo|chapter)\/[^/]+/.test(pathname)

  if (isOnline || dismissed || isDownloadsPage || isDownloadedChapter) return null

  return (
    <div
      role="alert"
      style={{
        position: 'fixed',
        bottom: '1rem',
        left: '1rem',
        right: 'auto',
        zIndex: 9999,
        background: 'linear-gradient(135deg, #dc2626, #b91c1c)',
        color: '#fff',
        padding: '0.65rem 1rem',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '0.65rem',
        fontSize: '0.9rem',
        fontWeight: 500,
        boxShadow: '0 -2px 12px rgba(0,0,0,0.3)',
      }}
    >
      <IconWifiOff size={21} />
      <span>Sin conexión</span>
      <Link href="/mis-descargas" style={{ color: '#fff', textDecoration: 'underline' }}>Mis descargas</Link>
      <button
        type="button"
        aria-label="Cerrar aviso de conexión"
        onClick={() => setDismissed(true)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          margin: '-0.25rem -0.5rem -0.25rem 0',
          padding: '0.25rem',
          border: 0,
          background: 'transparent',
          color: 'inherit',
          cursor: 'pointer',
        }}
      >
        <IconX size={20} aria-hidden="true" />
      </button>
    </div>
  )
}
