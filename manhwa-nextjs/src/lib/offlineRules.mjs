import { OFFLINE_LIMITS } from './offlineConfig.mjs';

export function hasCapacity(estimate, bytes) {
  return !estimate?.quota || estimate.quota - (estimate.usage || 0) >= bytes * 1.05;
}

export function countsTowardsLimit(record) {
  return ['downloaded', 'queued', 'downloading'].includes(record.status)
    || (record.status === 'error' && Number(record.completed || 0) > 0);
}

export function countUsedSlots(records) {
  return records.filter(countsTowardsLimit).length;
}

export function pendingChapters(chapters, records) {
  const byNumber = new Map(records.map((record) => [String(record.chapter), record]));
  return chapters.filter((chapter) => !['downloaded', 'queued', 'downloading'].includes(byNumber.get(String(chapter.number))?.status))
    .sort((a, b) => Number(a.number) - Number(b.number));
}

export function nextChapters(chapters, records, count) {
  return pendingChapters(chapters, records).slice(0, count);
}

export function rangeChapters(chapters, records, from, to) {
  if (from === '' || to === '') return [];
  const start = Number(from);
  const end = Number(to);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return [];
  return pendingChapters(chapters, records).filter((chapter) => Number(chapter.number) >= start && Number(chapter.number) <= end);
}

export function fitsChapterLimit(used, selected) {
  return used + selected <= OFFLINE_LIMITS.maxChapters;
}
