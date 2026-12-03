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
import { Outlet } from 'react-router-dom';
import { FaLightbulb, FaRegLightbulb } from 'react-icons/fa';
import HamburgerMenu from '../components/HamburgerMenu';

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

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  return (
    <div className="relative min-h-screen flex flex-col md:flex-row bg-[#F8F7F4] dark:bg-gradient-to-br dark:from-zinc-900 dark:to-black text-gray-700 dark:text-white font-sans transition-colors duration-300">

      {/* ── Permanent Fixed Full-Height Left Sidebar ──────────────────────── */}
      <aside className="w-full md:fixed md:top-0 md:left-0 md:h-screen md:w-[292px] z-40 p-4 pt-14 md:pt-4 flex flex-col shrink-0">
        <HamburgerMenu onSignOut={onSignOut} />
      </aside>

      {/* ── Pull-String Lightbulb Button (Top-Right, unchanged) ───────────── */}
      <div className="absolute top-0 right-10 z-50 flex flex-col items-center">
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
