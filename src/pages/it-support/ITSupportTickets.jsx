import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Ticket,
  Search,
  RefreshCw,
  X,
} from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import StatusBadge from '../../components/ui/StatusBadge';
import PriorityBadge from '../../components/ui/PriorityBadge';
import TicketTypeBadge from '../../components/ui/TicketTypeBadge';
import SupportLevelBadge from '../../components/ui/SupportLevelBadge';
import AnimatedNumber from '../../components/ui/AnimatedNumber';
import { useAuth } from '../../context/useAuth';
import { useToast } from '../../context/useToast';
import { TICKET_TYPE_VALUES } from '../../data/categories';
import {
  fetchTechnicianTickets,
  fetchL2QueueTickets,
  claimL2Ticket,
  updateAssignedTicketStatus,
} from '../../services/itSupportService';
import {
  subscribeToTicketChanges,
  subscribeToNotificationChanges,
} from '../../services/realtimeService';
import { supabase } from '../../utils/supabase';
import TicketDetailDrawer from '../../components/tickets/TicketDetailDrawer';

export default function ITSupportTickets() {
  const { profile } = useAuth();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedTicketId, setSelectedTicketId] = useState(null);

  const techSupportLevel = profile?.supportLevel || profile?.support_level || 'L1';
  const isL2Tech = techSupportLevel === 'L2';

  const [activeQueueTab, setActiveQueueTab] = useState('assigned'); // 'assigned' | 'l2_queue'
  const [l2QueueTickets, setL2QueueTickets] = useState([]);
  const [claimingId, setClaimingId] = useState(null);

  const [tickets, setTickets] = useState([]);
  const [categories, setCategories] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [acceptingId, setAcceptingId] = useState(null);

  // Filter states
  const initialStatus = searchParams.get('status') || 'All';
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [priorityFilter, setPriorityFilter] = useState('All');
  const [ticketTypeFilter, setTicketTypeFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [sortOrder, setSortOrder] = useState('newest');
  const [searchQuery, setSearchQuery] = useState('');

  // Load active categories for filter
  useEffect(() => {
    async function loadCategories() {
      try {
        const { data } = await supabase
          .from('ticket_categories')
          .select('id, name')
          .order('name');
        if (data) setCategories(data);
      } catch {
        // ignore
      }
    }
    loadCategories();
  }, []);

  const loadTickets = useCallback(async ({ silent = false } = {}) => {
    if (!profile?.id) return;
    if (!silent) setIsLoading(true);
    try {
      const { tickets: data, error } = await fetchTechnicianTickets(
        profile.id,
        {
          status: statusFilter,
          priority: priorityFilter,
          ticketType: ticketTypeFilter,
          categoryId: categoryFilter,
          searchQuery,
        }
      );

      if (isL2Tech) {
        const l2Res = await fetchL2QueueTickets();
        if (!l2Res.error && Array.isArray(l2Res.tickets)) {
          setL2QueueTickets(l2Res.tickets);
        }
      }

      if (!error && data) {
        const sorted = [...data];
        if (sortOrder === 'newest') {
          sorted.sort((a, b) => new Date(b.updated_at || b.created_at) - new Date(a.updated_at || a.created_at));
        } else if (sortOrder === 'oldest') {
          sorted.sort((a, b) => new Date(a.updated_at || a.created_at) - new Date(b.updated_at || b.created_at));
        }
        setTickets(sorted);
      }
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [profile?.id, isL2Tech, statusFilter, priorityFilter, ticketTypeFilter, categoryFilter, searchQuery, sortOrder]);

  useEffect(() => {
    const paramStatus = searchParams.get('status') || 'All';
    setStatusFilter(paramStatus);
  }, [searchParams]);

  // Open target ticket in side panel when navigated from a notification (?openTicket=<id>)
  useEffect(() => {
    const openTicketId = searchParams.get('openTicket');
    if (!openTicketId || isLoading) return;

    if (
      !tickets.some((t) => String(t.id) === String(openTicketId)) &&
      (statusFilter !== 'All' || priorityFilter !== 'All' || categoryFilter !== 'All' || searchQuery.trim())
    ) {
      setStatusFilter('All');
      setPriorityFilter('All');
      setCategoryFilter('All');
      setSearchQuery('');
    }

    setSelectedTicketId(openTicketId);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('openTicket');
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, isLoading, tickets, statusFilter, priorityFilter, categoryFilter, searchQuery, setSearchParams]);

  // Always-current loader for the long-lived Realtime handlers (filters change on every keystroke;
  // channels must not be torn down and rebuilt each time).
  const loadTicketsRef = useRef(loadTickets);
  useEffect(() => {
    loadTicketsRef.current = loadTickets;
  }, [loadTickets]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  useEffect(() => {
    const refreshSilently = () => loadTicketsRef.current({ silent: true });
    const unsubTickets = subscribeToTicketChanges(refreshSilently, {
      channelPrefix: 'it-support-tickets',
    });
    const unsubNotifs = profile?.id
      ? subscribeToNotificationChanges(refreshSilently, {
          filter: `user_id=eq.${profile.id}`,
          debounceMs: 150,
        })
      : () => {};
    return () => {
      unsubTickets();
      unsubNotifs();
    };
  }, [profile?.id]);

  const handleStatusChange = (newStatus) => {
    setStatusFilter(newStatus);
    if (newStatus === 'All') {
      searchParams.delete('status');
    } else {
      searchParams.set('status', newStatus);
    }
    setSearchParams(searchParams, { replace: true });
  };

  const handleAcceptTicket = async (ticketId) => {
    if (!profile?.id || acceptingId) return;
    setAcceptingId(ticketId);
    try {
      const { success } = await updateAssignedTicketStatus(
        ticketId,
        profile.id,
        'In Progress'
      );
      if (success) {
        await loadTickets();
      }
    } finally {
      setAcceptingId(null);
    }
  };

  const formatDate = (isoString) => {
    if (!isoString) return '—';
    try {
      const d = new Date(isoString);
      if (Number.isNaN(d.getTime())) return '—';
      return d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    } catch {
      return isoString;
    }
  };

  const hasActiveFilters =
    statusFilter !== 'All' ||
    priorityFilter !== 'All' ||
    ticketTypeFilter !== 'All' ||
    categoryFilter !== 'All' ||
    Boolean(searchQuery.trim());

  const handleResetFilters = () => {
    setStatusFilter('All');
    setPriorityFilter('All');
    setTicketTypeFilter('All');
    setCategoryFilter('All');
    setSearchQuery('');
    searchParams.delete('status');
    setSearchParams(searchParams, { replace: true });
  };

  const handleClaimL2Ticket = async (ticketId) => {
    if (!ticketId || claimingId) return;
    setClaimingId(ticketId);
    try {
      const res = await claimL2Ticket(ticketId);
      if (!res.success) {
        toast.error(res.error || 'Failed to claim ticket from Level 2 queue.');
      } else {
        toast.success('Ticket claimed and added to Assigned Work Queue.');
        setActiveQueueTab('assigned');
        await loadTickets({ silent: true });
      }
    } finally {
      setClaimingId(null);
    }
  };

  const displayedTickets = activeQueueTab === 'l2_queue' ? l2QueueTickets : tickets;

  const selectControlClass =
    'h-9 px-2.5 border border-[#e5e7eb] rounded-[6px] text-xs font-medium bg-white text-[#111827] focus:outline-none focus:border-[#ed1c24] transition-colors cursor-pointer';

  return (
    <div className="space-y-4">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[22px] font-bold text-[#111827] leading-tight tracking-tight">
              Assigned Work Queue
            </h1>
            <SupportLevelBadge level={techSupportLevel} />
          </div>
          <p className="text-xs text-[#6b7280] mt-0.5">
            Manage and resolve support tickets assigned to your technician account.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {isL2Tech && (
            <div className="inline-flex p-1 bg-gray-100 rounded-[8px] border border-gray-200 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setActiveQueueTab('assigned')}
                className={`px-3 py-1 rounded-[6px] transition-colors cursor-pointer ${
                  activeQueueTab === 'assigned'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                Assigned ({tickets.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveQueueTab('l2_queue')}
                className={`px-3 py-1 rounded-[6px] transition-colors cursor-pointer ${
                  activeQueueTab === 'l2_queue'
                    ? 'bg-white text-[#7c3aed] shadow-xs'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                L2 Queue ({l2QueueTickets.length})
              </button>
            </div>
          )}
          <div className="text-xs font-semibold text-[#6b7280] tabular-nums">
            Showing <span className="text-[#111827]"><AnimatedNumber value={displayedTickets.length} /></span>{' '}
            {displayedTickets.length === 1 ? 'ticket' : 'tickets'}
          </div>
        </div>
      </div>

      {/* Single-Row Desktop Filter Toolbar */}
      <Card noPadding className="p-3.5 bg-white border border-[#e5e7eb] rounded-[8px] shadow-xs">
        <div className="flex flex-col xl:flex-row xl:items-center gap-2.5">
          {/* Search Input */}
          <div className="relative flex-1 min-w-0 xl:min-w-[240px]">
            <Search
              className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              placeholder="Search ticket #, subject, or requester..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search assigned tickets"
              className="w-full h-9 pl-9 pr-3 border border-[#e5e7eb] rounded-[6px] text-xs text-[#111827] placeholder:text-gray-400 focus:outline-none focus:border-[#ed1c24]"
            />
          </div>

          {/* Filters & Actions */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap xl:flex-nowrap items-center gap-2 shrink-0">
            <select
              value={statusFilter}
              onChange={(e) => handleStatusChange(e.target.value)}
              aria-label="Filter by status"
              className={selectControlClass}
            >
              <option value="All">Status: All</option>
              <option value="New">Status: New</option>
              <option value="In Progress">Status: In Progress</option>
              <option value="Pending Resolution">Status: Pending Resolution</option>
              <option value="Reopened">Status: Reopened</option>
              <option value="Resolved">Status: Resolved</option>
            </select>

            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              aria-label="Filter by priority"
              className={selectControlClass}
            >
              <option value="All">Priority: All</option>
              <option value="Critical">Priority: Critical</option>
              <option value="High">Priority: High</option>
              <option value="Medium">Priority: Medium</option>
              <option value="Low">Priority: Low</option>
            </select>

            <select
              value={ticketTypeFilter}
              onChange={(e) => setTicketTypeFilter(e.target.value)}
              aria-label="Filter by ticket type"
              className={selectControlClass}
            >
              <option value="All">Type: All</option>
              {TICKET_TYPE_VALUES.map((type) => (
                <option key={type} value={type}>
                  Type: {type}
                </option>
              ))}
              <option value="Unclassified">Type: Unclassified</option>
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className={selectControlClass}
            >
              <option value="All">Category: All</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
              aria-label="Sort tickets"
              className={selectControlClass}
            >
              <option value="newest">Sort: Recently Updated</option>
              <option value="oldest">Sort: Oldest First</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="h-9 px-2.5 inline-flex items-center justify-center gap-1 rounded-[6px] border border-[#e5e7eb] bg-gray-50 text-xs font-medium text-gray-600 hover:text-gray-900 hover:bg-gray-100 transition-colors cursor-pointer whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Clear</span>
              </button>
            )}

            <button
              type="button"
              onClick={loadTickets}
              disabled={isLoading}
              className="h-9 px-3 inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-[#e5e7eb] bg-white text-xs font-semibold text-[#111827] hover:bg-gray-50 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-[#ed1c24]' : 'text-gray-500'}`} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </Card>

      {/* Assigned Tickets Table / Mobile List */}
      <Card noPadding className="bg-white border border-[#e5e7eb] rounded-[8px] shadow-xs overflow-hidden">
        {isLoading ? (
          <div className="p-12 text-center text-gray-500 flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-[#ed1c24]" aria-hidden="true" />
            <span className="text-xs font-medium">Loading assigned tickets...</span>
          </div>
        ) : displayedTickets.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Ticket className="w-8 h-8 text-gray-300 mx-auto" aria-hidden="true" />
            <p className="text-sm font-semibold text-gray-900">
              {activeQueueTab === 'l2_queue'
                ? 'No unassigned Level 2 escalations in queue.'
                : hasActiveFilters
                  ? 'No tickets match the selected filters.'
                  : 'No tickets assigned to you at the moment.'}
            </p>
            <p className="text-xs text-gray-500 max-w-md mx-auto">
              No tickets available. {activeQueueTab === 'l2_queue'
                ? 'Tickets escalated by Level 1 technicians without a specific assignee appear here for L2 claiming.'
                : hasActiveFilters
                  ? 'Try clearing or adjusting your active filters.'
                  : 'When support tickets are assigned to your technician account, they will appear here.'}
            </p>
            {hasActiveFilters && (
              <div className="pt-2">
                <Button type="button" variant="outline" size="sm" onClick={handleResetFilters}>
                  Clear All Filters
                </Button>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Desktop / Tablet Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#f9fafb] border-b border-[#e5e7eb] text-[11px] font-semibold uppercase tracking-wider text-[#6b7280]">
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Ticket Number</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Type / Level</th>
                    <th className="py-2.5 px-3.5">Subject</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Requester</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Department</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Category</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Priority</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Submitted</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Last Updated</th>
                    <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {displayedTickets.map((t) => {
                    const requesterName = t.requester
                      ? `${t.requester.first_name || ''} ${t.requester.last_name || ''}`.trim() ||
                        t.requester.email
                      : 'Employee';
                    const deptName =
                      t.departments?.name ||
                      t.requester?.departments?.name ||
                      'Operations';
                    const categoryName = t.ticket_categories?.name || 'General';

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
                        <td className="py-2.5 px-3.5 font-mono font-semibold text-gray-900 whitespace-nowrap">
                          {t.ticket_number || `TKT-${t.id.slice(0, 6)}`}
                        </td>
                        <td className="py-2.5 px-3.5 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <TicketTypeBadge type={t.ticket_type} />
                            <SupportLevelBadge level={t.support_level || 'L1'} />
                          </div>
                        </td>
                        <td className="py-2.5 px-3.5 font-medium text-[#111827] max-w-[260px] truncate" title={t.subject}>
                          {t.subject}
                        </td>
                        <td className="py-2.5 px-3.5 text-gray-700 font-medium whitespace-nowrap">
                          {requesterName}
                        </td>
                        <td className="py-2.5 px-3.5 text-gray-600 whitespace-nowrap">
                          {deptName}
                        </td>
                        <td className="py-2.5 px-3.5 text-gray-600 whitespace-nowrap">
                          {categoryName}
                        </td>
                        <td className="py-2.5 px-3.5 whitespace-nowrap">
                          <PriorityBadge priority={t.priority} />
                        </td>
                        <td className="py-2.5 px-3.5 whitespace-nowrap">
                          <StatusBadge status={t.status} />
                        </td>
                        <td className="py-2.5 px-3.5 text-[#6b7280] tabular-nums whitespace-nowrap">
                          {formatDate(t.created_at)}
                        </td>
                        <td className="py-2.5 px-3.5 text-[#6b7280] tabular-nums whitespace-nowrap">
                          {formatDate(t.updated_at)}
                        </td>
                        <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                          {activeQueueTab === 'l2_queue' ? (
                            <button
                              type="button"
                              disabled={claimingId === t.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleClaimL2Ticket(t.id);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] bg-[#7c3aed] text-white hover:bg-[#6d28d9] disabled:opacity-50 font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
                            >
                              {claimingId === t.id ? 'Claiming...' : 'Claim Ticket'}
                            </button>
                          ) : t.status === 'New' ? (
                            <button
                              type="button"
                              disabled={acceptingId === t.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleAcceptTicket(t.id);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] bg-[#ed1c24] text-white hover:bg-[#c1121f] disabled:opacity-50 font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
                            >
                              {acceptingId === t.id ? 'Accepting...' : 'Accept'}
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

            {/* Mobile Ticket List */}
            <div className="md:hidden divide-y divide-gray-100">
              {displayedTickets.map((t) => {
                const requesterName = t.requester
                  ? `${t.requester.first_name || ''} ${t.requester.last_name || ''}`.trim() ||
                    t.requester.email
                  : 'Employee';
                const deptName =
                  t.departments?.name ||
                  t.requester?.departments?.name ||
                  'Operations';
                const categoryName = t.ticket_categories?.name || 'General';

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
                    className="p-3.5 space-y-2.5 hover:bg-gray-50/80 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ed1c24] focus:bg-red-50/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-gray-900">
                        {t.ticket_number || `TKT-${t.id.slice(0, 6)}`}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <TicketTypeBadge type={t.ticket_type} />
                        <SupportLevelBadge level={t.support_level || 'L1'} />
                        <PriorityBadge priority={t.priority} />
                        <StatusBadge status={t.status} />
                      </div>
                    </div>

                    <p className="text-sm font-semibold text-[#111827] line-clamp-2">
                      {t.subject}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6b7280]">
                      <span className="font-medium text-gray-700">{requesterName}</span>
                      <span>{deptName}</span>
                      <span>{categoryName}</span>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-[#6b7280] tabular-nums">
                        Updated {formatDate(t.updated_at)}
                      </span>
                      {t.status === 'New' && (
                        <button
                          type="button"
                          disabled={acceptingId === t.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAcceptTicket(t.id);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] bg-[#ed1c24] text-white hover:bg-[#c1121f] disabled:opacity-50 font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
                        >
                          {acceptingId === t.id ? 'Accepting...' : 'Accept'}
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

      <TicketDetailDrawer
        isOpen={Boolean(selectedTicketId)}
        ticketId={selectedTicketId}
        onClose={() => setSelectedTicketId(null)}
        onTicketUpdated={() => loadTickets({ silent: true })}
      />
    </div>
  );
}
