const express = require('express');
const router = express.Router();
const postController = require('../controllers/postController');
const { protect } = require('../middleware/authMiddleware');

// All post records are scoped to the logged-in user
router.use(protect);

router.post('/', postController.savePost);
router.post('/save', postController.savePost);
router.get('/history', postController.getHistory);
router.get('/count', postController.getCount);
router.get('/:postId/sync-insights', postController.syncInsights);

module.exports = router;
