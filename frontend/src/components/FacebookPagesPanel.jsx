/**
 * OmniMarket AI - Facebook Pages Panel
 * Lists the logged-in user's Facebook Pages (fetched via Graph API /me/accounts)
 * and lets them choose which Page automated posts are published to.
 */

import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { startFacebookOAuth } from '../hooks/useOAuthFlow';

const FacebookIcon = ({ className = 'w-4 h-4' }) => (
  <svg className={`${className} shrink-0`} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
  </svg>
);

export default function FacebookPagesPanel({ compact = false }) {
  const { user, facebookPages, selectedPage, selectFacebookPage, refreshFacebookPages } = useAuth();
  const [busyPageId, setBusyPageId] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });

  const isConnected = Boolean(user?.facebookConnected || user?.facebookId);

  useEffect(() => {
    // Surface errors from a failed "Connect Facebook" round-trip (?oauth_error=...)
    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get('oauth_error');
    if (oauthError) {
      setMessage({ type: 'error', text: oauthError });
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  const handleConnect = async () => {
    setConnecting(true);
    setMessage({ type: '', text: '' });
    try {
      await startFacebookOAuth('link');
    } catch (err) {
      setMessage({ type: 'error', text: err.message || 'Unable to connect Facebook.' });
      setConnecting(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    setMessage({ type: '', text: '' });
    try {
      const res = await refreshFacebookPages();
      const count = (res?.pages || []).length;
      setMessage({ type: 'success', text: `${count} Facebook Page${count === 1 ? '' : 's'} loaded.` });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err.data?.code === 'FB_TOKEN_EXPIRED'
          ? 'Your Facebook session expired. Click "Reconnect Facebook" to continue.'
          : err.message || 'Could not refresh Facebook Pages.'
      });
    } finally {
      setRefreshing(false);
    }
  };

  const handleSelect = async (pageId) => {
    if (pageId === selectedPage?.pageId) return;
    setBusyPageId(pageId);
    setMessage({ type: '', text: '' });
    try {
      await selectFacebookPage(pageId);
    } catch (err) {
      setMessage({ type: 'error', text: err.message || 'Could not select this Page.' });
    } finally {
      setBusyPageId(null);
    }
  };

  return (
    <div className="p-5 sm:p-6 rounded-3xl bg-white shadow-sm border border-gray-200 dark:bg-white/5 dark:backdrop-blur-md dark:border-white/10 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#1877F2]/15 border border-[#1877F2]/30 flex items-center justify-center text-[#1877F2]">
            <FacebookIcon className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-gray-900 dark:text-white">Facebook Pages</h3>
            <p className="text-xs text-gray-600 dark:text-gray-400">
              {selectedPage
                ? <>Automated posts publish to <span className="font-semibold text-gray-900 dark:text-white">{selectedPage.name}</span></>
                : isConnected
                  ? 'Select the Page your automated posts should go to.'
                  : 'Connect Facebook to load the Pages you manage.'}
            </p>
          </div>
        </div>

        <div className="flex gap-2">
          {isConnected && (
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 border border-gray-200 text-gray-800 dark:bg-white/10 dark:hover:bg-white/20 dark:border-white/10 dark:text-white text-xs font-semibold transition disabled:opacity-50"
            >
              {refreshing ? 'Refreshing…' : '🔄 Refresh Pages'}
            </button>
          )}
          <button
            type="button"
            onClick={handleConnect}
            disabled={connecting}
            className="px-3 py-2 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-bold transition disabled:opacity-60 flex items-center gap-1.5"
          >
            <FacebookIcon className="w-3.5 h-3.5" />
            {connecting ? 'Redirecting…' : isConnected ? 'Reconnect Facebook' : 'Connect with Facebook'}
          </button>
        </div>
      </div>

      {message.text && (
        <div
          className={`text-xs px-3 py-2 rounded-xl border ${
            message.type === 'error'
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          {message.text}
        </div>
      )}

      {isConnected && facebookPages.length === 0 && (
        <p className="text-xs text-gray-600 dark:text-gray-400">
          No Pages found. Make sure you manage at least one Facebook Page and allowed Page access
          when logging in, then click "Reconnect Facebook".
        </p>
      )}

      {facebookPages.length > 0 && (
        <ul className={`grid gap-3 ${compact ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
          {facebookPages.map((page) => {
            const isSelected = page.pageId === selectedPage?.pageId;
            return (
              <li key={page.pageId}>
                <button
                  type="button"
                  onClick={() => handleSelect(page.pageId)}
                  disabled={Boolean(busyPageId) || page.canPost === false}
                  className={[
                    'w-full text-left p-3 rounded-2xl border flex items-center gap-3 transition',
                    isSelected
                      ? 'border-[#1877F2] bg-[#1877F2]/10 shadow-[0_0_12px_rgba(24,119,242,0.25)]'
                      : 'border-gray-200 hover:border-gray-300 bg-gray-50 dark:bg-white/5 dark:border-white/10 dark:hover:border-white/30',
                    page.canPost === false ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                  ].join(' ')}
                >
                  {page.picture ? (
                    <img src={page.picture} alt="" className="w-10 h-10 rounded-xl object-cover shrink-0" />
                  ) : (
                    <div className="w-10 h-10 rounded-xl bg-[#1877F2]/20 text-[#1877F2] flex items-center justify-center font-bold shrink-0">
                      {(page.name || 'P').slice(0, 1)}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-gray-900 dark:text-white truncate">{page.name}</div>
                    <div className="text-[11px] text-gray-600 dark:text-gray-400 truncate">
                      {page.category || 'Facebook Page'} · ID {page.pageId}
                      {page.canPost === false && ' · no posting permission'}
                    </div>
                  </div>
                  <span
                    className={`w-4 h-4 rounded-full border-2 shrink-0 ${
                      isSelected ? 'border-[#1877F2] bg-[#1877F2]' : 'border-gray-400 dark:border-gray-500'
                    }`}
                  />
                  {busyPageId === page.pageId && <span className="text-[11px] text-gray-500">Saving…</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
