/**
 * OmniMarket AI - OAuth Callback Page (/oauth-callback)
 * The backend redirects here after Facebook login with a one-time `oauth_code`.
 * We exchange it for a JWT session, sync the profile + Facebook Pages, and send
 * the user straight to the dashboard (or back to My Profile when linking).
 */

import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function OAuthCallbackPage() {
  const navigate = useNavigate();
  const { loginWithOAuthCode, isAuthenticated } = useAuth();
  const [error, setError] = useState('');
  const handled = useRef(false);

  useEffect(() => {
    // Guard against React StrictMode double-invocation: the exchange code is single-use
    if (handled.current) return;
    handled.current = true;

    const params = new URLSearchParams(window.location.search);
    const oauthCode = params.get('oauth_code');
    const oauthError = params.get('oauth_error');

    // Remove the code from the address bar/history right away
    window.history.replaceState({}, '', '/oauth-callback');

    if (oauthError || !oauthCode) {
      const message = oauthError || 'Facebook login did not complete. Please try again.';
      if (isAuthenticated) {
        navigate(`/profile?oauth_error=${encodeURIComponent(message)}`, { replace: true });
      } else {
        navigate(`/login?oauth_error=${encodeURIComponent(message)}`, { replace: true });
      }
      return;
    }

    loginWithOAuthCode(oauthCode)
      .then((data) => {
        navigate(data?.mode === 'link' ? '/profile' : '/dashboard', { replace: true });
      })
      .catch((err) => {
        setError(err.message || 'Facebook login failed. Please try again.');
      });
  }, []);

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 text-white p-6">
      <div className="max-w-sm w-full text-center space-y-4 p-8 rounded-3xl bg-white/5 border border-white/10">
        {error ? (
          <>
            <h1 className="text-lg font-bold">Facebook login failed</h1>
            <p className="text-sm text-slate-300">{error}</p>
            <button
              type="button"
              onClick={() => navigate('/login', { replace: true })}
              className="px-4 py-2 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-sm font-bold"
            >
              Back to login
            </button>
          </>
        ) : (
          <>
            <div className="mx-auto w-10 h-10 rounded-full border-4 border-[#1877F2] border-t-transparent animate-spin" />
            <h1 className="text-lg font-bold">Signing you in with Facebook…</h1>
            <p className="text-sm text-slate-400">Syncing your profile and Facebook Pages.</p>
          </>
        )}
      </div>
    </div>
  );
}
