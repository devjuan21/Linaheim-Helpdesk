import React from 'react';

export default function AuditMetricCard({
  label,
  value,
  icon: Icon,
  tone = 'neutral',
  helperText = null,
}) {
  const iconToneClasses = {
    neutral: 'bg-gray-100 text-gray-700 border-gray-200',
    success: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    danger: 'bg-[#fff1f2] text-[#c1121f] border-[#fecaca]',
    brand: 'bg-red-50 text-[#ed1c24] border-red-200',
  };

  return (
    <div className="bg-white border border-gray-200 rounded-lg px-4 py-3.5 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider truncate">
          {label}
        </p>
        <p className="text-xl font-bold text-gray-900 tabular-nums mt-0.5 leading-tight">
          {value}
        </p>
        {helperText && (
          <p className="text-[11px] text-gray-500 mt-0.5 truncate">{helperText}</p>
        )}
      </div>
      {Icon && (
        <div
          className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${
            iconToneClasses[tone] || iconToneClasses.neutral
          }`}
        >
          <Icon className="w-4 h-4" aria-hidden="true" />
        </div>
      )}
    </div>
  );
}
