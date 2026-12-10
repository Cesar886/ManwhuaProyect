const express = require('express');
const { authenticate } = require('../middleware/auth');
const { query } = require('../config/database');

const router = express.Router();

router.use(authenticate);
router.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
});

router.get('/unread-count', async (req, res, next) => {
    try {
        const result = await query(
            `SELECT COUNT(*)::int AS count
             FROM notifications
             WHERE user_id = $1 AND read_at IS NULL`,
            [req.user.id]
        );
        res.json({ success: true, data: { count: result.rows[0].count } });
    } catch (error) {
        next(error);
    }
});

router.post('/mark-all-read', async (req, res, next) => {
    try {
        await query(
            `UPDATE notifications
             SET read_at = NOW()
             WHERE user_id = $1 AND read_at IS NULL`,
            [req.user.id]
        );
        res.json({ success: true });
    } catch (error) {
        next(error);
    }
});

router.get('/', async (req, res, next) => {
    try {
        const result = await query(
            `SELECT id, type, title, message, data, url, created_at, read_at
             FROM notifications
             WHERE user_id = $1
             ORDER BY created_at DESC, id DESC
             LIMIT 50`,
            [req.user.id]
        );
        res.json({ success: true, data: { notifications: result.rows } });
    } catch (error) {
        next(error);
    }
});

module.exports = router;
