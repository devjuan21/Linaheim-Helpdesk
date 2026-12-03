import React from 'react';
import { ArrowRight } from 'lucide-react';
import { AuditStatusBadge } from './AuditStatusBadge';

export default function BeforeAfterComparison({
  comparison,
  resolveDisplayValue,
  auditLog,
}) {
  const { diffRows = [], snapshotEntries = [], operationType = 'update' } = comparison || {};
  const errorDetail =
    auditLog?.details?.error ||
    auditLog?.details?.error_message ||
    null;

  return (
    <section className="p-4 bg-white border border-gray-200 rounded-lg space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-2">
        <h4 className="text-xs font-bold text-gray-900 uppercase tracking-wider">
          Change Details &amp; Value Comparison
        </h4>
        {auditLog && <AuditStatusBadge status={auditLog.status} />}
      </div>

      {auditLog && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-[#f9fafb] border border-gray-200 rounded-md p-3">
          <div>
            <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">
              Detailed Action Description
            </span>
            <span className="text-gray-900 font-medium block mt-0.5">
              {auditLog.description || 'Not available'}
            </span>
          </div>
          <div>
            <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">
              Error Details
            </span>
            <span
              className={`font-mono block mt-0.5 break-all ${
                errorDetail ? 'text-[#c1121f]' : 'text-gray-600'
              }`}
            >
              {errorDetail || 'Not available'}
            </span>
          </div>
        </div>
      )}

      {diffRows.length > 0 ? (
        <div className="overflow-x-auto border border-gray-200 rounded-lg">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#f9fafb] text-gray-600 uppercase text-[11px] border-b border-gray-200">
              <tr>
                <th className="py-2.5 px-3 font-semibold">Field</th>
                <th className="py-2.5 px-3 font-semibold">Previous Value</th>
                <th className="py-2.5 px-3 font-semibold">New Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {diffRows.map((row, idx) => (
                <tr key={idx} className={row.changed ? 'bg-amber-50/40' : 'bg-white'}>
                  <td className="py-2.5 px-3 font-semibold text-gray-800 whitespace-nowrap">
                    {row.field}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-gray-600 break-all">
                    {row.previousValue === 'Unrecorded'
                      ? 'Not available'
                      : resolveDisplayValue(row.previousValue)}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-gray-900 font-semibold break-all">
                    <span className="inline-flex items-center gap-1.5">
                      {row.changed && (
                        <ArrowRight className="w-3 h-3 text-[#ed1c24] shrink-0" aria-hidden="true" />
                      )}
                      <span>
                        {row.newValue === 'Unrecorded'
                          ? 'Not available'
                          : resolveDisplayValue(row.newValue)}
                      </span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : snapshotEntries.length > 0 ? (
        <div className="space-y-2">
          <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">
            {operationType === 'create'
              ? 'Recorded New Values (Previous values: Not available)'
              : 'Recorded Deleted Values (New values: Not available)'}
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {snapshotEntries.map((entry, idx) => (
              <div key={idx} className="p-2.5 bg-[#f9fafb] border border-gray-200 rounded-md text-xs">
                <span className="text-[11px] font-semibold text-gray-500 uppercase block">
                  {entry.field}
                </span>
                <span className="text-gray-900 font-mono break-all mt-0.5 block">
                  {resolveDisplayValue(entry.value)}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="p-3 bg-[#f9fafb] border border-gray-200 rounded-md text-xs text-gray-600">
          Previous and new field values: <strong>Not available</strong> (not recorded for this historical event).
        </div>
      )}
    </section>
  );
}
