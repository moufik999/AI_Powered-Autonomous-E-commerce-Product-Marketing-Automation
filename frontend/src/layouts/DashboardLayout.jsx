/**
 * OmniMarket AI - Persistent Dashboard Layout
 * Architecture:
 * - Left Sidebar (Permanent, fixed, full-height 100vh): Always visible on desktop with HamburgerMenu inside it.
 * - Right Content Area (Flexible): Glassmorphism container with backdrop blur,
 *   rendering active routes via <Outlet />.
 *
 * Preserved features:
 * - Light/Dark mode toggle (pull-string lightbulb, top-right)
 * - Sidebar background colour, glassmorphism/transparent-grey effects
 * - Text colours and hover effects on menu items
 * - Menu items: Dashboard, AI Post Generator, Photocard, All Posts, My Profile, Sign Out
 */

import React, { useState, useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { FaLightbulb, FaRegLightbulb } from 'react-icons/fa';
import HamburgerMenu from '../components/HamburgerMenu';
import { analyticsService } from '../services/analyticsService';
import { facebookService } from '../services/facebookService';
import { reconnectLevel } from '../utils/connectionHealth';

export default function DashboardLayout({ userEmail, onSignOut }) {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('theme', theme);
    } catch {
      /* storage unavailable: theme just won't persist */
    }
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  // Mobile: the menu is a slide-in drawer instead of a full-screen block above the content
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  // Number of low-engagement posts waiting to be reposted (badge on Dashboard)
  const [repostCount, setRepostCount] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () =>
      analyticsService
        .getRepostSuggestions()
        .then((res) => { if (alive) setRepostCount(res?.data?.total || 0); })
        .catch(() => {});
    load();
    window.addEventListener('repost-suggestions-changed', load);
    return () => { alive = false; window.removeEventListener('repost-suggestions-changed', load); };
  }, [location.pathname]);

  // Facebook reconnect reminder: turns the Connection Health menu item amber
  // when the login ends within 7 days and red once it (or a Page) stops working.
  const [healthAlert, setHealthAlert] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      facebookService
        .getConnectionHealth()
        .then((res) => { if (alive) setHealthAlert(reconnectLevel(res?.data)); })
        .catch(() => {});
    load();
    window.addEventListener('connection-health-changed', load);
    return () => { alive = false; window.removeEventListener('connection-health-changed', load); };
  }, [location.pathname]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  return (
    <div className="relative min-h-screen flex flex-col md:flex-row bg-[#F8F7F4] dark:bg-gradient-to-br dark:from-zinc-900 dark:to-black text-gray-700 dark:text-white font-sans transition-colors duration-300">

      {/* ── Mobile top bar (menu button) ──────────────────────────────────── */}
      <div className="md:hidden sticky top-0 z-30 flex items-center gap-3 px-4 h-14 bg-[#F8F7F4]/90 dark:bg-black/70 backdrop-blur border-b border-gray-200 dark:border-white/10">
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label={repostCount ? `Open menu, ${repostCount} posts to repost` : 'Open menu'}
          className="relative w-10 h-10 -ml-2 rounded-xl flex items-center justify-center text-gray-800 dark:text-gray-100 hover:bg-black/5 dark:hover:bg-white/10"
        >
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <line x1="3" y1="6" x2="19" y2="6" />
            <line x1="3" y1="11" x2="19" y2="11" />
            <line x1="3" y1="16" x2="19" y2="16" />
          </svg>
          {healthAlert && <span className={`absolute top-1.5 left-1.5 w-2.5 h-2.5 rounded-full ring-2 ring-[#F8F7F4] dark:ring-black ${healthAlert === 'bad' ? 'bg-rose-600' : 'bg-amber-500'}`} />}
          {repostCount > 0 && <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-rose-600 ring-2 ring-[#F8F7F4] dark:ring-black" />}
        </button>
        <span className="font-black tracking-tight text-gray-900 dark:text-white">OmniMarket AI</span>
      </div>

      {/* Mobile backdrop */}
      {menuOpen && (
        <div className="md:hidden fixed inset-0 z-40 bg-black/50" onClick={() => setMenuOpen(false)} aria-hidden="true" />
      )}

      {/* ── Sidebar: fixed on desktop, slide-in drawer on mobile ─────────── */}
      <aside
        className={`fixed top-0 left-0 h-screen w-[292px] max-w-[85vw] z-50 p-4 flex flex-col shrink-0 transition-transform duration-300 md:translate-x-0 md:z-40 ${
          menuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <HamburgerMenu onSignOut={onSignOut} onClose={() => setMenuOpen(false)} badges={{ dashboard: repostCount }} alerts={{ 'connection-health': healthAlert }} />
      </aside>

      {/* ── Pull-String Lightbulb Button (Top-Right, unchanged) ───────────── */}
      <div className="absolute top-0 right-6 md:right-10 z-30 md:z-50 flex flex-col items-center">
        {/* Vertical String */}
        <div className="w-0.5 h-10 bg-gray-400 dark:bg-gray-600" />
        {/* Pull Button */}
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Toggle theme"
          className="transition-transform duration-200 active:translate-y-4 focus:outline-none cursor-pointer flex items-center justify-center p-1"
        >
          {theme === 'light' ? (
            <FaLightbulb className="w-6 h-6 text-yellow-500 drop-shadow-[0_0_10px_rgba(234,179,8,0.8)]" />
          ) : (
            <FaRegLightbulb className="w-6 h-6 text-gray-500" />
          )}
        </button>
      </div>

      {/* ── Main Content Area ─────────────────────────────────────────────── */}
      <div className="flex-1 min-w-0 md:ml-[292px] p-4 sm:p-6 lg:p-8 flex justify-center">
        <div className="w-full max-w-[1550px]">
          <main className="w-full bg-white shadow-sm border border-gray-200 dark:bg-white/5 dark:backdrop-blur-xl dark:border-white/10 dark:shadow-2xl rounded-3xl p-5 sm:p-8 min-h-[580px] transition-colors duration-300">
            <Outlet context={{ userEmail, theme, setTheme, toggleTheme }} />
          </main>
        </div>
      </div>
    </div>
  );
}
