import React, { useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  X,
  ExternalLink,
  Clock,
  UserCheck,
  Wrench,
  GitCommitHorizontal,
  MessageSquare,
  Paperclip,
  Lock,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import Button from '../ui/Button';
import StatusBadge from '../ui/StatusBadge';
import PriorityBadge from '../ui/PriorityBadge';
import NoteAttachmentsList from '../tickets/NoteAttachmentsList';
import { fetchTicketFullAuditTrail } from '../../services/admin/auditLogService';
import {
  subscribeToTicketStream,
  subscribeToAuditLogChanges,
} from '../../services/realtimeService';

function formatExactDateTime(ts) {
  if (!ts) return 'Not available';
  try {
    return new Date(ts).toLocaleString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return String(ts);
  }
}

export default function AuditDetailDrawer({
  isOpen,
  onClose,
  ticketAudit,
  viewerRole = 'admin',
}) {
  const navigate = useNavigate();
  const titleId = useId();
  const drawerRef = useRef(null);
  const previousFocusRef = useRef(null);
  const onCloseRef = useRef(onClose);

  const [isLoadingTrail, setIsLoadingTrail] = useState(false);
  const [trailData, setTrailData] = useState({
    timeline: [],
    lastActivity: null,
    lastItSupportActivity: null,
    resolvedUsers: {},
  });
  const [expandedKeys, setExpandedKeys] = useState({});

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return undefined;
    previousFocusRef.current = document.activeElement;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && onCloseRef.current) {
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
  }, [isOpen]);

  useEffect(() => {
    let active = true;
    async function loadTrail() {
      if (!isOpen || !ticketAudit?.ticketId) return;
      setIsLoadingTrail(true);
      setExpandedKeys({});
      const res = await fetchTicketFullAuditTrail(ticketAudit.ticketId, viewerRole);
      if (active) {
        setTrailData(res);
        setIsLoadingTrail(false);
      }
    }
    loadTrail();
    return () => {
      active = false;
    };
  }, [isOpen, ticketAudit?.ticketId, viewerRole]);

  useEffect(() => {
    if (!isOpen || !ticketAudit?.ticketId) return undefined;
    let active = true;
    const refreshSilently = async () => {
      const res = await fetchTicketFullAuditTrail(ticketAudit.ticketId, viewerRole);
      if (active) {
        setTrailData(res);
      }
    };
    const unsubStream = subscribeToTicketStream(ticketAudit.ticketId, refreshSilently);
    const unsubAudit = subscribeToAuditLogChanges(refreshSilently, {
      filter: `ticket_id=eq.${ticketAudit.ticketId}`,
      debounceMs: 250,
    });
    return () => {
      active = false;
      unsubStream();
      unsubAudit();
    };
  }, [isOpen, ticketAudit?.ticketId, viewerRole]);

  if (!isOpen || !ticketAudit) return null;

  const rolePrefix = viewerRole === 'super_admin' ? '/super-admin' : '/admin';
  const ticketRoute = `${rolePrefix}/tickets/${ticketAudit.ticketId}`;

  const lastOverall = trailData.lastActivity || ticketAudit.lastActivity || null;
  const lastItSupport =
    trailData.lastItSupportActivity || ticketAudit.lastItSupportActivity || null;

  const resolveUserText = (val) => {
    if (!val) return val;
    return trailData.resolvedUsers?.[val] || val;
  };

  const toggleExpand = (key) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden flex justify-end">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-gray-900/45 backdrop-blur-xs transition-opacity duration-200"
        onClick={() => onCloseRef.current && onCloseRef.current()}
        aria-hidden="true"
      />

      {/* Wide Right-Side Drawer */}
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative z-10 w-full md:w-[700px] lg:w-[780px] max-w-full h-full bg-white border-l border-gray-200 shadow-2xl flex flex-col min-h-0 focus:outline-none"
      >
        {/* Fixed Header */}
        <header className="px-4 py-4 sm:px-6 border-b border-gray-200 bg-white flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-bold text-[#ed1c24]">
                {ticketAudit.ticketNumber}
              </span>
              <StatusBadge status={ticketAudit.status} />
              <PriorityBadge priority={ticketAudit.priority} />
            </div>
            <h2
              id={titleId}
              className="text-base sm:text-lg font-bold text-gray-900 tracking-tight mt-1 truncate"
            >
              {ticketAudit.ticketType || 'Unclassified'} Ticket
            </h2>
            <p className="text-xs text-gray-500 mt-0.5 tabular-nums">
              {ticketAudit.totalActivities} recorded audit event(s) • Last activity{' '}
              {formatExactDateTime(ticketAudit.lastActionDate)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onCloseRef.current && onCloseRef.current()}
            className="p-2 -mr-1 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors shrink-0 cursor-pointer"
            aria-label="Close ticket audit details"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>

        {/* Single Main Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 py-4 sm:px-6 sm:py-5 space-y-5 bg-[#f9fafb]/60">
          {/* LEVEL 2: Ticket Summary */}
          <section className="p-4 bg-white border border-gray-200 rounded-lg space-y-3">
            <div className="flex items-center justify-between border-b border-gray-100 pb-2">
              <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider">
                Audit Ticket Summary
              </h3>
              <Link
                to={ticketRoute}
                onClick={onClose}
                className="text-xs font-semibold text-[#ed1c24] hover:text-[#c1121f] hover:underline inline-flex items-center gap-1"
              >
                <span>Open Ticket</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <div>
                <span className="text-[11px] font-semibold text-gray-500 uppercase block">
                  Category &amp; Subcategory
                </span>
                <span className="text-gray-900 font-medium">
                  {ticketAudit.category || '—'}
                  {ticketAudit.subcategory ? ` / ${ticketAudit.subcategory}` : ''}
                </span>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-gray-500 uppercase block">
                  Requester
                </span>
                <span className="text-gray-900 font-medium block truncate">
                  {ticketAudit.requesterName}
                </span>
                <span className="text-[11px] text-gray-500 font-mono block truncate">
                  {ticketAudit.requesterEmail || '—'}
                </span>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-gray-500 uppercase block">
                  Department
                </span>
                <span className="text-gray-900 font-medium">
                  {ticketAudit.department || 'Not specified'}
                </span>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-gray-500 uppercase block">
                  Assigned IT Support
                </span>
                <span className="text-gray-900 font-medium">
                  {ticketAudit.assignedToName || 'Unassigned'}
                </span>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-gray-500 uppercase block">
                  Created Date
                </span>
                <span className="text-gray-900 font-mono text-[11px] tabular-nums">
                  {formatExactDateTime(ticketAudit.createdAt)}
                </span>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-gray-500 uppercase block">
                  Last Updated
                </span>
                <span className="text-gray-900 font-mono text-[11px] tabular-nums">
                  {formatExactDateTime(ticketAudit.updatedAt)}
                </span>
              </div>
            </div>
          </section>

          {/* LEVEL 2: Last Activity & Last IT Support Activity (Strictly from recorded events) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <section className="p-4 bg-white border border-gray-200 rounded-lg space-y-2">
              <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider flex items-center gap-1.5 border-b border-gray-100 pb-2">
                <UserCheck className="w-3.5 h-3.5 text-gray-500" aria-hidden="true" />
                <span>Last Activity</span>
              </h3>
              {lastOverall ? (
                <div className="space-y-1 text-xs">
                  <p className="font-semibold text-gray-900">{lastOverall.actionLabel}</p>
                  <p className="text-gray-700">{lastOverall.description}</p>
                  <p className="text-[11px] text-gray-600 pt-1">
                    <strong>By:</strong>{' '}
                    {lastOverall.actorName || lastOverall.actor?.fullName || 'System'} (
                    {lastOverall.actorRoleLabel || lastOverall.actor?.roleLabel || 'System'})
                  </p>
                  <p className="text-[11px] font-mono text-gray-500 tabular-nums">
                    {formatExactDateTime(lastOverall.createdAt || lastOverall.created_at)}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-gray-500">No recorded activity available.</p>
              )}
            </section>

            <section className="p-4 bg-white border border-gray-200 rounded-lg space-y-2">
              <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider flex items-center gap-1.5 border-b border-gray-100 pb-2">
                <Wrench className="w-3.5 h-3.5 text-gray-500" aria-hidden="true" />
                <span>Last IT Support Activity</span>
              </h3>
              {lastItSupport ? (
                <div className="space-y-1 text-xs">
                  <p className="font-semibold text-gray-900">{lastItSupport.actionLabel}</p>
                  <p className="text-gray-700">{lastItSupport.description}</p>
                  <p className="text-[11px] text-gray-600 pt-1">
                    <strong>Technician:</strong>{' '}
                    {lastItSupport.actorName || lastItSupport.actor?.fullName}
                  </p>
                  <p className="text-[11px] font-mono text-gray-500 tabular-nums">
                    {formatExactDateTime(lastItSupport.createdAt || lastItSupport.created_at)}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-gray-500 py-2">
                  No IT Support activity recorded.
                </p>
              )}
            </section>
          </div>

          {/* LEVEL 3: Detailed Audit Trail (Newest First Vertical Timeline) */}
          <section className="p-4 bg-white border border-gray-200 rounded-lg space-y-3">
            <div className="flex items-center justify-between border-b border-gray-100 pb-2">
              <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider flex items-center gap-1.5">
                <GitCommitHorizontal className="w-3.5 h-3.5 text-gray-500" aria-hidden="true" />
                <span>Detailed Audit Trail (Newest First)</span>
              </h3>
              <span className="text-xs text-gray-500 tabular-nums">
                {isLoadingTrail ? 'Loading...' : `${trailData.timeline.length} event(s)`}
              </span>
            </div>

            {isLoadingTrail ? (
              <div className="space-y-3 py-2 animate-pulse">
                <div className="h-16 bg-gray-100 rounded-lg" />
                <div className="h-16 bg-gray-100 rounded-lg" />
              </div>
            ) : trailData.timeline.length === 0 ? (
              <div className="p-4 bg-[#f9fafb] border border-gray-200 rounded-md text-xs text-gray-600 text-center">
                No detailed timeline events recorded for this ticket.
              </div>
            ) : (
              <ol className="space-y-3 relative border-l-2 border-gray-200 ml-2.5 pl-4">
                {trailData.timeline.map((ev) => {
                  const isExpanded = Boolean(expandedKeys[ev.key]);
                  const hasMetadata =
                    ev.metadata &&
                    typeof ev.metadata === 'object' &&
                    Object.keys(ev.metadata).length > 0;
                  const isInternal = ev.categoryType === 'internal_note';
                  const isAttachment = ev.categoryType === 'attachment';
                  const isComms = ev.categoryType === 'communication';

                  return (
                    <li
                      key={ev.key}
                      className={`relative p-3.5 rounded-lg border text-xs ${
                        isInternal
                          ? 'bg-amber-50/40 border-amber-200'
                          : 'bg-[#f9fafb] border-gray-200'
                      }`}
                    >
                      <span
                        className={`absolute -left-[23px] top-4 w-3 h-3 rounded-full border-2 border-white ${
                          ev.source === 'audit_logs'
                            ? 'bg-[#ed1c24]'
                            : isInternal
                            ? 'bg-amber-500'
                            : 'bg-gray-400'
                        }`}
                        aria-hidden="true"
                      />

                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-gray-900">{ev.actionLabel}</span>
                          {isInternal && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-900 border border-amber-200">
                              <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                              Private Note
                            </span>
                          )}
                          {isComms && (
                            <MessageSquare className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
                          )}
                          {isAttachment && (
                            <Paperclip className="w-3.5 h-3.5 text-gray-600" aria-hidden="true" />
                          )}
                        </div>

                        <div className="flex items-center gap-2 text-[11px] font-mono text-gray-500 tabular-nums">
                          <Clock className="w-3 h-3" aria-hidden="true" />
                          <span>{formatExactDateTime(ev.createdAt)}</span>
                        </div>
                      </div>

                      <p className="text-gray-800 mt-1.5 leading-relaxed whitespace-pre-line">
                        {ev.description}
                      </p>

                      {ev.categoryType === 'attachment' && ev.attachment?.storage_path && (
                        <NoteAttachmentsList attachments={[ev.attachment]} compact={true} />
                      )}

                      {(ev.previousValue || ev.newValue) && (
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] bg-white border border-gray-200 rounded px-2.5 py-1.5 font-mono">
                          <span className="text-gray-500">
                            Previous: <strong>{resolveUserText(ev.previousValue) || 'None'}</strong>
                          </span>
                          <ArrowRight className="w-3 h-3 text-[#ed1c24]" aria-hidden="true" />
                          <span className="text-gray-900">
                            New: <strong>{resolveUserText(ev.newValue) || 'None'}</strong>
                          </span>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 pt-2 border-t border-gray-200/70 text-[11px] text-gray-600">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span>
                            <strong>Actor:</strong> {ev.actorName} ({ev.actorRoleLabel})
                            {ev.actorEmail ? ` • ${ev.actorEmail}` : ''}
                          </span>
                          <span className="font-mono text-gray-500">{ev.eventId}</span>
                        </div>

                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 font-semibold ${
                              ev.status === 'failed' ? 'text-[#c1121f]' : 'text-emerald-700'
                            }`}
                          >
                            {ev.status === 'failed' ? (
                              <XCircle className="w-3 h-3" aria-hidden="true" />
                            ) : (
                              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                            )}
                            <span className="uppercase">{ev.status}</span>
                          </span>

                          {hasMetadata && (
                            <button
                              type="button"
                              onClick={() => toggleExpand(ev.key)}
                              className="inline-flex items-center gap-0.5 text-gray-600 hover:text-[#ed1c24] font-semibold cursor-pointer"
                            >
                              <span>{isExpanded ? 'Hide Details' : 'Details'}</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3 h-3" aria-hidden="true" />
                              ) : (
                                <ChevronDown className="w-3 h-3" aria-hidden="true" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>

                      {isExpanded && hasMetadata && (
                        <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-2 border-t border-gray-200/70">
                          {Object.entries(ev.metadata).map(([k, v]) => (
                            <div key={k} className="bg-white border border-gray-200 rounded px-2 py-1">
                              <span className="text-[10px] font-semibold text-gray-500 uppercase block">
                                {k.replace(/_/g, ' ')}
                              </span>
                              <span className="text-[11px] font-mono text-gray-900 break-all">
                                {typeof v === 'object' ? JSON.stringify(v) : resolveUserText(String(v))}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>

        {/* Fixed Footer */}
        <footer className="px-4 py-3 sm:px-6 border-t border-gray-200 bg-white shrink-0 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <span className="text-xs text-gray-500">
            All events are read directly from append-only audit and ticket logs.
          </span>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onClose}
              className="w-full sm:w-auto min-h-[38px]"
            >
              Close
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              icon={ExternalLink}
              onClick={() => {
                onClose();
                navigate(ticketRoute);
              }}
              className="w-full sm:w-auto min-h-[38px] bg-[#ed1c24] hover:bg-[#c1121f]"
            >
              Open Ticket Details
            </Button>
          </div>
        </footer>
      </aside>
    </div>
  );
}
