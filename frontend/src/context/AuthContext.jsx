/**
 * OmniMarket AI - Authentication Context
 * Global state management for authentication tokens, user profile (incl. synced
 * Facebook name/avatar/id), the user's connected Facebook Pages and the selected Page.
 */

import React, { createContext, useState, useEffect } from 'react';
import { authService } from '../services/authService';
import { facebookService } from '../services/facebookService';
import { STORAGE_KEYS } from '../utils/constants';

export const AuthContext = createContext(null);

const USER_PROFILE_STORAGE_KEY = 'userProfile';

const FACEBOOK_PAGES_STORAGE_KEY = 'facebookPages';

const readStoredPages = () => {
  try {
    const raw = localStorage.getItem(FACEBOOK_PAGES_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const AuthProvider = ({ children }) => {
  const [token, setToken] = useState(() => localStorage.getItem(STORAGE_KEYS.TOKEN) || null);
  const [facebookPages, setFacebookPages] = useState(readStoredPages);

  const [user, setUser] = useState(() => {
    try {
      const savedProfile = localStorage.getItem(USER_PROFILE_STORAGE_KEY);
      if (savedProfile) {
        return JSON.parse(savedProfile);
      }
    } catch {
      // ignore malformed storage
    }
    const savedEmail = localStorage.getItem(STORAGE_KEYS.USER_EMAIL);
    const savedRole = localStorage.getItem(STORAGE_KEYS.USER_ROLE) || 'Merchant';
    return savedEmail ? { email: savedEmail, role: savedRole } : null;
  });

  const [loading, setLoading] = useState(false);

  const persistFacebookPages = (pages) => {
    if (!Array.isArray(pages)) return;
    localStorage.setItem(FACEBOOK_PAGES_STORAGE_KEY, JSON.stringify(pages));
    setFacebookPages(pages);
  };

  const persistUserProfile = (userObj) => {
    if (!userObj) return;
    if (userObj.email) {
      localStorage.setItem(STORAGE_KEYS.USER_EMAIL, userObj.email);
    }
    localStorage.setItem(STORAGE_KEYS.USER_ROLE, userObj.role || 'Merchant');
    localStorage.setItem(USER_PROFILE_STORAGE_KEY, JSON.stringify(userObj));
    setUser(userObj);
  };

  const persistSession = (data, fallbackEmail) => {
    const userObj = data.user || { email: fallbackEmail, role: 'Merchant' };

    localStorage.setItem(STORAGE_KEYS.TOKEN, data.token);
    persistFacebookPages(Array.isArray(data.facebookPages) ? data.facebookPages : []);

    setToken(data.token);
    persistUserProfile(userObj);
    return data;
  };

  const refreshProfile = async () => {
    const activeToken = token || localStorage.getItem(STORAGE_KEYS.TOKEN);
    if (!activeToken) return null;

    try {
      const res = await authService.getProfile();
      if (res?.user) {
        const { facebookPages: pages, ...profile } = res.user;
        persistUserProfile(profile);
        persistFacebookPages(pages || []);
        return profile;
      }
      return null;
    } catch (err) {
      if (err?.status === 401) {
        logout();
      }
      return null;
    }
  };

  useEffect(() => {
    if (token) {
      refreshProfile();
    }
  }, [token]);

  const login = async (email, password) => {
    setLoading(true);
    try {
      const data = await authService.login(email, password);
      return persistSession(data, email);
    } finally {
      setLoading(false);
    }
  };

  const register = async (email, password) => {
    setLoading(true);
    try {
      const data = await authService.register(email, password);
      return persistSession(data, email);
    } finally {
      setLoading(false);
    }
  };

  const loginWithOAuthCode = async (code) => {
    setLoading(true);
    try {
      const data = await authService.exchangeOAuthCode(code);
      return persistSession(data, data?.user?.email);
    } finally {
      setLoading(false);
    }
  };

  // Apply a { pages, selectedPageId } response from the Facebook page endpoints
  const applyPagesResponse = (res) => {
    const pages = res?.pages || res?.data?.pages || [];
    const selectedPageId = res?.selectedPageId ?? res?.data?.selectedPageId ?? null;
    persistFacebookPages(pages);
    setUser((prev) => {
      const next = { ...(prev || {}), selectedFacebookPageId: selectedPageId };
      localStorage.setItem(USER_PROFILE_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
    return res;
  };

  const selectFacebookPage = async (pageId) => applyPagesResponse(await facebookService.selectPage(pageId));

  const refreshFacebookPages = async () => applyPagesResponse(await facebookService.refreshPages());

  const disconnectFacebook = async () => {
    const res = applyPagesResponse(await facebookService.disconnect());
    await refreshProfile();
    return res;
  };

  const selectedPage =
    facebookPages.find((p) => p.pageId === user?.selectedFacebookPageId) || null;

  const logout = () => {
    localStorage.removeItem(STORAGE_KEYS.TOKEN);
    localStorage.removeItem(STORAGE_KEYS.USER_EMAIL);
    localStorage.removeItem(STORAGE_KEYS.USER_ROLE);
    localStorage.removeItem(USER_PROFILE_STORAGE_KEY);
    localStorage.removeItem(FACEBOOK_PAGES_STORAGE_KEY);
    setFacebookPages([]);
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: Boolean(token),
        loading,
        login,
        register,
        loginWithOAuthCode,
        refreshProfile,
        logout,
        facebookPages,
        selectedPage,
        selectFacebookPage,
        refreshFacebookPages,
        disconnectFacebook
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = React.useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

