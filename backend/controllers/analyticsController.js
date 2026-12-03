/**
 * OmniMarket AI - Analytics Controller
 */

const analyticsService = require('../services/analyticsService');
const analyticsReportService = require('../services/analyticsReportService');
const repostService = require('../services/repostService');
const facebookPageService = require('../services/facebookPageService');
const { asyncHandler } = require('../middleware/errorMiddleware');
const { successResponse, errorResponse } = require('../utils/apiResponse');

const noStore = (res) => res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

// An explicit pageId must be one of the user's own connected Pages
const checkPage = async (req, res) => {
  const pageId = (req.query.pageId || req.body?.pageId || '').toString().trim();
  if (!pageId) return '';
  try {
    await facebookPageService.assertUserOwnsPage(req.user._id, pageId);
    return pageId;
  } catch (err) {
    errorResponse(res, { statusCode: 404, message: err.message, code: 'FB_PAGE_NOT_FOUND' });
    return null;
  }
};

exports.getOverview = asyncHandler(async (req, res) => {
  const pageId = await checkPage(req, res);
  if (pageId === null) return undefined;
  const data = await analyticsService.overview(req.user, { pageId, days: req.query.days, tz: req.query.tz });
  noStore(res);
  return successResponse(res, { statusCode: 200, data });
});

exports.getPageInsights = asyncHandler(async (req, res) => {
  const pageId = await checkPage(req, res);
  if (pageId === null) return undefined;
  try {
    const data = await analyticsService.pageInsights(req.user, { pageId, days: req.query.days });
    noStore(res);
    return successResponse(res, { statusCode: 200, data });
  } catch (err) {
    return errorResponse(res, {
      statusCode: err.statusCode && err.statusCode < 600 ? err.statusCode : 500,
      message: err.message || 'Could not load Page insights.',
      code: err.code || 'PAGE_INSIGHTS_ERROR'
    });
  }
});

exports.refreshStats = asyncHandler(async (req, res) => {
  const pageId = await checkPage(req, res);
  if (pageId === null) return undefined;
  const data = await analyticsService.refreshPostStats(req.user, { pageId });
  return successResponse(res, {
    statusCode: 200,
    message: `Updated stats for ${data.updated} of ${data.checked} posts.`,
    data
  });
});

exports.getAiReport = asyncHandler(async (req, res) => {
  const pageId = await checkPage(req, res);
  if (pageId === null) return undefined;
  const data = await analyticsReportService.periodReport(req.user, {
    pageId,
    days: req.query.days,
    tz: req.query.tz,
    lang: req.query.lang,
    fresh: req.query.fresh === '1'
  });
  noStore(res);
  return successResponse(res, { statusCode: 200, data });
});

exports.getRepostSuggestions = asyncHandler(async (req, res) => {
  const pageId = await checkPage(req, res);
  if (pageId === null) return undefined;
  const data = await repostService.suggestions(req.user, { pageId });
  noStore(res);
  return successResponse(res, { statusCode: 200, data });
});

const repostAction = (action) =>
  asyncHandler(async (req, res) => {
    const data = await repostService[action](req.user, req.params.postId);
    if (!data) return errorResponse(res, { statusCode: 404, message: 'Post not found.', code: 'POST_NOT_FOUND' });
    return successResponse(res, { statusCode: 200, data });
  });

exports.dismissRepostSuggestion = repostAction('dismiss');
exports.markReposted = repostAction('markReposted');
