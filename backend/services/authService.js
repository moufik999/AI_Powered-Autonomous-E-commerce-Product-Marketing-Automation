/**
 * OmniMarket AI - Authentication Service
 * Business logic for user registration, credential validation, and JWT issuing.
 */

require('dotenv').config();
const jwt = require('jsonwebtoken');
const axios = require('axios');
const User = require('../models/User');
const facebookConfig = require('../config/facebook');

const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_jwt_random_key_min_64_characters_long_for_security';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '24h';

const FACEBOOK_OAUTH_SCOPES = ['public_profile'];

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

      const safePath = parsed.pathname === '/register' ? '/register' : '/login';
      return `${parsed.origin}${safePath}`;
    } catch {
      return fallbackUrl;
    }
  }

  /**
   * Sign short-lived stateless OAuth state token
   */
  buildOAuthState({ provider, returnTo }) {
    const safeReturnTo = this.sanitizeReturnUrl(returnTo);
    return jwt.sign(
      { type: 'oauth_state', provider, returnTo: safeReturnTo },
      JWT_SECRET,
      { expiresIn: '10m' }
    );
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
  signOAuthExchangeCode(user, provider) {
    return jwt.sign(
      { type: 'oauth_exchange', userId: user._id.toString(), provider },
      JWT_SECRET,
      { expiresIn: '2m' }
    );
  }

  /**
   * Build Facebook OAuth dialog URL requesting page management permissions
   */
  getFacebookAuthUrl({ callbackUrl, returnTo }) {
    const clientId = (process.env.FB_APP_ID || '').trim();
    const clientSecret = (process.env.FB_APP_SECRET || '').trim();

    if (!clientId || !clientSecret) {
      const error = new Error(
        'Facebook OAuth is not configured yet. Please set FB_APP_ID and FB_APP_SECRET in backend/.env.'
      );
      error.statusCode = 503;
      throw error;
    }

    const state = this.buildOAuthState({ provider: 'facebook', returnTo });
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callbackUrl,
      scope: FACEBOOK_OAUTH_SCOPES.join(','),
      response_type: 'code',
      state
    });

    return `https://www.facebook.com/${facebookConfig.getGraphApiVersion()}/dialog/oauth?${params.toString()}`;
  }

  /**
   * Handle Facebook OAuth callback: exchange code, fetch profile & managed pages
   */
  async handleFacebookCallback({ code, callbackUrl }) {
    const clientId = (process.env.FB_APP_ID || '').trim();
    const clientSecret = (process.env.FB_APP_SECRET || '').trim();

    if (!clientId || !clientSecret) {
      const error = new Error('Facebook OAuth credentials are not configured on the server.');
      error.statusCode = 503;
      throw error;
    }

    const baseUrl = facebookConfig.getBaseUrl();
    const version = facebookConfig.getGraphApiVersion();

    const tokenRes = await axios.get(`${baseUrl}/${version}/oauth/access_token`, {
      params: {
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: callbackUrl,
        code
      }
    });

    const userAccessToken = tokenRes.data?.access_token;
    if (!userAccessToken) {
      const error = new Error('Failed to obtain Facebook access token.');
      error.statusCode = 401;
      throw error;
    }

    const [profileRes, pagesRes] = await Promise.all([
      axios.get(`${baseUrl}/${version}/me`, {
        params: {
          fields: 'id,name,email,picture.type(large)',
          access_token: userAccessToken
        }
      }),
      axios
        .get(`${baseUrl}/${version}/me/accounts`, {
          params: {
            fields: 'id,name,category,access_token,tasks',
            access_token: userAccessToken
          }
        })
        .catch(() => ({ data: { data: [] } }))
    ]);

    const fbProfile = profileRes.data;
    if (!fbProfile?.id) {
      const error = new Error('Failed to fetch Facebook user profile.');
      error.statusCode = 401;
      throw error;
    }

    const pages = Array.isArray(pagesRes.data?.data)
      ? pagesRes.data.data.map((p) => ({
          pageId: p.id,
          name: p.name,
          category: p.category || '',
          accessToken: p.access_token || '',
          tasks: Array.isArray(p.tasks) ? p.tasks : []
        }))
      : [];

    const normalizedEmail = (fbProfile.email || `fb_${fbProfile.id}@facebook.omnimarket.local`).toLowerCase();
    const avatarUrl = fbProfile.picture?.data?.url || '';

    let user = await User.findOne({
      $or: [{ facebookId: fbProfile.id }, { email: normalizedEmail }]
    });

    if (user) {
      user.facebookId = fbProfile.id;
      user.facebookUserAccessToken = userAccessToken;
      user.facebookPages = pages;
      if (!user.name && fbProfile.name) user.name = fbProfile.name;
      if (!user.avatar && avatarUrl) user.avatar = avatarUrl;
      await user.save();
    } else {
      user = await User.create({
        email: normalizedEmail,
        name: fbProfile.name || '',
        avatar: avatarUrl,
        authProvider: 'facebook',
        facebookId: fbProfile.id,
        facebookUserAccessToken: userAccessToken,
        facebookPages: pages
      });
    }

    return this.signOAuthExchangeCode(user, 'facebook');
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

    if (decoded.type !== 'oauth_exchange' || !decoded.userId) {
      const error = new Error('Invalid OAuth exchange token.');
      error.statusCode = 401;
      throw error;
    }

    const user = await User.findById(decoded.userId);
    if (!user) {
      const error = new Error('User account not found.');
      error.statusCode = 404;
      throw error;
    }

    const token = this.signToken(user);
    const facebookPages = (user.facebookPages || []).map((p) => ({
      pageId: p.pageId,
      name: p.name,
      category: p.category,
      tasks: p.tasks || []
    }));

    return {
      token,
      provider: decoded.provider,
      facebookPages,
      user: {
        id: user._id,
        email: user.email,
        role: user.role,
        name: user.name || '',
        avatar: user.avatar || '',
        authProvider: user.authProvider
      }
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
      user: {
        id: newUser._id,
        email: newUser.email,
        role: newUser.role
      }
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
      user: {
        id: user._id,
        email: user.email,
        role: user.role
      }
    };
  }

  /**
   * Resolve safe frontend base URL from CLIENT_URL
   */
  getClientUrl() {
    return (process.env.CLIENT_URL || 'http://localhost:3000').trim().replace(/\/+$/, '');
  }

  /**
   * Build Facebook OAuth consent dialog URL
   */
  getFacebookOAuthDialogUrl(callbackUrl) {
    const clientId = (process.env.FB_APP_ID || '').trim();
    const clientSecret = (process.env.FB_APP_SECRET || '').trim();

    if (!clientId || !clientSecret || !callbackUrl) {
      const error = new Error(
        'Facebook OAuth is not configured yet. Please set FB_APP_ID, FB_APP_SECRET, and FB_CALLBACK_URL.'
      );
      error.statusCode = 503;
      throw error;
    }

    return `https://www.facebook.com/v18.0/dialog/oauth?client_id=${encodeURIComponent(
      clientId
    )}&redirect_uri=${encodeURIComponent(callbackUrl)}&scope=${FACEBOOK_OAUTH_SCOPES.join(
      ','
    )}&response_type=code`;
  }

  /**
   * Handle Facebook OAuth callback: exchange code, fetch profile, upsert user, return JWT
   */
  async authenticateWithFacebookCode({ code, callbackUrl }) {
    const clientId = (process.env.FB_APP_ID || '').trim();
    const clientSecret = (process.env.FB_APP_SECRET || '').trim();

    if (!clientId || !clientSecret || !callbackUrl) {
      const error = new Error('Facebook OAuth credentials are not configured on the server.');
      error.statusCode = 503;
      throw error;
    }

    const tokenRes = await axios.get('https://graph.facebook.com/v18.0/oauth/access_token', {
      params: {
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: callbackUrl,
        code
      }
    });

    const userAccessToken = tokenRes.data?.access_token;
    if (!userAccessToken) {
      const error = new Error('Failed to obtain Facebook access token.');
      error.statusCode = 401;
      throw error;
    }

    const profileRes = await axios.get('https://graph.facebook.com/me', {
      params: {
        fields: 'id,name,email,picture.type(large)',
        access_token: userAccessToken
      }
    });

    const fbProfile = profileRes.data;
    if (!fbProfile?.id) {
      const error = new Error('Failed to fetch Facebook user profile.');
      error.statusCode = 401;
      throw error;
    }

    const normalizedEmail = (fbProfile.email || `${fbProfile.id}@facebook.local`).toLowerCase();
    const avatarUrl = fbProfile.picture?.data?.url || '';

    let user = await User.findOne({
      $or: [{ facebookId: fbProfile.id }, { email: normalizedEmail }]
    });

    if (user) {
      user.facebookId = fbProfile.id;
      user.facebookUserAccessToken = userAccessToken;
      user.authProvider = 'facebook';
      if (fbProfile.name) user.name = fbProfile.name;
      if (avatarUrl) user.avatar = avatarUrl;
      if (!user.email) user.email = normalizedEmail;
      await user.save();
    } else {
      user = await User.create({
        email: normalizedEmail,
        name: fbProfile.name || '',
        avatar: avatarUrl,
        authProvider: 'facebook',
        facebookId: fbProfile.id,
        facebookUserAccessToken: userAccessToken
      });
    }

    const token = this.signToken(user);
    return { token, user };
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
      id: user._id,
      _id: user._id,
      name: user.name || '',
      email: user.email,
      avatar: user.avatar || '',
      facebookId: user.facebookId || '',
      authProvider: user.authProvider || 'local',
      role: user.role
    };
  }
}

module.exports = new AuthService();
