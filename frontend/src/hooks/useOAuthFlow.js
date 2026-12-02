/**
 * OmniMarket AI - Shared OAuth Flow Hook
 * "Continue with Facebook" asks the backend for a Facebook OAuth dialog URL
 * (with page permissions + signed state) and sends the browser there.
 * Facebook redirects back to the backend callback, which exchanges the code and
 * returns the browser to /oauth-callback (see pages/OAuthCallbackPage.jsx).
 * Google still returns to the login/register page and is handled here.
 */

import { useState, useEffect } from 'react';
import { authService } from '../services/authService';
import { useAuth } from './useAuth';

const OAUTH_ERROR_MESSAGES = {
  facebook_auth_failed:
    'Facebook authentication failed or was cancelled. Please try again or sign in with email.'
};

/**
 * Start the Facebook OAuth flow.
 * @param {'login'|'link'} mode - 'link' connects Facebook to the logged-in account
 */
export const startFacebookOAuth = async (mode = 'login') => {
  const returnTo = `${window.location.origin}/oauth-callback`;
  const data = await authService.getOAuthUrl('facebook', returnTo, mode === 'link' ? 'link' : undefined);
  if (!data?.url || !data.url.startsWith('https://www.facebook.com/')) {
    throw new Error('Unable to start Facebook login. Please try again.');
  }
  window.location.assign(data.url);
};

export function useOAuthFlow({ onSuccess, setError, setMascotState }) {
  const { loginWithOAuthCode } = useAuth();
  const [socialLoading, setSocialLoading] = useState(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauthCode = params.get('oauth_code');
    const oauthError = params.get('oauth_error') || params.get('error');
    const provider = params.get('provider') || 'oauth';

    if (!oauthCode && !oauthError) return;

    // Clean OAuth parameters from URL immediately
    window.history.replaceState({}, '', window.location.pathname);

    if (oauthError) {
      setError(OAUTH_ERROR_MESSAGES[oauthError] || oauthError);
      setMascotState('error');
      return;
    }

    let cancelled = false;
    setSocialLoading(provider);

    loginWithOAuthCode(oauthCode)
      .then((data) => {
        if (cancelled) return;
        setMascotState('success');
        setTimeout(() => {
          if (!cancelled && onSuccess) {
            onSuccess(data?.user?.email);
          }
        }, 400);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.message || 'Social authentication failed.');
        setMascotState('error');
      })
      .finally(() => {
        if (!cancelled) setSocialLoading(null);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const startOAuth = async (provider) => {
    setError('');
    setSocialLoading(provider);

    try {
      if (provider === 'facebook') {
        await startFacebookOAuth('login');
        return;
      }

      const returnTo = `${window.location.origin}${window.location.pathname}`;
      const data = await authService.getOAuthUrl(provider, returnTo);
      if (!data?.url) {
        throw new Error(`Unable to initialize ${provider} sign in.`);
      }
      window.location.href = data.url;
    } catch (err) {
      setError(err.message || `Unable to connect with ${provider}.`);
      setMascotState('error');
      setSocialLoading(null);
    }
  };

  return {
    socialLoading,
    startOAuth
  };
}

export default useOAuthFlow;
