import React, { useState, useMemo, useCallback } from 'react';
import {
  Bell,
  CheckCheck,
  RefreshCw,
  CheckCircle2,
  Search,
  AlertCircle,
  X,
} from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import NotificationItemCard from '../../components/notifications/NotificationItemCard';
import AnimatedNumber from '../../components/ui/AnimatedNumber';
import { useHelpdesk } from '../../context/useHelpdesk';
import {
  getNotificationCategoryMeta,
  groupNotificationsByDate,
} from '../../services/notificationService';

const PAGE_SIZE = 15;

const CORE_NOTIFICATION_CATEGORIES = [
  'New Ticket',
  'Ticket Assigned',
  'Ticket Updated',
  'Resolution Ready for Review',
  'Resolution Confirmed',
  'Resolution Rejected / Reopened',
];

export default function ITSupportNotifications() {
  const {
    notifications,
    unreadNotificationCount,
    markAsRead,
    toggleRead,
    markAllAsRead,
    refreshNotifications,
    openTicketDrawer,
  } = useHelpdesk();

  const [filter, setFilter] = useState('all'); // 'all' | 'unread'
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const loadNotifications = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      if (typeof refreshNotifications === 'function') {
        await refreshNotifications();
      }
    } catch {
      setError('Unable to refresh notifications. Please try again.');
    } finally {
      setIsLoading(false);
    }
  }, [refreshNotifications]);

  const categoryOptions = useMemo(() => {
    const labels = new Set(CORE_NOTIFICATION_CATEGORIES);
    notifications.forEach((n) => {
      const label = getNotificationCategoryMeta(n.type, n.title).label;
      if (label) labels.add(label);
    });
    return Array.from(labels);
  }, [notifications]);

  const filteredNotifications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notifications.filter((n) => {
      if (filter === 'unread' && (n.is_read || n.read)) return false;
      if (categoryFilter !== 'All') {
        const label = getNotificationCategoryMeta(n.type, n.title).label;
        if (label !== categoryFilter) return false;
      }
      if (q) {
        const title = (n.title || '').toLowerCase();
        const message = (n.message || '').toLowerCase();
        const ticketNum = (n.ticket?.ticket_number || n.ticket_id || '').toLowerCase();
        if (!title.includes(q) && !message.includes(q) && !ticketNum.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [notifications, filter, categoryFilter, searchQuery]);

  const paginatedNotifications = useMemo(
    () => filteredNotifications.slice(0, visibleCount),
    [filteredNotifications, visibleCount]
  );

  const groupedSections = useMemo(
    () => groupNotificationsByDate(paginatedNotifications),
    [paginatedNotifications]
  );

  const hasMore = filteredNotifications.length > visibleCount;
  const hasActiveFilters =
    filter !== 'all' || categoryFilter !== 'All' || Boolean(searchQuery.trim());

  const handleClearFilters = () => {
    setFilter('all');
    setCategoryFilter('All');
    setSearchQuery('');
    setVisibleCount(PAGE_SIZE);
  };

  return (
    <div className="space-y-4 max-w-5xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-[22px] font-bold text-[#111827] tracking-tight">
              Notifications
            </h1>
            {unreadNotificationCount > 0 && (
              <span className="px-2 py-0.5 rounded-[4px] bg-red-50 text-[#ed1c24] border border-red-200 text-xs font-semibold tabular-nums">
                <AnimatedNumber value={unreadNotificationCount} /> unread
              </span>
            )}
          </div>
          <p className="text-xs text-[#6b7280] mt-0.5">
            Alerts for tickets assigned to you, replies, internal notes, and status changes.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {unreadNotificationCount > 0 && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              icon={CheckCheck}
              onClick={markAllAsRead}
            >
              Mark all as read
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={RefreshCw}
            onClick={loadNotifications}
            disabled={isLoading}
          >
            Refresh
          </Button>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <Card noPadding className="p-3.5 border-[#e5e7eb] rounded-[8px] shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center gap-2.5">
          {/* Search Input */}
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              placeholder="Search notifications by title, description, or ticket #..."
              aria-label="Search notifications"
              className="w-full h-9 pl-9 pr-3 border border-[#e5e7eb] rounded-[6px] text-xs text-[#111827] placeholder:text-gray-400 focus:outline-none focus:border-[#ed1c24]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex rounded-[6px] border border-[#e5e7eb] bg-[#f9fafb] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setFilter('all');
                  setVisibleCount(PAGE_SIZE);
                }}
                className={`px-3 py-1 rounded-[4px] font-semibold transition-colors cursor-pointer ${
                  filter === 'all'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#6b7280] hover:text-[#111827]'
                }`}
              >
                All (<AnimatedNumber value={notifications.length} triggerKey={filter} />)
              </button>
              <button
                type="button"
                onClick={() => {
                  setFilter('unread');
                  setVisibleCount(PAGE_SIZE);
                }}
                className={`px-3 py-1 rounded-[4px] font-semibold transition-colors cursor-pointer ${
                  filter === 'unread'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#6b7280] hover:text-[#111827]'
                }`}
              >
                Unread (<AnimatedNumber value={unreadNotificationCount} triggerKey={filter} />)
              </button>
            </div>

            {categoryOptions.length > 0 && (
              <select
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setVisibleCount(PAGE_SIZE);
                }}
                aria-label="Filter notifications by category"
                className="h-9 px-2.5 border border-[#e5e7eb] rounded-[6px] text-xs font-medium bg-white text-[#111827] focus:outline-none focus:border-[#ed1c24]"
              >
                <option value="All">All Categories</option>
                {categoryOptions.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="h-9 px-2.5 inline-flex items-center gap-1 rounded-[6px] border border-[#e5e7eb] bg-gray-50 text-xs font-medium text-gray-600 hover:text-gray-900 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>
      </Card>

      {/* Error Banner */}
      {error && (
        <div className="p-3.5 rounded-[8px] bg-red-50 border border-red-200 text-xs text-red-900 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#ed1c24] shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={loadNotifications}
            className="font-semibold text-[#c1121f] hover:underline cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Grouped Notifications List */}
      <Card noPadding className="border-[#e5e7eb] rounded-[8px] shadow-xs overflow-hidden">
        {isLoading && notifications.length === 0 ? (
          <div className="divide-y divide-gray-100" aria-busy="true">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="p-4 flex items-start gap-3 animate-pulse">
                <div className="w-8 h-8 rounded-[6px] bg-gray-200 shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 bg-gray-200 rounded w-28" />
                  <div className="h-3.5 bg-gray-200 rounded w-1/2" />
                  <div className="h-3 bg-gray-100 rounded w-3/4" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredNotifications.length === 0 ? (
          <div className="p-12 text-center text-gray-500 space-y-2">
            {filter === 'unread' ? (
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" aria-hidden="true" />
            ) : (
              <Bell className="w-8 h-8 text-gray-300 mx-auto" aria-hidden="true" />
            )}
            <p className="text-sm font-semibold text-[#111827]">
              {hasActiveFilters
                ? 'No matching notifications'
                : 'No notifications at the moment.'}
            </p>
            <p className="text-xs text-[#6b7280] max-w-sm mx-auto">
              {hasActiveFilters
                ? 'Try clearing your search or switching back to All notifications.'
                : 'Notifications about assigned tickets, replies, and status updates will appear here.'}
            </p>
            {hasActiveFilters && (
              <div className="pt-2">
                <Button type="button" variant="outline" size="sm" onClick={handleClearFilters}>
                  Clear Filters
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div>
            {groupedSections.map((group) => (
              <section key={group.label} aria-label={`${group.label} notifications`}>
                <div className="px-4 py-2 bg-[#f9fafb] border-y first:border-t-0 border-[#e5e7eb] text-[11px] font-semibold uppercase tracking-wider text-[#6b7280]">
                  {group.label} ({group.items.length})
                </div>
                <ul className="divide-y divide-gray-100">
                  {group.items.map((notification) => (
                    <NotificationItemCard
                      key={notification.id}
                      notification={notification}
                      role="it_support"
                      onMarkRead={markAsRead}
                      onToggleRead={toggleRead}
                      onOpenTicket={openTicketDrawer}
                    />
                  ))}
                </ul>
              </section>
            ))}

            {hasMore && (
              <div className="px-4 py-3 border-t border-[#e5e7eb] bg-[#f9fafb] text-center">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                >
                  Show older notifications ({filteredNotifications.length - visibleCount} remaining)
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
