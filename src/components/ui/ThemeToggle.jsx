import React from 'react';
import { Sun, Moon } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';

/**
 * Compact Sun/Moon Theme Toggle Button.
 * Passes the click/keyboard event to ThemeContext so the circular reveal
 * originates from the exact center of the toggle button.
 */
export default function ThemeToggle({ className = '' }) {
  const { isDark, toggleTheme } = useTheme();

  return (
    <button
      type="button"
      onClick={(e) => toggleTheme(e)}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      aria-pressed={isDark}
      title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
      data-testid="theme-toggle-button"
      className={`relative inline-flex items-center justify-center w-9 h-9 rounded-[6px] border border-gray-200 bg-white text-gray-600 hover:text-gray-900 hover:bg-gray-100 transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ed1c24] focus-visible:ring-offset-1 shrink-0 overflow-hidden ${className}`}
    >
      <span className="relative w-4 h-4 flex items-center justify-center">
        <Sun
          aria-hidden="true"
          className="w-4 h-4 text-amber-500 absolute transition-transform duration-200 ease-out motion-reduce:transition-none opacity-0 -rotate-90 scale-50 dark:opacity-100 dark:rotate-0 dark:scale-100"
        />
        <Moon
          aria-hidden="true"
          className="w-4 h-4 text-slate-600 absolute transition-transform duration-200 ease-out motion-reduce:transition-none opacity-100 rotate-0 scale-100 dark:opacity-0 dark:rotate-90 dark:scale-50"
        />
      </span>
    </button>
  );
}
