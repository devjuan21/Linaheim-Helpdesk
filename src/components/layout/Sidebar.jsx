import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  PlusCircle,
  Ticket,
  Bot,
  Settings,
  X,
  Menu,
} from 'lucide-react';
import LinaheimLogo from '../ui/LinaheimLogo';
import { useSidebar } from '../../context/SidebarContext';

const navigationItems = [
  { name: 'Dashboard', to: '/dashboard', icon: LayoutDashboard },
  { name: 'Create Ticket', to: '/create-ticket', icon: PlusCircle },
  { name: 'My Tickets', to: '/my-tickets', icon: Ticket },
  { name: 'IT Helpdesk Assistant', to: '/knowledge-base', icon: Bot },
];

export default function Sidebar({ isOpen, onClose }) {
  const location = useLocation();
  const { isCollapsed, toggleCollapsed } = useSidebar();
  const isSettingsActive = location.pathname === '/profile' || location.pathname.startsWith('/settings');

  const navLinkClasses = ({ isActive }) => {
    const base =
      'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors duration-150 active:scale-[0.98] group relative overflow-hidden';
    if (isActive) {
      return `${base} bg-red-50 text-[#ed1c24] font-semibold border-l-4 border-[#ed1c24] pl-2`;
    }
    return `${base} text-gray-600 hover:text-gray-900 hover:bg-gray-100/80`;
  };

  const renderSidebarContent = (collapsed) => (
    <div className="flex flex-col h-full bg-white border-r border-gray-200">
      {/* Brand Header */}
      <div className="h-16 flex items-center justify-between px-3.5 border-b border-gray-100 shrink-0 relative overflow-hidden">
        <NavLink
          to="/"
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

      {/* Main Navigation Links */}
      <div className="flex-1 px-3 py-4 space-y-1 overflow-y-auto overflow-x-hidden">
        <div
          className={`px-3 overflow-hidden whitespace-nowrap sidebar-section-transition ${
            collapsed
              ? 'opacity-0 max-h-0 py-0 -translate-x-2 pointer-events-none'
              : 'opacity-100 max-h-6 pb-2 text-[11px] font-semibold tracking-wider text-gray-400 uppercase translate-x-0'
          }`}
        >
          End User Portal
        </div>
        <div
          className={`mx-1 border-t border-gray-100 sidebar-section-transition ${
            collapsed ? 'my-1 opacity-100 max-h-1' : 'my-0 opacity-0 max-h-0 overflow-hidden'
          }`}
          aria-hidden="true"
        />

        {navigationItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.name}
              to={item.to}
              end={item.end}
              onClick={onClose}
              className={navLinkClasses}
              title={collapsed ? item.name : undefined}
            >
              {({ isActive }) => (
                <>
                  <div className="w-5 h-5 flex items-center justify-center shrink-0">
                    <Icon
                      className={`w-5 h-5 shrink-0 transition-colors ${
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
                    {item.name}
                  </span>
                  <div
                    role="tooltip"
                    className={`absolute left-full ml-3 px-2.5 py-1.5 bg-gray-900 text-white text-xs font-medium rounded-md shadow-lg whitespace-nowrap opacity-0 pointer-events-none z-50 transition-opacity duration-150 ${
                      collapsed ? 'group-hover:opacity-100' : 'hidden'
                    }`}
                  >
                    {item.name}
                    <div className="absolute top-1/2 -left-1 -translate-y-1/2 w-2 h-2 bg-gray-900 rotate-45 pointer-events-none" />
                  </div>
                </>
              )}
            </NavLink>
          );
        })}
      </div>

      {/* Settings (below sidebar main navigation) */}
      <div className="p-3 border-t border-gray-100 bg-white space-y-1 shrink-0">
        <NavLink
          to="/settings"
          onClick={onClose}
          className={({ isActive }) => navLinkClasses({ isActive: isActive || isSettingsActive })}
          title={collapsed ? 'Settings' : undefined}
        >
          {({ isActive }) => {
            const active = isActive || isSettingsActive;
            return (
              <>
                <div className="w-5 h-5 flex items-center justify-center shrink-0">
                  <Settings
                    className={`w-5 h-5 shrink-0 transition-colors ${
                      active ? 'text-[#ed1c24]' : 'text-gray-400 group-hover:text-gray-600'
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
                  Settings
                </span>
                <div
                  role="tooltip"
                  className={`absolute left-full ml-3 px-2.5 py-1.5 bg-gray-900 text-white text-xs font-medium rounded-md shadow-lg whitespace-nowrap opacity-0 pointer-events-none z-50 transition-opacity duration-150 ${
                    collapsed ? 'group-hover:opacity-100' : 'hidden'
                  }`}
                >
                  Settings
                  <div className="absolute top-1/2 -left-1 -translate-y-1/2 w-2 h-2 bg-gray-900 rotate-45 pointer-events-none" />
                </div>
              </>
            );
          }}
        </NavLink>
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
