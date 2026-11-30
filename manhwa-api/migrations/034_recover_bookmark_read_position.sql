-- A failed progress write could update reading_history before failing to update
-- bookmarks when last_read_page / last_read_at were missing. Recover the latest
-- recorded read for each user and series without changing favorite status.
WITH latest_read AS (
    SELECT DISTINCT ON (rh.user_id, rh.series_id)
        rh.user_id,
        rh.series_id,
        rh.chapter_id,
        GREATEST(0, LEAST(100, FLOOR(COALESCE(rh.progress_percentage, 0))::integer)) AS last_read_page,
        rh.read_at AS last_read_at
    FROM public.reading_history rh
    JOIN public.users u ON u.id = rh.user_id AND u.deleted_at IS NULL
    JOIN public.series s ON s.id = rh.series_id AND s.deleted_at IS NULL
    JOIN public.chapters c ON c.id = rh.chapter_id AND c.series_id = rh.series_id
    WHERE rh.read_at IS NOT NULL
    ORDER BY rh.user_id, rh.series_id, rh.read_at DESC, rh.id DESC
)
INSERT INTO public.bookmarks
    (user_id, series_id, last_read_chapter_id, last_read_page, last_read_at, is_favorite)
SELECT user_id, series_id, chapter_id, last_read_page, last_read_at, false
FROM latest_read
ON CONFLICT (user_id, series_id)
DO UPDATE SET
    last_read_chapter_id = EXCLUDED.last_read_chapter_id,
    last_read_page = EXCLUDED.last_read_page,
    last_read_at = EXCLUDED.last_read_at,
    updated_at = NOW()
WHERE bookmarks.last_read_at IS NULL
   OR bookmarks.last_read_at < EXCLUDED.last_read_at;
