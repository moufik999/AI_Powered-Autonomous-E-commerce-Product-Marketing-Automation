/**
 * OmniMarket AI - Social Authentication Buttons
 * Primary: Continue with Facebook (requests page management permissions via backend OAuth)
 * Secondary: Continue with Google
 */

import React from 'react';

export default function SocialAuthButtons({
  onFacebookClick,
  onGoogleClick,
  loadingProvider = null,
  disabled = false,
  dividerText = 'OR SIGN IN WITH EMAIL'
}) {
  const isBusy = disabled || Boolean(loadingProvider);

  return (
    <div>
      <div className="space-y-3">
        {/* Primary Social Button: Facebook */}
        <button
          type="button"
          onClick={onFacebookClick}
          disabled={isBusy}
          className="w-full py-3 px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] border border-[#1877F2] text-white font-bold text-sm shadow-lg shadow-[#1877F2]/25 transition active:scale-[0.99] disabled:opacity-60 cursor-pointer flex items-center justify-center gap-2.5"
        >
          <svg
            className="w-5 h-5 shrink-0"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
          </svg>
          <span>
            {loadingProvider === 'facebook' ? 'Connecting to Facebook...' : 'Continue with Facebook'}
          </span>
        </button>

        {/* Secondary Social Button: Google */}
        <button
          type="button"
          onClick={onGoogleClick}
          disabled={isBusy}
          className="w-full py-2.5 px-4 rounded-xl bg-slate-950/80 hover:bg-slate-800/80 border border-slate-700 hover:border-slate-600 text-slate-200 font-semibold text-sm transition active:scale-[0.99] disabled:opacity-60 cursor-pointer flex items-center justify-center gap-2.5"
        >
          <svg
            className="w-4 h-4 shrink-0"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
            />
          </svg>
          <span>
            {loadingProvider === 'google' ? 'Connecting to Google...' : 'Continue with Google'}
          </span>
        </button>
      </div>

      {/* Subtle Horizontal Divider */}
      <div className="relative my-5 flex items-center">
        <div className="flex-1 border-t border-slate-800" />
        <span className="px-3 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
          {dividerText}
        </span>
        <div className="flex-1 border-t border-slate-800" />
      </div>
    </div>
  );
}
