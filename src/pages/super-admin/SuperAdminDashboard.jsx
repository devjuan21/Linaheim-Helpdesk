import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Ticket,
  AlertCircle,
  Clock,
  CheckCircle2,
  FolderOpen,
  BookOpen,
  Users,
  ShieldCheck,
  Building2,
  ArrowRight,
  ShieldAlert,
  Layers,
} from 'lucide-react';
import Card from '../../components/ui/Card';
import AnimatedNumber from '../../components/ui/AnimatedNumber';
import StatusBadge from '../../components/ui/StatusBadge';
import PriorityBadge from '../../components/ui/PriorityBadge';
import TicketTypeBadge from '../../components/ui/TicketTypeBadge';
import { fetchDashboardMetrics, fetchAdminTickets, fetchAuditLogs } from '../../services/admin/adminService';
import MonthlyTicketOverviewChart from '../../components/dashboard/MonthlyTicketOverviewChart';
import CategoryDistributionPieChart from '../../components/dashboard/CategoryDistributionPieChart';
import ReturnedTicketAnalyticsCard from '../../components/dashboard/ReturnedTicketAnalyticsCard';
import {
  subscribeToTicketChanges,
  subscribeToTicketActivity,
  subscribeToAuditLogChanges,
} from '../../services/realtimeService';
import TicketDetailDrawer from '../../components/tickets/TicketDetailDrawer';

export default function SuperAdminDashboard() {
  const [metrics, setMetrics] = useState(null);
  const [recentTickets, setRecentTickets] = useState([]);
  const [recentAudits, setRecentAudits] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedTicketId, setSelectedTicketId] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let isMounted = true;
    async function loadData({ silent = false } = {}) {
      if (!silent) setIsLoading(true);
      try {
        const [metricData, ticketRes, auditRes] = await Promise.all([
          fetchDashboardMetrics('super_admin'),
          fetchAdminTickets(),
          fetchAuditLogs({ limit: 5 }),
        ]);

        if (isMounted) {
          setMetrics(metricData);
          setRecentTickets((ticketRes.data || []).slice(0, 5));
          setRecentAudits(auditRes.data || []);
        }
      } finally {
        if (isMounted && !silent) setIsLoading(false);
      }
    }

    loadData();

    // Real-time synchronization when tickets or audit logs update in Supabase
    const unsubTickets = subscribeToTicketChanges(
      () => {
        if (isMounted) loadData({ silent: true });
      },
      { channelPrefix: 'super-admin-dashboard' }
    );

    const unsubAudits = subscribeToAuditLogChanges(
      () => {
        if (isMounted) loadData({ silent: true });
      },
      { channelPrefix: 'super-admin-audits' }
    );

    const unsubActivity = subscribeToTicketActivity(
      () => {
        if (isMounted) loadData({ silent: true });
      },
      { debounceMs: 250 }
    );

    return () => {
      isMounted = false;
      unsubTickets();
      unsubAudits();
      unsubActivity();
    };
  }, [refreshTick]);

  const stats = [
    {
      label: 'Total Tickets',
      value: metrics?.total ?? 0,
      icon: Ticket,
      color: 'text-gray-700',
      bgColor: 'bg-gray-100',
      to: '/super-admin/tickets',
    },
    {
      label: 'New Tickets',
      value: metrics?.new ?? 0,
      icon: AlertCircle,
      color: 'text-blue-600',
      bgColor: 'bg-blue-50',
      to: '/super-admin/tickets?status=New',
    },
    {
      label: 'In Progress',
      value: metrics?.inProgress ?? 0,
      icon: Clock,
      color: 'text-amber-600',
      bgColor: 'bg-amber-50',
      to: '/super-admin/tickets?status=In Progress',
    },
    {
      label: 'Unassigned',
      value: metrics?.unassigned ?? 0,
      icon: FolderOpen,
      color: 'text-[#64748B]',
      bgColor: 'bg-[#F1F5F9]',
      to: '/super-admin/tickets?assignedTo=unassigned',
    },
    {
      label: 'Resolved',
      value: metrics?.resolved ?? 0,
      icon: CheckCircle2,
      color: 'text-emerald-600',
      bgColor: 'bg-emerald-50',
      to: '/super-admin/tickets?status=Resolved',
    },
    {
      label: 'Active Staff',
      value: metrics?.totalEmployees ?? 0,
      icon: Users,
      color: 'text-rose-600',
      bgColor: 'bg-rose-50',
      to: '/super-admin/employees',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Top Metrics Grid - 6 Standardized, Equal-Width & Baseline-Aligned Statistic Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3 items-stretch w-full">
        {stats.map((s) => {
          const Icon = s.icon;
          return (
            <Link
              key={s.label}
              to={s.to}
              className="group flex flex-col h-full w-full min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ED1C24] rounded-[8px]"
            >
              <Card
                noPadding
                className="w-full h-full min-h-[120px] rounded-[8px] border border-[#E2E8F0] shadow-xs flex flex-col justify-between hover:border-[#FCA5A5] hover:bg-[#FEF2F2]/40 transition-all bg-white"
              >
                <div className="p-3.5 flex flex-col flex-1 justify-between h-full w-full">
                  {/* Top Row: Left Label & Right Icon (Vertically Centered) */}
                  <div className="flex items-center justify-between gap-2 h-7 min-h-[28px] w-full min-w-0">
                    <span
                      className="text-xs font-semibold text-[#64748B] truncate tracking-tight select-none min-w-0 flex-1 text-left"
                      title={s.label}
                    >
                      {s.label}
                    </span>
                    <div className={`w-7 h-7 rounded-lg ${s.bgColor} ${s.color} shrink-0 flex items-center justify-center`}>
                      <Icon className="w-4 h-4" />
                    </div>
                  </div>

                  {/* Bottom Row: Left-Aligned Number on Identical Vertical Baseline */}
                  <div className="mt-auto pt-2 flex items-baseline justify-start w-full">
                    <div className="text-2xl font-bold text-[#1E293B] group-hover:text-[#C1121F] transition-colors leading-none tracking-tight tabular-nums">
                      {isLoading ? '...' : <AnimatedNumber value={s.value} />}
                    </div>
                  </div>
                </div>
              </Card>
            </Link>
          );
        })}
      </div>

      {/* Reopened Ticket Analytics */}
      <ReturnedTicketAnalyticsCard
        role="super_admin"
        awaitingReviewCount={metrics?.reopened ?? 0}
        totalReopenEvents={metrics?.totalReopenEvents ?? 0}
        resolvedCount={metrics?.resolved ?? 0}
        monthlyTrend={metrics?.reopenedMonthlyTrend ?? []}
        isLoading={isLoading}
      />

      {/* Monthly Ticket Overview Grouped Bar Chart */}
      <MonthlyTicketOverviewChart
        role="super_admin"
        refreshKey={`${metrics?.total}-${metrics?.inProgress}-${metrics?.resolved}`}
      />

      {/* Ticket Category Analytics Pie/Donut Chart */}
      <CategoryDistributionPieChart
        role="super_admin"
        refreshKey={`${metrics?.total}-${metrics?.inProgress}-${metrics?.resolved}`}
      />

      {/* Priority & Workload Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Ticket Priorities */}
        <Card className="p-5 space-y-4 border-[#E2E8F0]">
          <div className="flex items-center justify-between border-b border-[#F1F5F9] pb-3">
            <h3 className="text-sm font-bold text-[#1E293B]">Priority Distribution</h3>
            <span className="text-[11px] text-[#94A3B8] font-medium">All Open</span>
          </div>

          <div className="space-y-3">
            <div>
              <div className="flex justify-between text-xs font-medium mb-1">
                <span className="text-[#C1121F] font-semibold">Critical Priority</span>
                <span className="font-semibold text-[#1E293B]">{metrics?.priorities?.critical ?? 0}</span>
              </div>
              <div className="w-full bg-[#F1F5F9] h-2 rounded-full overflow-hidden">
                <div
                  className="bg-[#ED1C24] h-full rounded-full transition-all"
                  style={{
                    width: `${Math.min(100, (metrics?.priorities?.critical ?? 0) * 20)}%`,
                  }}
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs font-medium mb-1">
                <span className="text-orange-700 font-semibold">High Priority</span>
                <span className="font-semibold text-[#1E293B]">{metrics?.priorities?.high ?? 0}</span>
              </div>
              <div className="w-full bg-[#F1F5F9] h-2 rounded-full overflow-hidden">
                <div
                  className="bg-orange-500 h-full rounded-full transition-all"
                  style={{
                    width: `${Math.min(100, (metrics?.priorities?.high ?? 0) * 15)}%`,
                  }}
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs font-medium mb-1">
                <span className="text-blue-700 font-semibold">Medium Priority</span>
                <span className="font-semibold text-[#1E293B]">{metrics?.priorities?.medium ?? 0}</span>
              </div>
              <div className="w-full bg-[#F1F5F9] h-2 rounded-full overflow-hidden">
                <div
                  className="bg-blue-500 h-full rounded-full transition-all"
                  style={{
                    width: `${Math.min(100, (metrics?.priorities?.medium ?? 0) * 10)}%`,
                  }}
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs font-medium mb-1">
                <span className="text-[#64748B] font-semibold">Low Priority</span>
                <span className="font-semibold text-[#1E293B]">{metrics?.priorities?.low ?? 0}</span>
              </div>
              <div className="w-full bg-[#F1F5F9] h-2 rounded-full overflow-hidden">
                <div
                  className="bg-slate-400 h-full rounded-full transition-all"
                  style={{
                    width: `${Math.min(100, (metrics?.priorities?.low ?? 0) * 10)}%`,
                  }}
                />
              </div>
            </div>
          </div>
        </Card>

        {/* System Administration Shortcuts */}
        <Card className="p-5 space-y-4 border-[#E2E8F0]">
          <div className="flex items-center justify-between border-b border-[#F1F5F9] pb-3">
            <h3 className="text-sm font-bold text-[#1E293B]">Governance & Settings</h3>
            <span className="text-[11px] text-[#94A3B8] font-medium">Core Setup</span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <Link
              to="/super-admin/companies"
              className="p-3 rounded-lg border border-[#E2E8F0] hover:border-[#FECACA] hover:bg-[#FEF2F2] flex flex-col gap-1.5 transition-all group"
            >
              <Building2 className="w-4 h-4 text-[#64748B] group-hover:text-[#ED1C24] transition-colors" />
              <span className="font-semibold text-[#1E293B] group-hover:text-[#C1121F]">Companies</span>
              <span className="text-[11px] text-[#64748B]">Corporate entities</span>
            </Link>

            <Link
              to="/super-admin/departments"
              className="p-3 rounded-lg border border-[#E2E8F0] hover:border-[#FECACA] hover:bg-[#FEF2F2] flex flex-col gap-1.5 transition-all group"
            >
              <Layers className="w-4 h-4 text-[#64748B] group-hover:text-[#ED1C24] transition-colors" />
              <span className="font-semibold text-[#1E293B] group-hover:text-[#C1121F]">Departments</span>
              <span className="text-[11px] text-[#64748B]">Routing units</span>
            </Link>

            <Link
              to="/super-admin/categories"
              className="p-3 rounded-lg border border-[#E2E8F0] hover:border-[#FECACA] hover:bg-[#FEF2F2] flex flex-col gap-1.5 transition-all group"
            >
              <ShieldAlert className="w-4 h-4 text-[#64748B] group-hover:text-[#ED1C24] transition-colors" />
              <span className="font-semibold text-[#1E293B] group-hover:text-[#C1121F]">Categories</span>
              <span className="text-[11px] text-[#64748B]">Issue classification</span>
            </Link>

            <Link
              to="/super-admin/settings"
              className="p-3 rounded-lg border border-[#E2E8F0] hover:border-[#FECACA] hover:bg-[#FEF2F2] flex flex-col gap-1.5 transition-all group"
            >
              <ShieldCheck className="w-4 h-4 text-[#64748B] group-hover:text-[#ED1C24] transition-colors" />
              <span className="font-semibold text-[#1E293B] group-hover:text-[#C1121F]">Settings</span>
              <span className="text-[11px] text-[#64748B]">Security policies</span>
            </Link>

            <Link
              to="/super-admin/knowledge-base"
              className="p-3 rounded-lg border border-[#E2E8F0] hover:border-[#FECACA] hover:bg-[#FEF2F2] flex flex-col gap-1.5 transition-all group col-span-2"
            >
              <BookOpen className="w-4 h-4 text-[#64748B] group-hover:text-[#ED1C24] transition-colors" />
              <span className="font-semibold text-[#1E293B] group-hover:text-[#C1121F]">Knowledge Base</span>
              <span className="text-[11px] text-[#64748B]">Manage, edit, publish & unpublish articles</span>
            </Link>
          </div>
        </Card>

        {/* Recent Audit Events */}
        <Card className="p-5 space-y-4 border-[#E2E8F0]">
          <div className="flex items-center justify-between border-b border-[#F1F5F9] pb-3">
            <h3 className="text-sm font-bold text-[#1E293B]">Recent Audit Logs</h3>
            <Link
              to="/super-admin/audit-logs"
              className="text-xs text-[#C1121F] hover:text-[#ED1C24] font-semibold"
            >
              View All
            </Link>
          </div>

          <div className="space-y-3">
            {recentAudits.length === 0 ? (
              <p className="text-xs text-[#94A3B8] py-4 text-center">No audit records logged yet.</p>
            ) : (
              recentAudits.map((a) => (
                <div key={a.id} className="text-xs flex items-start justify-between gap-2 border-b border-[#F1F5F9] pb-2">
                  <div>
                    <span className="font-semibold text-[#1E293B] block capitalize">
                      {a.action?.replace(/_/g, ' ')}
                    </span>
                    <span className="text-[11px] text-[#64748B] truncate block max-w-[180px]">
                      {a.profiles?.email || 'System Operation'}
                    </span>
                  </div>
                  <span className="text-[10px] text-[#94A3B8] shrink-0 font-medium">
                    {new Date(a.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      {/* Recent Submissions Table */}
      <Card className="p-5 space-y-4 border-[#E2E8F0]">
        <div className="flex items-center justify-between border-b border-[#F1F5F9] pb-3">
          <div>
            <h3 className="text-sm font-bold text-[#1E293B]">Latest Ticket Submissions</h3>
            <p className="text-xs text-[#64748B] mt-0.5">Most recent incoming technical requests.</p>
          </div>
          <Link
            to="/super-admin/tickets"
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#C1121F] hover:text-[#ED1C24]"
          >
            <span>Manage All Tickets</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] text-[#94A3B8] uppercase text-[10px] tracking-wider font-semibold bg-[#F8FAFC]">
                <th className="py-2.5 px-3">Ticket ID</th>
                <th className="py-2.5 px-3">Ticket Type</th>
                <th className="py-2.5 px-3">Requester</th>
                <th className="py-2.5 px-3">Priority</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Assigned IT</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {recentTickets.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-[#94A3B8]">
                    No tickets available.
                  </td>
                </tr>
              ) : (
                recentTickets.map((t) => (
                  <tr
                    key={t.id}
                    tabIndex={0}
                    onClick={() => setSelectedTicketId(t.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedTicketId(t.id);
                      }
                    }}
                    className="hover:bg-[#FEF2F2]/40 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ed1c24] focus:bg-red-50/40"
                  >
                    <td className="py-3 px-3 font-mono font-semibold text-[#1E293B]">
                      {t.ticket_number || t.id.slice(0, 8)}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <TicketTypeBadge type={t.ticket_type} ticketNumber={t.ticket_number} />
                    </td>
                    <td className="py-3 px-3 text-[#64748B]">
                      <div>{t.requester_name || 'Employee'}</div>
                      <div className="text-[10px] text-[#94A3B8]">{t.departments?.name || 'General'}</div>
                    </td>
                    <td className="py-3 px-3">
                      <PriorityBadge priority={t.priority} />
                    </td>
                    <td className="py-3 px-3">
                      <StatusBadge status={t.status} />
                    </td>
                    <td className="py-3 px-3 text-[#64748B]">
                      {t.assignee?.first_name
                        ? `${t.assignee.first_name} ${t.assignee.last_name || ''}`
                        : <span className="text-amber-600 font-medium italic">Unassigned</span>}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <TicketDetailDrawer
        isOpen={Boolean(selectedTicketId)}
        ticketId={selectedTicketId}
        onClose={() => setSelectedTicketId(null)}
        onTicketUpdated={() => setRefreshTick((k) => k + 1)}
      />
    </div>
  );
}
