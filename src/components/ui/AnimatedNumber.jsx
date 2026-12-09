import React from 'react';
import { useCountUp } from '../../hooks/useCountUp';

/**
 * Reusable count-up number display component.
 * Animates 0 -> value on mount / triggerKey change, and smoothly transitions
 * previous -> new value on real-time updates.
 */
export default function AnimatedNumber({
  value = 0,
  duration = 800,
  triggerKey = null,
  decimals = 0,
  prefix = '',
  suffix = '',
  maxDisplay = null,
  className = '',
}) {
  const numericValue = Number.isFinite(Number(value)) ? Number(value) : 0;
  const animated = useCountUp(numericValue, { duration, triggerKey, decimals });

  const formatted =
    maxDisplay != null && animated > maxDisplay
      ? `${maxDisplay}+`
      : decimals > 0
        ? animated.toFixed(decimals)
        : String(animated);

  return (
    <span className={`tabular-nums ${className}`.trim()}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}
