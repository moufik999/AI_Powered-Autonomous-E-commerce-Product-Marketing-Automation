/**
 * OmniMarket AI - Multi-Tenant Publish Service
 * Publishes a generated caption/photocard to the *requesting user's* selected
 * Facebook Page and records the result against that user only.
 */

const mongoose = require('mongoose');
const facebookService = require('./facebookService');
const facebookPageService = require('./facebookPageService');
const connectionHealthService = require('./connectionHealthService');
const MarketingContent = require('../models/MarketingContent');
const Post = require('../models/Post');
const logger = require('../utils/logger');

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

class PublishService {
  /**
   * @param {Object} user - authenticated user (req.user)
   * @param {Object} params
   * @param {string} params.caption
   * @param {string} [params.imageUrl] - http(s) URL or data:image URL
   * @param {string} [params.platform]
   * @param {string} [params.pageId] - optional override; must be one of the user's pages
   */
  async publishForUser(user, { caption, imageUrl = null, extraImageUrls = [], platform = 'Facebook', pageId = null }) {
    if (!user?._id) {
      const error = new Error('Authentication required to publish.');
      error.statusCode = 401;
      throw error;
    }

    let target = null;
    let result;
    try {
      target = await facebookPageService.getPublishTarget(user._id, pageId);
      result = await facebookService.publishPost({
        caption,
        imageUrl,
        extraImageUrls,
        pageId: target.pageId,
        pageAccessToken: target.pageAccessToken,
        pageName: target.pageName
      });
    } catch (err) {
      await connectionHealthService.recordFailure(user._id, {
        action: `Publish post "${String(caption || '').trim().slice(0, 40)}"`,
        pageId: target?.pageId || pageId,
        pageName: target?.pageName || '',
        err
      });
      throw err;
    }

    if (mongoose.connection.readyState === 1 && result.postId) {
      await this.recordPublication(user, { caption, imageUrl, platform, result, target }).catch((err) =>
        logger.debug('Could not persist published record:', err.message)
      );
    }

    return { ...result, pageId: target.pageId, pageName: target.pageName };
  }

  async recordPublication(user, { caption, imageUrl, platform, result, target }) {
    await MarketingContent.create({
      user: user._id,
      caption,
      imageUrl: imageUrl && !imageUrl.startsWith('data:image') ? imageUrl : null,
      platform,
      status: 'published',
      facebookPostId: result.postId,
      facebookPageId: target.pageId,
      facebookPageName: target.pageName,
      publishedAt: new Date()
    });

    // Link the matching saved Post record, scoped to this user only
    const ownerFilter = { $or: [{ userId: user._id.toString() }, { userEmail: user.email }] };
    const update = { $set: { facebookPostId: result.postId, facebookPageId: target.pageId } };

    if (imageUrl && !imageUrl.startsWith('data:image')) {
      const linked = await Post.findOneAndUpdate(
        { ...ownerFilter, photocardUrl: imageUrl },
        update,
        { sort: { createdAt: -1 }, new: true }
      );
      if (linked) return;
    }

    const firstLine = (caption || '').split('\n').map((l) => l.trim()).find(Boolean) || '';
    if (firstLine) {
      await Post.findOneAndUpdate(
        {
          $and: [
            ownerFilter,
            { facebookPostId: { $in: ['', null] } },
            {
              $or: [
                { generatedCaption: { $regex: new RegExp(escapeRegex(firstLine.substring(0, 30)), 'i') } },
                { createdAt: { $gte: new Date(Date.now() - 300000) } }
              ]
            }
          ]
        },
        update,
        { sort: { createdAt: -1 } }
      );
    }
  }
}

module.exports = new PublishService();
