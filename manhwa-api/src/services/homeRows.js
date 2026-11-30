const { query } = require('../config/database');

function languageOf(series) {
    const raw = String(series?.language || '').trim().toLowerCase().replace('_', '-');
    if (['en', 'eng', 'english', 'ingles', 'inglés'].includes(raw) || raw.startsWith('en-')) return 'en';
    if (['es', 'spa', 'esp', 'spanish', 'español', 'espanol', 'castellano'].includes(raw) || raw.startsWith('es-')) return 'es';
    return raw ? null : 'es';
}

const ADULT_WORDS = ['adult', 'hentai', 'smut', 'mature', 'ntr', 'milf', 'mujer mayor', 'madrastra', 'madre e hija', 'amigos con derechos', 'relacion secreta'];
function validSeries(series, lang, adultMode = false) {
    if (!series?.slug || !series?.title || languageOf(series) !== lang) return false;
    if (Number(series.chapter_count) < 1 || series.deleted_at) return false;
    if (!adultMode && series.is_adult) return false;
    if (!adultMode && (series.genres || []).some((genre) => ADULT_WORDS.some((word) => String(genre).toLowerCase().includes(word)))) return false;
    return true;
}

async function loadSeriesBySlugs(slugs) {
    if (!slugs.length) return new Map();
    const result = await query(`
        SELECT s.id, s.slug, s.title, s.language, s.is_adult,
               COALESCE(NULLIF(COUNT(c.id), 0), s.chapter_count) AS chapter_count,
               s.deleted_at, s.content_type, s.cover_url, s.cover_url_web,
               s.cover_url_tmo, s.cover_url_oni, s.status,
               COALESCE(array_agg(g.name) FILTER (WHERE g.name IS NOT NULL), '{}') AS genres
        FROM series s
        LEFT JOIN chapters c ON c.series_id = s.id AND c.is_published = true
        LEFT JOIN series_genres sg ON sg.series_id = s.id
        LEFT JOIN genres g ON g.id = sg.genre_id
        WHERE s.slug = ANY($1::text[])
        GROUP BY s.id`, [slugs]);
    return new Map(result.rows.map((row) => [row.slug, row]));
}

function toCard(s) {
    return {
        id: s.id, slug: s.slug, title: s.title, language: s.language,
        isAdult: s.is_adult, chapterCount: s.chapter_count, genres: s.genres,
        contentType: s.content_type, status: s.status,
        cover_url: s.cover_url, cover_url_web: s.cover_url_web,
        cover_url_tmo: s.cover_url_tmo, cover_url_oni: s.cover_url_oni,
    };
}

function chooseRows(candidates, catalog, lang, adultMode = false) {
    const used = new Set();
    const rows = [];
    const discarded = [];
    for (const type of ['popular', 'similar']) {
        let selected = 0;
        for (const row of candidates.filter((candidate) => candidate.row_type === type)) {
            if (selected >= 5) break;
            const origin = type === 'similar' ? catalog.get(row.origin_slug) : null;
            if (type === 'similar' && (!origin || !validSeries(origin, lang, adultMode))) {
                discarded.push({ type, reason: 'invalid_origin' });
                continue;
            }
            const title = type === 'similar'
                ? `${lang === 'en' ? 'Similar to' : 'Similares a'} ${origin.title}`
                : String(row.display_title || '').trim();
            if (!title) {
                discarded.push({ type, reason: 'missing_approved_title' });
                continue;
            }
            const local = new Set();
            const series = (row.series_slugs || []).map((slug) => catalog.get(slug)).filter((item) => {
                const slug = item?.slug;
                if (!validSeries(item, lang, adultMode) || slug === origin?.slug || used.has(slug) || local.has(slug)) return false;
                local.add(slug);
                return true;
            }).slice(0, 8);
            if (series.length < 3) {
                discarded.push({ type, reason: 'below_three_after_filters', count: series.length });
                continue;
            }
            series.forEach((item) => used.add(item.slug));
            rows.push({ type, title, query: row.query_text, count: row.source_count,
                originTitle: origin?.title || null, originTitleVerified: !!origin, series: series.map(toCard) });
            selected++;
        }
    }
    const interleaved = [];
    for (let i = 0; i < 5; i++) {
        const popular = rows.filter((row) => row.type === 'popular')[i];
        const similar = rows.filter((row) => row.type === 'similar')[i];
        if (popular) interleaved.push(popular);
        if (similar) interleaved.push(similar);
    }
    return { data: interleaved, complete: interleaved.length === 10, discarded };
}

async function selectHomeRows(lang, adultMode = false, preferred = []) {
    const stored = await query(`SELECT * FROM home_public_rows
        WHERE lang = $1 AND adult_mode = $2
          AND (query_key LIKE 'saved-ai:%' OR query_key LIKE 'saved-vector:%')
        ORDER BY priority ASC, last_good_at DESC`, [lang, adultMode]);
    const candidates = preferred.length ? preferred : stored.rows;
    const slugs = [...new Set(candidates.flatMap((row) => [...(row.series_slugs || []), row.origin_slug].filter(Boolean)))];
    const catalog = await loadSeriesBySlugs(slugs);
    return chooseRows(candidates, catalog, lang, adultMode);
}

module.exports = { languageOf, validSeries, loadSeriesBySlugs, chooseRows, selectHomeRows };
