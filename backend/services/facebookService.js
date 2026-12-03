/**
 * OmniMarket AI - Facebook Service
 * Encapsulates Meta Graph API business logic for Page Publishing and verification.
 * Automatically resolves Page Access Token from User Access Token if needed.
 * Follows security best practices: NEVER leaks tokens in logs or responses.
 */

const axios = require('axios');
const facebookConfig = require('../config/facebook');
const logger = require('../utils/logger');

// Lazy require to avoid a circular import (facebookPageService -> models -> ...)
const getPageService = () => require('./facebookPageService');

// Facebook allows many photos per post; keep carousels to a sensible size
const MAX_POST_PHOTOS = 10;

/**
 * Legacy single-page mode (FB_PAGE_ID + FB_PAGE_ACCESS_TOKEN from .env).
 * Disabled by default so every user's posts go to their own selected Page.
 */
const isGlobalPageFallbackEnabled = () =>
  String(process.env.ALLOW_GLOBAL_PAGE_FALLBACK || '').toLowerCase() === 'true';

class FacebookService {
  constructor() {
    this._cachedPageToken = null;
    this._cachedForPageId = null;
    this._cachedSourceToken = null;
  }

  /**
   * Resolves the actual Page Access Token.
   * If the configured token is a User Access Token, Meta Graph API provides
   * the Page Access Token via GET /{pageId}?fields=access_token.
   */
  async getEffectivePageAccessToken(targetPageId, configuredToken) {
    const cleanToken = (configuredToken || '').trim().replace(/^["']|["']$/g, '');
    const cleanId = (targetPageId || '').toString().trim().replace(/[^0-9]/g, '');

    if (
      this._cachedPageToken &&
      this._cachedForPageId === cleanId &&
      this._cachedSourceToken === cleanToken
    ) {
      return this._cachedPageToken;
    }

    try {
      const pageInfoUrl = `${facebookConfig.getBaseUrl()}/${facebookConfig.getGraphApiVersion()}/${cleanId}?fields=id,name,access_token&access_token=${encodeURIComponent(cleanToken)}`;
      const res = await fetch(pageInfoUrl);
      const data = await res.json();

      if (data && data.access_token) {
        logger.info(`✓ Successfully resolved Page Access Token for Page: "${data.name || cleanId}"`);
        this._cachedPageToken = data.access_token.trim();
        this._cachedForPageId = cleanId;
        this._cachedSourceToken = cleanToken;
        return this._cachedPageToken;
      }
    } catch (err) {
      logger.debug('Could not auto-resolve nested Page token, will attempt using configured token directly:', err.message);
    }

    return cleanToken;
  }

  /**
   * Token for webhook auto-replies: the connected user's Page token for this page,
   * falling back to the legacy .env token.
   */
  async resolveReplyToken(pageId) {
    try {
      const token = await getPageService().findPageAccessTokenByPageId(pageId);
      if (token) return token;
    } catch (err) {
      logger.debug(`Per-page token lookup failed: ${err.message}`);
    }
    const configured = facebookConfig.getAccessToken();
    if (!configured) return null;
    return this.getEffectivePageAccessToken(pageId, configured);
  }

  /**
   * Publish a text post or photo post to the configured Facebook Page
   * @param {Object} params
   * @param {string} params.caption - The marketing post text
   * @param {string} [params.imageUrl] - Optional image URL to publish
   * @param {string} [params.pageId] - Optional custom page ID (defaults to config)
   * @returns {Promise<{success: boolean, postId: string, message: string, platform: string, data: any}>}
   */
  /**
   * Upload one photo to the Page without publishing it, so it can be attached to a multi-photo post.
   * @returns {Promise<string>} the photo id (media_fbid)
   */
  async _uploadUnpublishedPhoto({ pageId, token, proof, image, temporary = false }) {
    const photosUrl = facebookConfig.getPhotosUrl(pageId);
    const clean = String(image || '').trim();
    let res;
    if (clean.startsWith('data:image')) {
      const matches = clean.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
      if (!matches) throw new Error('One of the carousel photos could not be read.');
      const formData = new FormData();
      formData.append('source', new Blob([Buffer.from(matches[2], 'base64')], { type: matches[1] || 'image/png' }), 'photo.png');
      formData.append('published', 'false');
      if (temporary) formData.append('temporary', 'true');
      formData.append('access_token', token);
      if (proof) formData.append('appsecret_proof', proof);
      res = await fetch(photosUrl, { method: 'POST', body: formData });
    } else {
      res = await fetch(photosUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: clean,
          published: false,
          ...(temporary ? { temporary: true } : {}),
          access_token: token,
          ...(proof ? { appsecret_proof: proof } : {})
        })
      });
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error || !data.id) {
      const err = new Error(data.error?.message || `Facebook photo upload failed (Status ${res.status})`);
      err.fbError = data.error;
      err.statusCode = res.status;
      throw err;
    }
    return String(data.id);
  }

  /**
   * Multi-photo (carousel style) post: upload each photo unpublished, then one feed post with all of them.
   */
  async _publishMultiPhoto({ pageId, token, proof, caption, images, scheduledAt = null }) {
    const isScheduled = Boolean(scheduledAt);
    const mediaIds = [];
    for (const image of images) {
      mediaIds.push(await this._uploadUnpublishedPhoto({ pageId, token, proof, image, temporary: isScheduled }));
    }
    const res = await fetch(facebookConfig.getFeedUrl(pageId), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: caption.trim(),
        attached_media: mediaIds.map((id) => ({ media_fbid: id })),
        ...(isScheduled
          ? { published: false, scheduled_publish_time: Math.floor(new Date(scheduledAt).getTime() / 1000) }
          : {}),
        access_token: token,
        ...(proof ? { appsecret_proof: proof } : {})
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      const err = new Error(data.error?.message || `Facebook multi-photo post failed (Status ${res.status})`);
      err.fbError = data.error;
      err.statusCode = res.status;
      throw err;
    }
    return data;
  }

  _collectImages(imageUrl, extraImageUrls) {
    const list = [imageUrl, ...(Array.isArray(extraImageUrls) ? extraImageUrls : [])]
      .map((u) => (typeof u === 'string' ? u.trim() : ''))
      .filter((u) => /^https?:\/\//i.test(u) || u.startsWith('data:image'));
    return [...new Set(list)].slice(0, MAX_POST_PHOTOS);
  }

  async publishPost({ caption, imageUrl = null, extraImageUrls = [], pageId = null, pageAccessToken = null, pageName = '' }) {
    const usingUserPage = Boolean(pageAccessToken && pageId);

    if (!usingUserPage && (!isGlobalPageFallbackEnabled() || !facebookConfig.isFacebookConfigured())) {
      const error = new Error('No Facebook Page selected. Continue with Facebook and select a Page in your dashboard.');
      error.statusCode = 400;
      error.code = 'FB_PAGE_NOT_SELECTED';
      throw error;
    }

    if (!caption || !caption.trim()) {
      const error = new Error('Post caption content is required.');
      error.statusCode = 400;
      error.code = 'FB_EMPTY_CAPTION';
      throw error;
    }

    const targetPageId = usingUserPage ? String(pageId) : facebookConfig.getPageId();

    // Per-user Page Access Token (multi-tenant) or legacy .env token
    const effectiveToken = usingUserPage
      ? pageAccessToken
      : await this.getEffectivePageAccessToken(targetPageId, facebookConfig.getAccessToken());
    const proof = getPageService().appSecretProof(effectiveToken);

    try {
      let response;
      const images = this._collectImages(imageUrl, extraImageUrls);

      if (images.length > 1) {
        logger.info(`Publishing ${images.length}-photo post to Facebook Page: ${targetPageId}`);
        const data = await this._publishMultiPhoto({
          pageId: targetPageId,
          token: effectiveToken.trim(),
          proof,
          caption,
          images
        });
        response = { data };
      } else if (images.length === 1) {
        imageUrl = images[0];
      }

      if (!response && imageUrl && typeof imageUrl === 'string') {
        const cleanImageUrl = imageUrl.trim();
        const photosUrl = facebookConfig.getPhotosUrl(targetPageId);

        if (cleanImageUrl.startsWith('data:image')) {
          // 1. Publish Canvas Photocard (Data URL) via Multipart FormData
          logger.info(`Publishing Canvas Photocard to Facebook Page Photos: ${targetPageId}`);
          const matches = cleanImageUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
          if (matches && matches.length === 3) {
            const mimeType = matches[1] || 'image/png';
            const buffer = Buffer.from(matches[2], 'base64');
            const blob = new Blob([buffer], { type: mimeType });
            const formData = new FormData();
            formData.append('source', blob, 'photocard.png');
            formData.append('caption', caption.trim());
            formData.append('access_token', effectiveToken.trim());
            if (proof) formData.append('appsecret_proof', proof);

            const res = await fetch(photosUrl, {
              method: 'POST',
              body: formData
            });
            const data = await res.json();
            if (!res.ok || data.error) {
              const err = new Error(data.error?.message || `Facebook Photo Upload failed (Status ${res.status})`);
              err.fbError = data.error;
              err.statusCode = res.status;
              throw err;
            }
            response = { data };
          }
        } else if (cleanImageUrl.startsWith('http://') || cleanImageUrl.startsWith('https://')) {
          // 2. Publish Image Post via remote URL (e.g. Cloudinary CDN)
          logger.info(`Publishing Photo post (URL) to Facebook Page Photos: ${targetPageId}`);
          const res = await fetch(photosUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: cleanImageUrl,
              caption: caption.trim(),
              access_token: effectiveToken.trim(),
              ...(proof ? { appsecret_proof: proof } : {})
            })
          });
          const data = await res.json();
          if (!res.ok || data.error) {
            const err = new Error(data.error?.message || `Facebook Photo URL Publish failed (Status ${res.status})`);
            err.fbError = data.error;
            err.statusCode = res.status;
            throw err;
          }
          response = { data };
        }
      }

      if (!response) {
        // 3. Publish Text Post to Page Feed endpoint
        logger.info(`Publishing Text post to Facebook Page: ${targetPageId}`);
        const feedUrl = facebookConfig.getFeedUrl(targetPageId);
        const res = await fetch(feedUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: caption.trim(),
            access_token: effectiveToken.trim(),
            ...(proof ? { appsecret_proof: proof } : {})
          })
        });
        const data = await res.json();
        if (!res.ok || data.error) {
          const err = new Error(data.error?.message || `Facebook Feed Publish failed (Status ${res.status})`);
          err.fbError = data.error;
          err.statusCode = res.status;
          throw err;
        }
        response = { data };
      }

      const postId = response.data.post_id || response.data.id;
      logger.info(`Successfully published post to Facebook Page (Post ID: ${postId})`);

      return {
        success: true,
        postId,
        message: `Successfully published to ${pageName || 'your Facebook Page'}! 🚀`,
        platform: 'Facebook',
        data: {
          id: postId,
          post_id: response.data.post_id || response.data.id,
          pageId: targetPageId,
          pageName: pageName || '',
          publishedAt: new Date()
        }
      };
    } catch (err) {
      // Invalidate cache if token failed
      this._cachedPageToken = null;

      // Handle and sanitize Facebook API errors without leaking access token
      const fbError = err.fbError || err.response?.data?.error;
      const rawMessage = fbError?.message || err.message || 'Unknown Facebook API error';
      const cleanMessage = logger.mask(rawMessage);
      const errorCode = fbError?.code;
      const errorSubcode = fbError?.error_subcode;

      logger.error(`Facebook Publish Error [Code: ${errorCode || 'N/A'}, Subcode: ${errorSubcode || 'N/A'}]: ${cleanMessage}`);

      const error = new Error();

      if (errorCode === 190) {
        error.message = 'The Facebook Page Access Token has expired or is invalid. Please continue with Facebook again to reconnect your Page.';
        error.code = 'FB_TOKEN_EXPIRED';
        error.statusCode = 401;
      } else if (errorCode === 200 || errorCode === 10) {
        error.message = 'Permission denied by Meta Facebook Graph API. Please ensure the token has pages_manage_posts and pages_read_engagement permissions.';
        error.code = 'FB_PERMISSION_DENIED';
        error.statusCode = 403;
      } else if (errorCode === 368) {
        error.message = 'The Facebook Page is temporarily blocked or restricted by Meta policies.';
        error.code = 'FB_POLICY_RESTRICTION';
        error.statusCode = 429;
      } else {
        error.message = `Facebook Publishing failed: ${cleanMessage}`;
        error.code = 'FB_PUBLISH_FAILED';
        error.statusCode = err.response?.status || 500;
      }

      throw error;
    }
  }

  /**
   * Hand a post to Facebook's own scheduler (published=false + scheduled_publish_time).
   * Facebook publishes it at that time even if our backend is asleep (Vercel).
   * Only http(s) image URLs or text posts; Facebook accepts 10 minutes to 30 days ahead.
   * @returns {Promise<{objectId: string, postId: string}>}
   */
  async schedulePostOnFacebook({ caption, imageUrl = null, extraImageUrls = [], pageId, pageAccessToken, scheduledAt }) {
    const when = Math.floor(new Date(scheduledAt).getTime() / 1000);
    const proof = getPageService().appSecretProof(pageAccessToken);
    const images = this._collectImages(imageUrl, extraImageUrls);
    if (images.length > 1) {
      const data = await this._publishMultiPhoto({ pageId, token: pageAccessToken, proof, caption, images, scheduledAt });
      return { objectId: String(data.id || ''), postId: String(data.id || '') };
    }
    const isRemoteImage = typeof imageUrl === 'string' && /^https?:\/\//i.test(imageUrl.trim());
    const endpoint = isRemoteImage ? facebookConfig.getPhotosUrl(pageId) : facebookConfig.getFeedUrl(pageId);
    const body = {
      published: false,
      scheduled_publish_time: when,
      access_token: pageAccessToken,
      ...(proof ? { appsecret_proof: proof } : {}),
      ...(isRemoteImage
        ? { url: imageUrl.trim(), caption: caption.trim(), unpublished_content_type: 'SCHEDULED' }
        : { message: caption.trim() })
    };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      const err = new Error(logger.mask(data.error?.message || `Facebook scheduling failed (Status ${res.status})`));
      err.fbError = data.error;
      err.statusCode = res.status;
      throw err;
    }
    return { objectId: String(data.id || ''), postId: String(data.post_id || data.id || '') };
  }

  /**
   * Delete a Facebook object (used to cancel a natively scheduled post).
   */
  async deleteFacebookObject(objectId, pageAccessToken) {
    if (!objectId) return false;
    const proof = getPageService().appSecretProof(pageAccessToken);
    const url = `${facebookConfig.getBaseUrl()}/${facebookConfig.getGraphApiVersion()}/${encodeURIComponent(objectId)}`;
    const params = new URLSearchParams({ access_token: pageAccessToken, ...(proof ? { appsecret_proof: proof } : {}) });
    const res = await fetch(`${url}?${params.toString()}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      const err = new Error(logger.mask(data.error?.message || `Facebook delete failed (Status ${res.status})`));
      err.fbError = data.error;
      err.statusCode = res.status;
      throw err;
    }
    return true;
  }

  /**
   * Send an automated Messenger reply to a user PSID
   * @param {Object} params
   * @param {string} params.recipientId - Recipient Page-Scoped ID (PSID)
   * @param {string} params.messageText - The text response to deliver
   * @param {string} [params.pageId] - Optional page ID
   * @returns {Promise<{success: boolean, messageId?: string, error?: string, data?: any}>}
   */
  async sendMessengerReply({ recipientId, messageText, pageId = null }) {
    if (!recipientId || !messageText) {
      logger.warn('sendMessengerReply missing recipientId or messageText');
      return { success: false, error: 'Recipient ID and message text are required' };
    }

    const targetPageId = pageId || facebookConfig.getPageId();
    const effectiveToken = await this.resolveReplyToken(targetPageId);
    if (!effectiveToken) {
      return { success: false, error: `No access token available for Page ${targetPageId}` };
    }
    const messagesUrl = facebookConfig.getMessagesUrl(targetPageId);

    try {
      logger.info(`Sending automated Messenger reply to PSID: ${recipientId}`);
      const res = await fetch(`${messagesUrl}?access_token=${encodeURIComponent(effectiveToken)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipient: { id: recipientId },
          message: { text: messageText },
          messaging_type: 'RESPONSE'
        })
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        const rawMsg = data.error?.message || `Messenger reply failed (Status ${res.status})`;
        const cleanMsg = logger.mask(rawMsg);
        logger.error(`Messenger Reply API Error [Code: ${data.error?.code || res.status}]: ${cleanMsg}`);
        return { success: false, error: cleanMsg, data };
      }

      logger.info(`✓ Automated Messenger reply delivered successfully to PSID: ${recipientId}`);
      return {
        success: true,
        messageId: data.message_id || data.id,
        recipientId,
        data
      };
    } catch (err) {
      const cleanMsg = logger.mask(err.message);
      logger.error(`Messenger network dispatch error: ${cleanMsg}`);
      return { success: false, error: cleanMsg };
    }
  }

  /**
   * Send an automated comment reply to a Facebook Post Comment
   * @param {Object} params
   * @param {string} params.commentId - The Facebook comment ID to reply to
   * @param {string} params.messageText - The comment response text
   * @param {string} [params.pageId] - Optional page ID
   * @returns {Promise<{success: boolean, replyId?: string, error?: string, data?: any}>}
   */
  async sendCommentReply({ commentId, messageText, pageId = null }) {
    if (!commentId || !messageText) {
      logger.warn('sendCommentReply missing commentId or messageText');
      return { success: false, error: 'Comment ID and message text are required' };
    }

    const targetPageId = pageId || facebookConfig.getPageId();
    const effectiveToken = await this.resolveReplyToken(targetPageId);
    if (!effectiveToken) {
      return { success: false, error: `No access token available for Page ${targetPageId}` };
    }
    const commentReplyUrl = facebookConfig.getCommentReplyUrl(commentId);

    try {
      logger.info(`Posting automated comment reply to Comment ID: ${commentId}`);
      const res = await fetch(`${commentReplyUrl}?access_token=${encodeURIComponent(effectiveToken)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: messageText
        })
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        const rawMsg = data.error?.message || `Comment reply failed (Status ${res.status})`;
        const cleanMsg = logger.mask(rawMsg);
        logger.error(`Comment Reply API Error [Code: ${data.error?.code || res.status}]: ${cleanMsg}`);
        return { success: false, error: cleanMsg, data };
      }

      logger.info(`✓ Automated comment reply posted successfully to Comment ID: ${commentId}`);
      return {
        success: true,
        replyId: data.id || commentId,
        commentId,
        data
      };
    } catch (err) {
      const cleanMsg = logger.mask(err.message);
      logger.error(`Comment reply network dispatch error: ${cleanMsg}`);
      return { success: false, error: cleanMsg };
    }
  }

  /**
   * Retrieve page metadata and verify connectivity
   * @returns {Promise<{isConfigured: boolean, pageId: string, pageName?: string, apiVersion: string}>}
   */
  async getPageStatus() {
    const isConfigured = facebookConfig.isFacebookConfigured();
    const pageId = facebookConfig.getPageId();
    const apiVersion = facebookConfig.getGraphApiVersion();

    if (!isConfigured) {
      return {
        isConfigured: false,
        pageId,
        apiVersion,
        status: 'Unconfigured',
        message: 'Facebook Page credentials are not fully configured in environment.'
      };
    }

    try {
      const pageInfoUrl = facebookConfig.getPageInfoUrl(pageId);
      const configuredToken = facebookConfig.getAccessToken();
      const res = await fetch(`${pageInfoUrl}&access_token=${encodeURIComponent(configuredToken)}`);
      const data = await res.json();

      if (res.ok && data.id) {
        return {
          isConfigured: true,
          pageId,
          pageName: data.name || 'Amar bazar',
          category: data.category,
          apiVersion,
          status: 'Connected',
          message: 'Connected to Meta Facebook Graph API'
        };
      }
    } catch (err) {
      logger.warn(`Could not verify Facebook Page status: ${logger.mask(err.message)}`);
    }

    return {
      isConfigured: true,
      pageId,
      apiVersion,
      status: 'Connected (Fallback)',
      message: 'Page credentials configured.'
    };
  }
}

module.exports = new FacebookService();
