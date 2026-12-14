import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  THEME_STORAGE_KEY,
  THEME_TRANSITION_DURATION_MS,
  THEME_TRANSITION_EASING,
  resolveInitialTheme,
  computeMaxCircleRadius,
} from '../utils/themeUtils';

export {
  THEME_STORAGE_KEY,
  THEME_TRANSITION_DURATION_MS,
  THEME_TRANSITION_EASING,
  resolveInitialTheme,
  computeMaxCircleRadius,
};

export const ThemeContext = createContext({
  theme: 'light',
  isDark: false,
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

function persistThemePreference(nextTheme) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

function prefersReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function extractOrigin(originOrEvent) {
  if (typeof window === 'undefined') return { x: 0, y: 0 };

  if (originOrEvent && typeof originOrEvent === 'object') {
    if (typeof originOrEvent.x === 'number' && typeof originOrEvent.y === 'number') {
      return { x: originOrEvent.x, y: originOrEvent.y };
    }
    const target = originOrEvent.currentTarget || originOrEvent.target;
    if (target && typeof target.getBoundingClientRect === 'function') {
      const rect = target.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) {
        return {
          x: Math.round(rect.left + rect.width / 2),
          y: Math.round(rect.top + rect.height / 2),
        };
      }
    }
    if (
      typeof originOrEvent.clientX === 'number' &&
      typeof originOrEvent.clientY === 'number' &&
      (originOrEvent.clientX > 0 || originOrEvent.clientY > 0)
    ) {
      return {
        x: Math.round(originOrEvent.clientX),
        y: Math.round(originOrEvent.clientY),
      };
    }
  }

  return { x: Math.max(0, window.innerWidth - 40), y: 32 };
}

/**
 * Fallback opaque circular clip-path wipe for browsers without View Transitions API.
 * - Light -> Dark: expands an opaque dark circle from 0px -> endRadius.
 * - Dark -> Light: starts with full-screen dark circle (endRadius) over Light UI and shrinks -> 0px.
 * Zero opacity animation in both directions.
 */
function runFallbackRadialTransition({ nextTheme, x, y, endRadius, activeAnimationRef, onCommitDom, onComplete }) {
  if (typeof document === 'undefined' || typeof document.body === 'undefined') {
    onCommitDom();
    onComplete();
    return;
  }

  const root = document.documentElement;
  root.dataset.themeTransition = nextTheme;

  const isEnteringDark = nextTheme === 'dark';
  const overlay = document.createElement('div');
  overlay.setAttribute('aria-hidden', 'true');
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:99999;pointer-events:none;opacity:1;background-color:#0d1017;';

  const startClip = isEnteringDark
    ? `circle(0px at ${x}px ${y}px)`
    : `circle(${endRadius}px at ${x}px ${y}px)`;
  const endClip = isEnteringDark
    ? `circle(${endRadius}px at ${x}px ${y}px)`
    : `circle(0px at ${x}px ${y}px)`;

  overlay.style.clipPath = startClip;
  document.body.appendChild(overlay);

  // Dark -> Light: switch DOM to Light immediately behind the full dark circle,
  // then shrink the dark circle toward the toggle to reveal Light Mode outside.
  if (!isEnteringDark) {
    onCommitDom();
  }

  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    activeAnimationRef.current = null;
    if (isEnteringDark) {
      onCommitDom();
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
        easing: THEME_TRANSITION_EASING,
        fill: 'forwards',
      }
    );
    activeAnimationRef.current = anim;
    anim.onfinish = finish;
    anim.oncancel = finish;
  } else {
    finish();
  }
}

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(() => resolveInitialTheme());
  const themeRef = useRef(theme);
  const isTransitioningRef = useRef(false);
  const activeAnimationRef = useRef(null);

  useEffect(() => {
    themeRef.current = theme;
    applyThemeClass(theme);
  }, [theme]);

  // Cancel any in-flight animation safely on unmount
  useEffect(() => {
    return () => {
      if (activeAnimationRef.current) {
        try {
          activeAnimationRef.current.cancel();
        } catch {
          // Ignore cancel errors
        }
        activeAnimationRef.current = null;
      }
      isTransitioningRef.current = false;
      if (typeof document !== 'undefined') {
        delete document.documentElement.dataset.themeTransition;
      }
    };
  }, []);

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
      themeRef.current = next;
      applyThemeClass(next);
      setThemeState(next);
    };
    mq.addEventListener?.('change', handleOsChange);
    return () => mq.removeEventListener?.('change', handleOsChange);
  }, []);

  const setTheme = useCallback((nextTheme, originOrEvent = null) => {
    if (nextTheme !== 'light' && nextTheme !== 'dark') return;
    if (nextTheme === themeRef.current) return;
    if (isTransitioningRef.current) return;

    // Immediate switch when reduced motion is preferred or non-browser environment
    if (typeof window === 'undefined' || typeof document === 'undefined' || prefersReducedMotion()) {
      themeRef.current = nextTheme;
      persistThemePreference(nextTheme);
      applyThemeClass(nextTheme);
      setThemeState(nextTheme);
      return;
    }

    // Measure origin & viewport radius ONCE before any DOM mutation (zero layout thrashing)
    const { x, y } = extractOrigin(originOrEvent);
    const endRadius = Math.ceil(computeMaxCircleRadius(x, y, window.innerWidth, window.innerHeight));

    isTransitioningRef.current = true;
    themeRef.current = nextTheme;
    persistThemePreference(nextTheme);

    const finalize = () => {
      activeAnimationRef.current = null;
      setThemeState(nextTheme);
      const cleanup = () => {
        if (typeof document !== 'undefined') {
          delete document.documentElement.dataset.themeTransition;
        }
        isTransitioningRef.current = false;
      };
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(cleanup);
      } else {
        cleanup();
      }
    };

    // Primary path: Native View Transitions API
    // - Zero React re-renders during the 620ms GPU clip-path animation
    // - Single batched style recalc (data-theme-transition + html.dark toggled together)
    // - Light -> Dark: EXPANDING circle on ::view-transition-new(root) (0px -> endRadius)
    // - Dark -> Light: SHRINKING circle on ::view-transition-old(root) (endRadius -> 0px)
    if (typeof document.startViewTransition === 'function') {
      const root = document.documentElement;
      const isEnteringDark = nextTheme === 'dark';

      try {
        const transition = document.startViewTransition(() => {
          root.dataset.themeTransition = nextTheme;
          applyThemeClass(nextTheme);
        });

        transition.ready
          .then(() => {
            const clipPath = isEnteringDark
              ? [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`]
              : [`circle(${endRadius}px at ${x}px ${y}px)`, `circle(0px at ${x}px ${y}px)`];

            activeAnimationRef.current = root.animate(
              { clipPath },
              {
                duration: THEME_TRANSITION_DURATION_MS,
                easing: THEME_TRANSITION_EASING,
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

        transition.finished.finally(finalize);
      } catch {
        applyThemeClass(nextTheme);
        finalize();
      }
      return;
    }

    // Fallback path for browsers without View Transitions API
    runFallbackRadialTransition({
      nextTheme,
      x,
      y,
      endRadius,
      activeAnimationRef,
      onCommitDom: () => applyThemeClass(nextTheme),
      onComplete: finalize,
    });
  }, []);

  const toggleTheme = useCallback(
    (originOrEvent = null) => {
      setTheme(themeRef.current === 'dark' ? 'light' : 'dark', originOrEvent);
    },
    [setTheme]
  );

  const value = useMemo(
    () => ({
      theme,
      isDark: theme === 'dark',
      setTheme,
      toggleTheme,
    }),
    [theme, setTheme, toggleTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}

export default ThemeContext;
