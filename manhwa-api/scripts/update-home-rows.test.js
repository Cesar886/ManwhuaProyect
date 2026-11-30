const assert = require('node:assert/strict');
const { candidates } = require('./update-home-rows');

const series = Array.from({ length: 12 }, (_, i) => ({
    id: i + 1, slug: `s-${i + 1}`, title: i === 11 ? 'Serie de origen' : `Serie ${i + 1}`,
    language: 'es', chapter_count: 5, is_adult: false, deleted_at: null, genres: [],
}));
const archive = { entries: [
    { lang: 'es', key: 'accion', source: 'ai', slugs: ['s-1','s-2','s-3'], savedAt: new Date().toISOString() },
    { lang: 'es', key: 'similares a serie de origen', source: 'ai',
        slugs: ['s-4','s-5','s-6'], savedAt: new Date().toISOString() },
] };
const history = [
    { key: 'accion', query: 'accion', count: 5, source: 'ai' },
    { key: 'similares a serie de origen', query: 'similares a Serie de origen', count: 5, source: 'ai' },
];

test('saved AI entries need an approved popular title and a verified similar origin', () => {
    const noApproval = candidates('es', history, archive, [], { es: [] }, series);
    assert.equal(noApproval.rows.length, 1);
    assert.equal(noApproval.rows[0].row_type, 'similar');
    assert.equal(noApproval.rows[0].origin_slug, 's-12');
    const approved = candidates('es', history, archive, [],
        { es: [{ key: 'accion', title: 'Acción popular', approved: true }] }, series);
    assert.equal(approved.rows.length, 2);
    assert.equal(approved.rows.find((row) => row.row_type === 'popular').display_title, 'Acción popular');
});

test('no result is inferred from history titles or a different language', () => {
    const withoutArchive = candidates('es', history, { entries: [] }, [], { es: [] }, series);
    assert.equal(withoutArchive.rows.length, 0);
    const english = candidates('en', history, archive, [], { en: [] }, series);
    assert.equal(english.rows.length, 0);
});

test('saved vector result requires source provenance and an approved origin override', () => {
    const query = 'similares a solo cazador de destinos';
    const vector = [{ lang: 'es', row_type: 'similar', query_key: query, query_text: query,
        series_slugs: ['s-1', 's-2', 's-3', 's-12'] }];
    const vectorHistory = [{ key: query, query, count: 5, source: 'vector' }];
    assert.equal(candidates('es', vectorHistory, { entries: [] }, vector, {}, series).rows.length, 0);
    const approvals = { similar: { es: [{ key: query, origin_slug: 's-12', approved: true }] } };
    const selected = candidates('es', vectorHistory, { entries: [] }, vector, approvals, series);
    assert.equal(selected.rows.length, 1);
    assert.equal(selected.rows[0].origin_slug, 's-12');
    assert.equal(candidates('es', [{ ...vectorHistory[0], source: 'fallback' }],
        { entries: [] }, vector, approvals, series).rows.length, 0);
});
