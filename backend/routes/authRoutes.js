/**
 * OmniMarket AI - Authentication Routes
 */

const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { protect, optionalAuth } = require('../middleware/authMiddleware');

router.post('/register', authController.register);
router.post('/login', authController.login);
router.get('/facebook', authController.initiateFacebookAuth);
router.get('/facebook/url', optionalAuth, authController.getFacebookAuthUrl);
router.get('/facebook/callback', authController.facebookCallback);
router.get('/google/url', authController.getGoogleAuthUrl);
router.get('/google/callback', authController.googleCallback);
router.post('/oauth/exchange', authController.exchangeOAuthCode);
router.get('/me', protect, authController.getMe);

module.exports = router;
