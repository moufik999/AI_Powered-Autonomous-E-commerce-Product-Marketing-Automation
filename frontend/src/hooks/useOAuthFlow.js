/**
 * OmniMarket AI - Shared OAuth Flow Hook
 * Redirects "Continue with Facebook" directly to backend /api/auth/facebook
 * and handles OAuth error / callback parameters cleanly.
 */

import { useState, useEffect } from 'react';
import { authService } from '../services/authService';
import { useAuth } from './useAuth';

const getFacebookOAuthEndpoint = () => {
  const envUrl = import.meta.env.VITE_API_URL || import.meta.env.REACT_APP_API_URL;
  if (!envUrl) {
    return 'http://localhost:5000/api/auth/facebook';
  }
  const clean = envUrl.trim().replace(/\/+$/, '');
  return clean.endsWith('/api') ? `${clean}/auth/facebook` : `${clean}/api/auth/facebook`;
};

const OAUTH_ERROR_MESSAGES = {
  facebook_auth_failed:
    'Facebook authentication failed or was cancelled. Please try again or sign in with email.'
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

    if (provider === 'facebook') {
      window.location.href = getFacebookOAuthEndpoint();
      return;
    }

    try {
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
