import React, { useState, useEffect, useCallback, useRef, useId } from 'react';
import {
  X,
  ArrowLeft,
  User,
  Building2,
  Clock,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  ShieldCheck,
  ShieldAlert,
  Lock,
  Send,
  Paperclip,
  RotateCcw,
  KeyRound,
  RefreshCw,
  FileText,
  History,
  MessageSquare,
  UserCheck,
  UploadCloud,
} from 'lucide-react';
import Button from '../ui/Button';
import Select from '../ui/Select';
import StatusBadge from '../ui/StatusBadge';
import PriorityBadge from '../ui/PriorityBadge';
import TicketTypeBadge from '../ui/TicketTypeBadge';
import SupportLevelBadge from '../ui/SupportLevelBadge';
import { resolveTicketType } from '../../data/categories';
import AnimatedNumber from '../ui/AnimatedNumber';
import TicketAttachmentsSection from './TicketAttachmentsSection';
import NoteAttachmentsList, { formatAttachmentSize } from './NoteAttachmentsList';
import PasswordResetProcessModal from './PasswordResetProcessModal';
import { useAuth } from '../../context/useAuth';
import { useHelpdesk } from '../../context/useHelpdesk';
import { useToast } from '../../context/useToast';
import { supabase } from '../../utils/supabase';
import {
  fetchEndUserTicketById,
  normalizeDatabaseTicket,
  confirmTicketResolution,
  rejectTicketResolution,
  sendPublicMessage,
  fetchTicketAttachments,
} from '../../services/ticketService';
import {
  fetchTechnicianTicketWorkspace,
  updateAssignedTicketStatus,
  submitTicketResolution,
  postTechnicianMessage,
  uploadTicketAttachment,
  validateAttachmentFile,
} from '../../services/itSupportService';
import {
  fetchITSupportTeam,
  assignTicket,
  updateTicketPriority,
} from '../../services/admin/adminService';
import { subscribeToTicketStream, isUuid } from '../../services/realtimeService';
import { isPasswordChangeRequest } from '../../services/passwordTicketService';
import { TICKET_PRIORITIES, ATTACHMENT_CONFIG } from '../../data/categories';

function formatDateTime(ts) {
  if (!ts) return 'Not available';
  try {
    return new Date(ts).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(ts);
  }
}

function DrawerSkeleton() {
  return (
    <div className="p-5 sm:p-6 space-y-5 animate-pulse" aria-busy="true" aria-label="Loading ticket details">
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="h-5 w-24 rounded bg-gray-200" />
          <div className="h-5 w-20 rounded-full bg-gray-200" />
          <div className="h-5 w-16 rounded-full bg-gray-200" />
        </div>
        <div className="h-6 w-3/4 rounded bg-gray-200" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-lg border border-gray-200 bg-gray-50/70">
        <div className="h-10 rounded bg-gray-200/80" />
        <div className="h-10 rounded bg-gray-200/80" />
        <div className="h-10 rounded bg-gray-200/80" />
        <div className="h-10 rounded bg-gray-200/80" />
      </div>
      <div className="space-y-2">
        <div className="h-4 w-32 rounded bg-gray-200" />
        <div className="h-24 rounded-lg bg-gray-100 border border-gray-200" />
      </div>
      <div className="space-y-2">
        <div className="h-4 w-40 rounded bg-gray-200" />
        <div className="h-32 rounded-lg bg-gray-100 border border-gray-200" />
      </div>
    </div>
  );
}

/**
 * Reusable Right-Side Ticket Detail Drawer.
 * Preserves role-based access (Super Admin, Admin, IT Support, End User),
 * live Supabase retrieval, attachments, activity timeline, and workflow actions
 * without navigating away from the underlying ticket list.
 */
export default function TicketDetailDrawer({
  isOpen,
  ticketId,
  onClose,
  onTicketUpdated,
}) {
  const { profile, role } = useAuth();
  const {
    userProfile,
    resolveTicket: resolveLocalTicket,
    reopenTicket: reopenLocalTicket,
    returnTicketForReview: returnLocalTicketForReview,
    addTicketReply: addLocalTicketReply,
    refreshUserTickets,
  } = useHelpdesk();
  const { toast } = useToast();

  const titleId = useId();
  const drawerRef = useRef(null);
  const previousFocusRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const fileInputRef = useRef(null);
  const resolutionFileInputRef = useRef(null);

  const isSuperAdmin = role === 'super_admin';
  const isAdmin = role === 'admin';
  const isITSupport = role === 'it_support';
  const isEndUser = role === 'end_user' || (!isSuperAdmin && !isAdmin && !isITSupport);
  const canManageAssignments = isSuperAdmin || isAdmin;
  const canSeeInternalNotes = isSuperAdmin || isAdmin || isITSupport;

  // Core data state
  const [ticket, setTicket] = useState(null);
  const [messages, setMessages] = useState([]);
  const [activities, setActivities] = useState([]);
  const [attachments, setAttachments] = useState([]);
  const [attachmentsRefreshKey, setAttachmentsRefreshKey] = useState(0);
  const [technicians, setTechnicians] = useState([]);
  const [targetProfile, setTargetProfile] = useState(null);
  const [resetHistory, setResetHistory] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [isUnauthorized, setIsUnauthorized] = useState(false);

  // Communication / composer state
  const [activeFeedTab, setActiveFeedTab] = useState('all'); // 'all' | 'public' | 'internal' | 'activity'
  const [composerMode, setComposerMode] = useState('public'); // 'public' | 'internal'
  const [replyText, setReplyText] = useState('');
  const [replyFiles, setReplyFiles] = useState([]);
  const [composerError, setComposerError] = useState('');
  const [pendingRetryMessageId, setPendingRetryMessageId] = useState(null);
  const [isSending, setIsSending] = useState(false);

  // Admin / Super Admin action states
  const [selectedTechId, setSelectedTechId] = useState('');
  const [isAssigning, setIsAssigning] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);

  // IT Support action states
  const [isResolutionFormOpen, setIsResolutionFormOpen] = useState(false);
  const [resolutionSummary, setResolutionSummary] = useState('');
  const [resolutionInternalNotes, setResolutionInternalNotes] = useState('');
  const [resolutionFiles, setResolutionFiles] = useState([]);
  const [resolutionError, setResolutionError] = useState('');
  const [pendingResolutionMessageId, setPendingResolutionMessageId] = useState(null);
  const [isEscalationCompleted, setIsEscalationCompleted] = useState(false);
  const [isPendingFormOpen, setIsPendingFormOpen] = useState(false);
  const [pendingReason, setPendingReason] = useState('Awaiting Employee Information');
  const [pendingNotes, setPendingNotes] = useState('');
  const [isUploadingFile, setIsUploadingFile] = useState(false);

  // End User action states
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isReopenOpen, setIsReopenOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [reopenError, setReopenError] = useState('');

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Body scroll lock, Escape close, and focus restoration
  useEffect(() => {
    if (!isOpen) return undefined;
    previousFocusRef.current = document.activeElement;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isPasswordModalOpen && onCloseRef.current) {
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    const frame = window.requestAnimationFrame(() => {
      if (drawerRef.current && !drawerRef.current.contains(document.activeElement)) {
        drawerRef.current.focus();
      }
    });

    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = 'unset';
      window.removeEventListener('keydown', handleKeyDown);
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus();
      }
    };
  }, [isOpen, isPasswordModalOpen]);

  // Reset transient UI states when switching tickets or closing
  useEffect(() => {
    setTicket(null);
    setMessages([]);
    setActivities([]);
    setAttachments([]);
    setTargetProfile(null);
    setResetHistory([]);
    setLoadError(null);
    setIsUnauthorized(false);
    setReplyText('');
    setReplyFiles([]);
    setComposerError('');
    setPendingRetryMessageId(null);
    setComposerMode('public');
    setActiveFeedTab('all');
    setIsResolutionFormOpen(false);
    setResolutionSummary('');
    setResolutionInternalNotes('');
    setResolutionFiles([]);
    setResolutionError('');
    setPendingResolutionMessageId(null);
    setIsEscalationCompleted(false);
    setIsPendingFormOpen(false);
    setPendingNotes('');
    setIsConfirmOpen(false);
    setIsReopenOpen(false);
    setReopenReason('');
    setReopenError('');
  }, [ticketId, isOpen]);

  const loadTicketDetails = useCallback(
    async ({ silent = false } = {}) => {
      if (!isOpen || !ticketId) return;
      if (!silent) {
        setIsLoading(true);
      }
      setLoadError(null);
      setIsUnauthorized(false);

      try {
        if (isEndUser) {
          const callerId = profile?.id || userProfile?.id || null;
          const { data, error } = await fetchEndUserTicketById(ticketId, { callerId });
          if (error || !data) {
            setTicket(null);
            setLoadError(
              error?.message ||
                'This ticket could not be found or you do not have permission to view it.'
            );
            return;
          }
          const normalized = normalizeDatabaseTicket(data);
          setTicket(normalized);
          setMessages((normalized.messages || []).filter((m) => !m.is_internal));
          setActivities(normalized.activities || []);
          const attRes = await fetchTicketAttachments(normalized.uuid || normalized.id);
          setAttachments(attRes.attachments || []);
          return;
        }

        if (isITSupport) {
          if (!profile?.id) {
            setIsUnauthorized(true);
            setTicket(null);
            setLoadError('Technician session required to view assigned tickets.');
            return;
          }
          const res = await fetchTechnicianTicketWorkspace(ticketId, profile.id);
          if (!res.isAuthorized || !res.ticket) {
            setIsUnauthorized(true);
            setTicket(null);
            setLoadError(res.error || 'Access denied: You are not authorized to view this ticket.');
            return;
          }
          setTicket(res.ticket);
          setMessages(res.messages || []);
          setActivities(res.activities || []);
          setAttachments(res.attachments || []);
          return;
        }

        // Super Admin / Admin
        const [tRes, msgRes, actRes, techRes, attRes] = await Promise.all([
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
          fetchTicketAttachments(ticketId),
        ]);

        if (tRes.error || !tRes.data) {
          setTicket(null);
          setLoadError(
            tRes.error?.message ||
              'Ticket not found or you no longer have permission to view it.'
          );
          return;
        }

        // Enforce company scoping for company Admin (Super Admin sees all)
        if (
          isAdmin &&
          !isSuperAdmin &&
          profile?.company_id &&
          tRes.data.company_id &&
          tRes.data.company_id !== profile.company_id
        ) {
          setIsUnauthorized(true);
          setTicket(null);
          setLoadError('Forbidden: This ticket belongs to a different organization.');
          return;
        }

        setTicket(tRes.data);
        setSelectedTechId(tRes.data.assigned_to || '');
        setMessages(msgRes.data || []);
        setActivities(actRes.data || []);
        setAttachments(attRes.attachments || []);
        setTechnicians(techRes.data || []);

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
            // Optional profile enrichment
          }
        }

        if (isPasswordChangeRequest(tRes.data)) {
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
            // Optional table
          }
        }
      } catch (err) {
        setTicket(null);
        setLoadError(err?.message || 'Failed to load ticket details.');
      } finally {
        if (!silent) {
          setIsLoading(false);
        }
      }
    },
    [isOpen, ticketId, isEndUser, isITSupport, isAdmin, isSuperAdmin, profile?.id, profile?.company_id, userProfile?.id]
  );

  useEffect(() => {
    loadTicketDetails();
  }, [loadTicketDetails]);

  // Realtime is keyed by the ticket PRIMARY KEY (uuid); `ticketId` may be a ticket number.
  const streamTicketId = isUuid(ticketId)
    ? ticketId
    : [ticket?.uuid, ticket?.id].find((v) => isUuid(v)) || null;

  useEffect(() => {
    if (!isOpen || !streamTicketId) return undefined;
    const unsubscribe = subscribeToTicketStream(streamTicketId, () => {
      loadTicketDetails({ silent: true });
    });
    return () => unsubscribe();
  }, [isOpen, streamTicketId, loadTicketDetails]);

  const notifyParentRefresh = useCallback(() => {
    if (typeof onTicketUpdated === 'function') {
      onTicketUpdated();
    }
  }, [onTicketUpdated]);

  // --- Workflow Action Handlers ---

  const handleAssignTechnician = async () => {
    if (!canManageAssignments || !ticket?.id || isAssigning) return;
    setIsAssigning(true);
    try {
      const wasReopened = ticket.status === 'Reopened';
      const { error } = await assignTicket(ticket.id, selectedTechId || null, {
        actorId: profile?.id || null,
        actorName:
          profile?.fullName ||
          `${profile?.first_name || ''} ${profile?.last_name || ''}`.trim() ||
          'Administrator',
      });
      if (error) {
        toast.error(error.message || 'Failed to assign technician.');
      } else {
        toast.success(
          selectedTechId
            ? wasReopened
              ? 'Reopened ticket reviewed and reassigned to IT Support.'
              : 'Technician assigned successfully.'
            : 'Ticket unassigned.'
        );
        await loadTicketDetails({ silent: true });
        notifyParentRefresh();
      }
    } finally {
      setIsAssigning(false);
    }
  };

  const handlePriorityChange = async (newPriority) => {
    if (!canManageAssignments || !ticket?.id) return;
    const { error } = await updateTicketPriority(ticket.id, newPriority);
    if (error) {
      toast.error(error.message || 'Failed to update priority.');
    } else {
      toast.success(`Priority updated to ${newPriority}.`);
      await loadTicketDetails({ silent: true });
      notifyParentRefresh();
    }
  };

  const handleAdminStatusChange = async (newStatus) => {
    if (!canManageAssignments || !ticket?.id || isUpdatingStatus) return;
    setIsUpdatingStatus(true);
    try {
      const nowIso = new Date().toISOString();
      if (newStatus === 'Resolved' && ticket.status !== 'Pending Resolution') {
        const { error: pendErr } = await supabase
          .from('tickets')
          .update({ status: 'Pending Resolution', resolved_at: nowIso, updated_at: nowIso })
          .eq('id', ticket.id);
        if (pendErr) {
          toast.error(pendErr.message);
          return;
        }
      }
      const updates = { status: newStatus, updated_at: nowIso };
      if (newStatus === 'Resolved') {
        updates.resolved_at = nowIso;
        updates.confirmed_at = nowIso;
        updates.confirmed_by = profile?.id;
      } else if (newStatus === 'Pending Resolution') {
        updates.resolved_at = nowIso;
      }
      const { error } = await supabase.from('tickets').update(updates).eq('id', ticket.id);
      if (error) {
        toast.error(error.message);
      } else {
        toast.success(
          newStatus === 'Resolved'
            ? 'Ticket confirmed and marked as Resolved.'
            : newStatus === 'Pending Resolution'
            ? 'Ticket marked as Pending Resolution.'
            : `Ticket status updated to ${newStatus}.`
        );
        await loadTicketDetails({ silent: true });
        notifyParentRefresh();
      }
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleAcceptOrStartWorking = async () => {
    if (!isITSupport || !ticket?.id || isUpdatingStatus) return;
    setIsUpdatingStatus(true);
    try {
      const reason =
        ticket.status === 'New'
          ? 'Technician accepted assignment and commenced work.'
          : 'Technician resumed work on ticket.';
      const res = await updateAssignedTicketStatus(ticket.id, profile.id, 'In Progress', reason);
      if (res.success) {
        toast.success(
          ticket.status === 'New'
            ? 'Assignment accepted. Ticket is now In Progress.'
            : 'Ticket moved to In Progress.'
        );
        await loadTicketDetails({ silent: true });
        notifyParentRefresh();
      } else {
        toast.error(res.error || 'Failed to update ticket status.');
      }
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleSubmitPending = async (e) => {
    e.preventDefault();
    if (!pendingNotes.trim()) {
      toast.error('Please enter escalation or pending details.');
      return;
    }
    setIsUpdatingStatus(true);
    try {
      const fullReason = `${pendingReason}: ${pendingNotes.trim()}`;
      const res = await updateAssignedTicketStatus(ticket.id, profile.id, 'Pending', fullReason);
      if (res.success) {
        await postTechnicianMessage(ticket.id, profile.id, {
          body: `Ticket set to Pending — ${fullReason}`,
          isInternal: true,
          authorName: profile?.fullName || profile?.name || 'IT Support Technician',
          requesterId: ticket.requester_id,
          ticketNumber: ticket.ticket_number,
        });
        setIsPendingFormOpen(false);
        setPendingNotes('');
        toast.success('Ticket placed on Pending and logged.');
        await loadTicketDetails({ silent: true });
        notifyParentRefresh();
      } else {
        toast.error(res.error || 'Failed to place ticket on Pending.');
      }
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleSelectResolutionFiles = (e) => {
    const incoming = Array.from(e.target.files || []);
    if (resolutionFileInputRef.current) resolutionFileInputRef.current.value = '';
    if (incoming.length === 0) return;

    const validToAdd = [];
    const errors = [];
    for (const file of incoming) {
      const check = validateAttachmentFile(file);
      if (!check.isValid) {
        errors.push(`${file.name}: ${check.error}`);
      } else {
        validToAdd.push(file);
      }
    }

    if (errors.length > 0) {
      setResolutionError(errors.join(' | '));
      toast.error(errors[0], 4500);
    } else {
      setResolutionError('');
    }

    if (validToAdd.length > 0) {
      setResolutionFiles((prev) => {
        const seen = new Set(prev.map((f) => `${f.name}:${f.size}:${f.lastModified}`));
        const next = [...prev];
        for (const f of validToAdd) {
          const key = `${f.name}:${f.size}:${f.lastModified}`;
          if (!seen.has(key)) {
            seen.add(key);
            next.push(f);
          }
        }
        return next;
      });
    }
  };

  const handleSubmitResolution = async (e) => {
    e.preventDefault();
    if (isUpdatingStatus) return;

    if (!pendingResolutionMessageId && !resolutionSummary.trim()) {
      setResolutionError('Please provide a resolution summary.');
      toast.error('Please provide a resolution summary.');
      return;
    }
    if (!pendingResolutionMessageId && ticket?.status === 'Pending' && !isEscalationCompleted) {
      const msg = 'Please confirm that escalation work is complete before submitting resolution.';
      setResolutionError(msg);
      toast.error(msg);
      return;
    }

    for (const file of resolutionFiles) {
      const check = validateAttachmentFile(file);
      if (!check.isValid) {
        setResolutionError(`${file.name}: ${check.error}`);
        toast.error(check.error, 4500);
        return;
      }
    }

    setResolutionError('');
    setIsUpdatingStatus(true);
    try {
      // Partial-failure retry path: upload only remaining failed files to existing resolution message
      if (pendingResolutionMessageId) {
        const failed = [];
        let lastErr = '';
        for (const file of resolutionFiles) {
          const upRes = await uploadTicketAttachment(ticket.id, profile.id, file, {
            isInternal: false,
            messageId: pendingResolutionMessageId,
          });
          if (!upRes.success) {
            failed.push(file);
            lastErr = upRes.error || `Failed to upload "${file.name}".`;
          }
        }
        if (failed.length > 0) {
          setResolutionFiles(failed);
          const msg = `${failed.length} evidence file(s) still failed: ${lastErr}`;
          setResolutionError(msg);
          toast.error(msg, 5000);
          return;
        }
        setPendingResolutionMessageId(null);
        setIsResolutionFormOpen(false);
        setResolutionSummary('');
        setResolutionInternalNotes('');
        setResolutionFiles([]);
        setIsEscalationCompleted(false);
        toast.success('Resolution evidence uploaded. Awaiting End-User confirmation.');
        await loadTicketDetails({ silent: true });
        setAttachmentsRefreshKey((k) => k + 1);
        notifyParentRefresh();
        return;
      }

      const res = await submitTicketResolution(ticket.id, profile.id, {
        resolutionSummary: resolutionSummary.trim(),
        internalNotes: resolutionInternalNotes.trim(),
        technicianName: profile?.fullName || profile?.name || 'IT Support Technician',
        requesterId: ticket.requester_id,
        ticketNumber: ticket.ticket_number,
        escalationCompleted: isEscalationCompleted,
        files: resolutionFiles,
      });

      if (res.success) {
        setIsResolutionFormOpen(false);
        setResolutionSummary('');
        setResolutionInternalNotes('');
        setResolutionFiles([]);
        setPendingResolutionMessageId(null);
        setIsEscalationCompleted(false);
        toast.success('Resolution submitted. Awaiting End-User confirmation.');
        await loadTicketDetails({ silent: true });
        setAttachmentsRefreshKey((k) => k + 1);
        notifyParentRefresh();
      } else if (res.partialFailure && res.resolutionMessage?.id) {
        setPendingResolutionMessageId(res.resolutionMessage.id);
        setResolutionFiles(res.failedFiles || []);
        setResolutionError(res.error || 'Some evidence files failed to upload. Retry below.');
        toast.error(res.error || 'Partial upload failure.', 5500);
        await loadTicketDetails({ silent: true });
        notifyParentRefresh();
      } else {
        setResolutionError(res.error || 'Failed to submit resolution.');
        toast.error(res.error || 'Failed to submit resolution.');
      }
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleEndUserConfirmResolution = async () => {
    if (!ticket || isUpdatingStatus) return;
    setIsUpdatingStatus(true);
    try {
      const targetId = ticket.uuid || ticket.id;
      await confirmTicketResolution(targetId, {
        callerId: userProfile?.id || profile?.id,
        callerRole: 'end_user',
      });
      if (typeof resolveLocalTicket === 'function') resolveLocalTicket(ticket.id);
      if (typeof refreshUserTickets === 'function') await refreshUserTickets();
      setIsConfirmOpen(false);
      toast.success('Ticket confirmed and marked as Resolved.');
      await loadTicketDetails({ silent: true });
      notifyParentRefresh();
    } catch (err) {
      toast.error(err?.message || 'Failed to confirm resolution.');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleEndUserReopen = async (e) => {
    e.preventDefault();
    if (!reopenReason.trim()) {
      setReopenError('Please explain why the issue is not yet resolved.');
      return;
    }
    if (isUpdatingStatus) return;
    setReopenError('');
    setIsUpdatingStatus(true);
    try {
      const targetId = ticket.uuid || ticket.id;
      const cleanReason = reopenReason.trim();
      const actorOpts = {
        callerId: userProfile?.id || profile?.id,
        callerRole: 'end_user',
        actorName: userProfile?.fullName || userProfile?.name || profile?.fullName || 'Requester',
      };

      const res = await rejectTicketResolution(targetId, cleanReason, actorOpts);
      if (typeof returnLocalTicketForReview === 'function') {
        returnLocalTicketForReview(ticket.id, cleanReason);
      }
      if (typeof refreshUserTickets === 'function') await refreshUserTickets();
      setIsReopenOpen(false);
      setReopenReason('');
      toast.info(
        res.message ||
          'Ticket reopened and returned to Administration for review and reassignment.'
      );
      await loadTicketDetails({ silent: true });
      notifyParentRefresh();
    } catch (err) {
      setReopenError(err?.message || 'Failed to reopen ticket.');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleSelectReplyFiles = (e) => {
    const incoming = Array.from(e.target.files || []);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (incoming.length === 0) return;

    const validToAdd = [];
    const errors = [];
    for (const file of incoming) {
      const check = validateAttachmentFile(file);
      if (!check.isValid) {
        errors.push(`${file.name}: ${check.error}`);
      } else {
        validToAdd.push(file);
      }
    }

    if (errors.length > 0) {
      setComposerError(errors.join(' | '));
      toast.error(errors[0], 4500);
    } else {
      setComposerError('');
    }

    if (validToAdd.length > 0) {
      setReplyFiles((prev) => {
        const seen = new Set(prev.map((f) => `${f.name}:${f.size}:${f.lastModified}`));
        const next = [...prev];
        for (const f of validToAdd) {
          const key = `${f.name}:${f.size}:${f.lastModified}`;
          if (!seen.has(key)) {
            seen.add(key);
            next.push(f);
          }
        }
        return next;
      });
    }
  };

  const handleRemoveReplyFile = (index) => {
    setReplyFiles((prev) => prev.filter((_, idx) => idx !== index));
    setComposerError('');
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if ((!replyText.trim() && replyFiles.length === 0) || isSending || !ticket) return;

    // Validate all queued files before starting submission
    for (const file of replyFiles) {
      const check = validateAttachmentFile(file);
      if (!check.isValid) {
        setComposerError(`${file.name}: ${check.error}`);
        toast.error(check.error, 4500);
        return;
      }
    }

    setComposerError('');
    setIsSending(true);
    try {
      if (isEndUser) {
        const effective = replyText.trim() || (replyFiles.length > 0 ? '[Attachment uploaded]' : '');
        const firstFile = replyFiles[0] || null;
        const res = await sendPublicMessage(ticket.uuid || ticket.id, effective, {
          file: firstFile,
        });
        if (typeof addLocalTicketReply === 'function') addLocalTicketReply(ticket.id, effective);
        toast.success(res.message || 'Reply sent.');
        setReplyText('');
        setReplyFiles([]);
        setPendingRetryMessageId(null);
        await loadTicketDetails({ silent: true });
        setAttachmentsRefreshKey((k) => k + 1);
        notifyParentRefresh();
        return;
      }

      if (isITSupport) {
        const isInternal = composerMode === 'internal';
        let savedMessageId = pendingRetryMessageId;

        if (!savedMessageId) {
          const effectiveBody =
            replyText.trim() || (replyFiles.length > 0 ? '[Attachment uploaded]' : '');
          const res = await postTechnicianMessage(ticket.id, profile.id, {
            body: effectiveBody,
            isInternal,
            authorName: profile?.fullName || profile?.name || 'IT Support Technician',
            requesterId: ticket.requester_id,
            ticketNumber: ticket.ticket_number,
          });
          if (!res.success || !res.message?.id) {
            const msg = res.error || 'Failed to save work note.';
            setComposerError(msg);
            toast.error(msg);
            return;
          }
          savedMessageId = res.message.id;
        }

        if (replyFiles.length > 0) {
          setIsUploadingFile(true);
          const failedFiles = [];
          let lastUploadError = '';

          for (const file of replyFiles) {
            const upRes = await uploadTicketAttachment(ticket.id, profile.id, file, {
              isInternal,
              messageId: savedMessageId,
            });
            if (!upRes.success) {
              failedFiles.push(file);
              lastUploadError = upRes.error || `Failed to upload "${file.name}".`;
            }
          }
          setIsUploadingFile(false);

          if (failedFiles.length > 0) {
            setPendingRetryMessageId(savedMessageId);
            setReplyFiles(failedFiles);
            setReplyText('');
            const partialMsg = `Note saved, but ${failedFiles.length} attachment(s) failed: ${lastUploadError}. Click Retry Upload to attach without duplicating the note.`;
            setComposerError(partialMsg);
            toast.error(partialMsg, 5500);
            await loadTicketDetails({ silent: true });
            return;
          }
        }

        setReplyText('');
        setReplyFiles([]);
        setPendingRetryMessageId(null);
        setComposerError('');
        toast.success(isInternal ? 'Internal work note added.' : 'Public reply sent.');
        await loadTicketDetails({ silent: true });
        setAttachmentsRefreshKey((k) => k + 1);
        notifyParentRefresh();
        return;
      }

      // Admin / Super Admin
      const isInternal = composerMode === 'internal';
      let savedMessageId = pendingRetryMessageId;

      if (!savedMessageId) {
        const { data: msgData, error } = await supabase
          .from('ticket_messages')
          .insert({
            ticket_id: ticket.id,
            author_id: profile?.id,
            author_name:
              profile?.fullName ||
              `${profile?.firstName || ''} ${profile?.lastName || ''}`.trim() ||
              (isSuperAdmin ? 'Super Admin' : 'Admin'),
            author_role: role,
            body: replyText.trim() || (replyFiles.length > 0 ? '[Attachment uploaded]' : ''),
            is_internal: isInternal,
          })
          .select()
          .single();

        if (error || !msgData?.id) {
          const msg = error?.message || 'Failed to save message.';
          setComposerError(msg);
          toast.error(msg);
          return;
        }
        savedMessageId = msgData.id;
      }

      if (replyFiles.length > 0) {
        setIsUploadingFile(true);
        const failedFiles = [];
        let lastUploadError = '';

        for (const file of replyFiles) {
          const sanitizedName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
          const storagePath = `tickets/${ticket.id}/${Date.now()}-${sanitizedName}`;
          const { error: uploadErr } = await supabase.storage
            .from('ticket-attachments')
            .upload(storagePath, file, {
              cacheControl: '3600',
              upsert: false,
              contentType: file.type || undefined,
            });

          if (uploadErr) {
            failedFiles.push(file);
            lastUploadError = uploadErr.message || `Storage upload failed for "${file.name}".`;
            continue;
          }

          const { error: attInsertErr } = await supabase.from('ticket_attachments').insert({
            ticket_id: ticket.id,
            message_id: savedMessageId,
            uploaded_by: profile?.id,
            file_name: file.name,
            file_size_bytes: file.size,
            mime_type: file.type || 'application/octet-stream',
            storage_path: storagePath,
          });

          if (attInsertErr) {
            failedFiles.push(file);
            lastUploadError =
              attInsertErr.message || `Failed to save attachment metadata for "${file.name}".`;
          }
        }
        setIsUploadingFile(false);

        if (failedFiles.length > 0) {
          setPendingRetryMessageId(savedMessageId);
          setReplyFiles(failedFiles);
          setReplyText('');
          const partialMsg = `Note saved, but ${failedFiles.length} attachment(s) failed: ${lastUploadError}. Click Retry Upload to attach without duplicating the note.`;
          setComposerError(partialMsg);
          toast.error(partialMsg, 5500);
          await loadTicketDetails({ silent: true });
          return;
        }
      }

      setReplyText('');
      setReplyFiles([]);
      setPendingRetryMessageId(null);
      setComposerError('');
      toast.success(isInternal ? 'Internal note added.' : 'Public reply sent.');
      await loadTicketDetails({ silent: true });
      setAttachmentsRefreshKey((k) => k + 1);
      notifyParentRefresh();
    } catch (err) {
      const msg = err?.message || 'Failed to send message.';
      setComposerError(msg);
      toast.error(msg);
    } finally {
      setIsUploadingFile(false);
      setIsSending(false);
    }
  };

  const attachmentsByMessageId = React.useMemo(() => {
    const map = {};
    for (const att of attachments) {
      if (!att?.message_id) continue;
      if (!map[att.message_id]) map[att.message_id] = [];
      map[att.message_id].push(att);
    }
    return map;
  }, [attachments]);

  if (!isOpen) return null;

  // Derived display metadata (uniform across normalized end-user and raw DB rows)
  const dbTicketId = ticket?.uuid || ticket?.id || ticketId;
  const ticketNumber = ticket?.ticket_number || ticket?.id?.slice(0, 8) || 'Ticket';
  const requesterName =
    ticket?.requester_name || ticket?.requester?.name || 'Staff Member';
  const requesterEmail =
    ticket?.requester_email || ticket?.requester?.email || targetProfile?.email || '—';
  const departmentName =
    ticket?.departments?.name ||
    targetProfile?.departments?.name ||
    ticket?.requester?.department ||
    '—';
  const companyName =
    ticket?.companies?.name ||
    targetProfile?.companies?.name ||
    ticket?.requester?.company ||
    null;
  const categoryName =
    ticket?.ticket_categories?.name || ticket?.category || 'General';
  const subcategoryName =
    ticket?.ticket_subcategories?.name || ticket?.subcategory || null;
  const assigneeName = ticket?.assignee
    ? `${ticket.assignee.first_name || ''} ${ticket.assignee.last_name || ''}`.trim()
    : ticket?.assignedToName || null;
  const submittedAt = ticket?.created_at || ticket?.createdAt;
  const updatedAt = ticket?.updated_at || ticket?.updatedAt || submittedAt;
  const latestResolutionMessage = [...messages]
    .reverse()
    .find(
      (m) =>
        !m.is_internal &&
        typeof (m.body || m.message) === 'string' &&
        (m.body || m.message).startsWith('Resolution Summary:')
    );
  const latestResolutionAttachments = latestResolutionMessage
    ? attachmentsByMessageId[latestResolutionMessage.id] || []
    : [];
  const resolutionText =
    ticket?.resolution_summary ||
    ticket?.resolutionSummary ||
    (latestResolutionMessage
      ? (latestResolutionMessage.body || latestResolutionMessage.message).replace(
          /^Resolution Summary:\s*/i,
          ''
        )
      : null);
  const isPwdRequest = ticket ? isPasswordChangeRequest(ticket) : false;

  const endUserCanConfirm =
    isEndUser &&
    ticket &&
    (ticket.status === 'Pending Resolution' ||
      (ticket.status === 'Resolved' && !ticket.confirmed_at));
  const endUserCanReopen =
    isEndUser &&
    ticket &&
    (ticket.status === 'Pending Resolution' ||
      ticket.status === 'Resolved' ||
      ticket.status === 'Closed');

  const visibleMessages = messages.filter((m) => {
    if (!canSeeInternalNotes && m.is_internal) return false;
    if (activeFeedTab === 'public') return !m.is_internal;
    if (activeFeedTab === 'internal') return m.is_internal;
    return true;
  });

  const isClosed = ticket?.status === 'Closed';

  return (
    <div className="fixed inset-0 z-50 overflow-hidden flex justify-end">
      {/* Subtle Backdrop */}
      <div
        className="fixed inset-0 bg-gray-900/40 backdrop-blur-[1px] transition-opacity duration-200 motion-reduce:transition-none"
        onClick={() => onCloseRef.current && onCloseRef.current()}
        aria-hidden="true"
      />

      {/* Slide-Over Detail Panel */}
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative z-10 w-full md:w-[580px] lg:w-[660px] max-w-full h-full bg-white border-l border-gray-200 shadow-2xl flex flex-col min-h-0 focus:outline-none transition-transform duration-200 ease-out motion-reduce:transition-none"
      >
        {/* Fixed Header */}
        <header className="px-4 py-3.5 sm:px-6 border-b border-gray-200 bg-white flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onCloseRef.current && onCloseRef.current()}
                className="md:hidden inline-flex items-center gap-1 text-xs font-semibold text-gray-600 hover:text-gray-900 mr-1 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Back</span>
              </button>
              <span className="font-mono text-xs sm:text-sm font-bold text-[#ed1c24] tracking-tight">
                {ticketNumber}
              </span>
              {ticket && (
                <TicketTypeBadge
                  type={ticket.ticketType || ticket.ticket_type}
                  ticketNumber={ticketNumber}
                />
              )}
              {ticket && <SupportLevelBadge level={ticket.supportLevel || ticket.support_level || 'L1'} />}
              {ticket?.status && <StatusBadge status={ticket.status} />}
              {ticket?.priority && <PriorityBadge priority={ticket.priority} />}
              {isPwdRequest && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-800">
                  <KeyRound className="w-3 h-3" aria-hidden="true" />
                  Admin Only
                </span>
              )}
            </div>
            <h2
              id={titleId}
              className="text-base sm:text-lg font-bold text-gray-900 leading-snug break-words"
            >
              {isLoading
                ? 'Loading ticket...'
                : ticket
                  ? resolveTicketType(ticket.ticketType || ticket.ticket_type, ticketNumber) || 'Unclassified'
                  : 'Ticket Details'}
            </h2>
          </div>

          <button
            type="button"
            onClick={() => onCloseRef.current && onCloseRef.current()}
            aria-label="Close ticket details"
            className="p-2 -mr-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ed1c24]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto min-h-0 bg-[#f9fafb]">
          {isLoading ? (
            <DrawerSkeleton />
          ) : loadError || !ticket ? (
            <div className="p-6 sm:p-10 text-center space-y-4">
              <div className="w-11 h-11 rounded-full bg-red-50 border border-red-100 flex items-center justify-center mx-auto">
                {isUnauthorized ? (
                  <ShieldAlert className="w-5 h-5 text-[#ed1c24]" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-5 h-5 text-[#ed1c24]" aria-hidden="true" />
                )}
              </div>
              <div className="space-y-1 max-w-sm mx-auto">
                <p className="text-sm font-semibold text-gray-900">
                  {isUnauthorized ? 'Access Restricted' : 'Unable to load ticket'}
                </p>
                <p className="text-xs text-gray-600 leading-relaxed">{loadError}</p>
              </div>
              <div className="flex items-center justify-center gap-2">
                {!isUnauthorized && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    icon={RefreshCw}
                    onClick={() => loadTicketDetails()}
                  >
                    Retry
                  </Button>
                )}
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => onCloseRef.current && onCloseRef.current()}
                >
                  Close Panel
                </Button>
              </div>
            </div>
          ) : (
            <div className="p-4 sm:p-6 space-y-5">
              {/* Role-Specific Workflow Actions Bar */}
              {isITSupport && (
                <section className="bg-white border border-gray-200 rounded-lg p-3.5 sm:p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-gray-800">
                      Technician Workflow Actions
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {ticket.status === 'New' && (
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          icon={CheckCircle2}
                          disabled={isUpdatingStatus}
                          onClick={handleAcceptOrStartWorking}
                        >
                          {isUpdatingStatus ? 'Accepting...' : 'Accept Assignment'}
                        </Button>
                      )}
                      {ticket.status === 'Reopened' && (
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          icon={RefreshCw}
                          disabled={isUpdatingStatus}
                          onClick={handleAcceptOrStartWorking}
                        >
                          {isUpdatingStatus ? 'Starting...' : 'Start Working'}
                        </Button>
                      )}
                      {(ticket.status === 'In Progress' || ticket.status === 'Pending') && (
                        <>
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            icon={CheckCircle2}
                            onClick={() => {
                              setIsPendingFormOpen(false);
                              setIsResolutionFormOpen((v) => !v);
                            }}
                          >
                            Submit Resolution
                          </Button>
                          {ticket.status === 'In Progress' && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              icon={Clock}
                              onClick={() => {
                                setIsResolutionFormOpen(false);
                                setIsPendingFormOpen((v) => !v);
                              }}
                            >
                              Place on Pending
                            </Button>
                          )}
                        </>
                      )}
                      {ticket.status === 'Pending Resolution' && (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-md">
                          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                          Awaiting End-User Confirmation
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Inline Pending / Escalation Form */}
                  {isPendingFormOpen && (
                    <form onSubmit={handleSubmitPending} className="pt-3 border-t border-gray-100 space-y-2.5">
                      <label className="block text-xs font-semibold text-gray-700">
                        Pending / Escalation Reason
                      </label>
                      <select
                        value={pendingReason}
                        onChange={(e) => setPendingReason(e.target.value)}
                        className="w-full px-3 py-1.5 border border-gray-300 rounded-md text-xs bg-white focus:outline-none focus:border-[#ed1c24]"
                      >
                        <option value="Awaiting Employee Information">Awaiting Employee Information</option>
                        <option value="Vendor / Third-Party Dependency">Vendor / Third-Party Dependency</option>
                        <option value="Hardware Procurement">Hardware Procurement</option>
                        <option value="Escalated to Senior Infrastructure">Escalated to Senior Infrastructure</option>
                      </select>
                      <textarea
                        rows={2}
                        value={pendingNotes}
                        onChange={(e) => setPendingNotes(e.target.value)}
                        placeholder="Provide clear context for placing this ticket on Pending..."
                        className="w-full px-3 py-2 border border-gray-300 rounded-md text-xs focus:outline-none focus:border-[#ed1c24]"
                      />
                      <div className="flex justify-end gap-2">
                        <Button type="button" variant="secondary" size="sm" onClick={() => setIsPendingFormOpen(false)}>
                          Cancel
                        </Button>
                        <Button type="submit" variant="primary" size="sm" disabled={isUpdatingStatus}>
                          {isUpdatingStatus ? 'Saving...' : 'Confirm Pending'}
                        </Button>
                      </div>
                    </form>
                  )}

                  {/* Inline Resolution Form */}
                  {isResolutionFormOpen && (
                    <form onSubmit={handleSubmitResolution} className="pt-3 border-t border-gray-100 space-y-2.5">
                      {resolutionError && (
                        <div className="p-2.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                          <span className="flex-1">{resolutionError}</span>
                        </div>
                      )}

                      {!pendingResolutionMessageId && (
                        <>
                          <label className="block text-xs font-semibold text-gray-700">
                            Resolution Summary (Visible to End User) *
                          </label>
                          <textarea
                            rows={3}
                            required
                            value={resolutionSummary}
                            onChange={(e) => setResolutionSummary(e.target.value)}
                            placeholder="Describe the root cause and fix applied..."
                            className="w-full px-3 py-2 border border-gray-300 rounded-md text-xs focus:outline-none focus:border-[#ed1c24]"
                          />
                          <label className="block text-xs font-semibold text-gray-700">
                            Internal Technical Notes (Optional)
                          </label>
                          <textarea
                            rows={2}
                            value={resolutionInternalNotes}
                            onChange={(e) => setResolutionInternalNotes(e.target.value)}
                            placeholder="Optional internal troubleshooting notes..."
                            className="w-full px-3 py-2 border border-gray-300 rounded-md text-xs focus:outline-none focus:border-[#ed1c24]"
                          />
                        </>
                      )}

                      {/* Optional Resolution Evidence Attachments */}
                      <div className="space-y-1.5 pt-1">
                        <label className="block text-xs font-semibold text-gray-700">
                          Resolution Attachments (Optional Evidence)
                        </label>
                        <input
                          ref={resolutionFileInputRef}
                          type="file"
                          multiple
                          accept={ATTACHMENT_CONFIG.acceptAttribute}
                          className="hidden"
                          onChange={handleSelectResolutionFiles}
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isUpdatingStatus}
                            onClick={() => resolutionFileInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-gray-300 bg-white text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer disabled:opacity-50"
                          >
                            <Paperclip className="w-3.5 h-3.5 text-gray-500" aria-hidden="true" />
                            <span>
                              {resolutionFiles.length > 0 ? 'Add more evidence' : 'Attach evidence'}
                            </span>
                          </button>
                          <span className="text-[11px] text-gray-400">
                            Images, PDF, Word, Excel, TXT, CSV • Max {ATTACHMENT_CONFIG.maxFileSizeLabel}
                          </span>
                        </div>

                        {resolutionFiles.length > 0 && (
                          <div className="space-y-1.5 pt-1">
                            {resolutionFiles.map((file, idx) => {
                              const ext = (file.name || '').split('.').pop()?.toUpperCase() || 'FILE';
                              return (
                                <div
                                  key={`${file.name}-${file.size}-${file.lastModified}`}
                                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-gray-50 border border-gray-200 text-xs"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <Paperclip className="w-3.5 h-3.5 text-gray-500 shrink-0" aria-hidden="true" />
                                    <span className="font-medium text-gray-800 truncate">{file.name}</span>
                                    <span className="px-1.5 py-0.5 rounded bg-gray-200 text-gray-700 text-[10px] font-semibold shrink-0">
                                      {ext}
                                    </span>
                                    <span className="text-gray-500 text-[11px] tabular-nums shrink-0">
                                      {formatAttachmentSize(file.size)}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={isUpdatingStatus}
                                    onClick={() =>
                                      setResolutionFiles((prev) => prev.filter((_, i) => i !== idx))
                                    }
                                    aria-label={`Remove ${file.name}`}
                                    className="p-1 text-gray-400 hover:text-red-600 cursor-pointer disabled:opacity-50"
                                  >
                                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {!pendingResolutionMessageId && ticket.status === 'Pending' && (
                        <label className="flex items-center gap-2 text-xs text-gray-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={isEscalationCompleted}
                            onChange={(e) => setIsEscalationCompleted(e.target.checked)}
                            className="rounded border-gray-300 text-[#ed1c24] focus:ring-[#ed1c24]"
                          />
                          <span>Confirm pending/escalation dependency is fully resolved</span>
                        </label>
                      )}
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={isUpdatingStatus}
                          onClick={() => {
                            setIsResolutionFormOpen(false);
                            setPendingResolutionMessageId(null);
                            setResolutionError('');
                          }}
                        >
                          Cancel
                        </Button>
                        <Button type="submit" variant="primary" size="sm" disabled={isUpdatingStatus}>
                          {isUpdatingStatus
                            ? 'Submitting...'
                            : pendingResolutionMessageId
                            ? 'Retry Evidence Upload'
                            : 'Submit for Confirmation'}
                        </Button>
                      </div>
                    </form>
                  )}
                </section>
              )}

              {canManageAssignments && ticket.status === 'Reopened' && (
                <section className="bg-orange-50/80 border border-orange-200 rounded-lg p-3.5 sm:p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-orange-800">
                      <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Ticket Reopened — {ticket.assigned_to ? 'Assigned to IT Support' : 'Awaiting Admin Reassignment'}
                    </span>
                    {ticket.returned_at && (
                      <span className="text-[11px] text-orange-800 font-medium tabular-nums">
                        {formatDateTime(ticket.returned_at)}
                      </span>
                    )}
                  </div>
                  {ticket.return_reason && (
                    <div className="p-2.5 rounded-md bg-white border border-orange-200/80 text-xs text-gray-800">
                      <span className="font-semibold text-gray-900">End-User Rejection Reason: </span>
                      <span>{ticket.return_reason}</span>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-orange-900">
                    <span>
                      Previous Technician:{' '}
                      <strong className="font-semibold">
                        {(() => {
                          const prevTech = technicians.find(
                            (tc) => tc.id === ticket.previous_assigned_to
                          );
                          return prevTech
                            ? `${prevTech.first_name || ''} ${prevTech.last_name || ''}`.trim()
                            : 'None recorded';
                        })()}
                      </strong>
                    </span>
                    <span className="text-orange-800">
                      {ticket.assigned_to
                        ? 'Reassigned technician must select Start Working to resume.'
                        : 'Assign an IT Support technician below to resume troubleshooting.'}
                    </span>
                  </div>
                </section>
              )}

              {canManageAssignments && (
                <section className="bg-white border border-gray-200 rounded-lg p-3.5 sm:p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-gray-800">
                      Administrative Controls
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {isPwdRequest && (
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          icon={KeyRound}
                          onClick={() => setIsPasswordModalOpen(true)}
                        >
                          Process Password Reset
                        </Button>
                      )}
                      {ticket.status !== 'Pending Resolution' && ticket.status !== 'Resolved' && ticket.status !== 'Closed' && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={isUpdatingStatus}
                          onClick={() => handleAdminStatusChange('Pending Resolution')}
                        >
                          Mark Pending Resolution
                        </Button>
                      )}
                      {ticket.status !== 'Resolved' && ticket.status !== 'Closed' && (
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          icon={CheckCircle2}
                          disabled={isUpdatingStatus}
                          onClick={() => handleAdminStatusChange('Resolved')}
                        >
                          Confirm Resolved
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2.5 border-t border-gray-100 items-end">
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1.5">
                        Priority
                      </label>
                      <Select
                        size="sm"
                        placeholder={null}
                        value={ticket.priority || 'Medium'}
                        onChange={(e) => handlePriorityChange(e.target.value)}
                        options={TICKET_PRIORITIES.map((p) => ({
                          value: p.value,
                          label: p.label,
                        }))}
                        aria-label="Priority"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1.5">
                        Assigned Technician
                      </label>
                      {isPwdRequest ? (
                        <div className="h-9 px-2.5 flex items-center rounded-[6px] bg-amber-50 border border-amber-200 text-xs text-amber-800 font-medium">
                          Admin / Super Admin Only
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <Select
                            size="sm"
                            placeholder={null}
                            containerClassName="flex-1 min-w-0"
                            value={selectedTechId}
                            onChange={(e) => setSelectedTechId(e.target.value)}
                            options={[
                              { value: '', label: 'Unassigned' },
                              ...technicians.map((tc) => ({
                                value: tc.id,
                                label: `${tc.first_name} ${tc.last_name}`.trim(),
                              })),
                            ]}
                            aria-label="Assigned Technician"
                          />
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="shrink-0"
                            disabled={isAssigning || selectedTechId === (ticket.assigned_to || '')}
                            onClick={handleAssignTechnician}
                          >
                            {isAssigning ? 'Saving...' : 'Save'}
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                </section>
              )}

              {isEndUser && (endUserCanConfirm || endUserCanReopen) && (
                <section className="bg-amber-50/70 border border-amber-200 rounded-lg p-3.5 sm:p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                      <span>
                        {endUserCanConfirm
                          ? 'Resolution submitted — please confirm if your issue is fixed.'
                          : 'Issue persisted? You can reopen this ticket.'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {endUserCanConfirm && (
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          icon={CheckCircle2}
                          disabled={isUpdatingStatus}
                          onClick={() => setIsConfirmOpen((v) => !v)}
                        >
                          Confirm Resolved
                        </Button>
                      )}
                      {endUserCanReopen && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          icon={RotateCcw}
                          disabled={isUpdatingStatus}
                          onClick={() => {
                            setIsConfirmOpen(false);
                            setIsReopenOpen((v) => !v);
                          }}
                        >
                          Reject / Reopen
                        </Button>
                      )}
                    </div>
                  </div>

                  {isConfirmOpen && (
                    <div className="pt-2.5 border-t border-amber-200 flex items-center justify-between gap-3">
                      <p className="text-xs text-amber-900">
                        Confirm that your issue is completely resolved?
                      </p>
                      <div className="flex gap-2 shrink-0">
                        <Button type="button" variant="secondary" size="sm" onClick={() => setIsConfirmOpen(false)}>
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          disabled={isUpdatingStatus}
                          onClick={handleEndUserConfirmResolution}
                        >
                          {isUpdatingStatus ? 'Confirming...' : 'Yes, Mark Resolved'}
                        </Button>
                      </div>
                    </div>
                  )}

                  {isReopenOpen && (
                    <form onSubmit={handleEndUserReopen} className="pt-2.5 border-t border-amber-200 space-y-2">
                      <label className="block text-xs font-semibold text-gray-800">
                        Reason for Reopening *
                      </label>
                      <textarea
                        rows={2}
                        value={reopenReason}
                        onChange={(e) => {
                          setReopenReason(e.target.value);
                          if (reopenError) setReopenError('');
                        }}
                        placeholder="Describe what is still not working..."
                        className="w-full px-3 py-2 border border-gray-300 rounded-md text-xs bg-white focus:outline-none focus:border-[#ed1c24]"
                      />
                      {reopenError && <p className="text-xs text-red-600">{reopenError}</p>}
                      <div className="flex justify-end gap-2">
                        <Button type="button" variant="secondary" size="sm" onClick={() => setIsReopenOpen(false)}>
                          Cancel
                        </Button>
                        <Button type="submit" variant="primary" size="sm" disabled={isUpdatingStatus}>
                          {isUpdatingStatus ? 'Reopening...' : 'Submit Reopen'}
                        </Button>
                      </div>
                    </form>
                  )}
                </section>
              )}

              {/* Requester Information */}
              <section className="bg-white border border-gray-200 rounded-lg p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-gray-400" aria-hidden="true" />
                  Requester Information
                </h3>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
                  <div>
                    <dt className="text-gray-500">Name</dt>
                    <dd className="font-semibold text-gray-900 mt-0.5">{requesterName}</dd>
                  </div>
                  <div>
                    <dt className="text-gray-500">Email</dt>
                    <dd className="font-medium text-gray-800 mt-0.5 break-all">{requesterEmail}</dd>
                  </div>
                  <div>
                    <dt className="text-gray-500">Department</dt>
                    <dd className="font-medium text-gray-800 mt-0.5">{departmentName}</dd>
                  </div>
                  {companyName && (
                    <div>
                      <dt className="text-gray-500">Company</dt>
                      <dd className="font-medium text-gray-800 mt-0.5 flex items-center gap-1">
                        <Building2 className="w-3 h-3 text-gray-400" aria-hidden="true" />
                        <span>{companyName}</span>
                      </dd>
                    </div>
                  )}
                  {targetProfile?.employee_id && (
                    <div>
                      <dt className="text-gray-500">Employee ID</dt>
                      <dd className="font-mono font-medium text-gray-800 mt-0.5">
                        {targetProfile.employee_id}
                      </dd>
                    </div>
                  )}
                </dl>
              </section>

              {/* Ticket Information */}
              <section className="bg-white border border-gray-200 rounded-lg p-4 space-y-3.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-gray-400" aria-hidden="true" />
                  Ticket Information
                </h3>

                <div className="p-3 rounded-md bg-gray-50 border border-gray-100 text-xs sm:text-[13px] text-gray-800 leading-relaxed whitespace-pre-wrap break-words">
                  {ticket.description || 'No description provided.'}
                </div>

                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5 text-xs pt-1">
                  <div>
                    <dt className="text-gray-500">Category</dt>
                    <dd className="font-medium text-gray-900 mt-0.5">
                      {categoryName}
                      {subcategoryName ? ` • ${subcategoryName}` : ''}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-gray-500">Assigned Technician</dt>
                    <dd className="font-medium text-gray-900 mt-0.5 flex items-center gap-1">
                      <UserCheck className="w-3.5 h-3.5 text-gray-400" aria-hidden="true" />
                      <span>{assigneeName || 'Unassigned'}</span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-gray-500">Submitted</dt>
                    <dd className="font-medium text-gray-800 mt-0.5 tabular-nums">
                      {formatDateTime(submittedAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-gray-500">Last Updated</dt>
                    <dd className="font-medium text-gray-800 mt-0.5 tabular-nums">
                      {formatDateTime(updatedAt)}
                    </dd>
                  </div>
                </dl>

                {resolutionText && (
                  <div className="p-3 rounded-md bg-emerald-50/70 border border-emerald-200 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-900">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                      <span>Resolution Summary</span>
                    </div>
                    <p className="text-xs text-emerald-900/90 whitespace-pre-wrap leading-relaxed">
                      {resolutionText}
                    </p>
                    {latestResolutionAttachments.length > 0 && (
                      <NoteAttachmentsList attachments={latestResolutionAttachments} />
                    )}
                  </div>
                )}
              </section>

              {/* Password Reset Audit History (Admin / Super Admin only) */}
              {canManageAssignments && isPwdRequest && resetHistory.length > 0 && (
                <section className="bg-white border border-gray-200 rounded-lg p-4 space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                    Password Reset Audit
                  </h3>
                  <div className="space-y-2">
                    {resetHistory.map((item) => (
                      <div key={item.id} className="p-2.5 rounded-md bg-gray-50 border border-gray-100 text-xs flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-gray-900">{item.target_email}</div>
                          <div className="text-[11px] text-gray-500">
                            {item.reset_method || 'Admin Reset'} • {item.processing_status}
                          </div>
                        </div>
                        <span className="text-[11px] text-gray-400 tabular-nums">
                          {formatDateTime(item.created_at)}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Ticket-Level Attachments (excludes note/reply attachments) */}
              <TicketAttachmentsSection
                ticketId={dbTicketId}
                userRole={role}
                isReadOnly={isClosed}
                ticketOnly={true}
                refreshTrigger={attachmentsRefreshKey}
              />

              {/* Activity & Communication */}
              <section className="bg-white border border-gray-200 rounded-lg p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-gray-400" aria-hidden="true" />
                    Activity & Communication
                  </h3>

                  <div className="flex items-center gap-1 bg-gray-100 p-0.5 rounded-md text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setActiveFeedTab('all')}
                      className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                        activeFeedTab === 'all' ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
                      }`}
                    >
                      Replies (<AnimatedNumber value={visibleMessages.length} triggerKey={activeFeedTab} />)
                    </button>
                    {canSeeInternalNotes && (
                      <button
                        type="button"
                        onClick={() => setActiveFeedTab('internal')}
                        className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                          activeFeedTab === 'internal' ? 'bg-white text-amber-800 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
                        }`}
                      >
                        Internal
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveFeedTab('activity')}
                      className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                        activeFeedTab === 'activity' ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
                      }`}
                    >
                      Timeline (<AnimatedNumber value={activities.length} triggerKey={activeFeedTab} />)
                    </button>
                  </div>
                </div>

                {activeFeedTab === 'activity' ? (
                  activities.length === 0 ? (
                    <p className="text-xs text-gray-500 py-3 text-center">No status activity logged yet.</p>
                  ) : (
                    <ol className="space-y-2.5">
                      {activities.map((act) => (
                        <li key={act.id} className="flex items-start gap-2.5 text-xs">
                          <History className="w-3.5 h-3.5 text-gray-400 mt-0.5 shrink-0" aria-hidden="true" />
                          <div className="min-w-0 flex-1">
                            <p className="font-medium text-gray-800">
                              {act.action || act.description || act.new_status || 'Ticket updated'}
                            </p>
                            <p className="text-[11px] text-gray-500">
                              {act.actor_name || 'System'} • {formatDateTime(act.created_at)}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  )
                ) : visibleMessages.length === 0 ? (
                  <p className="text-xs text-gray-500 py-3 text-center">
                    No messages posted yet.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {visibleMessages.map((msg) => {
                      const internal = Boolean(msg.is_internal);
                      return (
                        <div
                          key={msg.id}
                          className={`p-3 rounded-md border text-xs space-y-1 ${
                            internal
                              ? 'bg-amber-50/70 border-amber-200'
                              : 'bg-gray-50 border-gray-200'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 font-semibold text-gray-900">
                              {internal && <Lock className="w-3 h-3 text-amber-700" aria-hidden="true" />}
                              <span>{msg.author_name || msg.senderName || 'User'}</span>
                              {internal && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                  Internal Note
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] text-gray-400 tabular-nums">
                              {formatDateTime(msg.created_at || msg.timestamp)}
                            </span>
                          </div>
                          <p className="text-gray-800 whitespace-pre-wrap leading-relaxed break-words">
                            {msg.body || msg.message}
                          </p>
                          <NoteAttachmentsList attachments={attachmentsByMessageId[msg.id] || []} />
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Reply / Work Note Composer */}
                {!isClosed && (
                  <form onSubmit={handleSendMessage} className="pt-3 border-t border-gray-100 space-y-2.5">
                    {canSeeInternalNotes && (
                      <div className="flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => setComposerMode('public')}
                          className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                            composerMode === 'public'
                              ? 'bg-gray-900 text-white'
                              : 'bg-gray-100 text-gray-600 hover:text-gray-900'
                          }`}
                        >
                          Public Reply
                        </button>
                        <button
                          type="button"
                          onClick={() => setComposerMode('internal')}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                            composerMode === 'internal'
                              ? 'bg-amber-600 text-white'
                              : 'bg-gray-100 text-gray-600 hover:text-gray-900'
                          }`}
                        >
                          <Lock className="w-3 h-3" aria-hidden="true" />
                          Internal Work Note
                        </button>
                      </div>
                    )}

                    <textarea
                      rows={2}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder={
                        composerMode === 'internal'
                          ? 'Write an internal work note (hidden from end user)...'
                          : 'Write a reply...'
                      }
                      className={`w-full px-3 py-2 border rounded-md text-xs focus:outline-none ${
                        composerMode === 'internal'
                          ? 'border-amber-300 bg-amber-50/40 focus:border-amber-500'
                          : 'border-gray-300 bg-white focus:border-[#ed1c24]'
                      }`}
                    />

                    <div className="space-y-2">
                      {composerError && (
                        <div className="p-2.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                          <span className="flex-1">{composerError}</span>
                        </div>
                      )}

                      {replyFiles.length > 0 && (
                        <div className="space-y-1.5">
                          {replyFiles.map((file, idx) => {
                            const ext = (file.name || '').split('.').pop()?.toUpperCase() || 'FILE';
                            return (
                              <div
                                key={`${file.name}-${file.size}-${file.lastModified}`}
                                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-gray-50 border border-gray-200 text-xs"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <Paperclip className="w-3.5 h-3.5 text-gray-500 shrink-0" aria-hidden="true" />
                                  <span className="font-medium text-gray-800 truncate">{file.name}</span>
                                  <span className="px-1.5 py-0.5 rounded bg-gray-200 text-gray-700 text-[10px] font-semibold shrink-0">
                                    {ext}
                                  </span>
                                  <span className="text-gray-500 text-[11px] tabular-nums shrink-0">
                                    {formatAttachmentSize(file.size)}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  disabled={isSending}
                                  onClick={() => handleRemoveReplyFile(idx)}
                                  aria-label={`Remove ${file.name}`}
                                  className="p-1 text-gray-400 hover:text-red-600 cursor-pointer disabled:opacity-50"
                                >
                                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <input
                            ref={fileInputRef}
                            type="file"
                            multiple
                            accept={ATTACHMENT_CONFIG.acceptAttribute}
                            className="hidden"
                            onChange={handleSelectReplyFiles}
                          />
                          <button
                            type="button"
                            disabled={isSending}
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-gray-200 bg-white text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer disabled:opacity-50"
                          >
                            {isUploadingFile ? (
                              <UploadCloud className="w-3.5 h-3.5 animate-pulse text-[#ed1c24]" aria-hidden="true" />
                            ) : (
                              <Paperclip className="w-3.5 h-3.5 text-gray-500" aria-hidden="true" />
                            )}
                            <span>{replyFiles.length > 0 ? 'Add more files' : 'Attach files'}</span>
                          </button>
                          <span className="text-[11px] text-gray-400 hidden sm:inline">
                            Max {ATTACHMENT_CONFIG.maxFileSizeLabel}
                          </span>
                        </div>

                        <Button
                          type="submit"
                          variant="primary"
                          size="sm"
                          icon={Send}
                          disabled={isSending || (!replyText.trim() && replyFiles.length === 0)}
                        >
                          {isUploadingFile
                            ? 'Uploading...'
                            : isSending
                            ? 'Saving...'
                            : pendingRetryMessageId
                            ? 'Retry Upload'
                            : composerMode === 'internal'
                            ? 'Add Note'
                            : 'Send Reply'}
                        </Button>
                      </div>
                    </div>
                  </form>
                )}
              </section>
            </div>
          )}
        </div>
      </aside>

      {/* Password Reset Processing Modal for Admin / Super Admin */}
      {canManageAssignments && isPasswordModalOpen && ticket && (
        <PasswordResetProcessModal
          isOpen={isPasswordModalOpen}
          onClose={() => setIsPasswordModalOpen(false)}
          ticket={ticket}
          targetProfile={targetProfile}
          onSuccess={() => {
            setIsPasswordModalOpen(false);
            loadTicketDetails({ silent: true });
            notifyParentRefresh();
          }}
        />
      )}
    </div>
  );
}
