jest.mock('../config/database', () => ({ query: jest.fn(), transaction: jest.fn() }));
jest.mock('../utils/logger', () => ({ debug: jest.fn(), error: jest.fn(), info: jest.fn(), warn: jest.fn() }));

const { query } = require('../config/database');
const { updateSeries } = require('./series.controller');

test('PATCH persists artist through artists table and returns it', async () => {
    query
        .mockResolvedValueOnce({ rows: [{ id: 'series-id', slug: 'serie-prueba' }] })
        .mockResolvedValueOnce({ rows: [{ id: 42 }] })
        .mockResolvedValueOnce({ rows: [{ id: 'series-id' }] })
        .mockResolvedValueOnce({ rows: [{
            id: 'series-id', title: 'Serie de prueba', slug: 'serie-prueba',
            artist_name: 'Ilustrador de prueba', genres: [],
        }] });

    const res = { json: jest.fn() };
    await updateSeries(
        { params: { slug: 'serie-prueba' }, body: { artist: 'Ilustrador de prueba' } },
        res,
        jest.fn(),
    );

    expect(query.mock.calls[1][0]).toContain('INSERT INTO artists');
    expect(query.mock.calls[2][0]).toContain('artist_id = $1');
    expect(res.json.mock.calls[0][0].data.artist).toBe('Ilustrador de prueba');
});
