jest.mock('../config/database', () => ({ query: jest.fn() }));

const { query } = require('../config/database');
const { aiRead, getAiQuota } = require('./search.controller');

const request = (user = null) => ({
    user,
    body: { messages: [{ role: 'user', content: 'test' }] },
    headers: {},
    ip: '127.0.0.1',
    socket: { remoteAddress: '127.0.0.1' },
    get: () => 'test-agent',
});

const response = () => {
    const res = { statusCode: 200, headers: {}, status: jest.fn(), set: jest.fn(), json: jest.fn() };
    res.status.mockImplementation((code) => { res.statusCode = code; return res; });
    res.set.mockImplementation((key, value) => { res.headers[key] = value; return res; });
    return res;
};

describe('aiRead daily tier quota', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        global.fetch = jest.fn().mockResolvedValue({ ok: true, headers: { get: () => 'application/json' }, text: async () => '{"ok":true}' });
    });

    test('fails closed on quota DB error without calling IA', async () => {
        query.mockRejectedValueOnce(new Error('db down'));
        const res = response();
        await aiRead(request(), res);
        expect(res.statusCode).toBe(503);
        expect(global.fetch).not.toHaveBeenCalled();
    });

    test('does not consume quota for greetings', async () => {
        const res = response();
        await aiRead({ ...request(), body: { messages: [{ role: 'user', content: 'hola' }] } }, res);
        expect(res.statusCode).toBe(200);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ source: 'greeting', quotaSkipped: true }));
        expect(query).not.toHaveBeenCalled();
        expect(global.fetch).not.toHaveBeenCalled();
    });

    test('guest fingerprint ignores device id and user agent', async () => {
        query.mockResolvedValue({ rows: [{ count: 1 }] });
        const first = request();
        first.get = (name) => name === 'User-Agent' ? 'prueba-1' : undefined;
        first.headers['x-device-id'] = 'device-1';
        const second = request();
        second.get = (name) => name === 'User-Agent' ? 'prueba-2' : undefined;
        second.headers['x-device-id'] = 'device-2';
        await aiRead(first, response());
        await aiRead(second, response());
        expect(query).toHaveBeenCalledTimes(2);
        expect(query.mock.calls[0][1][0]).toBe(query.mock.calls[1][1][0]);
    });

    test('reports the count returned by the daily quota reservation', async () => {
        query.mockResolvedValueOnce({ rows: [{ count: 1 }] });
        const res = response();

        await aiRead(request(), res);

        expect(res.headers['X-IA-Guest-Used']).toBe('1');
        expect(res.headers['X-IA-Guest-Remaining']).toBe('4');
    });

    test('marks a provider 429 distinctly from API rate limits and daily quota', async () => {
        query.mockResolvedValueOnce({ rows: [{ count: 1 }] });
        global.fetch.mockResolvedValueOnce({
            ok: false,
            status: 429,
            headers: { get: () => 'application/json' },
            text: async () => JSON.stringify({ success: false, code: 'provider_limit', message: 'Provider limit' }),
        });
        const res = response();

        await aiRead(request(), res);

        expect(res.statusCode).toBe(429);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'AI_UPSTREAM_RATE_LIMITED' }));
    });

    test('quota lookup does not reserve or consume daily quota', async () => {
        query.mockResolvedValueOnce({ rows: [{ count: 3 }] });
        const res = response();

        await getAiQuota(request(), res);

        expect(res.statusCode).toBe(200);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
            success: true,
            guestLimit: expect.objectContaining({ used: 3, remaining: 2, blocked: false }),
        }));
        expect(query).toHaveBeenCalledTimes(1);
        expect(query.mock.calls[0][0]).toMatch(/^SELECT count FROM ai_usage_daily/);
        expect(query.mock.calls[0][0]).not.toMatch(/INSERT INTO ai_usage_daily/);
    });

    test.each([
        ['guest', null, 5],
        ['user', { id: 10, role: 'user', isPremium: false }, 15],
        ['vip', { id: 11, role: 'vip', isPremium: false }, 35],
    ])('%s is blocked at its daily limit', async (tier, user, limit) => {
        if (user) query.mockResolvedValueOnce({ rows: [{ role: user.role, is_premium: user.isPremium, premium_until: null }] });
        query.mockResolvedValueOnce({ rows: [] });
        const res = response();
        await aiRead(request(user), res);
        expect(res.statusCode).toBe(429);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ limit, tier, remaining: 0 }));
        expect(global.fetch).not.toHaveBeenCalled();
    });
});
