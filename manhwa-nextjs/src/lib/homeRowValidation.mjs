const adultWords = ['adult', 'hentai', 'smut', 'mature', 'ntr', 'milf', 'mujer mayor', 'madrastra', 'madre e hija', 'amigos con derechos', 'relacion secreta'];

export function languageOf(series) {
  const raw = String(series?.language || series?.lang || '').trim().toLowerCase().replace('_', '-');
  if (['en', 'eng', 'english', 'ingles', 'inglés'].includes(raw) || raw.startsWith('en-')) return 'en';
  if (['es', 'spa', 'esp', 'spanish', 'español', 'espanol', 'castellano'].includes(raw) || raw.startsWith('es-')) return 'es';
  return raw ? null : 'es';
}

export function validSeries(series, lang = 'es') {
  if (!series?.slug || !series?.title || languageOf(series) !== lang) return false;
  if (Number(series.chapterCount ?? series.chapter_count ?? series.chaptersCount ?? series.chapters_count ?? series.totalChapters ?? series.total_chapters ?? 0) < 1) return false;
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

export function buildReadingRows(catalog, readingSlugs, lang = 'es', usedSlugs = new Set(), limit = 2) {
  const valid = (Array.isArray(catalog) ? catalog : []).filter((item) => validSeries(item, lang));
  const bySlug = new Map(valid.map((item) => [String(item.slug), item]));
  const read = [...new Set((Array.isArray(readingSlugs) ? readingSlugs : [])
    .map((slug) => String(slug || '').trim()).filter(Boolean))].slice(0, 8);
  const readSet = new Set(read);
  const normalize = (value) => String(value || '').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const genresOf = (item) => (Array.isArray(item?.genres) ? item.genres : [])
    .map((genre) => String(typeof genre === 'string' ? genre : genre?.name || '').trim())
    .filter(Boolean);
  const scores = new Map();
  read.forEach((slug, index) => {
    const series = bySlug.get(slug);
    if (!series) return;
    for (const name of genresOf(series)) {
      const key = normalize(name);
      if (!key) continue;
      const current = scores.get(key) || { name, score: 0 };
      current.score += read.length - index;
      scores.set(key, current);
    }
  });

  const rows = [];
  for (const [key, { name }] of [...scores].sort((a, b) => b[1].score - a[1].score)) {
    if (rows.length >= limit) break;
    const series = valid.filter((item) => !readSet.has(String(item.slug))
      && !usedSlugs.has(String(item.slug))
      && genresOf(item).some((genre) => normalize(genre) === key)).slice(0, 10);
    if (series.length < 3) continue;
    series.forEach((item) => usedSlugs.add(String(item.slug)));
    const title = lang === 'en' ? `${name} based on your reading` : `${name} según tus lecturas`;
    rows.push({ type: 'reading_genre', source: 'reading_history', title,
      query: lang === 'en' ? `${name} manhwa` : `Manhwas de ${name}`, series });
  }
  return rows;
}

export function buildCatalogFallback(catalog, lang, usedSlugs = new Set(), limit = 8) {
  const valid = (Array.isArray(catalog) ? catalog : []).filter((item) => validSeries(item, lang));
  const title = (es, en) => lang === 'en' ? en : es;
  const chapterCount = (series) => Number(
    series.chapterCount ?? series.chapter_count ?? series.chaptersCount ??
    series.chapters_count ?? series.totalChapters ?? series.total_chapters ?? 0
  );
  const normalizeGenre = (genre) => String(typeof genre === 'string' ? genre : genre?.name || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const genreGroups = lang === 'en'
    ? [
      ['Action', ['action', 'accion']], ['Fantasy', ['fantasy', 'fantasia']],
      ['Martial Arts', ['martial arts', 'martial-art', 'artes marciales']],
      ['Romance', ['romance']], ['Adventure', ['adventure', 'aventura']],
      ['Drama', ['drama']], ['Comedy', ['comedy', 'comedia']], ['Isekai', ['isekai']],
    ]
    : [
      ['Acción', ['accion', 'action']], ['Fantasía', ['fantasia', 'fantasy']],
      ['Artes marciales', ['artes marciales', 'martial arts', 'martial-art']],
      ['Romance', ['romance']], ['Aventura', ['aventura', 'adventure']],
      ['Drama', ['drama']], ['Comedia', ['comedia', 'comedy']], ['Isekai', ['isekai']],
    ];
  const groups = [
    { title: title('Manhwas de 200 capítulos o más', 'Manhwas with 200 or more chapters'), list: valid.filter((s) => chapterCount(s) >= 200) },
    { title: title('Manhwas de 50 a 199 capítulos', 'Manhwas with 50 to 199 chapters'), list: valid.filter((s) => chapterCount(s) >= 50 && chapterCount(s) < 200) },
    { title: title('Manhwas de menos de 50 capítulos', 'Manhwas with fewer than 50 chapters'), list: valid.filter((s) => chapterCount(s) < 50) },
    ...genreGroups.map(([name, aliases]) => ({
      title: title(`Manhwas de ${name.toLowerCase()}`, `${name} manhwa`),
      list: valid.filter((series) => (Array.isArray(series.genres) ? series.genres : []).some((genre) => {
        const normalized = normalizeGenre(genre);
        return aliases.some((alias) => normalized === alias || normalized.includes(alias));
      })),
    })),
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
