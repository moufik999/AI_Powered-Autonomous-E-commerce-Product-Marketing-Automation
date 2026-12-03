/**
 * OmniMarket AI - Authentication Service
 * Business logic for user registration, credential validation, and JWT issuing.
 */

require('dotenv').config();
const jwt = require('jsonwebtoken');
const axios = require('axios');
const crypto = require('crypto');
const User = require('../models/User');
const facebookConfig = require('../config/facebook');
const facebookPageService = require('./facebookPageService');
const { encrypt } = require('../utils/tokenCrypto');
const logger = require('../utils/logger');

const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_jwt_random_key_min_64_characters_long_for_security';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '24h';

// Permissions needed to log in and publish to the user's Pages.
// pages_* permissions need Advanced Access via Meta App Review for non-tester users.
// pages_manage_metadata  -> subscribe Pages to webhooks (/{page-id}/subscribed_apps)
// pages_manage_engagement -> reply to comments
// pages_messaging         -> private replies, welcome message, inbox replies
// read_insights           -> Analytics dashboard (Page views, follows, post views)
const DEFAULT_FACEBOOK_OAUTH_SCOPES = [
  'public_profile',
  'pages_show_list',
  'pages_manage_posts',
  'pages_read_engagement',
  'pages_manage_metadata',
  'pages_manage_engagement',
  'pages_messaging',
  'read_insights'
];

const getFacebookScopes = () => {
  const fromEnv = (process.env.FB_OAUTH_SCOPES || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return fromEnv.length ? fromEnv : DEFAULT_FACEBOOK_OAUTH_SCOPES;
};

const ALLOWED_RETURN_PATHS = ['/login', '/register', '/oauth-callback'];

/**
 * Public, token-free user shape returned to the frontend
 */
const toPublicUser = (user) => ({
  id: user._id,
  _id: user._id,
  email: user.email,
  role: user.role,
  name: user.name || '',
  avatar: user.avatar || '',
  authProvider: user.authProvider || 'local',
  facebookId: user.facebookId || '',
  facebookConnected: Boolean(user.facebookId),
  selectedFacebookPageId: user.selectedFacebookPageId || null
});


class AuthService {
  /**
   * Generate signed JWT token
   */
  signToken(user) {
    return jwt.sign(
      { id: user._id, email: user.email, role: user.role },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );
  }

  /**
   * Validate and normalize client redirect target to prevent open redirects
   */
  sanitizeReturnUrl(returnTo) {
    const defaultOrigin = (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/+$/, '');
    const fallbackUrl = `${defaultOrigin}/login`;

    if (!returnTo || typeof returnTo !== 'string') {
      return fallbackUrl;
    }

    try {
      const parsed = new URL(returnTo);
      const allowedOrigins = [
        'https://ai-powered-autonomous-client.vercel.app',
        process.env.CLIENT_URL,
        'http://localhost:3000',
        'http://localhost:5173'
      ]
        .filter(Boolean)
        .map((o) => o.replace(/\/+$/, ''));

      const isAllowed =
        allowedOrigins.includes(parsed.origin) ||
        /^https:\/\/ai-powered-autonomous-client(-[a-z0-9-]+)?\.vercel\.app$/.test(parsed.origin);

      if (!isAllowed) {
        return fallbackUrl;
      }

      const safePath = ALLOWED_RETURN_PATHS.includes(parsed.pathname) ? parsed.pathname : '/login';
      return `${parsed.origin}${safePath}`;
    } catch {
      return fallbackUrl;
    }
  }

  /**
   * Sign short-lived stateless OAuth state token
   */
  buildOAuthState({ provider, returnTo, linkUserId = null }) {
    const safeReturnTo = this.sanitizeReturnUrl(returnTo);
    return jwt.sign(
      {
        type: 'oauth_state',
        provider,
        returnTo: safeReturnTo,
        ...(linkUserId ? { linkUserId: String(linkUserId) } : {}),
        nonce: crypto.randomBytes(8).toString('hex')
      },
      JWT_SECRET,
      { expiresIn: '10m' }
    );
  }

  /**
   * Decode OAuth state. Returns { valid, returnTo, linkUserId }.
   */
  decodeOAuthState(stateToken, expectedProvider) {
    try {
      const decoded = jwt.verify(stateToken, JWT_SECRET);
      if (decoded.type !== 'oauth_state' || decoded.provider !== expectedProvider) {
        return { valid: false, returnTo: this.sanitizeReturnUrl(null), linkUserId: null };
      }
      return {
        valid: true,
        returnTo: this.sanitizeReturnUrl(decoded.returnTo),
        linkUserId: decoded.linkUserId || null
      };
    } catch {
      return { valid: false, returnTo: this.sanitizeReturnUrl(null), linkUserId: null };
    }
  }

  /**
   * Verify OAuth state token and return safe redirect target
   */
  verifyOAuthState(stateToken, expectedProvider) {
    if (!stateToken) {
      return this.sanitizeReturnUrl(null);
    }
    try {
      const decoded = jwt.verify(stateToken, JWT_SECRET);
      if (decoded.type !== 'oauth_state' || decoded.provider !== expectedProvider) {
        return this.sanitizeReturnUrl(null);
      }
      return this.sanitizeReturnUrl(decoded.returnTo);
    } catch {
      return this.sanitizeReturnUrl(null);
    }
  }

  /**
   * Sign short-lived one-time OAuth exchange code
   */
  async signOAuthExchangeCode(user, provider, extra = {}) {
    const nonce = crypto.randomBytes(16).toString('hex');
    await User.updateOne({ _id: user._id }, { $set: { oauthExchangeNonce: nonce } });
    return jwt.sign(
      { type: 'oauth_exchange', userId: user._id.toString(), provider, nonce, ...extra },
      JWT_SECRET,
      { expiresIn: '2m' }
    );
  }

  /**
   * Build the Facebook Login dialog URL (Graph API OAuth) requesting Page permissions.
   * @param {Object} params
   * @param {string} params.callbackUrl - backend redirect_uri (must be whitelisted in the Meta app)
   * @param {string} [params.returnTo] - frontend URL to return to (allow-listed)
   * @param {string} [params.linkUserId] - when set, link Facebook to this existing account
   */
  getFacebookAuthUrl({ callbackUrl, returnTo, linkUserId = null }) {
    const clientId = (process.env.FB_APP_ID || '').trim();
    const clientSecret = (process.env.FB_APP_SECRET || '').trim();

    if (!clientId || !clientSecret) {
      const error = new Error(
        'Facebook OAuth is not configured yet. Please set FB_APP_ID and FB_APP_SECRET in backend/.env.'
      );
      error.statusCode = 503;
      throw error;
    }

    const state = this.buildOAuthState({ provider: 'facebook', returnTo, linkUserId });
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callbackUrl,
      response_type: 'code',
      state
    });

    // "Facebook Login for Business" apps use a configuration id instead of a scope list
    const configId = (process.env.FB_LOGIN_CONFIG_ID || '').trim();
    if (configId) {
      params.set('config_id', configId);
    } else {
      params.set('scope', getFacebookScopes().join(','));
      // Re-prompt for permissions the user previously declined (e.g. page access)
      params.set('auth_type', 'rerequest');
    }

    return `https://www.facebook.com/${facebookConfig.getGraphApiVersion()}/dialog/oauth?${params.toString()}`;
  }

  /**
   * Handle Facebook OAuth callback:
   *  1. exchange code -> long-lived User Access Token
   *  2. sync profile (name, avatar, Facebook user id)
   *  3. fetch all managed Pages (/me/accounts) with their Page Access Tokens
   *  4. upsert/link the user with encrypted tokens
   * @returns {Promise<string>} one-time exchange code for the frontend
   */
  async handleFacebookCallback({ code, callbackUrl, linkUserId = null }) {
    const { accessToken: userAccessToken, expiresAt } = await facebookPageService.exchangeCodeForUserToken({
      code,
      redirectUri: callbackUrl
    });

    const [profile, pages, grantedScopes] = await Promise.all([
      facebookPageService.fetchProfile(userAccessToken),
      facebookPageService.fetchManagedPages(userAccessToken).catch((err) => {
        logger.warn(`Could not fetch Facebook Pages during login: ${err.message}`);
        return [];
      }),
      facebookPageService.fetchGrantedScopes(userAccessToken)
    ]);

    const fbEmail = (profile.email || '').toLowerCase();
    const placeholderEmail = `fb_${profile.id}@facebook.omnimarket.local`;

    let user = null;
    if (linkUserId) {
      // "Connect Facebook" from an existing (e.g. email/password) account
      user = await User.findById(linkUserId);
      if (!user) {
        const error = new Error('Your session expired. Please sign in again before connecting Facebook.');
        error.statusCode = 401;
        throw error;
      }
      const owner = await User.findOne({ facebookId: profile.id, _id: { $ne: user._id } });
      if (owner) {
        const error = new Error('This Facebook account is already linked to another OmniMarket account.');
        error.statusCode = 409;
        throw error;
      }
    } else {
      user = await User.findOne({ facebookId: profile.id });
      if (!user && fbEmail) {
        // Facebook only returns verified emails, so it is safe to link to an existing account
        user = await User.findOne({ email: fbEmail });
      }
    }

    if (!user) {
      user = new User({
        email: fbEmail || placeholderEmail,
        authProvider: 'facebook'
      });
    }

    user.facebookId = profile.id;
    if (profile.name) user.name = profile.name;
    if (profile.avatar) user.avatar = profile.avatar;
    user.facebookUserAccessToken = encrypt(userAccessToken);
    user.facebookTokenExpiresAt = expiresAt;
    user.facebookGrantedScopes = grantedScopes;
    user.facebookConnectedAt = new Date();
    facebookPageService.applyPages(user, pages);
    await user.save();

    // Subscribe every connected Page to webhooks so auto replies work right away
    await facebookPageService
      .subscribeUserPages(user._id)
      .catch((err) => logger.warn(`Page webhook subscription after login failed: ${err.message}`));

    logger.info(`✓ Facebook ${linkUserId ? 'account linked' : 'login'} for user ${user._id} (${pages.length} page(s))`);

    return this.signOAuthExchangeCode(user, 'facebook', linkUserId ? { mode: 'link' } : {});
  }

  /**
   * Build Google OAuth 2.0 authorization URL
   */
  getGoogleAuthUrl({ callbackUrl, returnTo }) {
    const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
    const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();

    if (!clientId || !clientSecret) {
      const error = new Error(
        'Google OAuth is not configured yet. Please set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend/.env.'
      );
      error.statusCode = 503;
      throw error;
    }

    const state = this.buildOAuthState({ provider: 'google', returnTo });
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callbackUrl,
      response_type: 'code',
      scope: 'openid email profile',
      access_type: 'offline',
      prompt: 'consent',
      state
    });

    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  /**
   * Handle Google OAuth callback: exchange code and fetch profile
   */
  async handleGoogleCallback({ code, callbackUrl }) {
    const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
    const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();

    if (!clientId || !clientSecret) {
      const error = new Error('Google OAuth credentials are not configured on the server.');
      error.statusCode = 503;
      throw error;
    }

    const tokenRes = await axios.post(
      'https://oauth2.googleapis.com/token',
      new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: callbackUrl,
        grant_type: 'authorization_code'
      }).toString(),
      {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
      }
    );

    const accessToken = tokenRes.data?.access_token;
    if (!accessToken) {
      const error = new Error('Failed to obtain Google access token.');
      error.statusCode = 401;
      throw error;
    }

    const profileRes = await axios.get('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` }
    });

    const googleProfile = profileRes.data;
    if (!googleProfile?.sub || !googleProfile?.email) {
      const error = new Error('Failed to fetch Google user email.');
      error.statusCode = 401;
      throw error;
    }

    const normalizedEmail = googleProfile.email.toLowerCase();

    let user = await User.findOne({
      $or: [{ googleId: googleProfile.sub }, { email: normalizedEmail }]
    });

    if (user) {
      user.googleId = googleProfile.sub;
      if (!user.name && googleProfile.name) user.name = googleProfile.name;
      if (!user.avatar && googleProfile.picture) user.avatar = googleProfile.picture;
      await user.save();
    } else {
      user = await User.create({
        email: normalizedEmail,
        name: googleProfile.name || '',
        avatar: googleProfile.picture || '',
        authProvider: 'google',
        googleId: googleProfile.sub
      });
    }

    return this.signOAuthExchangeCode(user, 'google');
  }

  /**
   * Exchange short-lived OAuth code for full JWT session and user/page metadata
   */
  async exchangeOAuthCode(oauthCode) {
    if (!oauthCode) {
      const error = new Error('OAuth exchange code is required.');
      error.statusCode = 400;
      throw error;
    }

    let decoded;
    try {
      decoded = jwt.verify(oauthCode, JWT_SECRET);
    } catch {
      const error = new Error('OAuth session expired or invalid. Please sign in again.');
      error.statusCode = 401;
      throw error;
    }

    if (decoded.type !== 'oauth_exchange' || !decoded.userId || !decoded.nonce) {
      const error = new Error('Invalid OAuth exchange token.');
      error.statusCode = 401;
      throw error;
    }

    // One-time use: atomically consume the nonce bound to this exchange code
    const user = await User.findOneAndUpdate(
      { _id: decoded.userId, oauthExchangeNonce: decoded.nonce },
      { $unset: { oauthExchangeNonce: 1 } },
      { new: true }
    );
    if (!user) {
      const error = new Error('This sign-in link was already used or has expired. Please sign in again.');
      error.statusCode = 401;
      throw error;
    }

    const token = this.signToken(user);

    return {
      token,
      provider: decoded.provider,
      mode: decoded.mode || 'login',
      facebookPages: user.getPublicFacebookPages(),
      user: toPublicUser(user)
    };
  }

  /**
   * Register a new user
   */
  async register({ email, password }) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email || !emailRegex.test(email)) {
      const error = new Error('Invalid email address format');
      error.statusCode = 400;
      throw error;
    }

    const hasUpperLower = /[A-Z]/.test(password) && /[a-z]/.test(password);
    const hasNumber = /[0-9]/.test(password);
    const hasSpecial = /[@$!%*?&#]/.test(password);

    if (!password || password.length < 8 || !hasUpperLower || !hasNumber || !hasSpecial) {
      const error = new Error('Password must be at least 8 characters with upper, lower, number, and special character');
      error.statusCode = 400;
      throw error;
    }

    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      const error = new Error('An account with this email already exists');
      error.statusCode = 409;
      throw error;
    }

    const newUser = await User.create({ email, password });
    const token = this.signToken(newUser);

    return {
      token,
      user: toPublicUser(newUser)
    };
  }

  /**
   * Login user with email & password
   */
  async login({ email, password }) {
    if (!email || !password) {
      const error = new Error('Email and password are required');
      error.statusCode = 400;
      throw error;
    }

    const user = await User.findOne({ email: email.toLowerCase() }).select('+password');
    if (!user || !user.password) {
      const error = new Error('Invalid email or password credentials');
      error.statusCode = 401;
      throw error;
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      const error = new Error('Invalid email or password credentials');
      error.statusCode = 401;
      throw error;
    }

    const token = this.signToken(user);

    return {
      token,
      user: toPublicUser(user)
    };
  }

  /**
   * Resolve safe frontend base URL from CLIENT_URL
   */
  getClientUrl() {
    return (process.env.CLIENT_URL || 'http://localhost:3000').trim().replace(/\/+$/, '');
  }

  /**
   * Fetch current user profile
   */
  async getMe(userId) {
    const user = await User.findById(userId).select('-password');
    if (!user) {
      const error = new Error('User no longer exists.');
      error.statusCode = 404;
      throw error;
    }
    return {
      ...toPublicUser(user),
      facebookPages: user.getPublicFacebookPages()
    };
  }
}

module.exports = new AuthService();
module.exports.getFacebookScopes = getFacebookScopes;
