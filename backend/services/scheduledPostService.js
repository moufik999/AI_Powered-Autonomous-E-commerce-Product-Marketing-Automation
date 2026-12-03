/**
 * OmniMarket AI - Scheduled Post Service
 *
 * Stores scheduled posts in MongoDB (Post.status = 'scheduled') and publishes them
 * to the user's chosen Facebook Page when `scheduledAt` is reached.
 *
 * Two delivery paths, because the backend runs on Vercel (serverless, no always-on process):
 *  1. 'facebook' mode - when the time is 10 min to 29 days ahead and the photocard has a public URL,
 *     the post is handed to Facebook's own scheduler (scheduled_publish_time). Facebook publishes it
 *     on time even if our backend is asleep. We only flip the DB status afterwards.
 *  2. 'server' mode - everything else (too soon, data-URL images, or Facebook refused). These are
 *     published by processDuePosts(), which is run by:
 *       - Vercel Cron / any external cron hitting GET /api/cron/publish-scheduled (CRON_SECRET protected)
 *       - a setInterval worker every minute when the backend runs as a normal Node server (server.js)
 *       - a catch-up run whenever the user opens their Scheduled Posts list
 *
 * Page Access Tokens are not copied into the Post: they stay encrypted on the User and are decrypted
 * at publish time via facebookPageService.getPublishTarget(), which also checks the Page still belongs
 * to the user.
 */

const Post = require('../models/Post');
const User = require('../models/User');
const MarketingContent = require('../models/MarketingContent');
const facebookService = require('./facebookService');
const facebookPageService = require('./facebookPageService');
const connectionHealthService = require('./connectionHealthService');
const logger = require('../utils/logger');

// Extra photos for a multi-photo post (the photocard is always the first photo)
const cleanExtraImages = (list) =>
  (Array.isArray(list) ? list : [])
    .map((u) => (typeof u === 'string' ? u.trim() : ''))
    .filter((u) => /^https?:\/\//i.test(u))
    .slice(0, 9);

const MIN_LEAD_MS = 60 * 1000; // must be at least 1 minute in the future
const MAX_LEAD_MS = 180 * 24 * 60 * 60 * 1000; // 6 months
const FB_NATIVE_MIN_MS = 11 * 60 * 1000; // Facebook requires >= 10 min
const FB_NATIVE_MAX_MS = 29 * 24 * 60 * 60 * 1000; // Facebook allows <= 30 days
const MAX_ATTEMPTS = 3;
const STUCK_PUBLISHING_MS = 10 * 60 * 1000;

const httpError = (message, statusCode = 400, code = 'SCHEDULE_ERROR') => {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
};

const ownerFilter = (user) => ({ userId: user._id.toString() });

class ScheduledPostService {
  _parseWhen(scheduledAt) {
    const when = new Date(scheduledAt);
    if (!scheduledAt || Number.isNaN(when.getTime())) {
      throw httpError('Please choose a valid date and time for the scheduled post.', 400, 'INVALID_SCHEDULE_TIME');
    }
    const lead = when.getTime() - Date.now();
    if (lead < MIN_LEAD_MS) {
      throw httpError('Scheduled time must be at least 1 minute in the future.', 400, 'SCHEDULE_TIME_IN_PAST');
    }
    if (lead > MAX_LEAD_MS) {
      throw httpError('Posts can be scheduled at most 6 months ahead.', 400, 'SCHEDULE_TIME_TOO_FAR');
    }
    return when;
  }

  /**
   * Try Facebook's native scheduler; returns null (=> server mode) if not eligible or it fails.
   */
  async _tryNativeSchedule({ caption, imageUrl, extraImageUrls = [], target, when }) {
    const lead = when.getTime() - Date.now();
    const imageOk = [imageUrl, ...extraImageUrls].every((u) => !u || /^https?:\/\//i.test(u));
    if (lead < FB_NATIVE_MIN_MS || lead > FB_NATIVE_MAX_MS || !imageOk) return null;
    if (String(process.env.FB_NATIVE_SCHEDULING || 'true').toLowerCase() === 'false') return null;

    try {
      return await facebookService.schedulePostOnFacebook({
        caption,
        imageUrl,
        extraImageUrls,
        pageId: target.pageId,
        pageAccessToken: target.pageAccessToken,
        scheduledAt: when
      });
    } catch (err) {
      logger.warn(`[Scheduler] Facebook native scheduling unavailable, using server scheduler: ${err.message}`);
      return null;
    }
  }

  async _cancelNative(post, target) {
    if (post.scheduleMode !== 'facebook' || !post.facebookScheduledObjectId) return;
    try {
      await facebookService.deleteFacebookObject(post.facebookScheduledObjectId, target.pageAccessToken);
    } catch (err) {
      // If Facebook already removed it there's nothing to undo; anything else must stop the edit
      if (err.fbError?.code === 100) return;
      throw httpError(`Could not update the post on Facebook: ${err.message}`, 502, 'FB_SCHEDULE_UPDATE_FAILED');
    }
  }

  /**
   * Create a scheduled post for the user.
   */
  async schedule(user, payload) {
    const {
      caption,
      generatedCaption,
      photocardUrl = '',
      imageUrl = '',
      extraImageUrls = [],
      scheduledAt,
      pageId = null,
      productName = '',
      category = '',
      productDetails = '',
      price = '',
      discount = '',
      postId = null,
      metadata = {}
    } = payload;

    const text = String(caption || generatedCaption || '').trim();
    if (!text) throw httpError('A caption is required to schedule a post.', 400, 'MISSING_CAPTION');
    const when = this._parseWhen(scheduledAt);
    const image = String(photocardUrl || imageUrl || '').trim();

    // Validates the Page belongs to the user and the token is usable *now*
    const target = await facebookPageService.getPublishTarget(user._id, pageId);
    const extras = cleanExtraImages(extraImageUrls);
    const native = await this._tryNativeSchedule({ caption: text, imageUrl: image, extraImageUrls: extras, target, when });

    const fields = {
      userId: user._id.toString(),
      userEmail: user.email,
      productName: String(productName || '').trim() || text.split('\n')[0].slice(0, 80) || 'Scheduled post',
      category,
      productDetails,
      price,
      discount,
      generatedCaption: text,
      photocardUrl: image,
      extraImageUrls: extras,
      facebookPageId: target.pageId,
      facebookPageName: target.pageName,
      status: 'scheduled',
      scheduledAt: when,
      scheduleMode: native ? 'facebook' : 'server',
      facebookScheduledObjectId: native?.objectId || '',
      facebookPostId: native?.postId || '',
      publishAttempts: 0,
      publishError: '',
      metadata
    };

    // Re-use the draft Post that was auto-saved at generation time when the client passes it
    let post = null;
    if (postId && /^[0-9a-fA-F]{24}$/.test(String(postId))) {
      post = await Post.findOneAndUpdate(
        { _id: postId, ...ownerFilter(user), status: { $in: ['draft', null] } },
        { $set: fields },
        { new: true }
      );
    }
    // ...or the draft auto-saved for this exact photocard
    if (!post && image && !image.startsWith('data:image')) {
      post = await Post.findOneAndUpdate(
        { ...ownerFilter(user), photocardUrl: image, status: { $in: ['draft', null] }, facebookPostId: { $in: ['', null] } },
        { $set: fields },
        { new: true, sort: { createdAt: -1 } }
      );
    }
    if (!post) post = await Post.create(fields);

    logger.info(`[Scheduler] Post ${post._id} scheduled for ${when.toISOString()} (${post.scheduleMode} mode)`);
    return post;
  }

  async list(user, { includePast = true } = {}) {
    const statuses = includePast
      ? ['scheduled', 'publishing', 'published', 'failed', 'cancelled']
      : ['scheduled', 'publishing'];
    return Post.find({ ...ownerFilter(user), scheduledAt: { $ne: null }, status: { $in: statuses } })
      .sort({ scheduledAt: 1 })
      .limit(200)
      .lean();
  }

  async _getOwnedScheduled(user, id) {
    if (!/^[0-9a-fA-F]{24}$/.test(String(id))) throw httpError('Scheduled post not found.', 404, 'POST_NOT_FOUND');
    const post = await Post.findOne({ _id: id, ...ownerFilter(user) });
    if (!post) throw httpError('Scheduled post not found.', 404, 'POST_NOT_FOUND');
    if (post.status !== 'scheduled') {
      throw httpError(`This post is already ${post.status} and can no longer be changed.`, 409, 'POST_NOT_SCHEDULED');
    }
    if (post.scheduledAt && post.scheduledAt.getTime() <= Date.now() + 30 * 1000) {
      throw httpError('This post is being published right now and can no longer be changed.', 409, 'POST_DUE');
    }
    return post;
  }

  /**
   * Edit caption and/or time. A natively scheduled Facebook post is deleted and re-scheduled.
   */
  async update(user, id, { caption, scheduledAt }) {
    const post = await this._getOwnedScheduled(user, id);
    const nextCaption = caption !== undefined ? String(caption).trim() : post.generatedCaption;
    if (!nextCaption) throw httpError('Caption cannot be empty.', 400, 'MISSING_CAPTION');
    const nextWhen = scheduledAt !== undefined ? this._parseWhen(scheduledAt) : post.scheduledAt;

    const target = await facebookPageService.getPublishTarget(user._id, post.facebookPageId);
    await this._cancelNative(post, target);

    const native = await this._tryNativeSchedule({ caption: nextCaption, imageUrl: post.photocardUrl, extraImageUrls: post.extraImageUrls || [], target, when: nextWhen });

    post.generatedCaption = nextCaption;
    post.scheduledAt = nextWhen;
    post.scheduleMode = native ? 'facebook' : 'server';
    post.facebookScheduledObjectId = native?.objectId || '';
    post.facebookPostId = native?.postId || '';
    post.publishAttempts = 0;
    post.publishError = '';
    await post.save();
    return post;
  }

  async cancel(user, id) {
    const post = await this._getOwnedScheduled(user, id);
    if (post.scheduleMode === 'facebook') {
      const target = await facebookPageService.getPublishTarget(user._id, post.facebookPageId);
      await this._cancelNative(post, target);
    }
    post.status = 'cancelled';
    post.facebookPostId = '';
    post.facebookScheduledObjectId = '';
    await post.save();
    return post;
  }

  /**
   * Publish every post whose time has come. Safe to run concurrently (atomic claim per post).
   * @param {Object} [opts]
   * @param {string} [opts.userId] - only this user's posts (catch-up when they open the list)
   * @param {number} [opts.limit=10] - keep each run short for serverless time limits
   */
  async processDuePosts({ userId = null, limit = 10 } = {}) {
    const now = new Date();
    const scope = userId ? { userId: String(userId) } : {};
    const summary = { checked: 0, published: 0, confirmed: 0, failed: 0, retrying: 0 };

    // Posts stuck in 'publishing' (crashed mid-run) are marked failed rather than retried,
    // so a post that may already be live is never published twice.
    await Post.updateMany(
      { ...scope, status: 'publishing', updatedAt: { $lt: new Date(now.getTime() - STUCK_PUBLISHING_MS) } },
      { $set: { status: 'failed', publishError: 'Publishing was interrupted. Check your Page, then reschedule if it is missing.' } }
    );

    for (let i = 0; i < limit; i += 1) {
      const post = await Post.findOneAndUpdate(
        { ...scope, status: 'scheduled', scheduledAt: { $lte: now } },
        { $set: { status: 'publishing' }, $inc: { publishAttempts: 1 } },
        { sort: { scheduledAt: 1 }, new: true }
      );
      if (!post) break;
      summary.checked += 1;

      // Facebook already published it on schedule; just record that
      if (post.scheduleMode === 'facebook') {
        post.status = 'published';
        post.publishedAt = post.scheduledAt;
        post.publishError = '';
        await post.save();
        summary.confirmed += 1;
        continue;
      }

      try {
        await this._publishNow(post);
        summary.published += 1;
      } catch (err) {
        const permanent = ['FB_TOKEN_EXPIRED', 'FB_PAGE_NOT_FOUND', 'FB_PAGE_NOT_SELECTED', 'USER_NOT_FOUND', 'FB_PERMISSION_DENIED'].includes(err.code);
        const giveUp = permanent || post.publishAttempts >= MAX_ATTEMPTS;
        post.status = giveUp ? 'failed' : 'scheduled';
        post.publishError = logger.mask(err.message || 'Publishing failed');
        await post.save();
        await connectionHealthService.recordFailure(post.userId, {
          action: `Scheduled post "${String(post.generatedCaption || '').trim().slice(0, 40)}"${giveUp ? '' : ' (will retry)'}`,
          pageId: post.facebookPageId,
          pageName: post.facebookPageName || '',
          err
        });
        logger.warn(`[Scheduler] Post ${post._id} ${giveUp ? 'failed' : 'will retry'}: ${post.publishError}`);
        summary[giveUp ? 'failed' : 'retrying'] += 1;
        // A retry stays due; stop this run so it is retried on the next tick, not in a tight loop
        if (!giveUp) break;
      }
    }

    if (summary.checked) logger.info(`[Scheduler] Run finished: ${JSON.stringify(summary)}`);
    return summary;
  }

  async _publishNow(post) {
    const user = await User.findById(post.userId);
    if (!user) throw httpError('User not found.', 404, 'USER_NOT_FOUND');
    const target = await facebookPageService.getPublishTarget(user._id, post.facebookPageId);

    const result = await facebookService.publishPost({
      caption: post.generatedCaption,
      imageUrl: post.photocardUrl || null,
      extraImageUrls: post.extraImageUrls || [],
      pageId: target.pageId,
      pageAccessToken: target.pageAccessToken,
      pageName: target.pageName
    });

    post.status = 'published';
    post.publishedAt = new Date();
    post.facebookPostId = result.postId || '';
    post.facebookPageName = target.pageName;
    post.publishError = '';
    await post.save();

    await MarketingContent.create({
      user: user._id,
      caption: post.generatedCaption,
      imageUrl: post.photocardUrl && !post.photocardUrl.startsWith('data:image') ? post.photocardUrl : null,
      platform: 'Facebook',
      status: 'published',
      facebookPostId: result.postId,
      facebookPageId: target.pageId,
      facebookPageName: target.pageName,
      publishedAt: post.publishedAt
    }).catch((err) => logger.debug(`[Scheduler] MarketingContent record skipped: ${err.message}`));

    logger.info(`[Scheduler] Published scheduled post ${post._id} to Page ${target.pageId}`);
  }
}

module.exports = new ScheduledPostService();
