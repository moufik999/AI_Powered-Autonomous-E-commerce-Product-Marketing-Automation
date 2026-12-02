/**
 * OmniMarket AI - Frontend Constants
 */

// Local dev (`npm run dev`) talks to the local backend unless VITE_API_URL is set,
// so Facebook login uses the FB_APP_ID/FB_APP_SECRET from backend/.env.
// Production builds fall back to the deployed backend.
export const API_BASE_URL =
  (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '') ||
  (import.meta.env.DEV ? 'http://localhost:5000/api' : 'https://ai-powered-autonomous-server-1.vercel.app/api');

export const STORAGE_KEYS = {
  TOKEN: 'token',
  USER_EMAIL: 'userEmail',
  USER_ROLE: 'userRole'
};

export const PLATFORMS = {
  FACEBOOK: 'Facebook',
  INSTAGRAM: 'Instagram',
  TWITTER: 'Twitter'
};

export const TONES = [
  'Engaging & High-Converting',
  'Urgent & Promotional',
  'Casual & Friendly',
  'Professional & Informative',
  'Storytelling & Relatable'
];
