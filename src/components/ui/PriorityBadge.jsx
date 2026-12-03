import React from 'react';

export default function PriorityBadge({ priority, className = '' }) {
  const normalized = priority ? priority.toLowerCase().trim() : 'medium';

  const styles = {
    low: 'bg-slate-100 text-slate-700 border-slate-200',
    medium: 'bg-sky-50 text-sky-700 border-sky-200',
    high: 'bg-orange-50 text-orange-700 border-orange-200',
    critical: 'bg-red-50 text-[#ed1c24] border-red-200 font-semibold',
  };

  const currentStyle = styles[normalized] || 'bg-slate-100 text-slate-700 border-slate-200';

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-[4px] text-[12px] font-medium border whitespace-nowrap shrink-0 ${currentStyle} ${className}`}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current mr-1.5 opacity-80 shrink-0" aria-hidden="true" />
      {priority || 'Medium'}
    </span>
  );
}
