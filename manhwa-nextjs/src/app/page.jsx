import Home from './(es)/home/page'
import { META_TEMPLATES } from '@/lib/seo/constants'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: { absolute: META_TEMPLATES.home.title },
  description: META_TEMPLATES.home.description,
  openGraph: {
    title: META_TEMPLATES.home.title,
    description: META_TEMPLATES.home.description,
    type: 'website',
    url: '/',
    locale: 'es_MX',
    siteName: 'Manhwa Imperial',
    images: [{
      url: '/og-image.png',
      width: 1200,
      height: 630,
      alt: 'Manhwa Imperial - Leer manhwa en español',
    }],
  },
  twitter: {
    card: 'summary_large_image',
    title: META_TEMPLATES.home.title,
    description: META_TEMPLATES.home.description,
    images: ['/og-image.png'],
  },
}

export default Home
