import React from 'react';
import { GitCommitHorizontal, Clock, Hash } from 'lucide-react';
import { AuditStatusBadge } from './AuditStatusBadge';

export default function AuditTimeline({
  timeline,
  selectedAuditId,
  isLoading,
  formatTimestamp,
}) {
  const hasOnlySelf =
    timeline.length === 0 ||
    (timeline.length === 1 && timeline[0]?.auditId === selectedAuditId);

  return (
    <section className="p-4 bg-white border border-gray-200 rounded-lg space-y-3">
      <div className="flex items-center justify-between border-b border-gray-100 pb-2">
        <h4 className="text-xs font-bold text-gray-900 uppercase tracking-wider flex items-center gap-1.5">
          <GitCommitHorizontal className="w-3.5 h-3.5 text-gray-500" aria-hidden="true" />
          <span>Activity Timeline</span>
        </h4>
        <span className="text-xs text-gray-500 tabular-nums">
          {isLoading ? 'Loading...' : `${timeline.length} event(s)`}
        </span>
      </div>

      {isLoading ? (
        <div className="space-y-2.5 py-2 animate-pulse">
          <div className="h-14 bg-gray-100 rounded-lg" />
          <div className="h-14 bg-gray-100 rounded-lg" />
        </div>
      ) : hasOnlySelf ? (
        <div className="p-4 bg-[#f9fafb] border border-gray-200 rounded-md text-xs text-gray-600 text-center">
          No additional audit events are available for this record.
        </div>
      ) : (
        <ol className="space-y-3 relative border-l-2 border-gray-200 ml-2.5 pl-4">
          {timeline.map((ev) => (
            <li
              key={ev.key}
              className={`relative p-3 rounded-lg border text-xs ${
                ev.isSelected
                  ? 'bg-red-50/50 border-red-200'
                  : 'bg-[#f9fafb] border-gray-200'
              }`}
            >
              <span
                className={`absolute -left-[23px] top-4 w-3 h-3 rounded-full border-2 border-white ${
                  ev.isSelected ? 'bg-[#ed1c24]' : 'bg-gray-400'
                }`}
                aria-hidden="true"
              />
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="font-semibold text-gray-900">
                  {ev.description}
                  {ev.isSelected && (
                    <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#ed1c24] text-white uppercase">
                      Selected
                    </span>
                  )}
                </div>
                <div className="text-[11px] font-mono text-gray-500 tabular-nums flex items-center gap-1 shrink-0">
                  <Clock className="w-3 h-3" aria-hidden="true" />
                  <span>{formatTimestamp(ev.createdAt)}</span>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 mt-2 text-[11px] text-gray-600">
                <div className="flex flex-wrap items-center gap-3">
                  <span>
                    <strong>Actor:</strong> {ev.actorName} ({ev.actorRole})
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Hash className="w-3 h-3" aria-hidden="true" />
                    {ev.reference}
                  </span>
                </div>
                <AuditStatusBadge status={ev.status} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
