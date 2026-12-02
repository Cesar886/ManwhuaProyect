ALTER TABLE users
  ADD COLUMN IF NOT EXISTS profile_color_mode VARCHAR(16) NULL,
  ADD COLUMN IF NOT EXISTS profile_color1 VARCHAR(7) NULL,
  ADD COLUMN IF NOT EXISTS profile_color2 VARCHAR(7) NULL;

-- Preserve the first custom-color implementation, which stored one hex value
-- in profile_background. Presets remain untouched.
UPDATE users
SET profile_color_mode = 'solid',
    profile_color1 = UPPER(profile_background),
    profile_color2 = UPPER(profile_background),
    profile_background = NULL
WHERE profile_background ~ '^#[0-9A-Fa-f]{6}$'
  AND profile_color_mode IS NULL;
