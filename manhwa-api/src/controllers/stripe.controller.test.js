jest.mock('../config/database', () => ({ query: jest.fn() }));
jest.mock('../middleware/auth', () => ({ invalidateUserCache: jest.fn() }));
jest.mock('stripe', () => jest.fn().mockImplementation(() => ({
    prices: { retrieve: jest.fn() },
    checkout: { sessions: { create: jest.fn() } },
    subscriptions: { retrieve: jest.fn() },
    webhooks: { constructEvent: jest.fn() },
})));

const Stripe = require('stripe');
const { query } = require('../config/database');
const { invalidateUserCache } = require('../middleware/auth');
const userId = '3e4b8945-4702-4a27-95db-4c5f32ce2c41';
process.env.STRIPE_SECRET_KEY = 'sk_test_placeholder';
const { createCheckout, webhook, syncSubscription, subscriptionIdOfInvoice } = require('./stripe.controller');
const stripe = Stripe.mock.results[0].value;

const response = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() });

beforeEach(() => {
    jest.clearAllMocks();
    process.env.STRIPE_PRICE_ID = 'price_monthly';
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_placeholder';
});

test('rejects a Stripe price that differs from the advertised monthly plan', async () => {
    stripe.prices.retrieve.mockResolvedValue({ active: true, currency: 'usd', unit_amount: 500,
        recurring: { interval: 'month', interval_count: 1 }, product: { metadata: { product_type: 'vip', app: 'manhwa_imperial', vip_days: '30' } } });
    const res = response();
    await createCheckout({ user: { id: userId, email: 'reader@example.com', isPremium: false } }, res);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
});

test('creates hosted subscription checkout for the authenticated user', async () => {
    stripe.prices.retrieve.mockResolvedValue({ id: 'price_monthly', active: true, currency: 'usd', unit_amount: 300,
        recurring: { interval: 'month', interval_count: 1 }, product: { metadata: { product_type: 'vip', app: 'manhwa_imperial', vip_days: '30' } } });
    query.mockResolvedValue({ rows: [] });
    stripe.checkout.sessions.create.mockResolvedValue({ url: 'https://checkout.stripe.com/test' });
    const res = response();
    await createCheckout({ user: { id: userId, email: 'reader@example.com', isPremium: false } }, res);
    expect(stripe.checkout.sessions.create).toHaveBeenCalledWith(expect.objectContaining({
        mode: 'subscription', ui_mode: 'hosted_page',
        line_items: [{ price: 'price_monthly', quantity: 1 }],
        subscription_data: { metadata: expect.objectContaining({ user_id: userId, vip_days: '30' }) },
    }), expect.any(Object));
    expect(res.json).toHaveBeenCalledWith({ success: true, url: 'https://checkout.stripe.com/test' });
});

test('syncs active subscription and the current billing period to VIP', async () => {
    query.mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ period_end: new Date('2027-01-01') }] })
        .mockResolvedValueOnce({ rows: [] });
    await syncSubscription({ id: 'sub_1', customer: 'cus_1', metadata: { user_id: userId }, status: 'active',
        items: { data: [{ current_period_end: 1798761600 }] } });
    expect(query.mock.calls[2][0]).toContain('INSERT INTO stripe_subscriptions');
    expect(query.mock.calls[4][1]).toEqual([userId, true, new Date('2027-01-01')]);
    expect(invalidateUserCache).toHaveBeenCalledWith(userId);
});

test('finds the subscription in current invoice event shape', () => {
    expect(subscriptionIdOfInvoice({ parent: { subscription_details: { subscription: 'sub_2' } } })).toBe('sub_2');
});

test('rejects a webhook with an invalid Stripe signature before changing data', async () => {
    stripe.webhooks.constructEvent.mockImplementation(() => { throw new Error('invalid signature'); });
    const res = { status: jest.fn().mockReturnThis(), send: jest.fn() };
    await webhook({ body: Buffer.from('{}'), get: () => 'bad-signature' }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(query).not.toHaveBeenCalled();
});
