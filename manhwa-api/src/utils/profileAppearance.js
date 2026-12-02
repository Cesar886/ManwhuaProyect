// Keep these keys synchronized with manhwa-nextjs/src/lib/profileAppearance.js.
const ALLOWED_PROFILE_BACKGROUNDS = new Set([
  'rosa-neon', 'verde-lima', 'cian-electrico', 'rosa-chicle', 'violeta',
  'amarillo-vainilla', 'amarillo-neon', 'melocoton', 'rojo-puro', 'naranja',
  'rosa-neon-pastel', 'verde-lima-pastel', 'cian-electrico-pastel', 'rosa-chicle-pastel',
  'violeta-pastel', 'amarillo-vainilla-pastel', 'amarillo-neon-pastel', 'melocoton-pastel',
  'rojo-puro-pastel', 'naranja-pastel',
]);

const ALLOWED_PROFILE_TEXTURES = new Set([
  'puntos', 'estrellas', 'petalos-sakura', 'corazones', 'espadas',
]);

const ALLOWED_PROFILE_TEXT_COLORS = new Set(['white', 'black']);
const VIP_PROFILE_TEXTURES = new Set(['estrellas', 'petalos-sakura', 'corazones', 'espadas']);
const VIP_PROFILE_BACKGROUNDS = new Set([
  'rosa-chicle-pastel', 'violeta-pastel', 'amarillo-vainilla-pastel',
  'rojo-puro-pastel', 'naranja-pastel',
]);
const CUSTOM_PROFILE_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

function validateProfileAppearance(field, value, allowedKeys) {
  if (typeof value === 'undefined') return null;
  if (value === null) return null;
  if (typeof value !== 'string' || !allowedKeys.has(value)) {
    return {
      field,
      message: `Valor no permitido para ${field}. Debe ser null o una clave válida.`,
    };
  }
  return null;
}

function isVipProfileBackground(value) {
  return VIP_PROFILE_BACKGROUNDS.has(value) || CUSTOM_PROFILE_COLOR_PATTERN.test(value);
}

function isVipProfileTexture(value) {
  return VIP_PROFILE_TEXTURES.has(value);
}

module.exports = {
  ALLOWED_PROFILE_BACKGROUNDS,
  ALLOWED_PROFILE_TEXTURES,
  ALLOWED_PROFILE_TEXT_COLORS,
  validateProfileAppearance,
  isVipProfileBackground,
  isVipProfileTexture,
  CUSTOM_PROFILE_COLOR_PATTERN,
};
