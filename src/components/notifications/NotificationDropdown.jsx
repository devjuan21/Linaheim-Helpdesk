import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, AlertCircle, RotateCcw, ChevronRight } from 'lucide-react';
import AnimatedNumber from '../ui/AnimatedNumber';
import {
  formatRelativeNotificationTime,
  getNotificationCategoryMeta,
  getNotificationTicketsListPath,
} from '../../services/notificationService';

export default function NotificationDropdown({
  notifications = [],
  unreadCount = 0,
  role = 'it_support',
  viewAllPath = '/it-support/notifications',
  onMarkRead,
  onMarkAllRead,
  onRefresh,
  onOpenTicket,
}) {
  const navigate = useNavigate();
  const containerRef = useRef(null);

  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!isOpen) return undefined;

    const handleClickOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleToggleOpen = async () => {
    const nextOpen = !isOpen;
    setIsOpen(nextOpen);
    if (nextOpen && typeof onRefresh === 'function') {
      setIsLoading(true);
      setError(null);
      try {
        await onRefresh();
      } catch {
        setError('Unable to load notifications.');
      } finally {
        setIsLoading(false);
      }
    }
  };

  const handleRetry = async () => {
    if (typeof onRefresh !== 'function') return;
    setIsLoading(true);
    setError(null);
    try {
      await onRefresh();
    } catch {
      setError('Unable to load notifications.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleItemClick = async (notification) => {
    if (!notification) return;
    const isRead = Boolean(notification.is_read || notification.read);
    if (!isRead && typeof onMarkRead === 'function') {
      await onMarkRead(notification.id);
    }
    const ticketId = notification.ticket_id || notification.ticketId;
    const targetRoute = getNotificationTicketsListPath(notification, role);
    setIsOpen(false);
    if (targetRoute) {
      navigate(targetRoute);
      return;
    }
    if (ticketId && typeof onOpenTicket === 'function') {
      onOpenTicket(ticketId);
    }
  };

  const recentNotifications = Array.isArray(notifications) ? notifications.slice(0, 10) : [];

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={handleToggleOpen}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        aria-label={
          unreadCount > 0
            ? `Open notifications (${unreadCount} unread)`
            : 'Open notifications'
        }
        title="Notifications"
        className="p-2 rounded-[6px] text-gray-500 hover:text-gray-900 hover:bg-gray-100 transition-colors cursor-pointer relative focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ed1c24]"
      >
        <Bell className="w-5 h-5" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            data-testid="notification-unread-dot"
            data-count={unreadCount > 99 ? '99+' : unreadCount}
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#ed1c24] text-white text-[10px] font-bold leading-none flex items-center justify-center tabular-nums shadow-xs"
          >
            <AnimatedNumber value={unreadCount} maxDisplay={99} />
          </span>
        )}
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Notifications panel"
          className="fixed inset-x-3 top-16 sm:absolute sm:inset-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[400px] bg-white border border-[#e5e7eb] rounded-[8px] shadow-lg z-40 overflow-hidden"
        >
          {/* Header */}
          <div className="px-4 py-3 border-b border-[#e5e7eb] bg-[#f9fafb] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[#111827]">Notifications</h2>
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-[4px] bg-red-50 text-[#ed1c24] border border-red-200 text-[11px] font-semibold tabular-nums">
                  <AnimatedNumber value={unreadCount} /> unread
                </span>
              )}
            </div>

            {unreadCount > 0 && typeof onMarkAllRead === 'function' && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#ed1c24] hover:text-[#c1121f] cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Mark all as read</span>
              </button>
            )}
          </div>

          {/* Body */}
          <div className="max-h-[400px] overflow-y-auto divide-y divide-gray-100">
            {isLoading && recentNotifications.length === 0 ? (
              <div className="p-4 space-y-3 animate-pulse" aria-busy="true">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div key={idx} className="space-y-1.5">
                    <div className="h-3.5 bg-gray-100 rounded w-1/3" />
                    <div className="h-3 bg-gray-100 rounded w-5/6" />
                  </div>
                ))}
              </div>
            ) : error ? (
              <div className="p-6 text-center space-y-2">
                <AlertCircle className="w-6 h-6 text-[#ed1c24] mx-auto" aria-hidden="true" />
                <p className="text-xs font-medium text-gray-800">{error}</p>
                <button
                  type="button"
                  onClick={handleRetry}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              </div>
            ) : recentNotifications.length === 0 ? (
              <div className="p-8 text-center space-y-1.5">
                <Bell className="w-7 h-7 text-gray-300 mx-auto" aria-hidden="true" />
                <p className="text-xs font-semibold text-gray-800">No notifications yet</p>
                <p className="text-[11px] text-gray-500">
                  Updates on your assigned tickets will appear here.
                </p>
              </div>
            ) : (
              recentNotifications.map((n) => {
                const isRead = Boolean(n.is_read || n.read);
                const categoryMeta = n.categoryMeta || getNotificationCategoryMeta(n.type);
                const ticketNum =
                  n.ticket?.ticket_number ||
                  (n.ticket_id ? String(n.ticket_id).slice(0, 8) : null);
                const relTime = formatRelativeNotificationTime(n.created_at || n.timestamp);

                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => handleItemClick(n)}
                    className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors cursor-pointer ${
                      isRead ? 'bg-white hover:bg-gray-50' : 'bg-red-50/35 hover:bg-red-50/60'
                    }`}
                  >
                    <span
                      className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                        isRead ? 'bg-transparent' : 'bg-[#ed1c24]'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-gray-500 truncate">
                          {categoryMeta.label}
                        </span>
                        <span className="text-[11px] text-gray-400 tabular-nums shrink-0">
                          {relTime}
                        </span>
                      </div>
                      <p
                        className={`text-xs mt-0.5 truncate ${
                          isRead ? 'font-medium text-gray-800' : 'font-semibold text-[#111827]'
                        }`}
                      >
                        {n.title}
                      </p>
                      {n.message && (
                        <p className="text-[11px] text-gray-600 mt-0.5 line-clamp-2">
                          {n.message}
                        </p>
                      )}
                      {ticketNum && (
                        <span className="inline-block mt-1.5 font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded-[4px] bg-gray-100 text-gray-700 border border-gray-200">
                          {ticketNum}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Footer */}
          <div className="px-4 py-2.5 border-t border-[#e5e7eb] bg-[#f9fafb]">
            <Link
              to={viewAllPath}
              onClick={() => setIsOpen(false)}
              className="w-full inline-flex items-center justify-center gap-1 text-xs font-semibold text-[#ed1c24] hover:text-[#c1121f] transition-colors"
            >
              <span>View all notifications</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
