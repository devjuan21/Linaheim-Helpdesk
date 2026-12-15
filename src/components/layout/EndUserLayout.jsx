import React, { useState, useEffect } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import { useSidebar } from '../../context/SidebarContext';
import { useAssistant } from '../../context/AssistantContext';
import { useHelpdesk } from '../../context/useHelpdesk';
import { useAuth } from '../../context/useAuth';
import { getNotificationTicketsListPath } from '../../services/notificationService';
import TicketDetailDrawer from '../tickets/TicketDetailDrawer';

export default function EndUserLayout() {
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const { isCollapsed } = useSidebar();
  const { isOpen: isAssistantOpen } = useAssistant();
  const navigate = useNavigate();
  const { role } = useAuth();
  const { activeDrawerTicketId, closeTicketDrawer, refreshUserTickets } = useHelpdesk();

  useEffect(() => {
    if (!activeDrawerTicketId) return;
    const targetPath = getNotificationTicketsListPath({ ticket_id: activeDrawerTicketId }, role);
    closeTicketDrawer();
    if (targetPath) {
      navigate(targetPath);
    }
  }, [activeDrawerTicketId, role, closeTicketDrawer, navigate]);

  return (
    <div className="min-h-screen bg-[#f9fafb] flex flex-col antialiased">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[#ed1c24] focus:text-white focus:text-xs focus:font-semibold focus:shadow-md"
      >
        Skip to main content
      </a>

      {/* Sidebar Navigation */}
      <Sidebar
        isOpen={mobileSidebarOpen}
        onClose={() => setMobileSidebarOpen(false)}
      />

      {/* Main Content Area */}
      <div
        className={`${
          isCollapsed ? 'lg:pl-20' : 'lg:pl-64'
        } ${
          isAssistantOpen ? 'xl:pr-[380px]' : ''
        } flex flex-col flex-1 min-w-0 layout-transition-padding`}
      >
        <Topbar onOpenMobileSidebar={() => setMobileSidebarOpen(true)} />

        <main id="main-content" tabIndex={-1} className="flex-1 min-w-0 p-4 sm:p-6 w-full focus:outline-none">
          <Outlet />
        </main>
      </div>

      {/* Global Ticket Detail Side Panel (opened from Toast View & Notification Bell/Pages) */}
      <TicketDetailDrawer
        isOpen={Boolean(activeDrawerTicketId)}
        ticketId={activeDrawerTicketId}
        onClose={closeTicketDrawer}
        onTicketUpdated={() => refreshUserTickets && refreshUserTickets()}
      />
    </div>
  );
}
