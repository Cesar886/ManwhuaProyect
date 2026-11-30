const assert = require('node:assert/strict');
const { chooseRows } = require('./homeRows');

function card(n, extra = {}) {
    return { id: String(n), slug: `series-${n}`, title: `Serie ${n}`, language: 'es',
        chapter_count: 10, is_adult: false, deleted_at: null, genres: [], ...extra };
}

test('public rows replace invalid rows with reserves of the same type after all filters and global deduplication', () => {
    const catalog = new Map(Array.from({ length: 60 }, (_, n) => card(n + 1)).map((s) => [s.slug, s]));
    catalog.set('series-2', card(2, { is_adult: true }));
    catalog.set('series-3', card(3, { deleted_at: new Date() }));
    const rows = [];
    for (const type of ['popular', 'similar']) {
        for (let i = 0; i < 7; i++) {
            const base = type === 'popular' ? i * 3 + 1 : 24 + i * 3 + 1;
            rows.push({ row_type: type, query_text: `${type} ${i}`,
                display_title: 'Populares de la comunidad', origin_slug: 'series-60',
                series_slugs: [base, base + 1, base + 2].map((n) => `series-${n}`) });
        }
    }
    // The first popular row loses adult and deleted cards. A later popular reserve fills its slot.
    const result = chooseRows(rows, catalog, 'es');
    assert.equal(result.complete, true);
    assert.equal(result.data.filter((r) => r.type === 'popular').length, 5);
    assert.equal(result.data.filter((r) => r.type === 'similar').length, 5);
    assert.equal(result.data.some((r) => r.query === 'popular 0'), false);
    assert.equal(new Set(result.data.flatMap((r) => r.series.map((s) => s.slug))).size, 30);
    assert.ok(result.data.every((r) => r.series.length >= 3));
});

test('English never receives unlabeled or Spanish-only series', () => {
    const catalog = new Map([card(1, { language: null }), card(2), card(3, { language: 'en-US' })].map((s) => [s.slug, s]));
    const rows = [{ row_type: 'popular', query_text: 'test', display_title: 'Popular recommendations',
        series_slugs: ['series-1', 'series-2', 'series-3'] }];
    const result = chooseRows(rows, catalog, 'en');
    assert.equal(result.data.length, 0);
    assert.equal(result.discarded[0].count, 1);
});

test('public rows exclude adult catalog entries', () => {
    const catalog = new Map(Array.from({ length: 30 }, (_, n) =>
        card(n + 1, { is_adult: true })).map((s) => [s.slug, s]));
    const rows = ['popular', 'similar'].flatMap((type, typeIndex) =>
        Array.from({ length: 5 }, (_, i) => ({ row_type: type, query_text: `${type} ${i}`,
            display_title: 'Populares de la comunidad', origin_slug: 'series-30',
            series_slugs: Array.from({ length: 3 }, (_, j) => `series-${typeIndex * 15 + i * 3 + j + 1}`) })));
    assert.equal(chooseRows(rows, catalog, 'es', false).data.length, 0);
});
