import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  AlertCircle,
  FileText,
  MessageSquare,
  Send,
  History,
  CheckCircle2,
  RotateCcw,
  Clock,
  ShieldCheck,
  Paperclip,
  X,
  UserCheck,
  RefreshCw,
} from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import EmptyState from '../../components/ui/EmptyState';
import StatusBadge from '../../components/ui/StatusBadge';
import PriorityBadge from '../../components/ui/PriorityBadge';
import TicketTypeBadge from '../../components/ui/TicketTypeBadge';
import SupportLevelBadge from '../../components/ui/SupportLevelBadge';
import { resolveTicketType } from '../../data/categories';
import Modal from '../../components/ui/Modal';
import Textarea from '../../components/ui/Textarea';
import FormField from '../../components/ui/FormField';
import TicketProgressIndicator from '../../components/tickets/TicketProgressIndicator';
import { useHelpdesk } from '../../context/useHelpdesk';
import { useToast } from '../../context/useToast';
import {
  confirmTicketResolution,
  rejectTicketResolution,
  reopenTicket as reopenTicketService,
  sendPublicMessage,
  fetchEndUserTicketById,
  normalizeDatabaseTicket,
  fetchTicketAttachments,
} from '../../services/ticketService';
import { subscribeToTicketStream, isUuid } from '../../services/realtimeService';
import TicketAttachmentsSection from '../../components/tickets/TicketAttachmentsSection';
import NoteAttachmentsList from '../../components/tickets/NoteAttachmentsList';

export default function TicketDetails() {
  const { ticketId, id } = useParams();
  const currentTicketId = ticketId || id;
  const {
    tickets,
    addTicketReply,
    resolveTicket,
    reopenTicket,
    returnTicketForReview,
    refreshUserTickets,
    userProfile,
  } = useHelpdesk();
  const { toast } = useToast();

  const [liveTicket, setLiveTicket] = useState(null);
  const [ticketAttachments, setTicketAttachments] = useState([]);
  const [isLoadingTicket, setIsLoadingTicket] = useState(true);

  const loadLiveTicket = useCallback(
    async ({ silent = false } = {}) => {
      if (!currentTicketId) {
        if (!silent) setIsLoadingTicket(false);
        return;
      }
      if (!silent) setIsLoadingTicket(true);
      try {
        const [{ data }, attRes] = await Promise.all([
          fetchEndUserTicketById(currentTicketId, {
            callerId: userProfile?.id || null,
          }),
          fetchTicketAttachments(currentTicketId),
        ]);
        if (data) {
          setLiveTicket(normalizeDatabaseTicket(data));
        }
        setTicketAttachments(attRes?.attachments || []);
      } finally {
        if (!silent) setIsLoadingTicket(false);
      }
    },
    [currentTicketId, userProfile?.id]
  );

  useEffect(() => {
    loadLiveTicket();
  }, [loadLiveTicket]);

  const contextTicket = tickets.find(
    (t) =>
      t.id === currentTicketId ||
      t.uuid === currentTicketId ||
      t.ticket_number === currentTicketId
  );

  // Live updates are keyed by the ticket PRIMARY KEY (uuid). The route may carry a ticket NUMBER
  // (e.g. /my-tickets/TKT-000014); subscribing with that value is rejected by Realtime, so resolve the uuid first.
  const realtimeTicketUuid = isUuid(currentTicketId)
    ? currentTicketId
    : liveTicket?.uuid || contextTicket?.uuid || null;

  useEffect(() => {
    if (!realtimeTicketUuid) return undefined;
    const unsubscribe = subscribeToTicketStream(realtimeTicketUuid, () => {
      loadLiveTicket({ silent: true });
    });
    return () => unsubscribe();
  }, [loadLiveTicket, realtimeTicketUuid]);

  // Prefer live Supabase record (has latest resolved_at, assignee, resolutionSummary), fall back to context
  const ticket = liveTicket || contextTicket;

  // Modal states
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [isReopenModalOpen, setIsReopenModalOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [reopenError, setReopenError] = useState(null);

  // Reply message state
  const [replyMessage, setReplyMessage] = useState('');
  const [replyFile, setReplyFile] = useState(null);
  const [replyError, setReplyError] = useState(null);
  const [isReplying, setIsReplying] = useState(false);
  const fileInputRef = useRef(null);

  const [isActionProcessing, setIsActionProcessing] = useState(false);

  // Format date helper
  const formatDate = (dateStr) => {
    if (!dateStr) return 'Not available';
    try {
      const d = new Date(dateStr);
      return d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return dateStr;
    }
  };

  // 1. Loading / Missing / Nonexistent Ticket State
  if (!ticket && isLoadingTicket) {
    return (
      <div className="py-20 text-center text-xs text-gray-500 flex items-center justify-center gap-2">
        <RefreshCw className="w-4 h-4 animate-spin text-[#ed1c24]" aria-hidden="true" />
        <span>Loading ticket details...</span>
      </div>
    );
  }

  if (!ticket) {
    return (
      <div className="space-y-6 max-w-4xl mx-auto">
        <Card>
          <EmptyState
            icon={AlertCircle}
            title="Ticket unavailable"
            description="This ticket could not be found in the currently available data. It may not exist or has not yet been registered."
            action={
              <Link to="/my-tickets">
                <Button variant="secondary" icon={ArrowLeft}>
                  Back to My Tickets
                </Button>
              </Link>
            }
          />
        </Card>
      </div>
    );
  }

  // Action Handlers
  const handleConfirmResolution = async () => {
    if (isActionProcessing) return;
    setIsActionProcessing(true);
    try {
      await confirmTicketResolution(ticket.uuid || ticket.id, {
        callerId: userProfile?.id,
        callerRole: 'end_user',
      });
      resolveTicket(ticket.id);
      setLiveTicket((prev) =>
        prev ? { ...prev, status: 'Resolved', confirmed_at: new Date().toISOString() } : prev
      );
      if (typeof refreshUserTickets === 'function') {
        await refreshUserTickets();
      }
      await loadLiveTicket();
      setIsConfirmModalOpen(false);
      toast.success('Ticket successfully marked as Resolved.', 3500);
    } catch (err) {
      toast.error(err.message || 'Failed to confirm resolution.', 4000);
    } finally {
      setIsActionProcessing(false);
    }
  };

  const handleReopenSubmit = async (e) => {
    e.preventDefault();
    if (!reopenReason.trim()) {
      setReopenError('Please provide a reason explaining why the issue is not resolved.');
      return;
    }
    if (isActionProcessing) return;
    setReopenError(null);
    setIsActionProcessing(true);
    try {
      const actorOpts = {
        callerId: userProfile?.id,
        callerRole: 'end_user',
        actorName: userProfile?.fullName || userProfile?.name || 'Requester',
      };

      const res = await rejectTicketResolution(
        ticket.uuid || ticket.id,
        reopenReason,
        actorOpts
      );
      if (typeof returnTicketForReview === 'function') {
        returnTicketForReview(ticket.id, reopenReason);
      }
      setLiveTicket((prev) =>
        prev
          ? {
              ...prev,
              status: 'Reopened',
              assigned_to: null,
              return_reason: reopenReason,
              confirmed_at: null,
            }
          : prev
      );
      if (typeof refreshUserTickets === 'function') {
        await refreshUserTickets();
      }
      await loadLiveTicket({ silent: true });
      setIsReopenModalOpen(false);
      setReopenReason('');
      toast.info(
        res.message ||
          'Ticket reopened and returned to Administration for review and reassignment.',
        4000
      );
    } catch (err) {
      setReopenError(err.message);
    } finally {
      setIsActionProcessing(false);
    }
  };

  const handleSendReply = async (e) => {
    e.preventDefault();
    const effectiveMessage = replyMessage.trim() || (replyFile ? '[Attachment uploaded]' : '');
    if (!effectiveMessage) {
      setReplyError('Please enter a message or attach a file before sending.');
      return;
    }
    if (isReplying) return;
    setReplyError(null);
    setIsReplying(true);
    try {
      const res = await sendPublicMessage(ticket.uuid || ticket.id, effectiveMessage, {
        file: replyFile,
      });
      addTicketReply(ticket.id, effectiveMessage);
      await loadLiveTicket();
      toast.success(res.message || 'Reply posted successfully.', 3500);
      setReplyMessage('');
      setReplyFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      setReplyError(err.message);
      toast.error(err.message || 'Failed to send message.', 4000);
    } finally {
      setIsReplying(false);
    }
  };

  const canConfirmResolution = ticket.status === 'Pending Resolution' || (ticket.status === 'Resolved' && !ticket.confirmed_at);
  const canReopen = ticket.status === 'Pending Resolution' || ticket.status === 'Resolved' || ticket.status === 'Closed';

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Contextual Return Link */}
      <div className="flex items-center justify-between">
        <Link
          to="/my-tickets"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-gray-900 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to My Tickets
        </Link>
      </div>

      {/* Ticket Header Card */}
      <div className="bg-white border border-gray-200 rounded-[8px] p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold text-gray-700 bg-gray-100 px-2.5 py-1 rounded-md border border-gray-200">
                {ticket.id}
              </span>
              <TicketTypeBadge
                type={ticket.ticketType || ticket.ticket_type}
                ticketNumber={ticket.ticket_number || ticket.id}
              />
              <SupportLevelBadge level={ticket.supportLevel || ticket.support_level || 'L1'} />
              <StatusBadge status={ticket.status} />
              <PriorityBadge priority={ticket.priority} />
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight">
              {resolveTicketType(ticket.ticketType || ticket.ticket_type, ticket.ticket_number || ticket.id) || 'Unclassified'}
            </h2>
          </div>

          {/* Contextual Action Controls based on State */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {canConfirmResolution && (
              <Button
                variant="primary"
                size="sm"
                icon={CheckCircle2}
                onClick={() => setIsConfirmModalOpen(true)}
                aria-label="Confirm Resolved"
              >
                Confirm Resolved
              </Button>
            )}

            {canReopen && (
              <Button
                variant="secondary"
                size="sm"
                icon={RotateCcw}
                onClick={() => setIsReopenModalOpen(true)}
              >
                Reopen Ticket
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Ticket Lifecycle Progress Section */}
      <TicketProgressIndicator status={ticket.status} />

      {/* Prominent Resolution Confirmation Banner when Pending Resolution */}
      {canConfirmResolution && (
        <section
          aria-labelledby="resolution-confirmation-heading"
          className="bg-white border-2 border-purple-200 rounded-[8px] p-5 shadow-xs space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-[8px] bg-purple-50 text-purple-700 border border-purple-200 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3
                    id="resolution-confirmation-heading"
                    className="text-base font-bold text-gray-900"
                  >
                    Resolution Pending Your Confirmation
                  </h3>
                  <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-[4px] bg-gray-100 text-gray-800 border border-gray-200">
                    {ticket.ticket_number || ticket.id}
                  </span>
                </div>
                <p className="text-xs text-gray-600 mt-1">
                  IT Support has submitted a resolution for your ticket. Please review the details below and confirm if your issue is resolved, or reject and reopen the ticket for further troubleshooting.
                </p>
              </div>
            </div>
          </div>

          <div className="p-4 rounded-[6px] bg-gray-50 border border-gray-200 space-y-3">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 block mb-1">
                Resolution Summary from IT Support
              </span>
              <p className="text-sm text-gray-900 whitespace-pre-wrap leading-relaxed">
                {ticket.resolutionSummary ||
                  'IT Support has completed troubleshooting and marked this ticket as Pending Resolution.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-gray-200/80 text-xs">
              <div className="flex items-center gap-2 text-gray-600">
                <UserCheck className="w-3.5 h-3.5 text-gray-400 shrink-0" aria-hidden="true" />
                <span>Technician:</span>
                <span className="font-semibold text-gray-900">
                  {ticket.technicianName || 'IT Support Technician'}
                </span>
              </div>
              <div className="flex items-center gap-2 text-gray-600">
                <Clock className="w-3.5 h-3.5 text-gray-400 shrink-0" aria-hidden="true" />
                <span>Submitted:</span>
                <span className="font-semibold text-gray-900 tabular-nums">
                  {formatDate(ticket.resolvedAt || ticket.updatedAt)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <Button
              type="button"
              variant="primary"
              size="sm"
              icon={CheckCircle2}
              onClick={() => setIsConfirmModalOpen(true)}
              aria-label="Confirm Resolved"
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              Confirm Resolution
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              icon={RotateCcw}
              onClick={() => setIsReopenModalOpen(true)}
              className="text-amber-800 border-amber-300 hover:bg-amber-50"
            >
              Reject Resolution / Reopen Ticket
            </Button>
          </div>
        </section>
      )}

      {/* Main Details Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column (2 Cols): Description, Attachments, Resolution, Public Conversation */}
        <div className="lg:col-span-2 space-y-6">
          {/* Issue Description Card */}
          <Card title="Issue Description">
            <div className="text-sm text-gray-700 leading-relaxed whitespace-pre-wrap">
              {ticket.description}
            </div>
          </Card>

          {/* Resolution Information (Displayed if available or status indicates resolution) */}
          {(ticket.status === 'Pending Resolution' || ticket.status === 'Resolved' || ticket.status === 'Closed') && (
            <Card title="Resolution Summary">
              <div className="space-y-3 text-sm">
                <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-[8px]">
                  <div className="flex items-center gap-2 text-emerald-800 font-semibold mb-1">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    Resolved Status Information
                  </div>
                  <p className="text-xs text-emerald-900 leading-relaxed">
                    {ticket.resolutionSummary ||
                      'This ticket has been marked as resolved by technical support personnel. Please review the results and confirm resolution or reopen if needed.'}
                  </p>
                  {(() => {
                    const rawMsgs = ticket.conversation || ticket.messages || [];
                    const latestResMsg = [...rawMsgs]
                      .reverse()
                      .find(
                        (m) =>
                          !m.isInternal &&
                          !m.internal &&
                          typeof (m.text || m.content || m.body || '') === 'string' &&
                          (m.text || m.content || m.body || '').startsWith('Resolution Summary:')
                      );
                    const resAtts = latestResMsg?.id
                      ? ticketAttachments.filter((a) => a.message_id === latestResMsg.id)
                      : [];
                    return resAtts.length > 0 ? <NoteAttachmentsList attachments={resAtts} /> : null;
                  })()}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-gray-600 pt-1">
                  <div>
                    <span className="text-gray-400 block">Resolved At:</span>
                    <span className="font-medium text-gray-800">
                      {formatDate(ticket.resolvedAt || ticket.updatedAt)}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-400 block">Resolution State:</span>
                    <span className="font-medium text-gray-800">
                      {ticket.status}
                    </span>
                  </div>
                </div>
              </div>
            </Card>
          )}

          {/* Dedicated Attachments Section */}
          <TicketAttachmentsSection ticketId={ticket.uuid || ticket.id} ticketOnly={true} />

          {/* Public Conversation Section */}
          <Card
            title="Public Conversation"
            subtitle="Communications between requester and authorized support staff"
          >
            <div className="space-y-4">
              {/* Notice regarding strict exclusion of internal work notes */}
              <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg text-[11px] text-gray-500 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-gray-400 shrink-0" />
                <span>
                  Official communication channel. Internal technician work notes are confidential and excluded from this view.
                </span>
              </div>

              {/* Message List */}
              <div className="space-y-3 min-h-[120px]">
                {(() => {
                  const rawMessages = ticket.conversation || ticket.messages || [];
                  const publicMessages = rawMessages.filter((msg) => !msg.isInternal && !msg.internal);

                  if (publicMessages.length === 0) {
                    return (
                      <EmptyState
                        icon={MessageSquare}
                        title="No messages yet"
                        description="No public replies have been posted on this ticket. Once an IT technician replies, it will appear here."
                        className="p-6 sm:p-8"
                      />
                    );
                  }

                  return (
                    <div className="space-y-3">
                      {publicMessages.map((msg, idx) => {
                        const isStaff = Boolean(msg.isStaff);
                        const author = msg.author || msg.sender || (isStaff ? 'IT Support' : (ticket.requester?.name || 'Requester'));
                        const text = msg.text || msg.content || '';

                        return (
                          <div
                            key={msg.id || idx}
                            className={`p-3.5 rounded-[8px] border text-xs sm:text-sm space-y-1.5 ${
                              isStaff
                                ? 'bg-blue-50/50 border-blue-200/70 ml-2 sm:ml-4'
                                : 'bg-gray-50 border-gray-200 mr-2 sm:mr-4'
                            }`}
                          >
                            <div className="flex items-center justify-between text-xs text-gray-500 font-medium">
                              <span className="flex items-center gap-1.5">
                                <span className="font-semibold text-gray-900">{author}</span>
                                <span
                                  className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                                    isStaff
                                      ? 'bg-blue-100 text-blue-800'
                                      : 'bg-gray-200 text-gray-700'
                                  }`}
                                >
                                  {isStaff ? 'IT Staff' : 'Requester'}
                                </span>
                              </span>
                              <span>{formatDate(msg.timestamp)}</span>
                            </div>
                            <p className="text-gray-800 leading-relaxed whitespace-pre-wrap">
                              {text}
                            </p>
                            {msg.id && (
                              <NoteAttachmentsList
                                attachments={ticketAttachments.filter((a) => a.message_id === msg.id)}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>

              {/* Public Reply Composer */}
              <form onSubmit={handleSendReply} className="pt-4 border-t border-gray-100 space-y-3">
                <FormField
                  id="ticket-reply-input"
                  label="Post a Public Reply"
                  error={replyError}
                >
                  <Textarea
                    id="ticket-reply-input"
                    rows={3}
                    placeholder="Write a message to IT support..."
                    value={replyMessage}
                    onChange={(e) => {
                      setReplyMessage(e.target.value);
                      if (replyError) setReplyError(null);
                    }}
                    hasError={Boolean(replyError)}
                    disabled={isReplying}
                  />
                </FormField>

                {/* Selected File Pill */}
                {replyFile && (
                  <div className="flex items-center gap-2 p-2 bg-gray-50 border border-gray-200 rounded-lg text-xs">
                    <Paperclip className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                    <span className="font-medium text-gray-800 truncate flex-1">{replyFile.name}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setReplyFile(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer rounded"
                      title="Remove attachment"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      onChange={(e) => {
                        if (e.target.files?.[0]) setReplyFile(e.target.files[0]);
                      }}
                      className="hidden"
                      id="reply-file-upload"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-md transition-colors cursor-pointer"
                      title="Attach file to message"
                    >
                      <Paperclip className="w-3.5 h-3.5 text-gray-500" />
                      <span>{replyFile ? 'Change File' : 'Attach File'}</span>
                    </button>
                    <p className="text-[11px] text-gray-400 hidden sm:inline">
                      Replies are shared with the assigned IT support team.
                    </p>
                  </div>

                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    icon={Send}
                    isLoading={isReplying}
                  >
                    Send Reply
                  </Button>
                </div>
              </form>
            </div>
          </Card>
        </div>

        {/* Right Column (1 Col): Ticket Information & Activity Timeline */}
        <div className="space-y-6">
          {/* Ticket Information Card */}
          <Card title="Ticket Details">
            <dl className="divide-y divide-gray-100 text-xs">
              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-gray-500 font-medium">Requester</dt>
                <dd className="font-semibold text-gray-900 text-right">
                  {ticket.requester?.name || ticket.requesterName || 'Not available'}
                </dd>
              </div>

              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-gray-500 font-medium">Email</dt>
                <dd className="text-gray-700 text-right truncate max-w-[180px]">
                  {ticket.requester?.email || ticket.requesterEmail || 'Not available'}
                </dd>
              </div>

              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-gray-500 font-medium">Department</dt>
                <dd className="text-gray-700 text-right">
                  {ticket.department || ticket.requester?.department || 'Not available'}
                </dd>
              </div>

              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-gray-500 font-medium">Company</dt>
                <dd className="text-gray-700 text-right">
                  {ticket.company || ticket.requester?.company || 'Linaheim'}
                </dd>
              </div>

              <div className="py-2.5 flex justify-between gap-2 items-center">
                <dt className="text-gray-500 font-medium">Ticket Type</dt>
                <dd>
                  <TicketTypeBadge
                    type={ticket.ticketType || ticket.ticket_type}
                    ticketNumber={ticket.ticket_number || ticket.id}
                  />
                </dd>
              </div>

              <div className="py-2.5 flex justify-between gap-2 items-center">
                <dt className="text-gray-500 font-medium">Support Level</dt>
                <dd>
                  <SupportLevelBadge level={ticket.supportLevel || ticket.support_level || 'L1'} />
                </dd>
              </div>

              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-gray-500 font-medium">Category</dt>
                <dd className="font-semibold text-gray-900 text-right">
                  {ticket.category || 'Not available'}
                </dd>
              </div>

              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-gray-500 font-medium">Subcategory</dt>
                <dd className="font-semibold text-gray-900 text-right">
                  {ticket.subcategory || 'Not available'}
                </dd>
              </div>

              <div className="py-2.5 flex justify-between gap-2 items-center">
                <dt className="text-gray-500 font-medium">Priority</dt>
                <dd>
                  <PriorityBadge priority={ticket.priority} />
                </dd>
              </div>

              <div className="py-2.5 flex justify-between gap-2 items-center">
                <dt className="text-gray-500 font-medium">Status</dt>
                <dd>
                  <StatusBadge status={ticket.status} />
                </dd>
              </div>

              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-gray-500 font-medium">Date Created</dt>
                <dd className="text-gray-700 text-right">
                  {formatDate(ticket.createdAt)}
                </dd>
              </div>

              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-gray-500 font-medium">Last Updated</dt>
                <dd className="text-gray-700 text-right">
                  {formatDate(ticket.updatedAt || ticket.createdAt)}
                </dd>
              </div>

              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-gray-500 font-medium">Assigned To</dt>
                <dd className="text-gray-700 text-right">
                  {ticket.technicianName || ticket.assignedTo || 'Unassigned / Not available'}
                </dd>
              </div>
            </dl>
          </Card>

          {/* Activity Timeline Card */}
          <Card title="Activity Timeline">
            <div className="space-y-3">
              {(() => {
                const timelineEvents = ticket.timeline || ticket.activity || [];

                if (timelineEvents.length === 0) {
                  return ticket.createdAt ? (
                    <div className="space-y-3">
                      <div className="flex items-start gap-3 text-xs">
                        <div className="w-6 h-6 rounded-full bg-blue-50 text-blue-600 border border-blue-200 flex items-center justify-center shrink-0 mt-0.5">
                          <Clock className="w-3.5 h-3.5" />
                        </div>
                        <div>
                          <p className="font-semibold text-gray-900">Ticket Submitted</p>
                          <p className="text-gray-500 text-[11px]">
                            {formatDate(ticket.createdAt)}
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <EmptyState
                      icon={History}
                      title="No activity history"
                      description="Ticket activity events will appear here as updates occur."
                      className="p-6"
                    />
                  );
                }

                return (
                  <div className="space-y-3">
                    {timelineEvents.map((act, idx) => (
                      <div key={act.id || idx} className="flex items-start gap-3 text-xs">
                        <div className="w-6 h-6 rounded-full bg-gray-100 text-gray-600 border border-gray-200 flex items-center justify-center shrink-0 mt-0.5">
                          <History className="w-3.5 h-3.5" />
                        </div>
                        <div>
                          <p className="font-semibold text-gray-900">{act.title || act.action}</p>
                          <p className="text-gray-500 text-[11px]">{formatDate(act.timestamp)}</p>
                          {(act.description || act.details) && (
                            <p className="text-gray-600 text-[11px] mt-0.5">{act.description || act.details}</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>
          </Card>
        </div>
      </div>

      {/* Confirm Resolution Modal */}
      <Modal
        isOpen={isConfirmModalOpen}
        onClose={() => setIsConfirmModalOpen(false)}
        title="Confirm Resolved"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-full bg-emerald-100 text-emerald-600 shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div className="space-y-1 text-sm text-gray-600">
              <p className="font-semibold text-gray-900">
                Are you satisfied with the resolution of this ticket?
              </p>
              <p className="text-xs leading-relaxed">
                Confirming means the issue has been resolved to your satisfaction. The ticket will transition to Resolved status.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-gray-100">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setIsConfirmModalOpen(false)}
              disabled={isActionProcessing}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleConfirmResolution}
              isLoading={isActionProcessing}
            >
              Confirm Resolved
            </Button>
          </div>
        </div>
      </Modal>

      {/* Reopen Ticket Modal */}
      <Modal
        isOpen={isReopenModalOpen}
        onClose={() => setIsReopenModalOpen(false)}
        title="Reopen Ticket"
      >
        <form onSubmit={handleReopenSubmit} className="space-y-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-full bg-orange-100 text-orange-600 shrink-0">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div className="space-y-1 text-sm text-gray-600">
              <p className="font-semibold text-gray-900">
                Has the issue returned or remained unresolved?
              </p>
              <p className="text-xs leading-relaxed">
                Reopening notifies support that further assistance is needed. Please explain what is still not working.
              </p>
            </div>
          </div>

          <FormField
            id="reopen-reason-input"
            label="Reason for Reopening"
            required
            error={reopenError}
          >
            <Textarea
              id="reopen-reason-input"
              rows={3}
              placeholder="Describe what issue persists or why the previous solution was incomplete..."
              value={reopenReason}
              onChange={(e) => {
                setReopenReason(e.target.value);
                if (reopenError) setReopenError(null);
              }}
              hasError={Boolean(reopenError)}
              disabled={isActionProcessing}
            />
          </FormField>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-gray-100">
            <Button
              variant="secondary"
              size="sm"
              type="button"
              onClick={() => setIsReopenModalOpen(false)}
              disabled={isActionProcessing}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              type="submit"
              isLoading={isActionProcessing}
            >
              Submit Reopen Request
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
