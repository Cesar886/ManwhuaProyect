#!/usr/bin/env node
'use strict';

// Auditoría de solo lectura. No imprime consultas, títulos, rutas, errores de
// conexión ni credenciales. Los cuatro JSON pertenecen al servicio de IA.
const fs = require('fs/promises');
const path = require('path');
const { Client } = require('pg');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const LANGS = ['es', 'en'];
const RETRY_DELAYS_MS = [0, 100, 250, 500, 1000, 2000];
const SIMILAR = {
    es: /similares?\s*(?:a\b|al\b)/i,
    en: /similar\s+to\b/i,
};
const EXACT_SIMILAR = {
    es: /^(?:manhwas?\s+)?similares?\s+(?:a|al)\s+(.+)$/i,
    en: /^(?:manhwas?\s+)?similar\s+to\s+(.+)$/i,
};

// Misma política que src/services/homeRows.js. Se mantiene aquí para que el
// auditor pueda copiarse y ejecutarse sin importar módulos del servidor API.
function languageOf(series) {
    const raw = String(series?.language || '').trim().toLowerCase().replace('_', '-');
    if (['en', 'eng', 'english', 'ingles', 'inglés'].includes(raw) || raw.startsWith('en-')) return 'en';
    if (['es', 'spa', 'esp', 'spanish', 'español', 'espanol', 'castellano'].includes(raw) || raw.startsWith('es-')) return 'es';
    return raw ? null : 'es';
}

const ADULT_WORDS = ['adult', 'hentai', 'smut', 'mature', 'ntr', 'milf', 'mujer mayor', 'madrastra', 'madre e hija', 'amigos con derechos', 'relacion secreta'];
function validSeries(series, lang, adultMode = false) {
    if (!series?.slug || !series?.title || languageOf(series) !== lang) return false;
    if (Number(series.chapter_count) < 1 || series.deleted_at) return false;
    if (!adultMode && series.is_adult) return false;
    if (!adultMode && (series.genres || []).some((genre) => ADULT_WORDS.some((word) => String(genre).toLowerCase().includes(word)))) return false;
    return true;
}

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

async function readStableJson(file) {
    for (const delay of RETRY_DELAYS_MS) {
        if (delay) await sleep(delay);
        try {
            const before = await fs.stat(file);
            const raw = await fs.readFile(file, 'utf8');
            const after = await fs.stat(file);
            if (before.size !== after.size || before.mtimeMs !== after.mtimeMs ||
                Buffer.byteLength(raw, 'utf8') !== after.size) continue;
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) return parsed;
        } catch (error) {
            if (error?.code === 'ENOENT') return null;
            // saveCacheAsync escribe en el destino: una lectura concurrente puede
            // encontrar un JSON truncado. Reintentar sin exponer el contenido.
        }
    }
    return null;
}

function normalizeTitle(value) {
    return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .toLocaleLowerCase('es').replace(/\s+/g, ' ').trim();
}

function references(payload) {
    if (!Array.isArray(payload?.series)) return [];
    return payload.series.map((item) => {
        if (item && typeof item === 'object') {
            return { slug: typeof item.slug === 'string' ? item.slug : null,
                id: item.id == null ? null : String(item.id) };
        }
        return { slug: null, id: item == null ? null : String(item) };
    });
}

function formatOf(payload) {
    const items = payload?.series;
    if (!Array.isArray(items) || !items.length) return null;
    const objects = items.some((item) => item && typeof item === 'object');
    const ids = items.some((item) => item != null && typeof item !== 'object');
    return objects && ids ? 'mixed' : objects ? 'objects' : 'legacy_ids';
}

function resolveRefs(payload, bySlug, byId) {
    const seen = new Set();
    const resolved = [];
    for (const ref of references(payload)) {
        const row = (ref.slug && bySlug.get(ref.slug)) || (ref.id && byId.get(ref.id));
        if (row && !seen.has(row.slug)) {
            seen.add(row.slug);
            resolved.push(row);
        }
    }
    return resolved;
}

function validRows(rows, lang, adultMode, used = new Set()) {
    return rows.filter((row) => validSeries(row, lang, adultMode) && !used.has(row.slug)).slice(0, 8);
}

function verifiedOrigin(query, lang, byTitle, adultMode) {
    const match = String(query || '').trim().match(EXACT_SIMILAR[lang]);
    if (!match) return null;
    const matches = byTitle.get(normalizeTitle(match[1])) || [];
    return matches.length === 1 && validSeries(matches[0], lang, adultMode) ? matches[0] : null;
}

function candidateRows(candidate, lang, adultMode, bySlug, byId, byTitle, used = new Set()) {
    const origin = candidate.type === 'similar'
        ? verifiedOrigin(candidate.history.query, lang, byTitle, adultMode) : null;
    if (candidate.type === 'similar' && !origin) return [];
    return validRows(resolveRefs(candidate.payload, bySlug, byId).filter((row) =>
        row.slug !== origin?.slug), lang, adultMode, used);
}

function countSelectable(candidates, lang, adultMode, bySlug, byId, byTitle) {
    const used = new Set();
    const usedQueries = new Set();
    const totals = { popular: 0, similar: 0 };
    for (const type of ['popular', 'similar']) {
        for (const candidate of candidates.filter((item) => item.type === type)) {
            if (totals[type] === 5) break;
            const key = String(candidate.history.key || '').trim().toLowerCase();
            if (!key || usedQueries.has(key)) continue;
            const rows = candidateRows(candidate, lang, adultMode, bySlug, byId, byTitle, used);
            if (rows.length < 3) continue;
            rows.forEach((row) => used.add(row.slug));
            usedQueries.add(key);
            totals[type]++;
        }
    }
    return totals;
}

function countRescued(candidates, lang, adultMode, byTitle) {
    let rescued = 0;
    for (const candidate of candidates) {
        const seen = new Set();
        for (const title of (Array.isArray(candidate.history.resultTitles)
            ? candidate.history.resultTitles.slice(0, 5) : [])) {
            const matches = byTitle.get(normalizeTitle(title)) || [];
            if (matches.length !== 1) continue; // Título ambiguo: no inferir identidad.
            const row = matches[0];
            if (validSeries(row, lang, adultMode)) seen.add(row.slug);
        }
        if (seen.size >= 3) rescued++;
    }
    return rescued;
}

function blank(lang) {
    return {
        lang, files_available: 0, postgres_available: null,
        queries: null, uses_5_source_ai: null, excluded_suspicious: null,
        saved_result: null,
        saved_objects: null, saved_legacy_ids: null, saved_mixed: null,
        saved_ai_result: null,
        valid_3_popular_nonadult: null, valid_3_similar_nonadult: null,
        selectable_popular_nonadult: null, selectable_similar_nonadult: null,
        popular_without_saved_result: null, popular_without_saved_result_last_ai: null,
        popular_rescued_by_5_titles_nonadult: null,
    };
}

async function loadCatalog() {
    const client = new Client({
        host: process.env.DB_HOST || 'localhost',
        port: Number(process.env.DB_PORT || 5432),
        database: process.env.DB_NAME || 'manhwa_db',
        user: process.env.DB_USER || 'manhwa_app',
        password: process.env.DB_PASSWORD,
        connectionTimeoutMillis: 5000,
    });
    try {
        await client.connect();
        await client.query('BEGIN READ ONLY');
        await client.query("SET LOCAL statement_timeout = '20000ms'");
        const result = await client.query(`
            SELECT s.id, s.slug, s.title, s.original_title, s.alternative_titles,
                   s.language, s.is_adult,
                   s.chapter_count, s.deleted_at,
                   COALESCE(array_agg(g.name) FILTER (WHERE g.name IS NOT NULL), '{}') AS genres
            FROM series s
            LEFT JOIN series_genres sg ON sg.series_id = s.id
            LEFT JOIN genres g ON g.id = sg.genre_id
            GROUP BY s.id
        `);
        await client.query('ROLLBACK');
        return result.rows;
    } catch {
        return null;
    } finally {
        await client.end().catch(() => {});
    }
}

async function main() {
    const args = process.argv.slice(2);
    const dir = args.length === 2 && args[0] === '--dir'
        ? path.resolve(args[1]) : args.length === 0
            ? path.resolve(__dirname, '..', '..') : null;
    if (!dir) {
        LANGS.forEach((lang) => console.log(JSON.stringify(blank(lang))));
        process.exitCode = 2;
        return;
    }

    const files = {};
    for (const lang of LANGS) {
        files[lang] = {
            history: await readStableJson(path.join(dir, `query_history_${lang}.json`)),
            cache: await readStableJson(path.join(dir, `ai_search_cache_${lang}.json`)),
        };
    }
    const hasCompleteFiles = LANGS.some((lang) => files[lang].history && files[lang].cache);
    const catalog = hasCompleteFiles ? await loadCatalog() : null;
    const bySlug = new Map((catalog || []).map((row) => [row.slug, row]));
    const byId = new Map((catalog || []).map((row) => [String(row.id), row]));
    const byTitle = new Map();
    for (const row of catalog || []) {
        for (const title of [row.title, row.original_title, ...(row.alternative_titles || [])]) {
            const key = normalizeTitle(title);
            if (!key) continue;
            if (!byTitle.has(key)) byTitle.set(key, new Map());
            byTitle.get(key).set(row.id, row);
        }
    }
    for (const [key, matches] of byTitle) {
        byTitle.set(key, [...matches.values()]);
    }

    for (const lang of LANGS) {
        const { history, cache } = files[lang];
        const out = blank(lang);
        out.files_available = Number(!!history) + Number(!!cache);
        if (history && cache) out.postgres_available = Number(!!catalog);
        if (!history || !cache) {
            console.log(JSON.stringify(out));
            process.exitCode = 2;
            continue;
        }

        const saved = new Map(cache.filter((entry) => Array.isArray(entry) &&
            typeof entry[0] === 'string' && entry[0].startsWith(`${lang}:`)));
        out.queries = history.filter((item) => typeof item?.query === 'string' && item.query.trim()).length;
        const usedAi = history.filter((item) => item && Number(item.count) >= 5 && item.source === 'ai');
        out.uses_5_source_ai = usedAi.length;
        out.excluded_suspicious = usedAi.filter((item) => item.suspicious).length;
        const candidates = usedAi.filter((item) => !item.suspicious);
        const savedResults = [];
        const eligible = [];
        const unsavedPopular = [];
        for (const item of candidates) {
            const key = typeof item.key === 'string' ? item.key : '';
            const payload = saved.get(`${lang}:${key}`)?.data;
            const type = SIMILAR[lang].test(item.query || '') ? 'similar' : 'popular';
            const format = formatOf(payload);
            if (!format) {
                if (type === 'popular') unsavedPopular.push({ history: item });
                continue;
            }
            const candidate = { history: item, payload, type };
            savedResults.push(candidate);
            if (payload.source === 'ai') eligible.push(candidate);
        }
        eligible.sort((a, b) => Number(b.history.count) - Number(a.history.count));
        out.saved_result = savedResults.length;
        out.saved_objects = savedResults.filter((item) => formatOf(item.payload) === 'objects').length;
        out.saved_legacy_ids = savedResults.filter((item) => formatOf(item.payload) === 'legacy_ids').length;
        out.saved_mixed = savedResults.filter((item) => formatOf(item.payload) === 'mixed').length;
        out.saved_ai_result = eligible.length;
        out.popular_without_saved_result = unsavedPopular.length;
        const lastAiPopular = unsavedPopular.filter((item) => item.history.lastSource === 'ai');
        out.popular_without_saved_result_last_ai = lastAiPopular.length;

        if (catalog) {
            for (const type of ['popular', 'similar']) {
                out[`valid_3_${type}_nonadult`] = eligible.filter((item) => item.type === type &&
                    candidateRows(item, lang, false, bySlug, byId, byTitle).length >= 3).length;
            }
            const normal = countSelectable(eligible, lang, false, bySlug, byId, byTitle);
            out.selectable_popular_nonadult = normal.popular;
            out.selectable_similar_nonadult = normal.similar;
            out.popular_rescued_by_5_titles_nonadult = countRescued(lastAiPopular, lang, false, byTitle);
        }
        console.log(JSON.stringify(out));
    }
}

main().catch(() => {
    LANGS.forEach((lang) => console.log(JSON.stringify(blank(lang))));
    process.exitCode = 2;
});
