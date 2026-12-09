import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { RotateCcw, Activity, CheckCircle2, ArrowRight } from 'lucide-react';
import Card from '../ui/Card';
import AnimatedNumber from '../ui/AnimatedNumber';
import { useEntranceProgress } from '../../hooks/useCountUp';

/**
 * Displays Returned & Reopened Ticket Analytics for Admin and Super Admin dashboards & reports:
 *   A. Returned / Awaiting Review (live count of tickets in 'Returned for Review')
 *   B. Total Return / Reopen Events (all recorded return/reopen events in selected period)
 *   C. Confirmed / Resolved Tickets (distinct from awaiting-review and reopen events)
 *   D. Monthly Returned & Reopened Events Trend (from genuine workflow event timestamps)
 */
export default function ReturnedTicketAnalyticsCard({
  role = 'admin',
  awaitingReviewCount = 0,
  totalReopenEvents = 0,
  resolvedCount = 0,
  monthlyTrend = [],
  periodLabel = null,
  isLoading = false,
}) {
  const queuePath =
    role === 'super_admin'
      ? `/super-admin/tickets?status=Reopened`
      : `/admin/tickets?status=Reopened`;

  const safeTrend = useMemo(() => (Array.isArray(monthlyTrend) ? monthlyTrend : []), [monthlyTrend]);

  const maxEvents = useMemo(() => {
    let m = 0;
    for (const item of safeTrend) {
      const val = Number(item?.reopenEvents || 0);
      if (val > m) m = val;
    }
    return m;
  }, [safeTrend]);

  const activePeriodText = periodLabel || `Current Year (${new Date().getFullYear()})`;
  const progress = useEntranceProgress({
    active: !isLoading && safeTrend.length > 0,
    duration: 850,
    triggerKey: activePeriodText,
  });

  return (
    <Card className="p-4 sm:p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 pb-3">
        <div>
          <h3 className="text-sm font-bold text-gray-900 tracking-tight flex items-center gap-2">
            <RotateCcw className="w-4 h-4 text-[#ed1c24] shrink-0" aria-hidden="true" />
            <span>Reopened Ticket Analytics</span>
          </h3>
          <p className="text-xs text-gray-500 mt-0.5">
            Live Reopened ticket count and recorded reopen workflow events ({activePeriodText}).
          </p>
        </div>

        <Link
          to={queuePath}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#c1121f] hover:text-[#ed1c24] transition-colors shrink-0"
        >
          <span>Filter Reopened in All Tickets</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>

      {/* Distinct Metric Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {/* A. Current Reopened Tickets */}
        <Link
          to={queuePath}
          className="group p-3.5 rounded-lg border border-rose-200/80 bg-rose-50/40 hover:bg-rose-50/80 transition-colors flex flex-col justify-between gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ed1c24]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-gray-700">
              Reopened Tickets
            </span>
            <div className="w-6 h-6 rounded-md bg-rose-100 text-[#c1121f] flex items-center justify-center shrink-0">
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </div>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold text-gray-900 group-hover:text-[#c1121f] tabular-nums leading-none">
              {isLoading ? '...' : <AnimatedNumber value={awaitingReviewCount} triggerKey={activePeriodText} />}
            </span>
            <span className="text-[11px] text-gray-500">Current Reopened status</span>
          </div>
        </Link>

        {/* B. Total Return / Reopen Events */}
        <div className="p-3.5 rounded-lg border border-amber-200/80 bg-amber-50/30 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-gray-700">
              Total Reopen Events
            </span>
            <div className="w-6 h-6 rounded-md bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <Activity className="w-3.5 h-3.5" aria-hidden="true" />
            </div>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold text-gray-900 tabular-nums leading-none">
              {isLoading ? '...' : <AnimatedNumber value={totalReopenEvents} triggerKey={activePeriodText} />}
            </span>
            <span className="text-[11px] text-gray-500">All recorded return events</span>
          </div>
        </div>

        {/* C. Currently Confirmed / Resolved */}
        <div className="p-3.5 rounded-lg border border-emerald-200/80 bg-emerald-50/30 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-gray-700">
              Confirmed Resolved
            </span>
            <div className="w-6 h-6 rounded-md bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            </div>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold text-gray-900 tabular-nums leading-none">
              {isLoading ? '...' : <AnimatedNumber value={resolvedCount} triggerKey={activePeriodText} />}
            </span>
            <span className="text-[11px] text-gray-500">Confirmed by End User</span>
          </div>
        </div>
      </div>

      {/* D. Monthly Reopened / Returned Trend */}
      <div className="pt-1 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-gray-700">
            Monthly Returned / Reopened Events Trend
          </span>
          <span className="text-[11px] text-gray-500 tabular-nums">
            {maxEvents === 0
              ? '0 events recorded in selected period'
              : `Peak: ${maxEvents} ${maxEvents === 1 ? 'event' : 'events'}`}
          </span>
        </div>

        {safeTrend.length === 0 ? (
          <div className="py-6 text-center rounded-lg border border-dashed border-gray-200 bg-gray-50/50 text-xs text-gray-500">
            No returned or reopened events recorded for this period.
          </div>
        ) : (
          <div className="grid grid-cols-6 sm:grid-cols-12 gap-2 pt-2 items-end min-h-[96px]">
            {safeTrend.map((bucket) => {
              const count = Number(bucket.reopenEvents || 0);
              const targetPct = maxEvents > 0 ? Math.max(count > 0 ? 14 : 4, Math.round((count / maxEvents) * 100)) : 4;
              const heightPct = count > 0 ? Math.max(4, targetPct * progress) : 4;
              return (
                <div
                  key={bucket.monthKey || `${bucket.year}-${bucket.monthIndex}`}
                  className="flex flex-col items-center gap-1 min-w-0"
                  title={`${bucket.fullName || bucket.month} ${bucket.year || ''}: ${count} return/reopen ${count === 1 ? 'event' : 'events'}`}
                >
                  <span className="text-[10px] font-semibold text-gray-600 tabular-nums leading-none">
                    <AnimatedNumber value={count} triggerKey={activePeriodText} />
                  </span>
                  <div className="w-full h-14 bg-gray-100 rounded-sm flex items-end overflow-hidden p-0.5">
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full rounded-[2px] ${
                        count > 0 ? 'bg-[#ed1c24]' : 'bg-gray-200'
                      }`}
                    />
                  </div>
                  <span className="text-[10px] font-medium text-gray-500 truncate max-w-full">
                    {bucket.month}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Card>
  );
}
