import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Ticket,
  Clock,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  ShieldCheck,
  RefreshCw,
  MessageSquare,
  AlertTriangle,
  FileText,
  Activity,
  Layers,
  ExternalLink,
  Archive,
  Check,
} from 'lucide-react';
import Card from '../../components/ui/Card';
import AnimatedNumber from '../../components/ui/AnimatedNumber';
import Button from '../../components/ui/Button';
import StatusBadge from '../../components/ui/StatusBadge';
import PriorityBadge from '../../components/ui/PriorityBadge';
import TicketTypeBadge from '../../components/ui/TicketTypeBadge';
import SupportLevelBadge from '../../components/ui/SupportLevelBadge';
import { resolveTicketType } from '../../data/categories';
import { useAuth } from '../../context/useAuth';
import { useToast } from '../../context/useToast';
import { supabase } from '../../utils/supabase';
import {
  fetchTechnicianMetrics,
  updateAssignedTicketStatus,
} from '../../services/itSupportService';
import { isPasswordChangeRequest } from '../../services/passwordTicketService';
import {
  subscribeToTicketChanges,
  subscribeToTicketActivity,
  subscribeToNotificationChanges,
} from '../../services/realtimeService';
import TicketDetailDrawer from '../../components/tickets/TicketDetailDrawer';

export default function ITSupportDashboard() {
  const { profile } = useAuth();
  const { toast } = useToast();
  const [selectedTicketId, setSelectedTicketId] = useState(null);
  const [assignedTickets, setAssignedTickets] = useState([]);
  const [activities, setActivities] = useState([]);
  const [metrics, setMetrics] = useState({
    assigned: 0,
    newAssignments: 0,
    inProgress: 0,
    pendingResolution: 0,
    closed: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [acceptingId, setAcceptingId] = useState(null);

  const loadDashboardData = useCallback(async ({ silent = false } = {}) => {
    if (!profile?.id) return;
    if (!silent) setIsLoading(true);
    try {
      // 1. Fetch metrics strictly for this technician
      const metricsData = await fetchTechnicianMetrics(profile.id);
      setMetrics(metricsData);

      // 2. Fetch assigned tickets with requester & category info
      const { data: ticketsData, error: tErr } = await supabase
        .from('tickets')
        .select(`
          id,
          ticket_number,
          subject,
          description,
          request_source,
          status,
          priority,
          ticket_type,
          support_level,
          created_at,
          updated_at,
          department_id,
          ticket_categories(id, name),
          ticket_subcategories(id, name),
          departments(id, name),
          requester:profiles!requester_id(id, first_name, last_name, email, departments(name))
        `)
        .eq('assigned_to', profile.id)
        .order('updated_at', { ascending: false });

      if (!tErr && ticketsData) {
        const eligibleTickets = ticketsData.filter((t) => !isPasswordChangeRequest(t));
        setAssignedTickets(eligibleTickets);

        // 3. Fetch recent activity for eligible tickets assigned to this technician
        const ticketIds = eligibleTickets.map((t) => t.id);
        if (ticketIds.length > 0) {
          const { data: actData } = await supabase
            .from('ticket_activity')
            .select('*')
            .in('ticket_id', ticketIds)
            .order('created_at', { ascending: false })
            .limit(10);

          if (actData) {
            setActivities(actData);
          }
        } else {
          setActivities([]);
        }
      }
    } catch (err) {
      console.error('Error loading technician dashboard:', err);
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [profile?.id]);

  useEffect(() => {
    loadDashboardData();
    const refreshSilently = () => loadDashboardData({ silent: true });
    const unsubTickets = subscribeToTicketChanges(refreshSilently, {
      channelPrefix: 'it-support-dashboard',
    });
    const unsubActivity = subscribeToTicketActivity(refreshSilently, {
      debounceMs: 250,
    });
    const unsubNotifs = profile?.id
      ? subscribeToNotificationChanges(refreshSilently, {
          filter: `user_id=eq.${profile.id}`,
          debounceMs: 150,
        })
      : () => {};
    return () => {
      unsubTickets();
      unsubActivity();
      unsubNotifs();
    };
  }, [loadDashboardData, profile?.id]);

  const handleAcceptTicket = async (ticketId) => {
    if (!profile?.id || acceptingId) return;
    setAcceptingId(ticketId);
    try {
      const { success, error } = await updateAssignedTicketStatus(
        ticketId,
        profile.id,
        'In Progress'
      );
      if (success) {
        toast.success('Assignment accepted. Ticket moved to In Progress.');
        await loadDashboardData();
      } else {
        toast.error(error || 'Unable to accept ticket assignment.');
      }
    } catch (err) {
      toast.error(err?.message || 'Unable to accept ticket assignment.');
    } finally {
      setAcceptingId(null);
    }
  };

  // Priority counts breakdown from technician's assigned tickets
  const priorityCounts = {
    high: assignedTickets.filter(
      (t) => t.priority === 'High' || t.priority === 'Critical'
    ).length,
    medium: assignedTickets.filter((t) => t.priority === 'Medium').length,
    low: assignedTickets.filter((t) => t.priority === 'Low').length,
  };

  const statCards = [
    {
      label: 'Assigned Tickets',
      value: metrics.assigned,
      icon: Ticket,
      to: '/it-support/tickets',
      iconColor: 'text-[#ed1c24]',
      iconBg: 'bg-red-50',
    },
    {
      label: 'New Assignments',
      value: metrics.newAssignments,
      icon: AlertCircle,
      to: '/it-support/tickets?status=New',
      iconColor: 'text-indigo-600',
      iconBg: 'bg-indigo-50',
    },
    {
      label: 'In Progress',
      value: metrics.inProgress,
      icon: Clock,
      to: '/it-support/tickets?status=In Progress',
      iconColor: 'text-amber-600',
      iconBg: 'bg-amber-50',
    },
    {
      label: 'Pending Resolution',
      value: metrics.pendingResolution ?? 0,
      icon: Clock,
      to: '/it-support/tickets?status=Pending Resolution',
      iconColor: 'text-purple-600',
      iconBg: 'bg-purple-50',
    },
    {
      label: 'Resolved',
      value: metrics.resolved ?? 0,
      icon: CheckCircle2,
      to: '/it-support/tickets?status=Resolved',
      iconColor: 'text-emerald-600',
      iconBg: 'bg-emerald-50',
    },
  ];

  const formatDate = (isoString) => {
    if (!isoString) return '—';
    try {
      const d = new Date(isoString);
      return d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    } catch {
      return isoString;
    }
  };

  return (
    <div className="space-y-6">
      {/* 5 Standardized Dashboard Statistic Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
        {statCards.map((stat) => {
          const Icon = stat.icon;
          return (
            <Link
              key={stat.label}
              to={stat.to}
              className="group block focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ed1c24] rounded-[8px]"
            >
              <Card
                noPadding
                className="h-[120px] bg-white border border-gray-200 hover:border-[#ed1c24]/40 hover:shadow-sm rounded-[8px] transition-all duration-150"
              >
                <div className="h-full p-4 flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-xs font-semibold text-gray-500 truncate tracking-tight"
                      title={stat.label}
                    >
                      {stat.label}
                    </span>
                    <div
                      className={`p-2 rounded-lg ${stat.iconBg} flex items-center justify-center shrink-0`}
                    >
                      <Icon className={`w-4 h-4 ${stat.iconColor}`} />
                    </div>
                  </div>
                  <div className="text-2xl font-bold text-gray-900 group-hover:text-[#ed1c24] transition-colors leading-none tracking-tight tabular-nums">
                    {isLoading ? '...' : <AnimatedNumber value={stat.value} />}
                  </div>
                </div>
              </Card>
            </Link>
          );
        })}
      </div>

      {/* Quick Access Actions Bar */}
      <div className="bg-white rounded-[8px] border border-gray-200 p-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-gray-700 uppercase tracking-wider">
            <Layers className="w-4 h-4 text-[#ed1c24]" />
            <span>Quick Access</span>
            <SupportLevelBadge level={profile?.supportLevel || profile?.support_level || 'L1'} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/it-support/tickets"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-gray-700 bg-gray-50 hover:bg-gray-100 border border-gray-200 transition-colors"
            >
              <Ticket className="w-3.5 h-3.5 text-gray-500" />
              <span>View Assigned Tickets</span>
            </Link>
            <Link
              to="/it-support/tickets?status=In Progress"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100/80 border border-amber-200 transition-colors"
            >
              <Clock className="w-3.5 h-3.5 text-amber-600" />
              <span>Continue In-Progress Tickets</span>
            </Link>
            <Link
              to="/it-support/notifications"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100/80 border border-blue-200 transition-colors"
            >
              <Activity className="w-3.5 h-3.5 text-blue-600" />
              <span>View Notifications</span>
            </Link>
          </div>
        </div>
      </div>

      {/* Main Grid: My Recent Assignments & Sidebar (Priority Overview + Recent Activity) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 xl:grid-cols-4 gap-6">
        {/* Left Column: My Recent Assignments (expanded on desktop) */}
        <div className="lg:col-span-2 xl:col-span-3 space-y-6">
          <Card noPadding className="bg-white border border-gray-200 rounded-[8px] shadow-xs overflow-hidden">
            <div className="px-4 py-3.5 sm:px-5 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div>
                <h2 className="text-sm font-bold text-gray-900">My Recent Assignments</h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  Tickets specifically assigned to you awaiting review, action, or resolution
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={loadDashboardData}
                  disabled={isLoading}
                  className="h-8 px-3 inline-flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </Button>
                <Link
                  to="/it-support/tickets"
                  className="h-8 inline-flex items-center gap-1 text-xs font-semibold text-[#ed1c24] hover:text-[#c1121f] whitespace-nowrap"
                >
                  <span>View All ({assignedTickets.length})</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>

            {isLoading ? (
              <div className="p-12 text-center text-gray-400 flex items-center justify-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin text-[#ed1c24]" />
                <span className="text-xs font-medium">Loading assigned tickets...</span>
              </div>
            ) : assignedTickets.length === 0 ? (
              <div className="p-12 text-center text-gray-400 space-y-2">
                <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                <p className="text-sm font-bold text-gray-800">
                  No tickets assigned to you at the moment.
                </p>
                <p className="text-xs text-gray-500 max-w-sm mx-auto">
                  No tickets available. When new tickets are assigned to your queue by an IT Administrator, they will appear here.
                </p>
              </div>
            ) : (
              <>
                {/* Desktop & Tablet Fixed-Layout Table (Zero horizontal scroll) */}
                <div className="hidden md:block w-full overflow-x-auto">
                  <table className="w-full table-fixed text-left text-xs border-collapse lg:min-w-0">
                    <colgroup>
                      <col className="w-[22%]" />
                      <col className="w-[18%]" />
                      <col className="w-[10%]" />
                      <col className="w-[10%]" />
                      <col className="w-[14%]" />
                      <col className="w-[12%]" />
                      <col className="w-[14%]" />
                    </colgroup>
                    <thead className="bg-[#f9fafb] text-[10px] font-semibold uppercase tracking-wider text-gray-500 border-b border-gray-200">
                      <tr>
                        <th className="py-2.5 px-3 text-left">Ticket</th>
                        <th className="py-2.5 px-2.5 text-left">Requester</th>
                        <th className="py-2.5 px-2 text-left">Department</th>
                        <th className="py-2.5 px-2 text-left">Priority</th>
                        <th className="py-2.5 px-2 text-left">Status</th>
                        <th className="py-2.5 px-2 text-left">Assigned / Updated</th>
                        <th className="py-2.5 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {assignedTickets.slice(0, 6).map((t) => {
                        const requesterName = t.requester
                          ? `${t.requester.first_name || ''} ${t.requester.last_name || ''}`.trim() ||
                            t.requester.email
                          : 'Employee';
                        const deptName =
                          t.departments?.name ||
                          t.requester?.departments?.name ||
                          'Operations';
                        const isAccepting = acceptingId === t.id;
                        const canAccept = t.status === 'New';

                        return (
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
                            className="hover:bg-gray-50/80 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ed1c24] focus:bg-red-50/40"
                          >
                            <td className="py-3 px-3 align-middle">
                              <div className="font-bold text-gray-900 font-mono text-xs truncate">
                                {t.ticket_number || `TKT-${t.id.slice(0, 6)}`}
                              </div>
                              <div className="text-[11px] text-gray-500 truncate mt-0.5">
                                {resolveTicketType(t.ticket_type, t.ticket_number) || 'Unclassified'} • {t.ticket_categories?.name || 'General'}
                              </div>
                            </td>
                            <td
                              className="py-3 px-2.5 align-middle font-medium text-gray-800 text-xs truncate"
                              title={requesterName}
                            >
                              {requesterName}
                            </td>
                            <td
                              className="py-3 px-2 align-middle text-gray-600 text-xs truncate"
                              title={deptName}
                            >
                              {deptName}
                            </td>
                            <td className="py-3 px-2 align-middle">
                              <div className="flex items-center gap-1.5">
                                <TicketTypeBadge type={t.ticket_type} ticketNumber={t.ticket_number} />
                                <PriorityBadge priority={t.priority} className="text-[11px] px-2 py-0.5" />
                              </div>
                            </td>
                            <td className="py-3 px-2 align-middle">
                              <StatusBadge status={t.status} className="text-[11px] px-2 py-0.5" />
                            </td>
                            <td className="py-3 px-2 align-middle text-gray-500 text-[11px] tabular-nums whitespace-nowrap">
                              {formatDate(t.updated_at || t.created_at)}
                            </td>
                            <td className="py-3 px-3 align-middle text-right">
                              {canAccept ? (
                                <button
                                  type="button"
                                  disabled={isAccepting}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleAcceptTicket(t.id);
                                  }}
                                  className="h-7 px-2.5 rounded-[6px] bg-[#ed1c24] text-white hover:bg-[#c1121f] focus:outline-none focus:ring-2 focus:ring-[#ed1c24]/30 active:scale-[0.98] disabled:opacity-50 font-semibold text-[11px] inline-flex items-center gap-1 transition-all whitespace-nowrap cursor-pointer"
                                  title="Accept Assignment and move to In Progress"
                                >
                                  <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                                  <span>{isAccepting ? 'Accepting...' : 'Accept'}</span>
                                </button>
                              ) : (
                                <span className="text-[11px] text-gray-400">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Compact Cards (<768px) */}
                <div className="md:hidden divide-y divide-gray-100">
                  {assignedTickets.slice(0, 6).map((t) => {
                    const requesterName = t.requester
                      ? `${t.requester.first_name || ''} ${t.requester.last_name || ''}`.trim() ||
                        t.requester.email
                      : 'Employee';
                    const deptName =
                      t.departments?.name ||
                      t.requester?.departments?.name ||
                      'Operations';
                    const isAccepting = acceptingId === t.id;
                    const canAccept = t.status === 'New';

                    return (
                      <div
                        key={t.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedTicketId(t.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedTicketId(t.id);
                          }
                        }}
                        className="p-4 space-y-2.5 hover:bg-gray-50/80 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ed1c24] focus:bg-red-50/40"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-mono text-xs font-bold text-gray-900">
                              {t.ticket_number || `TKT-${t.id.slice(0, 6)}`}
                            </div>
                            <p className="text-xs font-medium text-gray-800 line-clamp-2 mt-0.5">
                              {resolveTicketType(t.ticket_type, t.ticket_number) || 'Unclassified'} • {t.ticket_categories?.name || 'General'}
                            </p>
                          </div>
                          <StatusBadge status={t.status} className="text-[11px] px-2 py-0.5 shrink-0" />
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-600">
                          <span>
                            {requesterName} • {deptName}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <TicketTypeBadge type={t.ticket_type} ticketNumber={t.ticket_number} />
                            <PriorityBadge priority={t.priority} className="text-[11px] px-2 py-0.5" />
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-gray-100">
                          <span className="text-[11px] text-gray-500 tabular-nums">
                            {formatDate(t.updated_at || t.created_at)}
                          </span>
                          {canAccept && (
                            <button
                              type="button"
                              disabled={isAccepting}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleAcceptTicket(t.id);
                              }}
                              className="h-8 px-3 rounded-[6px] bg-[#ed1c24] text-white hover:bg-[#c1121f] disabled:opacity-50 font-semibold text-xs inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>{isAccepting ? 'Accepting...' : 'Accept Assignment'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </Card>
        </div>

        {/* Right Column (1 Col on lg & xl): Priority Overview & Recent Activity */}
        <div className="lg:col-span-1 xl:col-span-1 space-y-6">
          {/* Priority Overview Card */}
          <Card className="p-5 bg-white border border-gray-200 rounded-[8px] shadow-xs space-y-4">
            <div className="border-b border-gray-100 pb-3 flex items-center justify-between">
              <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider">
                Priority Overview
              </h3>
              <span className="text-[11px] text-gray-400 font-medium">
                {assignedTickets.length} Total
              </span>
            </div>

            <div className="space-y-3">
              {/* High / Critical */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-red-700 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>High / Critical</span>
                  </span>
                  <span className="font-bold text-gray-900">{priorityCounts.high}</span>
                </div>
                <div className="h-2 w-full bg-gray-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-red-500 rounded-full transition-all"
                    style={{
                      width: `${
                        assignedTickets.length > 0
                          ? (priorityCounts.high / assignedTickets.length) * 100
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>

              {/* Medium */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-amber-700 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    <span>Medium Priority</span>
                  </span>
                  <span className="font-bold text-gray-900">{priorityCounts.medium}</span>
                </div>
                <div className="h-2 w-full bg-gray-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-500 rounded-full transition-all"
                    style={{
                      width: `${
                        assignedTickets.length > 0
                          ? (priorityCounts.medium / assignedTickets.length) * 100
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>

              {/* Low */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-blue-700 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5" />
                    <span>Low Priority</span>
                  </span>
                  <span className="font-bold text-gray-900">{priorityCounts.low}</span>
                </div>
                <div className="h-2 w-full bg-gray-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-500 rounded-full transition-all"
                    style={{
                      width: `${
                        assignedTickets.length > 0
                          ? (priorityCounts.low / assignedTickets.length) * 100
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>
            </div>
          </Card>

          {/* Recent Activity Card */}
          <Card className="p-5 bg-white border border-gray-200 rounded-[8px] shadow-xs space-y-4">
            <div className="border-b border-gray-100 pb-3 flex items-center justify-between">
              <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[#ed1c24]" />
                <span>Recent Activity</span>
              </h3>
            </div>

            {activities.length === 0 ? (
              <div className="py-6 text-center text-gray-400">
                <p className="text-xs font-semibold text-gray-600">No recent activity yet.</p>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  Your ticket actions and status transitions will be logged here.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {activities.slice(0, 5).map((act) => (
                  <div key={act.id} className="text-xs space-y-0.5 border-l-2 border-gray-200 pl-3">
                    <p className="font-semibold text-gray-900">
                      {act.description || `${act.activity_type}: ${act.new_value || ''}`}
                    </p>
                    <p className="text-[10px] text-gray-400">
                      {formatDate(act.created_at)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>

      <TicketDetailDrawer
        isOpen={Boolean(selectedTicketId)}
        ticketId={selectedTicketId}
        onClose={() => setSelectedTicketId(null)}
        onTicketUpdated={() => loadDashboardData()}
      />
    </div>
  );
}
