import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  Ticket,
  Bell,
  Users,
  ShieldAlert,
  Layers,
  BookOpen,
  Building2,
  BarChart3,
  ScrollText,
  Sliders,
  X,
  Menu,
} from 'lucide-react';
import LinaheimLogo from '../components/ui/LinaheimLogo';
import { useSidebar } from '../context/SidebarContext';

export default function AdminSidebar({ isOpen, onClose }) {
  const { isCollapsed, toggleCollapsed } = useSidebar();

  const navLinkClasses = ({ isActive }) => {
    const base =
      'flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors duration-150 active:scale-[0.98] group relative overflow-hidden';
    if (isActive) {
      return `${base} bg-[#FFF1F2] text-[#C1121F] font-semibold border-l-4 border-[#ED1C24] pl-2`;
    }
    return `${base} text-[#64748B] hover:text-[#C1121F] hover:bg-[#FEF2F2]`;
  };

  const renderSidebarContent = (collapsed) => (
    <div className="flex flex-col h-full bg-white border-r border-gray-200">
      {/* Brand Header */}
      <div className="h-16 flex items-center justify-between px-3.5 border-b border-gray-100 shrink-0 relative overflow-hidden">
        <NavLink
          to="/admin/dashboard"
          className={`flex items-center active:scale-95 sidebar-header-transition shrink-0 ${
            collapsed ? 'w-full justify-center' : 'gap-2.5 justify-start'
          }`}
          onClick={onClose}
          title={collapsed ? 'Linaheim IT Helpdesk' : undefined}
        >
          <LinaheimLogo collapsed={collapsed} />
        </NavLink>
        <button
          type="button"
          onClick={toggleCollapsed}
          className={`hidden lg:flex p-2 rounded-lg text-gray-500 hover:text-gray-900 hover:bg-gray-100 active:scale-90 transition-all cursor-pointer shrink-0 ${
            collapsed
              ? 'opacity-0 max-w-0 p-0 overflow-hidden pointer-events-none'
              : 'opacity-100 max-w-[40px]'
          }`}
          aria-label="Collapse sidebar"
          title="Collapse sidebar"
        >
          <Menu className="w-5 h-5" />
        </button>
        {/* Mobile close button */}
        <button
          type="button"
          onClick={onClose}
          className="lg:hidden p-1.5 rounded-lg text-gray-500 hover:text-gray-700 hover:bg-gray-100 active:scale-90 transition-transform cursor-pointer"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Minimized Sidebar Toggle Button */}
      <div
        className={`hidden lg:flex items-center justify-center sidebar-section-transition ${
          collapsed
            ? 'opacity-100 max-h-12 py-2 border-b border-gray-100'
            : 'opacity-0 max-h-0 py-0 overflow-hidden border-transparent pointer-events-none'
        }`}
      >
        <button
          type="button"
          onClick={toggleCollapsed}
          className="p-2 rounded-lg text-gray-500 hover:text-gray-900 hover:bg-gray-100 active:scale-90 transition-colors cursor-pointer"
          aria-label="Expand sidebar"
          title="Expand sidebar"
        >
          <Menu className="w-5 h-5" />
        </button>
      </div>

      {/* Main Navigation Sections */}
      <div className="flex-1 px-3 py-3 space-y-4 overflow-y-auto overflow-x-hidden">
        {/* GROUP 1: OVERVIEW */}
        <div className="space-y-0.5">
          <div
            className={`px-3 overflow-hidden whitespace-nowrap sidebar-section-transition ${
              collapsed
                ? 'opacity-0 max-h-0 py-0 -translate-x-2 pointer-events-none'
                : 'opacity-100 max-h-6 pb-1 text-[10px] font-bold tracking-wider text-gray-400 uppercase translate-x-0'
            }`}
          >
            Overview
          </div>
          <div
            className={`mx-1 border-t border-gray-100 sidebar-section-transition ${
              collapsed ? 'my-1 opacity-100 max-h-1' : 'my-0 opacity-0 max-h-0 overflow-hidden'
            }`}
            aria-hidden="true"
          />

          <NavLink
            to="/admin/dashboard"
            end
            onClick={onClose}
            className={navLinkClasses}
            title={collapsed ? 'Dashboard' : undefined}
          >
            {({ isActive }) => (
              <>
                <div className="w-5 h-5 flex items-center justify-center shrink-0">
                  <LayoutDashboard
                    className={`w-4 h-4 shrink-0 transition-colors ${
                      isActive ? 'text-[#ed1c24]' : 'text-gray-400 group-hover:text-gray-600'
                    }`}
                  />
                </div>
                <span
                  className={`whitespace-nowrap overflow-hidden sidebar-label-transition ${
                    collapsed
                      ? 'opacity-0 -translate-x-2 max-w-0 pointer-events-none'
                      : 'opacity-100 translate-x-0 max-w-[180px]'
                  }`}
                >
                  Dashboard
                </span>
                <div
                  role="tooltip"
                  className={`absolute left-full ml-3 px-2.5 py-1.5 bg-gray-900 text-white text-xs font-medium rounded-md shadow-lg whitespace-nowrap opacity-0 pointer-events-none z-50 transition-opacity duration-150 ${
                    collapsed ? 'group-hover:opacity-100' : 'hidden'
                  }`}
                >
                  Dashboard
                  <div className="absolute top-1/2 -left-1 -translate-y-1/2 w-2 h-2 bg-gray-900 rotate-45 pointer-events-none" />
                </div>
              </>
            )}
          </NavLink>

          <NavLink
            to="/admin/tickets"
            onClick={onClose}
            className={navLinkClasses}
            title={collapsed ? 'Ticket Queue' : undefined}
          >
            {({ isActive }) => (
              <>
                <div className="w-5 h-5 flex items-center justify-center shrink-0">
                  <Ticket
                    className={`w-4 h-4 shrink-0 transition-colors ${
                      isActive ? 'text-[#ed1c24]' : 'text-gray-400 group-hover:text-gray-600'
                    }`}
                  />
                </div>
                <span
                  className={`whitespace-nowrap overflow-hidden sidebar-label-transition ${
                    collapsed
                      ? 'opacity-0 -translate-x-2 max-w-0 pointer-events-none'
                      : 'opacity-100 translate-x-0 max-w-[180px]'
                  }`}
                >
                  Ticket Queue
                </span>
                <div
                  role="tooltip"
                  className={`absolute left-full ml-3 px-2.5 py-1.5 bg-gray-900 text-white text-xs font-medium rounded-md shadow-lg whitespace-nowrap opacity-0 pointer-events-none z-50 transition-opacity duration-150 ${
                    collapsed ? 'group-hover:opacity-100' : 'hidden'
                  }`}
                >
                  Ticket Queue
                  <div className="absolute top-1/2 -left-1 -translate-y-1/2 w-2 h-2 bg-gray-900 rotate-45 pointer-events-none" />
                </div>
              </>
            )}
          </NavLink>

          <NavLink
            to="/admin/notifications"
            onClick={onClose}
            className={navLinkClasses}
            title={collapsed ? 'Notifications' : undefined}
          >
            {({ isActive }) => (
              <>
                <div className="w-5 h-5 flex items-center justify-center shrink-0">
                  <Bell
                    className={`w-4 h-4 shrink-0 transition-colors ${
                      isActive ? 'text-[#ed1c24]' : 'text-gray-400 group-hover:text-gray-600'
                    }`}
                  />
                </div>
                <span
                  className={`whitespace-nowrap overflow-hidden sidebar-label-transition ${
                    collapsed
                      ? 'opacity-0 -translate-x-2 max-w-0 pointer-events-none'
                      : 'opacity-100 translate-x-0 max-w-[180px]'
                  }`}
                >
                  Notifications
                </span>
                <div
                  role="tooltip"
                  className={`absolute left-full ml-3 px-2.5 py-1.5 bg-gray-900 text-white text-xs font-medium rounded-md shadow-lg whitespace-nowrap opacity-0 pointer-events-none z-50 transition-opacity duration-150 ${
                    collapsed ? 'group-hover:opacity-100' : 'hidden'
                  }`}
                >
                  Notifications
                  <div className="absolute top-1/2 -left-1 -translate-y-1/2 w-2 h-2 bg-gray-900 rotate-45 pointer-events-none" />
                </div>
              </>
            )}
          </NavLink>
        </div>

        {/* GROUP 2: ACCESS & IDENTITY */}
        <div className="space-y-0.5">
          <div
            className={`px-3 overflow-hidden whitespace-nowrap sidebar-section-transition ${
              collapsed
                ? 'opacity-0 max-h-0 py-0 -translate-x-2 pointer-events-none'
                : 'opacity-100 max-h-6 pb-1 text-[10px] font-bold tracking-wider text-gray-400 uppercase translate-x-0'
            }`}
          >
            Access &amp; Identity
          </div>
          <div
            className={`mx-1 border-t border-gray-100 sidebar-section-transition ${
              collapsed ? 'my-1 opacity-100 max-h-1' : 'my-0 opacity-0 max-h-0 overflow-hidden'
            }`}
            aria-hidden="true"
          />

          <NavLink
            to="/admin/employees"
            onClick={onClose}
            className={navLinkClasses}
            title={collapsed ? 'Employees Directory' : undefined}
          >
            {({ isActive }) => (
              <>
                <div className="w-5 h-5 flex items-center justify-center shrink-0">
                  <Users
                    className={`w-4 h-4 shrink-0 transition-colors ${
                      isActive ? 'text-[#ed1c24]' : 'text-gray-400 group-hover:text-gray-600'
                    }`}
                  />
                </div>
                <span
                  className={`whitespace-nowrap overflow-hidden sidebar-label-transition ${
                    collapsed
                      ? 'opacity-0 -translate-x-2 max-w-0 pointer-events-none'
                      : 'opacity-100 translate-x-0 max-w-[180px]'
                  }`}
                >
                  Employees Directory
                </span>
                <div
                  role="tooltip"
                  className={`absolute left-full ml-3 px-2.5 py-1.5 bg-gray-900 text-white text-xs font-medium rounded-md shadow-lg whitespace-nowrap opacity-0 pointer-events-none z-50 transition-opacity duration-150 ${
                    collapsed ? 'group-hover:opacity-100' : 'hidden'
                  }`}
                >
                  Employees Directory
                  <div className="absolute top-1/2 -left-1 -translate-y-1/2 w-2 h-2 bg-gray-900 rotate-45 pointer-events-none" />
                </div>
              </>
            )}
          </NavLink>

          <NavLink
            to="/admin/it-support"
            onClick={onClose}
            className={navLinkClasses}
            title={collapsed ? 'IT Support Team' : undefined}
          >
            {({ isActive }) => (
              <>
                <div className="w-5 h-5 flex items-center justify-center shrink-0">
                  <ShieldAlert
                    className={`w-4 h-4 shrink-0 transition-colors ${
                      isActive ? 'text-[#ed1c24]' : 'text-gray-400 group-hover:text-gray-600'
                    }`}
                  />
                </div>
                <span
                  className={`whitespace-nowrap overflow-hidden sidebar-label-transition ${
                    collapsed
                      ? 'opacity-0 -translate-x-2 max-w-0 pointer-events-none'
                      : 'opacity-100 translate-x-0 max-w-[180px]'
                  }`}
                >
                  IT Support Team
                </span>
                <div
                  role="tooltip"
                  className={`absolute left-full ml-3 px-2.5 py-1.5 bg-gray-900 text-white text-xs font-medium rounded-md shadow-lg whitespace-nowrap opacity-0 pointer-events-none z-50 transition-opacity duration-150 ${
                    collapsed ? 'group-hover:opacity-100' : 'hidden'
                  }`}
                >
                  IT Support Team
                  <div className="absolute top-1/2 -left-1 -translate-y-1/2 w-2 h-2 bg-gray-900 rotate-45 pointer-events-none" />
                </div>
              </>
            )}
          </NavLink>

        </div>

        {/* GROUP 3: SERVICE & STRUCTURE */}
        <div className="space-y-0.5">
          <div
            className={`px-3 overflow-hidden whitespace-nowrap sidebar-section-transition ${
              collapsed
                ? 'opacity-0 max-h-0 py-0 -translate-x-2 pointer-events-none'
                : 'opacity-100 max-h-6 pb-1 text-[10px] font-bold tracking-wider text-gray-400 uppercase translate-x-0'
            }`}
          >
            Service &amp; Structure
          </div>
          <div
            className={`mx-1 border-t border-gray-100 sidebar-section-transition ${
              collapsed ? 'my-1 opacity-100 max-h-1' : 'my-0 opacity-0 max-h-0 overflow-hidden'
            }`}
            aria-hidden="true"
          />

          <NavLink
            to="/admin/categories"
            onClick={onClose}
            className={navLinkClasses}
            title={collapsed ? 'Categories' : undefined}
          >
            {({ isActive }) => (
              <>
                <div className="w-5 h-5 flex items-center justify-center shrink-0">
                  <Layers
                    className={`w-4 h-4 shrink-0 transition-colors ${
                      isActive ? 'text-[#ed1c24]' : 'text-gray-400 group-hover:text-gray-600'
                    }`}
                  />
                </div>
                <span
                  className={`whitespace-nowrap overflow-hidden sidebar-label-transition ${
                    collapsed
                      ? 'opacity-0 -translate-x-2 max-w-0 pointer-events-none'
                      : 'opacity-100 translate-x-0 max-w-[180px]'
                  }`}
                >
                  Categories
                </span>
                <div
                  role="tooltip"
                  className={`absolute left-full ml-3 px-2.5 py-1.5 bg-gray-900 text-white text-xs font-medium rounded-md shadow-lg whitespace-nowrap opacity-0 pointer-events-none z-50 transition-opacity duration-150 ${
                    collapsed ? 'group-hover:opacity-100' : 'hidden'
                  }`}
                >
                  Categories
                  <div className="absolute top-1/2 -left-1 -translate-y-1/2 w-2 h-2 bg-gray-900 rotate-45 pointer-events-none" />
                </div>
              </>
            )}
          </NavLink>

          <NavLink
            to="/admin/organizations"
            onClick={onClose}
            className={navLinkClasses}
            title={collapsed ? 'Organization' : undefined}
          >
            {({ isActive }) => (
              <>
                <div className="w-5 h-5 flex items-center justify-center shrink-0">
                  <Building2
                    className={`w-4 h-4 shrink-0 transition-colors ${
                      isActive ? 'text-[#ed1c24]' : 'text-gray-400 group-hover:text-gray-600'
                    }`}
                  />
                </div>
                <span
                  className={`whitespace-nowrap overflow-hidden sidebar-label-transition ${
                    collapsed
                      ? 'opacity-0 -translate-x-2 max-w-0 pointer-events-none'
                      : 'opacity-100 translate-x-0 max-w-[180px]'
                  }`}
                >
                  Organization
                </span>
                <div
                  role="tooltip"
                  className={`absolute left-full ml-3 px-2.5 py-1.5 bg-gray-900 text-white text-xs font-medium rounded-md shadow-lg whitespace-nowrap opacity-0 pointer-events-none z-50 transition-opacity duration-150 ${
                    collapsed ? 'group-hover:opacity-100' : 'hidden'
                  }`}
                >
                  Organization
                  <div className="absolute top-1/2 -left-1 -translate-y-1/2 w-2 h-2 bg-gray-900 rotate-45 pointer-events-none" />
                </div>
              </>
            )}
          </NavLink>

          <NavLink
            to="/admin/knowledge-base"
            onClick={onClose}
            className={navLinkClasses}
            title={collapsed ? 'Knowledge Base' : undefined}
          >
            {({ isActive }) => (
              <>
                <div className="w-5 h-5 flex items-center justify-center shrink-0">
                  <BookOpen
                    className={`w-4 h-4 shrink-0 transition-colors ${
                      isActive ? 'text-[#ed1c24]' : 'text-gray-400 group-hover:text-gray-600'
                    }`}
                  />
                </div>
                <span
                  className={`whitespace-nowrap overflow-hidden sidebar-label-transition ${
                    collapsed
                      ? 'opacity-0 -translate-x-2 max-w-0 pointer-events-none'
                      : 'opacity-100 translate-x-0 max-w-[180px]'
                  }`}
                >
                  Knowledge Base
                </span>
                <div
                  role="tooltip"
                  className={`absolute left-full ml-3 px-2.5 py-1.5 bg-gray-900 text-white text-xs font-medium rounded-md shadow-lg whitespace-nowrap opacity-0 pointer-events-none z-50 transition-opacity duration-150 ${
                    collapsed ? 'group-hover:opacity-100' : 'hidden'
                  }`}
                >
                  Knowledge Base
                  <div className="absolute top-1/2 -left-1 -translate-y-1/2 w-2 h-2 bg-gray-900 rotate-45 pointer-events-none" />
                </div>
              </>
            )}
          </NavLink>
        </div>

        {/* GROUP 4: GOVERNANCE & AUDIT */}
        <div className="space-y-0.5">
          <div
            className={`px-3 overflow-hidden whitespace-nowrap sidebar-section-transition ${
              collapsed
                ? 'opacity-0 max-h-0 py-0 -translate-x-2 pointer-events-none'
                : 'opacity-100 max-h-6 pb-1 text-[10px] font-bold tracking-wider text-gray-400 uppercase translate-x-0'
            }`}
          >
            Governance &amp; Audit
          </div>
          <div
            className={`mx-1 border-t border-gray-100 sidebar-section-transition ${
              collapsed ? 'my-1 opacity-100 max-h-1' : 'my-0 opacity-0 max-h-0 overflow-hidden'
            }`}
            aria-hidden="true"
          />

          <NavLink
            to="/admin/reports"
            onClick={onClose}
            className={navLinkClasses}
            title={collapsed ? 'Reports & Analytics' : undefined}
          >
            {({ isActive }) => (
              <>
                <div className="w-5 h-5 flex items-center justify-center shrink-0">
                  <BarChart3
                    className={`w-4 h-4 shrink-0 transition-colors ${
                      isActive ? 'text-[#ed1c24]' : 'text-gray-400 group-hover:text-gray-600'
                    }`}
                  />
                </div>
                <span
                  className={`whitespace-nowrap overflow-hidden sidebar-label-transition ${
                    collapsed
                      ? 'opacity-0 -translate-x-2 max-w-0 pointer-events-none'
                      : 'opacity-100 translate-x-0 max-w-[180px]'
                  }`}
                >
                  Reports & Analytics
                </span>
                <div
                  role="tooltip"
                  className={`absolute left-full ml-3 px-2.5 py-1.5 bg-gray-900 text-white text-xs font-medium rounded-md shadow-lg whitespace-nowrap opacity-0 pointer-events-none z-50 transition-opacity duration-150 ${
                    collapsed ? 'group-hover:opacity-100' : 'hidden'
                  }`}
                >
                  Reports & Analytics
                  <div className="absolute top-1/2 -left-1 -translate-y-1/2 w-2 h-2 bg-gray-900 rotate-45 pointer-events-none" />
                </div>
              </>
            )}
          </NavLink>

          <NavLink
            to="/admin/audit-logs"
            onClick={onClose}
            className={navLinkClasses}
            title={collapsed ? 'Audit Logs' : undefined}
          >
            {({ isActive }) => (
              <>
                <div className="w-5 h-5 flex items-center justify-center shrink-0">
                  <ScrollText
                    className={`w-4 h-4 shrink-0 transition-colors ${
                      isActive ? 'text-[#ed1c24]' : 'text-gray-400 group-hover:text-gray-600'
                    }`}
                  />
                </div>
                <span
                  className={`whitespace-nowrap overflow-hidden sidebar-label-transition ${
                    collapsed
                      ? 'opacity-0 -translate-x-2 max-w-0 pointer-events-none'
                      : 'opacity-100 translate-x-0 max-w-[180px]'
                  }`}
                >
                  Audit Logs
                </span>
                <div
                  role="tooltip"
                  className={`absolute left-full ml-3 px-2.5 py-1.5 bg-gray-900 text-white text-xs font-medium rounded-md shadow-lg whitespace-nowrap opacity-0 pointer-events-none z-50 transition-opacity duration-150 ${
                    collapsed ? 'group-hover:opacity-100' : 'hidden'
                  }`}
                >
                  Audit Logs
                  <div className="absolute top-1/2 -left-1 -translate-y-1/2 w-2 h-2 bg-gray-900 rotate-45 pointer-events-none" />
                </div>
              </>
            )}
          </NavLink>

          <NavLink
            to="/admin/settings"
            onClick={onClose}
            className={navLinkClasses}
            title={collapsed ? 'Operational Settings' : undefined}
          >
            {({ isActive }) => (
              <>
                <div className="w-5 h-5 flex items-center justify-center shrink-0">
                  <Sliders
                    className={`w-4 h-4 shrink-0 transition-colors ${
                      isActive ? 'text-[#ed1c24]' : 'text-gray-400 group-hover:text-gray-600'
                    }`}
                  />
                </div>
                <span
                  className={`whitespace-nowrap overflow-hidden sidebar-label-transition ${
                    collapsed
                      ? 'opacity-0 -translate-x-2 max-w-0 pointer-events-none'
                      : 'opacity-100 translate-x-0 max-w-[180px]'
                  }`}
                >
                  Operational Settings
                </span>
                <div
                  role="tooltip"
                  className={`absolute left-full ml-3 px-2.5 py-1.5 bg-gray-900 text-white text-xs font-medium rounded-md shadow-lg whitespace-nowrap opacity-0 pointer-events-none z-50 transition-opacity duration-150 ${
                    collapsed ? 'group-hover:opacity-100' : 'hidden'
                  }`}
                >
                  Operational Settings
                  <div className="absolute top-1/2 -left-1 -translate-y-1/2 w-2 h-2 bg-gray-900 rotate-45 pointer-events-none" />
                </div>
              </>
            )}
          </NavLink>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop fixed sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col ${
          isCollapsed ? 'lg:w-20' : 'lg:w-64'
        } lg:shrink-0 lg:fixed lg:inset-y-0 z-30 sidebar-transition-width`}
      >
        {renderSidebarContent(isCollapsed)}
      </aside>

      {/* Mobile drawer overlay */}
      {isOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="fixed inset-0 bg-gray-600/50 backdrop-blur-xs transition-opacity duration-300"
            onClick={onClose}
            aria-hidden="true"
          />
          <div className="fixed inset-y-0 left-0 w-64 max-w-xs shadow-xl z-50">
            {renderSidebarContent(false)}
          </div>
        </div>
      )}
    </>
  );
}
