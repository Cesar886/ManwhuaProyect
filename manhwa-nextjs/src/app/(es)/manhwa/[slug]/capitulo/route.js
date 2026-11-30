import { NextResponse } from 'next/server'

export async function GET(request, { params }) {
  const { slug } = await params
  const origin = process.env.NODE_ENV === 'production'
    ? 'https://manhwaimperial.site'
    : request.url
  return NextResponse.redirect(new URL(`/manhwa/${encodeURIComponent(slug)}`, origin), 308)
}
