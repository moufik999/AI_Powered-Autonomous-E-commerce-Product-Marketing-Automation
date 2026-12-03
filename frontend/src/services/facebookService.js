/**
 * OmniMarket AI - Frontend Facebook Service
 */

import { request } from './api';

export const facebookService = {
  // Publish post to the logged-in user's selected Facebook Page
  publishPost: async ({ caption, imageUrl = null, extraImageUrls = [], platform = 'Facebook', pageId = null }) => {
    return request('/facebook/publish', {
      method: 'POST',
      body: JSON.stringify({ caption, imageUrl, platform, ...(extraImageUrls.length ? { extraImageUrls } : {}), ...(pageId ? { pageId } : {}) })
    });
  },

  // List the user's connected Facebook Pages (no tokens)
  getPages: async () => {
    return request('/facebook/pages', { method: 'GET' });
  },

  // Re-fetch Pages from Facebook (/me/accounts)
  refreshPages: async () => {
    return request('/facebook/pages/refresh', { method: 'POST' });
  },

  // Choose which Page automated posts go to
  selectPage: async (pageId) => {
    return request('/facebook/pages/selected', {
      method: 'PUT',
      body: JSON.stringify({ pageId })
    });
  },

  // Remove stored Facebook tokens/pages from the account
  disconnect: async () => {
    return request('/facebook/connection', { method: 'DELETE' });
  },

  // Token expiry, permissions, Meta API usage and recent failed calls
  getConnectionHealth: async ({ fresh = false } = {}) => {
    return request(`/facebook/connection-health${fresh ? '?fresh=1' : ''}`, { method: 'GET' });
  },

  // Check Facebook Page connection status
  getPageStatus: async () => {
    return request('/facebook/status', {
      method: 'GET'
    });
  },

  // Get past published marketing posts
  getHistory: async () => {
    return request('/facebook/history', {
      method: 'GET'
    });
  },

  // (Re)subscribe a Page to the app's webhooks (comments + Messenger)
  subscribePage: async (pageId) => {
    return request(`/facebook/pages/${encodeURIComponent(pageId)}/subscribe`, { method: 'POST' });
  },

  // Auto-reply settings + stats for one Page
  getAutoReplyRules: async (pageId) => {
    return request(`/facebook/auto-reply-rules?pageId=${encodeURIComponent(pageId)}`, { method: 'GET' });
  },

  // Save toggles and reply texts for one Page
  updateAutoReplyRules: async (pageId, rules) => {
    return request('/facebook/auto-reply-rules', {
      method: 'PUT',
      body: JSON.stringify({ ...rules, pageId })
    });
  },

  // Preview what the automation would send (no message is sent)
  testSimulateWebhook: async (pageId, { type, testMessage, senderName }) => {
    return request('/facebook/test-webhook', {
      method: 'POST',
      body: JSON.stringify({ pageId, type, testMessage, senderName })
    });
  }
};

export default facebookService;
