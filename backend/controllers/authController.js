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

// Direct Facebook OAuth Initiation (GET /api/auth/facebook)
exports.initiateFacebookAuth = (req, res) => {
  const clientUrl = authService.getClientUrl();
  try {
    const callbackUrl = getFacebookCallbackUrl(req);
    const dialogUrl = authService.getFacebookOAuthDialogUrl(callbackUrl);
    return res.redirect(dialogUrl);
  } catch (err) {
    logger.warn(`✗ Facebook OAuth initiation failed: ${err.message}`);
    return res.redirect(`${clientUrl}/login?error=facebook_auth_failed`);
  }
};

// Direct Facebook OAuth Callback (GET /api/auth/facebook/callback)
exports.facebookCallback = async (req, res) => {
  const clientUrl = authService.getClientUrl();
  const { code, error, error_description } = req.query;

  if (error || !code) {
    logger.warn(`✗ Facebook OAuth cancelled/failed: ${error_description || error || 'Missing code'}`);
    return res.redirect(`${clientUrl}/login?error=facebook_auth_failed`);
  }

  try {
    const callbackUrl = getFacebookCallbackUrl(req);
    const { token, user } = await authService.authenticateWithFacebookCode({
      code,
      callbackUrl
    });
    logger.info(`✓ Facebook OAuth Login Success: ${user.email}`);
    return res.redirect(`${clientUrl}/dashboard?token=${encodeURIComponent(token)}`);
  } catch (err) {
    logger.warn(`✗ Facebook OAuth Callback Error: ${err.message}`);
    return res.redirect(`${clientUrl}/login?error=facebook_auth_failed`);
  }
};

// Get Facebook OAuth authorization URL
exports.getFacebookAuthUrl = asyncHandler(async (req, res) => {
  const callbackUrl = getFacebookCallbackUrl(req);
  const url = authService.getFacebookAuthUrl({
    callbackUrl,
    returnTo: req.query.returnTo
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
