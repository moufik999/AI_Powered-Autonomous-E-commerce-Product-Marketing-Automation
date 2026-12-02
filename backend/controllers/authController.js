/**
 * OmniMarket AI - Authentication Controller
 * Handles HTTP requests for user registration, login, and profile retrieval.
 */

const authService = require('../services/authService');
const { asyncHandler } = require('../middleware/errorMiddleware');
const { successResponse } = require('../utils/apiResponse');
const logger = require('../utils/logger');

const getBackendCallbackUrl = (req, provider) => {
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = req.get('host');
  return `${proto}://${host}/api/auth/${provider}/callback`;
};

const getFacebookCallbackUrl = (req) => {
  return (process.env.FB_CALLBACK_URL || '').trim() || getBackendCallbackUrl(req, 'facebook');
};

const handleOAuthCallback = (provider, exchangeFn) => async (req, res) => {
  const { code, state, error, error_description } = req.query;
  const returnTo = authService.verifyOAuthState(state, provider);

  if (error || !code) {
    const reason = error_description || error || 'Authentication was cancelled.';
    return res.redirect(`${returnTo}?oauth_error=${encodeURIComponent(reason)}`);
  }

  try {
    const callbackUrl = getBackendCallbackUrl(req, provider);
    const oauthCode = await exchangeFn({ code, callbackUrl });
    logger.info(`✓ OAuth Login (${provider}) issued exchange code`);
    return res.redirect(`${returnTo}?oauth_code=${encodeURIComponent(oauthCode)}&provider=${provider}`);
  } catch (err) {
    logger.warn(`✗ OAuth Callback (${provider}) failed: ${err.message}`);
    return res.redirect(`${returnTo}?oauth_error=${encodeURIComponent(err.message || 'OAuth authentication failed.')}`);
  }
};

// Register new user
exports.register = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const result = await authService.register({ email, password });

  logger.info(`✓ New User Registered: ${result.user.email}`);

  return successResponse(res, {
    statusCode: 201,
    message: 'User registered successfully',
    token: result.token,
    user: result.user
  });
});

// Login existing user
exports.login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const result = await authService.login({ email, password });

  logger.info(`✓ User Logged In: ${result.user.email}`);

  return successResponse(res, {
    statusCode: 200,
    message: 'Login successful',
    token: result.token,
    user: result.user
  });
});

/**
 * Build the frontend /oauth-callback URL on the (allow-listed) origin the user came from.
 */
const buildFrontendCallbackUrl = (returnTo, params) => {
  let origin = authService.getClientUrl();
  try {
    origin = new URL(returnTo).origin;
  } catch {
    // fall back to CLIENT_URL
  }
  return `${origin}/oauth-callback?${new URLSearchParams(params).toString()}`;
};

// Facebook Login entry point (GET /api/auth/facebook?returnTo=...)
// Full-page redirect to the Facebook OAuth dialog.
exports.initiateFacebookAuth = (req, res) => {
  const returnTo = authService.sanitizeReturnUrl(req.query.returnTo);
  try {
    const url = authService.getFacebookAuthUrl({
      callbackUrl: getFacebookCallbackUrl(req),
      returnTo
    });
    return res.redirect(url);
  } catch (err) {
    logger.warn(`✗ Facebook OAuth initiation failed: ${err.message}`);
    return res.redirect(buildFrontendCallbackUrl(returnTo, { oauth_error: err.message, provider: 'facebook' }));
  }
};

// Facebook OAuth callback (GET /api/auth/facebook/callback)
// Exchanges the code server-side, then sends the browser back to the app's
// /oauth-callback page with a one-time exchange code (never the access token).
exports.facebookCallback = async (req, res) => {
  const { code, state, error, error_description, error_reason } = req.query;
  const { valid, returnTo, linkUserId } = authService.decodeOAuthState(state, 'facebook');

  if (error || !code) {
    const reason = error_reason === 'user_denied'
      ? 'Facebook login was cancelled.'
      : error_description || error || 'Facebook authentication failed.';
    logger.warn(`✗ Facebook OAuth cancelled/failed: ${reason}`);
    return res.redirect(buildFrontendCallbackUrl(returnTo, { oauth_error: reason, provider: 'facebook' }));
  }

  if (!valid) {
    return res.redirect(
      buildFrontendCallbackUrl(returnTo, {
        oauth_error: 'Facebook login session expired or is invalid. Please try again.',
        provider: 'facebook'
      })
    );
  }

  try {
    const oauthCode = await authService.handleFacebookCallback({
      code,
      callbackUrl: getFacebookCallbackUrl(req),
      linkUserId
    });
    return res.redirect(buildFrontendCallbackUrl(returnTo, { oauth_code: oauthCode, provider: 'facebook' }));
  } catch (err) {
    logger.warn(`✗ Facebook OAuth Callback Error: ${err.message}`);
    return res.redirect(
      buildFrontendCallbackUrl(returnTo, {
        oauth_error: err.message || 'Facebook authentication failed.',
        provider: 'facebook'
      })
    );
  }
};

// Get Facebook OAuth authorization URL (GET /api/auth/facebook/url?returnTo=...&mode=link)
// mode=link requires a logged-in user and links Facebook to that account.
exports.getFacebookAuthUrl = asyncHandler(async (req, res) => {
  const linkMode = req.query.mode === 'link';
  if (linkMode && !req.user) {
    const error = new Error('Please sign in before connecting a Facebook account.');
    error.statusCode = 401;
    throw error;
  }

  const url = authService.getFacebookAuthUrl({
    callbackUrl: getFacebookCallbackUrl(req),
    returnTo: req.query.returnTo,
    linkUserId: linkMode ? req.user._id : null
  });

  return successResponse(res, {
    statusCode: 200,
    url
  });
});

// Get Google OAuth authorization URL
exports.getGoogleAuthUrl = asyncHandler(async (req, res) => {
  const callbackUrl = getBackendCallbackUrl(req, 'google');
  const url = authService.getGoogleAuthUrl({
    callbackUrl,
    returnTo: req.query.returnTo
  });

  return successResponse(res, {
    statusCode: 200,
    url
  });
});

// Google OAuth callback
exports.googleCallback = handleOAuthCallback('google', (args) =>
  authService.handleGoogleCallback(args)
);

// Exchange short-lived OAuth code for JWT session
exports.exchangeOAuthCode = asyncHandler(async (req, res) => {
  const { code } = req.body;
  const result = await authService.exchangeOAuthCode(code);

  logger.info(`✓ OAuth Session Active (${result.provider}): ${result.user.email}`);

  return successResponse(res, {
    statusCode: 200,
    message: 'Social login successful',
    token: result.token,
    user: result.user,
    mode: result.mode,
    facebookPages: result.facebookPages
  });
});

// Get current logged-in user profile
exports.getMe = asyncHandler(async (req, res) => {
  const user = await authService.getMe(req.user._id);

  return successResponse(res, {
    statusCode: 200,
    user
  });
});
