/**
 * OmniMarket AI - Frontend Authentication Service
 */

import { request } from './api';

export const authService = {
  login: async (email, password) => {
    return request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
  },

  register: async (email, password) => {
    return request('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
  },

  // mode = 'link' connects Facebook to the currently logged-in account
  getOAuthUrl: async (provider, returnTo, mode) => {
    const params = new URLSearchParams();
    if (returnTo) params.set('returnTo', returnTo);
    if (mode) params.set('mode', mode);
    const qs = params.toString();
    return request(`/auth/${provider}/url${qs ? `?${qs}` : ''}`, {
      method: 'GET'
    });
  },

  exchangeOAuthCode: async (code) => {
    return request('/auth/oauth/exchange', {
      method: 'POST',
      body: JSON.stringify({ code })
    });
  },

  getProfile: async () => {
    return request('/auth/me', {
      method: 'GET'
    });
  }
};

export default authService;
