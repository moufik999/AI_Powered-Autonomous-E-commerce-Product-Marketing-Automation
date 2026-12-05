/**
 * Pull-string lightbulb theme toggle (same look as the dashboard's top-right button).
 */

import React from 'react';
import { FaLightbulb, FaRegLightbulb } from 'react-icons/fa';

export default function ThemeBulbToggle({ theme, onToggle, className = '' }) {
  return (
    <div className={`flex flex-col items-center ${className}`}>
      <div className="w-0.5 h-8 md:h-10 bg-gray-400 dark:bg-gray-600" />
      <button
        type="button"
        onClick={onToggle}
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
  );
}
