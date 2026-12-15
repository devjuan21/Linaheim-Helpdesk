import React from 'react';

const STATUS_STYLES = {
  new: {
    dot: 'bg-blue-600 dark:bg-blue-400',
    text: 'text-blue-700 dark:text-blue-300',
  },
  'in progress': {
    dot: 'bg-amber-500 dark:bg-amber-400',
    text: 'text-amber-700 dark:text-amber-300',
  },
  pending: {
    dot: 'bg-purple-600 dark:bg-purple-400',
    text: 'text-purple-700 dark:text-purple-300',
  },
  'pending resolution': {
    dot: 'bg-purple-600 dark:bg-purple-400',
    text: 'text-purple-700 dark:text-purple-300',
  },
  reopened: {
    dot: 'bg-orange-500 dark:bg-orange-400',
    text: 'text-orange-700 dark:text-orange-300',
  },
  resolved: {
    dot: 'bg-emerald-600 dark:bg-emerald-400',
    text: 'text-emerald-700 dark:text-emerald-300',
  },
  closed: {
    dot: 'bg-emerald-600 dark:bg-emerald-400',
    text: 'text-emerald-700 dark:text-emerald-300',
  },
};

const DEFAULT_STYLE = {
  dot: 'bg-gray-400 dark:bg-gray-500',
  text: 'text-gray-700 dark:text-gray-300',
};

export default function StatusBadge({ status, className = '' }) {
  const normalized = status ? status.toLowerCase().trim() : 'new';
  const current = STATUS_STYLES[normalized] || DEFAULT_STYLE;

  return (
    <span
      className={`inline-flex items-center gap-2 text-[13px] font-medium leading-none whitespace-nowrap shrink-0 ${current.text} ${className}`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full shrink-0 ${current.dot}`}
        aria-hidden="true"
      />
      <span>{status || 'Unknown'}</span>
    </span>
  );
}
