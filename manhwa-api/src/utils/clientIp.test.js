const { MemoryStore } = require('express-rate-limit');
const { getClientIp } = require('./clientIp');

const request = ({ socketIp, cloudflareIp }) => ({
    socket: { remoteAddress: socketIp },
    ip: socketIp,
    get: (name) => name === 'CF-Connecting-IP' ? cloudflareIp : undefined,
});

describe('getClientIp', () => {
    test('uses distinct Cloudflare client IPs after the trusted local Apache hop', async () => {
        const firstKey = getClientIp(request({ socketIp: '127.0.0.1', cloudflareIp: '198.51.100.10' }));
        const secondKey = getClientIp(request({ socketIp: '127.0.0.1', cloudflareIp: '198.51.100.11' }));
        const store = new MemoryStore();
        store.init({ windowMs: 60 * 1000 });

        expect(firstKey).toBe('198.51.100.10');
        expect(secondKey).toBe('198.51.100.11');
        expect((await store.increment(firstKey)).totalHits).toBe(1);
        expect((await store.increment(secondKey)).totalHits).toBe(1);
        expect((await store.increment(firstKey)).totalHits).toBe(2);
    });

    test('ignores forged CF-Connecting-IP outside the trusted local proxy hop', () => {
        expect(getClientIp(request({
            socketIp: '203.0.113.50',
            cloudflareIp: '198.51.100.10',
        }))).toBe('203.0.113.50');
    });

    test.each(['127.0.0.1', '::1', '::ffff:127.0.0.1'])(
        'recognizes %s as loopback before trusting a valid Cloudflare header',
        (socketIp) => {
            expect(getClientIp(request({
                socketIp,
                cloudflareIp: '2001:db8::42',
            }))).toBe('2001:db8::42');
        }
    );
});
