ALTER TABLE users
    ADD COLUMN IF NOT EXISTS banner_type text NOT NULL DEFAULT 'image',
    ADD COLUMN IF NOT EXISTS banner_preset_id text;

ALTER TABLE users
    DROP CONSTRAINT IF EXISTS users_banner_type_check,
    ADD CONSTRAINT users_banner_type_check
        CHECK (banner_type IN ('image', 'animated_preset')),
    DROP CONSTRAINT IF EXISTS users_banner_preset_type_check,
    ADD CONSTRAINT users_banner_preset_type_check CHECK (
        (banner_type = 'image' AND banner_preset_id IS NULL)
        OR (banner_type = 'animated_preset' AND banner_preset_id IS NOT NULL)
    );
