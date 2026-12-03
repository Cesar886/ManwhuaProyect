/**
 * Controlador de Usuarios
 */

const { query, transaction } = require('../config/database');
const { canModifyUser, getAssignableRoles } = require('../config/roles');
const { invalidateUserCache } = require('../middleware/auth');
const usernameValidator = require('../utils/usernameValidator');
const { normalizeSocialLinks } = require('../utils/socialLinks');
const { getLevelInfo, getXpConfig, LEVEL_CONFIG } = require('../utils/xpSystem');
const { validateFavoriteCharacters } = require('../utils/favoriteCharacters');
const {
    ALLOWED_PROFILE_BACKGROUNDS,
    ALLOWED_PROFILE_TEXTURES,
    ALLOWED_PROFILE_TEXT_COLORS,
    validateProfileAppearance,
    isVipProfileBackground,
    isVipProfileTexture,
    CUSTOM_PROFILE_COLOR_PATTERN,
} = require('../utils/profileAppearance');

/**
 * Obtener top usuarios por racha
 * GET /api/users/top-streak
 */
const getTopUsersByStreak = async (req, res, next) => {
    try {
        // Sin límite estricto — devolvemos TODOS los usuarios con rachas activas
        const result = await query(
            `WITH reading_days AS (
                SELECT DISTINCT user_id, (COALESCE(first_read_at, read_at) AT TIME ZONE 'UTC')::date AS day
                FROM reading_history
            ),
            numbered AS (
                SELECT user_id, day,
                day + ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY day DESC) * INTERVAL '1 day' AS grp
                FROM reading_days
            ),
            streaks AS (
                SELECT user_id, grp, COUNT(*) AS streak_len, MAX(day) as last_read
                FROM numbered
                GROUP BY user_id, grp
            ),
            active_streaks AS (
                SELECT DISTINCT ON (user_id) user_id, streak_len, last_read
                FROM streaks
                WHERE last_read >= (NOW() AT TIME ZONE 'UTC')::date - INTERVAL '1 day'
                ORDER BY user_id, last_read DESC
            )
            SELECT u.id, u.username, u.display_name, u.avatar_url,
                   u.experience, u.level,
                   COALESCE(ast.streak_len, 0) as current_streak
            FROM users u
            JOIN active_streaks ast ON u.id = ast.user_id AND ast.streak_len > 0
            WHERE u.deleted_at IS NULL AND u.status = 'active'
            ORDER BY current_streak DESC, u.experience DESC`
        );

        res.json({
            success: true,
            data: {
                users: result.rows.map(u => {
                    const xp = parseInt(u.experience) || 0;
                    const levelInfo = getLevelInfo(xp);
                    return {
                        id: u.id,
                        username: u.username,
                        displayName: u.display_name,
                        avatarUrl: u.avatar_url,
                        experience: xp,
                        level: levelInfo.level,
                        levelName: levelInfo.name,
                        levelColor: levelInfo.color,
                        streak: parseInt(u.current_streak) || 0
                    };
                })
            }
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Obtener top usuarios por experiencia (XP)
 * GET /api/users/top-xp
 */
const getTopUsersByXP = async (req, res, next) => {
    try {
        const limit = Math.min(parseInt(req.query.limit) || 50, 100);
        const result = await query(
            `SELECT u.id, u.username, u.display_name, u.avatar_url,
                    u.experience, u.level,
                    (
                        SELECT COUNT(DISTINCT (COALESCE(rh.first_read_at, rh.read_at) AT TIME ZONE 'UTC')::date)
                        FROM reading_history rh
                        WHERE rh.user_id = u.id
                    ) AS total_reading_days
             FROM users u
             WHERE u.deleted_at IS NULL AND u.status = 'active' AND u.experience > 0
             ORDER BY u.experience DESC, u.created_at ASC
             LIMIT $1`,
            [limit]
        );

        res.json({
            success: true,
            data: {
                users: result.rows.map(u => {
                    const xp = parseInt(u.experience) || 0;
                    const levelInfo = getLevelInfo(xp);
                    return {
                        id: u.id,
                        username: u.username,
                        displayName: u.display_name,
                        avatarUrl: u.avatar_url,
                        experience: xp,
                        level: levelInfo.level,
                        levelName: levelInfo.name,
                        levelColor: levelInfo.color,
                        totalReadingDays: parseInt(u.total_reading_days) || 0,
                        streak: 0
                    };
                })
            }
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Obtener perfil de usuario
 * GET /api/users/:username
 */
const getProfile = async (req, res, next) => {
    try {
        const { username } = req.params;

        const result = await query(
            `SELECT u.id, u.username, u.display_name, u.avatar_url, u.banner_url,
                    u.banner_type, u.banner_preset_id,
                    u.banner_position_x, u.banner_position_y,
                    u.bio, u.location, u.website, u.social_links, u.role, u.is_premium, u.premium_until,
                    u.level, u.experience, u.followers_count, u.following_count,
                    CASE WHEN u.id = $2 THEN u.collections_count ELSE
                        (SELECT COUNT(*) FROM collections c WHERE c.creator_id=u.id AND c.visibility='public' AND c.deleted_at IS NULL)
                    END AS collections_count, u.theme_primary_color, u.theme_accent_color,
                    u.show_active_reader, u.profile_background, u.profile_texture, u.profile_text_color,
                    u.profile_color_mode, u.profile_color1, u.profile_color2,
                    u.profile_comment_reactions, u.profile_comment_showcase_settings, u.created_at,
                    COALESCE((
                        SELECT json_agg(
                            json_build_object(
                                'type', fc.type,
                                'name', fc.name,
                                'color', fc.color,
                                'position', fc.position
                            )
                            ORDER BY fc.position
                        )
                        FROM user_favorite_characters fc
                        WHERE fc.user_id = u.id
                    ), '[]'::json) AS favorite_characters,
                    EXISTS(
                        SELECT 1 FROM user_follows 
                        WHERE follower_id = $2 AND following_id = u.id
                    ) as is_following
             FROM users u
             WHERE u.username = $1 AND u.deleted_at IS NULL AND u.status = 'active'`,
            [username.toLowerCase(), req.user?.id || null]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Usuario no encontrado'
            });
        }

        const user = result.rows[0];

        // Obtener estadísticas adicionales
        const statsResult = await query(
            `SELECT 
                (SELECT COUNT(*) FROM bookmarks WHERE user_id = $1 AND is_favorite = true AND
                    ($2 = $1 OR EXISTS(SELECT 1 FROM collections c WHERE c.creator_id=$1 AND c.type='favorites' AND c.visibility='public'))) as bookmarks,
                (SELECT COUNT(*) FROM ratings WHERE user_id = $1) as ratings,
                (SELECT COUNT(*) FROM comments WHERE user_id = $1 AND status = 'visible') as comments
            `,
            [user.id, req.user?.id || null]
        );

        const stats = statsResult.rows[0];

        // Obtener información de nivel y XP
        const currentXp = parseInt(user.experience) || 0;
        const levelInfo = getLevelInfo(currentXp);
        const isPremium = user.role === 'vip' || (user.is_premium === true && (user.premium_until == null || new Date(user.premium_until) > new Date()));
        const hasAnimatedBanner = user.banner_type === 'animated_preset';

        res.json({
            success: true,
            data: {
                user: {
                    id: user.id,
                    username: user.username,
                    displayName: user.display_name,
                    avatarUrl: user.avatar_url,
                    // Animated banners are VIP-only, including after a subscription expires.
                    bannerUrl: hasAnimatedBanner && !isPremium ? null : user.banner_url,
                    bannerType: hasAnimatedBanner && !isPremium ? 'image' : user.banner_type,
                    bannerPresetId: hasAnimatedBanner && !isPremium ? null : user.banner_preset_id,
                    bannerPositionX: user.banner_position_x,
                    bannerPositionY: user.banner_position_y,
                    bio: user.bio,
                    location: user.location,
                    website: user.website,
                    socialLinks: user.social_links || {},
                    role: user.role,
                    isPremium,
                    premiumUntil: user.premium_until,
                    premium_until: user.premium_until,
                    level: user.level,
                    experience: currentXp,
                    levelInfo: {
                        name: levelInfo.name,
                        color: levelInfo.color,
                        progress: levelInfo.progress,
                        xpToNextLevel: levelInfo.xpToNextLevel
                    },
                    theme: {
                        primaryColor: user.theme_primary_color,
                        accentColor: user.theme_accent_color
                    },
                    showActiveReader: user.show_active_reader,
                    show_active_reader: user.show_active_reader,
                    profileCommentReactions: user.profile_comment_reactions || {},
                    profileCommentShowcaseSettings: user.profile_comment_showcase_settings || {},
                    profileBackground: user.profile_background,
                    profile_background: user.profile_background,
                    profileTexture: user.profile_texture,
                    profile_texture: user.profile_texture,
                    profileTextColor: user.profile_text_color,
                    profile_text_color: user.profile_text_color,
                    profileColorMode: user.profile_color_mode,
                    profile_color_mode: user.profile_color_mode,
                    profileColor1: user.profile_color1,
                    profile_color1: user.profile_color1,
                    profileColor2: user.profile_color2,
                    profile_color2: user.profile_color2,
                    favoriteCharacters: user.favorite_characters || [],
                    favorite_characters: user.favorite_characters || [],
                    stats: {
                        followers: user.followers_count,
                        following: user.following_count,
                        collections: user.collections_count,
                        bookmarks: parseInt(stats.bookmarks),
                        ratings: parseInt(stats.ratings),
                        comments: parseInt(stats.comments)
                    },
                    isFollowing: user.is_following,
                    joinedAt: user.created_at
                }
            }
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Verificar disponibilidad de username
 * GET /api/users/check-username?username=...
 */
const checkUsername = async (req, res, next) => {
    try {
        const username = (req.query.username || '').toString().trim();
        if (!username) {
            return res.status(400).json({ success: false, message: 'username query required' });
        }

        const result = await query(
            'SELECT 1 FROM users WHERE username = $1 AND deleted_at IS NULL LIMIT 1',
            [username.toLowerCase()]
        );

        const available = result.rows.length === 0;

        res.json({ success: true, data: { available } });
    } catch (error) {
        next(error);
    }
};

/**
 * Validar username usando la lógica del servidor (normalize/forbidden/reserved)
 * GET /api/users/validate-username?username=...
 */
const validateUsername = async (req, res, next) => {
    try {
        const username = (req.query.username || '').toString().trim();
        if (!username) {
            return res.status(400).json({ success: false, message: 'username query required' });
        }

        const validation = usernameValidator.validateUsername(username);
        res.json({ success: true, data: validation });
    } catch (error) {
        next(error);
    }
};

/**
 * Actualizar perfil
 * PUT /api/users/profile
 */
const updateProfile = async (req, res, next) => {
    try {
        const {
            displayName,
            bio,
            location,
            website,
            socialLinks,
            themePrimaryColor,
            themeAccentColor,
            colorScheme,
            showActiveReader,
            favoriteCharacters,
            favorite_characters,
            profileBackground,
            profile_background,
            profileTexture,
            profile_texture,
            profileTextColor,
            profile_text_color,
            profileColorMode,
            profile_color_mode,
            profileColor1,
            profile_color1,
            profileColor2,
            profile_color2,
        } = req.body;
        const normalizedSocialLinks = typeof socialLinks === 'undefined'
            ? null
            : JSON.stringify(normalizeSocialLinks(socialLinks || {}));
        const normalizedProfileBackground = typeof profileBackground !== 'undefined'
            ? profileBackground
            : (typeof profile_background !== 'undefined' ? profile_background : '__UNSET__');
        const normalizedProfileTexture = typeof profileTexture !== 'undefined'
            ? profileTexture
            : (typeof profile_texture !== 'undefined' ? profile_texture : '__UNSET__');
        const normalizedProfileTextColor = typeof profileTextColor !== 'undefined'
            ? profileTextColor
            : (typeof profile_text_color !== 'undefined' ? profile_text_color : '__UNSET__');
        const normalizedColorMode = typeof profileColorMode !== 'undefined'
            ? profileColorMode
            : (typeof profile_color_mode !== 'undefined' ? profile_color_mode : '__UNSET__');
        const normalizedColor1 = typeof profileColor1 !== 'undefined'
            ? profileColor1
            : (typeof profile_color1 !== 'undefined' ? profile_color1 : '__UNSET__');
        const normalizedColor2 = typeof profileColor2 !== 'undefined'
            ? profileColor2
            : (typeof profile_color2 !== 'undefined' ? profile_color2 : '__UNSET__');
        const currentAppearanceResult = await query(
            'SELECT role, is_premium, premium_until, profile_background, profile_texture, profile_color_mode, profile_color1, profile_color2 FROM users WHERE id = $1 AND deleted_at IS NULL',
            [req.user.id]
        );
        const currentAppearance = currentAppearanceResult.rows[0];
        const isVip = currentAppearance?.role === 'vip'
            || (currentAppearance?.is_premium === true
                && (currentAppearance.premium_until == null || new Date(currentAppearance.premium_until) > new Date()));
        const colorModeError = normalizedColorMode !== '__UNSET__'
            && normalizedColorMode !== null
            && !['solid', 'gradient'].includes(normalizedColorMode)
            ? { field: 'profileColorMode', message: 'El modo de color debe ser sólido o degradado.' }
            : null;
        const color1Error = normalizedColor1 !== '__UNSET__' && normalizedColor1 !== null && !CUSTOM_PROFILE_COLOR_PATTERN.test(normalizedColor1)
            ? { field: 'profileColor1', message: 'El color 1 debe tener formato #RRGGBB.' } : null;
        const color2Error = normalizedColor2 !== '__UNSET__' && normalizedColor2 !== null && !CUSTOM_PROFILE_COLOR_PATTERN.test(normalizedColor2)
            ? { field: 'profileColor2', message: 'El color 2 debe tener formato #RRGGBB.' } : null;
        const nextColorMode = normalizedColorMode === '__UNSET__' ? currentAppearance?.profile_color_mode : normalizedColorMode;
        const nextColor1 = normalizedColor1 === '__UNSET__' ? currentAppearance?.profile_color1 : normalizedColor1;
        const nextColor2 = normalizedColor2 === '__UNSET__' ? currentAppearance?.profile_color2 : normalizedColor2;
        const colorRequiredError = nextColorMode === 'gradient' && (!CUSTOM_PROFILE_COLOR_PATTERN.test(nextColor1 || '') || !CUSTOM_PROFILE_COLOR_PATTERN.test(nextColor2 || ''))
            ? { field: 'profileColors', message: 'El degradado requiere dos colores #RRGGBB.' } : null;
        const colorVipError = nextColorMode && !isVip && (normalizedColorMode !== '__UNSET__' || normalizedColor1 !== '__UNSET__' || normalizedColor2 !== '__UNSET__')
            ? { field: 'profileColors', message: 'El color personalizado es exclusivo para usuarios VIP.', code: 'VIP_PROFILE_COLOR_REQUIRED' } : null;
        const profileBackgroundError = validateProfileAppearance(
            'profileBackground',
            normalizedProfileBackground === '__UNSET__' ? undefined : normalizedProfileBackground,
            ALLOWED_PROFILE_BACKGROUNDS,
        );
        const customBackgroundError = normalizedProfileBackground !== '__UNSET__'
            && typeof normalizedProfileBackground === 'string'
            && normalizedProfileBackground.startsWith('#')
            && !CUSTOM_PROFILE_COLOR_PATTERN.test(normalizedProfileBackground)
            ? { field: 'profileBackground', message: 'El color personalizado debe tener formato #RRGGBB.' }
            : null;
        const profileTextureError = validateProfileAppearance(
            'profileTexture',
            normalizedProfileTexture === '__UNSET__' ? undefined : normalizedProfileTexture,
            ALLOWED_PROFILE_TEXTURES,
        );
        const profileTextColorError = validateProfileAppearance(
            'profileTextColor',
            normalizedProfileTextColor === '__UNSET__' ? undefined : normalizedProfileTextColor,
            ALLOWED_PROFILE_TEXT_COLORS,
        );
        if (customBackgroundError || colorModeError || color1Error || color2Error || colorRequiredError) {
            return res.status(400).json({ success: false, message: 'Error de validación', errors: [customBackgroundError, colorModeError, color1Error, color2Error, colorRequiredError].filter(Boolean) });
        }
        if (colorVipError) return res.status(403).json({ success: false, message: colorVipError.message, code: colorVipError.code, errors: [colorVipError] });
        if ((profileBackgroundError && !isVipProfileBackground(normalizedProfileBackground)) || profileTextureError || profileTextColorError) {
            return res.status(400).json({
                success: false,
                message: 'Error de validación',
                errors: [profileBackgroundError, profileTextureError, profileTextColorError].filter(Boolean),
            });
        }
        const nextBackground = normalizedProfileBackground === '__UNSET__' ? currentAppearance?.profile_background : normalizedProfileBackground;
        const backgroundIsKept = nextBackground === currentAppearance?.profile_background;
        if (!isVip && isVipProfileBackground(nextBackground) && !backgroundIsKept) {
            return res.status(403).json({
                success: false,
                message: 'Esta selección de color es exclusiva para usuarios VIP.',
                code: 'VIP_PROFILE_COLOR_REQUIRED',
            });
        }
        const nextTexture = normalizedProfileTexture === '__UNSET__' ? currentAppearance?.profile_texture : normalizedProfileTexture;
        const textureIsKept = nextTexture === currentAppearance?.profile_texture;
        if (!isVip && isVipProfileTexture(nextTexture) && !textureIsKept) {
            return res.status(403).json({
                success: false,
                message: 'Esta textura es exclusiva para usuarios VIP.',
                code: 'VIP_PROFILE_TEXTURE_REQUIRED',
            });
        }
        const shouldReplaceFavoriteCharacters =
            typeof favoriteCharacters !== 'undefined' || typeof favorite_characters !== 'undefined';
        const favoriteCharactersInput =
            typeof favoriteCharacters !== 'undefined' ? favoriteCharacters : favorite_characters;

        let normalizedFavoriteCharacters = null;
        if (shouldReplaceFavoriteCharacters) {
            const validation = validateFavoriteCharacters(favoriteCharactersInput);
            const invalid = Array.isArray(validation)
                ? validation.find(item => item && item.field && item.message)
                : null;
            if (invalid) {
                return res.status(400).json({
                    success: false,
                    message: 'Error de validación',
                    errors: validation,
                });
            }
            normalizedFavoriteCharacters = validation;
        }

        const result = await transaction(async (client) => {
            const userResult = await client.query(
                `UPDATE users
                 SET display_name = COALESCE($1, display_name),
                     bio = COALESCE($2, bio),
                     location = COALESCE($3, location),
                     website = COALESCE($4, website),
                     theme_primary_color = COALESCE($5, theme_primary_color),
                     theme_accent_color = COALESCE($6, theme_accent_color),
                     theme_mode = COALESCE($7, theme_mode),
                     show_active_reader = COALESCE($8, show_active_reader),
                     social_links = COALESCE($9::jsonb, social_links),
                     profile_background = CASE WHEN $11 = '__UNSET__' THEN profile_background ELSE $11 END,
                     profile_texture = CASE WHEN $12 = '__UNSET__' THEN profile_texture ELSE $12 END,
                     profile_text_color = CASE WHEN $13 = '__UNSET__' THEN profile_text_color ELSE $13 END,
                     profile_color_mode = CASE WHEN $14 = '__UNSET__' THEN profile_color_mode ELSE $14 END,
                     profile_color1 = CASE WHEN $15 = '__UNSET__' THEN profile_color1 ELSE UPPER($15) END,
                     profile_color2 = CASE WHEN $16 = '__UNSET__' THEN profile_color2 ELSE UPPER($16) END,
                     updated_at = NOW()
                 WHERE id = $10
                 RETURNING id, username, display_name, bio, location, website,
                           theme_primary_color, theme_accent_color, theme_mode, show_active_reader, social_links,
                           profile_background, profile_texture, profile_text_color, profile_color_mode, profile_color1, profile_color2`,
                [displayName, bio, location, website, themePrimaryColor, themeAccentColor, colorScheme, showActiveReader, normalizedSocialLinks, req.user.id, normalizedProfileBackground, normalizedProfileTexture, normalizedProfileTextColor, normalizedColorMode, normalizedColor1, normalizedColor2]
            );

            if (shouldReplaceFavoriteCharacters) {
                await client.query(
                    'DELETE FROM user_favorite_characters WHERE user_id = $1',
                    [req.user.id]
                );
                for (const character of normalizedFavoriteCharacters) {
                    await client.query(
                        `INSERT INTO user_favorite_characters
                         (user_id, type, name, color, position)
                         VALUES ($1, $2, $3, $4, $5)`,
                        [req.user.id, character.type, character.name, character.color, character.position]
                    );
                }
            }

            const charactersResult = await client.query(
                `SELECT type, name, color, position
                 FROM user_favorite_characters
                 WHERE user_id = $1
                 ORDER BY position`,
                [req.user.id]
            );

            return {
                user: userResult.rows[0],
                favoriteCharacters: charactersResult.rows,
            };
        });

        const user = result.user;
        const favoriteCharactersResult = result.favoriteCharacters;

        res.json({
            success: true,
            message: 'Perfil actualizado',
            data: {
                user: {
                    id: user.id,
                    username: user.username,
                    displayName: user.display_name,
                    display_name: user.display_name,
                    bio: user.bio,
                    location: user.location,
                    website: user.website,
                    theme: {
                        primaryColor: user.theme_primary_color,
                        accentColor: user.theme_accent_color,
                        colorScheme: user.theme_mode
                    },
                    showActiveReader: user.show_active_reader,
                    show_active_reader: user.show_active_reader,
                    socialLinks: user.social_links || {},
                    social_links: user.social_links || {},
                    profileBackground: user.profile_background,
                    profile_background: user.profile_background,
                    profileTexture: user.profile_texture,
                    profile_texture: user.profile_texture,
                    profileTextColor: user.profile_text_color,
                    profile_text_color: user.profile_text_color,
                    profileColorMode: user.profile_color_mode,
                    profile_color_mode: user.profile_color_mode,
                    profileColor1: user.profile_color1,
                    profile_color1: user.profile_color1,
                    profileColor2: user.profile_color2,
                    profile_color2: user.profile_color2,
                    favoriteCharacters: favoriteCharactersResult,
                    favorite_characters: favoriteCharactersResult
                }
            }
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Actualizar avatar
 * PUT /api/users/avatar
 */
const updateAvatar = async (req, res, next) => {
    try {
        const { avatarUrl } = req.body;

        await query(
            'UPDATE users SET avatar_url = $1, updated_at = NOW() WHERE id = $2',
            [avatarUrl, req.user.id]
        );

        res.json({
            success: true,
            message: 'Avatar actualizado',
            data: { avatarUrl }
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Actualizar banner
 * PUT /api/users/banner
 */
const updateBanner = async (req, res, next) => {
    try {
        const { bannerUrl, bannerType, bannerPresetId, positionX, positionY } = req.body;
        const resolvedBannerType = bannerType || (bannerUrl !== undefined ? 'image' : undefined);

        if (resolvedBannerType === 'animated_preset' && !req.user.isPremium) {
            return res.status(403).json({ success: false, message: 'Los banners animados son exclusivos para miembros VIP' });
        }

        const updatePresetId = bannerPresetId !== undefined || resolvedBannerType === 'image';

        const result = await query(
            `UPDATE users
             SET banner_url = COALESCE($1, banner_url),
                 banner_position_x = COALESCE($2, banner_position_x),
                 banner_position_y = COALESCE($3, banner_position_y),
                 banner_type = COALESCE($4, banner_type),
                 banner_preset_id = CASE WHEN $5 THEN $6 ELSE banner_preset_id END,
                 updated_at = NOW()
             WHERE id = $7
             RETURNING banner_url, banner_type, banner_preset_id, banner_position_x, banner_position_y`,
            [bannerUrl ?? null, positionX ?? null, positionY ?? null, resolvedBannerType ?? null, updatePresetId, bannerPresetId ?? null, req.user.id]
        );

        res.json({
            success: true,
            message: 'Banner actualizado',
            data: {
                bannerUrl: result.rows[0].banner_url,
                bannerType: result.rows[0].banner_type,
                bannerPresetId: result.rows[0].banner_preset_id,
                bannerPositionX: result.rows[0].banner_position_x,
                bannerPositionY: result.rows[0].banner_position_y
            }
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Actualizar preferencias
 * PUT /api/users/preferences
 */
const updatePreferences = async (req, res, next) => {
    try {
        const { preferences } = req.body;

        await query(
            'UPDATE users SET preferences = preferences || $1, updated_at = NOW() WHERE id = $2',
            [JSON.stringify(preferences), req.user.id]
        );

        res.json({
            success: true,
            message: 'Preferencias actualizadas'
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Seguir usuario
 * POST /api/users/:username/follow
 */
const followUser = async (req, res, next) => {
    try {
        const { username } = req.params;

        // Obtener ID del usuario a seguir
        const userResult = await query(
            "SELECT id FROM users WHERE username = $1 AND deleted_at IS NULL AND status = 'active'",
            [username.toLowerCase()]
        );

        if (userResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Usuario no encontrado'
            });
        }

        const targetUserId = userResult.rows[0].id;

        if (String(targetUserId) === String(req.user.id)) {
            return res.status(400).json({
                success: false,
                message: 'No puedes seguirte a ti mismo'
            });
        }

        const counts = await transaction(async (client) => {
            const followResult = await client.query(
                `INSERT INTO user_follows (follower_id, following_id)
                 VALUES ($1, $2)
                 ON CONFLICT DO NOTHING
                 RETURNING follower_id`,
                [req.user.id, targetUserId]
            );

            if (followResult.rowCount > 0) {
                await client.query(
                    `INSERT INTO notifications (user_id, type, title, message, data)
                     VALUES ($1, 'new_follower', 'Nuevo seguidor', $2, $3)`,
                    [
                        targetUserId,
                        `${req.user.username} te ha seguido`,
                        JSON.stringify({ followerId: req.user.id, followerUsername: req.user.username })
                    ]
                );

                await client.query(
                    `INSERT INTO activities (user_id, action, target_type, target_id, metadata)
                     VALUES ($1, 'follow', 'user', $2, $3)`,
                    [req.user.id, targetUserId, JSON.stringify({ username })]
                );
            }

            const countResult = await client.query(
                `SELECT
                    (SELECT followers_count FROM users WHERE id = $1) AS followers_count,
                    (SELECT following_count FROM users WHERE id = $1) AS following_count,
                    (SELECT following_count FROM users WHERE id = $2) AS viewer_following_count`,
                [targetUserId, req.user.id]
            );
            return countResult.rows[0];
        });

        res.json({
            success: true,
            message: `Ahora sigues a ${username}`,
            data: {
                isFollowing: true,
                followersCount: counts.followers_count,
                followingCount: counts.following_count,
                viewerFollowingCount: counts.viewer_following_count
            }
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Dejar de seguir usuario
 * DELETE /api/users/:username/follow
 */
const unfollowUser = async (req, res, next) => {
    try {
        const { username } = req.params;

        const userResult = await query(
            "SELECT id FROM users WHERE username = $1 AND deleted_at IS NULL AND status = 'active'",
            [username.toLowerCase()]
        );

        if (userResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Usuario no encontrado'
            });
        }

        const targetUserId = userResult.rows[0].id;

        const counts = await transaction(async (client) => {
            await client.query(
                'DELETE FROM user_follows WHERE follower_id = $1 AND following_id = $2',
                [req.user.id, targetUserId]
            );
            const countResult = await client.query(
                `SELECT
                    (SELECT followers_count FROM users WHERE id = $1) AS followers_count,
                    (SELECT following_count FROM users WHERE id = $1) AS following_count,
                    (SELECT following_count FROM users WHERE id = $2) AS viewer_following_count`,
                [targetUserId, req.user.id]
            );
            return countResult.rows[0];
        });

        res.json({
            success: true,
            message: `Dejaste de seguir a ${username}`,
            data: {
                isFollowing: false,
                followersCount: counts.followers_count,
                followingCount: counts.following_count,
                viewerFollowingCount: counts.viewer_following_count
            }
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Obtener seguidores de un usuario
 * GET /api/users/:username/followers
 */
const getUserFollowers = async (req, res, next) => {
    try {
        const { username } = req.params;
        const page = parseInt(req.query.page) || 1;
        const limit = Math.min(parseInt(req.query.limit) || 20, 50);
        const offset = (page - 1) * limit;

        // Obtener usuario
        const userResult = await query(
            'SELECT id, followers_count FROM users WHERE username = $1 AND deleted_at IS NULL',
            [username.toLowerCase()]
        );

        if (userResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Usuario no encontrado'
            });
        }

        const userId = userResult.rows[0].id;
        const total = userResult.rows[0].followers_count;

        // Obtener seguidores
        const result = await query(
            `SELECT u.id, u.username, u.display_name, u.avatar_url, u.bio, u.is_premium,
                    EXISTS(SELECT 1 FROM user_follows mine
                           WHERE mine.follower_id = $4 AND mine.following_id = u.id) AS is_following
             FROM user_follows uf
             JOIN users u ON uf.follower_id = u.id
             WHERE uf.following_id = $1 AND u.deleted_at IS NULL
             ORDER BY uf.created_at DESC
             LIMIT $2 OFFSET $3`,
            [userId, limit, offset, req.user?.id || null]
        );

        res.json({
            success: true,
            data: {
                followers: result.rows.map(u => ({
                    id: u.id,
                    username: u.username,
                    displayName: u.display_name,
                    avatarUrl: u.avatar_url,
                    bio: u.bio,
                    isPremium: u.is_premium,
                    isFollowing: u.is_following
                })),
                pagination: {
                    page,
                    limit,
                    total,
                    pages: Math.ceil(total / limit)
                }
            }
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Obtener usuarios que sigue
 * GET /api/users/:username/following
 */
const getUserFollowing = async (req, res, next) => {
    try {
        const { username } = req.params;
        const page = parseInt(req.query.page) || 1;
        const limit = Math.min(parseInt(req.query.limit) || 20, 50);
        const offset = (page - 1) * limit;

        const userResult = await query(
            'SELECT id, following_count FROM users WHERE username = $1 AND deleted_at IS NULL',
            [username.toLowerCase()]
        );

        if (userResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Usuario no encontrado'
            });
        }

        const userId = userResult.rows[0].id;
        const total = userResult.rows[0].following_count;

        const result = await query(
            `SELECT u.id, u.username, u.display_name, u.avatar_url, u.bio, u.is_premium,
                    EXISTS(SELECT 1 FROM user_follows mine
                           WHERE mine.follower_id = $4 AND mine.following_id = u.id) AS is_following
             FROM user_follows uf
             JOIN users u ON uf.following_id = u.id
             WHERE uf.follower_id = $1 AND u.deleted_at IS NULL
             ORDER BY uf.created_at DESC
             LIMIT $2 OFFSET $3`,
            [userId, limit, offset, req.user?.id || null]
        );

        res.json({
            success: true,
            data: {
                following: result.rows.map(u => ({
                    id: u.id,
                    username: u.username,
                    displayName: u.display_name,
                    avatarUrl: u.avatar_url,
                    bio: u.bio,
                    isPremium: u.is_premium,
                    isFollowing: u.is_following
                })),
                pagination: {
                    page,
                    limit,
                    total,
                    pages: Math.ceil(total / limit)
                }
            }
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Obtener colecciones de un usuario
 * GET /api/users/:username/collections
 */
const getUserCollections = async (req, res, next) => {
    try {
        const { username } = req.params;
        const page = parseInt(req.query.page) || 1;
        const limit = Math.min(parseInt(req.query.limit) || 12, 50);
        const offset = (page - 1) * limit;

        const userResult = await query(
            "SELECT id FROM users WHERE username = $1 AND deleted_at IS NULL AND status = 'active'",
            [username.toLowerCase()]
        );

        if (userResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Usuario no encontrado'
            });
        }

        const userId = userResult.rows[0].id;

        const result = await query(
            `SELECT c.*, 
                    (SELECT json_agg(json_build_object('id', s.id, 'title', s.title, 'cover', s.cover_url))
                     FROM (SELECT s.* FROM collection_items ci 
                           JOIN series s ON ci.series_id = s.id 
                           WHERE ci.collection_id = c.id 
                           ORDER BY ci.order_index LIMIT 4) s
                    ) as preview_series
             FROM collections c
             WHERE c.creator_id = $1 AND c.deleted_at IS NULL AND c.visibility = 'public'
             ORDER BY c.created_at DESC
             LIMIT $2 OFFSET $3`,
            [userId, limit, offset]
        );

        const countResult = await query(
            "SELECT COUNT(*) FROM collections WHERE creator_id = $1 AND deleted_at IS NULL AND visibility = 'public'",
            [userId]
        );

        const total = parseInt(countResult.rows[0].count);

        res.json({
            success: true,
            data: {
                collections: result.rows.map(c => ({
                    id: c.id,
                    publicId: c.public_id,
                    name: c.name,
                    slug: require('slugify')(c.name, { lower: true, strict: true }) || 'coleccion',
                    description: c.description,
                    coverUrl: c.cover_url,
                    manhwasCount: c.manhwas_count,
                    followersCount: c.followers_count,
                    likesCount: c.likes_count,
                    isVerified: c.is_verified,
                    previewSeries: c.preview_series || [],
                    createdAt: c.created_at
                })),
                pagination: {
                    page,
                    limit,
                    total,
                    pages: Math.ceil(total / limit)
                }
            }
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Obtener favoritos públicos de un usuario
 * GET /api/users/:username/bookmarks
 */
const getUserBookmarks = async (req, res, next) => {
    try {
        const { username } = req.params;
        const page = parseInt(req.query.page) || 1;
        const limit = Math.min(parseInt(req.query.limit) || 20, 50);
        const offset = (page - 1) * limit;

        const userResult = await query(
            'SELECT id FROM users WHERE username = $1 AND deleted_at IS NULL AND status = $2',
            [username.toLowerCase(), 'active']
        );

        if (userResult.rows.length === 0) {
            return res.status(404).json({ success: false, message: 'Usuario no encontrado' });
        }

        const userId = userResult.rows[0].id;
        const favorites = await query(
            "SELECT visibility, public_id, name FROM collections WHERE creator_id = $1 AND type = 'favorites' AND deleted_at IS NULL",
            [userId]
        );
        const visibility = favorites.rows[0]?.visibility || 'private';
        const isOwner = req.user?.id === userId;
        if (!isOwner && (visibility === 'private' || (req.query.listing === '1' && visibility !== 'public'))) {
            res.set('Cache-Control', 'private, no-store');
            return res.status(404).json({ success: false, message: 'Favoritos no encontrados' });
        }
        res.set('Cache-Control', 'private, no-store');
        const result = await query(
            `SELECT b.id AS bookmark_id, b.created_at,
                    s.id AS series_id, s.title, s.slug, s.cover_url, s.cover_url_web, s.cover_url_tmo, s.cover_url_oni, s.status,
                    s.chapter_count, s.rating_average, s.content_type
             FROM bookmarks b
             JOIN series s ON b.series_id = s.id
             WHERE b.user_id = $1 AND b.is_favorite = true AND s.deleted_at IS NULL
             ORDER BY b.updated_at DESC
             LIMIT $2 OFFSET $3`,
            [userId, limit, offset]
        );
        const countResult = await query(
            'SELECT COUNT(*) FROM bookmarks b JOIN series s ON b.series_id = s.id WHERE b.user_id = $1 AND b.is_favorite = true AND s.deleted_at IS NULL',
            [userId]
        );
        const total = parseInt(countResult.rows[0].count, 10);

        res.json({
            success: true,
            data: {
                visibility,
                publicId: favorites.rows[0]?.public_id || null,
                name: favorites.rows[0]?.name || 'Favoritos',
                bookmarks: result.rows.map((bookmark) => ({
                    id: bookmark.bookmark_id,
                    series: {
                        id: bookmark.series_id,
                        title: bookmark.title,
                        slug: bookmark.slug,
                        cover_url: bookmark.cover_url,
                        cover_url_web: bookmark.cover_url_web,
                        cover_url_tmo: bookmark.cover_url_tmo,
                        cover_url_oni: bookmark.cover_url_oni,
                        coverUrl: bookmark.cover_url || bookmark.cover_url_web || bookmark.cover_url_tmo || bookmark.cover_url_oni,
                        coverUrlWeb: bookmark.cover_url_web,
                        coverUrlTmo: bookmark.cover_url_tmo,
                        coverUrlOni: bookmark.cover_url_oni,
                        status: bookmark.status,
                        chapterCount: bookmark.chapter_count,
                        rating: Number(bookmark.rating_average) || 0,
                        contentType: bookmark.content_type
                    },
                    addedAt: bookmark.created_at
                })),
                pagination: { page, limit, total, pages: Math.ceil(total / limit) }
            }
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Obtener actividad de un usuario
 * GET /api/users/:username/activity
 */
const getUserActivity = async (req, res, next) => {
    try {
        const { username } = req.params;
        const limit = Math.min(parseInt(req.query.limit) || 20, 50);

        const userResult = await query(
            'SELECT id FROM users WHERE username = $1 AND deleted_at IS NULL',
            [username.toLowerCase()]
        );

        if (userResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Usuario no encontrado'
            });
        }

        const userId = userResult.rows[0].id;

        const result = await query(
            `SELECT a.*, u.username, u.avatar_url
             FROM activities a
             JOIN users u ON a.user_id = u.id
             WHERE a.user_id = $1 AND a.is_public = true
             ORDER BY a.created_at DESC
             LIMIT $2`,
            [userId, limit]
        );

        res.json({
            success: true,
            data: {
                activities: result.rows.map(a => ({
                    id: a.id,
                    action: a.action,
                    targetType: a.target_type,
                    targetId: a.target_id,
                    metadata: a.metadata,
                    createdAt: a.created_at
                }))
            }
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Obtener historial de lectura
 * GET /api/users/me/history
 */
const getReadingHistory = async (req, res, next) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = Math.min(parseInt(req.query.limit) || 20, 50);
        const offset = (page - 1) * limit;

        const result = await query(
            `SELECT rh.*, 
                    s.title as series_title, s.slug as series_slug,
                    s.cover_url, s.cover_url_web, s.cover_url_tmo, s.cover_url_oni,
                    c.number as chapter_number, c.title as chapter_title
             FROM reading_history rh
             JOIN series s ON rh.series_id = s.id
             JOIN chapters c ON rh.chapter_id = c.id
             WHERE rh.user_id = $1
             ORDER BY rh.read_at DESC
             LIMIT $2 OFFSET $3`,
            [req.user.id, limit, offset]
        );

        const countResult = await query(
            'SELECT COUNT(*) FROM reading_history WHERE user_id = $1',
            [req.user.id]
        );

        const total = parseInt(countResult.rows[0].count);

        res.json({
            success: true,
            data: {
                history: result.rows.map(h => ({
                    id: h.id,
                    series: {
                        id: h.series_id,
                        title: h.series_title,
                        slug: h.series_slug,
                        cover_url: h.cover_url,
                        cover_url_web: h.cover_url_web,
                        cover_url_tmo: h.cover_url_tmo,
                        cover_url_oni: h.cover_url_oni,
                        coverUrl: h.cover_url || h.cover_url_web || h.cover_url_tmo || h.cover_url_oni,
                        coverUrlWeb: h.cover_url_web,
                        coverUrlTmo: h.cover_url_tmo,
                        coverUrlOni: h.cover_url_oni
                    },
                    chapter: {
                        id: h.chapter_id,
                        number: h.chapter_number,
                        title: h.chapter_title
                    },
                    lastPage: h.last_page,
                    isCompleted: h.is_completed,
                    readAt: h.read_at
                })),
                pagination: {
                    page,
                    limit,
                    total,
                    pages: Math.ceil(total / limit)
                }
            }
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Obtener bookmarks del usuario
 * GET /api/users/me/bookmarks
 */
const getBookmarks = async (req, res, next) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = Math.min(parseInt(req.query.limit) || 20, 50);
        const offset = (page - 1) * limit;

        const result = await query(
            `SELECT b.*, 
                    s.id, s.title, s.slug, s.cover_url, s.cover_url_web, s.cover_url_tmo, s.cover_url_oni, s.status, s.chapter_count,
                    s.rating_average, s.content_type,
                    c.number as last_read_number, c.title as last_read_title
             FROM bookmarks b
             JOIN series s ON b.series_id = s.id
             LEFT JOIN chapters c ON b.last_read_chapter_id = c.id
             WHERE b.user_id = $1 AND b.is_favorite = true AND s.deleted_at IS NULL
             ORDER BY b.updated_at DESC
             LIMIT $2 OFFSET $3`,
            [req.user.id, limit, offset]
        );

        const countResult = await query(
            'SELECT COUNT(*) FROM bookmarks b JOIN series s ON b.series_id = s.id WHERE b.user_id = $1 AND b.is_favorite = true AND s.deleted_at IS NULL',
            [req.user.id]
        );

        const total = parseInt(countResult.rows[0].count);

        res.json({
            success: true,
            data: {
                bookmarks: result.rows.map(b => ({
                    series: {
                        id: b.id,
                        title: b.title,
                        slug: b.slug,
                        cover_url: b.cover_url,
                        cover_url_web: b.cover_url_web,
                        cover_url_tmo: b.cover_url_tmo,
                        cover_url_oni: b.cover_url_oni,
                        coverUrl: b.cover_url || b.cover_url_web || b.cover_url_tmo || b.cover_url_oni,
                        coverUrlWeb: b.cover_url_web,
                        coverUrlTmo: b.cover_url_tmo,
                        coverUrlOni: b.cover_url_oni,
                        status: b.status,
                        chapterCount: b.chapter_count,
                        rating: parseFloat(b.rating_average),
                        contentType: b.content_type
                    },
                    lastRead: b.last_read_chapter_id ? {
                        chapterId: b.last_read_chapter_id,
                        number: b.last_read_number,
                        title: b.last_read_title,
                        page: b.last_read_page,
                        at: b.last_read_at
                    } : null,
                    isCompleted: b.is_completed,
                    notifyNewChapter: b.notify_new_chapter,
                    addedAt: b.created_at,
                    updatedAt: b.updated_at
                })),
                pagination: {
                    page,
                    limit,
                    total,
                    pages: Math.ceil(total / limit)
                }
            }
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Limpiar historial de lectura
 * DELETE /api/users/me/history
 */
const clearHistory = async (req, res, next) => {
    try {
        await query(
            'DELETE FROM reading_history WHERE user_id = $1',
            [req.user.id]
        );

        res.json({
            success: true,
            message: 'Historial limpiado'
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Listar usuarios (Admin)
 * GET /api/users
 */
const listUsers = async (req, res, next) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = Math.min(parseInt(req.query.limit) || 20, 100);
        const offset = (page - 1) * limit;
        const { role, status, search, sort = 'created_at', order = 'desc' } = req.query;

        let whereClause = 'WHERE deleted_at IS NULL';
        const params = [];
        let paramCount = 0;

        if (role) {
            paramCount++;
            whereClause += ` AND role = $${paramCount}`;
            params.push(role);
        }

        if (status) {
            paramCount++;
            whereClause += ` AND status = $${paramCount}`;
            params.push(status);
        }

        if (search) {
            paramCount++;
            whereClause += ` AND (username ILIKE $${paramCount} OR email ILIKE $${paramCount} OR display_name ILIKE $${paramCount})`;
            params.push(`%${search}%`);
        }

        const validSorts = ['created_at', 'username', 'email', 'last_login_at'];
        const sortField = validSorts.includes(sort) ? sort : 'created_at';
        const sortOrder = order === 'asc' ? 'ASC' : 'DESC';

        const result = await query(
            `SELECT id, username, email, display_name, avatar_url, role, status,
                    is_premium, email_verified_at, last_login_at, login_count, created_at
             FROM users
             ${whereClause}
             ORDER BY ${sortField} ${sortOrder}
             LIMIT $${paramCount + 1} OFFSET $${paramCount + 2}`,
            [...params, limit, offset]
        );

        const countResult = await query(
            `SELECT COUNT(*) FROM users ${whereClause}`,
            params
        );

        const total = parseInt(countResult.rows[0].count);

        res.json({
            success: true,
            data: {
                users: result.rows.map(u => ({
                    id: u.id,
                    username: u.username,
                    email: u.email,
                    displayName: u.display_name,
                    avatarUrl: u.avatar_url,
                    role: u.role,
                    status: u.status,
                    isPremium: u.is_premium,
                    isVerified: !!u.email_verified_at,
                    lastLoginAt: u.last_login_at,
                    loginCount: u.login_count,
                    createdAt: u.created_at
                })),
                pagination: {
                    page,
                    limit,
                    total,
                    pages: Math.ceil(total / limit)
                }
            }
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Actualizar rol de usuario (Admin)
 * PUT /api/users/:username/role
 */
const updateUserRole = async (req, res, next) => {
    try {
        const { username } = req.params;
        const { role } = req.body;

        // Verificar rol válido
        const assignableRoles = getAssignableRoles(req.user.role);
        if (!assignableRoles.includes(role)) {
            return res.status(403).json({
                success: false,
                message: 'No puedes asignar este rol'
            });
        }

        // Obtener usuario target
        const userResult = await query(
            'SELECT id, role FROM users WHERE username = $1 AND deleted_at IS NULL',
            [username.toLowerCase()]
        );

        if (userResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Usuario no encontrado'
            });
        }

        const targetUser = userResult.rows[0];

        // Verificar que puede modificar al usuario
        if (!canModifyUser(req.user.role, targetUser.role)) {
            return res.status(403).json({
                success: false,
                message: 'No puedes modificar a un usuario de igual o mayor rango'
            });
        }

        // Actualizar rol
        await query(
            'UPDATE users SET role = $1, updated_at = NOW() WHERE id = $2',
            [role, targetUser.id]
        );
        invalidateUserCache(targetUser.id);

        // Registrar en audit log
        await query(
            `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, old_values, new_values, ip_address)
             VALUES ($1, 'update_role', 'user', $2, $3, $4, $5)`,
            [req.user.id, targetUser.id, JSON.stringify({ role: targetUser.role }), JSON.stringify({ role }), req.ip]
        );

        res.json({
            success: true,
            message: `Rol de ${username} actualizado a ${role}`
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Actualizar estado de usuario (Admin)
 * PUT /api/users/:username/status
 */
const updateUserStatus = async (req, res, next) => {
    try {
        const { username } = req.params;
        const { status, reason } = req.body;

        const validStatuses = ['active', 'suspended', 'banned'];
        if (!validStatuses.includes(status)) {
            return res.status(400).json({
                success: false,
                message: 'Estado inválido'
            });
        }

        // Obtener usuario target
        const userResult = await query(
            'SELECT id, role, status FROM users WHERE username = $1 AND deleted_at IS NULL',
            [username.toLowerCase()]
        );

        if (userResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Usuario no encontrado'
            });
        }

        const targetUser = userResult.rows[0];

        // Verificar que puede modificar al usuario
        if (!canModifyUser(req.user.role, targetUser.role)) {
            return res.status(403).json({
                success: false,
                message: 'No puedes modificar a un usuario de igual o mayor rango'
            });
        }

        // Actualizar estado
        await query(
            'UPDATE users SET status = $1, updated_at = NOW() WHERE id = $2',
            [status, targetUser.id]
        );
        invalidateUserCache(targetUser.id);

        // Registrar en audit log
        await query(
            `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, old_values, new_values, metadata, ip_address)
             VALUES ($1, 'update_status', 'user', $2, $3, $4, $5, $6)`,
            [
                req.user.id,
                targetUser.id,
                JSON.stringify({ status: targetUser.status }),
                JSON.stringify({ status }),
                JSON.stringify({ reason }),
                req.ip
            ]
        );

        // Notificar al usuario
        if (status !== 'active') {
            await query(
                `INSERT INTO notifications (user_id, type, title, message)
                 VALUES ($1, 'account_status', 'Estado de cuenta actualizado', $2)`,
                [targetUser.id, `Tu cuenta ha sido ${status === 'suspended' ? 'suspendida' : 'baneada'}. ${reason || ''}`]
            );
        }

        res.json({
            success: true,
            message: `Estado de ${username} actualizado a ${status}`
        });
    } catch (error) {
        next(error);
    }
};



/**
 * Actualizar usuario parcialmente (PATCH)
 * PATCH /api/users/:id
 */
const updatePartialUser = async (req, res, next) => {
    try {
        const { id } = req.params;
        const { theme_mode, show_active_reader, profile_comment_reactions, profile_comment_showcase_settings } = req.body;

        // Profile updates are owner-only, including requests from administrators.
        if (String(req.user.id) !== String(id)) {
            return res.status(403).json({
                success: false,
                message: 'No tienes permiso para modificar este usuario'
            });
        }

        // Construir query dinámica
        const updates = [];
        const values = [];
        let paramCount = 0;

        if (typeof theme_mode !== 'undefined') {
            paramCount++;
            updates.push(`theme_mode = $${paramCount}`);
            values.push(theme_mode);
        }

        if (typeof show_active_reader !== 'undefined') {
            paramCount++;
            updates.push(`show_active_reader = $${paramCount}`);
            values.push(Boolean(show_active_reader));
        }

        if (typeof profile_comment_reactions !== 'undefined') {
            const allowedReactions = new Set(['like', 'dislike', '❤️', '😂', '🤯', '🫶', '🙃', '🫪']);
            if (!profile_comment_reactions || typeof profile_comment_reactions !== 'object' || Array.isArray(profile_comment_reactions)) {
                return res.status(400).json({ success: false, message: 'Reacciones del perfil inválidas' });
            }
            const normalizedReactions = {};
            for (const [reaction, count] of Object.entries(profile_comment_reactions)) {
                if (!allowedReactions.has(reaction) || !Number.isInteger(count) || count < 0 || count > 99) {
                    return res.status(400).json({ success: false, message: 'Cada reacción debe tener un valor entre 0 y 99' });
                }
                if (count > 0) normalizedReactions[reaction] = count;
            }
            paramCount++;
            updates.push(`profile_comment_reactions = $${paramCount}::jsonb`);
            values.push(JSON.stringify(normalizedReactions));
        }

        if (typeof profile_comment_showcase_settings !== 'undefined') {
            const allowedKeys = new Set(['backgroundColor', 'borderColor', 'textColor', 'hiddenBadgeIds']);
            const settings = profile_comment_showcase_settings;
            const colorPattern = /^#[\da-f]{3}(?:[\da-f]{3})?$/i;
            if (!settings || typeof settings !== 'object' || Array.isArray(settings)
                || Object.keys(settings).some(key => !allowedKeys.has(key))) {
                return res.status(400).json({ success: false, message: 'Personalización del showcase inválida' });
            }
            for (const key of ['backgroundColor', 'borderColor', 'textColor']) {
                if (typeof settings[key] !== 'string' || (settings[key] !== '' && !colorPattern.test(settings[key]))) {
                    return res.status(400).json({ success: false, message: 'Los colores deben usar formato hexadecimal' });
                }
            }
            if (!Array.isArray(settings.hiddenBadgeIds) || settings.hiddenBadgeIds.length > 100
                || settings.hiddenBadgeIds.some(id => typeof id !== 'string' || id.length > 60)) {
                return res.status(400).json({ success: false, message: 'Opciones del showcase inválidas' });
            }
            const normalizedSettings = {
                backgroundColor: settings.backgroundColor,
                borderColor: settings.borderColor,
                textColor: settings.textColor,
                hiddenBadgeIds: [...new Set(settings.hiddenBadgeIds)],
            };
            paramCount++;
            updates.push(`profile_comment_showcase_settings = $${paramCount}::jsonb`);
            values.push(JSON.stringify(normalizedSettings));
        }

        if (updates.length === 0) {
            return res.json({ success: true, message: 'Nada que actualizar' });
        }

        values.push(id);
        const queryText = `UPDATE users SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${paramCount + 1} RETURNING theme_mode, show_active_reader, profile_comment_reactions, profile_comment_showcase_settings`;

        const result = await query(queryText, values);

        if (result.rows.length === 0) {
            return res.status(404).json({ success: false, message: 'Usuario no encontrado' });
        }

        res.json({
            success: true,
            message: 'Usuario actualizado',
            data: {
                user: {
                    theme: {
                        colorScheme: result.rows[0].theme_mode
                    },
                    showActiveReader: result.rows[0].show_active_reader,
                    profileCommentReactions: result.rows[0].profile_comment_reactions || {},
                    profileCommentShowcaseSettings: result.rows[0].profile_comment_showcase_settings || {}
                }
            }
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Obtener calificaciones del usuario (series + capítulos)
 * GET /api/users/:username/ratings
 */
const getUserRatings = async (req, res, next) => {
    try {
        const { username } = req.params;
        const page = parseInt(req.query.page) || 1;
        const limit = Math.min(parseInt(req.query.limit) || 20, 50);
        const offset = (page - 1) * limit;

        const userResult = await query(
            'SELECT id FROM users WHERE username = $1 AND deleted_at IS NULL',
            [username.toLowerCase()]
        );

        if (userResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Usuario no encontrado'
            });
        }

        const userId = userResult.rows[0].id;

        // 1. Obtener ratings de SERIES (tabla ratings)
        const seriesRatings = await query(
            `SELECT r.id, r.score, r.review, r.created_at, r.updated_at,
                    s.id as series_id, s.title as series_title, s.slug as series_slug, 
                    s.cover_url, 'series' as rating_type, NULL as chapter_number
             FROM ratings r
             JOIN series s ON r.series_id = s.id
             WHERE r.user_id = $1
             ORDER BY r.updated_at DESC`,
            [userId]
        );

        // 2. Obtener ratings de capítulos asociados al perfil consultado.
        const chapterRatings = await query(
            `SELECT cv.id, cv.rating * 2 as score, NULL as review, cv.created_at, cv.updated_at,
                    s.id as series_id, s.title as series_title, cv.series_slug as series_slug,
                    s.cover_url, 'chapter' as rating_type, cv.chapter_number
             FROM chapter_votes cv
             JOIN series s ON s.slug = cv.series_slug
             WHERE cv.user_id = $1
             ORDER BY cv.updated_at DESC`,
            [userId]
        );

        // Combinar y ordenar por fecha
        const allRatings = [...seriesRatings.rows, ...chapterRatings.rows]
            .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))
            .slice(offset, offset + limit);

        const total = seriesRatings.rows.length + chapterRatings.rows.length;

        res.json({
            success: true,
            data: {
                ratings: allRatings.map(r => ({
                    id: r.id,
                    score: r.score,
                    review: r.review,
                    ratingType: r.rating_type,
                    chapterNumber: r.chapter_number,
                    createdAt: r.created_at,
                    updatedAt: r.updated_at,
                    series: {
                        id: r.series_id,
                        title: r.series_title,
                        slug: r.series_slug,
                        coverUrl: r.cover_url
                    }
                })),
                pagination: {
                    page,
                    limit,
                    total,
                    totalPages: Math.ceil(total / limit)
                }
            }
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Obtener comentarios del usuario
 * GET /api/users/:username/comments
 */
const getUserComments = async (req, res, next) => {
    try {
        const { username } = req.params;
        const page = parseInt(req.query.page) || 1;
        const limit = Math.min(parseInt(req.query.limit) || 20, 50);
        const offset = (page - 1) * limit;

        const userResult = await query(
            'SELECT id FROM users WHERE username = $1 AND deleted_at IS NULL',
            [username.toLowerCase()]
        );

        if (userResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Usuario no encontrado'
            });
        }

        const userId = userResult.rows[0].id;

        // Obtener comentarios con información del contexto
        const result = await query(
            `SELECT c.id, c.content, c.target_type, c.target_id, c.rating,
                    c.is_spoiler, c.likes_count, c.dislikes_count, c.replies_count,
                    c.created_at,
                    CASE 
                        WHEN c.target_type = 'series' THEN s.title
                        WHEN c.target_type = 'chapter' THEN CONCAT(s2.title, ' - Cap. ', ch.number)
                        ELSE NULL
                    END as target_title,
                    CASE 
                        WHEN c.target_type = 'series' THEN s.slug
                        WHEN c.target_type = 'chapter' THEN s2.slug
                        ELSE NULL
                    END as series_slug,
                    CASE 
                        WHEN c.target_type = 'series' THEN s.cover_url
                        WHEN c.target_type = 'chapter' THEN s2.cover_url
                        ELSE NULL
                    END as cover_url,
                    ch.number as chapter_number
             FROM comments c
             LEFT JOIN series s ON c.target_type = 'series' AND c.target_id = s.id
             LEFT JOIN chapters ch ON c.target_type = 'chapter' AND c.target_id::text = ch.id::text
             LEFT JOIN series s2 ON ch.series_id = s2.id
             WHERE c.user_id = $1 AND c.status = 'visible'
             ORDER BY c.created_at DESC
             LIMIT $2 OFFSET $3`,
            [userId, limit, offset]
        );

        // Contar total
        const countResult = await query(
            "SELECT COUNT(*) FROM comments WHERE user_id = $1 AND status = 'visible'",
            [userId]
        );

        const total = parseInt(countResult.rows[0].count);

        res.json({
            success: true,
            data: {
                comments: result.rows.map(c => ({
                    id: c.id,
                    content: c.content,
                    targetType: c.target_type,
                    targetId: c.target_id,
                    targetTitle: c.target_title,
                    seriesSlug: c.series_slug,
                    coverUrl: c.cover_url,
                    chapterNumber: c.chapter_number,
                    rating: c.rating,
                    isSpoiler: c.is_spoiler,
                    likesCount: c.likes_count,
                    dislikesCount: c.dislikes_count,
                    repliesCount: c.replies_count,
                    createdAt: c.created_at,
                })),
                pagination: {
                    page,
                    limit,
                    total,
                    totalPages: Math.ceil(total / limit)
                }
            }
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Obtener información de XP y nivel del usuario actual
 * GET /api/users/me/xp
 */
const getUserXp = async (req, res, next) => {
    try {
        const userId = req.user.id;

        // Obtener datos del usuario
        const userResult = await query(
            'SELECT experience, level FROM users WHERE id = $1',
            [userId]
        );

        if (userResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Usuario no encontrado'
            });
        }

        const { experience, level: dbLevel } = userResult.rows[0];
        const currentXp = parseInt(experience) || 0;

        // Calcular información completa del nivel
        const levelInfo = getLevelInfo(currentXp);

        // Obtener XP ganado hoy
        const dailyXpResult = await query(
            `SELECT xp_earned, chapters_read
             FROM user_xp_daily
             WHERE user_id = $1 AND date = CURRENT_DATE`,
            [userId]
        );

        const dailyXp = dailyXpResult.rows[0]
            ? {
                  earned: parseInt(dailyXpResult.rows[0].xp_earned) || 0,
                  chaptersRead: parseInt(dailyXpResult.rows[0].chapters_read) || 0,
                  limit: getXpConfig().DAILY_LIMIT,
                  remaining: Math.max(0, getXpConfig().DAILY_LIMIT - (parseInt(dailyXpResult.rows[0].xp_earned) || 0))
              }
            : {
                  earned: 0,
                  chaptersRead: 0,
                  limit: getXpConfig().DAILY_LIMIT,
                  remaining: getXpConfig().DAILY_LIMIT
              };

        // Obtener historial reciente (últimos 7 días)
        const historyResult = await query(
            `SELECT date, xp_earned, chapters_read
             FROM user_xp_daily
             WHERE user_id = $1 AND date >= CURRENT_DATE - INTERVAL '7 days'
             ORDER BY date DESC`,
            [userId]
        );

        const weekHistory = historyResult.rows.map(row => ({
            date: row.date,
            xp: parseInt(row.xp_earned),
            chapters: parseInt(row.chapters_read)
        }));

        // Obtener total de capítulos únicos leídos
        const totalChaptersResult = await query(
            `SELECT COUNT(DISTINCT chapter_id) as total
             FROM reading_history
             WHERE user_id = $1 AND is_completed = true`,
            [userId]
        );

        const totalChapters = parseInt(totalChaptersResult.rows[0]?.total) || 0;

        res.json({
            success: true,
            data: {
                xp: {
                    total: currentXp,
                    daily: dailyXp,
                    weekHistory
                },
                level: {
                    current: levelInfo.level,
                    name: levelInfo.name,
                    color: levelInfo.color,
                    icon: levelInfo.icon,
                    description: levelInfo.description,
                    progress: levelInfo.progress,
                    xpToNextLevel: levelInfo.xpToNextLevel,
                    nextLevelXp: levelInfo.nextLevelXp,
                    isMaxLevel: levelInfo.level === 4
                },
                stats: {
                    totalChaptersCompleted: totalChapters,
                    xpPerChapter: getXpConfig().CHAPTER_COMPLETE,
                    minReadTimeSeconds: getXpConfig().MIN_READ_TIME_SECONDS
                },
                allLevels: Object.values(LEVEL_CONFIG)
            }
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getProfile,
    getTopUsersByStreak,
    getTopUsersByXP,
    checkUsername,
    validateUsername,
    updateProfile,
    updateAvatar,
    updateBanner,
    updatePreferences,
    followUser,
    unfollowUser,
    getUserFollowers,
    getUserFollowing,
    getUserCollections,
    getUserBookmarks,
    getUserActivity,
    getUserRatings,
    getUserComments,
    getReadingHistory,
    getBookmarks,
    clearHistory,
    listUsers,
    updateUserRole,
    updateUserStatus,
    updatePartialUser,
    getUserXp
};
