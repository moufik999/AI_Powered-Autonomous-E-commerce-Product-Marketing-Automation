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

// Token expiry, permissions, Meta API usage and recent failed calls
router.get('/connection-health', protect, facebookController.getConnectionHealth);

// Get the logged-in user's Facebook publishing history
router.get('/history', protect, facebookController.getPublishedHistory);

// Multi-user Facebook Page management
router.get('/pages', protect, facebookController.getPages);
router.post('/pages/refresh', protect, facebookController.refreshPages);
router.put('/pages/selected', protect, facebookController.selectPage);
router.delete('/connection', protect, facebookController.disconnect);
router.post('/pages/:pageId/subscribe', protect, facebookController.subscribePage);

// Auto-Reply Rules API
// Auto-reply settings are per user + Page (?pageId=..., defaults to the selected Page)
router.get('/auto-reply-rules', protect, facebookController.getAutoReplyRules);
router.put('/auto-reply-rules', protect, facebookController.updateAutoReplyRules);
router.post('/auto-reply-rules', protect, facebookController.updateAutoReplyRules);

// Webhook simulation / testing endpoint
router.post('/test-webhook', protect, facebookController.testSimulateWebhook);

// Meta Webhook Endpoints under /api/facebook prefix
router.get('/webhook', facebookController.verifyWebhook);
router.post('/webhook', facebookController.handleWebhook);

module.exports = router;
