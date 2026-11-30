import { fetchSeriesForSEO } from '@/lib/seo/fetchSeries'
import { generateComicSeriesJsonLd, generateBreadcrumbJsonLd } from '@/lib/seo/jsonld'
import { META_TEMPLATES, getImageAlt } from '@/lib/seo/constants'
import ManhwaDetail from './ManhwaDetailClient'
import { notFound } from 'next/navigation'
import { isAdultSeries, matchesLanguage } from '@/utils/adultContent'
import Link from 'next/link'
import ssrStyles from './ManhwaSSR.module.css'
import { canonicalGenreSlug } from '@/lib/seo/genres'

export const dynamic = 'force-dynamic'

export const revalidate = 3600

function getGenreNames(series) {
  const genres = Array.isArray(series?.genres) ? series.genres : []
  return genres.map(g => (typeof g === 'string' ? g : g?.name || '')).filter(Boolean).slice(0, 5)
}

function getChaptersPreview(series) {
  const chapters = Array.isArray(series?.chapters) ? series.chapters : []
  return chapters.slice().sort((a, b) => Number(a.number) - Number(b.number)).slice(0, 10)
}


const SITE_NAME = 'Manhwa Imperial'

/**
 * SEO Metadata para páginas de manhwa individual
 * 
 * Keywords objetivo:
 * - leer [título]
 * - [título] manhwa
 * - [título] en español
 * - manhwa de [género]
 */
export async function generateMetadata({ params }) {
  const { slug } = await params

  const series = await fetchSeriesForSEO(slug)

  if (!series) {
    notFound()
  }

  if (isAdultSeries(series)) {
    notFound()
  }

  // Gate por idioma: la ruta (es) solo debe mostrar series en español.
  // Series sin `language` se tratan como 'es' (legacy), así que pasan.
  if (!matchesLanguage(series, 'es')) {
    notFound()
  }

  // Usar template de meta tags optimizado para SEO
  const metaData = META_TEMPLATES.manhwa(series)
  const title = series.title || slug.replace(/-/g, ' ')
  const coverUrl = series.cover_url || series.cover_url_web || series.cover_url_tmo || series.cover_url_oni || series.coverUrl || series.coverUrlWeb || series.coverUrlTmo || series.coverUrlOni || series.cover || series.image || null

  return {
    title: { absolute: metaData.title },
    description: metaData.description,
    alternates: {
      canonical: `https://manhwaimperial.site/manhwa/${slug}`,
      languages: {
        'es': `https://manhwaimperial.site/manhwa/${slug}`,
        'en': `https://manhwaimperial.site/en/manhwa/${slug}`,
        'x-default': `https://manhwaimperial.site/manhwa/${slug}`,
      },
    },
    openGraph: {
      title: metaData.title,
      description: metaData.description,
      type: 'book',
      url: `/manhwa/${slug}`,
      siteName: SITE_NAME,
      locale: 'es_ES',
      ...(coverUrl && {
        images: [{
          url: coverUrl,
          width: 460,
          height: 640,
          alt: getImageAlt.cover(title),
        }],
      }),
    },
    twitter: {
      card: 'summary_large_image',
      title: metaData.title,
      description: metaData.description,
      ...(coverUrl && { images: [coverUrl] }),
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        'max-image-preview': 'large',
        'max-snippet': -1,
      },
    },
  }
}

export default async function ManhwaDetailPage({ params }) {
  const { slug } = await params

  const series = await fetchSeriesForSEO(slug)

  if (!series) {
    notFound()
  }

  if (isAdultSeries(series)) {
    notFound()
  }

  // Gate por idioma: la ruta (es) solo debe mostrar series en español.
  // Series sin `language` se tratan como 'es' (legacy), así que pasan.
  if (!matchesLanguage(series, 'es')) {
    notFound()
  }

  // Generar JSON-LD schemas para SEO
  const comicJsonLd = generateComicSeriesJsonLd(series)
  const breadcrumbJsonLd = generateBreadcrumbJsonLd([
    { name: 'Inicio', url: '/home' },
    { name: 'Biblioteca de Manhwas', url: '/biblioteca' },
    { name: `${series?.title || slug.replace(/-/g, ' ')} Manhwa`, url: `/manhwa/${slug}` },
  ])

  return (
    <>
      {/* Schema.org: ComicSeries */}
      {comicJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(comicJsonLd) }}
        />
      )}
      {/* Schema.org: BreadcrumbList */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <ManhwaDetail initialSeries={series} />

      {/* ──────────────────────────────────────────────────────────────── */}
      {/* SSR editorial sections — visible to AI crawlers & text parsers  */}
      {/* Positioned after the interactive client component               */}
      {/* ──────────────────────────────────────────────────────────────── */}

      {getGenreNames(series).length > 0 && (
        <nav className={ssrStyles.genreTags} aria-label="Géneros">
          {getGenreNames(series).map(g => <Link key={g} href={`/genero/${canonicalGenreSlug(g)}`} className={ssrStyles.genreTag}>{g}</Link>)}
        </nav>
      )}

      {/* Primeros capítulos — ayuda a los crawlers a descubrir URLs de capítulos */}
      {getChaptersPreview(series).length > 0 && (
        <section className={ssrStyles.ssrSection} aria-label="Capítulos disponibles">
          <h2 className={ssrStyles.sectionTitle}>Primeros capítulos de {series?.title}</h2>
          <ol className={ssrStyles.chapterList}>
            {getChaptersPreview(series).map(ch => (
              <li key={ch.number}>
                <Link
                  href={`/manhwa/${slug}/capitulo/${ch.number}`}
                  className={ssrStyles.chapterLink}
                >
                  {ch.title ? `Cap. ${ch.number}: ${ch.title}` : `Capítulo ${ch.number}`}
                </Link>
              </li>
            ))}
          </ol>
          {(series?.chapterCount ?? 0) > 10 && (
            <Link href={`/manhwa/${slug}`} className={ssrStyles.viewAllLink}>
              Ver todos los capítulos →
            </Link>
          )}
        </section>
      )}
    </>
  )
}
