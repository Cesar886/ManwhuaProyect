'use client';

import { useState } from 'react';
import { Box } from '@mantine/core';
import { getAnimatedBannerPreset, isAnimatedBanner } from '@/lib/bannerPresets';

/**
 * Banner media renderer shared by profile headers and the edit preview.
 * Videos are muted and looped so browsers allow autoplay; failed videos fall
 * back to the supplied color/gradient background without a broken media icon.
 */
export default function ProfileBannerVisual({
  bannerUrl,
  bannerType,
  bannerPresetId,
  positionX = 50,
  positionY = 50,
  overlay,
  fallback = 'linear-gradient(120deg, #164e63, #312e81)',
  className,
  style,
  ...props
}) {
  const [failedVideoSrc, setFailedVideoSrc] = useState(null);
  const animatedPreset = getAnimatedBannerPreset(bannerPresetId);
  const videoSrc = animatedPreset?.src || bannerUrl;
  const presetBanner = isAnimatedBanner(bannerType, bannerPresetId);
  const animated = presetBanner && failedVideoSrc !== videoSrc;

  return (
    <Box
      aria-hidden="true"
      className={className}
      style={{
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
        background: fallback,
        ...style,
      }}
      {...props}
    >
      {animated ? (
        <video
          autoPlay
          loop
          muted
          playsInline
          onError={() => setFailedVideoSrc(videoSrc)}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: `${positionX}% ${positionY}%`,
          }}
        >
          <source src={videoSrc} type="video/mp4" />
        </video>
      ) : !presetBanner && bannerUrl ? (
        <Box
          style={{
            position: 'absolute',
            inset: 0,
            backgroundImage: `url("${bannerUrl}")`,
            backgroundPosition: `${positionX}% ${positionY}%`,
            backgroundSize: 'cover',
          }}
        />
      ) : null}
      {overlay && <Box style={{ position: 'absolute', inset: 0, background: overlay }} />}
    </Box>
  );
}
