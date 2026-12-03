import { request } from './api';

const query = ({ pageId = '', days = 30 } = {}) => {
  const params = new URLSearchParams({ days: String(days), tz: String(new Date().getTimezoneOffset()), _t: String(Date.now()) });
  if (pageId) params.set('pageId', pageId);
  return params.toString();
};

export const analyticsService = {
  getOverview: (opts) => request(`/analytics/overview?${query(opts)}`, { method: 'GET', cache: 'no-store' }),
  getAiReport: ({ lang = 'en', fresh = false, ...opts } = {}) =>
    request(`/analytics/ai-report?${query(opts)}&lang=${lang}${fresh ? '&fresh=1' : ''}`, { method: 'GET', cache: 'no-store' }),
  getPageInsights: (opts) => request(`/analytics/page-insights?${query(opts)}`, { method: 'GET', cache: 'no-store' }),
  getRepostSuggestions: ({ pageId = '' } = {}) =>
    request(`/analytics/repost-suggestions?${new URLSearchParams(pageId ? { pageId, _t: String(Date.now()) } : { _t: String(Date.now()) })}`, { method: 'GET', cache: 'no-store' }),
  dismissRepost: (postId) => request(`/analytics/repost-suggestions/${encodeURIComponent(postId)}/dismiss`, { method: 'POST', body: '{}' }),
  markReposted: (postId) => request(`/analytics/repost-suggestions/${encodeURIComponent(postId)}/reposted`, { method: 'POST', body: '{}' }),
  refreshStats: ({ pageId = '' } = {}) =>
    request('/analytics/refresh', { method: 'POST', body: JSON.stringify({ pageId }) })
};
