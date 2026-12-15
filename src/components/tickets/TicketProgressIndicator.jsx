import React from 'react';
import { Check, Circle, AlertCircle, RefreshCw } from 'lucide-react';

export default function TicketProgressIndicator({ status }) {
  const normalizedStatus = (status || 'New').toLowerCase().trim();

  // If the ticket is Reopened, display a dedicated reopened state banner / step
  const isReopened = normalizedStatus === 'reopened';

  // Standard progressive stages (New -> In Progress -> Pending Resolution -> Resolved)
  const stages = [
    { key: 'new', label: 'New' },
    { key: 'in progress', label: 'In Progress' },
    { key: 'pending resolution', label: 'Pending Resolution' },
    { key: 'resolved', label: 'Resolved' },
  ];

  const getStageIndex = (stat) => {
    switch (stat) {
      case 'new':
        return 0;
      case 'in progress':
        return 1;
      case 'pending':
      case 'pending resolution':
        return 2;
      case 'resolved':
      case 'closed':
        return 3;
      default:
        return 0;
    }
  };

  const currentIdx = isReopened ? 1 : getStageIndex(normalizedStatus);
  const edgeInsetPercent = stages.length > 0 ? (1 / (2 * stages.length)) * 100 : 0;
  const progressPercent =
    stages.length > 1
      ? (Math.min(Math.max(currentIdx, 0), stages.length - 1) / (stages.length - 1)) * 100
      : 0;

  return (
    <div className="bg-white border border-gray-200 rounded-[8px] p-4 sm:p-5 shadow-xs space-y-4">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-bold text-gray-700 uppercase tracking-wider">
          Ticket Lifecycle Progress
        </h4>
        {isReopened ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-orange-50 text-orange-700 border border-orange-200">
            <RefreshCw className="w-3 h-3 animate-spin" />
            Reopened for Admin Review
          </span>
        ) : (
          <span className="text-xs text-gray-500 font-medium">
            Stage {currentIdx + 1} of {stages.length}
          </span>
        )}
      </div>

      {/* Responsive Progress Stepper */}
      <div className="pt-2">
        <div className="relative">
          {/* Neutral background track spanning from first circle center to last circle center */}
          <div
            aria-hidden="true"
            className="hidden sm:block absolute top-4 -translate-y-1/2 h-0.5 bg-gray-200 dark:bg-[#2a3142] rounded-full pointer-events-none z-0"
            style={{ left: `${edgeInsetPercent}%`, right: `${edgeInsetPercent}%` }}
            data-testid="lifecycle-progress-track"
          >
            {/* Dynamic Linaheim-red active progress line ending at the active stage center */}
            <div
              className="h-full bg-[#ed1c24] rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none"
              style={{ width: `${progressPercent}%` }}
              data-testid="lifecycle-progress-fill"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-0 relative z-10">
            {stages.map((stage, idx) => {
              const isCompleted = !isReopened && idx < currentIdx;
              const isCurrent = !isReopened && idx === currentIdx;

              return (
                <div
                  key={stage.key}
                  className="flex flex-col items-center text-center p-2 sm:p-0 rounded-lg max-sm:bg-gray-50 sm:bg-transparent"
                >
                  <div
                    className={`relative z-10 w-8 h-8 rounded-full flex items-center justify-center font-semibold text-xs border transition-colors mb-2 ${
                      isCurrent
                        ? 'bg-[#ed1c24] text-white border-[#ed1c24] shadow-xs ring-4 ring-red-100 dark:ring-[#ed1c24]/25'
                        : isCompleted
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-gray-400 border-gray-300'
                    }`}
                  >
                    {isCompleted ? (
                      <Check className="w-4 h-4 stroke-[3]" />
                    ) : isCurrent ? (
                      <span className="w-2 h-2 rounded-full bg-[#ffffff]" />
                    ) : (
                      <Circle className="w-3.5 h-3.5" />
                    )}
                  </div>

                  <span
                    className={`text-xs font-medium sm:px-2 ${
                      isCurrent
                        ? 'text-gray-900 font-bold'
                        : isCompleted
                        ? 'text-gray-700 font-medium'
                        : 'text-gray-400 dark:text-[#94a3b8]'
                    }`}
                  >
                    {stage.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {isReopened && (
        <div className="mt-2 p-3 bg-orange-50/80 border border-orange-200 rounded-lg text-orange-900 text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
          <p>
            This ticket was reopened after a previous resolution. IT Administration is reviewing and reassigning it to an IT Support technician to resume troubleshooting.
          </p>
        </div>
      )}
    </div>
  );
}
