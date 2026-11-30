const express = require('express');
const { allowPublicRead } = require('../middleware/apiKey');
const { selectHomeRows } = require('../services/homeRows');
const router = express.Router();

router.get('/public', allowPublicRead, async (req, res, next) => {
    const lang = req.query.lang === 'en' ? 'en' : 'es';
    const adultMode = false;
    try {
        const result = await selectHomeRows(lang, adultMode);
        if (!result.complete) {
            console.warn('[home-public] Missing rows', { lang, adultMode, count: result.data.length, discarded: result.discarded });
        }
        res.set('Cache-Control', result.complete ? 'private, max-age=30' : 'no-store');
        res.json({ ...result, lang, adultMode });
    } catch (error) { next(error); }
});

module.exports = router;
