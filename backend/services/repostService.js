/**
 * OmniMarket AI - Low-engagement repost suggestions
 *
 * Finds published posts that got far less response than the Page usually gets,
 * so the user can repost the same product with a new AI caption and a new
 * photocard. Nothing is posted automatically: the user reviews the new post
 * and publishes or schedules it themselves.
 */

const mongoose = require('mongoose');
const Post = require('../models/Post');

const DAY_MS = 24 * 60 * 60 * 1000;
const BASELINE_DAYS = 90; // posts used to work out what "usual" looks like
const MIN_AGE_DAYS = 3; // give a post time to collect reactions before judging it
const MAX_AGE_DAYS = 60; // older posts are not worth reviving
const REPOST_COOLDOWN_DAYS = 14; // never suggest the same post twice in two weeks
const LOW_RATIO = 0.5; // below half of the usual engagement = low
const MIN_BASELINE_POSTS = 4;
const METRICS = ['reactions', 'comments', 'shares'];

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ownerFilter = (user) => ({
  $or: [
    { userId: user._id.toString() },
    { userEmail: { $regex: new RegExp(`^${escapeRegex(user.email)}$`, 'i') } }
  ]
});

const isPublished = (p) => p.status === 'published' || (!!p.facebookPostId && p.status !== 'scheduled');
const postDate = (p) => p.publishedAt || p.createdAt;
const statsOf = (p) => {
  const s = { reactions: p.reactionsCount || 0, comments: p.commentsCount || 0, shares: p.sharesCount || 0 };
  s.engagement = s.reactions + s.comments + s.shares;
  return s;
};
const median = (values) => {
  if (!values.length) return 0;
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
};
const round1 = (n) => Math.round(n * 10) / 10;

class RepostService {
  async suggestions(user, { pageId = '', limit = 6 } = {}) {
    const now = Date.now();
    const filter = {
      ...ownerFilter(user),
      facebookPostId: { $nin: ['', null] },
      $and: [{ $or: [{ publishedAt: { $gte: new Date(now - BASELINE_DAYS * DAY_MS) } }, { publishedAt: null, createdAt: { $gte: new Date(now - BASELINE_DAYS * DAY_MS) } }] }]
    };
    if (pageId) filter.facebookPageId = String(pageId);
    const posts = (await Post.find(filter).lean()).filter(isPublished);

    // Only judge against posts that have stats loaded (otherwise every count is 0)
    const measured = posts.filter((p) => p.insightsSyncedAt || statsOf(p).engagement > 0);
    const baseline = { posts: measured.length };
    for (const m of [...METRICS, 'engagement']) baseline[m] = round1(median(measured.map((p) => statsOf(p)[m])));

    if (measured.length < MIN_BASELINE_POSTS || baseline.engagement <= 0) {
      return { posts: [], total: 0, baseline, reason: 'not_enough_data', minPosts: MIN_BASELINE_POSTS };
    }

    const low = [];
    for (const p of measured) {
      const age = (now - new Date(postDate(p)).getTime()) / DAY_MS;
      if (age < MIN_AGE_DAYS || age > MAX_AGE_DAYS) continue;
      if (p.repostDismissedAt) continue;
      if (p.lastRepostedAt && now - new Date(p.lastRepostedAt).getTime() < REPOST_COOLDOWN_DAYS * DAY_MS) continue;
      const s = statsOf(p);
      const ratio = s.engagement / baseline.engagement;
      if (ratio >= LOW_RATIO) continue;
      const weak = METRICS.filter((m) => baseline[m] > 0 && s[m] < baseline[m] * LOW_RATIO);
      low.push({
        _id: p._id,
        productName: p.productName,
        category: p.category || '',
        productDetails: p.productDetails || '',
        price: p.price ?? '',
        discount: p.discount ?? '',
        generatedCaption: p.generatedCaption || '',
        photocardUrl: p.photocardUrl || '',
        facebookPostId: p.facebookPostId,
        facebookPageId: p.facebookPageId || '',
        facebookPageName: p.facebookPageName || '',
        publishedAt: postDate(p),
        daysAgo: Math.floor(age),
        stats: s,
        percentOfUsual: Math.round(ratio * 100),
        weakMetrics: weak
      });
    }
    low.sort((a, b) => a.percentOfUsual - b.percentOfUsual || new Date(b.publishedAt) - new Date(a.publishedAt));
    return { posts: low.slice(0, limit), total: low.length, baseline, reason: null };
  }

  async _ownedPost(user, postId) {
    if (!mongoose.Types.ObjectId.isValid(postId)) return null;
    return Post.findOne({ _id: postId, ...ownerFilter(user) });
  }

  async dismiss(user, postId) {
    const post = await this._ownedPost(user, postId);
    if (!post) return null;
    post.repostDismissedAt = new Date();
    await post.save();
    return { _id: post._id, repostDismissedAt: post.repostDismissedAt };
  }

  async markReposted(user, postId) {
    const post = await this._ownedPost(user, postId);
    if (!post) return null;
    post.lastRepostedAt = new Date();
    await post.save();
    return { _id: post._id, lastRepostedAt: post.lastRepostedAt };
  }
}

module.exports = new RepostService();
