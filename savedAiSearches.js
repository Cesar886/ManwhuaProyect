'use strict';

// Archivo propiedad del servicio de IA. Solo conserva resultados reales de
// búsquedas normales; las filas públicas nunca solicitan nuevas búsquedas.
const fs = require('fs');
const path = require('path');

const MAX_ENTRIES = 2000;
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

function createSavedAiSearches(directory = __dirname) {
    const entries = new Map();
    for (const lang of ['es', 'en']) {
        const file = path.join(directory, `saved_ai_searches_${lang}.json`);
        if (!fs.existsSync(file)) continue;
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (!Array.isArray(parsed?.entries)) throw new Error(`Invalid saved AI searches for ${lang}`);
        for (const item of parsed.entries) {
            if (item?.lang === lang && typeof item.key === 'string'
                && Array.isArray(item.slugs) && Number.isFinite(Date.parse(item.savedAt))) {
                entries.set(`${lang}:${item.key}`, item);
            }
        }
    }

    function save(lang) {
        const file = path.join(directory, `saved_ai_searches_${lang}.json`);
        const now = Date.now();
        const rows = [...entries.values()]
            .filter((item) => item.lang === lang && now - Date.parse(item.savedAt) <= MAX_AGE_MS)
            .sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt))
            .slice(0, MAX_ENTRIES);
        const temp = `${file}.${process.pid}.tmp`;
        const fd = fs.openSync(temp, 'w', 0o600);
        try {
            fs.writeFileSync(fd, JSON.stringify({ version: 1, entries: rows }));
            fs.fsyncSync(fd);
        } finally {
            fs.closeSync(fd);
        }
        fs.renameSync(temp, file);
        for (const [key, item] of entries) {
            if (item.lang === lang && !rows.includes(item)) entries.delete(key);
        }
    }

    function record({ lang, key, source, series, suspicious }) {
        if (suspicious || source !== 'ai' || !['es', 'en'].includes(lang)
            || typeof key !== 'string' || !key.trim()) return false;
        const slugs = [...new Set((Array.isArray(series) ? series : [])
            .map((item) => typeof item?.slug === 'string' ? item.slug : '')
            .filter(Boolean))].slice(0, 30);
        if (slugs.length < 3) return false;
        entries.set(`${lang}:${key}`, { lang, key, source: 'ai', slugs, savedAt: new Date().toISOString() });
        save(lang);
        return true;
    }

    return { record, count: (lang) => [...entries.values()].filter((item) => item.lang === lang).length };
}

module.exports = { createSavedAiSearches };
