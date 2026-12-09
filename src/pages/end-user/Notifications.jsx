import React, { useState, useMemo } from 'react';
import { Bell, CheckCircle2, CheckCheck, RefreshCw } from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import EmptyState from '../../components/ui/EmptyState';
import NotificationItemCard from '../../components/notifications/NotificationItemCard';
import AnimatedNumber from '../../components/ui/AnimatedNumber';
import { useHelpdesk } from '../../context/useHelpdesk';
import { useAuth } from '../../context/useAuth';
import { getNotificationCategoryMeta } from '../../services/notificationService';

const CORE_NOTIFICATION_CATEGORIES = [
  'New Ticket',
  'Ticket Assigned',
  'Ticket Updated',
  'Resolution Ready for Review',
  'Resolution Confirmed',
  'Resolution Rejected / Reopened',
];

export default function Notifications() {
  const { role } = useAuth();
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
  const [isRefreshing, setIsRefreshing] = useState(false);

  const categoryOptions = useMemo(() => {
    const labels = new Set(CORE_NOTIFICATION_CATEGORIES);
    notifications.forEach((n) => {
      const label = getNotificationCategoryMeta(n.type, n.title).label;
      if (label) labels.add(label);
    });
    return Array.from(labels);
  }, [notifications]);

  const displayedNotifications = useMemo(() => {
    return notifications.filter((n) => {
      if (filter === 'unread' && (n.read || n.is_read)) return false;
      if (categoryFilter !== 'All') {
        const label = getNotificationCategoryMeta(n.type, n.title).label;
        if (label !== categoryFilter) return false;
      }
      return true;
    });
  }, [notifications, filter, categoryFilter]);

  const handleRefresh = async () => {
    if (typeof refreshNotifications !== 'function') return;
    setIsRefreshing(true);
    try {
      await refreshNotifications();
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      <Card noPadding>
        {/* Filter Navigation Toolbar */}
        <div className="px-4 py-3 sm:px-5 border-b border-gray-200 bg-[#f9fafb] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                filter === 'all'
                  ? 'bg-gray-900 text-white'
                  : 'bg-white text-gray-600 border border-gray-200 hover:text-gray-900'
              }`}
            >
              All (<AnimatedNumber value={notifications.length} triggerKey={filter} />)
            </button>
            <button
              type="button"
              onClick={() => setFilter('unread')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                filter === 'unread'
                  ? 'bg-gray-900 text-white'
                  : 'bg-white text-gray-600 border border-gray-200 hover:text-gray-900'
              }`}
            >
              Unread (<AnimatedNumber value={unreadNotificationCount} triggerKey={filter} />)
            </button>

            {categoryOptions.length > 0 && (
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter notifications by category"
                className="h-8 px-2.5 border border-gray-300 rounded-lg text-xs bg-white text-gray-800 focus:outline-none focus:border-[#ed1c24]"
              >
                <option value="All">All Categories</option>
                {categoryOptions.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-2">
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
              onClick={handleRefresh}
              disabled={isRefreshing}
            >
              Refresh
            </Button>
          </div>
        </div>

        {/* Content Area */}
        {notifications.length === 0 ? (
          <EmptyState
            icon={Bell}
            title="No notifications yet"
            description="When a ticket is created, assigned, updated, or resolved, structured notifications will appear here."
            className="py-12 sm:py-16"
          />
        ) : displayedNotifications.length === 0 ? (
          <EmptyState
            icon={CheckCircle2}
            title={filter === 'unread' ? 'No unread notifications' : 'No matching notifications'}
            description={
              filter === 'unread'
                ? 'You are all caught up! You have no unread notifications at this time.'
                : 'Try selecting All Categories to view all notifications.'
            }
            action={
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setFilter('all');
                  setCategoryFilter('All');
                }}
              >
                View All Notifications
              </Button>
            }
            className="py-12 sm:py-16"
          />
        ) : (
          <ul className="divide-y divide-gray-200">
            {displayedNotifications.map((notification) => (
              <NotificationItemCard
                key={notification.id}
                notification={notification}
                role={role}
                onMarkRead={markAsRead}
                onToggleRead={toggleRead}
                onOpenTicket={openTicketDrawer}
              />
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
