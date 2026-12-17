import React from 'react';

const LEVEL_STYLES = {
  L1: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-700/40 dark:text-slate-200 dark:border-slate-600',
  L2: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
};

export default function SupportLevelBadge({ level = 'L1', showFullLabel = false, className = '' }) {
  const normalized = level === 'L2' ? 'L2' : 'L1';
  const label = showFullLabel
    ? normalized === 'L2'
      ? 'Level 2 (L2)'
      : 'Level 1 (L1)'
    : normalized;

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-[4px] text-[11px] font-semibold border leading-none whitespace-nowrap shrink-0 ${LEVEL_STYLES[normalized]} ${className}`}
    >
      {label}
    </span>
  );
}
