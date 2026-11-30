import HomeClient from '../../(es)/home/HomeClient'
import { endpoint, SITE_URL } from '../../../config'
import { generateFAQJsonLdForHome } from '@/lib/seo/jsonld'
import { filterAvailableSeriesForLang } from '@/utils/adultContent'


const defaultHeaders = {
  'Accept': 'application/json',
  'Origin': SITE_URL,
}

async function getInitialSeries() {
  try {
    const res = await fetch(endpoint('spaces', 'manhwas'), {
      headers: defaultHeaders,
      next: { revalidate: 300 },
    })
    if (!res.ok) return []
    const result = await res.json()
    return result.data?.series || result.series || []
  } catch {
    return []
  }
}

export const metadata = {
  title: 'Home - Read Manhwa Online Free',
  description: 'English recommendations will appear when series with available English chapters are added to the catalog.',
  alternates: {
    canonical: '/en/home',
    languages: {
      es: '/home',
      en: '/en/home',
    },
  },
}

export default async function EnHome() {
  const initialSeries = filterAvailableSeriesForLang(await getInitialSeries(), 'en')

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(generateFAQJsonLdForHome('en')) }}
      />
      <HomeClient initialSeries={initialSeries} lang="en" />
    </>
  )
}
