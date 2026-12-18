import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  User,
  Building2,
  Send,
  Lock,
  ShieldCheck,
  ShieldAlert,
  KeyRound,
  Clock,
  RotateCcw,
  Paperclip,
  X,
} from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import StatusBadge from '../../components/ui/StatusBadge';
import PriorityBadge from '../../components/ui/PriorityBadge';
import TicketTypeBadge from '../../components/ui/TicketTypeBadge';
import SupportLevelBadge from '../../components/ui/SupportLevelBadge';
import { resolveTicketType } from '../../data/categories';
import { useAuth } from '../../context/useAuth';
import { useToast } from '../../context/useToast';
import { supabase } from '../../utils/supabase';
import { fetchITSupportTeam, assignTicket, updateTicketPriority } from '../../services/admin/adminService';
import PasswordResetProcessModal from '../../components/tickets/PasswordResetProcessModal';
import { TICKET_PRIORITIES } from '../../data/categories';
import { subscribeToTicketStream } from '../../services/realtimeService';
import TicketAttachmentsSection from '../../components/tickets/TicketAttachmentsSection';
import { isPasswordChangeRequest } from '../../services/passwordTicketService';

export default function AdminTicketDetails() {
  const { ticketId } = useParams();
  const { profile, role } = useAuth();
  const isSuperAdmin = role === 'super_admin';
  const isAdmin = role === 'admin';
  const isITSupport = role === 'it_support';
  const canManageAssignments = isSuperAdmin || isAdmin;

  const baseTicketsPath = isSuperAdmin
    ? '/super-admin/tickets'
    : isITSupport
    ? '/it-support/tickets'
    : '/admin/tickets';

  const [ticket, setTicket] = useState(null);
  const [messages, setMessages] = useState([]);
  const [activities, setActivities] = useState([]);
  const [technicians, setTechnicians] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  // Quick Action form states
  const [replyText, setReplyText] = useState('');
  const [replyFile, setReplyFile] = useState(null);
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isAssigning, setIsAssigning] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const replyFileInputRef = useRef(null);
  const { toast } = useToast();
  const setFeedback = useCallback((f) => {
    if (!f) return;
    if (f.type === 'success') toast.success(f.message);
    else if (f.type === 'error') toast.error(f.message);
    else if (f.type === 'warning') toast.warning(f.message);
    else toast.info(f.message || String(f));
  }, [toast]);

  // Password Reset Modal state
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [targetProfile, setTargetProfile] = useState(null);
  const [resetHistory, setResetHistory] = useState([]);

  const loadTicketDetails = async ({ silent = false } = {}) => {
    if (!silent && !ticket) {
      setIsLoading(true);
    }
    try {
      const [tRes, msgRes, actRes, techRes] = await Promise.all([
        supabase
          .from('tickets')
          .select(`
            *,
            ticket_categories(id, name),
            ticket_subcategories(id, name),
            departments(id, name),
            assignee:profiles!assigned_to(id, first_name, last_name, email)
          `)
          .eq('id', ticketId)
          .single(),
        supabase
          .from('ticket_messages')
          .select('*')
          .eq('ticket_id', ticketId)
          .order('created_at', { ascending: true }),
        supabase
          .from('ticket_activity')
          .select('*')
          .eq('ticket_id', ticketId)
          .order('created_at', { ascending: false }),
        fetchITSupportTeam(),
      ]);

      if (tRes.data) {
        setTicket(tRes.data);

        // Fetch requester profile for metadata (Employee ID, etc.)
        if (tRes.data.requester_email) {
          try {
            let pRes = await supabase
              .from('profiles')
              .select('id, employee_id, first_name, last_name, email, department_id, company_id, departments(id, name), companies(id, name)')
              .eq('email', tRes.data.requester_email)
              .maybeSingle();

            if (pRes.error && (pRes.error.message?.includes('employee_id') || pRes.error.code === '42703')) {
              pRes = await supabase
                .from('profiles')
                .select('id, first_name, last_name, email, department_id, company_id, departments(id, name), companies(id, name)')
                .eq('email', tRes.data.requester_email)
                .maybeSingle();
            }
            if (pRes.data) setTargetProfile(pRes.data);
          } catch {
            // Profile resolution fallback
          }
        }
      }

      if (msgRes.data) setMessages(msgRes.data);
      if (actRes.data) setActivities(actRes.data);
      if (techRes.data) setTechnicians(techRes.data);

      // Load password reset history for Admin and Super Admin
      if (isSuperAdmin || isAdmin) {
        try {
          const { data: hData } = await supabase
            .from('ticket_password_resets')
            .select(`
              id,
              ticket_id,
              target_email,
              employee_id,
              reset_method,
              verification_status,
              verified_at,
              processing_status,
              details,
              created_at,
              processor:profiles!processed_by(id, first_name, last_name, email)
            `)
            .eq('ticket_id', ticketId)
            .order('created_at', { ascending: false });

          if (hData) setResetHistory(hData);
        } catch {
          // ticket_password_resets table not yet created
        }
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadTicketDetails();

    // Real-time synchronization when this ticket, its messages, attachments, or activity update
    const unsubscribe = subscribeToTicketStream(ticketId, () => {
      loadTicketDetails({ silent: true });
    });

    return () => {
      unsubscribe();
    };
  }, [ticketId]);

  const handleAssignChange = async (techId) => {
    setIsAssigning(true);
    try {
      const { error } = await assignTicket(ticketId, techId || null, {
        actorId: profile?.id || null,
        actorName:
          profile?.fullName ||
          `${profile?.firstName || ''} ${profile?.lastName || ''}`.trim() ||
          'Administrator',
      });
      if (!error) {
        loadTicketDetails({ silent: true });
      }
    } finally {
      setIsAssigning(false);
    }
  };

  const handlePriorityChange = async (newPri) => {
    try {
      const { error } = await updateTicketPriority(ticketId, newPri);
      if (!error) {
        loadTicketDetails();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleStatusChange = async (newStatus) => {
    setIsUpdatingStatus(true);
    setFeedback(null);
    try {
      const nowIso = new Date().toISOString();

      // If resolving a ticket that is not yet in Pending Resolution,
      // transition through Pending Resolution first to satisfy database lifecycle triggers
      if (newStatus === 'Resolved' && ticket?.status !== 'Pending Resolution') {
        const { error: pendErr } = await supabase
          .from('tickets')
          .update({
            status: 'Pending Resolution',
            resolved_at: nowIso,
            updated_at: nowIso,
          })
          .eq('id', ticketId);

        if (pendErr) {
          setFeedback({ type: 'error', message: pendErr.message });
          return;
        }
      }

      const updates = {
        status: newStatus,
        updated_at: nowIso,
      };
      if (newStatus === 'Resolved') {
        updates.resolved_at = nowIso;
        updates.confirmed_at = nowIso;
        updates.confirmed_by = profile?.id;
      } else if (newStatus === 'Pending Resolution') {
        updates.resolved_at = nowIso;
      }

      const { error } = await supabase
        .from('tickets')
        .update(updates)
        .eq('id', ticketId);

      if (error) {
        setFeedback({ type: 'error', message: error.message });
      } else {
        setFeedback({
          type: 'success',
          message:
            newStatus === 'Resolved'
              ? 'Ticket has been confirmed and successfully marked as Resolved.'
              : newStatus === 'Pending Resolution'
              ? 'Ticket marked as Pending Resolution. Awaiting End-User confirmation.'
              : `Ticket status updated to ${newStatus}.`,
        });
        loadTicketDetails();
      }
    } finally {
      setIsUpdatingStatus(false);
    }
  };



  const handleSendReply = async (e) => {
    e.preventDefault();
    if (!replyText.trim() && !replyFile) return;
    setIsSending(true);
    try {
      const { data: msgData, error } = await supabase.from('ticket_messages').insert({
        ticket_id: ticketId,
        author_id: profile?.id,
        author_name: profile?.fullName || `${profile?.firstName || ''} ${profile?.lastName || ''}`.trim() || 'Admin',
        author_role: role,
        body: replyText.trim(),
        is_internal: isInternalNote,
      }).select().single();

      if (!error) {
        if (replyFile && msgData) {
          const sanitizedName = replyFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
          const storagePath = `tickets/${ticketId}/${Date.now()}-${sanitizedName}`;
          let storageUploaded = false;
          try {
            if (supabase.storage && supabase.storage.from) {
              const { error: uploadErr } = await supabase.storage
                .from('ticket-attachments')
                .upload(storagePath, replyFile, {
                  cacheControl: '3600',
                  upsert: false,
                  contentType: replyFile.type || undefined,
                });
              if (uploadErr) {
                console.warn('Storage upload error for admin reply:', uploadErr);
              } else {
                storageUploaded = true;
              }
            }
          } catch (uploadErr) {
            console.warn('Storage upload error for admin reply:', uploadErr);
          }

          if (storageUploaded) {
            try {
              await supabase.from('ticket_attachments').insert({
                ticket_id: ticketId,
                message_id: msgData.id,
                uploaded_by: profile?.id,
                file_name: replyFile.name,
                file_size_bytes: replyFile.size || 0,
                mime_type: replyFile.type || 'application/octet-stream',
                storage_path: storagePath,
              });
            } catch (attErr) {
              console.warn('Attachment db error for admin reply:', attErr);
            }
          }
        }

        setReplyText('');
        setReplyFile(null);
        if (replyFileInputRef.current) replyFileInputRef.current.value = '';
        loadTicketDetails({ silent: true });
      }
    } finally {
      setIsSending(false);
    }
  };

  if (isLoading) {
    return <div className="py-20 text-center text-xs text-gray-500">Loading ticket details...</div>;
  }

  if (!ticket) {
    return (
      <Card className="p-10 text-center space-y-3">
        <AlertCircle className="w-8 h-8 text-red-500 mx-auto" />
        <h3 className="text-sm font-bold text-gray-900">Ticket Not Found</h3>
        <p className="text-xs text-gray-500">The requested ticket does not exist or has been archived.</p>
        <Link to="/admin/tickets">
          <Button variant="secondary" size="sm" icon={ArrowLeft}>
            Back to Ticket List
          </Button>
        </Link>
      </Card>
    );
  }

  const isPasswordRequest = isPasswordChangeRequest(ticket);

  const canResolve = canManageAssignments || (isITSupport && ticket.assigned_to === profile?.id);

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-gray-200 pb-4">
        <div className="flex items-center gap-3">
          <Link
            to={baseTicketsPath}
            className="p-1.5 rounded-lg border border-gray-200 text-gray-500 hover:text-gray-900 hover:bg-gray-100 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-bold text-gray-900 bg-gray-100 px-2 py-0.5 rounded">
                {ticket.ticket_number || ticket.id.slice(0, 8)}
              </span>
              <TicketTypeBadge type={ticket.ticket_type} ticketNumber={ticket.ticket_number} />
              <SupportLevelBadge level={ticket.support_level || 'L1'} />
              <StatusBadge status={ticket.status} />
              <PriorityBadge priority={ticket.priority} />
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-gray-900 mt-1">
              {resolveTicketType(ticket.ticket_type, ticket.ticket_number) || 'Unclassified'}
            </h2>
          </div>
        </div>

        {/* Quick Assign / Status Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Quick Assign Dropdown (Admin & Super Admin only; disabled for Password Change Requests) */}
          {canManageAssignments ? (
            isPasswordRequest ? (
              <div
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800"
                title="Password change requests must be handled exclusively by Super Admin or Admin."
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>Admin / Super Admin Only</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 bg-gray-50 p-1 rounded-lg border border-gray-200">
                <span className="text-xs text-gray-500 font-medium pl-1">Assignee:</span>
                <select
                  disabled={isAssigning}
                  value={ticket.assigned_to || ''}
                  onChange={(e) => handleAssignChange(e.target.value)}
                  className="h-9 px-2.5 border border-gray-200 rounded-[6px] text-xs bg-white text-gray-800 font-medium focus:outline-none focus:ring-1 focus:ring-[#ed1c24] cursor-pointer"
                >
                  <option value="">-- Unassigned --</option>
                  {technicians.map((t) => (
                    <option key={t.id} value={t.id}>
                      [{t.support_level || 'L1'}] {t.first_name} {t.last_name}
                    </option>
                  ))}
                </select>
              </div>
            )
          ) : (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-700">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Assigned to You</span>
            </div>
          )}

          {/* Password Reset Action Button (Strict Super Admin & Admin ONLY) */}
          {isPasswordRequest && (isSuperAdmin || isAdmin) && (
            <>
              {/* Pending Resolution State: Process button is DISABLED */}
              {ticket.status === 'Pending Resolution' && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={true}
                  title="Processing is paused while awaiting End User confirmation."
                  className="bg-gray-200 text-gray-500 cursor-not-allowed opacity-60 flex items-center gap-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Pending Confirmation</span>
                </Button>
              )}

              {/* Resolved State: Process button is DISABLED */}
              {ticket.status === 'Resolved' && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={true}
                  title="Processing is disabled while ticket is Resolved. Awaiting End User confirmation."
                  className="bg-gray-100 text-gray-400 border border-gray-200 cursor-not-allowed opacity-40 flex items-center gap-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Process Password Reset</span>
                </Button>
              )}

              {/* Closed State: Process button is PERMANENTLY DISABLED */}
              {ticket.status === 'Closed' && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={true}
                  title="Processing is permanently disabled for Closed tickets."
                  className="bg-gray-100 text-gray-400 border border-gray-200 cursor-not-allowed opacity-40 flex items-center gap-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Process Password Reset</span>
                </Button>
              )}

              {/* Escalated / Pending State: Processing disabled until escalation resolved */}
              {ticket.status === 'Pending' && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={true}
                  title="Processing is disabled while ticket is Escalated / Pending. Resolve escalation before processing."
                  className="bg-amber-100 text-amber-700 border border-amber-200 cursor-not-allowed opacity-70 flex items-center gap-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Process Password Reset</span>
                </Button>
              )}

              {/* Processable States: New, In Progress, Reopened */}
              {(ticket.status === 'New' || ticket.status === 'In Progress' || ticket.status === 'Reopened') && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={isUpdatingStatus}
                  onClick={() => setIsPasswordModalOpen(true)}
                  className="bg-[#ED1C24] hover:bg-[#C1121F] text-white flex items-center gap-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Process Password Reset</span>
                </Button>
              )}
            </>
          )}

          {/* Standard Ticket Workflow Actions (Non-Password Requests) */}
          {!isPasswordRequest && (
            <>
              {/* New State: Process Ticket -> Transitions to In Progress */}
              {canResolve && ticket.status === 'New' && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={isUpdatingStatus}
                  onClick={() => handleStatusChange('In Progress')}
                  className="bg-[#ED1C24] hover:bg-[#C1121F] text-white flex items-center gap-1.5"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Process Ticket (Start Working)</span>
                </Button>
              )}

              {/* In Progress State: Move to Pending Resolution */}
              {canResolve && ticket.status === 'In Progress' && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={isUpdatingStatus}
                  onClick={() => handleStatusChange('Pending Resolution')}
                  className="bg-purple-600 hover:bg-purple-700 text-white flex items-center gap-1.5"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Mark Work Completed (Pending Resolution) / Resolve Ticket</span>
                </Button>
              )}

              {/* Reopened State: Processable again, returns to In Progress */}
              {canResolve && ticket.status === 'Reopened' && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={isUpdatingStatus}
                  onClick={() => handleStatusChange('In Progress')}
                  className="bg-[#ED1C24] hover:bg-[#C1121F] text-white flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Process Reopened Ticket</span>
                </Button>
              )}

              {/* Pending Resolution State: Admin / Super Admin can confirm resolution */}
              {canResolve && ticket.status === 'Pending Resolution' && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={isUpdatingStatus}
                  onClick={() => handleStatusChange('Resolved')}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Confirm & Resolve Ticket</span>
                </Button>
              )}

              {/* Resolved State: Process button is DISABLED */}
              {canResolve && ticket.status === 'Resolved' && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={true}
                  title="Processing is disabled while ticket is Resolved. Operations are completed."
                  className="bg-gray-100 text-gray-400 border border-gray-200 cursor-not-allowed opacity-60 flex items-center gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Process Ticket</span>
                </Button>
              )}

              {/* Closed State: Process button is PERMANENTLY DISABLED */}
              {canResolve && ticket.status === 'Closed' && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={true}
                  title="Processing is permanently disabled for Closed tickets."
                  className="bg-gray-100 text-gray-400 border border-gray-200 cursor-not-allowed opacity-40 flex items-center gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Process Ticket</span>
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Pending Resolution State Notice */}
      {ticket.status === 'Pending Resolution' && (
        <div className="p-4 rounded-[8px] bg-purple-50/80 border border-purple-200 flex items-start gap-3 text-xs text-purple-900">
          <Clock className="w-5 h-5 text-purple-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-purple-950">Resolution Pending End-User Confirmation</p>
            <p className="mt-0.5">
              This ticket has been marked as <strong>Pending Resolution</strong>. The End-User has received an in-system notification to verify and confirm the resolution.
            </p>
          </div>
        </div>
      )}

      {/* Resolved State Notice */}
      {(ticket.status === 'Resolved' || ticket.status === 'Closed') && (
        <div className="p-4 rounded-[8px] bg-emerald-50/80 border border-emerald-200 flex items-start gap-3 text-xs text-emerald-900">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-emerald-950">Ticket Confirmed & Resolved</p>
            <p className="mt-0.5">
              This ticket has been confirmed resolved and officially finalized. No further replies or modifications can be made unless reopened by the requester.
            </p>
          </div>
        </div>
      )}

      {/* Profile Update Request Notice & Action */}
      {(ticket.ticket_categories?.name === 'Account / Profile Information Update' ||
        ticket.ticket_subcategories?.name === 'Profile Information Update' ||
        ticket.subject?.toLowerCase().includes('profile information update')) && (
        <div className="p-4 rounded-[8px] bg-blue-50/90 border border-blue-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-blue-900">
          <div className="flex items-start gap-3">
            <User className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-blue-950">Profile Information Update Request</p>
              <p className="mt-0.5 text-blue-800">
                The requester has submitted requested profile changes. Review the details below and update the employee record in Directory Management if approved.
              </p>
            </div>
          </div>
          {(isSuperAdmin || isAdmin) && (
            <Link
              to={isSuperAdmin ? `/super-admin/users?search=${encodeURIComponent(ticket.requester_name || '')}` : `/admin/employees?search=${encodeURIComponent(ticket.requester_name || '')}`}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium shrink-0 shadow-xs"
            >
              <span>Manage User in Directory</span>
            </Link>
          )}
        </div>
      )}

      {/* Main Grid: Ticket Details + Conversation vs Sidebar Info */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Cols: Description + Messages */}
        <div className="lg:col-span-2 space-y-6">
          {/* Issue Description Card */}
          <Card className="p-5 space-y-3">
            <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider text-gray-400">
              Problem Description
            </h3>
            <p className="text-xs text-gray-800 leading-relaxed whitespace-pre-wrap">
              {ticket.description}
            </p>
          </Card>

          {/* Dedicated Attachments Section */}
          <TicketAttachmentsSection ticketId={ticket.id || ticketId} />

          {/* Conversation & Internal Work Notes */}
          <Card className="p-5 space-y-4">
            <h3 className="text-sm font-bold text-gray-900 border-b border-gray-100 pb-3 flex items-center justify-between">
              <span>Discussion & Work Notes</span>
              <span className="text-xs text-gray-400 font-normal">
                {messages.length} {messages.length === 1 ? 'Message' : 'Messages'}
              </span>
            </h3>

            {/* Message Stream */}
            <div className="space-y-3">
              {messages.length === 0 ? (
                <p className="text-xs text-gray-400 py-4 text-center">No messages posted yet.</p>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`p-3.5 rounded-lg border text-xs space-y-1.5 ${
                      m.is_internal
                        ? 'bg-amber-50/60 border-amber-200'
                        : 'bg-white border-gray-200'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-gray-900">{m.author_name}</span>
                        <span className="text-[10px] uppercase font-semibold text-gray-400">
                          • {m.author_role}
                        </span>
                        {m.is_internal && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                            <Lock className="w-2.5 h-2.5" />
                            Internal Note
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-gray-400">
                        {new Date(m.created_at).toLocaleString()}
                      </span>
                    </div>

                    <p className="text-gray-800 whitespace-pre-wrap">{m.body}</p>
                  </div>
                ))
              )}
            </div>

            {/* Post Reply or Note Form */}
            <form onSubmit={handleSendReply} className="border-t border-gray-100 pt-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-gray-900">Add Message / Work Note</span>
                <label className="flex items-center gap-1.5 text-xs text-amber-800 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isInternalNote}
                    onChange={(e) => setIsInternalNote(e.target.checked)}
                    className="rounded border-gray-300 text-amber-600 focus:ring-amber-500"
                  />
                  <span>Private Internal Note (Technicians & Admins only)</span>
                </label>
              </div>

              <textarea
                rows={3}
                placeholder={
                  isInternalNote
                    ? 'Enter technician diagnostic notes, research, or handoff details (hidden from end-user)...'
                    : 'Post a public reply to the employee...'
                }
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                className={`w-full p-2.5 border rounded-lg text-xs focus:outline-none focus:border-[#ed1c24] focus:ring-1 focus:ring-[#ed1c24] ${
                  isInternalNote
                    ? 'bg-amber-50/30 border-amber-300'
                    : 'bg-white border-gray-300'
                }`}
              />

              {/* Selected File Pill */}
              {replyFile && (
                <div className="flex items-center gap-2 p-2 bg-gray-50 border border-gray-200 rounded-lg text-xs">
                  <Paperclip className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                  <span className="font-medium text-gray-800 truncate flex-1">{replyFile.name}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setReplyFile(null);
                      if (replyFileInputRef.current) replyFileInputRef.current.value = '';
                    }}
                    className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer rounded"
                    title="Remove attachment"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="flex items-center justify-between">
                <div>
                  <input
                    ref={replyFileInputRef}
                    type="file"
                    onChange={(e) => {
                      if (e.target.files?.[0]) setReplyFile(e.target.files[0]);
                    }}
                    className="hidden"
                    id="admin-reply-file-upload"
                  />
                  <button
                    type="button"
                    onClick={() => replyFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-md transition-colors cursor-pointer"
                    title="Attach file to message"
                  >
                    <Paperclip className="w-3.5 h-3.5 text-gray-500" />
                    <span>{replyFile ? 'Change File' : 'Attach File'}</span>
                  </button>
                </div>

                <Button
                  type="submit"
                  size="sm"
                  variant={isInternalNote ? 'secondary' : 'primary'}
                  disabled={isSending || (!replyText.trim() && !replyFile)}
                  icon={Send}
                >
                  {isSending ? 'Posting...' : isInternalNote ? 'Save Work Note' : 'Send Public Reply'}
                </Button>
              </div>
            </form>
          </Card>
        </div>

        {/* Right Col: Requester Info, Metadata, & Audit Trail */}
        <div className="space-y-6">
          {/* Metadata Card */}
          <Card className="p-5 space-y-3 text-xs">
            <h3 className="font-bold text-gray-900 border-b border-gray-100 pb-2">Ticket Metadata</h3>

            <div className="space-y-2">
              <div className="flex justify-between">
                <span className="text-gray-500">Category:</span>
                <span className="font-semibold text-gray-900">{ticket.ticket_categories?.name || 'General'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Subcategory:</span>
                <span className="font-semibold text-gray-900">{ticket.ticket_subcategories?.name || 'N/A'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Priority:</span>
                <select
                  value={ticket.priority}
                  onChange={(e) => handlePriorityChange(e.target.value)}
                  className="p-1 border border-gray-300 rounded text-xs bg-white text-gray-800"
                >
                  {TICKET_PRIORITIES.map((p) => (
                    <option key={p.value} value={p.value}>{p.label}</option>
                  ))}
                </select>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Created Date:</span>
                <span className="text-gray-700">{new Date(ticket.created_at).toLocaleDateString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Last Updated:</span>
                <span className="text-gray-700">{new Date(ticket.updated_at).toLocaleDateString()}</span>
              </div>
            </div>
          </Card>

          {/* Requester Profile */}
          <Card className="p-5 space-y-3 text-xs">
            <h3 className="font-bold text-gray-900 border-b border-gray-100 pb-2">Requester Information</h3>

            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <User className="w-3.5 h-3.5 text-gray-400" />
                <span className="font-semibold text-gray-900">{ticket.requester_name || 'Staff Member'}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-gray-400">@</span>
                <span className="text-gray-600">{ticket.requester_email || 'No email registered'}</span>
              </div>
              {(targetProfile?.employee_id || targetProfile?.employeeId) && (
                <div className="flex items-center gap-2">
                  <span className="text-gray-400 text-[10px]">ID:</span>
                  <span className="font-mono text-gray-800 font-semibold bg-gray-100 px-1.5 py-0.2 rounded border border-gray-200">
                    {targetProfile.employee_id || targetProfile.employeeId}
                  </span>
                </div>
              )}
              <div className="flex items-center gap-2">
                <Building2 className="w-3.5 h-3.5 text-gray-400" />
                <span className="text-gray-600">{ticket.departments?.name || 'Department'}</span>
              </div>
            </div>
          </Card>

          {/* Password Reset Processing History (Admin & Super Admin ONLY) */}
          {isPasswordRequest && (isSuperAdmin || isAdmin) && (
            <Card className="p-5 space-y-3 text-xs bg-white border border-gray-200 rounded-[8px] shadow-xs">
              <div className="flex items-center justify-between border-b border-gray-100 pb-2">
                <div className="flex items-center gap-1.5 font-bold text-gray-900">
                  <KeyRound className="w-4 h-4 text-[#ED1C24]" />
                  <span>Password Reset Processing History</span>
                </div>
                {ticket.password_reset_status && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    {ticket.password_reset_status}
                  </span>
                )}
              </div>

              {resetHistory.length === 0 && !ticket.password_reset_status ? (
                <div className="p-3 bg-amber-50/50 border border-amber-200 rounded-lg text-amber-900 text-[11px] space-y-1">
                  <div className="font-semibold flex items-center gap-1">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>Awaiting Verification & Processing</span>
                  </div>
                  <p className="text-amber-800 text-[11px]">
                    Use the <strong>Process Password Reset</strong> action above to verify the requester's identity and dispatch credentials.
                  </p>
                </div>
              ) : resetHistory.length > 0 ? (
                <div className="space-y-2.5">
                  {resetHistory.map((h) => (
                    <div key={h.id} className="p-3 bg-gray-50 border border-gray-200 rounded-lg space-y-1.5 text-[11px]">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-gray-900">
                          {h.reset_method === 'temporary_password' ? 'Temporary Password Established' : 'Official Recovery Link Dispatched'}
                        </span>
                        <span className="text-emerald-700 font-bold text-[10px]">{h.processing_status}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-1 text-[10px] text-gray-600">
                        <div>
                          <span className="text-gray-400">Processed By: </span>
                          <span className="font-medium text-gray-800">
                            {h.processor ? `${h.processor.first_name} ${h.processor.last_name || ''}`.trim() : h.processor_role}
                          </span>
                        </div>
                        <div>
                          <span className="text-gray-400">Identity: </span>
                          <span className="font-medium text-emerald-700">{h.verification_status}</span>
                        </div>
                        <div>
                          <span className="text-gray-400">Date: </span>
                          <span>{new Date(h.created_at).toLocaleDateString()}</span>
                        </div>
                        {h.employee_id && (
                          <div>
                            <span className="text-gray-400">ID: </span>
                            <span className="font-mono">{h.employee_id}</span>
                          </div>
                        )}
                      </div>
                      {h.details && (
                        <p className="text-gray-500 text-[10px] border-t border-gray-200 pt-1 mt-1">
                          {h.details}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg space-y-1 text-[11px] text-gray-700">
                  <div className="flex justify-between">
                    <span className="text-gray-500">Processing Status:</span>
                    <span className="font-semibold text-emerald-700">{ticket.password_reset_status}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">Method Used:</span>
                    <span className="font-semibold capitalize text-gray-900">
                      {ticket.password_reset_method === 'temporary_password' ? 'Temporary Password' : 'Recovery Link'}
                    </span>
                  </div>
                  {ticket.password_reset_processed_at && (
                    <div className="flex justify-between">
                      <span className="text-gray-500">Processed At:</span>
                      <span>{new Date(ticket.password_reset_processed_at).toLocaleString()}</span>
                    </div>
                  )}
                </div>
              )}
            </Card>
          )}

          {/* Activity Timeline */}
          <Card className="p-5 space-y-3 text-xs">
            <h3 className="font-bold text-gray-900 border-b border-gray-100 pb-2">Activity History</h3>

            <div className="space-y-3">
              {activities.length === 0 ? (
                <p className="text-gray-400 py-2 text-center">No recorded activity events.</p>
              ) : (
                activities.slice(0, 6).map((a) => (
                  <div key={a.id} className="text-[11px] border-b border-gray-50 pb-2 last:border-0">
                    <span className="font-semibold text-gray-800 block">{a.description}</span>
                    <span className="text-gray-400 text-[10px]">
                      {new Date(a.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} • {a.actor_name || 'System'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* Dedicated 5-Step Password Reset Processing Modal (Strict Admin & Super Admin) */}
      <PasswordResetProcessModal
        isOpen={isPasswordModalOpen}
        onClose={() => setIsPasswordModalOpen(false)}
        ticket={ticket}
        targetProfile={targetProfile}
        currentAdmin={profile}
        adminRole={role}
        onResetCompleted={() => {
          loadTicketDetails({ silent: true });
          setFeedback({
            type: 'success',
            message: `Password reset successfully executed for ${ticket.requester_name}. Ticket #${ticket.ticket_number} has been updated to Pending Resolution (awaiting user first login & password change).`,
          });
        }}
      />
    </div>
  );
}

