-- Owned by manhwa-api. The updater is an explicit, separate process.
CREATE TABLE IF NOT EXISTS home_public_rows (
    lang text NOT NULL CHECK (lang IN ('es', 'en')),
    adult_mode boolean NOT NULL DEFAULT false,
    row_type text NOT NULL CHECK (row_type IN ('popular', 'similar')),
    query_key text NOT NULL,
    query_text text NOT NULL,
    display_title text,
    origin_slug text,
    series_slugs text[] NOT NULL DEFAULT '{}',
    source_count integer NOT NULL DEFAULT 0,
    priority integer NOT NULL DEFAULT 1000,
    last_good_at timestamptz NOT NULL DEFAULT now(),
    last_attempt_at timestamptz,
    last_http_status integer,
    last_duration_ms integer,
    last_series_count integer,
    last_failure text,
    failure_count integer NOT NULL DEFAULT 0,
    PRIMARY KEY (lang, adult_mode, row_type, query_key)
);

ALTER TABLE home_public_rows ADD COLUMN IF NOT EXISTS display_title text;
ALTER TABLE home_public_rows ADD COLUMN IF NOT EXISTS origin_slug text;

CREATE INDEX IF NOT EXISTS home_public_rows_read_idx
    ON home_public_rows (lang, adult_mode, row_type, priority, last_good_at DESC);

CREATE TABLE IF NOT EXISTS home_public_update_log (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    started_at timestamptz NOT NULL DEFAULT now(),
    lang text NOT NULL,
    adult_mode boolean NOT NULL,
    row_type text,
    query_text text,
    duration_ms integer,
    http_status integer,
    series_count integer,
    discard_reason text,
    row_age_seconds integer,
    filter_counts jsonb,
    failure_count integer NOT NULL DEFAULT 0
);

ALTER TABLE home_public_update_log ADD COLUMN IF NOT EXISTS filter_counts jsonb;

CREATE INDEX IF NOT EXISTS home_public_update_log_time_idx
    ON home_public_update_log (started_at DESC);
