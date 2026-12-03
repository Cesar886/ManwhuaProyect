const express = require('express');
const { authenticate } = require('../middleware/auth');
const { createCheckout, webhook, getCheckoutStatus } = require('../controllers/stripe.controller');

const router = express.Router();
router.post('/checkout', authenticate, createCheckout);
router.get('/checkout-status', authenticate, getCheckoutStatus);
router.post('/webhook', webhook);
module.exports = router;
