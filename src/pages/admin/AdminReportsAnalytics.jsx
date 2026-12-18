import React, { useState, useEffect, useCallback } from 'react';
import { Download, RotateCcw, Calendar, AlertCircle } from 'lucide-react';
import Card from '../../components/ui/Card';
import AnimatedNumber from '../../components/ui/AnimatedNumber';
import Button from '../../components/ui/Button';
import ErrorBoundary from '../../components/ui/ErrorBoundary';
import MonthlyTicketTrendsLineChart from '../../components/dashboard/MonthlyTicketTrendsLineChart';
import CategoryDistributionPieChart from '../../components/dashboard/CategoryDistributionPieChart';
import TicketStatusDonutChart from '../../components/dashboard/TicketStatusDonutChart';
import TicketPriorityBarChart from '../../components/dashboard/TicketPriorityBarChart';
import DepartmentComparisonBarChart from '../../components/dashboard/DepartmentComparisonBarChart';
import ITSupportWorkloadChart from '../../components/dashboard/ITSupportWorkloadChart';
import ReturnedTicketAnalyticsCard from '../../components/dashboard/ReturnedTicketAnalyticsCard';
import { useAuth } from '../../context/useAuth';
import { fetchReportsAnalyticsData } from '../../services/admin/adminService';
import { resolveTicketType } from '../../data/categories';
import { subscribeToTicketChanges, subscribeToTicketActivity } from '../../services/realtimeService';

const DATE_PRESETS = [
  { id: 'this_week', label: 'This Week' },
  { id: 'last_week', label: 'Last Week' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'this_year', label: 'This Year' },
  { id: 'custom', label: 'Custom Range' },
];

export default function AdminReportsAnalytics() {
  const { role, profile } = useAuth();
  const effectiveRole = role || profile?.role || 'super_admin';
  const companyId = profile?.companyId ?? profile?.company_id ?? null;

  const [preset, setPreset] = useState('this_month');
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [customEnd, setCustomEnd] = useState(() => new Date().toISOString().slice(0, 10));

  const [analytics, setAnalytics] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const loadAnalytics = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setIsLoading(true);
      setError(null);
    }
    try {
      const { data, error: fetchErr } = await fetchReportsAnalyticsData({
        role: effectiveRole,
        companyId,
        preset,
        customStart: preset === 'custom' ? customStart : null,
        customEnd: preset === 'custom' ? customEnd : null,
      });

      if (fetchErr) {
        if (!silent) setError('Failed to load analytics data. Please try again.');
        return;
      }

      setAnalytics(data);
      if (silent) setError(null);
    } catch {
      if (!silent) setError('Failed to load analytics data. Please try again.');
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [effectiveRole, companyId, preset, customStart, customEnd]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics, refreshTick]);

  // Real-time synchronization on any ticket creation, assignment, status change, return, or resolution confirmation
  useEffect(() => {
    const refreshSilently = () => loadAnalytics({ silent: true });
    const unsubTickets = subscribeToTicketChanges(refreshSilently, {
      channelPrefix: `reports-analytics-${effectiveRole}`,
      debounceMs: 300,
    });
    const unsubActivity = subscribeToTicketActivity(refreshSilently, {
      debounceMs: 300,
    });
    return () => {
      unsubTickets();
      unsubActivity();
    };
  }, [effectiveRole, loadAnalytics]);

  const handleManualRefresh = () => {
    setRefreshTick((t) => t + 1);
  };

  const kpis = analytics?.kpis || {
    totalVolume: 0,
    resolvedCount: 0,
    resolutionRate: 0,
    pendingBacklog: 0,
    hardwarePrinterCount: 0,
    reopenedCount: 0,
    totalReopenEvents: 0,
  };
  const reopenedMonthlyTrend = analytics?.reopenedMonthlyTrend || [];
  const tickets = analytics?.tickets || [];
  const departments = analytics?.departmentComparison || [];
  const statusDistribution = analytics?.statusDistribution || { total: 0, items: [] };
  const priorityDistribution = analytics?.priorityDistribution || { total: 0, items: [] };
  const ticketTypeDistribution = analytics?.ticketTypeDistribution || { total: 0, items: [] };
  const supportLevelDistribution = analytics?.supportLevelDistribution || {
    total: 0,
    L1: 0,
    L2: 0,
    escalated: 0,
    resolvedByL1: 0,
    resolvedByL2: 0,
    items: [],
  };
  const technicianWorkload = analytics?.technicianWorkload || [];
  const categoryDistribution = analytics?.categoryDistribution || null;
  const monthlyTrends = analytics?.monthlyTrends ?? null;
  const activeRangeLabel = analytics?.range?.label || 'Selected Period';

  // Preserve CSV export functionality
  const handleExportCSV = () => {
    if (tickets.length === 0) return;
    const headers = ['Ticket Number', 'Ticket Type', 'Support Level', 'Status', 'Priority', 'Category', 'Department', 'Created At'];
    const rows = tickets.map((t) => [
      t.ticket_number || t.id,
      resolveTicketType(t.ticket_type, t.ticket_number) || 'Unclassified',
      t.support_level || 'L1',
      t.status,
      t.priority,
      `"${(t.ticket_categories?.name || 'Other').replace(/"/g, '""')}"`,
      `"${(t.departments?.name || 'General Operations').replace(/"/g, '""')}"`,
      t.created_at,
    ]);

    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute(
      'download',
      `linaheim_tickets_report_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6">
      {/* Global Analytics Filter & Refresh Toolbar (UTC+8 Asia/Manila) */}
      <Card className="p-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-gray-600">
            <Calendar className="w-4 h-4 text-[#ed1c24] shrink-0" aria-hidden="true" />
            <span className="font-semibold text-gray-900">Reporting Period:</span>
            <span className="text-gray-700 font-medium">{activeRangeLabel}</span>
            <span className="text-[11px] text-gray-500 hidden sm:inline">(Asia/Manila UTC+8)</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1 bg-gray-50 p-1 rounded-lg border border-gray-200">
              {DATE_PRESETS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPreset(item.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    preset === item.id
                      ? 'bg-[#ed1c24] text-white shadow-xs'
                      : 'text-gray-600 hover:text-gray-900 hover:bg-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {preset === 'custom' && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="inline-flex items-center gap-1.5 text-gray-600">
                  <span>From</span>
                  <input
                    type="date"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    className="px-2 py-1 text-xs border border-gray-300 rounded-md bg-white text-gray-800"
                    aria-label="Custom start date"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 text-gray-600">
                  <span>To</span>
                  <input
                    type="date"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    className="px-2 py-1 text-xs border border-gray-300 rounded-md bg-white text-gray-800"
                    aria-label="Custom end date"
                  />
                </label>
              </div>
            )}

            <Button
              variant="secondary"
              size="sm"
              icon={RotateCcw}
              isLoading={isLoading}
              onClick={handleManualRefresh}
            >
              Refresh
            </Button>
          </div>
        </div>
      </Card>

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-[8px] bg-red-50 border border-red-200 text-xs text-[#c1121f] flex items-center justify-between gap-3"
        >
          <span className="flex items-center gap-2 font-medium">
            <AlertCircle className="w-4 h-4 shrink-0 text-[#ed1c24]" aria-hidden="true" />
            <span>{error}</span>
          </span>
          <Button variant="outline" size="sm" onClick={handleManualRefresh}>
            Retry
          </Button>
        </div>
      )}

      {/* Section 1 — KPI Overview (4 Existing Cards Preserved) */}
      <section aria-label="KPI Overview">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <Card className="p-4 space-y-1">
            <span className="text-xs font-medium text-gray-500">Total Volume</span>
            {isLoading && !analytics ? (
              <div className="h-8 w-16 bg-gray-100 rounded animate-pulse" />
            ) : (
              <div className="text-2xl font-bold text-gray-900 tabular-nums">
                <AnimatedNumber value={kpis.totalVolume} triggerKey={activeRangeLabel} />
              </div>
            )}
            <span className="text-[11px] text-gray-500 block">All registered requests</span>
          </Card>

          <Card className="p-4 space-y-1">
            <span className="text-xs font-medium text-gray-500">Resolution Rate</span>
            {isLoading && !analytics ? (
              <div className="h-8 w-16 bg-gray-100 rounded animate-pulse" />
            ) : (
              <div className="text-2xl font-bold text-emerald-600 tabular-nums">
                <AnimatedNumber value={kpis.resolutionRate} suffix="%" triggerKey={activeRangeLabel} />
              </div>
            )}
            <span className="text-[11px] text-gray-500 block tabular-nums">
              <AnimatedNumber value={kpis.resolvedCount} triggerKey={activeRangeLabel} /> resolved
            </span>
          </Card>

          <Card className="p-4 space-y-1">
            <span className="text-xs font-medium text-gray-500">Pending Backlog</span>
            {isLoading && !analytics ? (
              <div className="h-8 w-16 bg-gray-100 rounded animate-pulse" />
            ) : (
              <div className="text-2xl font-bold text-amber-600 tabular-nums">
                <AnimatedNumber value={kpis.pendingBacklog} triggerKey={activeRangeLabel} />
              </div>
            )}
            <span className="text-[11px] text-gray-500 block">Active or awaiting confirmation</span>
          </Card>

          <Card className="p-4 space-y-1">
            <span className="text-xs font-medium text-gray-500">Hardware / Printer</span>
            {isLoading && !analytics ? (
              <div className="h-8 w-16 bg-gray-100 rounded animate-pulse" />
            ) : (
              <div className="text-2xl font-bold text-purple-600 tabular-nums">
                <AnimatedNumber value={kpis.hardwarePrinterCount} triggerKey={activeRangeLabel} />
              </div>
            )}
            <span className="text-[11px] text-gray-500 block">Peripheral & device incidents</span>
          </Card>
        </div>
      </section>

      {/* Section 1B — Returned & Reopened Ticket Analytics */}
      <section aria-label="Returned and Reopened Analytics">
        <ReturnedTicketAnalyticsCard
          role={effectiveRole}
          awaitingReviewCount={kpis.reopenedCount ?? 0}
          totalReopenEvents={kpis.totalReopenEvents ?? 0}
          resolvedCount={kpis.resolvedCount ?? 0}
          monthlyTrend={reopenedMonthlyTrend}
          periodLabel={activeRangeLabel}
          isLoading={isLoading && !analytics}
        />
      </section>

      {/* Section 2 — Main Trends (Full-width Line Chart) */}
      <section aria-label="Main Trends">
        <ErrorBoundary title="Monthly Ticket Trends Unavailable" message="Unable to render the Monthly Ticket Trends chart.">
          <MonthlyTicketTrendsLineChart
            role={effectiveRole}
            companyId={companyId}
            data={monthlyTrends}
            rangeLabel={activeRangeLabel}
            isLoading={isLoading}
            error={error}
            onRetry={loadAnalytics}
            refreshKey={refreshTick}
          />
        </ErrorBoundary>
      </section>

      {/* Section 3 — Distribution Analytics (Category Pie + Status Donut) */}
      <section aria-label="Distribution Analytics">
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-stretch">
          <ErrorBoundary title="Category Distribution Unavailable" message="Unable to render the Category Distribution chart.">
            <CategoryDistributionPieChart
              role={effectiveRole}
              companyId={companyId}
              data={categoryDistribution}
              rangeLabel={activeRangeLabel}
              isLoading={isLoading && !analytics}
              error={error}
              onRetry={loadAnalytics}
              refreshKey={refreshTick}
              className="h-full flex flex-col"
            />
          </ErrorBoundary>
          <ErrorBoundary title="Status Distribution Unavailable" message="Unable to render the Ticket Status Donut chart.">
            <TicketStatusDonutChart
              data={statusDistribution}
              isLoading={isLoading && !analytics}
              className="h-full flex flex-col"
            />
          </ErrorBoundary>
        </div>
      </section>

      {/* Section 4 — Operational Analytics (Priority Bar + Departmental Comparison Bar) */}
      <section aria-label="Operational Analytics">
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-stretch">
          <ErrorBoundary title="Priority Distribution Unavailable" message="Unable to render the Ticket Priority Bar chart.">
            <TicketPriorityBarChart
              data={priorityDistribution}
              isLoading={isLoading && !analytics}
            />
          </ErrorBoundary>
          <ErrorBoundary title="Departmental Comparison Unavailable" message="Unable to render the Departmental Comparison chart.">
            <DepartmentComparisonBarChart
              departments={departments}
              isLoading={isLoading && !analytics}
            />
          </ErrorBoundary>
        </div>
      </section>

      {/* Section 4.5 — Ticket Type & Support Level Breakdown */}
      <section aria-label="Ticket Type and Support Level Analytics">
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-stretch">
          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-base font-semibold text-gray-900 tracking-tight">
                  Ticket Type Breakdown
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Classification by Request, Incident, Event, and Unclassified
                </p>
              </div>
              <span className="text-xs font-semibold text-gray-600 tabular-nums">
                Total: <AnimatedNumber value={ticketTypeDistribution.total || 0} />
              </span>
            </div>
            <div className="space-y-3">
              {(ticketTypeDistribution.items || []).map((item) => (
                <div key={item.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="font-semibold text-gray-800">{item.label}</span>
                    </div>
                    <span className="font-mono text-gray-600 tabular-nums">
                      <AnimatedNumber value={item.count} /> ({item.percentage}%)
                    </span>
                  </div>
                  <div className="h-2 w-full bg-gray-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.min(100, item.percentage || 0)}%`,
                        backgroundColor: item.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-base font-semibold text-gray-900 tracking-tight">
                  Support Level &amp; Escalation Metrics
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Level 1 (L1) vs Level 2 (L2) handling and escalation volume
                </p>
              </div>
              <span className="text-xs font-semibold text-purple-700 bg-purple-50 border border-purple-200 px-2.5 py-0.5 rounded-full tabular-nums">
                Escalated: <AnimatedNumber value={supportLevelDistribution.escalated || 0} />
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-[8px] border border-sky-200 bg-sky-50">
                <div className="text-[11px] font-semibold text-sky-800">Level 1 (L1) Tickets</div>
                <div className="text-xl font-bold text-gray-900 tabular-nums mt-1">
                  <AnimatedNumber value={supportLevelDistribution.L1 || 0} />
                </div>
                <div className="text-[11px] text-gray-500 mt-0.5 tabular-nums">
                  Resolved at L1: <AnimatedNumber value={supportLevelDistribution.resolvedByL1 || 0} />
                </div>
              </div>
              <div className="p-3 rounded-[8px] border border-purple-200 bg-purple-50">
                <div className="text-[11px] font-semibold text-purple-800">Level 2 (L2) Tickets</div>
                <div className="text-xl font-bold text-gray-900 tabular-nums mt-1">
                  <AnimatedNumber value={supportLevelDistribution.L2 || 0} />
                </div>
                <div className="text-[11px] text-gray-500 mt-0.5 tabular-nums">
                  Resolved at L2: <AnimatedNumber value={supportLevelDistribution.resolvedByL2 || 0} />
                </div>
              </div>
            </div>
          </Card>
        </div>
      </section>

      {/* Section 5 — Support Performance (IT Support Workload Horizontal Bar) */}
      <section aria-label="Support Performance">
        <ErrorBoundary title="IT Support Workload Unavailable" message="Unable to render the IT Support Workload chart.">
          <ITSupportWorkloadChart
            technicians={technicianWorkload}
            isLoading={isLoading && !analytics}
          />
        </ErrorBoundary>
      </section>

      {/* Section 6 — Detailed Reports (Preserved Departmental Table & CSV Export) */}
      <section aria-label="Detailed Reports">
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-3">
            <div>
              <h3 className="text-base font-semibold text-gray-900 tracking-tight">
                Departmental Ticket Distribution
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Detailed ticket counts and share across all departments ({activeRangeLabel})
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              icon={Download}
              onClick={handleExportCSV}
              disabled={tickets.length === 0}
            >
              Export CSV Report
            </Button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50 text-gray-600 uppercase text-[10px]">
                  <th className="py-2.5 px-3">Department</th>
                  <th className="py-2.5 px-3">Ticket Count</th>
                  <th className="py-2.5 px-3">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {departments.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-6 text-center text-gray-500">
                      No tickets available.
                    </td>
                  </tr>
                ) : (
                  departments.map((dept) => (
                    <tr key={dept.name} className="hover:bg-gray-50/60">
                      <td className="py-3 px-3 font-semibold text-gray-900">{dept.name}</td>
                      <td className="py-3 px-3 font-mono font-bold text-gray-700 tabular-nums">{dept.count}</td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2">
                          <div className="w-32 bg-gray-100 h-2 rounded-full overflow-hidden">
                            <div
                              className="bg-[#ed1c24] h-full rounded-full"
                              style={{ width: `${dept.percentage}%` }}
                            />
                          </div>
                          <span className="text-[11px] text-gray-600 tabular-nums">{dept.percentage}%</span>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </section>
    </div>
  );
}
