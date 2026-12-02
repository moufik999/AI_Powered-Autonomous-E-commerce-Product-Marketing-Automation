/**
 * OmniMarket AI - Facebook Controller
 * Handles dedicated Meta Facebook publishing, page diagnostics, post history,
 * and Meta Graph API Webhook automation (verification, event ingestion, and auto-reply rules).
 */

const facebookPageService = require('../services/facebookPageService');
const publishService = require('../services/publishService');
const autoReplyService = require('../services/autoReplyService');
const facebookConfig = require('../config/facebook');
const MarketingContent = require('../models/MarketingContent');
const { asyncHandler } = require('../middleware/errorMiddleware');
const { successResponse } = require('../utils/apiResponse');
const logger = require('../utils/logger');

// Publish post (text or image) to the logged-in user's selected Facebook Page
exports.publish = asyncHandler(async (req, res) => {
  const { caption, imageUrl = null, platform = 'Facebook', pageId = null } = req.body;

  const result = await publishService.publishForUser(req.user, { caption, imageUrl, platform, pageId });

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
 * Meta Graph API Webhook POST Event Ingestion Endpoint
 * Ingests incoming events (entry.messaging for inbox, entry.changes for feed/comments)
 */
exports.handleWebhook = asyncHandler(async (req, res) => {
  console.log(JSON.stringify(req.body, null, 2));
  const body = req.body;

  if (body && body.object === 'page') {
    logger.info(`Processing incoming Meta Webhook Page events (${body.entry ? body.entry.length : 0} entries)`);
    
    // Process incoming events with AutoReplyService
    await autoReplyService.handleWebhookPayload(body);

    // Meta strictly expects HTTP 200 OK
    return res.status(200).send('EVENT_RECEIVED');
  }

  // Not a page event - acknowledge with 200 as Meta recommends
  return res.status(200).send('EVENT_RECEIVED');
});

/**
 * Get current Auto-Reply Rules and real-time execution statistics
 */
exports.getAutoReplyRules = asyncHandler(async (req, res) => {
  const data = await autoReplyService.getRules();

  return successResponse(res, {
    statusCode: 200,
    ...data
  });
});

/**
 * Update Auto-Reply Rules configuration (toggles and response text)
 */
exports.updateAutoReplyRules = asyncHandler(async (req, res) => {
  const {
    commentReplyEnabled,
    inboxReplyEnabled,
    commentReplyText,
    inboxReplyText
  } = req.body;

  const result = await autoReplyService.updateRules({
    commentReplyEnabled,
    inboxReplyEnabled,
    commentReplyText,
    inboxReplyText
  });

  return successResponse(res, {
    statusCode: 200,
    message: result.message,
    rules: result.rules
  });
});

/**
 * Simulate an incoming webhook event (Inbox or Comment) for live testing
 */
exports.testSimulateWebhook = asyncHandler(async (req, res) => {
  const { type = 'comment', testMessage, senderName } = req.body;

  const simulation = await autoReplyService.simulateWebhookEvent({
    type,
    testMessage,
    senderName
  });

  return successResponse(res, {
    statusCode: 200,
    message: `Simulated ${type} event processed successfully.`,
    simulation
  });
});
