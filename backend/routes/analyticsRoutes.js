const express = require('express');
const router = express.Router();
const analyticsController = require('../controllers/analyticsController');
const { protect } = require('../middleware/authMiddleware');

router.use(protect);

// ?pageId=<page>&days=7|30|90&tz=<Date#getTimezoneOffset()>
router.get('/overview', analyticsController.getOverview);
router.get('/page-insights', analyticsController.getPageInsights);
router.post('/refresh', analyticsController.refreshStats);

module.exports = router;
