const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createSavedAiSearches } = require('./savedAiSearches');

test('persists only genuine non-suspicious AI results and reloads after restart', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mi-saved-ai-'));
    try {
        const store = createSavedAiSearches(directory);
        const series = ['one', 'two', 'three'].map((slug) => ({ slug }));
        assert.equal(store.record({ lang: 'es', key: 'query', source: 'vector', series }), false);
        assert.equal(store.record({ lang: 'es', key: 'query', source: 'ai', series, suspicious: true }), false);
        assert.equal(store.record({ lang: 'es', key: 'query', source: 'ai', series }), true);
        assert.equal(store.count('es'), 1);
        assert.equal(createSavedAiSearches(directory).count('es'), 1);
        const saved = JSON.parse(fs.readFileSync(path.join(directory, 'saved_ai_searches_es.json')));
        assert.deepEqual(saved.entries[0].slugs, ['one', 'two', 'three']);
        assert.equal(saved.entries[0].source, 'ai');
        assert.equal(fs.readdirSync(directory).some((file) => file.endsWith('.tmp')), false);
    } finally {
        fs.rmSync(directory, { recursive: true, force: true });
    }
});

test('a corrupt archive is never replaced by an empty file', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mi-saved-ai-'));
    const file = path.join(directory, 'saved_ai_searches_es.json');
    try {
        fs.writeFileSync(file, '{partial');
        assert.throws(() => createSavedAiSearches(directory));
        assert.equal(fs.readFileSync(file, 'utf8'), '{partial');
    } finally {
        fs.rmSync(directory, { recursive: true, force: true });
    }
});
