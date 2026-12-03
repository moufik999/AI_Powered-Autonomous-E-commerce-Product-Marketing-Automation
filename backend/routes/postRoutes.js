const express = require('express');
const router = express.Router();
const postController = require('../controllers/postController');
const { protect } = require('../middleware/authMiddleware');

// All post records are scoped to the logged-in user
router.use(protect);

router.post('/', postController.savePost);
router.post('/save', postController.savePost);
router.post('/upload-image', postController.uploadImage);
router.get('/history', postController.getHistory);
router.get('/count', postController.getCount);
router.get('/:postId/sync-insights', postController.syncInsights);

// Scheduled posts (Schedule Post / Scheduled Posts tab)
router.post('/schedule', postController.schedulePost);
router.get('/scheduled', postController.listScheduled);
router.put('/scheduled/:id', postController.updateScheduled);
router.delete('/scheduled/:id', postController.cancelScheduled);

module.exports = router;
