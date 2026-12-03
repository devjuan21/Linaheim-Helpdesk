import React from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';

export function AuditStatusBadge({ status }) {
  const isFailed = status === 'failed';
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold border whitespace-nowrap ${
        isFailed
          ? 'bg-[#fff1f2] text-[#c1121f] border-[#fecaca]'
          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
      }`}
    >
      {isFailed ? (
        <XCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
      ) : (
        <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
      )}
      <span>{isFailed ? 'Failed' : 'Success'}</span>
    </span>
  );
}

export function AuditActionBadge({ action, label, operationType }) {
  const toneClass =
    operationType === 'delete'
      ? 'bg-[#fff1f2] text-[#c1121f] border-[#fecaca]'
      : operationType === 'create'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : 'bg-gray-100 text-gray-800 border-gray-200';

  return (
    <span
      title={action}
      className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-semibold border whitespace-nowrap ${toneClass}`}
    >
      {label || action}
    </span>
  );
}
