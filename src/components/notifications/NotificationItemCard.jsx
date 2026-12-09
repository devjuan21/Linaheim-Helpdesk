import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  CheckCircle2,
  Ticket,
  MessageSquare,
  RotateCcw,
  RefreshCw,
  ChevronRight,
  KeyRound,
  UserPlus,
  UserCog,
  BookOpen,
  Clock,
} from 'lucide-react';
import {
  getNotificationCategoryMeta,
  getNotificationTicketsListPath,
} from '../../services/notificationService';

const ICON_BY_TYPE = {
  ticket_created: Ticket,
  ticket_assigned: Ticket,
  ticket_reassigned: Ticket,
  status_changed: RefreshCw,
  ticket_status_changed: RefreshCw,
  ticket_updated: RefreshCw,
  ticket_resolved: CheckCircle2,
  resolution_confirmed: CheckCircle2,
  ticket_closed: CheckCircle2,
  ticket_reopened: RotateCcw,
  reply_received: MessageSquare,
  new_reply: MessageSquare,
  internal_note: MessageSquare,
  internal_work_note: MessageSquare,
  password_reset_request: KeyRound,
  password_reset_requested: KeyRound,
  password_reset_completed: KeyRound,
  password_reset_processed: KeyRound,
  password_reset_executed: KeyRound,
  account_created: UserPlus,
  account_provisioned: UserPlus,
  account_updated: UserCog,
  role_changed: UserCog,
  account_status_changed: UserCog,
  account_deactivated: UserCog,
  kb_updated: BookOpen,
  knowledge_base_updated: BookOpen,
};

const TONE_BADGE_CLASSES = {
  brand: 'bg-red-50 text-[#ed1c24] border-red-200',
  info: 'bg-blue-50 text-blue-700 border-blue-200',
  success: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  warning: 'bg-amber-50 text-amber-800 border-amber-200',
  danger: 'bg-[#fff1f2] text-[#c1121f] border-[#fecaca]',
  neutral: 'bg-gray-100 text-gray-700 border-gray-200',
};

function formatNotificationDate(timestamp) {
  if (!timestamp) return null;
  try {
    return new Date(timestamp).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(timestamp);
  }
}

export default function NotificationItemCard({
  notification,
  role,
  onMarkRead,
  onToggleRead,
  onOpenTicket,
}) {
  const navigate = useNavigate();
  if (!notification) return null;

  const isRead = Boolean(notification.read || notification.is_read);
  const categoryMeta =
    getNotificationCategoryMeta(notification.type, notification.title);
  const ticketId = notification.ticket_id || notification.ticketId;
  const targetRoute = getNotificationTicketsListPath(notification, role);
  const Icon = ICON_BY_TYPE[String(notification.type || '').toLowerCase()] || Bell;
  const formattedTime = formatNotificationDate(
    notification.created_at || notification.timestamp
  );
  const ticket = notification.ticket;

  const handleOpenNotification = async () => {
    if (!isRead && onMarkRead) {
      await onMarkRead(notification.id);
    }
    if (targetRoute) {
      navigate(targetRoute);
      return;
    }
    if (ticketId && typeof onOpenTicket === 'function') {
      onOpenTicket(ticketId);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleOpenNotification();
    }
  };

  const metadataItems = [
    ticket?.ticket_number
      ? { label: 'Ticket Number', value: ticket.ticket_number, mono: true }
      : notification.ticket_id
      ? { label: 'Ticket Ref', value: String(notification.ticket_id).slice(0, 8), mono: true }
      : null,
    ticket?.requester_name
      ? { label: 'Requester', value: ticket.requester_name }
      : null,
    ticket?.category
      ? { label: 'Category', value: ticket.category }
      : null,
    ticket?.priority
      ? { label: 'Priority', value: ticket.priority }
      : null,
    ticket?.status
      ? { label: 'Status', value: ticket.status }
      : null,
  ].filter(Boolean);

  return (
    <li
      role={targetRoute ? 'button' : undefined}
      tabIndex={targetRoute ? 0 : undefined}
      onClick={targetRoute ? handleOpenNotification : undefined}
      onKeyDown={targetRoute ? handleKeyDown : undefined}
      className={`p-4 sm:p-5 transition-colors flex items-start gap-3.5 sm:gap-4 ${
        targetRoute ? 'cursor-pointer' : ''
      } ${
        isRead
          ? 'bg-white hover:bg-gray-50/70'
          : 'bg-[#fef2f2]/45 hover:bg-[#fef2f2]/70'
      }`}
    >
      {/* Type Icon */}
      <div
        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border mt-0.5 ${
          isRead
            ? 'bg-gray-100 text-gray-500 border-gray-200'
            : 'bg-red-50 text-[#ed1c24] border-red-200'
        }`}
      >
        <Icon className="w-4 h-4" aria-hidden="true" />
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0 space-y-2">
        {/* Top Row: Category Badge + Unread Status + Timestamp */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold uppercase tracking-wide border ${
                TONE_BADGE_CLASSES[categoryMeta.tone] || TONE_BADGE_CLASSES.neutral
              }`}
            >
              {categoryMeta.label}
            </span>

            {!isRead && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#ed1c24] text-white">
                Unread
              </span>
            )}
          </div>

          {formattedTime && (
            <span className="inline-flex items-center gap-1 text-[11px] text-gray-500 tabular-nums whitespace-nowrap">
              <Clock className="w-3 h-3 text-gray-400" aria-hidden="true" />
              <span>{formattedTime}</span>
            </span>
          )}
        </div>

        {/* Title & Natural-Wrap Description */}
        <div className="space-y-1">
          <h4
            className={`text-sm leading-snug ${
              isRead ? 'font-semibold text-gray-900' : 'font-bold text-gray-950'
            }`}
          >
            {notification.title}
          </h4>
          {notification.message && (
            <p className="text-xs text-gray-700 leading-relaxed whitespace-normal break-words">
              {notification.message}
            </p>
          )}
        </div>

        {/* Genuine Structured Reference Details */}
        {metadataItems.length > 0 && (
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1 text-[11px] text-gray-600 bg-[#f9fafb] border border-gray-200 rounded-md px-3 py-2">
            {metadataItems.map((item) => (
              <div key={item.label} className="flex items-center gap-1">
                <span className="font-semibold text-gray-500">{item.label}:</span>
                <span
                  className={`text-gray-900 font-medium ${
                    item.mono ? 'font-mono' : ''
                  }`}
                >
                  {item.value}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Action Row */}
        <div className="flex flex-wrap items-center gap-4 pt-1">
          {targetRoute && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleOpenNotification();
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#ed1c24] hover:text-[#c1121f] transition-colors cursor-pointer"
            >
              <span>View Ticket</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}

          {onToggleRead && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleRead(notification.id);
              }}
              className="text-xs font-medium text-gray-500 hover:text-gray-900 transition-colors cursor-pointer"
            >
              {isRead ? 'Mark as unread' : 'Mark as read'}
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
