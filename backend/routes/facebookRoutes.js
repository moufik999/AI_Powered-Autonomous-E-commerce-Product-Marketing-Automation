/**
 * OmniMarket AI - Facebook Routes
 * Direct Meta Graph API publishing, diagnostics, history, and Webhook Automation.
 */

const express = require('express');
const router = express.Router();
const facebookController = require('../controllers/facebookController');
const { protect } = require('../middleware/authMiddleware');

// Publish to the logged-in user's selected Facebook Page (text or photo)
router.post('/publish', protect, facebookController.publish);

// Check the logged-in user's Facebook Page connection status
router.get('/status', protect, facebookController.getPageStatus);

// Get the logged-in user's Facebook publishing history
router.get('/history', protect, facebookController.getPublishedHistory);

// Multi-user Facebook Page management
router.get('/pages', protect, facebookController.getPages);
router.post('/pages/refresh', protect, facebookController.refreshPages);
router.put('/pages/selected', protect, facebookController.selectPage);
router.delete('/connection', protect, facebookController.disconnect);

// Auto-Reply Rules API
router.get('/auto-reply-rules', facebookController.getAutoReplyRules);
router.put('/auto-reply-rules', facebookController.updateAutoReplyRules);
router.post('/auto-reply-rules', facebookController.updateAutoReplyRules);

// Webhook simulation / testing endpoint
router.post('/test-webhook', facebookController.testSimulateWebhook);

// Meta Webhook Endpoints under /api/facebook prefix
router.get('/webhook', facebookController.verifyWebhook);
router.post('/webhook', facebookController.handleWebhook);

module.exports = router;
