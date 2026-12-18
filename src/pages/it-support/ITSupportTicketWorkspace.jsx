import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  Clock,
  Lock,
  Send,
  Paperclip,
  FileText,
  ShieldCheck,
  Building2,
  User,
  RefreshCw,
  AlertTriangle,
  HelpCircle,
  X,
  UploadCloud,
  RotateCcw,
  ArrowUpRight,
} from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import StatusBadge from '../../components/ui/StatusBadge';
import PriorityBadge from '../../components/ui/PriorityBadge';
import TicketTypeBadge from '../../components/ui/TicketTypeBadge';
import SupportLevelBadge from '../../components/ui/SupportLevelBadge';
import { resolveTicketType } from '../../data/categories';
import { useAuth } from '../../context/useAuth';
import { useToast } from '../../context/useToast';
import {
  fetchTechnicianTicketWorkspace,
  updateAssignedTicketStatus,
  submitTicketResolution,
  postTechnicianMessage,
  uploadTicketAttachment,
  validateAttachmentFile,
  fetchAvailableL2Technicians,
  escalateTicketToL2,
  returnTicketToL1,
} from '../../services/itSupportService';
import { ATTACHMENT_CONFIG } from '../../data/categories';
import TicketAttachmentsSection from '../../components/tickets/TicketAttachmentsSection';
import { formatAttachmentSize } from '../../components/tickets/NoteAttachmentsList';
import { subscribeToTicketStream } from '../../services/realtimeService';

export default function ITSupportTicketWorkspace() {
  const { ticketId } = useParams();
  const { profile } = useAuth();
  const { toast } = useToast();
  const techLevel = profile?.supportLevel || profile?.support_level || 'L1';

  const [ticket, setTicket] = useState(null);
  const [messages, setMessages] = useState([]);
  const [activities, setActivities] = useState([]);
  const [attachments, setAttachments] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [authError, setAuthError] = useState(null);

  // L1 <-> L2 Escalation / Return Modals
  const [isEscalateL2ModalOpen, setIsEscalateL2ModalOpen] = useState(false);
  const [l2Technicians, setL2Technicians] = useState([]);
  const [selectedL2TechId, setSelectedL2TechId] = useState('');
  const [escalateL2Reason, setEscalateL2Reason] = useState('');
  const [isEscalatingL2, setIsEscalatingL2] = useState(false);

  const [isReturnL1ModalOpen, setIsReturnL1ModalOpen] = useState(false);
  const [returnL1Reason, setReturnL1Reason] = useState('');
  const [isReturningL1, setIsReturningL1] = useState(false);

  // Discussion & composer states
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'public' | 'internal'
  const [composerMode, setComposerMode] = useState('public'); // 'public' | 'internal'
  const [composerText, setComposerText] = useState('');
  const [isSending, setIsSending] = useState(false);

  // Resolution Modal states
  const [isResolutionModalOpen, setIsResolutionModalOpen] = useState(false);
  const [resolutionSummary, setResolutionSummary] = useState('');
  const [resolutionInternalNotes, setResolutionInternalNotes] = useState('');
  const [resolutionFiles, setResolutionFiles] = useState([]);
  const [pendingResolutionMessageId, setPendingResolutionMessageId] = useState(null);
  const [isSubmittingResolution, setIsSubmittingResolution] = useState(false);
  const [resolutionError, setResolutionError] = useState('');
  const [isEscalationCompleted, setIsEscalationCompleted] = useState(false);
  const resolutionFileInputRef = useRef(null);

  // Pending Modal states
  const [isPendingModalOpen, setIsPendingModalOpen] = useState(false);
  const [pendingReason, setPendingReason] = useState('Awaiting Employee Information');
  const [pendingNotes, setPendingNotes] = useState('');
  const [isSubmittingPending, setIsSubmittingPending] = useState(false);

  // File upload state
  const fileInputRef = useRef(null);
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState(null);

  // Toast notification feedback
  const setFeedback = useCallback((f) => {
    if (!f) return;
    if (f.type === 'success') toast.success(f.message);
    else if (f.type === 'error') toast.error(f.message);
    else if (f.type === 'warning') toast.warning(f.message);
    else toast.info(f.message || String(f));
  }, [toast]);

  const loadWorkspace = useCallback(
    async ({ silent = false } = {}) => {
      if (!ticketId || !profile?.id) return;
      if (!silent) setIsLoading(true);
      setAuthError(null);

      try {
        const res = await fetchTechnicianTicketWorkspace(ticketId, profile.id);

        if (!res.isAuthorized) {
          setAuthError(res.error || 'Access denied: You are not authorized to view this ticket.');
          setTicket(null);
          return;
        }

        setTicket(res.ticket);
        setMessages(res.messages || []);
        setActivities(res.activities || []);
        setAttachments(res.attachments || []);
      } catch (err) {
        setAuthError(err.message || 'Failed to load ticket workspace.');
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [ticketId, profile?.id]
  );

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    if (!ticketId || !profile?.id) return undefined;
    const unsubscribe = subscribeToTicketStream(ticketId, () => {
      loadWorkspace({ silent: true });
    });
    return () => unsubscribe();
  }, [ticketId, profile?.id, loadWorkspace]);

  // Handle Quick Status Transitions: In Progress
  const handleStartWorking = async () => {
    setIsSending(true);
    setFeedback(null);
    try {
      const res = await updateAssignedTicketStatus(
        ticketId,
        profile.id,
        'In Progress',
        'Technician commenced troubleshooting and active investigation.'
      );

      if (res.success) {
        setFeedback({
          type: 'success',
          message: 'Status updated to In Progress. Work has commenced.',
        });
        loadWorkspace({ silent: true });
      } else {
        setFeedback({ type: 'error', message: res.error });
      }
    } finally {
      setIsSending(false);
    }
  };

  // Handle Pending / Escalation Submission
  const handleSubmitPending = async (e) => {
    e.preventDefault();
    if (!pendingNotes.trim()) {
      setFeedback({ type: 'error', message: 'Please provide an escalation reason and details.' });
      return;
    }
    setIsSubmittingPending(true);
    setFeedback(null);
    try {
      const fullReason = `${pendingReason}: ${pendingNotes.trim()}`;
      const res = await updateAssignedTicketStatus(ticketId, profile.id, 'Pending', fullReason);

      if (res.success) {
        // Also post a note or message
        await postTechnicianMessage(ticketId, profile.id, {
          body: `Ticket escalated — ${fullReason}`,
          isInternal: true,
          authorName: profile?.fullName || profile?.name || 'IT Support Technician',
        });

        setIsPendingModalOpen(false);
        setPendingNotes('');
        setFeedback({
          type: 'success',
          message: 'Ticket escalated and recorded in the audit trail.',
        });
        loadWorkspace({ silent: true });
      } else {
        setFeedback({ type: 'error', message: res.error });
      }
    } finally {
      setIsSubmittingPending(false);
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

  // Handle Resolution Submission
  const handleSubmitResolution = async (e) => {
    e.preventDefault();
    if (isSubmittingResolution) return;

    if (!pendingResolutionMessageId && !resolutionSummary.trim()) {
      setResolutionError('Please enter a resolution summary describing how the issue was fixed.');
      return;
    }

    if (!pendingResolutionMessageId && ticket?.status === 'Pending' && !isEscalationCompleted) {
      setResolutionError('Per approved workflow, escalated tickets must not be prematurely marked Resolved without verifying escalation work completion.');
      return;
    }

    for (const file of resolutionFiles) {
      const check = validateAttachmentFile(file);
      if (!check.isValid) {
        setResolutionError(`${file.name}: ${check.error}`);
        return;
      }
    }

    setIsSubmittingResolution(true);
    setResolutionError('');
    try {
      if (pendingResolutionMessageId) {
        const failed = [];
        let lastErr = '';
        for (const file of resolutionFiles) {
          const upRes = await uploadTicketAttachment(ticketId, profile.id, file, {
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
          setResolutionError(`${failed.length} evidence file(s) failed: ${lastErr}`);
          return;
        }
        setPendingResolutionMessageId(null);
        setIsResolutionModalOpen(false);
        setResolutionSummary('');
        setResolutionInternalNotes('');
        setResolutionFiles([]);
        setFeedback({
          type: 'success',
          message: 'Resolution evidence uploaded. Ticket is Pending Resolution.',
        });
        loadWorkspace({ silent: true });
        return;
      }

      const res = await submitTicketResolution(ticketId, profile.id, {
        resolutionSummary: resolutionSummary.trim(),
        internalNotes: resolutionInternalNotes.trim(),
        technicianName: profile?.fullName || profile?.name || 'IT Support Technician',
        requesterId: ticket?.requester_id,
        ticketNumber: ticket?.ticket_number,
        escalationCompleted: isEscalationCompleted,
        files: resolutionFiles,
      });

      if (res.success) {
        setIsResolutionModalOpen(false);
        setResolutionSummary('');
        setResolutionInternalNotes('');
        setResolutionFiles([]);
        setPendingResolutionMessageId(null);
        setFeedback({
          type: 'success',
          message:
            'Resolution submitted. Ticket is now Pending Resolution, awaiting End-User confirmation.',
        });
        loadWorkspace({ silent: true });
      } else if (res.partialFailure && res.resolutionMessage?.id) {
        setPendingResolutionMessageId(res.resolutionMessage.id);
        setResolutionFiles(res.failedFiles || []);
        setResolutionError(res.error || 'Some evidence files failed to upload.');
        loadWorkspace({ silent: true });
      } else {
        setResolutionError(res.error || 'Failed to submit resolution.');
      }
    } finally {
      setIsSubmittingResolution(false);
    }
  };

  // Handle Message / Work Note Post
  const handlePostMessage = async (e) => {
    e.preventDefault();
    if (!composerText.trim()) return;

    setIsSending(true);
    setFeedback(null);
    try {
      const isInternal = composerMode === 'internal';
      const res = await postTechnicianMessage(ticketId, profile.id, {
        body: composerText.trim(),
        isInternal,
        authorName: profile?.fullName || profile?.name || 'IT Support Technician',
        requesterId: ticket?.requester_id,
        ticketNumber: ticket?.ticket_number,
      });

      if (res.success) {
        setComposerText('');
        loadWorkspace({ silent: true });
      } else {
        setFeedback({ type: 'error', message: res.error });
      }
    } finally {
      setIsSending(false);
    }
  };

  // Handle Attachment Upload
  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingFile(true);
    setUploadFeedback(null);
    try {
      const res = await uploadTicketAttachment(ticketId, profile.id, file, {
        isInternal: composerMode === 'internal',
      });

      if (res.success) {
        setUploadFeedback({
          type: 'success',
          message: `Attachment "${file.name}" uploaded successfully.`,
        });
        loadWorkspace({ silent: true });
      } else {
        setUploadFeedback({ type: 'error', message: res.error });
      }
    } finally {
      setIsUploadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Filter messages by active tab
  const displayedMessages = messages.filter((m) => {
    if (activeTab === 'public') return !m.is_internal;
    if (activeTab === 'internal') return m.is_internal;
    return true;
  });

  const formatDate = (isoString) => {
    if (!isoString) return '—';
    try {
      const d = new Date(isoString);
      return d.toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return isoString;
    }
  };

  if (isLoading) {
    return (
      <div className="py-24 text-center text-xs text-gray-500 flex items-center justify-center gap-2">
        <RefreshCw className="w-4 h-4 animate-spin text-[#ed1c24]" />
        <span>Loading technical workspace...</span>
      </div>
    );
  }

  // Unauthorized or Ticket Not Found Guard
  if (authError || !ticket) {
    return (
      <div className="max-w-2xl mx-auto py-12 px-4">
        <Card className="p-8 text-center space-y-4 border-red-200 bg-white">
          <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold text-gray-900">Access Restricted</h2>
          <p className="text-xs text-gray-600 max-w-md mx-auto leading-relaxed">
            {authError ||
              'This ticket is not assigned to your technician account. Under Linaheim security policy, IT Technicians can only access tickets specifically assigned to them.'}
          </p>
          <div className="pt-2">
            <Link to="/it-support/tickets">
              <Button variant="primary" size="sm" icon={ArrowLeft}>
                Return to My Assigned Tickets
              </Button>
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  const requesterName = ticket.requester
    ? `${ticket.requester.first_name || ''} ${ticket.requester.last_name || ''}`.trim() ||
      ticket.requester.email
    : ticket.requester_name || 'Employee';
  const requesterDept =
    ticket.departments?.name ||
    ticket.requester?.departments?.name ||
    'Operations';
  const requesterCompany =
    ticket.requester?.companies?.name ||
    'Linaheim Enterprises';

  const isResolved = ticket.status === 'Resolved' || ticket.status === 'Closed';

  return (
    <div className="space-y-6">
      {/* Top Header & Breadcrumb */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-gray-200 pb-4">
        <div className="flex items-start sm:items-center gap-3">
          <Link
            to="/it-support/tickets"
            className="p-2 rounded-lg border border-gray-200 text-gray-500 hover:text-gray-900 hover:bg-gray-100 transition-colors shrink-0 mt-0.5 sm:mt-0"
            title="Back to Assigned Tickets"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold text-gray-900 bg-gray-100 px-2.5 py-0.5 rounded">
                {ticket.ticket_number || `TKT-${ticket.id.slice(0, 6)}`}
              </span>
              <TicketTypeBadge type={ticket.ticket_type} ticketNumber={ticket.ticket_number} />
              <SupportLevelBadge level={ticket.support_level || 'L1'} />
              <StatusBadge status={ticket.status} />
              <PriorityBadge priority={ticket.priority} />
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                <ShieldCheck className="w-3 h-3" />
                <span>Assigned to You</span>
              </span>
            </div>
            <h1 className="text-lg sm:text-xl font-bold text-gray-900 mt-1.5 leading-tight">
              {resolveTicketType(ticket.ticket_type, ticket.ticket_number) || 'Unclassified'}
            </h1>
          </div>
        </div>

        {/* Workflow Actions Toolbar (Strictly permitted transitions per approved ticket lifecycle flowchart) */}
        <div className="flex flex-wrap items-center gap-2">
          {/* New State: Process Ticket -> Transitions to In Progress */}
          {ticket.status === 'New' && (
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={isSending}
              onClick={handleStartWorking}
              className="bg-[#ed1c24] hover:bg-[#c1121f] text-white flex items-center gap-1.5"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Accept &amp; Process Ticket (Start Working)</span>
            </Button>
          )}

          {/* In Progress State: Can diagnosis, escalate, or resolve */}
          {ticket.status === 'In Progress' && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsPendingModalOpen(true)}
                className="text-amber-800 border-amber-300 hover:bg-amber-50"
              >
                <span>Escalate / Mark as Pending</span>
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => {
                  setIsEscalationCompleted(false);
                  setIsResolutionModalOpen(true);
                }}
                className="bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Submit Resolution</span>
              </Button>
            </>
          )}

          {/* Escalated / Pending State: Follow escalation before resolution */}
          {ticket.status === 'Pending' && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSending}
                onClick={handleStartWorking}
                className="text-blue-700 border-blue-200 hover:bg-blue-50"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Resume Work (In Progress)</span>
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => {
                  setIsEscalationCompleted(false);
                  setIsResolutionModalOpen(true);
                }}
                className="bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Submit Resolution</span>
              </Button>
            </>
          )}

          {/* Reopened State: Processable again, returns to In Progress */}
          {ticket.status === 'Reopened' && (
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={isSending}
              onClick={handleStartWorking}
              className="bg-[#ed1c24] hover:bg-[#c1121f] text-white flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Process Reopened Ticket</span>
            </Button>
          )}

          {/* L1 -> L2 Escalation & L2 -> L1 Return Actions */}
          {techLevel === 'L1' &&
            (ticket.support_level || 'L1') === 'L1' &&
            ['New', 'In Progress', 'Pending', 'Reopened'].includes(ticket.status) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  setEscalateL2Reason('');
                  setSelectedL2TechId('');
                  setIsEscalateL2ModalOpen(true);
                  const { data } = await fetchAvailableL2Technicians();
                  setL2Technicians(data || []);
                }}
                className="text-purple-700 border-purple-300 hover:bg-purple-50 flex items-center gap-1"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>Escalate to Level 2</span>
              </Button>
            )}

          {techLevel === 'L2' &&
            ticket.support_level === 'L2' &&
            ['New', 'In Progress', 'Pending', 'Reopened'].includes(ticket.status) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setReturnL1Reason('');
                  setIsReturnL1ModalOpen(true);
                }}
                className="text-sky-700 border-sky-300 hover:bg-sky-50 flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Return to Level 1</span>
              </Button>
            )}

          {/* Pending Resolution State: Process button is DISABLED awaiting End-User confirmation */}
          {ticket.status === 'Pending Resolution' && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={true}
              title="Processing is paused while awaiting End User confirmation."
              className="bg-gray-100 text-gray-400 border border-gray-200 cursor-not-allowed opacity-60 flex items-center gap-1.5"
            >
              <Lock className="w-3.5 h-3.5" />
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
              className="bg-gray-100 text-gray-400 border border-gray-200 cursor-not-allowed opacity-60 flex items-center gap-1.5"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Process Ticket</span>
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
              <Lock className="w-3.5 h-3.5" />
              <span>Process Ticket</span>
            </Button>
          )}
        </div>
      </div>

      {/* Status Notice: Pending Resolution State */}
      {ticket.status === 'Pending Resolution' && (
        <div className="p-4 rounded-[8px] bg-purple-50/90 border border-purple-200 flex items-start gap-3 text-xs text-purple-950">
          <Clock className="w-5 h-5 text-purple-600 shrink-0 mt-0.5" />
          <div className="space-y-1.5">
            <p className="font-bold text-purple-950">Resolution Pending End-User Confirmation</p>
            <p className="text-purple-800 leading-relaxed">
              Submitted on <strong>{formatDate(ticket.resolved_at || ticket.updated_at)}</strong>. Waiting for End-User confirmation to finalize this ticket.
            </p>
            {(() => {
              const latestResMsg = [...messages]
                .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
                .find((m) => String(m.body || '').trim().startsWith('Resolution Summary:'));
              if (!latestResMsg) return null;
              return (
                <p className="p-2.5 rounded-[6px] bg-white/80 border border-purple-200 text-purple-950 whitespace-pre-wrap">
                  {latestResMsg.body}
                </p>
              );
            })()}
          </div>
        </div>
      )}

      {/* Status Notice: Resolved State */}
      {(ticket.status === 'Resolved' || ticket.status === 'Closed') && (
        <div className="p-4 rounded-[8px] bg-emerald-50/90 border border-emerald-200 flex items-start gap-3 text-xs text-emerald-950">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-emerald-900">Ticket Confirmed & Resolved</p>
            <p className="mt-0.5 leading-relaxed text-emerald-800">
              The End-User confirmed resolution and the ticket is officially Resolved.
            </p>
          </div>
        </div>
      )}

      {/* Main Grid: Technical Workspace Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column (2 Cols): Problem Description, Discussion & Work Notes, Attachments */}
        <div className="lg:col-span-2 space-y-6">
          {/* Problem Description Card */}
          <Card className="p-5 bg-white border border-gray-200 rounded-[8px] shadow-xs space-y-2">
            <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider">
              Problem Description
            </h3>
            <p className="text-xs text-gray-800 leading-relaxed whitespace-pre-wrap">
              {ticket.description}
            </p>
          </Card>

          {/* Dedicated Attachments Section */}
          <TicketAttachmentsSection ticketId={ticketId} />

          {/* Discussion & Work Notes Stream Card */}
          <Card className="p-5 bg-white border border-gray-200 rounded-[8px] shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-gray-900">Technical Communication Stream</h3>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  Public replies sent to employee and private internal technician work notes
                </p>
              </div>

              {/* Filter Tabs */}
              <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => setActiveTab('all')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-all ${
                    activeTab === 'all'
                      ? 'bg-white text-gray-900 shadow-xs'
                      : 'text-gray-500 hover:text-gray-800'
                  }`}
                >
                  All ({messages.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('public')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-all ${
                    activeTab === 'public'
                      ? 'bg-white text-gray-900 shadow-xs'
                      : 'text-gray-500 hover:text-gray-800'
                  }`}
                >
                  Public ({messages.filter((m) => !m.is_internal).length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('internal')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-all ${
                    activeTab === 'internal'
                      ? 'bg-white text-amber-900 shadow-xs'
                      : 'text-gray-500 hover:text-gray-800'
                  }`}
                >
                  Work Notes ({messages.filter((m) => m.is_internal).length})
                </button>
              </div>
            </div>

            {/* Message Stream */}
            <div className="space-y-3 max-h-[500px] overflow-y-auto pr-1">
              {displayedMessages.length === 0 ? (
                <div className="py-8 text-center text-gray-400 text-xs">
                  No messages in this view yet.
                </div>
              ) : (
                displayedMessages.map((m) => (
                  <div
                    key={m.id}
                    className={`p-3.5 rounded-[8px] border text-xs space-y-1.5 transition-colors ${
                      m.is_internal
                        ? 'bg-amber-50/70 border-amber-200'
                        : 'bg-white border-gray-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-gray-900">{m.author_name}</span>
                        <span className="text-[10px] uppercase font-semibold text-gray-400">
                          • {m.author_role}
                        </span>
                        {m.is_internal ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full border border-amber-200">
                            <Lock className="w-2.5 h-2.5" />
                            <span>Internal Work Note</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200">
                            <span>Public Reply</span>
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-gray-400 shrink-0">
                        {formatDate(m.created_at)}
                      </span>
                    </div>

                    <p className="text-gray-800 whitespace-pre-wrap leading-relaxed">
                      {m.body}
                    </p>
                  </div>
                ))
              )}
            </div>

            {/* Message & Work Note Composer (Disabled if Resolved) */}
            {!isResolved ? (
              <form onSubmit={handlePostMessage} className="border-t border-gray-100 pt-4 space-y-3">
                {/* Mode Selector */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setComposerMode('public')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                        composerMode === 'public'
                          ? 'bg-gray-900 text-white shadow-xs'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                      }`}
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Public Reply</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setComposerMode('internal')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                        composerMode === 'internal'
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                      }`}
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Private Internal Work Note</span>
                    </button>
                  </div>

                  <span className="text-[11px] text-gray-400 hidden sm:inline">
                    {composerMode === 'internal'
                      ? 'Invisible to employee'
                      : 'Sent to employee'}
                  </span>
                </div>

                {/* Mode Explanation Notice */}
                {composerMode === 'internal' ? (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] flex items-center gap-2">
                    <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    <span>
                      <strong>Internal Note Mode:</strong> Notes are private to internal IT personnel and never visible to the End-User.
                    </span>
                  </div>
                ) : (
                  <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 text-[11px] flex items-center gap-2">
                    <Send className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                    <span>
                      <strong>Public Reply Mode:</strong> Your message will be visible to the requester in their ticket portal.
                    </span>
                  </div>
                )}

                <textarea
                  rows={3}
                  placeholder={
                    composerMode === 'internal'
                      ? 'Record internal troubleshooting steps, error codes, command outputs, or handoff details...'
                      : 'Write a public response to the employee (request additional information, provide updates)...'
                  }
                  value={composerText}
                  onChange={(e) => setComposerText(e.target.value)}
                  className={`w-full p-3 border rounded-[8px] text-xs focus:outline-none focus:border-[#ed1c24] focus:ring-1 focus:ring-[#ed1c24] transition-colors ${
                    composerMode === 'internal'
                      ? 'bg-amber-50/30 border-amber-300'
                      : 'bg-white border-gray-300'
                  }`}
                />

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handleFileUpload}
                      className="hidden"
                      id="workspace-file-upload"
                    />
                    <label
                      htmlFor="workspace-file-upload"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-gray-600 bg-gray-50 hover:bg-gray-100 border border-gray-200 cursor-pointer transition-colors"
                      title="Upload screenshot or diagnostic log"
                    >
                      <Paperclip className="w-3.5 h-3.5 text-gray-500" />
                      <span>{isUploadingFile ? 'Uploading...' : 'Attach File'}</span>
                    </label>
                  </div>

                  <Button
                    type="submit"
                    size="sm"
                    disabled={isSending || !composerText.trim()}
                    className={
                      composerMode === 'internal'
                        ? 'bg-amber-600 hover:bg-amber-700 text-white'
                        : 'bg-[#ed1c24] hover:bg-[#c1121f] text-white'
                    }
                    icon={composerMode === 'internal' ? Lock : Send}
                  >
                    {isSending
                      ? 'Posting...'
                      : composerMode === 'internal'
                      ? 'Save Internal Work Note'
                      : 'Send Public Reply'}
                  </Button>
                </div>

                {uploadFeedback && (
                  <p
                    className={`text-[11px] ${
                      uploadFeedback.type === 'error' ? 'text-red-600' : 'text-emerald-600'
                    }`}
                  >
                    {uploadFeedback.message}
                  </p>
                )}
              </form>
            ) : (
              <div className="p-3 bg-gray-50 rounded-lg text-xs text-gray-500 text-center">
                This ticket is {ticket.status.toLowerCase()}. Further replies and notes are disabled.
              </div>
            )}
          </Card>
        </div>

        {/* Right Column (1 Col): Requester Information & Ticket Metadata */}
        <div className="space-y-6">
          {/* Requester Info Card */}
          <Card className="p-5 bg-white border border-gray-200 rounded-[8px] shadow-xs space-y-3.5 text-xs">
            <h3 className="font-bold text-gray-900 border-b border-gray-100 pb-2 flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-gray-400" />
              <span>Requester Information</span>
            </h3>

            <div className="space-y-2.5">
              <div>
                <span className="text-gray-400 block text-[11px]">Employee Name:</span>
                <span className="font-semibold text-gray-900 text-sm">{requesterName}</span>
              </div>

              <div>
                <span className="text-gray-400 block text-[11px]">Company Email:</span>
                <span className="font-mono text-gray-800">{ticket.requester_email}</span>
              </div>

              {ticket.requester?.employee_id && (
                <div>
                  <span className="text-gray-400 block text-[11px]">Employee ID:</span>
                  <span className="font-mono font-bold text-gray-800 bg-gray-100 px-2 py-0.5 rounded">
                    {ticket.requester.employee_id}
                  </span>
                </div>
              )}

              <div className="flex justify-between pt-1 border-t border-gray-100">
                <span className="text-gray-400">Department:</span>
                <span className="font-semibold text-gray-800">{requesterDept}</span>
              </div>

              <div className="flex justify-between">
                <span className="text-gray-400">Company:</span>
                <span className="font-semibold text-gray-800">{requesterCompany}</span>
              </div>
            </div>
          </Card>

          {/* Ticket Metadata Card (Read-only for Technician) */}
          <Card className="p-5 bg-white border border-gray-200 rounded-[8px] shadow-xs space-y-3 text-xs">
            <h3 className="font-bold text-gray-900 border-b border-gray-100 pb-2">
              Ticket Metadata
            </h3>

            <div className="space-y-2.5">
              <div className="flex justify-between">
                <span className="text-gray-400">Category:</span>
                <span className="font-semibold text-gray-800">
                  {ticket.ticket_categories?.name || 'General'}
                </span>
              </div>

              <div className="flex justify-between">
                <span className="text-gray-400">Subcategory:</span>
                <span className="font-semibold text-gray-800">
                  {ticket.ticket_subcategories?.name || 'Standard'}
                </span>
              </div>

              <div className="flex justify-between items-center">
                <span className="text-gray-400">Ticket Type:</span>
                <TicketTypeBadge type={ticket.ticket_type} ticketNumber={ticket.ticket_number} />
              </div>

              <div className="flex justify-between items-center">
                <span className="text-gray-400">Support Level:</span>
                <SupportLevelBadge level={ticket.support_level || 'L1'} />
              </div>

              {ticket.escalation_reason && (
                <div className="p-2 rounded bg-purple-50 border border-purple-200 text-[11px] text-purple-900">
                  <span className="font-semibold block">L2 Escalation Reason:</span>
                  <span>{ticket.escalation_reason}</span>
                </div>
              )}

              <div className="flex justify-between items-center">
                <span className="text-gray-400">Priority:</span>
                {/* Technician CANNOT modify priority — strictly read-only badge */}
                <PriorityBadge priority={ticket.priority} />
              </div>

              <div className="flex justify-between items-center">
                <span className="text-gray-400">Status:</span>
                <StatusBadge status={ticket.status} />
              </div>

              <div className="flex justify-between pt-1 border-t border-gray-100">
                <span className="text-gray-400">Assigned Technician:</span>
                <span className="font-semibold text-gray-900">
                  {profile?.fullName || profile?.name || 'You'}
                </span>
              </div>

              <div className="flex justify-between">
                <span className="text-gray-400">Date Submitted:</span>
                <span className="text-gray-600">{formatDate(ticket.created_at)}</span>
              </div>

              <div className="flex justify-between">
                <span className="text-gray-400">Last Updated:</span>
                <span className="text-gray-600">{formatDate(ticket.updated_at)}</span>
              </div>

              {ticket.resolved_at && (
                <div className="flex justify-between">
                  <span className="text-gray-400">Resolved Date:</span>
                  <span className="text-gray-600">{formatDate(ticket.resolved_at)}</span>
                </div>
              )}
            </div>
          </Card>

          {/* Activity Trail Card */}
          <Card className="p-5 bg-white border border-gray-200 rounded-[8px] shadow-xs space-y-3 text-xs">
            <h3 className="font-bold text-gray-900 border-b border-gray-100 pb-2">
              Recent Ticket Activity
            </h3>

            {activities.length === 0 ? (
              <p className="text-xs text-gray-400 py-3 text-center">No activity recorded yet.</p>
            ) : (
              <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
                {activities.slice(0, 8).map((act) => (
                  <div key={act.id} className="border-l-2 border-gray-200 pl-2.5 space-y-0.5">
                    <p className="font-medium text-gray-800 text-[11px]">
                      {act.description || `${act.activity_type}: ${act.new_value || ''}`}
                    </p>
                    <p className="text-[10px] text-gray-400">{formatDate(act.created_at)}</p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* RESOLUTION MODAL */}
      <Modal
        isOpen={isResolutionModalOpen}
        onClose={() => setIsResolutionModalOpen(false)}
        title="Submit Ticket Resolution"
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSubmitResolution} className="space-y-4 text-xs">
          {resolutionError && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-lg">
              {resolutionError}
            </div>
          )}

          {ticket?.status === 'Pending' && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-[8px] text-amber-900 space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-amber-950">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Escalation Work Verification</span>
              </div>
              <p className="text-[11px] text-amber-800 leading-relaxed">
                Per approved lifecycle workflow, escalated tickets must not be prematurely marked Resolved. Confirm that the required escalation work by Vendor, Approver, or Management has been completed.
              </p>
              <label className="flex items-center gap-2 pt-1 font-semibold text-gray-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isEscalationCompleted}
                  onChange={(e) => setIsEscalationCompleted(e.target.checked)}
                  className="rounded text-red-600 focus:ring-red-500"
                />
                <span className="text-xs">I verify that the required escalation work has been completed.</span>
              </label>
            </div>
          )}

          {!pendingResolutionMessageId && (
            <>
              <div className="space-y-1.5">
                <label className="font-bold text-gray-900 block">
                  Resolution Summary (Required, Visible to End-User) *
                </label>
                <textarea
                  rows={4}
                  required
                  placeholder="Explain the technical resolution clearly to the requester..."
                  value={resolutionSummary}
                  onChange={(e) => setResolutionSummary(e.target.value)}
                  className="w-full p-2.5 border border-gray-300 rounded-lg text-xs focus:outline-none focus:border-[#ed1c24] focus:ring-1 focus:ring-[#ed1c24]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="font-bold text-gray-700 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-amber-600" />
                  <span>Internal Technical Findings (Optional, Private Note)</span>
                </label>
                <textarea
                  rows={3}
                  placeholder="Record internal troubleshooting commands, root cause analysis, or config details (hidden from employee)..."
                  value={resolutionInternalNotes}
                  onChange={(e) => setResolutionInternalNotes(e.target.value)}
                  className="w-full p-2.5 border border-amber-300 bg-amber-50/30 rounded-lg text-xs focus:outline-none focus:border-[#ed1c24] focus:ring-1 focus:ring-[#ed1c24]"
                />
              </div>
            </>
          )}

          <div className="space-y-1.5">
            <label className="font-bold text-gray-700 block">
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
                disabled={isSubmittingResolution}
                onClick={() => resolutionFileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-gray-300 bg-white text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer disabled:opacity-50"
              >
                <Paperclip className="w-3.5 h-3.5 text-gray-500" />
                <span>{resolutionFiles.length > 0 ? 'Add more evidence' : 'Attach evidence'}</span>
              </button>
              <span className="text-[11px] text-gray-400">
                Max {ATTACHMENT_CONFIG.maxFileSizeLabel}
              </span>
            </div>
            {resolutionFiles.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {resolutionFiles.map((file, idx) => (
                  <div
                    key={`${file.name}-${file.size}-${file.lastModified}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-gray-50 border border-gray-200 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Paperclip className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                      <span className="font-medium text-gray-800 truncate">{file.name}</span>
                      <span className="text-gray-500 text-[11px] tabular-nums shrink-0">
                        {formatAttachmentSize(file.size)}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={isSubmittingResolution}
                      onClick={() => setResolutionFiles((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`Remove ${file.name}`}
                      className="p-1 text-gray-400 hover:text-red-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setIsResolutionModalOpen(false);
                setPendingResolutionMessageId(null);
                setResolutionError('');
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={isSubmittingResolution || (!pendingResolutionMessageId && (!resolutionSummary.trim() || (ticket?.status === 'Pending' && !isEscalationCompleted)))}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {isSubmittingResolution
                ? 'Submitting...'
                : pendingResolutionMessageId
                ? 'Retry Evidence Upload'
                : 'Submit for Confirmation'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ESCALATE / MARK AS PENDING MODAL */}
      <Modal
        isOpen={isPendingModalOpen}
        onClose={() => setIsPendingModalOpen(false)}
        title="Escalate / Mark Ticket as Pending"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSubmitPending} className="space-y-4 text-xs">
          <p className="text-gray-500">
            Per the approved ticket lifecycle flowchart, tickets that cannot be immediately resolved by IT can be escalated to a Vendor, Approver, or Management before completing resolution.
          </p>

          <div className="space-y-1.5">
            <label className="font-bold text-gray-900 block">Pending / Escalation Reason *</label>
            <select
              value={pendingReason}
              onChange={(e) => setPendingReason(e.target.value)}
              className="w-full p-2 border border-gray-300 rounded-lg text-xs bg-white text-gray-800 focus:outline-none focus:border-[#ed1c24] focus:ring-1 focus:ring-[#ed1c24]"
            >
              <option value="Awaiting Vendor / Third-Party Support">Vendor Escalation (Awaiting Vendor / Third-Party Support)</option>
              <option value="Awaiting Administrative Approval">Approver Escalation (Awaiting Administrative Approval)</option>
              <option value="Awaiting Management Escalation">Management Escalation (Awaiting Management Review)</option>
              <option value="Awaiting Employee Information">Awaiting Employee Information</option>
              <option value="Awaiting Hardware or Replacement Parts">Awaiting Hardware / Replacement Parts</option>
              <option value="Scheduled Maintenance Window">Scheduled Maintenance Window</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="font-bold text-gray-700 block">Additional Notes</label>
            <textarea
              rows={3}
              placeholder="Specify what is needed before work can resume..."
              value={pendingNotes}
              onChange={(e) => setPendingNotes(e.target.value)}
              className="w-full p-2.5 border border-gray-300 rounded-lg text-xs focus:outline-none focus:border-[#ed1c24] focus:ring-1 focus:ring-[#ed1c24]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsPendingModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={isSubmittingPending}
              className="bg-amber-600 hover:bg-amber-700 text-white"
            >
              {isSubmittingPending ? 'Updating...' : 'Set Status to Pending'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Escalate to Level 2 Modal */}
      <Modal
        isOpen={isEscalateL2ModalOpen}
        onClose={() => !isEscalatingL2 && setIsEscalateL2ModalOpen(false)}
        title="Escalate Ticket to Level 2 (L2)"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!escalateL2Reason.trim() || isEscalatingL2) return;
            setIsEscalatingL2(true);
            try {
              const res = await escalateTicketToL2({
                ticketId: ticket.id,
                reason: escalateL2Reason.trim(),
                targetL2Id: selectedL2TechId || null,
              });
              if (!res.success) {
                toast.error(res.error || 'Failed to escalate ticket to Level 2.');
              } else {
                toast.success('Ticket escalated to Level 2 support.');
                setIsEscalateL2ModalOpen(false);
                await loadWorkspace({ silent: true });
              }
            } finally {
              setIsEscalatingL2(false);
            }
          }}
          className="space-y-4 text-xs"
        >
          <div className="p-3 rounded-[6px] bg-purple-50 border border-purple-200 text-purple-900">
            Escalating transfers handling to Level 2 (L2). Leave the L2 technician blank to place it in the shared L2 Queue, or select a specific L2 specialist.
          </div>
          <div className="space-y-1.5">
            <label className="font-bold text-gray-700 block">Target L2 Technician (Optional)</label>
            <select
              value={selectedL2TechId}
              onChange={(e) => setSelectedL2TechId(e.target.value)}
              className="w-full p-2 border border-gray-300 rounded-lg text-xs bg-white focus:outline-none focus:border-[#ed1c24]"
            >
              <option value="">Shared L2 Queue (Unassigned)</option>
              {l2Technicians.map((tech) => (
                <option key={tech.id} value={tech.id}>
                  {`${tech.first_name || ''} ${tech.last_name || ''}`.trim() || tech.email}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="font-bold text-gray-700 block">
              Escalation Reason <span className="text-[#ed1c24]">*</span>
            </label>
            <textarea
              rows={3}
              required
              placeholder="Explain findings so far and why Level 2 intervention is needed..."
              value={escalateL2Reason}
              onChange={(e) => setEscalateL2Reason(e.target.value)}
              className="w-full p-2.5 border border-gray-300 rounded-lg text-xs focus:outline-none focus:border-[#ed1c24]"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
            <Button type="button" variant="outline" size="sm" onClick={() => setIsEscalateL2ModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={isEscalatingL2 || !escalateL2Reason.trim()}
              className="bg-[#7c3aed] hover:bg-[#6d28d9] text-white"
            >
              {isEscalatingL2 ? 'Escalating...' : 'Confirm Escalation to L2'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Return to Level 1 Modal */}
      <Modal
        isOpen={isReturnL1ModalOpen}
        onClose={() => !isReturningL1 && setIsReturnL1ModalOpen(false)}
        title="Return Ticket to Level 1 (L1)"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!returnL1Reason.trim() || isReturningL1) return;
            setIsReturningL1(true);
            try {
              const res = await returnTicketToL1({
                ticketId: ticket.id,
                reason: returnL1Reason.trim(),
              });
              if (!res.success) {
                toast.error(res.error || 'Failed to return ticket to Level 1.');
              } else {
                toast.success('Ticket returned to Level 1 support.');
                setIsReturnL1ModalOpen(false);
                await loadWorkspace({ silent: true });
              }
            } finally {
              setIsReturningL1(false);
            }
          }}
          className="space-y-4 text-xs"
        >
          <div className="p-3 rounded-[6px] bg-sky-50 border border-sky-200 text-sky-900">
            Provide clear instructions or L2 diagnostic notes for Level 1 follow-up.
          </div>
          <div className="space-y-1.5">
            <label className="font-bold text-gray-700 block">
              Return Reason / Guidance <span className="text-[#ed1c24]">*</span>
            </label>
            <textarea
              rows={3}
              required
              placeholder="Explain why this ticket is being returned to L1..."
              value={returnL1Reason}
              onChange={(e) => setReturnL1Reason(e.target.value)}
              className="w-full p-2.5 border border-gray-300 rounded-lg text-xs focus:outline-none focus:border-[#ed1c24]"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
            <Button type="button" variant="outline" size="sm" onClick={() => setIsReturnL1ModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={isReturningL1 || !returnL1Reason.trim()}
              className="bg-sky-600 hover:bg-sky-700 text-white"
            >
              {isReturningL1 ? 'Returning...' : 'Return to Level 1'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

