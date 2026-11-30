const { allowPublicRead, requireApiKeyOrAuth, requireInternalApiKey } = require('./apiKey');

const response = () => {
    const res = {};
    res.status = jest.fn(() => res);
    res.json = jest.fn(() => res);
    res.end = jest.fn(() => res);
    return res;
};

const request = ({ method = 'GET', apiKey } = {}) => ({
    method,
    headers: apiKey ? { 'x-api-key': apiKey } : {},
    cookies: {},
    ip: '198.51.100.10',
    originalUrl: '/api/example',
});

describe('API key middleware', () => {
    const previousKey = process.env.INTERNAL_API_KEY;

    beforeEach(() => {
        process.env.INTERNAL_API_KEY = 'test-internal-key';
    });

    afterAll(() => {
        if (previousKey === undefined) delete process.env.INTERNAL_API_KEY;
        else process.env.INTERNAL_API_KEY = previousKey;
    });

    test('only the exact internal key authorizes a protected mutation', () => {
        const next = jest.fn();
        requireApiKeyOrAuth(request({ method: 'POST', apiKey: 'wrong-key' }), response(), next);
        expect(next).not.toHaveBeenCalled();

        requireApiKeyOrAuth(request({ method: 'POST', apiKey: 'test-internal-key' }), response(), next);
        expect(next).toHaveBeenCalledTimes(1);
    });

    test('an explicitly public GET works without a key, while POST remains protected', () => {
        const getNext = jest.fn();
        allowPublicRead(request(), response(), getNext);
        expect(getNext).toHaveBeenCalledTimes(1);

        const postNext = jest.fn();
        const res = response();
        allowPublicRead(request({ method: 'POST' }), res, postNext);
        expect(postNext).not.toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(401);
    });

    test('the read-only rotation probe rejects the retired key without accepting JWT', () => {
        const next = jest.fn();
        const rejected = response();
        requireInternalApiKey({ ...request({ apiKey: 'retired-key' }), headers: {
            'x-api-key': 'retired-key', authorization: 'Bearer unrelated-token',
        } }, rejected, next);
        expect(rejected.status).toHaveBeenCalledWith(401);
        expect(next).not.toHaveBeenCalled();

        requireInternalApiKey(request({ apiKey: 'test-internal-key' }), response(), next);
        expect(next).toHaveBeenCalledTimes(1);
    });
});
