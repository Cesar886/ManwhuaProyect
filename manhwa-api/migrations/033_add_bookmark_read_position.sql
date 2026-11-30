-- Progress and bookmark endpoints already write/read these fields.
-- Existing bookmarks retain their update timestamp as their last read time.
ALTER TABLE public.bookmarks
    ADD COLUMN IF NOT EXISTS last_read_page integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS last_read_at timestamptz;

UPDATE public.bookmarks
SET last_read_at = updated_at
WHERE last_read_chapter_id IS NOT NULL AND last_read_at IS NULL;
