import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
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
import EmptyState from '../../components/ui/EmptyState';
import { useAuth } from '../../context/useAuth';
import { useHelpdesk } from '../../context/useHelpdesk';
import { fetchAdminTickets, fetchITSupportTeam, assignTicket, updateTicketPriority } from '../../services/admin/adminService';
import { adminPreviewTicketReset, adminExecuteTicketReset } from '../../services/authService';
import { TICKET_STATUSES, TICKET_PRIORITIES } from '../../data/categories';
import { subscribeToTicketChanges } from '../../services/realtimeService';
import { isPasswordChangeRequest } from '../../services/passwordTicketService';

export default function AdminTicketManagement() {
  const navigate = useNavigate();
  const { role } = useAuth();
  const { clearAllLocalTickets } = useHelpdesk();
  const detailsBasePath = role === 'super_admin' ? '/super-admin/tickets' : '/admin/tickets';
  const [searchParams, setSearchParams] = useSearchParams();
  const [tickets, setTickets] = useState([]);
  const [technicians, setTechnicians] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  // Filters
  const [searchQuery, setSearchQuery] = useState(searchParams.get('search') || '');
  const [selectedStatus, setSelectedStatus] = useState(searchParams.get('status') || 'All');
  const [selectedPriority, setSelectedPriority] = useState(searchParams.get('priority') || 'All');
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

  useEffect(() => {
    let isMounted = true;
    async function loadData() {
      setIsLoading(true);
      try {
        const [ticketRes, techRes] = await Promise.all([
          fetchAdminTickets(),
          fetchITSupportTeam(),
        ]);

        if (isMounted) {
          setTickets(ticketRes.data || []);
          setTechnicians(techRes.data || []);
        }
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }
    loadData();

    // Real-time synchronization when tickets update in Supabase
    const unsubscribe = subscribeToTicketChanges(
      () => {
        if (isMounted) loadData();
      },
      { channelPrefix: 'admin-tickets' }
    );

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  const handleClearFilters = () => {
    setSearchQuery('');
    setSelectedStatus('All');
    setSelectedPriority('All');
    setSelectedAssignee('All');
    setSearchParams({});
  };

  const isFiltered =
    Boolean(searchQuery.trim()) ||
    selectedStatus !== 'All' ||
    selectedPriority !== 'All' ||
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
      if (selectedStatus !== 'All' && t.status !== selectedStatus) {
        return false;
      }
      // 3. Priority
      if (selectedPriority !== 'All' && t.priority !== selectedPriority) return false;
      // 4. Assignee
      if (selectedAssignee !== 'All') {
        if (selectedAssignee === 'unassigned' && t.assigned_to) return false;
        if (selectedAssignee !== 'unassigned' && t.assigned_to !== selectedAssignee) return false;
      }
      return true;
    });
  }, [tickets, searchQuery, selectedStatus, selectedPriority, selectedAssignee]);

  const handleQuickAssign = async () => {
    if (!assignModalTicket) return;
    if (selectedTechId && isPasswordChangeRequest(assignModalTicket)) {
      return;
    }
    setIsUpdating(true);
    try {
      const { error } = await assignTicket(assignModalTicket.id, selectedTechId || null);
      if (!error) {
        setTickets((prev) =>
          prev.map((t) => {
            if (t.id === assignModalTicket.id) {
              const tech = technicians.find((tc) => tc.id === selectedTechId);
              return {
                ...t,
                assigned_to: selectedTechId || null,
                assignee: tech
                  ? { id: tech.id, first_name: tech.first_name, last_name: tech.last_name, email: tech.email }
                  : null,
              };
            }
            return t;
          })
        );
        setAssignModalTicket(null);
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
      <Card className="p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by ticket #, subject, or requester..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 border border-gray-300 rounded-lg text-xs focus:outline-none focus:border-[#ed1c24]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="px-2.5 py-2 border border-gray-300 rounded-lg text-xs bg-white text-gray-700 focus:outline-none focus:border-[#ed1c24]"
            >
              <option value="All">All Statuses</option>
              {TICKET_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>

            <select
              value={selectedPriority}
              onChange={(e) => setSelectedPriority(e.target.value)}
              className="px-2.5 py-2 border border-gray-300 rounded-lg text-xs bg-white text-gray-700 focus:outline-none focus:border-[#ed1c24]"
            >
              <option value="All">All Priorities</option>
              {TICKET_PRIORITIES.map((p) => (
                <option key={p.value} value={p.value}>{p.label}</option>
              ))}
            </select>

            <select
              value={selectedAssignee}
              onChange={(e) => setSelectedAssignee(e.target.value)}
              className="px-2.5 py-2 border border-gray-300 rounded-lg text-xs bg-white text-gray-700 focus:outline-none focus:border-[#ed1c24]"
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
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                Clear
              </button>
            )}

            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-gray-100 text-gray-700">
                {processedTickets.length} {processedTickets.length === 1 ? 'Ticket' : 'Tickets'}
              </span>
              {(role === 'super_admin' || role === 'admin') && (
                <Button
                  variant="secondary"
                  size="sm"
                  icon={RotateCcw}
                  onClick={handleOpenResetModal}
                  className="text-red-700 border-red-200 hover:bg-red-50 text-xs"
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
                    onClick={() => navigate(`${detailsBasePath}/${t.id}`)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        navigate(`${detailsBasePath}/${t.id}`);
                      }
                    }}
                    className="hover:bg-gray-50/80 transition-colors cursor-pointer focus:outline-none focus:bg-red-50/40"
                  >
                    <td className="py-3.5 px-4 font-mono font-semibold text-gray-800">
                      {t.ticket_number || t.id.slice(0, 8)}
                    </td>
                    <td className="py-3.5 px-4 font-medium text-gray-900 max-w-xs truncate">
                      {t.subject}
                    </td>
                    <td className="py-3.5 px-4 text-gray-600">
                      <div>{t.requester_name || 'Staff Member'}</div>
                      <div className="text-[10px] text-gray-400">{t.departments?.name || 'Department'}</div>
                    </td>
                    <td className="py-3.5 px-4 text-gray-600">
                      {t.ticket_categories?.name || 'General'}
                    </td>
                    <td className="py-3.5 px-4">
                      <PriorityBadge priority={t.priority} />
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusBadge status={t.status} />
                    </td>
                    <td className="py-3.5 px-4 text-gray-700">
                      {t.assignee ? (
                        <span className="font-semibold text-gray-900">
                          {t.assignee.first_name} {t.assignee.last_name}
                        </span>
                      ) : (
                        <span className="text-amber-600 font-semibold italic text-[11px]">Unassigned</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right">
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
                          className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                        >
                          Assign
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
                    {tc.first_name} {tc.last_name} ({tc.email})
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
    </div>
  );
}

