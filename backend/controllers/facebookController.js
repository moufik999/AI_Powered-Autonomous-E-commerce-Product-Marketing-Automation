/**
 * OmniMarket AI - Facebook Controller
 * Handles dedicated Meta Facebook publishing, page diagnostics, post history,
 * and Meta Graph API Webhook automation (verification, event ingestion, and auto-reply rules).
 */

const crypto = require('crypto');
const connectDB = require('../config/db');
const facebookPageService = require('../services/facebookPageService');
const publishService = require('../services/publishService');
const connectionHealthService = require('../services/connectionHealthService');
const autoReplyService = require('../services/autoReplyService');
const facebookConfig = require('../config/facebook');
const MarketingContent = require('../models/MarketingContent');
const { asyncHandler } = require('../middleware/errorMiddleware');
const { successResponse } = require('../utils/apiResponse');
const logger = require('../utils/logger');

// Publish post (text or image) to the logged-in user's selected Facebook Page
exports.publish = asyncHandler(async (req, res) => {
  const { caption, imageUrl = null, extraImageUrls = [], platform = 'Facebook', pageId = null } = req.body;

  const result = await publishService.publishForUser(req.user, { caption, imageUrl, extraImageUrls, platform, pageId });

  return successResponse(res, {
    statusCode: 200,
    message: result.message,
    postId: result.postId,
    pageId: result.pageId,
    pageName: result.pageName,
    data: result.data
  });
});

// Connection status for the logged-in user's selected Page
exports.getPageStatus = asyncHandler(async (req, res) => {
  const { connected, selectedPageId, pages } = await facebookPageService.getPagesForUser(req.user._id);
  const selected = pages.find((p) => p.pageId === selectedPageId) || null;

  return successResponse(res, {
    statusCode: 200,
    status: {
      isConfigured: Boolean(selected),
      facebookConnected: connected,
      pageId: selected?.pageId || null,
      pageName: selected?.name || null,
      category: selected?.category || null,
      pagesCount: pages.length,
      apiVersion: facebookConfig.getGraphApiVersion(),
      status: selected ? 'Connected' : connected ? 'No Page Selected' : 'Not Connected',
      message: selected
        ? `Publishing to "${selected.name}"`
        : connected
          ? 'Select a Facebook Page to publish to.'
          : 'Continue with Facebook to connect your Pages.'
    }
  });
});

// Token expiry, Page tokens, permissions, Meta API usage and recent failed calls
exports.getConnectionHealth = asyncHandler(async (req, res) => {
  const fresh = ['1', 'true'].includes(String(req.query.fresh || ''));
  const data = await connectionHealthService.getHealth(req.user._id, { fresh });
  return successResponse(res, { statusCode: 200, data });
});

// List the logged-in user's connected Facebook Pages (no tokens)
exports.getPages = asyncHandler(async (req, res) => {
  const data = await facebookPageService.getPagesForUser(req.user._id);
  return successResponse(res, { statusCode: 200, ...data });
});

// Re-fetch pages from Graph API (/me/accounts) with the stored user token
exports.refreshPages = asyncHandler(async (req, res) => {
  const data = await facebookPageService.syncPagesForUser(req.user._id);
  return successResponse(res, { statusCode: 200, message: 'Facebook Pages refreshed.', ...data });
});

// Select which Page automated posts are published to
exports.selectPage = asyncHandler(async (req, res) => {
  const data = await facebookPageService.selectPage(req.user._id, req.body.pageId);
  return successResponse(res, { statusCode: 200, message: 'Facebook Page selected.', ...data });
});

// Remove stored Facebook tokens and pages from the account
exports.disconnect = asyncHandler(async (req, res) => {
  const data = await facebookPageService.disconnect(req.user._id);
  return successResponse(res, { statusCode: 200, message: 'Facebook disconnected.', ...data });
});

// Get publishing history
exports.getPublishedHistory = asyncHandler(async (req, res) => {
  const filter = { platform: 'Facebook', user: req.user._id };

  const history = await MarketingContent.find(filter)
    .sort({ createdAt: -1 })
    .limit(20)
    .populate('product', 'title price category');

  return successResponse(res, {
    statusCode: 200,
    count: history.length,
    history
  });
});

/**
 * Meta Graph API Webhook GET Validation Endpoint
 * Validates hub.mode, hub.verify_token, and responds with hub.challenge
 */
exports.verifyWebhook = (req, res) => {
  const mode = req.query['hub.mode'] || (req.query.hub && req.query.hub.mode);
  const token = req.query['hub.verify_token'] || (req.query.hub && req.query.hub.verify_token);
  const challenge = req.query['hub.challenge'] || (req.query.hub && req.query.hub.challenge);

  const expectedToken = facebookConfig.getVerifyToken();

  logger.info(`Received Meta Webhook Verification Request: mode=${mode}`);

  if (mode && token) {
    if (mode === 'subscribe' && token === expectedToken) {
      logger.info('✓ Meta Webhook Token successfully validated. Responding with challenge.');
      return res.status(200).send(challenge);
    } else {
      logger.warn('✗ Meta Webhook Verification Failed: Token mismatch or invalid mode.');
      return res.status(403).send('Forbidden: Verify token mismatch');
    }
  }

  logger.warn('Meta Webhook Verification missing hub parameters.');
  return res.status(400).send('Bad Request: Missing hub parameters');
};

/**
 * Verify Meta's X-Hub-Signature-256 header (HMAC-SHA256 of the raw body with the App Secret).
 * Skipped only when FB_APP_SECRET is not configured (local development).
 */
const isValidWebhookSignature = (req) => {
  const appSecret = (process.env.FB_APP_SECRET || '').trim();
  if (!appSecret) return true;
  const header = req.get('x-hub-signature-256') || '';
  if (!header.startsWith('sha256=') || !req.rawBody) return false;
  const expected = crypto.createHmac('sha256', appSecret).update(req.rawBody).digest('hex');
  const received = header.slice(7);
  if (received.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(received, 'hex'), Buffer.from(expected, 'hex'));
};

/**
 * Meta Graph API Webhook POST Event Ingestion Endpoint
 * Handles feed (comments) and messages / messaging_postbacks for every connected Page.
 */
exports.handleWebhook = async (req, res) => {
  if (!isValidWebhookSignature(req)) {
    logger.warn('Meta webhook rejected: invalid X-Hub-Signature-256.');
    return res.status(403).send('Invalid signature');
  }

  const body = req.body;
  if (!body || body.object !== 'page') {
    return res.status(200).send('EVENT_RECEIVED');
  }

  try {
    await connectDB();
  } catch (err) {
    logger.warn(`Webhook: database unavailable (${err.message}); events cannot be matched to Pages.`);
  }

  try {
    const result = await autoReplyService.handleWebhookPayload(body);
    logger.info(`Meta webhook processed: ${result.entries} entries, ${result.actions.length} actions`);
  } catch (err) {
    // Always acknowledge with 200, otherwise Meta retries and may disable the subscription
    logger.error(`Meta webhook processing error: ${err.message}`);
  }
  return res.status(200).send('EVENT_RECEIVED');
};

// Page whose auto-reply settings are requested: ?pageId / body.pageId, else the selected Page
const resolveRulesPageId = (req) => {
  const pageId = String(req.query.pageId || req.body?.pageId || req.user.selectedFacebookPageId || '').trim();
  if (!pageId) {
    const error = new Error('Connect Facebook and select a Page first.');
    error.statusCode = 400;
    error.code = 'NO_PAGE_SELECTED';
    throw error;
  }
  return pageId;
};

/**
 * Auto-reply settings + stats for one of the user's Pages
 */
exports.getAutoReplyRules = asyncHandler(async (req, res) => {
  const data = await autoReplyService.getRulesForUserPage(req.user._id, resolveRulesPageId(req));
  return successResponse(res, { statusCode: 200, ...data });
});

/**
 * Update toggles and texts for one of the user's Pages
 */
exports.updateAutoReplyRules = asyncHandler(async (req, res) => {
  const result = await autoReplyService.updateRulesForUserPage(req.user._id, resolveRulesPageId(req), req.body || {});
  return successResponse(res, { statusCode: 200, message: result.message, rules: result.rules });
});

/**
 * Preview what the automation would send (no Facebook call)
 */
exports.testSimulateWebhook = asyncHandler(async (req, res) => {
  const { type = 'comment', testMessage, senderName } = req.body || {};
  const simulation = await autoReplyService.simulateForUserPage(req.user._id, resolveRulesPageId(req), {
    type,
    testMessage,
    senderName
  });
  return successResponse(res, {
    statusCode: 200,
    message: `Simulated ${type} event.`,
    simulation
  });
});

/**
 * (Re)subscribe one of the user's Pages to the app's webhooks (feed, messages, postbacks)
 */
exports.subscribePage = asyncHandler(async (req, res) => {
  const pageId = String(req.params.pageId || '');
  await facebookPageService.assertUserOwnsPage(req.user._id, pageId);
  const data = await facebookPageService.subscribeUserPages(req.user._id, pageId);
  const page = data.pages.find((p) => p.pageId === pageId);
  return successResponse(res, {
    statusCode: 200,
    message: page?.webhookSubscribed
      ? 'Page subscribed to webhooks.'
      : `Subscription failed: ${page?.webhookError || 'unknown error'}`,
    ...data
  });
});
