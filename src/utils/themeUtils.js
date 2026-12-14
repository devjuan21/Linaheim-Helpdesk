export const THEME_STORAGE_KEY = 'linaheim-theme';
export const THEME_TRANSITION_DURATION_MS = 620;
export const THEME_TRANSITION_EASING = 'cubic-bezier(0.4, 0, 0.2, 1)';

/**
 * Resolves the initial theme from explicit user preference in storage,
 * falling back to the operating system's prefers-color-scheme.
 */
export function resolveInitialTheme({ storage = null, matchMedia = null } = {}) {
  try {
    const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
    const saved = store?.getItem?.(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') {
      return saved;
    }
  } catch {
    // Ignore storage access errors (e.g. private browsing)
  }

  try {
    const mm = matchMedia || (typeof window !== 'undefined' ? window.matchMedia : null);
    if (typeof mm === 'function' && mm('(prefers-color-scheme: dark)')?.matches) {
      return 'dark';
    }
  } catch {
    // Ignore matchMedia errors
  }

  return 'light';
}

/**
 * Computes the radius needed for a circle centered at (x, y) to cover
 * the farthest corner of a viewport of size (width, height).
 */
export function computeMaxCircleRadius(x, y, width, height) {
  const maxX = Math.max(x, Math.max(0, width - x));
  const maxY = Math.max(y, Math.max(0, height - y));
  return Math.hypot(maxX, maxY);
}
