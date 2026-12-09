import { useState, useEffect, useRef } from 'react';

/**
 * Pure cubic ease-out curve (0 -> 1).
 */
export function easeOutCubic(t) {
  const clamped = Math.max(0, Math.min(1, Number(t) || 0));
  return 1 - Math.pow(1 - clamped, 3);
}

/**
 * Detects OS/browser `prefers-reduced-motion: reduce` setting reactively.
 */
export function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e) => setReduced(Boolean(e.matches));
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  return reduced;
}

/**
 * Smoothly animates a numeric value:
 * - On initial mount or whenever `triggerKey` changes (e.g. tab switch): animates 0 -> target.
 * - On live data updates (`targetValue` changes while mounted): animates current -> target.
 * - Unrelated re-renders do not restart the animation.
 * - Respects `prefers-reduced-motion: reduce`.
 */
export function useCountUp(
  targetValue,
  { duration = 800, triggerKey = null, decimals = 0, enabled = true } = {}
) {
  const numericTarget = Number.isFinite(Number(targetValue)) ? Number(targetValue) : 0;
  const reducedMotion = usePrefersReducedMotion();
  const shouldAnimate = enabled && !reducedMotion;

  const [displayValue, setDisplayValue] = useState(() => (shouldAnimate ? 0 : numericTarget));
  const currentValueRef = useRef(shouldAnimate ? 0 : numericTarget);
  const prevTriggerKeyRef = useRef(triggerKey);
  const rafRef = useRef(null);

  useEffect(() => {
    if (rafRef.current != null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (!shouldAnimate || typeof requestAnimationFrame !== 'function') {
      currentValueRef.current = numericTarget;
      setDisplayValue(numericTarget);
      prevTriggerKeyRef.current = triggerKey;
      return undefined;
    }

    const triggerChanged = prevTriggerKeyRef.current !== triggerKey;
    prevTriggerKeyRef.current = triggerKey;

    const fromValue = triggerChanged ? 0 : currentValueRef.current;
    if (fromValue === numericTarget) {
      setDisplayValue(numericTarget);
      return undefined;
    }

    const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const safeDuration = Math.max(150, Number(duration) || 800);
    const factor = Math.pow(10, decimals);

    const step = (now) => {
      const currentTime = typeof now === 'number' ? now : Date.now();
      const elapsed = Math.max(0, currentTime - startTime);
      const progress = Math.min(1, elapsed / safeDuration);
      const eased = easeOutCubic(progress);
      const nextRaw = fromValue + (numericTarget - fromValue) * eased;
      const nextVal = decimals > 0 ? Math.round(nextRaw * factor) / factor : Math.round(nextRaw);

      currentValueRef.current = nextVal;
      setDisplayValue(nextVal);

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        currentValueRef.current = numericTarget;
        setDisplayValue(numericTarget);
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(step);

    return () => {
      if (rafRef.current != null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [numericTarget, duration, triggerKey, decimals, shouldAnimate]);

  return shouldAnimate ? displayValue : numericTarget;
}

/**
 * Smoothly animates an entrance progress value from 0 -> 1 for SVG/HTML charts.
 * Replays only when `active` becomes true or `triggerKey` changes.
 */
export function useEntranceProgress({ active = true, duration = 850, triggerKey = null } = {}) {
  const reducedMotion = usePrefersReducedMotion();
  const shouldAnimate = active && !reducedMotion;
  const [progress, setProgress] = useState(() => (shouldAnimate ? 0 : 1));
  const rafRef = useRef(null);

  useEffect(() => {
    if (rafRef.current != null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (!active) {
      setProgress(0);
      return undefined;
    }

    if (!shouldAnimate || typeof requestAnimationFrame !== 'function') {
      setProgress(1);
      return undefined;
    }

    setProgress(0);
    const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const safeDuration = Math.max(200, Number(duration) || 850);

    const tick = (now) => {
      const currentTime = typeof now === 'number' ? now : Date.now();
      const elapsed = Math.max(0, currentTime - startTime);
      const raw = Math.min(1, elapsed / safeDuration);
      const eased = easeOutCubic(raw);
      setProgress(eased);
      if (raw < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        setProgress(1);
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current != null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [active, duration, triggerKey, shouldAnimate]);

  return shouldAnimate ? progress : 1;
}
