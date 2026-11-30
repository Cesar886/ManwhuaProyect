-- Read-only catalog audit. Run against the production manhwa-api database.
-- The language of a series does not establish the language of its chapters.
\echo 'Series by stored language and API eligibility'
WITH classified AS (
    SELECT s.*,
           CASE
             WHEN language IS NULL OR btrim(language) = '' THEN 'missing'
             WHEN lower(replace(btrim(language), '_', '-')) IN ('en','eng','english','ingles','inglés')
               OR lower(replace(btrim(language), '_', '-')) LIKE 'en-%' THEN 'en'
             WHEN lower(replace(btrim(language), '_', '-')) IN ('es','spa','esp','spanish','español','espanol','castellano')
               OR lower(replace(btrim(language), '_', '-')) LIKE 'es-%' THEN 'es'
             ELSE 'other'
           END AS lang_group
    FROM series s
)
SELECT lang_group, COALESCE(language, '<NULL>') AS stored_code,
       count(*) AS total,
       count(*) FILTER (WHERE deleted_at IS NOT NULL) AS deleted,
       count(*) FILTER (WHERE deleted_at IS NULL AND COALESCE(chapter_count,0) < 1) AS without_chapter_count,
       count(*) FILTER (WHERE deleted_at IS NULL AND COALESCE(chapter_count,0) > 0) AS eligible_by_api,
       count(*) FILTER (WHERE deleted_at IS NULL AND COALESCE(chapter_count,0) > 0 AND is_adult IS TRUE) AS adult_eligible
FROM classified
GROUP BY lang_group, language
ORDER BY lang_group, stored_code;

\echo 'Published chapters and actual page records for English-labelled series'
WITH english AS (
    SELECT id, slug, title, language, chapter_count, in_spaces, deleted_at
    FROM series
    WHERE lower(replace(btrim(COALESCE(language,'')), '_', '-')) IN ('en','eng','english','ingles','inglés')
       OR lower(replace(btrim(COALESCE(language,'')), '_', '-')) LIKE 'en-%'
), chapter_evidence AS (
    SELECT c.series_id,
           count(*) FILTER (WHERE c.is_published IS TRUE) AS published_chapters,
           count(*) FILTER (WHERE c.is_published IS TRUE AND c.page_count > 0) AS published_chapters_with_page_count,
           count(DISTINCT c.id) FILTER (WHERE c.is_published IS TRUE AND p.image_url IS NOT NULL AND btrim(p.image_url) <> '') AS published_chapters_with_page_urls
    FROM chapters c
    LEFT JOIN chapter_pages p ON p.chapter_id = c.id
    GROUP BY c.series_id
)
SELECT e.slug, e.title, e.language, e.deleted_at, e.chapter_count, e.in_spaces,
       COALESCE(c.published_chapters,0) AS published_chapters,
       COALESCE(c.published_chapters_with_page_count,0) AS chapters_with_page_count,
       COALESCE(c.published_chapters_with_page_urls,0) AS chapters_with_page_urls
FROM english e
LEFT JOIN chapter_evidence c ON c.series_id = e.id
ORDER BY e.slug;

-- If in_spaces=true, verify actual chapter pages through the Spaces endpoint too.
-- PostgreSQL chapter_count and metadata alone do not prove English page content.
