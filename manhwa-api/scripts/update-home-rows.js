#!/usr/bin/env node
'use strict';

// Lee exclusivamente resultados que el servicio de IA ya guardó en disco.
// Nunca hace peticiones HTTP ni llama al proveedor. --apply habilita escritura.
const fs = require('fs/promises');
const path = require('path');
const { Client } = require('pg');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { validSeries, chooseRows } = require('../src/services/homeRows');

const aiDir = process.env.AI_CACHE_DIR || path.resolve(__dirname, '..', '..');
const apply = process.argv.includes('--apply');
const approvalsPath = path.join(__dirname, 'home-approved-popular.json');
const similar = {
    es: /^(?:manhwas?\s+)?similares?\s+(?:a|al)\s+(.+)$/i,
    en: /^(?:manhwas?\s+)?similar\s+to\s+(.+)$/i,
};

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function readJson(file) {
    for (const delay of [0, 100, 250, 500, 1000]) {
        if (delay) await pause(delay);
        try {
            const before = await fs.stat(file);
            const raw = await fs.readFile(file, 'utf8');
            const after = await fs.stat(file);
            if (before.size === after.size && before.mtimeMs === after.mtimeMs) return JSON.parse(raw);
        } catch (error) {
            if (error?.code === 'ENOENT') return null;
        }
    }
    return null;
}

const normalize = (value) => String(value || '').normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

function buildTitleIndex(catalog) {
    const index = new Map();
    for (const series of catalog) {
        for (const name of [series.title, series.original_title, ...(series.alternative_titles || [])]) {
            const key = normalize(name);
            if (!key) continue;
            if (!index.has(key)) index.set(key, new Map());
            index.get(key).set(series.id, series);
        }
    }
    return index;
}

function candidates(lang, history, archive, vectorSnapshot, approvals, catalog) {
    const saved = new Map(archive.entries.filter((entry) => entry.lang === lang && entry.source === 'ai'
        && Number.isFinite(Date.parse(entry.savedAt))
        && Date.now() - Date.parse(entry.savedAt) <= 90 * 24 * 60 * 60 * 1000)
        .map((entry) => [entry.key, entry]));
    const approved = new Map((approvals[lang] || []).filter((entry) => entry.approved === true)
        .map((entry) => [entry.key, entry.title]));
    const approvedOrigins = new Map((approvals.similar?.[lang] || [])
        .filter((entry) => entry.approved === true)
        .map((entry) => [normalize(entry.key), entry.origin_slug]));
    const reviewedVectors = new Set((approvals.reviewed_vectors?.[lang] || [])
        .filter((entry) => entry.approved === true)
        .map((entry) => normalize(entry.key)));
    const vectors = new Map((Array.isArray(vectorSnapshot) ? vectorSnapshot : [])
        .filter((entry) => entry.lang === lang && entry.row_type && Array.isArray(entry.series_slugs))
        .map((entry) => [normalize(entry.query_key), entry]));
    const bySlug = new Map(catalog.map((series) => [series.slug, series]));
    const byTitle = buildTitleIndex(catalog);
    const rows = [];
    const counts = { history: history.length, saved: saved.size, threshold: 0,
        missingSaved: 0, missingApprovedTitleOrOrigin: 0, belowThree: 0 };
    for (const item of history) {
        const reviewed = item?.source === 'vector' && reviewedVectors.has(normalize(item.key));
        if (!['ai', 'vector'].includes(item?.source) || item.suspicious ||
            (Number(item.count) < 5 && !reviewed)) continue;
        counts.threshold++;
        const entry = item.source === 'ai' ? saved.get(item.key) : vectors.get(normalize(item.key));
        if (!entry) { counts.missingSaved++; continue; }
        const match = String(item.query || '').trim().match(similar[lang]);
        const type = match ? 'similar' : 'popular';
        const matches = match ? byTitle.get(normalize(match[1])) : null;
        const exactOrigin = matches?.size === 1 ? [...matches.values()][0] : null;
        const mappedOrigin = approvedOrigins.get(normalize(item.key));
        const origin = exactOrigin || (mappedOrigin ? bySlug.get(mappedOrigin) : null);
        const approvedTitle = type === 'popular' ? approved.get(item.key) : null;
        if ((type === 'similar' && !validSeries(origin, lang)) ||
            (type === 'popular' && !approvedTitle)) {
            counts.missingApprovedTitleOrOrigin++;
            continue;
        }
        if (item.source === 'vector' && (entry.query_text !== item.query || entry.row_type !== type)) {
            counts.missingSaved++;
            continue;
        }
        const slugs = [...new Set((entry.slugs || entry.series_slugs || []).filter((slug) => slug !== origin?.slug
            && validSeries(bySlug.get(slug), lang)))].slice(0, 30);
        if (slugs.length < 3) { counts.belowThree++; continue; }
        rows.push({
            lang, adult_mode: false, row_type: type, query_key: `saved-${item.source}:${item.key}`,
            query_text: item.query, display_title: approvedTitle || null,
            origin_slug: origin?.slug || null, series_slugs: slugs,
            source_count: item.count, priority: 10000 - Math.min(item.count, 9999),
        });
    }
    return { rows: rows.sort((a, b) => a.priority - b.priority), counts };
}

async function main() {
    const sources = {};
    for (const lang of ['es', 'en']) {
        sources[lang] = {
            history: await readJson(path.join(aiDir, `query_history_${lang}.json`)),
            archive: await readJson(path.join(aiDir, `saved_ai_searches_${lang}.json`)),
            vectors: await readJson(path.join(aiDir, `saved_vector_home_rows_${lang}.json`)),
        };
        if (!Array.isArray(sources[lang].history) ||
            (sources[lang].archive !== null && !Array.isArray(sources[lang].archive?.entries))) {
            console.log(JSON.stringify({ lang, status: 'source_unavailable' }));
            process.exitCode = 2;
            return;
        }
        if (!sources[lang].archive) sources[lang].archive = { entries: [] };
        if (sources[lang].vectors !== null && !Array.isArray(sources[lang].vectors)) {
            console.log(JSON.stringify({ lang, status: 'vector_source_unavailable' }));
            process.exitCode = 2;
            return;
        }
    }
    const approvals = await readJson(approvalsPath);
    if (!approvals) throw new Error('approved_popular_titles_missing');
    const client = new Client({
        host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT || 5432),
        database: process.env.DB_NAME || 'manhwa_db', user: process.env.DB_USER || 'manhwa_app',
        password: process.env.DB_PASSWORD, connectionTimeoutMillis: 5000,
    });
    try {
        await client.connect();
        await client.query(apply ? 'BEGIN' : 'BEGIN READ ONLY');
        await client.query("SET LOCAL statement_timeout = '20000ms'");
        if (apply) {
            const lock = await client.query("SELECT pg_try_advisory_xact_lock(hashtext('home_public_rows_v1')) AS acquired");
            if (!lock.rows[0].acquired) throw new Error('updater_already_running');
        }
        const result = await client.query(`
            SELECT s.id,s.slug,s.title,s.original_title,s.alternative_titles,
                   s.language,s.is_adult,s.chapter_count,s.deleted_at,
                   COALESCE(array_agg(g.name) FILTER (WHERE g.name IS NOT NULL),'{}') AS genres
            FROM series s LEFT JOIN series_genres sg ON sg.series_id=s.id
            LEFT JOIN genres g ON g.id=sg.genre_id GROUP BY s.id`);
        const catalog = result.rows;
        const bySlug = new Map(catalog.map((series) => [series.slug, series]));
        for (const lang of ['es', 'en']) {
            const { rows, counts } = candidates(lang, sources[lang].history,
                sources[lang].archive, sources[lang].vectors, approvals, catalog);
            const selected = chooseRows(rows, bySlug, lang);
            console.log(JSON.stringify({ lang, ...counts, candidates: rows.length,
                popular: selected.data.filter((row) => row.type === 'popular').length,
                similar: selected.data.filter((row) => row.type === 'similar').length,
                complete: selected.complete, mode: apply ? 'apply' : 'dry_run' }));
            if (!apply) continue;
            for (const row of rows) {
                await client.query(`INSERT INTO home_public_rows
                    (lang,adult_mode,row_type,query_key,query_text,display_title,origin_slug,
                     series_slugs,source_count,priority,last_good_at,last_attempt_at,last_series_count)
                    VALUES ($1,false,$2,$3,$4,$5,$6,$7,$8,$9,now(),now(),$10)
                    ON CONFLICT (lang,adult_mode,row_type,query_key) DO UPDATE SET
                    query_text=EXCLUDED.query_text,display_title=EXCLUDED.display_title,
                    origin_slug=EXCLUDED.origin_slug,series_slugs=EXCLUDED.series_slugs,
                    source_count=EXCLUDED.source_count,priority=EXCLUDED.priority,
                    last_good_at=now(),last_attempt_at=now(),last_series_count=EXCLUDED.last_series_count,
                    last_failure=NULL,failure_count=0`,
                [lang,row.row_type,row.query_key,row.query_text,row.display_title,row.origin_slug,
                    row.series_slugs,row.source_count,row.priority,row.series_slugs.length]);
            }
            await client.query(`INSERT INTO home_public_update_log
                (lang,adult_mode,series_count,discard_reason,filter_counts)
                VALUES ($1,false,$2,$3,$4::jsonb)`,
            [lang,selected.data.length,selected.complete ? null : 'missing_valid_rows',JSON.stringify(counts)]);
        }
        await client.query(apply ? 'COMMIT' : 'ROLLBACK');
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
    } finally {
        await client.end().catch(() => {});
    }
}

if (require.main === module) {
    main().catch((error) => {
        console.error(`home_public_rows: ${error?.code || error?.message || 'failed'}`);
        process.exitCode = 1;
    });
}

module.exports = { candidates };
