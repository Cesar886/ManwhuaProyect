// Límites de descargas por usuario y navegador.
export const OFFLINE_LIMITS = Object.freeze({
  maxChapters: 300,
  concurrentChapters: 2,
  concurrentPagesPerChapter: 2,
  largeSeriesThreshold: 100,
  batchSizes: Object.freeze([50, 100]),
  estimatedBytesPerPage: 400000,
});
