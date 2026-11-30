import { selectValidRows } from './homeRowValidation.mjs';

export function readHomeRows(storage, scope, lang) {
  try {
    if (!storage || !scope) return [];
    const parsed = JSON.parse(storage.getItem(`mi-home-rows-v2:${scope}`) || 'null');
    if (!Array.isArray(parsed?.rows)) return [];
    const rows = selectValidRows(parsed.rows, lang, 8);
    return rows;
  } catch {
    return [];
  }
}

export function writeHomeRows(storage, scope, lang, rows) {
  try {
    if (!storage || !scope) return false;
    const valid = selectValidRows(rows, lang, 8);
    if (!valid.length || valid.every((row) => row.source === 'postgresql')) return false;
    const existing = readHomeRows(storage, scope, lang);
    if (existing.length > valid.length) return false;
    storage.setItem(`mi-home-rows-v2:${scope}`, JSON.stringify({ rows: valid, savedAt: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

function completePublicRows(rows, lang) {
  const valid = selectValidRows(rows, lang, 10);
  return valid.length === 10
    && valid.filter((row) => row.type === 'popular').length === 5
    && valid.filter((row) => row.type === 'similar').length === 5 ? valid : [];
}

export function readPublicHomeRows(storage, scope, lang) {
  try {
    if (!storage || !scope) return [];
    const saved = JSON.parse(storage.getItem(`mi-public-home-v2:${scope}`) || 'null');
    const ageMs = Date.now() - Number(saved?.savedAt);
    if (!Number.isFinite(ageMs) || ageMs < 0 || ageMs > 30 * 60 * 1000) return [];
    return completePublicRows(saved.rows, lang);
  } catch {
    return [];
  }
}

export function writePublicHomeRows(storage, scope, lang, rows) {
  try {
    if (!storage || !scope) return false;
    const valid = completePublicRows(rows, lang);
    if (!valid.length) return false;
    storage.setItem(`mi-public-home-v2:${scope}`, JSON.stringify({ rows: valid, savedAt: Date.now() }));
    return true;
  } catch {
    return false;
  }
}
