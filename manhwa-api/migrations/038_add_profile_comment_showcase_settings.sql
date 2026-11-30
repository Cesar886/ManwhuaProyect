ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS profile_comment_showcase_settings jsonb NOT NULL DEFAULT '{}'::jsonb;
