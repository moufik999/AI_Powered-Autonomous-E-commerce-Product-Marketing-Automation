const express = require('express');
const router = express.Router();
const analyticsController = require('../controllers/analyticsController');
const { protect } = require('../middleware/authMiddleware');

router.use(protect);

// ?pageId=<page>&days=7|30|90&tz=<Date#getTimezoneOffset()>
router.get('/overview', analyticsController.getOverview);
router.get('/page-insights', analyticsController.getPageInsights);
router.get('/ai-report', analyticsController.getAiReport); // &lang=en|bn&fresh=1
router.post('/refresh', analyticsController.refreshStats);

// Low-engagement posts to repost with a new caption and photocard
router.get('/repost-suggestions', analyticsController.getRepostSuggestions);
router.post('/repost-suggestions/:postId/dismiss', analyticsController.dismissRepostSuggestion);
router.post('/repost-suggestions/:postId/reposted', analyticsController.markReposted);

module.exports = router;
