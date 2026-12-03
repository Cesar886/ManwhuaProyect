process.env.DO_SPACES_ENDPOINT = 'https://spaces.example.test';
process.env.DO_SPACES_BUCKET = 'test-bucket';

jest.mock('@aws-sdk/client-s3', () => ({
    S3Client: jest.fn().mockImplementation(() => ({ send: jest.fn() })),
    ListObjectsV2Command: jest.fn(), GetObjectCommand: jest.fn().mockImplementation((input) => input),
}));

const { getOfflineEntitlement, getOfflineManifest, getOfflinePage } = require('./spaces.controller');
const { S3Client } = require('@aws-sdk/client-s3');
const { PassThrough } = require('node:stream');
const { once } = require('node:events');

function response() {
    const res = { code: 200, data: null, headers: {} };
    res.status = jest.fn((code) => { res.code = code; return res; });
    res.set = jest.fn((name, value) => { res.headers[name] = value; return res; });
    res.json = jest.fn((value) => { res.data = value; return res; });
    return res;
}

const req = (user) => ({ params: { slug: 'serie', chapterNum: '1' }, user });
const next = jest.fn();

const send = S3Client.mock.results[0].value.send;
const remoteImage = 'https://oni.ntr-files.online/public/archivos/mangas/serie/1.webp?up=1';
const spacesImage = 'https://test-bucket.spaces.example.test/serie/cap-0001/2.webp';

beforeEach(() => { jest.clearAllMocks(); });

test('logged-in user gets the reader image order, including external pages', async () => {
    send.mockResolvedValue({ Body: { transformToString: async () => JSON.stringify([remoteImage, spacesImage]) } });
    const res = response();
    await getOfflineManifest(req({ id: 2 }), res, next);
    expect(res.code).toBe(200);
    expect(res.data.data.pages.map((page) => page.url)).toEqual([remoteImage, spacesImage]);
    expect(res.headers['Cache-Control']).toBe('private, no-store');
    expect(send).toHaveBeenCalledTimes(1);
});

test('external page is fetched by the server with no redirect and streamed as an image', async () => {
    send.mockResolvedValue({ Body: { transformToString: async () => JSON.stringify([remoteImage]) } });
    const previousFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), {
        headers: { 'content-type': 'image/webp', 'content-length': '3' }
    }));
    try {
        const res = new PassThrough();
        res.headers = {};
        res.set = jest.fn((name, value) => { Object.assign(res.headers, typeof name === 'string' ? { [name]: value } : name); return res; });
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        const ended = once(res, 'end');
        await getOfflinePage({ ...req({ id: 2 }), params: { ...req({ id: 2 }).params, pageNumber: '1' } }, res, next);
        await ended;
        expect(Buffer.concat(chunks)).toEqual(Buffer.from([1, 2, 3]));
        expect(res.headers['Content-Type']).toBe('image/webp');
        expect(global.fetch).toHaveBeenCalledWith(remoteImage, expect.objectContaining({ redirect: 'manual' }));
    } finally { global.fetch = previousFetch; }
});

test('a foreign image origin in the index is rejected before it can be fetched', async () => {
    send.mockResolvedValue({ Body: { transformToString: async () => JSON.stringify(['https://example.org/1.webp']) } });
    const res = response();
    await getOfflineManifest({ ...req({ id: 2 }), params: { slug: 'foreign-series', chapterNum: '1' } }, res, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: 'Origen de página no permitido.' }));
});

test('missing chapter index returns 404 without exposing an image URL', async () => {
    send.mockRejectedValue(Object.assign(new Error('missing'), { name: 'NoSuchKey' }));
    const res = response();
    await getOfflineManifest({ ...req({ id: 2 }), params: { slug: 'missing-series', chapterNum: '1' } }, res, next);
    expect(res.code).toBe(404);
    expect(res.data.message).toBe('Capítulo sin páginas.');
    expect(send).toHaveBeenCalledTimes(2);
});

test('offline entitlement rejects guest', async () => {
    const res = response();
    await getOfflineEntitlement(req(null), res, next);
    expect(res.code).toBe(401);
    expect(res.data.success).toBe(false);
});

test('page manifest rejects guest', async () => {
    const res = response();
    await getOfflineManifest(req(null), res, next);
    expect(res.code).toBe(401);
});

test('page image rejects guest', async () => {
    const res = response();
    await getOfflinePage({ ...req(null), params: { ...req(null).params, pageNumber: '1' } }, res, next);
    expect(res.code).toBe(401);
});

test.each([
    ['normal', { id: 2, role: 'reader', isPremium: false }],
    ['VIP', { id: 1, role: 'vip' }],
    ['expired VIP now logged in', { id: 3, role: 'reader', isPremium: false }],
])('%s receives non-cacheable entitlement', async (_name, user) => {
    const res = response();
    await getOfflineEntitlement(req(user), res, next);
    expect(res.code).toBe(200);
    expect(res.headers['Cache-Control']).toBe('private, no-store');
    expect(res.data.data.userId).toBe(user.id);
});
