/**
 * OmniMarket AI - Facebook Page Service (Multi-Tenant)
 * Graph API helpers for the Facebook Login flow and per-user Page management:
 *  - exchange OAuth code -> short-lived -> long-lived User Access Token
 *  - fetch profile (/me) and managed Pages (/me/accounts)
 *  - persist encrypted User/Page Access Tokens on the User document
 *  - select the Page that automated posts are published to
 *  - resolve the publish target (pageId + decrypted Page Access Token) for a user
 */

const crypto = require('crypto');
const axios = require('axios');
const User = require('../models/User');
const facebookConfig = require('../config/facebook');
const { encrypt, decrypt } = require('../utils/tokenCrypto');
const logger = require('../utils/logger');

const httpError = (message, statusCode, code) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (code) error.code = code;
  return error;
};

const getAppCredentials = () => {
  const appId = (process.env.FB_APP_ID || '').trim();
  const appSecret = (process.env.FB_APP_SECRET || '').trim();
  if (!appId || !appSecret) {
    throw httpError(
      'Facebook Login is not configured on the server. Set FB_APP_ID and FB_APP_SECRET in backend/.env.',
      503,
      'FB_APP_NOT_CONFIGURED'
    );
  }
  return { appId, appSecret };
};

const graphUrl = (path) =>
  `${facebookConfig.getBaseUrl()}/${facebookConfig.getGraphApiVersion()}/${path.replace(/^\/+/, '')}`;

/**
 * appsecret_proof = HMAC-SHA256(access_token, app_secret).
 * Required when "Require App Secret" is enabled in the Meta app settings; harmless otherwise.
 */
const appSecretProof = (accessToken) => {
  const appSecret = (process.env.FB_APP_SECRET || '').trim();
  if (!appSecret || !accessToken) return undefined;
  return crypto.createHmac('sha256', appSecret).update(accessToken).digest('hex');
};

const graphGet = async (path, accessToken, params = {}) => {
  try {
    const { data } = await axios.get(graphUrl(path), {
      params: {
        ...params,
        access_token: accessToken,
        appsecret_proof: appSecretProof(accessToken)
      },
      timeout: 15000
    });
    return data;
  } catch (err) {
    const fbError = err.response?.data?.error;
    const error = httpError(
      logger.mask(fbError?.message || err.message || 'Facebook Graph API request failed.'),
      err.response?.status === 400 || fbError?.code === 190 ? 401 : 502,
      fbError?.code === 190 ? 'FB_TOKEN_EXPIRED' : 'FB_GRAPH_ERROR'
    );
    error.fbError = fbError;
    throw error;
  }
};

const graphPost = async (path, accessToken, body = {}) => {
  try {
    const { data } = await axios.post(graphUrl(path), body, {
      params: { access_token: accessToken, appsecret_proof: appSecretProof(accessToken) },
      timeout: 15000
    });
    return data;
  } catch (err) {
    const fbError = err.response?.data?.error;
    const error = httpError(
      logger.mask(fbError?.message || err.message || 'Facebook Graph API request failed.'),
      fbError?.code === 190 ? 401 : 502,
      fbError?.code === 190 ? 'FB_TOKEN_EXPIRED' : 'FB_GRAPH_ERROR'
    );
    error.fbError = fbError;
    throw error;
  }
};

// Webhook fields each connected Page is subscribed to
const WEBHOOK_FIELDS = ['feed', 'messages', 'messaging_postbacks'];
const GET_STARTED_PAYLOAD = 'GET_STARTED';

class FacebookPageService {
  /**
   * Exchange the OAuth authorization code for a long-lived (~60 day) User Access Token.
   * Page Access Tokens obtained with a long-lived user token do not expire.
   */
  async exchangeCodeForUserToken({ code, redirectUri }) {
    const { appId, appSecret } = getAppCredentials();

    let shortLived;
    try {
      const { data } = await axios.get(graphUrl('oauth/access_token'), {
        params: { client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code },
        timeout: 15000
      });
      shortLived = data;
    } catch (err) {
      const msg = err.response?.data?.error?.message || err.message;
      throw httpError(`Facebook code exchange failed: ${logger.mask(msg)}`, 401, 'FB_CODE_EXCHANGE_FAILED');
    }

    if (!shortLived?.access_token) {
      throw httpError('Failed to obtain Facebook access token.', 401, 'FB_CODE_EXCHANGE_FAILED');
    }

    try {
      const { data } = await axios.get(graphUrl('oauth/access_token'), {
        params: {
          grant_type: 'fb_exchange_token',
          client_id: appId,
          client_secret: appSecret,
          fb_exchange_token: shortLived.access_token
        },
        timeout: 15000
      });
      if (data?.access_token) {
        return {
          accessToken: data.access_token,
          expiresAt: data.expires_in ? new Date(Date.now() + data.expires_in * 1000) : null
        };
      }
    } catch (err) {
      logger.warn(`Long-lived token exchange failed, using short-lived token: ${logger.mask(err.message)}`);
    }

    return {
      accessToken: shortLived.access_token,
      expiresAt: shortLived.expires_in ? new Date(Date.now() + shortLived.expires_in * 1000) : null
    };
  }

  async fetchProfile(userAccessToken) {
    const profile = await graphGet('me', userAccessToken, { fields: 'id,name,email,picture.width(256).height(256)' });
    if (!profile?.id) {
      throw httpError('Failed to fetch Facebook user profile.', 401, 'FB_PROFILE_FAILED');
    }
    return {
      id: profile.id,
      name: profile.name || '',
      email: profile.email || '',
      avatar: profile.picture?.data?.url || ''
    };
  }

  async fetchGrantedScopes(userAccessToken) {
    try {
      const data = await graphGet('me/permissions', userAccessToken);
      return (data?.data || []).filter((p) => p.status === 'granted').map((p) => p.permission);
    } catch {
      return [];
    }
  }

  /**
   * Fetch every Page the user manages via /me/accounts (follows pagination).
   * Returned access tokens are plaintext; callers must encrypt before saving.
   */
  async fetchManagedPages(userAccessToken) {
    const pages = [];
    let after = null;
    for (let i = 0; i < 10; i += 1) {
      const data = await graphGet('me/accounts', userAccessToken, {
        fields: 'id,name,category,access_token,tasks,picture{url}',
        limit: 100,
        ...(after ? { after } : {})
      });
      (data?.data || []).forEach((p) => {
        pages.push({
          pageId: p.id,
          name: p.name || '',
          category: p.category || '',
          picture: p.picture?.data?.url || '',
          accessToken: p.access_token || '',
          tasks: Array.isArray(p.tasks) ? p.tasks : []
        });
      });
      after = data?.paging?.next ? data?.paging?.cursors?.after : null;
      if (!after) break;
    }
    return pages;
  }

  /**
   * Apply freshly fetched pages to a user document (encrypting tokens) and keep the
   * selection valid. Does not save.
   */
  applyPages(user, pages) {
    const previous = new Map((user.facebookPages || []).map((p) => [p.pageId, p]));
    user.facebookPages = pages.map((p) => ({
      webhookSubscribed: Boolean(previous.get(p.pageId)?.webhookSubscribed),
      webhookError: previous.get(p.pageId)?.webhookError || '',
      pageId: p.pageId,
      name: p.name,
      category: p.category,
      picture: p.picture,
      tasks: p.tasks,
      accessToken: encrypt(p.accessToken)
    }));

    const stillExists = pages.some((p) => p.pageId === user.selectedFacebookPageId);
    if (!stillExists) {
      // Auto-select only when there is exactly one page; otherwise the user chooses in the dashboard
      user.selectedFacebookPageId = pages.length === 1 ? pages[0].pageId : null;
    }
  }

  /**
   * Subscribe one Page to this app's webhooks (POST /{page-id}/subscribed_apps) and
   * set the Messenger "Get Started" button so new visitors trigger the welcome message.
   * Needs pages_manage_metadata (+ pages_messaging for the Get Started button).
   */
  async subscribePage(pageId, pageAccessToken) {
    await graphPost(`${pageId}/subscribed_apps`, pageAccessToken, {
      subscribed_fields: WEBHOOK_FIELDS.join(',')
    });
    try {
      await graphPost('me/messenger_profile', pageAccessToken, {
        get_started: { payload: GET_STARTED_PAYLOAD }
      });
    } catch (err) {
      // Not fatal: comment automation still works without Messenger profile access
      logger.warn(`Could not set Get Started button for Page ${pageId}: ${err.message}`);
    }
  }

  /**
   * Subscribe all (or one) of a user's Pages to webhooks, record the result on each page,
   * and make sure each Page has an automation rule owned by this user.
   */
  async subscribeUserPages(userId, onlyPageId = null) {
    const user = await User.findById(userId).select('+facebookPages.accessToken');
    if (!user) throw httpError('User not found.', 404, 'USER_NOT_FOUND');

    const AutoReplyRule = require('../models/AutoReplyRule');
    const targets = (user.facebookPages || []).filter((p) => !onlyPageId || p.pageId === String(onlyPageId));

    await Promise.all(
      targets.map(async (page) => {
        const token = decrypt(page.accessToken);
        try {
          if (!token) throw new Error('Missing Page access token. Please reconnect Facebook.');
          await this.subscribePage(page.pageId, token);
          page.webhookSubscribed = true;
          page.webhookError = '';
        } catch (err) {
          page.webhookSubscribed = false;
          page.webhookError = err.message;
          logger.warn(`Webhook subscription failed for Page ${page.pageId}: ${err.message}`);
        }
        // Ensure a rule exists and is owned by the user who currently manages this Page
        await AutoReplyRule.updateOne(
          { pageId: page.pageId },
          { $set: { user: user._id } },
          { upsert: true }
        ).catch((err) => logger.debug(`AutoReplyRule upsert failed: ${err.message}`));
      })
    );

    await user.save();
    return this.getPagesForUser(user._id);
  }

  /**
   * Re-fetch the user's pages using the stored (encrypted) User Access Token.
   */
  async syncPagesForUser(userId) {
    const user = await User.findById(userId).select('+facebookUserAccessToken +facebookPages.accessToken');
    if (!user) throw httpError('User not found.', 404, 'USER_NOT_FOUND');

    const userToken = decrypt(user.facebookUserAccessToken);
    if (!user.facebookId || !userToken) {
      throw httpError('Facebook is not connected for this account. Please continue with Facebook first.', 400, 'FB_NOT_CONNECTED');
    }

    const pages = await this.fetchManagedPages(userToken);
    this.applyPages(user, pages);
    await user.save();
    return this.subscribeUserPages(user._id);
  }

  async getPagesForUser(userId) {
    const user = await User.findById(userId);
    if (!user) throw httpError('User not found.', 404, 'USER_NOT_FOUND');
    const expiresAt = user.facebookTokenExpiresAt || null;
    return {
      connected: Boolean(user.facebookId),
      selectedPageId: user.selectedFacebookPageId || null,
      tokenExpiresAt: expiresAt,
      // Long-lived user tokens last ~60 days; ask the user to reconnect when it has expired
      needsReconnect: Boolean(user.facebookId && expiresAt && new Date(expiresAt) < new Date()),
      pages: user.getPublicFacebookPages()
    };
  }

  async selectPage(userId, pageId) {
    if (!pageId) throw httpError('pageId is required.', 400, 'MISSING_PAGE_ID');
    const user = await User.findById(userId);
    if (!user) throw httpError('User not found.', 404, 'USER_NOT_FOUND');

    const page = (user.facebookPages || []).find((p) => p.pageId === String(pageId));
    if (!page) {
      throw httpError('This Page is not connected to your Facebook account. Refresh your pages and try again.', 404, 'FB_PAGE_NOT_FOUND');
    }

    user.selectedFacebookPageId = page.pageId;
    await user.save();
    logger.info(`✓ User ${user._id} selected Facebook Page ${page.pageId}`);
    return this.getPagesForUser(user._id);
  }

  async disconnect(userId) {
    const user = await User.findById(userId).select('+password');
    if (!user) throw httpError('User not found.', 404, 'USER_NOT_FOUND');
    if (!user.password) {
      // Facebook-only accounts keep their facebookId (it is their login) but lose tokens & pages
      user.facebookUserAccessToken = undefined;
    } else {
      user.facebookId = undefined;
      user.facebookUserAccessToken = undefined;
    }
    user.facebookPages = [];
    user.selectedFacebookPageId = null;
    user.facebookTokenExpiresAt = null;
    await user.save();
    return this.getPagesForUser(user._id);
  }

  /**
   * Resolve where (and with which token) to publish for a given user.
   * @param {string} userId
   * @param {string} [pageId] - optional explicit page; must belong to the user
   * @returns {Promise<{pageId: string, pageName: string, pageAccessToken: string}>}
   */
  async getPublishTarget(userId, pageId = null) {
    const user = await User.findById(userId).select('+facebookPages.accessToken');
    if (!user) throw httpError('User not found.', 404, 'USER_NOT_FOUND');

    const targetId = pageId ? String(pageId) : user.selectedFacebookPageId;
    if (!targetId) {
      throw httpError(
        (user.facebookPages || []).length
          ? 'Please select a Facebook Page in your dashboard before publishing.'
          : 'No Facebook Page connected. Continue with Facebook and grant Page access to publish.',
        400,
        'FB_PAGE_NOT_SELECTED'
      );
    }

    const page = (user.facebookPages || []).find((p) => p.pageId === targetId);
    if (!page) {
      throw httpError('The selected Facebook Page is no longer connected to your account.', 404, 'FB_PAGE_NOT_FOUND');
    }

    const pageAccessToken = decrypt(page.accessToken);
    if (!pageAccessToken) {
      throw httpError('Page access token is missing or invalid. Please reconnect Facebook.', 401, 'FB_TOKEN_EXPIRED');
    }

    return { pageId: page.pageId, pageName: page.name || '', pageAccessToken };
  }

  /**
   * Find a stored Page Access Token for a page id (used by webhook auto-replies,
   * where events are addressed by page id rather than by user).
   */
  async findPageAccessTokenByPageId(pageId) {
    const owner = await this.findPageOwner(pageId);
    return owner ? owner.pageAccessToken : null;
  }

  /**
   * Find the user who connected a Page (most recently updated wins if several did)
   * and that Page's decrypted access token.
   */
  async findPageOwner(pageId) {
    if (!pageId) return null;
    const user = await User.findOne({ 'facebookPages.pageId': String(pageId) })
      .sort({ updatedAt: -1 })
      .select('+facebookPages.accessToken');
    if (!user) return null;
    const page = user.facebookPages.find((p) => p.pageId === String(pageId));
    const pageAccessToken = page ? decrypt(page.accessToken) : '';
    if (!pageAccessToken) return null;
    return { user, page, pageAccessToken };
  }

  /**
   * Check that a Page belongs to the user (used by the automation settings API).
   */
  async assertUserOwnsPage(userId, pageId) {
    const user = await User.findById(userId);
    const page = (user?.facebookPages || []).find((p) => p.pageId === String(pageId));
    if (!page) {
      throw httpError('This Page is not connected to your account.', 404, 'FB_PAGE_NOT_FOUND');
    }
    return page;
  }
}

const service = new FacebookPageService();
service.appSecretProof = appSecretProof;
service.graphPost = graphPost;
service.GET_STARTED_PAYLOAD = GET_STARTED_PAYLOAD;
module.exports = service;
