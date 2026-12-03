/**
 * OmniMarket AI - Analytics Service
 * Builds the Analytics dashboard for one user:
 *  - overview: totals, period-over-period change, daily engagement, top posts,
 *    best posting time heatmap, status + category breakdowns (from stored Post records)
 *  - pageInsights: follower count + daily views / follows from the Facebook Page Insights API
 *  - refreshPostStats: pull the latest reactions / comments / shares / views for recent posts
 *
 * Page Insights needs the `read_insights` permission. Meta removed the "impressions" and
 * "page_fans" metrics in Nov 2025; this uses their replacements (page_media_view, page_follows ...).
 * Every metric is requested on its own, so one unavailable metric never breaks the dashboard.
 */

const axios = require('axios');
const Post = require('../models/Post');
const User = require('../models/User');
const facebookConfig = require('../config/facebook');
const facebookPageService = require('./facebookPageService');
const { decrypt } = require('../utils/tokenCrypto');
const logger = require('../utils/logger');

const DAY_MS = 24 * 60 * 60 * 1000;
const ALLOWED_RANGES = [7, 30, 90];

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const ownerFilter = (user) => ({
  $or: [
    { userId: user._id.toString() },
    { userEmail: { $regex: new RegExp(`^${escapeRegex(user.email)}$`, 'i') } }
  ]
});

const graphUrl = (path) =>
  `${facebookConfig.getBaseUrl()}/${facebookConfig.getGraphApiVersion()}/${String(path).replace(/^\/+/, '')}`;

const graphGet = async (path, token, params = {}) => {
  const proof = facebookPageService.appSecretProof(token);
  const { data } = await axios.get(graphUrl(path), {
    params: { ...params, access_token: token, ...(proof ? { appsecret_proof: proof } : {}) },
    timeout: 10000
  });
  return data;
};

const graphErrorMessage = (err) => logger.mask(err.response?.data?.error?.message || err.message || 'Graph API error');

const isPermissionError = (err) => {
  const fbErr = err.response?.data?.error || {};
  const code = fbErr.code;
  return code === 10 || (code >= 200 && code < 300) || /read_insights|permission/i.test(fbErr.message || '');
};

const normalizeRange = (days) => {
  const n = parseInt(days, 10);
  return ALLOWED_RANGES.includes(n) ? n : 30;
};

// Client sends Date#getTimezoneOffset() (minutes, UTC - local) so days/hours match the user's clock
const normalizeTzOffset = (tz) => {
  const n = parseInt(tz, 10);
  return Number.isFinite(n) && Math.abs(n) <= 14 * 60 ? n : 0;
};

const localDate = (date, tzOffset) => new Date(new Date(date).getTime() - tzOffset * 60 * 1000);
const dayKey = (date, tzOffset) => localDate(date, tzOffset).toISOString().slice(0, 10);

const engagementOf = (p) => (p.reactionsCount || 0) + (p.commentsCount || 0) + (p.sharesCount || 0);
const postDate = (p) => p.publishedAt || p.createdAt;
const isPublished = (p) => p.status === 'published' || (!!p.facebookPostId && p.status !== 'scheduled');

const pctChange = (current, previous) => {
  if (!previous) return current ? null : 0; // null = "new" (no previous data to compare)
  return Math.round(((current - previous) / previous) * 1000) / 10;
};

const sumStats = (posts) => {
  const totals = { posts: posts.length, reactions: 0, comments: 0, shares: 0, views: 0, engagement: 0 };
  for (const p of posts) {
    totals.reactions += p.reactionsCount || 0;
    totals.comments += p.commentsCount || 0;
    totals.shares += p.sharesCount || 0;
    totals.views += p.viewsCount || 0;
  }
  totals.engagement = totals.reactions + totals.comments + totals.shares;
  totals.avgEngagement = posts.length ? Math.round((totals.engagement / posts.length) * 10) / 10 : 0;
  return totals;
};

const publicPost = (p) => ({
  _id: p._id,
  productName: p.productName,
  category: p.category,
  generatedCaption: (p.generatedCaption || '').slice(0, 220),
  photocardUrl: p.photocardUrl,
  facebookPostId: p.facebookPostId,
  facebookPageId: p.facebookPageId,
  facebookPageName: p.facebookPageName,
  publishedAt: postDate(p),
  reactionsCount: p.reactionsCount || 0,
  commentsCount: p.commentsCount || 0,
  sharesCount: p.sharesCount || 0,
  viewsCount: p.viewsCount || 0,
  engagement: engagementOf(p)
});

class AnalyticsService {
  /**
   * Everything computed from the user's stored post records.
   */
  async overview(user, { pageId = '', days = 30, tz = 0 } = {}) {
    const range = normalizeRange(days);
    const tzOffset = normalizeTzOffset(tz);
    const now = new Date();
    const start = new Date(now.getTime() - range * DAY_MS);
    const prevStart = new Date(start.getTime() - range * DAY_MS);

    const filter = { ...ownerFilter(user) };
    if (pageId) filter.facebookPageId = String(pageId);
    const all = await Post.find(filter).sort({ createdAt: -1 }).lean();

    // Status breakdown for the range (drafts/scheduled are dated by creation)
    const statusCounts = { published: 0, scheduled: 0, failed: 0, draft: 0, cancelled: 0 };
    for (const p of all) {
      const status = isPublished(p) ? 'published' : p.status || 'draft';
      const when = status === 'scheduled' ? p.scheduledAt || p.createdAt : postDate(p);
      if (status === 'scheduled' || new Date(when) >= start) {
        statusCounts[status] = (statusCounts[status] || 0) + 1;
      }
    }

    const published = all.filter(isPublished);
    const current = published.filter((p) => new Date(postDate(p)) >= start);
    const previous = published.filter((p) => {
      const d = new Date(postDate(p));
      return d >= prevStart && d < start;
    });

    const totals = sumStats(current);
    const prevTotals = sumStats(previous);
    const change = {};
    for (const key of ['posts', 'reactions', 'comments', 'shares', 'views', 'engagement', 'avgEngagement']) {
      change[key] = pctChange(totals[key], prevTotals[key]);
    }

    // Daily series (engagement of posts published that day), one row per day, zero-filled
    const byDay = new Map();
    for (let i = range - 1; i >= 0; i--) {
      const key = dayKey(new Date(now.getTime() - i * DAY_MS), tzOffset);
      byDay.set(key, { date: key, posts: 0, reactions: 0, comments: 0, shares: 0 });
    }
    for (const p of current) {
      const row = byDay.get(dayKey(postDate(p), tzOffset));
      if (!row) continue;
      row.posts += 1;
      row.reactions += p.reactionsCount || 0;
      row.comments += p.commentsCount || 0;
      row.shares += p.sharesCount || 0;
    }

    // Best posting time: average engagement per (weekday, hour) over ALL published posts
    // (a 7-day window has too few posts to say anything useful)
    const cells = new Map();
    for (const p of published) {
      const d = localDate(postDate(p), tzOffset);
      const key = `${d.getUTCDay()}-${d.getUTCHours()}`;
      const cell = cells.get(key) || { day: d.getUTCDay(), hour: d.getUTCHours(), posts: 0, engagement: 0 };
      cell.posts += 1;
      cell.engagement += engagementOf(p);
      cells.set(key, cell);
    }
    const heatmap = [...cells.values()].map((c) => ({
      ...c,
      avgEngagement: Math.round((c.engagement / c.posts) * 10) / 10
    }));
    const bestSlot = heatmap
      .filter((c) => c.posts >= 1)
      .sort((a, b) => b.avgEngagement - a.avgEngagement || b.posts - a.posts)[0] || null;

    // Category performance (range)
    const catMap = new Map();
    for (const p of current) {
      const name = (p.category || '').trim() || 'Uncategorized';
      const row = catMap.get(name) || { category: name, posts: 0, engagement: 0 };
      row.posts += 1;
      row.engagement += engagementOf(p);
      catMap.set(name, row);
    }
    const prevCatMap = new Map();
    for (const p of previous) {
      const name = (p.category || '').trim() || 'Uncategorized';
      const row = prevCatMap.get(name) || { category: name, posts: 0, engagement: 0 };
      row.posts += 1;
      row.engagement += engagementOf(p);
      prevCatMap.set(name, row);
    }
    const previousCategories = [...prevCatMap.values()]
      .sort((a, b) => b.engagement - a.engagement)
      .slice(0, 8);

    const categories = [...catMap.values()]
      .map((c) => ({ ...c, avgEngagement: Math.round((c.engagement / c.posts) * 10) / 10 }))
      .sort((a, b) => b.engagement - a.engagement)
      .slice(0, 8);

    const topPosts = [...current]
      .sort((a, b) => engagementOf(b) - engagementOf(a) || new Date(postDate(b)) - new Date(postDate(a)))
      .slice(0, 5)
      .map(publicPost);

    const lastSynced = published.reduce((max, p) => {
      const t = p.insightsSyncedAt ? new Date(p.insightsSyncedAt).getTime() : 0;
      return t > max ? t : max;
    }, 0);

    return {
      range,
      pageId: pageId || null,
      from: start,
      to: now,
      totals,
      previousTotals: prevTotals,
      change,
      daily: [...byDay.values()],
      heatmap,
      bestSlot,
      categories,
      previousCategories,
      statusCounts,
      topPosts,
      lastSyncedAt: lastSynced ? new Date(lastSynced) : null
    };
  }

  async getUserPages(userId) {
    const user = await User.findById(userId).select('+facebookPages.accessToken');
    if (!user) return [];
    return (user.facebookPages || []).map((p) => ({
      pageId: p.pageId,
      name: p.name || '',
      token: decrypt(p.accessToken)
    }));
  }

  /**
   * Page-level insights straight from Facebook for one Page.
   */
  async pageInsights(user, { pageId = '', days = 30 } = {}) {
    const range = normalizeRange(days);
    const target = await facebookPageService.getPublishTarget(user._id, pageId || null);
    const token = target.pageAccessToken;

    const result = {
      pageId: target.pageId,
      pageName: target.pageName,
      range,
      followers: null,
      likes: null,
      series: {},
      totals: {},
      unavailable: [],
      needsPermission: false
    };

    try {
      const page = await graphGet(target.pageId, token, { fields: 'name,followers_count,fan_count' });
      result.pageName = page.name || result.pageName;
      result.followers = typeof page.followers_count === 'number' ? page.followers_count : null;
      result.likes = typeof page.fan_count === 'number' ? page.fan_count : null;
    } catch (err) {
      logger.debug(`[Analytics] Page fields failed: ${graphErrorMessage(err)}`);
    }

    const until = Math.floor(Date.now() / 1000);
    const since = until - range * 24 * 60 * 60;
    const metrics = {
      views: 'page_media_view',
      viewers: 'page_total_media_view_unique',
      newFollows: 'page_daily_follows_unique',
      unfollows: 'page_daily_unfollows_unique'
    };

    let permissionErr = null;
    await Promise.all(
      Object.entries(metrics).map(async ([key, metric]) => {
        try {
          const data = await graphGet(`${target.pageId}/insights`, token, { metric, period: 'day', since, until });
          const values = data?.data?.[0]?.values || [];
          const series = values.map((v) => ({
            date: String(v.end_time || '').slice(0, 10),
            value: typeof v.value === 'number' ? v.value : Object.values(v.value || {}).reduce((a, b) => a + (+b || 0), 0)
          }));
          result.series[key] = series;
          result.totals[key] = series.reduce((sum, v) => sum + v.value, 0);
        } catch (err) {
          if (isPermissionError(err)) {
            result.needsPermission = true;
            permissionErr = permissionErr || err;
          }
          result.unavailable.push({ metric, reason: graphErrorMessage(err) });
          logger.debug(`[Analytics] ${metric} unavailable: ${graphErrorMessage(err)}`);
        }
      })
    );

    if (permissionErr) {
      const fbError = permissionErr.response?.data?.error || { message: permissionErr.message };
      await require('./connectionHealthService').recordFailure(user._id, {
        action: 'Read Page views and follows for reports',
        pageId: target.pageId,
        pageName: result.pageName,
        err: { fbError, message: fbError.message }
      });
    }

    if (result.totals.newFollows !== undefined || result.totals.unfollows !== undefined) {
      result.totals.netFollows = (result.totals.newFollows || 0) - (result.totals.unfollows || 0);
    }
    return result;
  }

  /**
   * Fetch the latest counts for one published post.
   * Tries engagement + post insights in one call, then engagement alone
   * (insights fail without read_insights or for very new posts).
   */
  async fetchPostStats(post, pageToken) {
    const rawId = post.facebookPostId;
    const ids = rawId.includes('_') || !post.facebookPageId ? [rawId] : [`${post.facebookPageId}_${rawId}`, rawId];
    const base = 'reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0),shares';
    const withInsights = `${base},insights.metric(post_media_view,post_total_media_view_unique,post_clicks)`;

    for (const id of ids) {
      for (const fields of [withInsights, base]) {
        try {
          const data = await graphGet(id, pageToken, { fields });
          const stats = {
            canonicalId: id,
            reactionsCount: data?.reactions?.summary?.total_count ?? 0,
            commentsCount: data?.comments?.summary?.total_count ?? 0,
            sharesCount: data?.shares?.count ?? 0
          };
          for (const m of data?.insights?.data || []) {
            const value = m.values?.[0]?.value;
            const n = typeof value === 'number' ? value : 0;
            if (m.name === 'post_media_view') stats.viewsCount = n;
            if (m.name === 'post_total_media_view_unique') stats.reachCount = n;
            if (m.name === 'post_clicks') stats.clicksCount = n;
          }
          return stats;
        } catch (err) {
          logger.debug(`[Analytics] Stats for ${id} (${fields === base ? 'basic' : 'insights'}): ${graphErrorMessage(err)}`);
        }
      }
    }
    return null;
  }

  /**
   * Refresh stats for the user's most recent published posts (optionally one Page).
   */
  async refreshPostStats(user, { pageId = '', limit = 40 } = {}) {
    const filter = { ...ownerFilter(user), facebookPostId: { $nin: ['', null] }, status: { $ne: 'scheduled' } };
    if (pageId) filter.facebookPageId = String(pageId);
    const posts = await Post.find(filter).sort({ publishedAt: -1, createdAt: -1 }).limit(Math.min(limit, 60));

    const pages = await this.getUserPages(user._id);
    const tokenFor = (pid) => {
      const page = pages.find((p) => p.pageId === String(pid)) || pages.find((p) => p.pageId === user.selectedFacebookPageId);
      return page?.token || '';
    };

    let updated = 0;
    let failed = 0;
    const queue = [...posts];
    const worker = async () => {
      while (queue.length) {
        const post = queue.shift();
        const token = tokenFor(post.facebookPageId);
        if (!token) {
          failed += 1;
          continue;
        }
        const stats = await this.fetchPostStats(post, token);
        if (!stats) {
          failed += 1;
          continue;
        }
        post.reactionsCount = stats.reactionsCount;
        post.likesCount = stats.reactionsCount;
        post.commentsCount = stats.commentsCount;
        post.sharesCount = stats.sharesCount;
        if (stats.viewsCount !== undefined) post.viewsCount = stats.viewsCount;
        if (stats.reachCount !== undefined) post.reachCount = stats.reachCount;
        if (stats.clicksCount !== undefined) post.clicksCount = stats.clicksCount;
        if (!post.facebookPostId.includes('_') && stats.canonicalId.includes('_')) post.facebookPostId = stats.canonicalId;
        post.insightsSyncedAt = new Date();
        await post.save();
        updated += 1;
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));

    return { checked: posts.length, updated, failed, syncedAt: new Date() };
  }
}

module.exports = new AnalyticsService();
