/**
 * OmniMarket AI - My Profile View
 * Shows the logged-in user's synced profile (Facebook name, avatar, Facebook User ID)
 * and their connected Facebook Pages with Page selection.
 */

import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import FacebookPagesPanel from './FacebookPagesPanel';

const getInitials = (name, email) => {
  const source = (name || email || 'M').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
};

export default function MyProfileView({ userEmail, role = 'Merchant', onSignOut }) {
  const navigate = useNavigate();
  const { logout, user, refreshProfile, selectedPage } = useAuth();
  const [avatarLoadError, setAvatarLoadError] = useState(false);

  useEffect(() => {
    if (refreshProfile) {
      refreshProfile();
    }
  }, []);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [user?.avatar]);

  const handleSignOut = () => {
    if (onSignOut) {
      onSignOut();
    } else {
      logout();
      navigate('/login');
    }
  };

  const resolvedEmail = user?.email || userEmail || localStorage.getItem('userEmail') || '';
  const resolvedRole = user?.role || role || localStorage.getItem('userRole') || 'Merchant';
  const resolvedName = user?.name || (resolvedEmail ? resolvedEmail.split('@')[0] : 'Merchant User');
  const isFacebookConnected = user?.authProvider === 'facebook' || Boolean(user?.facebookId);
  const showAvatarImage = Boolean(user?.avatar) && !avatarLoadError;
  const initials = getInitials(user?.name, resolvedEmail);

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      {/* Header */}
      <div className="pb-4 border-b border-gray-200 dark:border-white/10 flex items-center justify-between">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/20 text-blue-600 dark:text-blue-300 text-xs font-semibold mb-2">
            <span>👤</span> Authenticated Session
          </div>
          <h2 className="text-2xl font-black text-gray-900 dark:text-white tracking-tight">
            My Profile
          </h2>
          <p className="text-gray-700 dark:text-gray-300 text-xs sm:text-sm mt-1">
            Current active login session details and merchant authentication status.
          </p>
        </div>
      </div>

      {/* Profile Card */}
      <div className="p-6 sm:p-8 rounded-3xl bg-white shadow-sm border border-gray-200 dark:bg-white/5 dark:backdrop-blur-md dark:border-white/10 dark:shadow-2xl space-y-6">
        {/* User Avatar & Identity */}
        <div className="flex items-center gap-4 pb-6 border-b border-gray-200 dark:border-white/10">
          {showAvatarImage ? (
            <img
              src={user.avatar}
              alt={resolvedName}
              onError={() => setAvatarLoadError(true)}
              className="w-16 h-16 rounded-2xl object-cover border border-gray-200 dark:border-white/20 shadow-xl shrink-0"
            />
          ) : (
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-cyan-500 via-blue-600 to-indigo-600 flex items-center justify-center text-white text-xl font-bold shadow-xl shrink-0">
              {initials}
            </div>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base sm:text-lg font-bold text-gray-900 dark:text-white truncate">
                {resolvedName}
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                Active
              </span>
              {isFacebookConnected && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#1877F2]/15 text-[#1877F2] dark:text-[#60A5FA] border border-[#1877F2]/30">
                  <svg className="w-3 h-3 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                  </svg>
                  Connected via Facebook
                </span>
              )}
            </div>
            <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5 truncate">
              {resolvedEmail}
            </p>
            <p className="text-xs text-gray-700 dark:text-gray-300 mt-0.5">
              Role: <span className="text-cyan-600 dark:text-cyan-400 font-semibold">{resolvedRole}</span> • Session: Valid
            </p>
          </div>
        </div>

        {/* Session Metadata Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 hover:bg-gray-100 hover:shadow-sm dark:bg-white/5 dark:backdrop-blur-md dark:border-white/10 space-y-1 transition-all duration-300 dark:hover:bg-white/10 dark:hover:shadow-[0_0_15px_rgba(255,255,255,0.05)]">
            <span className="text-[10px] font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider block">
              Full Name
            </span>
            <span className="font-semibold text-gray-900 dark:text-white break-words">
              {resolvedName}
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 hover:bg-gray-100 hover:shadow-sm dark:bg-white/5 dark:backdrop-blur-md dark:border-white/10 space-y-1 transition-all duration-300 dark:hover:bg-white/10 dark:hover:shadow-[0_0_15px_rgba(255,255,255,0.05)]">
            <span className="text-[10px] font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider block">
              Email Address
            </span>
            <span className="font-semibold text-gray-900 dark:text-white break-all">
              {resolvedEmail || 'Not available'}
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 hover:bg-gray-100 hover:shadow-sm dark:bg-white/5 dark:backdrop-blur-md dark:border-white/10 space-y-1 transition-all duration-300 dark:hover:bg-white/10 dark:hover:shadow-[0_0_15px_rgba(255,255,255,0.05)]">
            <span className="text-[10px] font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider block">
              Access Role
            </span>
            <span className="font-semibold text-cyan-600 dark:text-cyan-300">
              {resolvedRole}
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 hover:bg-gray-100 hover:shadow-sm dark:bg-white/5 dark:backdrop-blur-md dark:border-white/10 space-y-1 transition-all duration-300 dark:hover:bg-white/10 dark:hover:shadow-[0_0_15px_rgba(255,255,255,0.05)]">
            <span className="text-[10px] font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider block">
              Authentication Type
            </span>
            <span className="font-semibold text-gray-900 dark:text-white">
              {isFacebookConnected ? 'Facebook OAuth 2.0 (JWT)' : 'JWT Bearer Token Session'}
            </span>
          </div>

          {isFacebookConnected && (
            <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 hover:bg-gray-100 hover:shadow-sm dark:bg-white/5 dark:backdrop-blur-md dark:border-white/10 space-y-1 transition-all duration-300 dark:hover:bg-white/10 dark:hover:shadow-[0_0_15px_rgba(255,255,255,0.05)]">
              <span className="text-[10px] font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider block">
                Facebook User ID
              </span>
              <span className="font-mono font-semibold text-gray-900 dark:text-white break-all">
                {user?.facebookId || 'Connected'}
              </span>
            </div>
          )}

          <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 hover:bg-gray-100 hover:shadow-sm dark:bg-white/5 dark:backdrop-blur-md dark:border-white/10 space-y-1 transition-all duration-300 dark:hover:bg-white/10 dark:hover:shadow-[0_0_15px_rgba(255,255,255,0.05)]">
            <span className="text-[10px] font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider block">
              Connected Page
            </span>
            {selectedPage ? (
              <span className="font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                {selectedPage.name}
              </span>
            ) : (
              <span className="font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                No Page selected
              </span>
            )}
          </div>
        </div>

        {/* Facebook Pages: load & select the Page used for automated posting */}
        <FacebookPagesPanel />

        {/* Sign Out Action */}
        <div className="pt-4 border-t border-gray-200 dark:border-white/10 flex items-center justify-between">
          <span className="text-xs text-gray-700 dark:text-gray-300">
            Terminate current session on this device
          </span>
          <button
            onClick={handleSignOut}
            className="px-4 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-600 dark:text-rose-300 hover:text-rose-700 dark:hover:text-rose-200 text-xs font-semibold transition flex items-center gap-2"
          >
            <span>🚪</span>
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );
}
