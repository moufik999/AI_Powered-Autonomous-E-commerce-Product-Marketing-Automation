/**
 * OmniMarket AI - AI Controller
 * Manages post generation, RAG marketing generation, and legacy publish endpoint.
 * Preserves 100% backward compatibility for existing frontend calls.
 */

const aiService = require('../services/aiService');
const ragService = require('../services/ragService');
const publishService = require('../services/publishService');
const MarketingContent = require('../models/MarketingContent');
const User = require('../models/User');
const mongoose = require('mongoose');
const { asyncHandler } = require('../middleware/errorMiddleware');
const { successResponse } = require('../utils/apiResponse');
const logger = require('../utils/logger');

// Generate standard marketing post
exports.generatePost = asyncHandler(async (req, res) => {
  const {
    productName,
    category,
    price,
    discount,
    details,
    prompt,
    platform = 'Facebook',
    tone,
    language,
    pageId = null,
    previousCaption = '',
    previousStructure = '',
    mode = ''
  } = req.body;

  // Name the post after the user's own Facebook Page (never a hardcoded store)
  let storeName = '';
  if (req.user?._id) {
    try {
      const doc = await User.findById(req.user._id).select('facebookPages selectedFacebookPageId').lean();
      const targetId = pageId ? String(pageId) : doc?.selectedFacebookPageId;
      storeName = (doc?.facebookPages || []).find((p) => p.pageId === targetId)?.name || '';
    } catch (err) {
      logger.debug(`Store name lookup skipped: ${err.message}`);
    }
  }

  const result = await aiService.generateMarketingPost({
    productName,
    category,
    price,
    discount,
    details,
    prompt,
    platform,
    tone,
    language,
    storeName,
    previousCaption,
    previousStructure,
    mode
  });

  // Record generation draft if database is connected
  if (mongoose.connection.readyState === 1) {
    try {
      await MarketingContent.create({
        user: req.user?._id || null,
        prompt: productName ? `${productName} (${category || ''})` : prompt,
        caption: result.caption,
        platform,
        status: 'draft',
        metadata: { provider: result.provider }
      });
    } catch (err) {
      logger.debug('Could not save draft record:', err.message);
    }
  }

  // Preserve original response shape for backward compatibility
  return successResponse(res, {
    statusCode: 200,
    caption: result.caption,
    posts: [
      {
        caption: result.caption,
        platform: result.platform || 'Facebook'
      }
    ],
    provider: result.provider,
    aiUsed: Boolean(result.aiUsed),
    aiError: result.aiError || '',
    language: result.language,
    tone: result.tone,
    structure: result.structure,
    pricingWarnings: result.pricingWarnings || []
  });
});

// Generate post using Retrieval-Augmented Generation (RAG)
exports.generateRAGPost = asyncHandler(async (req, res) => {
  const { prompt, productId = null, platform = 'Facebook', tone } = req.body;

  const result = await ragService.generateWithRAG({
    prompt,
    productId,
    platform,
    tone
  });

  // Record RAG draft if database is connected
  if (mongoose.connection.readyState === 1) {
    try {
      await MarketingContent.create({
        user: req.user?._id || null,
        product: result.ragContext?.groundedProduct?.id || null,
        prompt,
        caption: result.caption,
        platform,
        status: 'draft',
        metadata: {
          provider: result.provider,
          ragContext: result.ragContext
        }
      });
    } catch (err) {
      logger.debug('Could not save RAG draft record:', err.message);
    }
  }

  return successResponse(res, {
    statusCode: 200,
    caption: result.caption,
    posts: [
      {
        caption: result.caption,
        platform: result.platform || 'Facebook'
      }
    ],
    ragContext: result.ragContext,
    provider: result.provider
  });
});

// Generate multiple creative variations
exports.generateVariations = asyncHandler(async (req, res) => {
  const { count = 3, ...input } = req.body || {};
  const variations = await aiService.generateVariations({ ...input, count });

  return successResponse(res, {
    statusCode: 200,
    variations
  });
});

// Backward-compatible publish endpoint for legacy /api/ai/publish
// Now publishes to the logged-in user's selected Facebook Page.
exports.publishToSocialMedia = asyncHandler(async (req, res) => {
  const { caption, imageUrl = null, extraImageUrls = [], platform = 'Facebook', pageId = null } = req.body;

  const publishResult = await publishService.publishForUser(req.user, { caption, imageUrl, extraImageUrls, platform, pageId });

  // Returns identical response shape expected by existing frontend
  return res.status(200).json({
    success: true,
    message: publishResult.message,
    data: publishResult.data,
    postId: publishResult.postId,
    pageId: publishResult.pageId,
    pageName: publishResult.pageName
  });
});
