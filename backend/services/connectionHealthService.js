/**
 * OmniMarket AI - Facebook Connection Health
 * For one user, checks:
 *  - the long-lived User Access Token: valid?, expiry, days left (Graph /debug_token)
 *  - every connected Page token: still usable? (GET /{page-id} with the Page token)
 *  - granted vs. missing permissions (/me/permissions vs. the scopes the app asks for)
 *  - Meta rate-limit usage from the X-App-Usage and X-Business-Use-Case-Usage headers
 *  - recent failed Facebook calls (FacebookCallLog, last 7 days)
 *
 * Results are cached on the user for CACHE_MS so the sidebar reminder does not spend
 * Graph API calls on every page change. ?fresh=1 skips the cache.
 */

const axios = require('axios');
const mongoose = require('mongoose');
const User = require('../models/User');
const FacebookCallLog = require('../models/FacebookCallLog');
const facebookConfig = require('../config/facebook');
const facebookPageService = require('./facebookPageService');
const { decrypt } = require('../utils/tokenCrypto');
const logger = require('../utils/logger');

const DAY_MS = 24 * 60 * 60 * 1000;
const CACHE_MS = 10 * 60 * 1000;
const MAX_PAGES_CHECKED = 10;
const RATE_LIMIT_CODES = [4, 17, 32, 613, 80001, 80005];

const graphUrl = (path) =>
  `${facebookConfig.getBaseUrl()}/${facebookConfig.getGraphApiVersion()}/${String(path).replace(/^\/+/, '')}`;

/** GET a Graph path; never throws. Returns { data, headers, error }. */
const graphGet = async (path, token, params = {}, { proof = true } = {}) => {
  const sig = proof ? facebookPageService.appSecretProof(token) : undefined;
  try {
    const res = await axios.get(graphUrl(path), {
      params: { ...params, access_token: token, ...(sig ? { appsecret_proof: sig } : {}) },
      timeout: 10000
    });
    return { data: res.data, headers: res.headers || {}, error: null };
  } catch (err) {
    const fbError = err.response?.data?.error || { message: err.message };
    return { data: null, headers: err.response?.headers || {}, error: fbError };
  }
};

const parseJsonHeader = (headers, name) => {
  const raw = headers?.[name] || headers?.[name.toLowerCase()];
  if (!raw) return null;
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
};

const pct = (v) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));

const appUsageFrom = (headers) => {
  const u = parseJsonHeader(headers, 'x-app-usage');
  if (!u) return null;
  return { callCount: pct(u.call_count), totalTime: pct(u.total_time), totalCputime: pct(u.total_cputime) };
};

const pageUsageFrom = (headers, pageId) => {
  const buc = parseJsonHeader(headers, 'x-business-use-case-usage');
  const rows = buc?.[pageId];
  if (!Array.isArray(rows) || !rows.length) return null;
  const row = rows.find((r) => r.type === 'pages') || rows[0];
  return {
    callCount: pct(row.call_count),
    totalTime: pct(row.total_time),
    totalCputime: pct(row.total_cputime),
    minutesToRegain: Math.max(0, Number(row.estimated_time_to_regain_access) || 0)
  };
};

/** Plain-language reason a token stopped working. */
const tokenProblem = (fbError) => {
  const sub = fbError?.error_subcode || fbError?.subcode;
  if (sub === 463) return 'Your Facebook login has expired.';
  if (sub === 460) return 'Your Facebook password was changed, so the login stopped working.';
  if (sub === 458) return 'The app was removed from your Facebook account.';
  if (sub === 459 || sub === 464) return 'Facebook needs you to log in to facebook.com and confirm your account.';
  if (sub === 492) return 'You are no longer an admin of this Page.';
  return fbError?.message ? logger.mask(fbError.message) : 'Facebook did not accept the saved login.';
};

/** A short "what to do" line for a Graph error code. */
const fixFor = (code) => {
  if (code === 190 || code === 102) return 'Reconnect Facebook.';
  if (code === 10 || (code >= 200 && code < 300)) return 'Reconnect Facebook and allow the missing permission.';
  if (RATE_LIMIT_CODES.includes(code)) return 'Facebook API limit reached. It resets on its own, usually within an hour.';
  if (code === 368) return 'Facebook blocked this for a short time. Wait a while before posting again.';
  if (code === 100) return 'Check the post text or the image link.';
  if (code === 1 || code === 2) return 'A temporary Facebook problem. Try again in a few minutes.';
  return '';
};

const dbReady = () => mongoose.connection.readyState === 1;

class ConnectionHealthService {
  /**
   * Remember a failed Facebook call for the Recent problems list.
   * Best effort: never throws.
   */
  async recordFailure(userId, { action, pageId = '', pageName = '', err } = {}) {
    try {
      if (!userId || !err || !dbReady()) return;
      const appCode = String(err.code || '');
      if (!err.fbError && !appCode.startsWith('FB_')) return;
      if (appCode === 'FB_EMPTY_CAPTION') return;

      const code = Number(err.fbError?.code) || (appCode === 'FB_TOKEN_EXPIRED' ? 190 : null);
      const action_ = action || 'Facebook call';
      // The same problem repeating (dashboard reloads, scheduler retries) is listed once an hour
      const recent = await FacebookCallLog.exists({
        userId: String(userId),
        action: action_,
        code,
        at: { $gte: new Date(Date.now() - 60 * 60 * 1000) }
      });
      if (recent) return;
      await FacebookCallLog.create({
        userId: String(userId),
        pageId: pageId ? String(pageId) : '',
        pageName: pageName || '',
        action: action_,
        code,
        subcode: Number(err.fbError?.error_subcode) || null,
        message: logger.mask(err.fbError?.message || err.message || 'Facebook call failed').slice(0, 500)
      });

      // A dead token must show on the sidebar right away, not after the cache expires
      if (code === 190 || code === 102 || code === 10 || (code >= 200 && code < 300)) {
        await User.updateOne({ _id: userId }, { $set: { facebookHealthCache: null } });
      }
    } catch (e) {
      logger.debug(`Could not record Facebook failure: ${e.message}`);
    }
  }

  async recentErrors(userId) {
    if (!dbReady()) return [];
    const since = new Date(Date.now() - 7 * DAY_MS);
    const rows = await FacebookCallLog.find({ userId: String(userId), at: { $gte: since } })
      .sort({ at: -1 })
      .limit(10)
      .lean();
    return rows.map((r) => ({
      at: r.at,
      action: r.action,
      pageName: r.pageName || 'Facebook',
      code: r.code,
      message: r.message,
      fix: fixFor(r.code)
    }));
  }

  async getHealth(userId, { fresh = false } = {}) {
    const user = await User.findById(userId).select(
      '+facebookUserAccessToken +facebookPages.accessToken +facebookHealthCache'
    );
    if (!user) {
      const error = new Error('User not found.');
      error.statusCode = 404;
      throw error;
    }

    const recentErrors = await this.recentErrors(userId).catch(() => []);

    const cache = user.facebookHealthCache;
    const cacheAt = cache?.checkedAt ? new Date(cache.checkedAt).getTime() : 0;
    const connectedAt = user.facebookConnectedAt ? new Date(user.facebookConnectedAt).getTime() : 0;
    if (!fresh && cache && Date.now() - cacheAt < CACHE_MS && cacheAt >= connectedAt) {
      return { ...cache, recentErrors, cached: true };
    }

    const result = await this._check(user);
    await User.updateOne({ _id: user._id }, { $set: { facebookHealthCache: result } }).catch(() => {});
    return { ...result, recentErrors, cached: false };
  }

  async _check(user) {
    const now = Date.now();
    const checkedAt = new Date(now).toISOString();
    const userToken = decrypt(user.facebookUserAccessToken);

    if (!userToken) {
      return {
        connected: false,
        checkedAt,
        userToken: null,
        pages: [],
        permissions: { granted: [], missing: [] },
        usage: { updatedAt: checkedAt, app: null, pages: [] }
      };
    }

    // ── User token: /debug_token with the app token (falls back to stored expiry) ──
    const appId = (process.env.FB_APP_ID || '').trim();
    const appSecret = (process.env.FB_APP_SECRET || '').trim();
    let tokenInfo = null;
    let appUsage = null;
    if (appId && appSecret) {
      const dbg = await graphGet('debug_token', `${appId}|${appSecret}`, { input_token: userToken }, { proof: false });
      tokenInfo = dbg.data?.data || null;
      appUsage = appUsageFrom(dbg.headers);
    }

    // ── Permissions (also tells us whether the user token works at all) ──
    const perms = await graphGet('me/permissions', userToken);
    appUsage = appUsageFrom(perms.headers) || appUsage;

    const valid = tokenInfo ? Boolean(tokenInfo.is_valid) : !perms.error;
    const expSec = tokenInfo ? Number(tokenInfo.expires_at) : null;
    const expiresAt =
      expSec === 0
        ? null
        : expSec
          ? new Date(expSec * 1000)
          : user.facebookTokenExpiresAt
            ? new Date(user.facebookTokenExpiresAt)
            : null;
    const daysLeft = expiresAt ? Math.max(0, Math.ceil((expiresAt.getTime() - now) / DAY_MS)) : null;
    const issuedAt = tokenInfo?.issued_at ? new Date(tokenInfo.issued_at * 1000) : user.facebookConnectedAt || null;
    const dataAccessExpiresAt = tokenInfo?.data_access_expires_at
      ? new Date(tokenInfo.data_access_expires_at * 1000)
      : null;

    let invalidReason = '';
    if (!valid) {
      invalidReason = tokenProblem(tokenInfo?.error || perms.error);
      if (expiresAt && expiresAt.getTime() <= now) {
        invalidReason = `Your Facebook login expired on ${expiresAt.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })}.`;
      }
    }

    // ── Granted vs. needed permissions ──
    const { getFacebookScopes } = require('./authService');
    const needed = (getFacebookScopes ? getFacebookScopes() : []).filter((s) => s !== 'public_profile');
    let granted;
    if (Array.isArray(perms.data?.data)) {
      granted = perms.data.data.filter((p) => p.status === 'granted').map((p) => p.permission);
    } else if (valid && Array.isArray(tokenInfo?.scopes)) {
      granted = tokenInfo.scopes;
    } else {
      granted = user.facebookGrantedScopes || [];
    }
    const grantedNeeded = needed.filter((s) => granted.includes(s));
    const missing = needed.filter((s) => !granted.includes(s));

    // ── Each Page token: one cheap call per Page, which also returns the Page's usage header ──
    const pages = [];
    const pageUsage = [];
    for (const page of (user.facebookPages || []).slice(0, MAX_PAGES_CHECKED)) {
      const pageToken = decrypt(page.accessToken);
      const name = page.name || page.pageId;
      if (!pageToken) {
        pages.push({ pageId: page.pageId, name, valid: false, expiresAt: null, reason: 'No saved Page access. Reconnect Facebook.' });
        continue;
      }
      const res = await graphGet(page.pageId, pageToken, { fields: 'id' });
      const usage = pageUsageFrom(res.headers, page.pageId);
      const code = Number(res.error?.code);
      const rateLimited = RATE_LIMIT_CODES.includes(code);
      const broken = Boolean(res.error) && !rateLimited && (code === 190 || code === 102 || code === 10 || (code >= 200 && code < 300));
      pages.push({
        pageId: page.pageId,
        name,
        valid: !broken,
        expiresAt: null, // Page tokens from a long-lived user token do not expire
        reason: broken
          ? tokenProblem(res.error)
          : res.error && !rateLimited
            ? `Could not check right now: ${logger.mask(res.error.message || 'Facebook error')}`
            : ''
      });
      pageUsage.push({
        pageId: page.pageId,
        name,
        ...(usage || { callCount: rateLimited ? 100 : 0, totalTime: 0, totalCputime: 0, minutesToRegain: 0 })
      });
    }

    return {
      connected: true,
      checkedAt,
      userToken: {
        valid,
        name: user.name || '',
        issuedAt,
        expiresAt,
        daysLeft,
        dataAccessExpiresAt,
        invalidReason
      },
      pages,
      permissions: { granted: grantedNeeded, missing },
      usage: {
        updatedAt: checkedAt,
        app: appUsage || { callCount: 0, totalTime: 0, totalCputime: 0 },
        pages: pageUsage
      }
    };
  }
}

module.exports = new ConnectionHealthService();
