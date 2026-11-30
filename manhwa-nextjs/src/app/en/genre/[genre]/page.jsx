import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { filterAvailableSeriesForLang } from '@/utils/adultContent'
import { extractSeries, fetchInternalJson } from '@/lib/seo/serverFetch'
import { CANONICAL_GENRE_SLUGS, canonicalGenreSlug } from '@/lib/seo/genreRouting.mjs'
import ManhwaCover from '@/components/ManhwaCover'
import styles from '../../../(es)/genero/[genre]/GenrePage.module.css'

export const dynamic = 'force-dynamic'
export const revalidate = 3600
export const dynamicParams = true

const LABELS = {
  accion: ['Action', ['action', 'accion']], romance: ['Romance', ['romance']],
  fantasia: ['Fantasy', ['fantasy', 'fantasia']], drama: ['Drama', ['drama']],
  comedia: ['Comedy', ['comedy', 'comedia']], escolar: ['School', ['school', 'escolar']],
  'artes-marciales': ['Martial Arts', ['martial arts', 'martial-art', 'artes marciales']],
  terror: ['Horror', ['horror', 'terror']], 'ciencia-ficcion': ['Science Fiction', ['science fiction', 'sci-fi', 'ciencia ficcion']],
  aventura: ['Adventure', ['adventure', 'aventura']], supernatural: ['Supernatural', ['supernatural']],
  misterio: ['Mystery', ['mystery', 'misterio']], historico: ['Historical', ['historical', 'historico']],
  venganza: ['Revenge', ['revenge', 'venganza']], isekai: ['Isekai', ['isekai']], sistema: ['System', ['system', 'sistema']],
}

const normalize = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
const getChapters = (series) => Number(series?.chapterCount ?? series?.chaptersCount ?? series?.chapters_count ?? series?.totalChapters ?? 0)

async function getSeriesByGenre(aliases) {
  try {
    const payload = await fetchInternalJson('/spaces/manhwas', { revalidate: 3600, requireNonEmpty: true })
    return filterAvailableSeriesForLang(extractSeries(payload), 'en').filter((series) =>
      (Array.isArray(series.genres) ? series.genres : []).some((genre) => {
        const name = normalize(typeof genre === 'string' ? genre : genre?.name)
        return aliases.some((alias) => name === alias || name.includes(alias))
      })
    )
  } catch {
    return []
  }
}

export async function generateMetadata({ params, searchParams }) {
  const { genre } = await params
  const slug = canonicalGenreSlug(genre)
  const [name] = LABELS[slug] || []
  if (!name) return { title: 'Manhwa Genre | Manhwa Imperial' }
  const query = await searchParams
  const page = Number.parseInt(query?.page, 10)
  const suffix = Number.isFinite(page) && page > 1 ? `?page=${page}` : ''
  const title = `${name} Manhwa in English | Manhwa Imperial`
  const description = `Explore ${name.toLowerCase()} manhwa in English. Browse available series and chapters in the Manhwa Imperial catalog.`
  return {
    title, description,
    alternates: { canonical: `https://manhwaimperial.site/en/genre/${slug}${suffix}`, languages: { en: `https://manhwaimperial.site/en/genre/${slug}`, es: `https://manhwaimperial.site/genero/${slug}` } },
    openGraph: { title, description, type: 'website', url: `/en/genre/${slug}`, siteName: 'Manhwa Imperial', locale: 'en_US', images: [{ url: '/og-image.png', width: 1200, height: 630, alt: `${name} manhwa in English` }] },
    twitter: { card: 'summary_large_image', title, description, images: ['/og-image.png'] },
  }
}

export default async function EnglishGenrePage({ params, searchParams }) {
  const { genre } = await params
  const slug = canonicalGenreSlug(genre)
  const config = LABELS[slug]
  if (!config || !CANONICAL_GENRE_SLUGS.has(slug)) notFound()
  if (genre !== slug) redirect(`/en/genre/${slug}`)
  const [name, aliases] = config
  const query = await searchParams
  const requestedPage = Number.parseInt(query?.page, 10)
  const page = Number.isFinite(requestedPage) && requestedPage > 1 ? requestedPage : 1
  const perPage = 20
  const allSeries = await getSeriesByGenre(aliases)
  const totalPages = Math.ceil(allSeries.length / perPage)
  if (page > 1 && page > totalPages) notFound()
  const series = allSeries.slice((page - 1) * perPage, page * perPage)
  const canonical = `/en/genre/${slug}`
  const collection = {
    '@context': 'https://schema.org', '@type': 'CollectionPage', name: `${name} Manhwa in English`,
    description: `Browse ${name.toLowerCase()} manhwa in English.`, url: `https://manhwaimperial.site${canonical}`,
    inLanguage: 'en', numberOfItems: allSeries.length,
    mainEntity: { '@type': 'ItemList', itemListElement: series.slice(0, 10).map((item, index) => ({ '@type': 'ListItem', position: index + 1, item: { '@type': 'ComicSeries', name: item.title, url: `https://manhwaimperial.site/en/manhwa/${item.slug}` } })) },
  }
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(collection) }} />
    <main className={styles.pageWrapper}><div className={styles.content}>
      <h1 className={styles.pageTitle}>{name} Manhwa in English</h1>
      <p className={styles.introText}>Browse English-language manhwa in the {name.toLowerCase()} genre, with available series and chapters from our catalog.</p>
      {totalPages > 1 && <nav aria-label={`${name} manhwa pagination`} className={styles.pagination}>
        {page > 1 && <Link href={page === 2 ? canonical : `${canonical}?page=${page - 1}`}>Previous</Link>}
        <span>Page {page} of {totalPages}</span>
        {page < totalPages && <Link href={`${canonical}?page=${page + 1}`}>Next</Link>}
      </nav>}
      <section className={styles.manhwaSection}><h2 className={styles.sectionTitle}>{name} manhwa</h2>
        <div className={styles.manhwaGrid}>{series.length ? series.map((item) => <Link key={item.slug} href={`/en/manhwa/${item.slug}`} className={styles.seriesCard} title={item.title}>
          <div className={styles.coverWrapper}><ManhwaCover src={item} slug={item.slug} alt={item.title} className={styles.coverImage} /></div>
          <span className={styles.seriesTitle}>{item.title}</span>{getChapters(item) > 0 && <span className={styles.chapterCount}>{getChapters(item)} chapters</span>}
        </Link>) : <div className={styles.emptyState}><p>No English titles are currently listed for {name.toLowerCase()}. <Link href="/en/library" className={styles.link}>Browse the full library</Link></p></div>}</div>
      </section>
      <section className={styles.relatedSection}><h2 className={styles.sectionTitle}>Explore other genres</h2><div className={styles.genreGrid}>
        {Object.entries(LABELS).filter(([key]) => key !== slug).map(([key, [label]]) => <Link key={key} href={`/en/genre/${key}`} className={styles.genreLink}>{label}</Link>)}
      </div></section>
    </div></main>
  </>
}
