import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Ticket,
  Search,
  Filter,
  X,
  ChevronRight,
  ShieldCheck,
  UserCheck,
  Clock,
  CheckCircle2,
  AlertCircle,
  Inbox,
  RotateCcw,
  AlertTriangle
} from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import StatusBadge from '../../components/ui/StatusBadge';
import PriorityBadge from '../../components/ui/PriorityBadge';
import TicketTypeBadge from '../../components/ui/TicketTypeBadge';
import SupportLevelBadge from '../../components/ui/SupportLevelBadge';
import EmptyState from '../../components/ui/EmptyState';
import AnimatedNumber from '../../components/ui/AnimatedNumber';
import { useAuth } from '../../context/useAuth';
import { useHelpdesk } from '../../context/useHelpdesk';
import { fetchAdminTickets, fetchITSupportTeam, assignTicket, updateTicketPriority } from '../../services/admin/adminService';
import { adminPreviewTicketReset, adminExecuteTicketReset } from '../../services/authService';
import { TICKET_STATUSES, TICKET_PRIORITIES, TICKET_TYPE_VALUES, SUPPORT_LEVEL_VALUES } from '../../data/categories';
import { subscribeToTicketChanges } from '../../services/realtimeService';
import { isPasswordChangeRequest } from '../../services/passwordTicketService';
import TicketDetailDrawer from '../../components/tickets/TicketDetailDrawer';

export default function AdminTicketManagement() {
  const { role, profile } = useAuth();
  const { clearAllLocalTickets } = useHelpdesk();
  const [selectedTicketId, setSelectedTicketId] = useState(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const [tickets, setTickets] = useState([]);
  const [technicians, setTechnicians] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState(searchParams.get('search') || '');
  const [selectedStatus, setSelectedStatus] = useState(searchParams.get('status') || 'All');
  const [selectedPriority, setSelectedPriority] = useState(searchParams.get('priority') || 'All');
  const [selectedTicketType, setSelectedTicketType] = useState(searchParams.get('ticketType') || 'All');
  const [selectedSupportLevel, setSelectedSupportLevel] = useState(searchParams.get('supportLevel') || 'All');
  const [selectedAssignee, setSelectedAssignee] = useState(searchParams.get('assignedTo') || 'All');

  // Quick Action Modal state
  const [assignModalTicket, setAssignModalTicket] = useState(null);
  const [selectedTechId, setSelectedTechId] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);

  // Fresh Ticket Reset Modal state
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [resetPreview, setResetPreview] = useState(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [isResetting, setIsResetting] = useState(false);
  const [resetError, setResetError] = useState('');
  const [resetSuccessMessage, setResetSuccessMessage] = useState('');

  const loadTicketsData = React.useCallback(async (isMountedRef = { current: true }, { silent = false } = {}) => {
    if (!silent) {
      setIsLoading(true);
      setLoadError(null);
    }
    try {
      const scopedCompanyId = role === 'admin' ? (profile?.company_id || null) : null;
      const [ticketRes, techRes] = await Promise.all([
        fetchAdminTickets({ companyId: scopedCompanyId }),
        fetchITSupportTeam(),
      ]);

      if (isMountedRef.current) {
        if (ticketRes.error) {
          if (!silent) {
            setTickets([]);
            setLoadError(ticketRes.error.message || 'Failed to load tickets from database.');
          }
        } else {
          setTickets(ticketRes.data || []);
          if (silent) setLoadError(null);
        }
        setTechnicians(techRes.data || []);
      }
    } catch (err) {
      if (isMountedRef.current && !silent) {
        setTickets([]);
        setLoadError(err?.message || 'Failed to load tickets from database.');
      }
    } finally {
      if (isMountedRef.current && !silent) setIsLoading(false);
    }
  }, [role, profile?.company_id]);

  useEffect(() => {
    const isMountedRef = { current: true };
    loadTicketsData(isMountedRef);

    // Real-time synchronization when tickets update in Supabase
    const unsubscribe = subscribeToTicketChanges(
      () => {
        if (isMountedRef.current) loadTicketsData(isMountedRef, { silent: true });
      },
      { channelPrefix: 'admin-tickets' }
    );

    return () => {
      isMountedRef.current = false;
      unsubscribe();
    };
  }, [loadTicketsData]);

  useEffect(() => {
    setSearchQuery(searchParams.get('search') || '');
    setSelectedStatus(searchParams.get('status') || 'All');
    setSelectedPriority(searchParams.get('priority') || 'All');
    setSelectedAssignee(searchParams.get('assignedTo') || 'All');
  }, [searchParams]);

  // Open target ticket in side panel when navigated from a notification (?openTicket=<id>)
  useEffect(() => {
    const openTicketId = searchParams.get('openTicket');
    if (!openTicketId || isLoading) return;

    const targetTicket = tickets.find((t) => String(t.id) === String(openTicketId));
    const matchesCurrentStatus =
      selectedStatus === 'All' ||
      (targetTicket && targetTicket.status === selectedStatus) ||
      (selectedStatus === 'Resolved' &&
        targetTicket &&
        (targetTicket.status === 'Resolved' || targetTicket.status === 'Closed'));

    if (
      targetTicket &&
      !matchesCurrentStatus &&
      (searchQuery || selectedStatus !== 'All' || selectedPriority !== 'All' || selectedTicketType !== 'All' || selectedSupportLevel !== 'All' || selectedAssignee !== 'All')
    ) {
      setSearchQuery('');
      setSelectedStatus('All');
      setSelectedPriority('All');
      setSelectedTicketType('All');
      setSelectedSupportLevel('All');
      setSelectedAssignee('All');
    }

    setSelectedTicketId(openTicketId);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('openTicket');
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, isLoading, tickets, searchQuery, selectedStatus, selectedPriority, selectedTicketType, selectedSupportLevel, selectedAssignee, setSearchParams]);

  const handleClearFilters = () => {
    setSearchQuery('');
    setSelectedStatus('All');
    setSelectedPriority('All');
    setSelectedTicketType('All');
    setSelectedSupportLevel('All');
    setSelectedAssignee('All');
    setSearchParams({});
  };

  const isFiltered =
    Boolean(searchQuery.trim()) ||
    selectedStatus !== 'All' ||
    selectedPriority !== 'All' ||
    selectedTicketType !== 'All' ||
    selectedSupportLevel !== 'All' ||
    selectedAssignee !== 'All';

  const processedTickets = useMemo(() => {
    return tickets.filter((t) => {
      // 1. Search Query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const num = (t.ticket_number || t.id).toLowerCase();
        const sub = (t.subject || '').toLowerCase();
        const req = (t.requester_name || t.requester_email || '').toLowerCase();
        if (!num.includes(q) && !sub.includes(q) && !req.includes(q)) return false;
      }
      // 2. Status
      if (selectedStatus !== 'All') {
        if (selectedStatus === 'Resolved') {
          if (t.status !== 'Resolved' && t.status !== 'Closed') return false;
        } else if (t.status !== selectedStatus) {
          return false;
        }
      }
      // 3. Priority
      if (selectedPriority !== 'All' && t.priority !== selectedPriority) return false;
      // 3.5. Ticket Type
      if (selectedTicketType !== 'All') {
        if (selectedTicketType === 'Unclassified') {
          if (t.ticket_type) return false;
        } else if (t.ticket_type !== selectedTicketType) {
          return false;
        }
      }
      // 3.6. Support Level
      if (selectedSupportLevel !== 'All' && (t.support_level || 'L1') !== selectedSupportLevel) return false;
      // 4. Assignee
      if (selectedAssignee !== 'All') {
        if (selectedAssignee === 'unassigned' && t.assigned_to) return false;
        if (selectedAssignee !== 'unassigned' && t.assigned_to !== selectedAssignee) return false;
      }
      return true;
    });
  }, [tickets, searchQuery, selectedStatus, selectedPriority, selectedTicketType, selectedSupportLevel, selectedAssignee]);

  const handleQuickAssign = async () => {
    if (!assignModalTicket) return;
    if (selectedTechId && isPasswordChangeRequest(assignModalTicket)) {
      return;
    }
    setIsUpdating(true);
    try {
      const { error } = await assignTicket(assignModalTicket.id, selectedTechId || null, {
        actorId: profile?.id || null,
        actorName:
          profile?.fullName ||
          `${profile?.first_name || ''} ${profile?.last_name || ''}`.trim() ||
          'Administrator',
      });
      if (!error) {
        setAssignModalTicket(null);
        await loadTicketsData(undefined, { silent: true });
      }
    } finally {
      setIsUpdating(false);
    }
  };

  const handleOpenResetModal = async () => {
    setResetError('');
    setConfirmPhrase('');
    setIsResetModalOpen(true);
    setIsPreviewLoading(true);
    try {
      const { preview, error } = await adminPreviewTicketReset();
      if (error) {
        setResetError(error);
      } else {
        setResetPreview(preview);
      }
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const handleExecuteReset = async () => {
    if (confirmPhrase !== 'RESET ALL TICKETS') {
      setResetError('Please type the exact confirmation phrase: RESET ALL TICKETS');
      return;
    }

    setIsResetting(true);
    setResetError('');
    try {
      const { result, error } = await adminExecuteTicketReset({ confirmPhrase });
      if (error) {
        setResetError(error);
        return;
      }

      clearAllLocalTickets();
      setTickets([]);
      setIsResetModalOpen(false);
      setConfirmPhrase('');
      setResetSuccessMessage(
        `Ticket system reset complete. Backup snapshot #${result?.backup_id || 'saved'} created. Next ticket number initialized to ${result?.next_ticket_number || 'TKT-000001'}.`
      );
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <div className="space-y-6">
      {resetSuccessMessage && (
        <div className="p-3.5 rounded-[8px] bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-3 text-xs text-emerald-800 font-medium">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{resetSuccessMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setResetSuccessMessage('')}
            className="text-emerald-600 hover:text-emerald-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Filter & Search Bar */}
      <Card noPadding className="p-3.5 border border-gray-200 rounded-[8px]">
        <div className="flex flex-col md:flex-row gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Search by ticket #, subject, or requester..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-9 pl-9 pr-3 border border-gray-200 rounded-[6px] text-xs text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-[#ed1c24]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="h-9 px-2.5 border border-gray-200 rounded-[6px] text-xs font-medium bg-white text-gray-700 focus:outline-none focus:border-[#ed1c24] cursor-pointer"
            >
              <option value="All">All Statuses</option>
              {TICKET_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>

            <select
              value={selectedPriority}
              onChange={(e) => setSelectedPriority(e.target.value)}
              className="h-9 px-2.5 border border-gray-200 rounded-[6px] text-xs font-medium bg-white text-gray-700 focus:outline-none focus:border-[#ed1c24] cursor-pointer"
            >
              <option value="All">All Priorities</option>
              {TICKET_PRIORITIES.map((p) => (
                <option key={p.value} value={p.value}>{p.label}</option>
              ))}
            </select>

            <select
              value={selectedTicketType}
              onChange={(e) => setSelectedTicketType(e.target.value)}
              aria-label="Filter by ticket type"
              className="h-9 px-2.5 border border-gray-200 rounded-[6px] text-xs font-medium bg-white text-gray-700 focus:outline-none focus:border-[#ed1c24] cursor-pointer"
            >
              <option value="All">All Types</option>
              {TICKET_TYPE_VALUES.map((type) => (
                <option key={type} value={type}>{type}</option>
              ))}
              <option value="Unclassified">Unclassified</option>
            </select>

            <select
              value={selectedSupportLevel}
              onChange={(e) => setSelectedSupportLevel(e.target.value)}
              aria-label="Filter by support level"
              className="h-9 px-2.5 border border-gray-200 rounded-[6px] text-xs font-medium bg-white text-gray-700 focus:outline-none focus:border-[#ed1c24] cursor-pointer"
            >
              <option value="All">All Levels</option>
              {SUPPORT_LEVEL_VALUES.map((lvl) => (
                <option key={lvl} value={lvl}>{lvl}</option>
              ))}
            </select>

            <select
              value={selectedAssignee}
              onChange={(e) => setSelectedAssignee(e.target.value)}
              className="h-9 px-2.5 border border-gray-200 rounded-[6px] text-xs font-medium bg-white text-gray-700 focus:outline-none focus:border-[#ed1c24] cursor-pointer"
            >
              <option value="All">All Assignments</option>
              <option value="unassigned">Unassigned Only</option>
              {technicians.map((tc) => (
                <option key={tc.id} value={tc.id}>
                  {tc.first_name} {tc.last_name}
                </option>
              ))}
            </select>

            {isFiltered && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="h-9 inline-flex items-center gap-1 px-2.5 rounded-[6px] text-xs font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                Clear
              </button>
            )}

            <div className="flex items-center gap-2 shrink-0">
              <span className="h-9 inline-flex items-center text-xs font-semibold px-2.5 rounded-[6px] bg-gray-100 text-gray-700 tabular-nums">
                <AnimatedNumber value={processedTickets.length} triggerKey={selectedStatus} /> {processedTickets.length === 1 ? 'Ticket' : 'Tickets'}
              </span>
              {(role === 'super_admin' || role === 'admin') && (
                <Button
                  variant="dangerOutline"
                  size="sm"
                  icon={RotateCcw}
                  onClick={handleOpenResetModal}
                  className="h-9 text-xs whitespace-nowrap"
                >
                  Reset Tickets
                </Button>
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* Main Ticket Table */}
      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="py-16 text-center text-xs text-gray-500">Loading tickets...</div>
        ) : loadError ? (
          <div className="p-12 text-center space-y-3">
            <AlertTriangle className="w-8 h-8 text-red-500 mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-gray-900">Unable to load tickets</p>
              <p className="text-xs text-red-600">{loadError}</p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => loadTicketsData()}>
              Retry
            </Button>
          </div>
        ) : processedTickets.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title="No tickets available."
            description={isFiltered ? 'No technical requests match your active search or filter criteria.' : 'No support tickets have been submitted yet.'}
            action={
              isFiltered && (
                <Button variant="secondary" size="sm" onClick={handleClearFilters}>
                  Clear Filters
                </Button>
              )
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50/80 text-gray-500 uppercase tracking-wider text-[10px] border-b border-gray-100">
                <tr>
                  <th className="py-3 px-4">Ticket ID</th>
                  <th className="py-3 px-4">Type / Level</th>
                  <th className="py-3 px-4">Subject</th>
                  <th className="py-3 px-4">Requester</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Priority</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Assigned Tech</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {processedTickets.map((t) => (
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
                    <td className="py-3.5 px-4 font-mono font-semibold text-gray-800 whitespace-nowrap">
                      {t.ticket_number || t.id.slice(0, 8)}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <TicketTypeBadge type={t.ticket_type} />
                        <SupportLevelBadge level={t.support_level || 'L1'} />
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-medium text-gray-900 max-w-xs truncate">
                      {t.subject}
                    </td>
                    <td className="py-3.5 px-4 text-gray-600">
                      <div>{t.requester_name || 'Staff Member'}</div>
                      <div className="text-[10px] text-gray-400">
                        {t.departments?.name || 'Department'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-gray-600 whitespace-nowrap">
                      {t.ticket_categories?.name || 'General'}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <PriorityBadge priority={t.priority} />
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <StatusBadge status={t.status} />
                    </td>
                    <td className="py-3.5 px-4 text-gray-700 whitespace-nowrap">
                      {t.assignee ? (
                        <span className="font-semibold text-gray-900">
                          {t.assignee.first_name} {t.assignee.last_name}
                        </span>
                      ) : (
                        <span className="text-amber-600 font-semibold italic text-[11px]">
                          Unassigned
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      {isPasswordChangeRequest(t) ? (
                        <span
                          className="inline-block text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded"
                          title="Password change requests must be handled exclusively by Super Admin or Admin."
                        >
                          Admin Only
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setAssignModalTicket(t);
                            setSelectedTechId(t.assigned_to || '');
                          }}
                          className={`text-xs font-semibold cursor-pointer ${
                            t.status === 'Reopened' && !t.assigned_to
                              ? 'px-2.5 py-1 rounded bg-[#ed1c24] hover:bg-[#c1121f] text-white'
                              : 'text-blue-600 hover:underline'
                          }`}
                        >
                          {t.status === 'Reopened' && !t.assigned_to ? 'Review & Reassign' : 'Assign'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Quick Assign Modal */}
      {assignModalTicket && (
        <div className="fixed inset-0 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-[8px] shadow-xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h3 className="text-sm font-bold text-gray-900">Assign Support Technician</h3>
              <button
                type="button"
                onClick={() => setAssignModalTicket(null)}
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-xs text-gray-600">
                Ticket: <strong className="text-gray-900">{assignModalTicket.ticket_number || assignModalTicket.id}</strong> — {assignModalTicket.subject}
              </p>

              <label className="block text-xs font-semibold text-gray-700 pt-2">
                Select Technician
              </label>
              <select
                value={selectedTechId}
                onChange={(e) => setSelectedTechId(e.target.value)}
                className="w-full p-2 border border-gray-300 rounded-lg text-xs bg-white text-gray-800 focus:outline-none focus:border-[#ed1c24]"
              >
                <option value="">-- Leave Unassigned --</option>
                {technicians.map((tc) => (
                  <option key={tc.id} value={tc.id}>
                    [{tc.support_level || 'L1'}] {tc.first_name} {tc.last_name} ({tc.email})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setAssignModalTicket(null)}
                disabled={isUpdating}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleQuickAssign}
                disabled={isUpdating}
              >
                {isUpdating ? 'Saving...' : 'Confirm Assignment'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Fresh Ticket Data Reset Preview & Confirmation Modal */}
      {isResetModalOpen && (
        <div className="fixed inset-0 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-[8px] shadow-xl max-w-lg w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-5 h-5" />
                <h3 className="text-sm font-bold text-gray-900">Reset All Ticket Records</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsResetModalOpen(false)}
                disabled={isResetting}
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs text-gray-600">
              <p>
                This action backs up and removes all existing tickets, comments, internal work notes, status history, attachments, and ticket notifications, and resets ticket numbering so the next ticket starts at <strong className="font-mono text-gray-900">TKT-000001</strong>.
              </p>

              {isPreviewLoading ? (
                <div className="p-3 rounded-lg bg-gray-50 border border-gray-200 text-center text-gray-500">
                  Inspecting database record counts...
                </div>
              ) : resetPreview ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded-lg bg-red-50/70 border border-red-100 space-y-1">
                    <div className="font-bold text-red-900 text-[11px] uppercase tracking-wider">Records to Clear</div>
                    <div className="flex justify-between"><span>Tickets:</span> <strong>{resetPreview.records_to_clear?.tickets ?? 0}</strong></div>
                    <div className="flex justify-between"><span>Public Replies:</span> <strong>{resetPreview.records_to_clear?.public_replies ?? 0}</strong></div>
                    <div className="flex justify-between"><span>Internal Notes:</span> <strong>{resetPreview.records_to_clear?.internal_work_notes ?? 0}</strong></div>
                    <div className="flex justify-between"><span>Status History:</span> <strong>{resetPreview.records_to_clear?.ticket_activity ?? 0}</strong></div>
                    <div className="flex justify-between"><span>Assignments:</span> <strong>{resetPreview.records_to_clear?.ticket_assignments ?? 0}</strong></div>
                    <div className="flex justify-between"><span>Attachments:</span> <strong>{resetPreview.records_to_clear?.ticket_attachments ?? 0}</strong></div>
                    <div className="flex justify-between"><span>Ticket Notifications:</span> <strong>{resetPreview.records_to_clear?.ticket_notifications ?? 0}</strong></div>
                  </div>
                  <div className="p-3 rounded-lg bg-emerald-50/70 border border-emerald-100 space-y-1">
                    <div className="font-bold text-emerald-900 text-[11px] uppercase tracking-wider">Preserved Records</div>
                    <div className="flex justify-between"><span>Employee Profiles:</span> <strong>{resetPreview.preserved_records?.profiles ?? 0}</strong></div>
                    <div className="flex justify-between"><span>Roles:</span> <strong>{resetPreview.preserved_records?.roles ?? 0}</strong></div>
                    <div className="flex justify-between"><span>Departments:</span> <strong>{resetPreview.preserved_records?.departments ?? 0}</strong></div>
                    <div className="flex justify-between"><span>Companies:</span> <strong>{resetPreview.preserved_records?.companies ?? 0}</strong></div>
                    <div className="flex justify-between"><span>Categories:</span> <strong>{resetPreview.preserved_records?.ticket_categories ?? 0}</strong></div>
                    <div className="flex justify-between"><span>Audit Logs:</span> <strong>{resetPreview.preserved_records?.audit_logs ?? 0}</strong></div>
                  </div>
                </div>
              ) : null}

              <div>
                <label className="block font-semibold text-gray-800 mb-1">
                  Type <span className="font-mono text-red-700">RESET ALL TICKETS</span> to confirm:
                </label>
                <input
                  type="text"
                  value={confirmPhrase}
                  onChange={(e) => setConfirmPhrase(e.target.value)}
                  placeholder="RESET ALL TICKETS"
                  disabled={isResetting}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs font-mono focus:outline-none focus:border-[#ed1c24]"
                />
              </div>

              {resetError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 font-medium">
                  {resetError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setIsResetModalOpen(false)}
                disabled={isResetting}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleExecuteReset}
                disabled={isResetting || confirmPhrase !== 'RESET ALL TICKETS'}
              >
                {isResetting ? 'Resetting Tickets...' : 'Confirm Ticket Reset'}
              </Button>
            </div>
          </div>
        </div>
      )}

      <TicketDetailDrawer
        isOpen={Boolean(selectedTicketId)}
        ticketId={selectedTicketId}
        onClose={() => setSelectedTicketId(null)}
        onTicketUpdated={() => loadTicketsData()}
      />
    </div>
  );
}

