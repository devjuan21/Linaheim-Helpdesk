import React from 'react';
import { resolveTicketType } from '../../data/categories';

const TYPE_STYLES = {
  Request: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
  Incident: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
  Event: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30',
};

export default function TicketTypeBadge({ type, ticketType, ticketNumber, className = '' }) {
  const resolved = resolveTicketType(ticketType ?? type, ticketNumber);
  const label = resolved || 'Unclassified';
  const style =
    TYPE_STYLES[resolved] ||
    'bg-gray-100 text-gray-600 border-gray-200 dark:bg-gray-700/40 dark:text-gray-300 dark:border-gray-600';

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-[4px] text-[11px] font-medium border leading-none whitespace-nowrap shrink-0 ${style} ${className}`}
    >
      {label}
    </span>
  );
}
