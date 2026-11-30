import Link from 'next/link'
import styles from '../../(es)/genero/[genre]/GenrePage.module.css'

const genres = [
  ['Action', 'accion'], ['Romance', 'romance'], ['Fantasy', 'fantasia'], ['Drama', 'drama'],
  ['Comedy', 'comedia'], ['School', 'escolar'], ['Martial Arts', 'artes-marciales'],
  ['Horror', 'terror'], ['Science Fiction', 'ciencia-ficcion'], ['Adventure', 'aventura'],
  ['Supernatural', 'supernatural'], ['Mystery', 'misterio'], ['Historical', 'historico'],
  ['Revenge', 'venganza'], ['Isekai', 'isekai'], ['System', 'sistema'],
]

export const metadata = {
  title: 'Manhwa Genres in English | Manhwa Imperial',
  description: 'Explore English manhwa by genre, including action, romance, fantasy, martial arts, and more.',
  alternates: { canonical: 'https://manhwaimperial.site/en/genre', languages: { en: 'https://manhwaimperial.site/en/genre', es: 'https://manhwaimperial.site/genero' } },
  openGraph: { title: 'Manhwa Genres in English | Manhwa Imperial', description: 'Explore English manhwa by genre.', type: 'website', url: '/en/genre', siteName: 'Manhwa Imperial', locale: 'en_US', images: [{ url: '/og-image.png', width: 1200, height: 630 }] },
  twitter: { card: 'summary_large_image', title: 'Manhwa Genres | Manhwa Imperial', description: 'Explore English manhwa by genre.', images: ['/og-image.png'] },
}

export default function EnglishGenresPage() {
  return <main className={styles.pageWrapper}><div className={styles.content}>
    <h1 className={styles.pageTitle}>Browse manhwa by genre</h1>
    <p className={styles.introText}>Explore the English catalog by genre and find your next series to read.</p>
    <nav aria-label="Manhwa genres" className={styles.genreGrid}>
      {genres.map(([name, slug]) => <Link key={slug} href={`/en/genre/${slug}`} className={styles.genreLink}>{name}</Link>)}
    </nav>
  </div></main>
}
