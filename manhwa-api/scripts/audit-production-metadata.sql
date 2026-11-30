-- SOLO LECTURA. Ejecutar únicamente con una sesión/rol de solo lectura.
-- No modifica datos ni crea objetos.

WITH scoped AS (
  SELECT s.*,
         EXISTS (SELECT 1 FROM series_genres sg WHERE sg.series_id = s.id) AS has_genres
  FROM series s
  WHERE s.in_spaces = true
    AND s.chapter_count > 0
    AND s.deleted_at IS NULL
), flags AS (
  SELECT *,
    (author_id IS NULL OR EXISTS (
      SELECT 1 FROM authors a
      WHERE a.id = scoped.author_id
        AND lower(trim(coalesce(a.name, ''))) IN ('', '0')
    )) AS author_empty,
    (alternative_titles IS NULL
      OR cardinality(alternative_titles) = 0
      OR NOT EXISTS (
        SELECT 1 FROM unnest(coalesce(alternative_titles, ARRAY[]::text[])) AS title(value)
        WHERE lower(trim(value)) NOT IN ('', '0')
      )
    ) AS alternatives_empty,
    NOT has_genres AS genres_empty
  FROM scoped
)
SELECT
  count(*)::int AS total_published_from_spaces,
  count(*) FILTER (WHERE author_empty)::int AS without_author,
  count(*) FILTER (WHERE alternatives_empty)::int AS without_alternative_titles,
  count(*) FILTER (WHERE genres_empty)::int AS without_genres,
  count(*) FILTER (WHERE author_empty AND alternatives_empty AND genres_empty)::int AS without_all_three
FROM flags;

-- Muestra de las fichas afectadas. Ajustar sólo el LIMIT si hace falta.
WITH scoped AS (
  SELECT s.*,
         EXISTS (SELECT 1 FROM series_genres sg WHERE sg.series_id = s.id) AS has_genres
  FROM series s
  WHERE s.in_spaces = true
    AND s.chapter_count > 0
    AND s.deleted_at IS NULL
)
SELECT s.id, s.slug, s.title, s.original_title, s.alternative_titles,
       a.name AS author, ar.name AS artist, s.chapter_count, s.updated_at
FROM scoped s
LEFT JOIN authors a ON a.id = s.author_id
LEFT JOIN artists ar ON ar.id = s.artist_id
WHERE (s.author_id IS NULL OR lower(trim(coalesce(a.name, ''))) IN ('', '0'))
  AND (s.alternative_titles IS NULL OR cardinality(s.alternative_titles) = 0
       OR NOT EXISTS (
         SELECT 1 FROM unnest(coalesce(s.alternative_titles, ARRAY[]::text[])) AS title(value)
         WHERE lower(trim(value)) NOT IN ('', '0')
       ))
  AND NOT s.has_genres
ORDER BY s.updated_at DESC NULLS LAST, s.slug
LIMIT 25;
