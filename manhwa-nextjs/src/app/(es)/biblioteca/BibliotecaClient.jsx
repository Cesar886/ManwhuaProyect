"use client";

import { useState, useMemo, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import {
    Container, Center, Text, Group,
    Stack, Button, Box, Transition, Card
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconChevronLeft, IconChevronRight, IconChevronsLeft, IconChevronsRight } from '@tabler/icons-react';
import { IconBook, IconRefresh, IconCrown } from '@tabler/icons-react';
import Header from '@/components/Header';
import FiltersPanel from '@/components/FiltersPanel';

// Componente de Paginación personalizado para evitar conflictos con Next.js 15
function CustomPagination({ value, onChange, total, color = "cyan", lang = 'es' }) {
    const t = getTranslations(lang).biblioteca;
    const isMobile = useMediaQuery('(max-width: 600px)');
    const btnSize = isMobile ? 30 : 36;
    const showPages = isMobile ? 3 : 5;

    const getVisiblePages = () => {
        const pages = [];
        let start = Math.max(1, value - Math.floor(showPages / 2));
        let end = Math.min(total, start + showPages - 1);

        if (end - start + 1 < showPages) {
            start = Math.max(1, end - showPages + 1);
        }

        for (let i = start; i <= end; i++) {
            pages.push(i);
        }
        return pages;
    };

    const buttonStyle = (isActive) => ({
        minWidth: btnSize,
        height: btnSize,
        borderRadius: '50%',
        border: 'none',
        cursor: 'pointer',
        fontWeight: isActive ? 600 : 400,
        fontSize: isMobile ? '0.8rem' : '0.875rem',
        backgroundColor: isActive ? `var(--mantine-color-${color}-6)` : 'transparent',
        color: isActive ? 'white' : 'var(--mantine-color-dimmed)',
        transition: 'all 0.2s ease',
    });

    const navButtonStyle = (disabled) => ({
        minWidth: btnSize,
        height: btnSize,
        borderRadius: '50%',
        border: 'none',
        cursor: disabled ? 'not-allowed' : 'pointer',
        backgroundColor: 'transparent',
        color: disabled ? 'var(--mantine-color-gray-6)' : 'var(--mantine-color-dimmed)',
        opacity: disabled ? 0.5 : 1,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        transition: 'all 0.2s ease',
    });

    const iconSize = isMobile ? 15 : 18;

    return (
        <Group gap={isMobile ? 2 : 4} wrap="nowrap">
            <button
                style={navButtonStyle(value === 1)}
                onClick={() => value > 1 && onChange(1)}
                disabled={value === 1}
                aria-label={t.firstPage}
            >
                <IconChevronsLeft size={iconSize} />
            </button>
            <button
                style={navButtonStyle(value === 1)}
                onClick={() => value > 1 && onChange(value - 1)}
                disabled={value === 1}
                aria-label={t.previousPage}
            >
                <IconChevronLeft size={iconSize} />
            </button>

            {getVisiblePages().map((page) => (
                <button
                    key={page}
                    style={buttonStyle(page === value)}
                    onClick={() => onChange(page)}
                    aria-label={t.pageN.replace('{n}', page)}
                    aria-current={page === value ? 'page' : undefined}
                >
                    {page}
                </button>
            ))}

            <button
                style={navButtonStyle(value === total)}
                onClick={() => value < total && onChange(value + 1)}
                disabled={value === total}
                aria-label={t.nextPage}
            >
                <IconChevronRight size={iconSize} />
            </button>
            <button
                style={navButtonStyle(value === total)}
                onClick={() => value < total && onChange(total)}
                disabled={value === total}
                aria-label={t.lastPage}
            >
                <IconChevronsRight size={iconSize} />
            </button>
        </Group>
    );
}

import classes from './Biblioteca.module.css';

// Usar la utilidad centralizada para detectar contenido adulto
import { isAdultSeries, hasAvailableChapters, filterByLanguage } from '@/utils/adultContent';

const getSeriesTypeLabel = (series) => {
        const rawType =
                series?.type ||
                series?.seriesType ||
                series?.series_type ||
                series?.contentType ||
                series?.content_type ||
                series?.format ||
                series?.mediaType ||
                series?.media_type ||
                series?.origin;

        if (!rawType || typeof rawType !== 'string') return 'Manhwa';

        const normalized = rawType.trim().toLowerCase();
        if (normalized.includes('manhua')) return 'Manhua';
        if (normalized.includes('webtoon')) return 'Webtoon';
        if (normalized.includes('comic')) return 'Comic';
        if (normalized.includes('novel')) return 'Novela';
        return rawType.trim().charAt(0).toUpperCase() + rawType.trim().slice(1);
};

const getSeriesChapterCount = (series) => {
        const directCount = Number(
                series?.chapterCount ??
                series?.chaptersCount ??
                series?.chapters_count ??
                series?.totalChapters ??
                series?.total_chapters ??
                series?.chapter_total ??
                0
        );

        if (Number.isFinite(directCount) && directCount > 0) return directCount;
        if (Array.isArray(series?.chapters)) return series.chapters.length;
        return 0;
};
import { PremiumSkeletonGrid } from '@/components/PremiumSkeleton';
import { useSpaces } from '@/hooks/useSpaces';
import { slugifyQuery } from '@/hooks/useIA';
import { normalizeImageUrl } from '@/utils/imageUtils';
import ManhwaCover from '@/components/ManhwaCover';
import dynamic from 'next/dynamic';
import homeStyles from '../home/Home.module.css';
import { getLocalizedPath } from '@/utils/i18nRoutes';
import { getTranslations } from '@/i18n/translations';
import { useAuth } from '@/contexts/AuthContext';
import { getRecentProgress } from '@/api/progress';
import { getBookmarks } from '@/api/requests';
import { getLastViewedSeries } from '@/utils/lastViewed';
import { getSearchHistory, historyNamespace } from '@/utils/iaSearchHistory';
import { sortForReader, sortNewest } from '@/lib/libraryCatalog.mjs';
import { filterLibrarySeries, sortLibrarySeries } from '@/lib/libraryFilters.mjs';
const ChatIA = dynamic(() => import('@/components/ia-minicpm'), { ssr: false });

/**
 * BibliotecaClient — Componente cliente para la página de Biblioteca.
 * 
 * Recibe `initialSeries` del Server Component (SSR) para que los
 * crawlers que no ejecutan JavaScript (OpenAI, Perplexity, etc.)
 * vean el contenido completo en el HTML inicial.
 * 
 * Si no hay datos SSR (raro), hace fallback a carga client-side.
 */
export default function BibliotecaClient({ initialSeries = [], lang = 'es' }) {
    const t = getTranslations(lang).biblioteca;
    const [currentPage, setCurrentPage] = useState(1);
    const [catalogTab, setCatalogTab] = useState('for-you');
    const [appliedFilters, setAppliedFilters] = useState(null);
    const [filterResetKey, setFilterResetKey] = useState(0);
    const [readerSignals, setReaderSignals] = useState({ owner: null, searches: [], readingSlugs: [], favoriteSlugs: [], aiRows: [] });
    const { user, loading: authLoading } = useAuth();
    const userId = user?.id;
    const readerOwner = historyNamespace(userId ? { id: userId } : null, false);
    const [isInitialLoad, setIsInitialLoad] = useState(initialSeries.length === 0);
    const [navigatingToIA, setNavigatingToIA] = useState(false);
    const [mounted, setMounted] = useState(false);
    const itemsPerPage = 32;
    const gridTopRef = useRef(null);
    const catalogTabsRef = useRef(null);
    const catalogIndicatorRef = useRef(null);
    const router = useRouter();
    const pathname = usePathname();

    // 1. Hooks de Datos (IA ya no se usa inline — redirige a /busqueda-ia)

    // Solo usar el hook de Spaces como fallback si no hay datos SSR
    const {
        series: spacesData,
        loading: spacesLoading,
        error: spacesError,
        refresh,
        isFromCache
    } = useSpaces({ enabled: initialSeries.length === 0 });

    // 2. Memoización de Datos Base
    // Preferir datos SSR sobre datos del hook (más rápido y más fresh para SEO)
    const seriesData = useMemo(() => {
        // Si el hook no cargó todavía, usar datos SSR
        if (!spacesData || spacesData.length === 0) return initialSeries;

        // Cuando spacesData llega (puede venir de caché sin coverUrlWeb),
        // parchamos los covers desde initialSeries para evitar que desaparezcan
        const initialMap = new Map(initialSeries.map(s => [s.slug, s]));

        return spacesData.map(s => {
            // Si spacesData no trae cover para esta serie, rescatar de initialSeries
            const init = initialMap.get(s.slug);
            if (!init) return s;
            return {
                ...s,
                cover:       s.cover       || init.cover,
                coverUrl:    s.coverUrl    || init.coverUrl,
                cover_url:   s.cover_url   || init.cover_url,
                coverUrlWeb: s.coverUrlWeb || init.coverUrlWeb,
                cover_url_web: s.cover_url_web || init.cover_url_web,
                coverUrlTmo: s.coverUrlTmo || init.coverUrlTmo,
                cover_url_tmo: s.cover_url_tmo || init.cover_url_tmo,
                coverUrlOni: s.coverUrlOni || init.coverUrlOni,
                cover_url_oni: s.cover_url_oni || init.cover_url_oni,
            };
        });
    }, [spacesData, initialSeries]);

    useEffect(() => {
        if (authLoading) return undefined;
        let cancelled = false;
        const owner = readerOwner;
        const loadSignals = async () => {
            const searches = getSearchHistory(8, { lang, namespace: owner });
            let readingSlugs = [];
            let favoriteSlugs = [];
            if (userId) {
                const [progress, bookmarks] = await Promise.all([
                    getRecentProgress(20).catch(() => []),
                    getBookmarks({ page: 1, limit: 50 }).catch(() => null),
                ]);
                readingSlugs = (Array.isArray(progress) ? progress : []).map((entry) => entry?.series?.slug || entry?.slug).filter(Boolean);
                favoriteSlugs = (bookmarks?.data?.bookmarks || []).map((entry) => entry?.series?.slug).filter(Boolean);
            } else {
                readingSlugs = [getLastViewedSeries()?.slug].filter(Boolean);
            }
            if (!cancelled) setReaderSignals({ owner, searches, readingSlugs, favoriteSlugs, aiRows: [] });
            if (!searches.length) return;
            try {
                const response = await fetch(`/api/personalized-home?lang=${lang}`, {
                    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Lang': lang },
                    credentials: 'same-origin', cache: 'no-store',
                    body: JSON.stringify({ history: searches, readingSlugs, lang }),
                });
                if (!response.ok) return;
                const json = await response.json();
                if (!cancelled) setReaderSignals({ owner, searches, readingSlugs, favoriteSlugs, aiRows: Array.isArray(json?.data) ? json.data : [] });
            } catch { /* Usar coincidencias locales de búsquedas y géneros. */ }
        };
        loadSignals();
        return () => { cancelled = true; };
    }, [lang, userId, authLoading, readerOwner]);

    // 3. Lógica de Filtrado
    const searchParams = useSearchParams();
    const querySearch = searchParams.get('search') || '';

    const filteredSeries = useMemo(() => {
        // Excluir contenido adulto. Si chapterCount viene desincronizado en 0,
        // mantener fallback para no vaciar toda la biblioteca.
        const nonAdultSeries = seriesData.filter((s) => !isAdultSeries(s));
        const withAvailableChapters = nonAdultSeries.filter((s) => hasAvailableChapters(s));
        const raw = withAvailableChapters.length > 0 ? withAvailableChapters : nonAdultSeries;
        // Filtrar por idioma según la URL (/en → 'en', / → 'es')
        const base = appliedFilters?.idioma?.length ? raw : filterByLanguage(raw, lang);

        // Si hay query `search` en la URL, filtrar por título (case-insensitive)
        const searched = querySearch.trim()
            ? base.filter((s) => (s.title || '').toLowerCase().includes(querySearch.trim().toLowerCase()))
            : base;
        return appliedFilters ? filterLibrarySeries(searched, appliedFilters) : searched;
    }, [seriesData, querySearch, lang, appliedFilters]);

    const orderedSeries = useMemo(() => {
        const signals = !authLoading && readerSignals.owner === readerOwner
            ? readerSignals : { searches: [], readingSlugs: [], favoriteSlugs: [], aiRows: [] };
        const tabOrder = catalogTab === 'new'
            ? sortNewest(filteredSeries)
            : sortForReader(filteredSeries, signals.searches, signals.readingSlugs, signals.aiRows, signals.favoriteSlugs);
        return appliedFilters ? sortLibrarySeries(tabOrder, appliedFilters.orden) : tabOrder;
    }, [filteredSeries, catalogTab, readerSignals, appliedFilters, authLoading, readerOwner]);

    // 4. Memoización de Paginación
    // Evita recalcular tajadas de array en cada render si los datos no cambian
    const paginatedSeries = useMemo(() => {
        const start = (currentPage - 1) * itemsPerPage;
        return orderedSeries.slice(start, start + itemsPerPage);
    }, [orderedSeries, currentPage]);

    const totalPages = Math.ceil(orderedSeries.length / itemsPerPage);
    // Las pestañas se montan después del skeleton cuando no hay datos SSR.
    const isLoading = isInitialLoad && initialSeries.length === 0;
    const hasError = spacesError && seriesData.length === 0;

    useLayoutEffect(() => {
        const tabs = catalogTabsRef.current;
        const indicator = catalogIndicatorRef.current;
        if (!tabs || !indicator) return undefined;

        const updateIndicator = () => {
            const activeTab = tabs.querySelector('[aria-selected="true"]');
            if (!activeTab) return;
            indicator.style.width = `${activeTab.offsetWidth}px`;
            indicator.style.transform = `translate3d(${activeTab.offsetLeft}px, 0, 0)`;
            indicator.dataset.ready = 'true';
        };

        updateIndicator();
        const observer = new ResizeObserver(updateIndicator);
        observer.observe(tabs);
        tabs.querySelectorAll('[role="tab"]').forEach((tab) => observer.observe(tab));
        return () => observer.disconnect();
    }, [catalogTab, lang, isLoading, hasError]);

    // 5. Manejo de Estados de Carga Progresivo
    // Si tenemos datos SSR, no mostrar skeleton — el contenido ya está en el HTML
    useEffect(() => {
        if (initialSeries.length > 0) {
            setIsInitialLoad(false);
            return;
        }
        if ((seriesData.length > 0 || !spacesLoading) && isInitialLoad) {
            const timer = setTimeout(() => setIsInitialLoad(false), 600);
            return () => clearTimeout(timer);
        }
    }, [seriesData.length, spacesLoading, isInitialLoad, initialSeries.length]);

    // 6. Callbacks Memoizados
    const handleIASearch = useCallback((pregunta) => {
        const slug = slugifyQuery(pregunta);
        const targetPath = getLocalizedPath(`/busqueda-ia/${slug}`, lang);
        setNavigatingToIA(true);
        router.prefetch(targetPath);
        router.push(targetPath);
    }, [router, lang]);

    useEffect(() => { setMounted(true); }, []);

    const handleFilterApply = useCallback((filters) => {
        setAppliedFilters(filters);
        setCurrentPage(1);
    }, []);

    const clearCatalogFilters = useCallback(() => {
        setAppliedFilters(null);
        setCurrentPage(1);
    }, []);

    const handleClearFilters = useCallback(() => {
        setAppliedFilters(null);
        setFilterResetKey((key) => key + 1);
        setCurrentPage(1);
        const params = new URLSearchParams(searchParams.toString());
        params.delete('search');
        const nextUrl = params.toString() ? `${pathname}?${params.toString()}` : pathname;
        router.replace(nextUrl, { scroll: false });
    }, [pathname, router, searchParams]);

    const handlePageChange = useCallback((page) => {
        setCurrentPage(page);
        if (gridTopRef.current) {
            gridTopRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    }, []);

    return (
        <Box component="main" className={classes.pageWrapper} bg="var(--page-bg)" c="var(--text-color)" mih="100vh">
            <Container size="lg" py="sm" className="siteContainer">
                <Header lang={lang} />

                <section className={classes.catalogIntro}>
                    <h1>{lang === 'en' ? 'Manhwa library in English' : 'Biblioteca de manhwas en español'}</h1>
                    <p>{lang === 'en'
                        ? 'Explore the Manhwa Imperial catalog by title and use the filters to find a series. Open a series page to read its synopsis and see available chapters.'
                        : 'Explora el catálogo de Manhwa Imperial por título o usa los filtros para encontrar una serie. En cada ficha puedes leer la sinopsis y consultar los capítulos disponibles.'}</p>
                    <nav aria-label={lang === 'en' ? 'Browse by genre' : 'Explorar por género'}>
                        <Link href={getLocalizedPath('/genero/accion', lang)}>{lang === 'en' ? 'Action manhwa' : 'Manhwa de acción'}</Link>
                        <Link href={getLocalizedPath('/genero/romance', lang)}>{lang === 'en' ? 'Romance manhwa' : 'Manhwa de romance'}</Link>
                        <Link href={getLocalizedPath('/genero/fantasia', lang)}>{lang === 'en' ? 'Fantasy manhwa' : 'Manhwa de fantasía'}</Link>
                    </nav>
                </section>

                {/* Skeleton State - solo si no hay datos SSR */}
                {isLoading && (
                    <Stack gap="md">
                        <Group>
                            <IconBook size={24} color="var(--mantine-color-blue-5)" />
                            <Text size="xl" fw={700}>{t.preparing}</Text>
                        </Group>
                        <PremiumSkeletonGrid count={8} />
                    </Stack>
                )}

                {/* Cache / Sync Indicator */}
                {!isLoading && isFromCache && (
                    <Transition mounted={isFromCache} transition="fade" duration={400}>
                        {(styles) => (
                            <Group justify="space-between" mb="md" p="xs" bg="var(--subtle-bg)" style={{ ...styles, borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
                                <Text size="xs" c="dimmed">{t.loadedFromCache}</Text>
                                <Button
                                    variant="subtle"
                                    size="compact-xs"
                                    leftSection={<IconRefresh size={14} style={{ animation: spacesLoading ? 'spin 2s linear infinite' : 'none' }} />}
                                    onClick={refresh}
                                    loading={spacesLoading}
                                >
                                    {t.refreshCatalog}
                                </Button>
                            </Group>
                        )}
                    </Transition>
                )}

                {hasError && !isLoading && (
                    <Center py="xl"><Text c="red" fw={500}>{t.connectionError}</Text></Center>
                )}

                {/* Main Content Area */}
                {!isLoading && !hasError && (
                    <Stack gap="md">
                        {/* IA Search Section — redirige a /busqueda-ia/[query] */}
                        <Stack gap="md">
                            <div className={classes.iaSearchRow}>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                    {mounted && (
                                        <ChatIA
                                            onSearch={handleIASearch}
                                            loading={navigatingToIA}
                                            explanation={null}
                                            onClear={null}
                                        />
                                    )}
                                </div>
                            </div>
                        </Stack>
                        {!navigatingToIA && !querySearch && (
                            <button
                                className={classes.paypalSupport}
                                onClick={() => router.push(getLocalizedPath('/vip', lang))}
                            >
                                <div className={classes.paypalIconWrap}>
                                    <IconCrown size={15} stroke={2.2} />
                                </div>
                                <span className={classes.paypalLabel}>{t.donationPrompt}</span>
                                <span className={classes.paypalCta}>{t.donate}</span>
                            </button>
                        )}

                        {/* Manhwa Grid */}
                        <Stack gap="sm">
                                <Group ref={gridTopRef} justify="space-between" className={classes.catalogHeader}>
                                    <div ref={catalogTabsRef} className={classes.catalogTabs} role="tablist" aria-label={lang === 'en' ? 'Catalog order' : 'Orden del catálogo'}>
                                        {[['for-you', lang === 'en' ? 'For you' : 'Para ti'], ['new', lang === 'en' ? 'New' : 'Nuevos']].map(([tab, label]) => (
                                            <button key={tab} type="button" role="tab" aria-selected={catalogTab === tab}
                                                className={catalogTab === tab ? classes.catalogTabActive : classes.catalogTab}
                                                onClick={() => { setCatalogTab(tab); setCurrentPage(1); }}>{label}</button>
                                        ))}
                                        <span ref={catalogIndicatorRef} className={classes.catalogTabIndicator} aria-hidden="true" />
                                    </div>
                                    <div className={classes.catalogFilters}>
                                        <FiltersPanel key={filterResetKey} onApply={handleFilterApply} onClear={clearCatalogFilters} />
                                    </div>
                                </Group>

                                {paginatedSeries.length > 0 ? (<>
                                <div className={classes.gridReleases}>
                                    {paginatedSeries.map((series, index) => (
                                        <div key={series.slug || series.id} className={classes.releaseCard}>
                                            <Link href={getLocalizedPath(`/manhwa/${series.slug}`, lang)} className={classes.releaseCoverContainer}>
                                                <div className={classes.releaseCoverWrapper}>
                                                    <span className={classes.chapterBadge}>
                                                        {getSeriesChapterCount(series)} {t.chaptersShort}
                                                    </span>
                                                    <span className={`${homeStyles.statusBadge} ${classes.mobileTypeBadge}`}>
                                                        {getSeriesTypeLabel(series)}
                                                    </span>
                                                    <ManhwaCover
                                                        src={series}
                                                        fallbackSrc={[
                                                            series.coverUrlWeb, series.cover_url_web,
                                                            series.coverUrlTmo, series.cover_url_tmo,
                                                            series.coverUrlOni, series.cover_url_oni,
                                                            series.cover, series.coverUrl, series.cover_url,
                                                        ].map(normalizeImageUrl).filter(Boolean)}
                                                        slug={series.slug}
                                                        alt={t.coverAlt.replace('{title}', series.title)}
                                                        className={classes.popularImg}
                                                        priority={currentPage === 1 && index < 8}
                                                        sizes="(max-width: 600px) 30vw, (max-width: 768px) 30vw, (max-width: 1200px) 22vw, 200px"
                                                    />
                                                    <div className={classes.releaseOverlay}>
                                                        <h3 className={classes.releaseTitle}>{series.title}</h3>
                                                    </div>
                                                </div>
                                            </Link>
                                        </div>
                                    ))}
                                </div>

                                {totalPages > 1 && (
                                    <Center mt="xl" mb="xl">
                                        <CustomPagination
                                            value={currentPage}
                                            onChange={handlePageChange}
                                            total={totalPages}
                                            color="cyan"
                                            lang={lang}
                                        />
                                    </Center>
                                )}
                                </>) : (
                            <Transition mounted={paginatedSeries.length === 0} transition="pop" duration={400}>
                                {(styles) => (
                                    <Card p="xl" radius="lg" bg="rgba(255,255,255,0.02)" style={{ ...styles, textAlign: 'center', border: '1px dashed var(--border-subtle)' }}>
                                        <Stack align="center" gap="sm">
                                            <Text fw={600}>{appliedFilters ? (lang === 'en' ? 'No series match these filters' : 'No hay obras con estos filtros') : t.noMatches}</Text>
                                            <Text size="sm" c="dimmed">{appliedFilters ? (lang === 'en' ? 'Try adjusting or clearing the filters.' : 'Prueba a cambiar o limpiar los filtros.') : t.noMatchesHint}</Text>
                                            <Button variant="light" color="cyan" radius="md" onClick={handleClearFilters}>
                                                {t.resetLibrary}
                                            </Button>
                                        </Stack>
                                    </Card>
                                )}
                            </Transition>
                        )}
                        </Stack>
                    </Stack>
                )}
            </Container>
        </Box>
    );
}
