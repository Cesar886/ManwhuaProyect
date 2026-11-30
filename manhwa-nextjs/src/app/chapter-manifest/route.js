import { NextResponse } from 'next/server'

export async function GET(request) {
  const { searchParams } = new URL(request.url)
  const slug = searchParams.get('slug') || ''
  const chapter = searchParams.get('chapter') || ''

  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || !/^\d+(?:\.\d+)?$/.test(chapter)) {
    return NextResponse.json({ error: 'Capítulo inválido' }, { status: 400 })
  }

  const spacesUrl = (process.env.NEXT_PUBLIC_DO_SPACES_URL || '').replace(/\/+$/, '')
  if (!spacesUrl) {
    return NextResponse.json({ error: 'Almacenamiento no configurado' }, { status: 503 })
  }

  const paddedChapter = chapter.padStart(4, '0')
  try {
    const response = await fetch(`${spacesUrl}/${slug}/cap-${paddedChapter}/images.json`, {
      next: { revalidate: 3600 },
    })
    if (!response.ok) {
      // Spaces may answer 403 for a missing key when bucket listing is disabled.
      // Treat inaccessible/missing manifests as absent content, not a server failure.
      const status = response.status === 403 || response.status === 404 ? 404 : 502
      return NextResponse.json({ error: 'Capítulo no encontrado' }, { status })
    }
    const images = await response.json()
    if (!Array.isArray(images) || !images.every(image => typeof image === 'string')) {
      return NextResponse.json({ error: 'Manifiesto inválido' }, { status: 502 })
    }
    return NextResponse.json(images, {
      headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' },
    })
  } catch {
    return NextResponse.json({ error: 'No se pudo cargar el capítulo' }, { status: 502 })
  }
}
