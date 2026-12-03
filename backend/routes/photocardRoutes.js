/**
 * OmniMarket AI - Photocard Routes
 * Endpoints for generating AI photocards, regenerating backgrounds, and template selection.
 */

const express = require('express');
const router = express.Router();
const photocardController = require('../controllers/photocardController');
const { optionalAuth } = require('../middleware/authMiddleware');

// Attach the logged-in user (if any) so generated photocards/posts are saved to their account
router.use(optionalAuth);

// Generate AI Photocard
router.post('/generate', photocardController.generatePhotocard);

// Regenerate AI Background
router.post('/regenerate-background', photocardController.regenerateBackground);

// Get Templates (All or by category ?category=Gaming)
router.get('/templates', photocardController.getTemplates);

// Get the photocard layout styles (Split-Screen, Editorial, Flash-Sale, ...)
router.get('/layouts', photocardController.getLayouts);

// Get Photocard Generation History
router.get('/history', photocardController.getHistory);

module.exports = router;
