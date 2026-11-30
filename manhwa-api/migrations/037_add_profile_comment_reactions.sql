ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS profile_comment_reactions jsonb NOT NULL DEFAULT '{}'::jsonb;
