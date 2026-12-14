import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { flushSync } from 'react-dom';
import {
  THEME_STORAGE_KEY,
  THEME_TRANSITION_DURATION_MS,
  resolveInitialTheme,
  computeMaxCircleRadius,
} from '../utils/themeUtils';

export { THEME_STORAGE_KEY, THEME_TRANSITION_DURATION_MS, resolveInitialTheme, computeMaxCircleRadius };

export const ThemeContext = createContext({
  theme: 'light',
  isDark: false,
  isTransitioning: false,
  setTheme: () => {},
  toggleTheme: () => {},
});

function applyThemeClass(nextTheme) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (nextTheme === 'dark') {
    root.classList.add('dark');
    root.style.colorScheme = 'dark';
  } else {
    root.classList.remove('dark');
    root.style.colorScheme = 'light';
  }
}

function prefersReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function extractOrigin(originOrEvent) {
  if (typeof window === 'undefined') return { x: 0, y: 0 };

  if (originOrEvent && typeof originOrEvent === 'object') {
    // Explicit { x, y } coordinates
    if (typeof originOrEvent.x === 'number' && typeof originOrEvent.y === 'number') {
      return { x: originOrEvent.x, y: originOrEvent.y };
    }
    // React / DOM MouseEvent or KeyboardEvent from toggle button
    const target = originOrEvent.currentTarget || originOrEvent.target;
    if (target && typeof target.getBoundingClientRect === 'function') {
      const rect = target.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) {
        return {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        };
      }
    }
    if (typeof originOrEvent.clientX === 'number' && typeof originOrEvent.clientY === 'number' && (originOrEvent.clientX > 0 || originOrEvent.clientY > 0)) {
      return { x: originOrEvent.clientX, y: originOrEvent.clientY };
    }
  }

  return { x: Math.max(0, window.innerWidth - 40), y: 32 };
}

/**
 * Fallback radial clip-path overlay animation for browsers without View Transitions API.
 * - Light -> Dark: expands a dark circle outward from (x, y).
 * - Dark -> Light: contracts a dark circle inward back into (x, y) to reveal light mode underneath.
 */
function runFallbackRadialTransition({ nextTheme, x, y, endRadius, commitTheme, onComplete }) {
  if (typeof document === 'undefined' || typeof document.body === 'undefined') {
    commitTheme();
    onComplete();
    return;
  }

  const overlay = document.createElement('div');
  overlay.setAttribute('aria-hidden', 'true');
  overlay.style.position = 'fixed';
  overlay.style.inset = '0';
  overlay.style.zIndex = '99999';
  overlay.style.pointerEvents = 'none';
  overlay.style.backgroundColor = '#0d1017';

  const isEnteringDark = nextTheme === 'dark';
  const startClip = isEnteringDark
    ? `circle(0px at ${x}px ${y}px)`
    : `circle(${endRadius}px at ${x}px ${y}px)`;
  const endClip = isEnteringDark
    ? `circle(${endRadius}px at ${x}px ${y}px)`
    : `circle(0px at ${x}px ${y}px)`;

  overlay.style.clipPath = startClip;
  document.body.appendChild(overlay);

  // When returning to light mode, switch DOM immediately behind the full dark overlay,
  // then contract the overlay into the toggle to reveal light mode underneath.
  if (!isEnteringDark) {
    commitTheme();
  }

  const finish = () => {
    if (isEnteringDark) {
      commitTheme();
    }
    if (overlay.parentNode) {
      overlay.parentNode.removeChild(overlay);
    }
    onComplete();
  };

  if (typeof overlay.animate === 'function') {
    const anim = overlay.animate(
      [{ clipPath: startClip }, { clipPath: endClip }],
      {
        duration: THEME_TRANSITION_DURATION_MS,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'forwards',
      }
    );
    anim.onfinish = finish;
    anim.oncancel = finish;
  } else {
    finish();
  }
}

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(() => resolveInitialTheme());
  const [isTransitioning, setIsTransitioning] = useState(false);
  const isTransitioningRef = useRef(false);

  // Sync DOM class whenever theme state mounts or changes
  useEffect(() => {
    applyThemeClass(theme);
  }, [theme]);

  // Listen to OS theme changes only when user has NOT explicitly persisted a preference
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleOsChange = (e) => {
      try {
        const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
        if (saved === 'dark' || saved === 'light') return;
      } catch {
        // Ignore storage errors
      }
      const next = e.matches ? 'dark' : 'light';
      applyThemeClass(next);
      setThemeState(next);
    };
    mq.addEventListener?.('change', handleOsChange);
    return () => mq.removeEventListener?.('change', handleOsChange);
  }, []);

  const setTheme = useCallback((nextTheme, originOrEvent = null) => {
    if (nextTheme !== 'light' && nextTheme !== 'dark') return;
    if (isTransitioningRef.current) return;

    const persistAndApply = () => {
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
      } catch {
        // Ignore storage quota / privacy errors
      }
      applyThemeClass(nextTheme);
      setThemeState(nextTheme);
    };

    // Immediate switch when reduced motion is preferred or non-browser environment
    if (typeof window === 'undefined' || typeof document === 'undefined' || prefersReducedMotion()) {
      persistAndApply();
      return;
    }

    const { x, y } = extractOrigin(originOrEvent);
    const endRadius = computeMaxCircleRadius(x, y, window.innerWidth, window.innerHeight);

    isTransitioningRef.current = true;
    setIsTransitioning(true);

    const unlock = () => {
      isTransitioningRef.current = false;
      setIsTransitioning(false);
      if (typeof document !== 'undefined') {
        delete document.documentElement.dataset.themeTransition;
      }
    };

    // Primary path: Native View Transitions API (zero-flicker snapshot circular reveal)
    if (typeof document.startViewTransition === 'function') {
      const root = document.documentElement;
      root.dataset.themeTransition = nextTheme;

      try {
        const transition = document.startViewTransition(() => {
          flushSync(() => {
            persistAndApply();
          });
        });

        transition.ready
          .then(() => {
            const isEnteringDark = nextTheme === 'dark';
            // Light -> Dark: expand new (dark) snapshot outward from toggle
            // Dark -> Light: contract old (dark) snapshot inward back to toggle (true reverse!)
            const clipPath = isEnteringDark
              ? [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`]
              : [`circle(${endRadius}px at ${x}px ${y}px)`, `circle(0px at ${x}px ${y}px)`];

            root.animate(
              { clipPath },
              {
                duration: THEME_TRANSITION_DURATION_MS,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                fill: 'both',
                pseudoElement: isEnteringDark
                  ? '::view-transition-new(root)'
                  : '::view-transition-old(root)',
              }
            );
          })
          .catch(() => {
            // View transition aborted or skipped
          });

        transition.finished.finally(unlock);
      } catch {
        persistAndApply();
        unlock();
      }
      return;
    }

    // Fallback path for browsers without View Transitions API
    runFallbackRadialTransition({
      nextTheme,
      x,
      y,
      endRadius,
      commitTheme: persistAndApply,
      onComplete: unlock,
    });
  }, []);

  const toggleTheme = useCallback(
    (originOrEvent = null) => {
      setTheme(theme === 'dark' ? 'light' : 'dark', originOrEvent);
    },
    [theme, setTheme]
  );

  const value = useMemo(
    () => ({
      theme,
      isDark: theme === 'dark',
      isTransitioning,
      setTheme,
      toggleTheme,
    }),
    [theme, isTransitioning, setTheme, toggleTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}

export default ThemeContext;
