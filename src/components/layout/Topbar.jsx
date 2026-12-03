import React from 'react';
import { useLocation, Link } from 'react-router-dom';
import { Menu, Bell } from 'lucide-react';
import { useHelpdesk } from '../../context/useHelpdesk';
import { useAuth } from '../../context/useAuth';
import AccountDropdown from './AccountDropdown';
import NotificationDropdown from '../notifications/NotificationDropdown';

const routeTitles = {
  // End User
  '/': 'Dashboard',
  '/dashboard': 'Dashboard',
  '/create-ticket': 'Create Ticket',
  '/my-tickets': 'My Tickets',
  '/knowledge-base': 'IT Helpdesk Assistant',
  '/troubleshooting': 'IT Helpdesk Assistant',
  '/notifications': 'Notifications',
  '/profile': 'Account Settings',
  '/settings': 'Account Settings',
  '/settings/profile': 'Account Settings',

  // Super Admin
  '/super-admin': 'Super Admin Console',
  '/super-admin/dashboard': 'Super Admin Dashboard',
  '/super-admin/tickets': 'All Tickets Management',
  '/super-admin/admins': 'Administrator Accounts',
  '/super-admin/it-support': 'IT Support Team',
  '/super-admin/employees': 'Employees Directory',
  '/super-admin/categories': 'Categories & Subcategories',
  '/super-admin/companies': 'Companies & Organizations',
  '/super-admin/departments': 'Departments',
  '/super-admin/organizations': 'Organization Management',
  '/super-admin/organization': 'Organization Management',
  '/super-admin/knowledge-base': 'Knowledge Base',
  '/super-admin/reports': 'Reports & Analytics',
  '/super-admin/audit-logs': 'System Audit Logs',
  '/super-admin/settings': 'Global System Settings',
  '/super-admin/notifications': 'Notifications',
  '/super-admin/profile': 'Super Admin Profile',

  // Admin
  '/admin': 'Admin Console',
  '/admin/dashboard': 'Admin Operations Dashboard',
  '/admin/tickets': 'Ticket Queue',
  '/admin/employees': 'Employees Directory',
  '/admin/it-support': 'IT Support Team',
  '/admin/categories': 'Categories',
  '/admin/companies': 'Companies',
  '/admin/departments': 'Departments',
  '/admin/organizations': 'Organization Management',
  '/admin/organization': 'Organization Management',
  '/admin/knowledge-base': 'Knowledge Base',
  '/admin/reports': 'Reports & Analytics',
  '/admin/settings': 'Operational Settings',
  '/admin/notifications': 'Notifications',
  '/admin/profile': 'Admin Profile',

  // IT Support
  '/it-support': 'IT Support Console',
  '/it-support/dashboard': 'IT Support Dashboard',
  '/it-support/tickets': 'Assigned Work Queue',
  '/it-support/knowledge-base': 'Technical Knowledge Base',
  '/it-support/notifications': 'Notifications',
  '/it-support/profile': 'Technician Profile',
};

export default function Topbar({ onOpenMobileSidebar }) {
  const location = useLocation();
  const {
    notifications,
    unreadNotificationCount,
    markAsRead,
    markAllAsRead,
    refreshNotifications,
  } = useHelpdesk();
  const { role } = useAuth();

  // Determine current page title
  const currentTitle = routeTitles[location.pathname] || (
    (location.pathname.includes('/tickets/'))
      ? 'Ticket Details'
      : 'IT Helpdesk'
  );

  const getNotificationLink = () => {
    switch (role) {
      case 'super_admin':
        return '/super-admin/notifications';
      case 'admin':
        return '/admin/notifications';
      case 'it_support':
        return '/it-support/notifications';
      default:
        return '/notifications';
    }
  };

  return (
    <header className="h-16 bg-white border-b border-gray-200 sticky top-0 z-20 px-4 sm:px-6 flex items-center justify-between gap-3">
      {/* Left: Mobile menu toggle + Page title */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileSidebar}
          className="lg:hidden p-2 rounded-lg text-gray-500 hover:text-gray-700 hover:bg-gray-100 active:scale-90 transition-transform cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ed1c24] shrink-0"
          aria-label="Open sidebar navigation"
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
        </button>
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-bold text-gray-900 leading-tight truncate tracking-tight">
            {currentTitle}
          </h1>
        </div>
      </div>

      {/* Right: Notification icon & Profile button */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {role === 'it_support' ? (
          <NotificationDropdown
            notifications={notifications}
            unreadCount={unreadNotificationCount}
            role={role}
            viewAllPath="/it-support/notifications"
            onMarkRead={markAsRead}
            onMarkAllRead={markAllAsRead}
            onRefresh={refreshNotifications}
          />
        ) : (
          <Link
            to={getNotificationLink()}
            className="p-2 rounded-lg text-gray-500 hover:text-gray-700 hover:bg-gray-100 active:scale-90 transition-all cursor-pointer relative focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ed1c24]"
            aria-label={
              unreadNotificationCount > 0
                ? `View notifications (${unreadNotificationCount} unread)`
                : 'View notifications'
            }
            title="Notifications"
          >
            <Bell className="w-5 h-5" aria-hidden="true" />
            {unreadNotificationCount > 0 && (
              <span
                data-testid="notification-unread-dot"
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#ed1c24]"
              />
            )}
          </Link>
        )}

        {/* Profile Dropdown */}
        <AccountDropdown />
      </div>
    </header>
  );
}
