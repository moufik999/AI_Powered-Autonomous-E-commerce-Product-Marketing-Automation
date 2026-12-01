/**
 * OmniMarket AI - Authentication Context
 * Global state management for authentication tokens, user email, role, and logout.
 */

import React, { createContext, useState, useEffect } from 'react';
import { authService } from '../services/authService';
import { STORAGE_KEYS } from '../utils/constants';

export const AuthContext = createContext(null);

const USER_PROFILE_STORAGE_KEY = 'userProfile';

const decodeJwtPayload = (jwtToken) => {
  try {
    const base64Url = jwtToken.split('.')[1];
    if (!base64Url) return null;
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => `%${(`00${c.charCodeAt(0).toString(16)}`).slice(-2)}`)
        .join('')
    );
    return JSON.parse(jsonPayload);
  } catch {
    return null;
  }
};

const captureUrlToken = () => {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const urlToken = params.get('token');
  if (!urlToken) return null;

  localStorage.setItem(STORAGE_KEYS.TOKEN, urlToken);
  const decoded = decodeJwtPayload(urlToken);
  if (decoded?.email) {
    localStorage.setItem(STORAGE_KEYS.USER_EMAIL, decoded.email);
  }
  if (decoded?.role) {
    localStorage.setItem(STORAGE_KEYS.USER_ROLE, decoded.role);
  }

  params.delete('token');
  const remaining = params.toString();
  const cleanUrl = `${window.location.pathname}${remaining ? `?${remaining}` : ''}${window.location.hash || ''}`;
  window.history.replaceState({}, '', cleanUrl);
  return urlToken;
};

export const AuthProvider = ({ children }) => {
  const [token, setToken] = useState(() => {
    const captured = captureUrlToken();
    return captured || localStorage.getItem(STORAGE_KEYS.TOKEN) || null;
  });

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
    if (Array.isArray(data.facebookPages)) {
      localStorage.setItem('facebookPages', JSON.stringify(data.facebookPages));
    }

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
        persistUserProfile(res.user);
        return res.user;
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

  const logout = () => {
    localStorage.removeItem(STORAGE_KEYS.TOKEN);
    localStorage.removeItem(STORAGE_KEYS.USER_EMAIL);
    localStorage.removeItem(STORAGE_KEYS.USER_ROLE);
    localStorage.removeItem(USER_PROFILE_STORAGE_KEY);
    localStorage.removeItem('facebookPages');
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
        logout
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

