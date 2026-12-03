const Post = require('../models/Post');
const MarketingContent = require('../models/MarketingContent');
const axios = require('axios');
const { asyncHandler } = require('../middleware/errorMiddleware');
const { successResponse, errorResponse } = require('../utils/apiResponse');
const logger = require('../utils/logger');

const facebookPageService = require('../services/facebookPageService');
const facebookConfig = require('../config/facebook');
const cloudinaryService = require('../services/cloudinaryService');

const EMPTY_INSIGHTS = { reactionsCount: 0, likesCount: 0, commentsCount: 0, repliesCount: 0, sharesCount: 0 };

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Records owned by the logged-in user (new records carry userId; older ones only userEmail)
const ownerFilter = (user) => ({
  $or: [
    { userId: user._id.toString() },
    { userEmail: { $regex: new RegExp(`^${escapeRegex(user.email)}$`, 'i') } }
  ]
});

/**
 * Resolve the Page + Page Access Token used to read insights for a post.
 * Uses the page the post was published to (or the user's selected page).
 */
async function resolveInsightsTarget(user, post) {
  try {
    const target = await facebookPageService.getPublishTarget(user._id, post.facebookPageId || null);
    return { pageId: target.pageId, token: target.pageAccessToken };
  } catch (err) {
    logger.debug(`[Facebook Insights] No per-user page token: ${err.message}`);
    return { pageId: post.facebookPageId || '', token: '' };
  }
}

async function fetchFBInsights(rawPostId, { pageId, token }) {
  if (!rawPostId || !token) {
    return EMPTY_INSIGHTS;
  }

  const baseUrl = `${facebookConfig.getBaseUrl()}/${facebookConfig.getGraphApiVersion()}`;
  const proof = facebookPageService.appSecretProof(token);

  const candidateIds = [];
  if (rawPostId.includes('_') || !pageId) {
    candidateIds.push(rawPostId);
  } else {
    candidateIds.push(`${pageId}_${rawPostId}`);
    candidateIds.push(rawPostId);
  }

  for (const targetId of candidateIds) {
    try {
      const url = `${baseUrl}/${targetId}`;
      const { data } = await axios.get(url, {
        params: {
          fields: 'reactions.summary(total_count),comments.summary(total_count).limit(50){comment_count},shares',
          access_token: token,
          ...(proof ? { appsecret_proof: proof } : {})
        },
        timeout: 10000
      });

      const reactionsCount = data?.reactions?.summary?.total_count ?? 0;
      const commentsCount = data?.comments?.summary?.total_count ?? 0;
      let repliesCount = 0;
      if (Array.isArray(data?.comments?.data)) {
        repliesCount = data.comments.data.reduce((sum, c) => sum + (c.comment_count || 0), 0);
      }
      const sharesCount = data?.shares?.count ?? 0;

      return {
        reactionsCount,
        likesCount: reactionsCount,
        commentsCount,
        repliesCount,
        sharesCount,
        canonicalId: targetId
      };
    } catch (err) {
      const errMsg = err.response?.data?.error?.message || err.message;
      logger.debug(`[Facebook Insights] Attempt for ID ${targetId} returned: ${logger.mask(errMsg)}`);
    }
  }

  return EMPTY_INSIGHTS;
}

exports.savePost = asyncHandler(async (req, res) => {
  const {
    productName,
    category = '',
    productDetails = '',
    details = '',
    price = '',
    discount = '',
    generatedCaption,
    caption = '',
    photocardUrl = '',
    imageUrl = '',
    facebookPostId = '',
    facebookPageId = '',
    metadata = {}
  } = req.body;

  const userId = req.user._id.toString();

  const resolvedCaption = generatedCaption || caption;
  const resolvedEmail = req.user.email;
  const resolvedPhotoUrl = photocardUrl || imageUrl;
  const resolvedDetails = productDetails || details;

  if (!productName || !productName.trim()) {
    return errorResponse(res, {
      statusCode: 400,
      message: 'Product Name is required to save post record.',
      code: 'MISSING_PRODUCT_NAME'
    });
  }

  if (!resolvedCaption || !resolvedCaption.trim()) {
    return errorResponse(res, {
      statusCode: 400,
      message: 'Generated Caption is required to save post record.',
      code: 'MISSING_GENERATED_CAPTION'
    });
  }

  let existingPost = null;
  if (resolvedPhotoUrl) {
    existingPost = await Post.findOne({ ...ownerFilter(req.user), photocardUrl: resolvedPhotoUrl });
  }
  if (!existingPost && productName) {
    existingPost = await Post.findOne({
      ...ownerFilter(req.user),
      productName: productName.trim(),
      createdAt: { $gte: new Date(Date.now() - 30000) }
    });
  }

  if (existingPost) {
    existingPost.generatedCaption = resolvedCaption.trim();
    if (resolvedPhotoUrl) existingPost.photocardUrl = resolvedPhotoUrl;
    if (category) existingPost.category = category;
    if (price) existingPost.price = price;
    if (discount) existingPost.discount = discount;
    if (resolvedDetails) existingPost.productDetails = resolvedDetails.trim();
    if (facebookPostId) existingPost.facebookPostId = facebookPostId;
    if (facebookPageId) existingPost.facebookPageId = facebookPageId;
    existingPost.userId = userId;
    await existingPost.save();

    return successResponse(res, {
      statusCode: 200,
      message: 'Post updated and verified in database successfully',
      post: existingPost,
      data: { post: existingPost }
    });
  }

  const newPost = await Post.create({
    userId,
    userEmail: resolvedEmail.trim(),
    productName: productName.trim(),
    category: category || '',
    productDetails: resolvedDetails ? resolvedDetails.trim() : '',
    price: price || '',
    discount: discount || '',
    generatedCaption: resolvedCaption.trim(),
    photocardUrl: resolvedPhotoUrl || '',
    facebookPostId: facebookPostId || '',
    facebookPageId: facebookPageId || '',
    reactionsCount: 0,
    likesCount: 0,
    commentsCount: 0,
    repliesCount: 0,
    sharesCount: 0,
    metadata
  });

  return successResponse(res, {
    statusCode: 201,
    message: 'Post information completely saved to database successfully',
    post: newPost,
    data: { post: newPost }
  });
});

exports.getHistory = asyncHandler(async (req, res) => {
  const posts = await Post.find(ownerFilter(req.user)).sort({ createdAt: -1 }).lean();

  return successResponse(res, {
    statusCode: 200,
    count: posts.length,
    posts,
    data: { posts }
  });
});

exports.getCount = asyncHandler(async (req, res) => {
  const count = await Post.countDocuments(ownerFilter(req.user));

  return successResponse(res, {
    statusCode: 200,
    count,
    data: { count }
  });
});

exports.syncInsights = asyncHandler(async (req, res) => {
  const { postId } = req.params;

  let post = null;
  if (postId && postId.match(/^[0-9a-fA-F]{24}$/)) {
    post = await Post.findOne({ ...ownerFilter(req.user), _id: postId });
  }
  if (!post && postId) {
    post = await Post.findOne({ ...ownerFilter(req.user), facebookPostId: postId });
  }

  if (!post) {
    return errorResponse(res, {
      statusCode: 404,
      message: 'Post not found.',
      code: 'POST_NOT_FOUND'
    });
  }

  if (!post.facebookPostId) {
    const matchingContent = await MarketingContent.findOne({
      user: req.user._id,
      status: 'published',
      facebookPostId: { $ne: null },
      $or: [
        { imageUrl: post.photocardUrl },
        { caption: { $regex: new RegExp(post.productName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') } }
      ]
    }).sort({ createdAt: -1 });

    if (matchingContent && matchingContent.facebookPostId) {
      post.facebookPostId = matchingContent.facebookPostId;
      if (matchingContent.facebookPageId) post.facebookPageId = matchingContent.facebookPageId;
    }
  }

  if (!post.facebookPostId || !post.facebookPostId.trim()) {
    return errorResponse(res, {
      statusCode: 400,
      message: 'This post has not been published to Facebook yet or is missing a valid Facebook Post ID.',
      code: 'MISSING_FB_POST_ID'
    });
  }

  const insights = await fetchFBInsights(post.facebookPostId, await resolveInsightsTarget(req.user, post));
  const syncedAt = new Date().toISOString();

  post.reactionsCount = insights.reactionsCount;
  post.likesCount = insights.likesCount;
  post.commentsCount = insights.commentsCount;
  post.repliesCount = insights.repliesCount;
  post.sharesCount = insights.sharesCount;
  if (insights.canonicalId && !post.facebookPostId.includes('_')) {
    post.facebookPostId = insights.canonicalId;
  }
  await post.save();

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  return successResponse(res, {
    statusCode: 200,
    message: 'Facebook post insights synced successfully',
    syncedAt,
    insights: {
      reactionsCount: post.reactionsCount,
      likesCount: post.likesCount,
      commentsCount: post.commentsCount,
      repliesCount: post.repliesCount,
      sharesCount: post.sharesCount,
      syncedAt
    },
    post,
    data: {
      syncedAt,
      insights: {
        reactionsCount: post.reactionsCount,
        likesCount: post.likesCount,
        commentsCount: post.commentsCount,
        repliesCount: post.repliesCount,
        sharesCount: post.sharesCount,
        syncedAt
      },
      post
    }
  });
});

// ---------------------------------------------------------------------------
// Scheduled posts
// ---------------------------------------------------------------------------
const scheduledPostService = require('../services/scheduledPostService');

const sendScheduleError = (res, err) =>
  errorResponse(res, {
    statusCode: err.statusCode && err.statusCode < 600 ? err.statusCode : 500,
    message: err.message || 'Scheduling failed.',
    code: err.code || 'SCHEDULE_ERROR'
  });

exports.schedulePost = asyncHandler(async (req, res) => {
  try {
    const post = await scheduledPostService.schedule(req.user, req.body || {});
    return successResponse(res, {
      statusCode: 201,
      message: `Post scheduled for ${post.facebookPageName || 'your Page'}.`,
      post,
      data: { post }
    });
  } catch (err) {
    return sendScheduleError(res, err);
  }
});

exports.listScheduled = asyncHandler(async (req, res) => {
  // Catch-up: publish anything of this user's that is already due (covers hosts without a per-minute cron)
  try {
    await scheduledPostService.processDuePosts({ userId: req.user._id, limit: 5 });
  } catch (err) {
    logger.debug(`[Scheduler] Catch-up run skipped: ${err.message}`);
  }
  const posts = await scheduledPostService.list(req.user, { includePast: req.query.includePast !== 'false' });
  return successResponse(res, { statusCode: 200, count: posts.length, posts, data: { posts } });
});

exports.updateScheduled = asyncHandler(async (req, res) => {
  try {
    const post = await scheduledPostService.update(req.user, req.params.id, req.body || {});
    return successResponse(res, { statusCode: 200, message: 'Scheduled post updated.', post, data: { post } });
  } catch (err) {
    return sendScheduleError(res, err);
  }
});

exports.cancelScheduled = asyncHandler(async (req, res) => {
  try {
    const post = await scheduledPostService.cancel(req.user, req.params.id);
    return successResponse(res, { statusCode: 200, message: 'Scheduled post cancelled.', post, data: { post } });
  } catch (err) {
    return sendScheduleError(res, err);
  }
});

// Upload one extra product photo (for multi-photo posts) and return its hosted URL
exports.uploadImage = asyncHandler(async (req, res) => {
  const image = String(req.body?.image || '');
  if (!/^data:image\/(png|jpe?g|webp);base64,/i.test(image)) {
    return res.status(400).json({ success: false, message: 'Send a PNG, JPG or WEBP image.' });
  }
  // ~6 MB of base64 is plenty for a resized product photo
  if (image.length > 8 * 1024 * 1024) {
    return res.status(413).json({ success: false, message: 'This photo is too large. Use a photo under 5 MB.' });
  }
  const uploaded = await cloudinaryService.uploadImage(image, { folder: 'omnimarket_post_photos' });
  return successResponse(res, {
    statusCode: 201,
    url: uploaded.secureUrl,
    hosted: Boolean(uploaded.isCloudinary),
    data: { url: uploaded.secureUrl, hosted: Boolean(uploaded.isCloudinary) }
  });
});
