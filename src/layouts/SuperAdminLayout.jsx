import React, { useState } from 'react';
import { Outlet } from 'react-router-dom';
import SuperAdminSidebar from './SuperAdminSidebar';
import Topbar from '../components/layout/Topbar';
import { useSidebar } from '../context/SidebarContext';
import { useAssistant } from '../context/AssistantContext';

export default function SuperAdminLayout() {
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const { isCollapsed } = useSidebar();
  const { isOpen: isAssistantOpen } = useAssistant();

  return (
    <div className="min-h-screen bg-[#f9fafb] flex flex-col antialiased">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[#ed1c24] focus:text-white focus:text-xs focus:font-semibold focus:shadow-md"
      >
        Skip to main content
      </a>

      {/* Dedicated Super Admin Sidebar Navigation */}
      <SuperAdminSidebar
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

        <main id="main-content" tabIndex={-1} className="flex-1 min-w-0 p-4 sm:p-6 w-full max-w-[1600px] mx-auto focus:outline-none">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

