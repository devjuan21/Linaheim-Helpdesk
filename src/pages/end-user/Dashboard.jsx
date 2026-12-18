import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Ticket,
  Clock,
  CheckCircle2,
  AlertCircle,
  FolderOpen,
  PlusCircle,
  Inbox,
  KeyRound,
  RotateCcw,
  ExternalLink,
  ShieldCheck,
  ArrowRight,
  Activity,
} from 'lucide-react';
import Card from '../../components/ui/Card';
import AnimatedNumber from '../../components/ui/AnimatedNumber';
import EmptyState from '../../components/ui/EmptyState';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import Textarea from '../../components/ui/Textarea';
import FormField from '../../components/ui/FormField';
import StatusBadge from '../../components/ui/StatusBadge';
import TicketTypeBadge from '../../components/ui/TicketTypeBadge';
import { useHelpdesk } from '../../context/useHelpdesk';
import { useToast } from '../../context/useToast';
import {
  confirmTicketResolution,
  rejectTicketResolution,
  reopenTicket as reopenTicketService,
} from '../../services/ticketService';
import TicketDetailDrawer from '../../components/tickets/TicketDetailDrawer';

function formatDashboardTimestamp(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function Dashboard() {
  const {
    metrics,
    tickets,
    resolveTicket,
    reopenTicket,
    returnTicketForReview,
    refreshUserTickets,
    userProfile,
  } = useHelpdesk();
  const { toast } = useToast();
  const [selectedTicketId, setSelectedTicketId] = useState(null);

  const firstName = useMemo(() => {
    const rawName = userProfile?.fullName || userProfile?.full_name || userProfile?.name || '';
    const trimmed = String(rawName).trim();
    return trimmed ? trimmed.split(/\s+/)[0] : '';
  }, [userProfile]);

  const [isProcessingAction, setIsProcessingAction] = useState(false);

  // Confirm Modal state
  const [selectedTicketForConfirm, setSelectedTicketForConfirm] = useState(null);

  // Reopen Modal state
  const [isReopenModalOpen, setIsReopenModalOpen] = useState(false);
  const [selectedTicketForReopen, setSelectedTicketForReopen] = useState(null);
  const [reopenReason, setReopenReason] = useState('');
  const [reopenError, setReopenError] = useState(null);

  // Tickets awaiting end-user resolution confirmation
  const pendingConfirmationTickets = tickets.filter(
    (t) => t.status === 'Pending Resolution' || (t.status === 'Resolved' && !t.confirmed_at)
  );

  const handleConfirmResolution = async (ticket) => {
    if (!ticket || isProcessingAction) return;
    setIsProcessingAction(true);
    try {
      await confirmTicketResolution(ticket.uuid || ticket.id, {
        callerId: userProfile?.id,
        callerRole: 'end_user',
      });
      resolveTicket(ticket.id);
      setSelectedTicketForConfirm(null);
      if (typeof refreshUserTickets === 'function') {
        await refreshUserTickets();
      }
      toast.success('Ticket successfully marked as Resolved.', 3500);
    } catch (err) {
      toast.error(err.message || 'Failed to confirm resolution. Please try again.', 4000);
    } finally {
      setIsProcessingAction(false);
    }
  };

  const handleReopenSubmit = async (e) => {
    e.preventDefault();
    if (!reopenReason.trim()) {
      setReopenError('Please provide a reason explaining why the issue is not fixed.');
      return;
    }
    if (!selectedTicketForReopen || isProcessingAction) return;

    setIsProcessingAction(true);
    setReopenError(null);
    try {
      const actorOpts = {
        callerId: userProfile?.id,
        callerRole: 'end_user',
        actorName: userProfile?.fullName || userProfile?.name || 'End User',
      };

      const res = await rejectTicketResolution(
        selectedTicketForReopen.uuid || selectedTicketForReopen.id,
        reopenReason,
        actorOpts
      );
      if (typeof returnTicketForReview === 'function') {
        returnTicketForReview(selectedTicketForReopen.id, reopenReason);
      }
      if (typeof refreshUserTickets === 'function') {
        await refreshUserTickets();
      }
      toast.info(
        res.message ||
          `Ticket ${selectedTicketForReopen.ticket_number || selectedTicketForReopen.id} has been reopened and returned to Administration for review and reassignment.`,
        4000
      );
      setIsReopenModalOpen(false);
      setSelectedTicketForReopen(null);
      setReopenReason('');
    } catch (err) {
      setReopenError(err.message || 'Failed to reopen ticket.');
    } finally {
      setIsProcessingAction(false);
    }
  };

  const summaryCards = [
    {
      label: 'Total Tickets',
      count: metrics.total,
      icon: Ticket,
      color: 'text-gray-700',
      bgColor: 'bg-gray-100',
      href: '/my-tickets',
    },
    {
      label: 'New',
      count: metrics.new,
      icon: AlertCircle,
      color: 'text-blue-600',
      bgColor: 'bg-blue-50',
      href: '/my-tickets?status=New',
    },
    {
      label: 'In Progress',
      count: metrics.inProgress,
      icon: Clock,
      color: 'text-amber-600',
      bgColor: 'bg-amber-50',
      href: `/my-tickets?status=${encodeURIComponent('In Progress')}`,
    },
    {
      label: 'Pending Resolution',
      count: metrics.pendingResolution ?? 0,
      icon: FolderOpen,
      color: 'text-purple-600',
      bgColor: 'bg-purple-50',
      href: `/my-tickets?status=${encodeURIComponent('Pending Resolution')}`,
    },
    {
      label: 'Resolved',
      count: metrics.resolved,
      icon: CheckCircle2,
      color: 'text-emerald-600',
      bgColor: 'bg-emerald-50',
      href: '/my-tickets?status=Resolved',
    },
  ];

  const recentTickets = useMemo(() => {
    return [...tickets]
      .sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt))
      .slice(0, 5);
  }, [tickets]);

  const statusDistribution = useMemo(() => {
    const total = Number(metrics.total) || 0;
    const rows = [
      { label: 'New', count: Number(metrics.new) || 0, barColor: 'bg-blue-600', dotColor: 'bg-blue-600' },
      { label: 'In Progress', count: Number(metrics.inProgress) || 0, barColor: 'bg-amber-500', dotColor: 'bg-amber-500' },
      { label: 'Pending Resolution', count: Number(metrics.pendingResolution) || 0, barColor: 'bg-purple-600', dotColor: 'bg-purple-600' },
      { label: 'Resolved', count: Number(metrics.resolved) || 0, barColor: 'bg-emerald-600', dotColor: 'bg-emerald-600' },
    ];
    return rows.map((row) => ({
      ...row,
      percentage: total > 0 ? Math.round((row.count / total) * 100) : 0,
    }));
  }, [metrics]);

  const recentActivity = useMemo(() => {
    const items = [];
    for (const ticket of tickets) {
      const ticketLabel = ticket.ticket_number || ticket.id;
      if (Array.isArray(ticket.timeline)) {
        for (const entry of ticket.timeline) {
          if (!entry?.timestamp) continue;
          items.push({
            id: `act-${ticket.id}-${entry.id}`,
            ticketId: ticket.id,
            ticketNumber: ticketLabel,
            subject: ticket.subject,
            summary: entry.description || entry.title || 'Ticket updated',
            timestamp: entry.timestamp,
          });
        }
      }
      if (Array.isArray(ticket.conversation)) {
        for (const msg of ticket.conversation) {
          if (!msg?.timestamp) continue;
          const authorLabel = msg.author || (msg.isStaff ? 'IT Support' : 'You');
          items.push({
            id: `msg-${ticket.id}-${msg.id}`,
            ticketId: ticket.id,
            ticketNumber: ticketLabel,
            subject: ticket.subject,
            summary: `${authorLabel} replied: ${msg.text || ''}`.trim(),
            timestamp: msg.timestamp,
          });
        }
      }
    }
    return items
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
      .slice(0, 5);
  }, [tickets]);

  return (
    <div className="space-y-5">
      {/* Dashboard Header */}
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-bold text-[#111827] leading-tight tracking-tight">
            Dashboard
          </h1>
          <p className="text-[14px] text-[#6b7280] mt-0.5">
            {firstName
              ? `Welcome back, ${firstName}. Track your IT support requests and latest updates.`
              : 'Track your IT support requests and latest updates.'}
          </p>
        </div>
        <Link to="/create-ticket" className="shrink-0">
          <Button variant="primary" icon={PlusCircle}>
            Create New Ticket
          </Button>
        </Link>
      </header>
      {/* Resolved Tickets Confirmation Card */}
      {pendingConfirmationTickets.length > 0 && (
        <div className="space-y-3">
          {pendingConfirmationTickets.map((ticket) => {
            const isPassword =
              ticket.subject?.toLowerCase().includes('password') ||
              ticket.category?.toLowerCase().includes('account') ||
              ticket.category?.toLowerCase().includes('access') ||
              ticket.description?.toLowerCase().includes('password');

            return (
              <div
                key={ticket.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedTicketId(ticket.uuid || ticket.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedTicketId(ticket.uuid || ticket.id);
                  }
                }}
                className="bg-white rounded-[8px] border-2 border-emerald-200 hover:border-emerald-300 p-5 shadow-xs relative overflow-hidden transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ed1c24]"
              >
                <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-full bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center shrink-0">
                      {isPassword ? <KeyRound className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-100 text-emerald-800 uppercase tracking-wider">
                          Resolved — Confirmation Required
                        </span>
                        <span className="text-xs font-mono font-semibold text-gray-500">
                          {ticket.ticket_number || ticket.id}
                        </span>
                      </div>
                      <h4 className="text-sm font-bold text-gray-900">{ticket.subject}</h4>
                      <p className="text-xs text-gray-600 mt-0.5">
                        {isPassword
                          ? 'IT Support has resolved your password reset request. Please confirm whether you can now access your account with your new password, or report if an issue persists.'
                          : 'IT Support has marked this ticket as Resolved. Please confirm if the solution works for you or report if further assistance is needed.'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-stretch md:self-auto justify-end pt-2 md:pt-0 border-t md:border-t-0 border-gray-100">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedTicketForReopen(ticket);
                        setReopenReason('');
                        setReopenError(null);
                        setIsReopenModalOpen(true);
                      }}
                      disabled={isProcessingAction}
                      className="text-amber-700 border-amber-300 hover:bg-amber-50 text-xs font-semibold flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Report Issue / Reopen</span>
                    </Button>

                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedTicketForConfirm(ticket);
                      }}
                      disabled={isProcessingAction}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs"
                      aria-label="Confirm Resolved"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Confirm Resolution</span>
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Ticket Summary Cards */}
      <section aria-labelledby="summary-heading">
        <h2 id="summary-heading" className="text-[12px] font-semibold text-[#6b7280] uppercase tracking-wider mb-2.5">
          Ticket Overview
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {summaryCards.map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.label}
                to={card.href}
                className="group bg-white rounded-[8px] border border-[#e5e7eb] px-4 py-3.5 shadow-xs flex flex-col justify-between gap-2.5 hover:border-gray-300 transition-colors focus:outline-none focus:ring-2 focus:ring-[#ed1c24]/25"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#6b7280] truncate" title={card.label}>
                    {card.label}
                  </span>
                  <span className={`w-7 h-7 rounded-[6px] ${card.bgColor} ${card.color} shrink-0 inline-flex items-center justify-center`}>
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[26px] font-bold text-[#111827] tabular-nums leading-none tracking-tight">
                    <AnimatedNumber value={card.count} />
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-gray-300 group-hover:text-[#ed1c24] transition-colors shrink-0" />
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Recent Tickets Section */}
      <Card
        title="Recent Tickets"
        subtitle="Your most recently updated support requests"
        noPadding
        headerActions={
          <Link
            to="/my-tickets"
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#ed1c24] hover:text-[#c1121f] transition-colors"
          >
            View All Tickets
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        }
      >
        {recentTickets.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Inbox}
              title="No tickets available."
              description="You have not submitted any technical support requests. When you submit a ticket, it will appear here with real-time status updates."
              action={
                <Link to="/create-ticket">
                  <Button variant="primary" icon={PlusCircle}>
                    Create New Ticket
                  </Button>
                </Link>
              }
            />
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#f9fafb] border-b border-[#e5e7eb] text-[12px] font-semibold uppercase tracking-wider text-[#6b7280]">
                    <th className="py-2.5 px-4 whitespace-nowrap">Ticket #</th>
                    <th className="py-2.5 px-4">Ticket Type</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Category</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Last Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-sm">
                  {recentTickets.map((ticket) => (
                    <tr
                      key={ticket.id}
                      tabIndex={0}
                      onClick={() => setSelectedTicketId(ticket.uuid || ticket.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedTicketId(ticket.uuid || ticket.id);
                        }
                      }}
                      className="hover:bg-gray-50/80 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ed1c24] focus:bg-red-50/40"
                    >
                      <td className="py-2.5 px-4 font-mono text-xs font-semibold text-gray-800 whitespace-nowrap">
                        {ticket.ticket_number || ticket.id}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <TicketTypeBadge
                        type={ticket.ticketType || ticket.ticket_type}
                        ticketNumber={ticket.ticket_number || ticket.id}
                      />
                      </td>
                      <td className="py-2.5 px-4 text-xs text-[#6b7280] whitespace-nowrap">
                        {ticket.category || 'General'}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <StatusBadge status={ticket.status} />
                      </td>
                      <td className="py-2.5 px-4 text-xs text-[#6b7280] tabular-nums whitespace-nowrap">
                        {formatDashboardTimestamp(ticket.updatedAt || ticket.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-gray-100">
              {recentTickets.map((ticket) => (
                <div
                  key={ticket.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedTicketId(ticket.uuid || ticket.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedTicketId(ticket.uuid || ticket.id);
                    }
                  }}
                  className="block px-4 py-3 hover:bg-gray-50 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ed1c24]"
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-semibold text-gray-800">
                        {ticket.ticket_number || ticket.id}
                      </span>
                      <TicketTypeBadge
                        type={ticket.ticketType || ticket.ticket_type}
                        ticketNumber={ticket.ticket_number || ticket.id}
                      />
                    </div>
                    <StatusBadge status={ticket.status} />
                  </div>
                  <p className="text-sm font-medium text-[#111827] line-clamp-1">
                    {ticket.ticketType || ticket.ticket_type || 'Unclassified'}
                  </p>
                  <div className="mt-1.5 flex items-center justify-between text-xs text-[#6b7280]">
                    <span>{ticket.category || 'General'}</span>
                    <span className="tabular-nums">{formatDashboardTimestamp(ticket.updatedAt || ticket.createdAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>

      {/* Secondary Information Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* A. My Ticket Status */}
        <Card
          className="lg:col-span-5"
          title="My Ticket Status"
          subtitle="Distribution across your support requests"
        >
          <div className="space-y-3.5">
            {statusDistribution.map((item) => (
              <div key={item.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${item.dotColor} shrink-0`} />
                    <span className="font-medium text-[#111827]">{item.label}</span>
                  </div>
                  <div className="flex items-center gap-2 tabular-nums">
                    <span className="font-semibold text-[#111827]">{item.count}</span>
                    <span className="text-[#6b7280] w-9 text-right">{item.percentage}%</span>
                  </div>
                </div>
                <div className="w-full h-2 rounded-full bg-gray-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${item.barColor} transition-all duration-300`}
                    style={{ width: `${item.percentage}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* B. Recent Ticket Activity */}
        <Card
          className="lg:col-span-7"
          title="Recent Ticket Activity"
          subtitle="Latest updates and replies on your tickets"
        >
          {recentActivity.length === 0 ? (
            <div className="py-6 text-center">
              <Activity className="w-6 h-6 text-gray-300 mx-auto mb-2" />
              <p className="text-sm font-medium text-gray-700">No recent ticket activity recorded.</p>
              <p className="text-xs text-[#6b7280] mt-1">
                Status updates and replies from IT Support will appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-gray-100">
              {recentActivity.map((item) => (
                <Link
                  key={item.id}
                  to={`/my-tickets/${item.ticketId}`}
                  className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3 group"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded-[4px] bg-gray-100 text-gray-800">
                        {item.ticketNumber}
                      </span>
                      <span className="text-xs font-medium text-[#6b7280] truncate">
                        {item.subject}
                      </span>
                    </div>
                    <p className="text-xs sm:text-[13px] text-[#111827] mt-1 line-clamp-1 group-hover:text-[#ed1c24] transition-colors">
                      {item.summary}
                    </p>
                  </div>
                  <span className="text-[11px] text-[#6b7280] tabular-nums whitespace-nowrap shrink-0 pt-0.5">
                    {formatDashboardTimestamp(item.timestamp)}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Reopen Ticket Modal */}
      <Modal
        isOpen={isReopenModalOpen}
        onClose={() => {
          if (!isProcessingAction) {
            setIsReopenModalOpen(false);
            setSelectedTicketForReopen(null);
          }
        }}
        title="Reopen Support Ticket"
      >
        <form onSubmit={handleReopenSubmit} className="space-y-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-full bg-amber-100 text-amber-600 shrink-0">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div className="space-y-1 text-sm text-gray-600">
              <p className="font-medium text-gray-900">
                Are you having trouble accessing your account?
              </p>
              <p className="text-xs leading-relaxed">
                Reopening notifies IT Support that the issue is not yet resolved. Please provide details so the technician can continue diagnosis.
              </p>
            </div>
          </div>

          <FormField
            id="reopen-reason-dashboard"
            label="Reason for Reopening"
            required
            error={reopenError}
          >
            <Textarea
              id="reopen-reason-dashboard"
              rows={3}
              placeholder="e.g., The temporary password did not work, or I was unable to complete the password update..."
              value={reopenReason}
              onChange={(e) => {
                setReopenReason(e.target.value);
                if (reopenError) setReopenError(null);
              }}
              hasError={Boolean(reopenError)}
              disabled={isProcessingAction}
            />
          </FormField>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-gray-100">
            <Button
              variant="outline"
              size="sm"
              type="button"
              onClick={() => {
                setIsReopenModalOpen(false);
                setSelectedTicketForReopen(null);
              }}
              disabled={isProcessingAction}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              type="submit"
              isLoading={isProcessingAction}
              className="bg-[#ed1c24] hover:bg-[#c1121f]"
            >
              Submit Reopen Request
            </Button>
          </div>
        </form>
      </Modal>

      {/* Confirm Resolution Review Modal */}
      <Modal
        isOpen={Boolean(selectedTicketForConfirm)}
        onClose={() => {
          if (!isProcessingAction) setSelectedTicketForConfirm(null);
        }}
        title="Confirm Resolved"
      >
        {selectedTicketForConfirm && (
          <div className="space-y-4">
            <div className="p-3.5 bg-emerald-50 rounded-[8px] border border-emerald-200 text-xs text-emerald-950 space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold text-emerald-900">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>Ticket #{selectedTicketForConfirm.ticket_number || selectedTicketForConfirm.id}</span>
              </div>
              <p className="font-semibold text-gray-900">{selectedTicketForConfirm.subject}</p>
              <p className="text-gray-600 leading-relaxed">
                {selectedTicketForConfirm.description}
              </p>
            </div>

            <p className="text-xs text-gray-600 leading-relaxed">
              Please review the resolution provided by IT Support. By confirming, you acknowledge that your request has been satisfactorily resolved. The ticket will transition to <strong>Resolved</strong> status.
            </p>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() => setSelectedTicketForConfirm(null)}
                disabled={isProcessingAction}
              >
                Review Later
              </Button>
              <Button
                variant="primary"
                size="sm"
                type="button"
                onClick={() => handleConfirmResolution(selectedTicketForConfirm)}
                isLoading={isProcessingAction}
                disabled={isProcessingAction}
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                Confirm Resolved
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <TicketDetailDrawer
        isOpen={Boolean(selectedTicketId)}
        ticketId={selectedTicketId}
        onClose={() => setSelectedTicketId(null)}
        onTicketUpdated={() => refreshUserTickets && refreshUserTickets()}
      />
    </div>
  );
}
