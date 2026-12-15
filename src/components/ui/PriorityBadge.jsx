import React from 'react';

const PRIORITY_STYLES = {
  low: 'bg-[#9ca3af] dark:bg-[#64748b]',
  medium: 'bg-[#007fd0]',
  high: 'bg-[#f47c20]',
  critical: 'bg-[#f40e3d]',
  urgent: 'bg-[#f40e3d]',
};

export default function PriorityBadge({ priority, className = '' }) {
  const normalized = priority ? priority.toLowerCase().trim() : 'medium';
  const currentStyle = PRIORITY_STYLES[normalized] || PRIORITY_STYLES.low;

  return (
    <span
      className={`inline-flex items-center justify-center px-2.5 py-1 rounded-[5px] text-[12px] font-medium leading-none text-[#ffffff] whitespace-nowrap shrink-0 ${currentStyle} ${className}`}
    >
      {priority || 'Medium'}
    </span>
  );
}
