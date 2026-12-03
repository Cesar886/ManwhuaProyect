const Stripe = require('stripe');
const { query } = require('../config/database');
const { invalidateUserCache } = require('../middleware/auth');
const logger = require('../utils/logger');

const stripe = process.env.STRIPE_SECRET_KEY
    ? new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2026-11-18.endive' })
    : null;

const idOf = (value) => typeof value === 'string' ? value : value?.id;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const subscriptionIdOfInvoice = (invoice) => idOf(invoice.parent?.subscription_details?.subscription)
    || idOf(invoice.subscription);

const PLAN_SPECS = {
    '30': { amount: 300, label: '1 mes' },
    '90': { amount: 800, label: '3 meses' },
    '180': { amount: 1500, label: '6 meses' },
    '365': { amount: 2500, label: '12 meses' },
    lifetime: { amount: 5000, label: 'por siempre' },
};

async function priceForPlan(plan) {
    const spec = PLAN_SPECS[String(plan)];
    if (!spec) return null;
    const configuredId = String(plan) === '30' ? process.env.STRIPE_PRICE_ID : process.env[`STRIPE_PRICE_ID_${String(plan).toUpperCase()}`];
    let prices;
    if (configuredId) {
        prices = [(await stripe.prices.retrieve(configuredId, { expand: ['product'] }))];
    } else {
        prices = (await stripe.prices.list({ active: true, limit: 100, expand: ['data.product'] })).data;
    }
    return prices.find(price => {
        const product = typeof price.product === 'object' ? price.product : null;
        const metadata = product?.metadata || {};
        const isKnownApp = metadata.app === 'manhwa_imperial' || metadata.integration === 'manhwa-imperial';
        const metadataDays = metadata.vip_days || (String(plan) === '30' && price.id === process.env.STRIPE_PRICE_ID ? '30' : '');
        return price.active && price.currency === 'usd' && price.unit_amount === spec.amount
            && (metadata.product_type === 'vip' || isKnownApp)
            && isKnownApp
            && String(metadataDays).toLowerCase() === String(plan).toLowerCase();
    }) || null;
}

function userIdFromPayment(data) {
    return data.client_reference_id || data.metadata?.user_id || data.subscription_data?.metadata?.user_id;
}

async function grantOneTimeVip(data) {
    const userId = userIdFromPayment(data);
    const days = String(data.metadata?.vip_days || '').toLowerCase();
    if (!data.id || !UUID_RE.test(String(userId || ''))) return;
    if (days !== 'lifetime' && !(Number(days) > 0 && Number.isFinite(Number(days)))) return;
    const until = days === 'lifetime' ? null : new Date(Date.now() + Number(days) * 86400000);
    const result = await query(
        `WITH ins AS (
            INSERT INTO stripe_payments (session_id, payment_intent_id, user_id, vip_days)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (session_id) DO NOTHING
            RETURNING user_id
         )
         UPDATE users
         SET is_premium = true, premium_until = $5
         WHERE id IN (SELECT user_id FROM ins) AND role <> 'vip'`,
        [data.id, idOf(data.payment_intent) || null, userId, days, until]
    );
    if (result.rowCount) invalidateUserCache(userId);
}

async function syncSubscription(subscription) {
    const subscriptionId = idOf(subscription);
    const customerId = idOf(subscription.customer);
    if (!subscriptionId || !customerId) return;

    const previous = await query('SELECT user_id FROM stripe_subscriptions WHERE subscription_id = $1', [subscriptionId]);
    let userId = previous.rows[0]?.user_id;
    if (!userId) {
        const customer = await query('SELECT user_id FROM stripe_subscriptions WHERE customer_id = $1 LIMIT 1', [customerId]);
        userId = customer.rows[0]?.user_id || subscription.metadata?.user_id;
    }
    if (!UUID_RE.test(String(userId || ''))) {
        logger.warn('Stripe subscription without a linked local user', { subscriptionId });
        return;
    }

    // On this API version the billing period belongs to the subscription item.
    const periodEnd = Math.max(0, ...((subscription.items?.data || []).map(item => Number(item.current_period_end) || 0)));
    await query(`INSERT INTO stripe_subscriptions (subscription_id, customer_id, user_id, status, period_end, vip_days)
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (subscription_id) DO UPDATE SET customer_id = EXCLUDED.customer_id,
            status = EXCLUDED.status, period_end = EXCLUDED.period_end,
            vip_days = COALESCE(EXCLUDED.vip_days, stripe_subscriptions.vip_days), updated_at = now()`,
    [subscriptionId, customerId, userId, subscription.status, periodEnd ? new Date(periodEnd * 1000) : null,
        subscription.metadata?.vip_days || null]);

    // Recalculate across all of this user's subscriptions, including renewals.
    const active = await query(`SELECT max(period_end) AS period_end FROM stripe_subscriptions
        WHERE user_id = $1 AND status IN ('active', 'trialing') AND period_end > now()`, [userId]);
    const until = active.rows[0]?.period_end || null;
    await query(`UPDATE users SET is_premium = $2, premium_until = $3 WHERE id = $1 AND role <> 'vip'
        AND NOT (is_premium = true AND premium_until IS NULL)`,
        [userId, Boolean(until), until]);
    invalidateUserCache(userId);
}

async function createCheckout(req, res) {
    if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET) {
        return res.status(503).json({ success: false, message: 'La suscripción aún no está configurada.' });
    }
    if (req.user.isPremium || req.user.role === 'vip') {
        return res.status(409).json({ success: false, message: 'Ya tienes acceso VIP.' });
    }
    try {
        const requestedPlan = String(req.body?.vip_days || '30').toLowerCase();
        const price = await priceForPlan(requestedPlan);
        if (!price) return res.status(503).json({ success: false, message: 'El plan VIP no está configurado correctamente en Stripe.' });
        const priceId = price.id;
        const isSubscription = Boolean(price.recurring);
        const existing = await query(`SELECT customer_id FROM stripe_subscriptions WHERE user_id = $1
            ORDER BY updated_at DESC LIMIT 1`, [req.user.id]);
        const frontend = process.env.FRONTEND_URL || 'http://localhost:5173';
        const session = await stripe.checkout.sessions.create({
            mode: isSubscription ? 'subscription' : 'payment',
            ui_mode: 'hosted_page',
            success_url: `${frontend}/vip/exito?session_id={CHECKOUT_SESSION_ID}`,
            cancel_url: `${frontend}/vip`,
            line_items: [{ price: priceId, quantity: 1 }],
            billing_address_collection: 'auto',
            ...(isSubscription ? { payment_method_collection: 'always' } : {}),
            allow_promotion_codes: true,
            // Stripe only accepts submit_type for one-time payment sessions.
            ...(isSubscription ? {} : { submit_type: 'auto' }),
            integration_identifier: 'manhwa_imperial_web_0001',
            ...(existing.rows[0]?.customer_id ? { saved_payment_method_options: { payment_method_save: 'enabled' } } : {}),
            origin_context: 'web',
            client_reference_id: String(req.user.id),
            customer: existing.rows[0]?.customer_id || undefined,
            customer_email: existing.rows[0]?.customer_id ? undefined : req.user.email,
            metadata: { user_id: String(req.user.id), vip_days: requestedPlan, product_type: 'vip', app: 'manhwa_imperial' },
            ...(isSubscription ? { subscription_data: { metadata: { user_id: String(req.user.id), vip_days: requestedPlan, product_type: 'vip', app: 'manhwa_imperial' } } } : {}),
        }, { idempotencyKey: `vip-checkout-${req.user.id}-${requestedPlan}-${Math.floor(Date.now() / 60000)}` });
        return res.json({ success: true, url: session.url });
    } catch (error) {
        logger.error('Stripe Checkout session creation failed', {
            message: error.message,
            type: error.type,
            code: error.code,
            param: error.param,
            requestId: error.requestId,
            statusCode: error.statusCode,
        });
        return res.status(502).json({ success: false, message: 'No se pudo iniciar el pago. Inténtalo de nuevo.' });
    }
}

async function createBillingPortalSession(req, res) {
    if (!stripe) return res.status(503).json({ success: false, message: 'Stripe no está configurado.' });

    try {
        const result = await query(`SELECT customer_id FROM stripe_subscriptions
            WHERE user_id = $1 AND customer_id IS NOT NULL
            ORDER BY updated_at DESC LIMIT 1`, [req.user.id]);
        const customerId = result.rows[0]?.customer_id;
        if (!customerId) {
            return res.status(404).json({ success: false, message: 'No encontramos una suscripción de Stripe para tu cuenta.' });
        }

        const frontend = (process.env.FRONTEND_URL || 'https://manhwaimperial.site').replace(/\/$/, '');
        const session = await stripe.billingPortal.sessions.create({
            customer: customerId,
            return_url: `${frontend}/vip`,
        });
        return res.json({ success: true, url: session.url });
    } catch (error) {
        logger.error('Stripe billing portal session creation failed', {
            message: error.message,
            type: error.type,
            code: error.code,
            requestId: error.requestId,
        });
        return res.status(502).json({ success: false, message: 'No se pudo abrir el portal de facturación.' });
    }
}

async function webhook(req, res) {
    if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET) return res.status(503).end();
    let event;
    try {
        event = stripe.webhooks.constructEvent(req.body, req.get('stripe-signature'), process.env.STRIPE_WEBHOOK_SECRET);
    } catch (error) {
        logger.warn('Stripe webhook signature failed', { message: error.message });
        return res.status(400).send('Firma inválida');
    }
    try {
        const data = event.data.object;
        let subscriptionId;
        if ((event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded')
            && data.mode === 'payment' && data.payment_status === 'paid') {
            await grantOneTimeVip(data);
        } else if (event.type === 'checkout.session.completed' && data.mode === 'subscription') {
            subscriptionId = idOf(data.subscription);
        } else if (event.type === 'invoice.paid' || event.type === 'invoice.payment_failed') {
            subscriptionId = subscriptionIdOfInvoice(data);
        } else if (event.type.startsWith('customer.subscription.')) {
            subscriptionId = data.id;
        } else if (event.type === 'charge.refunded' && data.refunded) {
            const refund = await query(
                `UPDATE stripe_payments SET revoked_at = now()
                 WHERE payment_intent_id = $1 AND revoked_at IS NULL
                 RETURNING user_id, vip_days`,
                [idOf(data.payment_intent)]
            );
            const payment = refund.rows[0];
            if (payment?.vip_days === 'lifetime') {
                await query(
                    `UPDATE users SET is_premium = false, premium_until = NULL
                     WHERE id = $1 AND role <> 'vip'`,
                    [payment.user_id]
                );
                invalidateUserCache(payment.user_id);
            }
        }
        if (subscriptionId) {
            if (event.type === 'customer.subscription.deleted') {
                await syncSubscription({ ...data, status: 'canceled' });
            } else {
                // Fetch current state so duplicate or out-of-order events are harmless.
                const current = await stripe.subscriptions.retrieve(subscriptionId);
                await syncSubscription(current);
            }
        }
        return res.status(200).json({ received: true });
    } catch (error) {
        logger.error('Stripe webhook processing failed', error);
        return res.status(500).json({ received: false });
    }
}

async function getCheckoutStatus(req, res) {
    if (!stripe) return res.status(503).json({ success: false, message: 'Stripe no está configurado.' });
    const sessionId = String(req.query.session_id || '');
    if (!/^cs_[A-Za-z0-9_-]+$/.test(sessionId)) {
        return res.status(400).json({ success: false, message: 'Sesión de Stripe inválida.' });
    }
    try {
        const session = await stripe.checkout.sessions.retrieve(sessionId);
        const sessionUserId = session.client_reference_id || session.metadata?.user_id;
        if (String(sessionUserId) !== String(req.user.id)) {
            return res.status(403).json({ success: false, message: 'La sesión no pertenece a este usuario.' });
        }
        if (session.status !== 'complete' || session.payment_status !== 'paid') {
            return res.json({ success: true, paid: false, vip: false });
        }
        if (session.mode === 'subscription' && session.subscription) {
            const subscription = await stripe.subscriptions.retrieve(idOf(session.subscription));
            await syncSubscription(subscription);
        } else if (session.mode === 'payment') {
            await grantOneTimeVip(session);
        }
        const user = await query('SELECT is_premium, premium_until FROM users WHERE id = $1', [req.user.id]);
        return res.json({ success: true, paid: true, vip: Boolean(user.rows[0]?.is_premium), premiumUntil: user.rows[0]?.premium_until || null });
    } catch (error) {
        logger.error('Stripe checkout status sync failed', error);
        return res.status(502).json({ success: false, message: 'No se pudo confirmar el pago.' });
    }
}

module.exports = { createCheckout, createBillingPortalSession, webhook, getCheckoutStatus, syncSubscription, subscriptionIdOfInvoice };
