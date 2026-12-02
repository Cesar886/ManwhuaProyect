const { validateProfileAppearance, ALLOWED_PROFILE_BACKGROUNDS, ALLOWED_PROFILE_TEXTURES, isVipProfileBackground, isVipProfileTexture, CUSTOM_PROFILE_COLOR_PATTERN } = require('./profileAppearance');

describe('profile appearance validation', () => {
  test.each([
    ['profileBackground', 'rosa-neon', ALLOWED_PROFILE_BACKGROUNDS],
    ['profileBackground', 'rosa-neon-pastel', ALLOWED_PROFILE_BACKGROUNDS],
    ['profileTexture', 'puntos', ALLOWED_PROFILE_TEXTURES],
    ['profileTexture', 'corazones', ALLOWED_PROFILE_TEXTURES],
    ['profileTexture', 'espadas', ALLOWED_PROFILE_TEXTURES],
  ])('accepts a valid %s', (field, value, allowed) => {
    expect(validateProfileAppearance(field, value, allowed)).toBeNull();
  });

  test.each([
    ['profileBackground', 'no-existe', ALLOWED_PROFILE_BACKGROUNDS],
    ['profileTexture', 'no-existe', ALLOWED_PROFILE_TEXTURES],
  ])('rejects an invalid %s', (field, value, allowed) => {
    expect(validateProfileAppearance(field, value, allowed)).toEqual({
      field,
      message: expect.stringContaining(field),
    });
  });

  test('accepts null', () => {
    expect(validateProfileAppearance('profileBackground', null, ALLOWED_PROFILE_BACKGROUNDS)).toBeNull();
    expect(validateProfileAppearance('profileTexture', null, ALLOWED_PROFILE_TEXTURES)).toBeNull();
  });

  test('treats an absent field as unchanged', () => {
    expect(validateProfileAppearance('profileBackground', undefined, ALLOWED_PROFILE_BACKGROUNDS)).toBeNull();
    expect(validateProfileAppearance('profileTexture', undefined, ALLOWED_PROFILE_TEXTURES)).toBeNull();
  });

  test('recognizes only the five VIP pastel keys and strict custom colors', () => {
    expect(isVipProfileBackground('amarillo-vainilla-pastel')).toBe(true);
    expect(isVipProfileBackground('amarillo-neon-pastel')).toBe(false);
    expect(isVipProfileBackground('#A855F7')).toBe(true);
    expect(CUSTOM_PROFILE_COLOR_PATTERN.test('#A855F77')).toBe(false);
    expect(CUSTOM_PROFILE_COLOR_PATTERN.test('red')).toBe(false);
  });

  test('recognizes only the four VIP textures', () => {
    expect(isVipProfileTexture('estrellas')).toBe(true);
    expect(isVipProfileTexture('petalos-sakura')).toBe(true);
    expect(isVipProfileTexture('corazones')).toBe(true);
    expect(isVipProfileTexture('espadas')).toBe(true);
    expect(isVipProfileTexture('puntos')).toBe(false);
    expect(isVipProfileTexture(null)).toBe(false);
  });
});
