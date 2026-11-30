/**
 * @typedef {Object} AnimatedBannerPreset
 * @property {string} id Stable identifier stored with the profile.
 * @property {string} name Human-readable name shown in the banner picker.
 * @property {string} src Public URL used to render the animation.
 * @property {string} preview Public URL used by the picker preview.
 * @property {string} type Always `animated_preset` for catalog entries.
 */

/** @type {readonly AnimatedBannerPreset[]} */
export const ANIMATED_BANNER_PRESETS = Object.freeze([
  Object.freeze({
    id: 'premium-1',
    name: 'Thalia',
    src: '/banners/animated/banner-premium-1.mp4',
    preview: '/banners/animated/banner-premium-1.mp4',
    type: 'animated_preset',
  }),
  Object.freeze({
    id: 'premium-2',
    name: 'Thalia',
    src: 'https://manwhaimperial.sfo3.digitaloceanspaces.com/banners/animated/banner-premium-2.mp4',
    preview: 'https://manwhaimperial.sfo3.digitaloceanspaces.com/banners/animated/banner-premium-2.mp4',
    type: 'animated_preset',
  }),
  Object.freeze({
    id: 'premium-3',
    name: 'Banner animado',
    src: 'https://manwhaimperial.sfo3.digitaloceanspaces.com/banners/animated/banner-premium-3.mp4',
    preview: 'https://manwhaimperial.sfo3.digitaloceanspaces.com/banners/animated/banner-premium-3.mp4',
    type: 'animated_preset',
  }),
]);

export const getAnimatedBannerPreset = (presetId) =>
  ANIMATED_BANNER_PRESETS.find((preset) => preset.id === presetId) || null;

export const isAnimatedBanner = (bannerType, presetId) =>
  bannerType === 'animated_preset' || Boolean(getAnimatedBannerPreset(presetId));
