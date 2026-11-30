const adultWords = ['adult', 'hentai', 'smut', 'mature', 'ntr', 'milf', 'mujer mayor', 'madrastra', 'madre e hija', 'amigos con derechos', 'relacion secreta'];

export function languageOf(series) {
  const raw = String(series?.language || series?.lang || '').trim().toLowerCase().replace('_', '-');
  if (['en', 'eng', 'english', 'ingles', 'inglés'].includes(raw) || raw.startsWith('en-')) return 'en';
  if (['es', 'spa', 'esp', 'spanish', 'español', 'espanol', 'castellano'].includes(raw) || raw.startsWith('es-')) return 'es';
  return raw ? null : 'es';
}

export function validSeries(series, lang = 'es') {
  if (!series?.slug || !series?.title || languageOf(series) !== lang) return false;
  if (Number(series.chapterCount ?? series.chapter_count ?? series.chapters_count ?? 0) < 1) return false;
  if ([series.isAdult, series.is_adult, series.flags?.isAdult, series.flags?.is_adult].some((flag) => [true, 1, '1', 'true'].includes(flag))) return false;
  return !(Array.isArray(series.genres) ? series.genres : []).some((genre) => {
    const name = String(typeof genre === 'string' ? genre : genre?.name || '').toLowerCase();
    return adultWords.some((word) => name.includes(word));
  });
}

export function selectValidRows(candidates, lang, limit = 8, usedSlugs = new Set()) {
  const usedQueries = new Set();
  const selected = [];
  for (const row of Array.isArray(candidates) ? candidates : []) {
    if (selected.length >= limit) break;
    const query = String(row?.query || '').trim();
    const key = query.toLocaleLowerCase();
    if (!query || usedQueries.has(key)) continue;
    const local = new Set();
    const series = (Array.isArray(row.series) ? row.series : []).filter((item) => {
      const slug = String(item?.slug || '');
      if (!validSeries(item, lang) || local.has(slug) || usedSlugs.has(slug)) return false;
      local.add(slug);
      return true;
    }).slice(0, 10);
    if (series.length < 3) continue;
    series.forEach((item) => usedSlugs.add(String(item.slug)));
    usedQueries.add(key);
    selected.push({ ...row, title: row.title || query, query, series });
  }
  return selected;
}

export function buildCatalogFallback(catalog, lang, usedSlugs = new Set(), limit = 8) {
  const valid = (Array.isArray(catalog) ? catalog : []).filter((item) => validSeries(item, lang));
  const title = (es, en) => lang === 'en' ? en : es;
  const groups = [
    { title: title('Manhwas de 200 capítulos o más', 'Manhwas with 200 or more chapters'), list: valid.filter((s) => Number(s.chapterCount) >= 200) },
  ];
  const rows = [];
  for (const group of groups) {
    if (rows.length >= limit) break;
    const series = group.list.filter((item) => !usedSlugs.has(String(item.slug))).slice(0, 10);
    if (series.length < 3) continue;
    series.forEach((item) => usedSlugs.add(String(item.slug)));
    rows.push({ type: 'catalog_fallback', source: 'postgresql', title: group.title, query: group.title, series });
  }
  return rows;
}
