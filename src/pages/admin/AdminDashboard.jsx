import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Ticket,
  AlertCircle,
  Clock,
  FolderOpen,
  Users,
  ShieldCheck,
} from 'lucide-react';
import Card from '../../components/ui/Card';
import AnimatedNumber from '../../components/ui/AnimatedNumber';
import PriorityBadge from '../../components/ui/PriorityBadge';
import TicketTypeBadge from '../../components/ui/TicketTypeBadge';
import { fetchDashboardMetrics, fetchAdminTickets, fetchITSupportTeam } from '../../services/admin/adminService';
import { useAuth } from '../../context/useAuth';
import MonthlyTicketOverviewChart from '../../components/dashboard/MonthlyTicketOverviewChart';
import CategoryDistributionPieChart from '../../components/dashboard/CategoryDistributionPieChart';
import ReturnedTicketAnalyticsCard from '../../components/dashboard/ReturnedTicketAnalyticsCard';
import { subscribeToTicketChanges, subscribeToTicketActivity } from '../../services/realtimeService';
import TicketDetailDrawer from '../../components/tickets/TicketDetailDrawer';

export default function AdminDashboard() {
  const { profile } = useAuth();
  const [metrics, setMetrics] = useState(null);
  const [incomingTickets, setIncomingTickets] = useState([]);
  const [itSupportStaff, setItSupportStaff] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedTicketId, setSelectedTicketId] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let isMounted = true;
    async function loadData({ silent = false } = {}) {
      if (!silent) setIsLoading(true);
      try {
        const [metricData, ticketRes, staffRes] = await Promise.all([
          fetchDashboardMetrics('admin', profile?.company_id),
          fetchAdminTickets({ status: 'New', companyId: profile?.company_id || null }),
          fetchITSupportTeam(),
        ]);

        if (isMounted) {
          setMetrics(metricData);
          setIncomingTickets((ticketRes.data || []).slice(0, 6));
          const scopedStaff = profile?.company_id
            ? (staffRes.data || []).filter(
              (s) => String(s.company_id ?? s.companyId ?? '') === String(profile.company_id)
            )
            : staffRes.data || [];
          setItSupportStaff(scopedStaff.slice(0, 5));
        }
      } finally {
        if (isMounted && !silent) setIsLoading(false);
      }
    }

    loadData();

    // Real-time synchronization when tickets or return/reopen activities change in Supabase
    const unsubscribe = subscribeToTicketChanges(
      () => {
        if (isMounted) loadData({ silent: true });
      },
      { channelPrefix: 'admin-dashboard' }
    );
    const unsubscribeActivity = subscribeToTicketActivity(
      () => {
        if (isMounted) loadData({ silent: true });
      },
      { debounceMs: 250 }
    );

    return () => {
      isMounted = false;
      unsubscribe();
      unsubscribeActivity();
    };
  }, [profile?.company_id, refreshTick]);

  const stats = [
    {
      label: 'All Tickets',
      value: metrics?.total ?? 0,
      icon: Ticket,
      color: 'text-gray-700',
      bgColor: 'bg-gray-100',
      to: '/admin/tickets',
    },
    {
      label: 'New Queue',
      value: metrics?.new ?? 0,
      icon: AlertCircle,
      color: 'text-blue-600',
      bgColor: 'bg-blue-50',
      to: '/admin/tickets?status=New',
    },
    {
      label: 'In Progress',
      value: metrics?.inProgress ?? 0,
      icon: Clock,
      color: 'text-amber-600',
      bgColor: 'bg-amber-50',
      to: '/admin/tickets?status=In Progress',
    },
    {
      label: 'Unassigned',
      value: metrics?.unassigned ?? 0,
      icon: FolderOpen,
      color: 'text-purple-600',
      bgColor: 'bg-purple-50',
      to: '/admin/tickets?assignedTo=unassigned',
    },
    {
      label: 'Assigned',
      value: metrics?.assigned ?? 0,
      icon: ShieldCheck,
      color: 'text-emerald-600',
      bgColor: 'bg-emerald-50',
      to: '/admin/tickets',
    },
    {
      label: 'IT Technicians',
      value: itSupportStaff.length,
      icon: Users,
      color: 'text-rose-600',
      bgColor: 'bg-rose-50',
      to: '/admin/it-support',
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
              className="group flex flex-col h-full w-full min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-[8px]"
            >
              <Card
                noPadding
                className="w-full h-full min-h-[120px] rounded-[8px] border border-gray-200 shadow-xs flex flex-col justify-between hover:border-blue-300 hover:bg-blue-50/20 transition-all bg-white"
              >
                <div className="p-3.5 flex flex-col flex-1 justify-between h-full w-full">
                  {/* Top Row: Left Label & Right Icon (Vertically Centered) */}
                  <div className="flex items-center justify-between gap-2 h-7 min-h-[28px] w-full min-w-0">
                    <span
                      className="text-xs font-semibold text-gray-500 truncate tracking-tight select-none min-w-0 flex-1 text-left"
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
                    <div className="text-2xl font-bold text-gray-900 group-hover:text-blue-600 transition-colors leading-none tracking-tight tabular-nums">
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
        role="admin"
        awaitingReviewCount={metrics?.reopened ?? 0}
        totalReopenEvents={metrics?.totalReopenEvents ?? 0}
        resolvedCount={metrics?.resolved ?? 0}
        monthlyTrend={metrics?.reopenedMonthlyTrend ?? []}
        isLoading={isLoading}
      />

      {/* Monthly Ticket Overview Grouped Bar Chart */}
      <MonthlyTicketOverviewChart
        role="admin"
        companyId={profile?.company_id || profile?.companyId}
        refreshKey={`${metrics?.total}-${metrics?.inProgress}-${metrics?.resolved}`}
      />

      {/* Ticket Category Analytics Pie/Donut Chart */}
      <CategoryDistributionPieChart
        role="admin"
        companyId={profile?.company_id || profile?.companyId}
        refreshKey={`${metrics?.total}-${metrics?.inProgress}-${metrics?.resolved}`}
      />

      {/* Main Operations Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Incoming Unassigned & New Tickets */}
        <div className="lg:col-span-2">
          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-gray-900">Incoming Dispatch Queue</h3>
                <p className="text-xs text-gray-500 mt-0.5">Tickets awaiting assignment or initial response.</p>
              </div>
              <Link
                to="/admin/tickets?status=New"
                className="text-xs font-semibold text-blue-600 hover:text-blue-800"
              >
                View All New →
              </Link>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-gray-100 text-gray-400 uppercase text-[10px] tracking-wider">
                    <th className="py-2.5 px-3">Ticket ID</th>
                    <th className="py-2.5 px-3">Ticket Type</th>
                    <th className="py-2.5 px-3">Priority</th>
                    <th className="py-2.5 px-3">Department</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {incomingTickets.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-gray-400">
                        No tickets available.
                      </td>
                    </tr>
                  ) : (
                    incomingTickets.map((t) => (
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
                        className="hover:bg-gray-50/70 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ed1c24] focus:bg-red-50/40"
                      >
                        <td className="py-3 px-3 font-mono font-semibold text-gray-800">
                          {t.ticket_number || t.id.slice(0, 8)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <TicketTypeBadge type={t.ticket_type} ticketNumber={t.ticket_number} />
                        </td>
                        <td className="py-3 px-3">
                          <PriorityBadge priority={t.priority} />
                        </td>
                        <td className="py-3 px-3 text-gray-600">
                          {t.departments?.name || 'General'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        {/* IT Support Team Status */}
        <div>
          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-gray-900">IT Support Team</h3>
                <p className="text-xs text-gray-500 mt-0.5">Technicians available for routing.</p>
              </div>
              <Link to="/admin/it-support" className="text-xs text-[#ed1c24] hover:underline font-semibold">
                Manage
              </Link>
            </div>

            <div className="space-y-3">
              {itSupportStaff.length === 0 ? (
                <p className="text-xs text-gray-400 py-6 text-center">No IT technicians registered.</p>
              ) : (
                itSupportStaff.map((staff) => (
                  <div key={staff.id} className="p-2.5 rounded-lg border border-gray-100 bg-gray-50/50 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-7 h-7 rounded-full bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center shrink-0">
                        {staff.first_name ? staff.first_name[0] : 'T'}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-gray-900 truncate">
                          {staff.first_name} {staff.last_name}
                        </div>
                        <div className="text-[11px] text-gray-500 truncate">{staff.departments?.name || 'Service Desk'}</div>
                      </div>
                    </div>
                    <span className="text-[11px] px-2 py-0.5 rounded-full font-medium bg-emerald-50 text-emerald-700 border border-emerald-100 shrink-0">
                      Available
                    </span>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      </div>

      <TicketDetailDrawer
        isOpen={Boolean(selectedTicketId)}
        ticketId={selectedTicketId}
        onClose={() => setSelectedTicketId(null)}
        onTicketUpdated={() => setRefreshTick((k) => k + 1)}
      />
    </div>
  );
}
