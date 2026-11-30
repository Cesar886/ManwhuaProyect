CREATE TABLE IF NOT EXISTS public.comment_emoji_reactions (
    user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    comment_id uuid NOT NULL REFERENCES public.comments(id) ON DELETE CASCADE,
    emoji varchar(16) NOT NULL CHECK (emoji IN ('❤️', '😂', '🤯', '🫶', '🙃', '🫪')),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, comment_id)
);

CREATE INDEX IF NOT EXISTS idx_comment_emoji_reactions_comment
    ON public.comment_emoji_reactions (comment_id, emoji);
