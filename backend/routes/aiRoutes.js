const express = require('express');
const router = express.Router();
const aiController = require('../controllers/aiController');
const postController = require('../controllers/postController');
const { protect, optionalAuth } = require('../middleware/authMiddleware');

router.post('/generate', optionalAuth, aiController.generatePost);
router.post('/generate-rag', optionalAuth, aiController.generateRAGPost);
router.post('/variations', optionalAuth, aiController.generateVariations);
router.post('/publish', protect, aiController.publishToSocialMedia);
router.get('/posts/:postId/sync-insights', protect, postController.syncInsights);

module.exports = router;
