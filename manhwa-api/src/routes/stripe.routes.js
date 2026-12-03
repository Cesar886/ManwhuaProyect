const express = require('express');
const { authenticate } = require('../middleware/auth');
const { createCheckout, createBillingPortalSession, webhook, getCheckoutStatus } = require('../controllers/stripe.controller');

const router = express.Router();
router.post('/checkout', authenticate, createCheckout);
router.post('/billing-portal', authenticate, createBillingPortalSession);
router.get('/checkout-status', authenticate, getCheckoutStatus);
router.post('/webhook', webhook);
module.exports = router;
