import React from 'react';
import { Plus, Clock, Hourglass, RotateCw, Check, Minus } from 'lucide-react';

const STATUS_STYLES = {
  new: {
    icon: Plus,
    circle: 'bg-blue-500',
    strokeWidth: 3,
  },
  'in progress': {
    icon: Clock,
    circle: 'bg-amber-500',
    strokeWidth: 2.5,
  },
  pending: {
    icon: Hourglass,
    circle: 'bg-purple-500',
    strokeWidth: 2.5,
  },
  'pending resolution': {
    icon: Hourglass,
    circle: 'bg-purple-500',
    strokeWidth: 2.5,
  },
  reopened: {
    icon: RotateCw,
    circle: 'bg-orange-500',
    strokeWidth: 2.75,
  },
  resolved: {
    icon: Check,
    circle: 'bg-emerald-500',
    strokeWidth: 3,
  },
  closed: {
    icon: Check,
    circle: 'bg-emerald-500',
    strokeWidth: 3,
  },
};

const DEFAULT_STYLE = {
  icon: Minus,
  circle: 'bg-gray-400 dark:bg-gray-500',
  strokeWidth: 2.75,
};

export default function StatusBadge({ status, className = '' }) {
  const normalized = status ? status.toLowerCase().trim() : 'new';
  const current = STATUS_STYLES[normalized] || DEFAULT_STYLE;
  const Icon = current.icon;

  return (
    <span
      className={`inline-flex items-center gap-2 text-[13px] font-medium leading-none text-gray-700 dark:text-gray-200 whitespace-nowrap shrink-0 ${className}`}
    >
      <span
        className={`w-4 h-4 rounded-full inline-flex items-center justify-center shrink-0 ${current.circle}`}
        aria-hidden="true"
      >
        <Icon
          className="w-2.5 h-2.5 text-[#ffffff]"
          strokeWidth={current.strokeWidth}
          aria-hidden="true"
        />
      </span>
      <span>{status || 'Unknown'}</span>
    </span>
  );
}
