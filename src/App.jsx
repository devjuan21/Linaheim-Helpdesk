import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { AuthProvider, getRoleHomePath } from './context/AuthContext';
import { HelpdeskProvider } from './context/HelpdeskContext';
import { useHelpdesk } from './context/useHelpdesk';
import { SidebarProvider } from './context/SidebarContext';
import { AssistantProvider } from './context/AssistantContext';
import { ToastProvider } from './context/ToastContext';
import { ThemeProvider } from './context/ThemeContext';
import ProtectedRoute from './components/auth/ProtectedRoute';
import { useAuth } from './context/useAuth';
import LinaheimLogo from './components/ui/LinaheimLogo';
import ErrorBoundary from './components/ui/ErrorBoundary';
import FloatingHelpdeskAssistant from './components/assistant/FloatingHelpdeskAssistant';

// Auth Views
import Login from './pages/auth/Login';
import ForgotPassword from './pages/auth/ForgotPassword';
import SetNewPassword from './pages/auth/SetNewPassword';

// Layouts
import SuperAdminLayout from './layouts/SuperAdminLayout';
import AdminLayout from './layouts/AdminLayout';
import ITSupportLayout from './layouts/ITSupportLayout';
import EndUserLayout from './components/layout/EndUserLayout';

// Dashboards
import SuperAdminDashboard from './pages/super-admin/SuperAdminDashboard';
import AdminDashboard from './pages/admin/AdminDashboard';
import ITSupportDashboard from './pages/it-support/ITSupportDashboard';
import Dashboard from './pages/end-user/Dashboard';

// Shared & Specific Pages
import CreateTicket from './pages/end-user/CreateTicket';
import MyTickets from './pages/end-user/MyTickets';
import TicketDetails from './pages/end-user/TicketDetails';
import KnowledgeBase from './pages/end-user/KnowledgeBase';
import Notifications from './pages/end-user/Notifications';
import MyProfile from './pages/end-user/MyProfile';

// Management Views
import SuperAdminAdminsManagement from './pages/super-admin/SuperAdminAdminsManagement';
import SuperAdminKnowledgeBase from './pages/super-admin/SuperAdminKnowledgeBase';
import SuperAdminAuditLogs from './pages/super-admin/SuperAdminAuditLogs';
import AdminTicketManagement from './pages/admin/AdminTicketManagement';
import AdminTicketDetails from './pages/admin/AdminTicketDetails';
import AdminEmployeesManagement from './pages/admin/AdminEmployeesManagement';
import AdminITSupportManagement from './pages/admin/AdminITSupportManagement';
import AdminCategoriesManagement from './pages/admin/AdminCategoriesManagement';
import AdminOrganizationsManagement from './pages/admin/AdminOrganizationsManagement';
import AdminReportsAnalytics from './pages/admin/AdminReportsAnalytics';
import AdminSystemSettings from './pages/admin/AdminSystemSettings';
import ITSupportTickets from './pages/it-support/ITSupportTickets';
import ITSupportTicketWorkspace from './pages/it-support/ITSupportTicketWorkspace';
import ITSupportNotifications from './pages/it-support/ITSupportNotifications';

/**
 * Root role-based gateway router.
 * Evaluates the user's authoritative database role and routes to their dedicated realm.
 */
function RootGateway() {
  const { isAuthenticated, role, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-4">
        <div className="flex flex-col items-center gap-4 animate-in fade-in duration-200">
          <LinaheimLogo imgSize="w-14 h-14" />
          <div className="flex items-center gap-2 text-sm font-medium text-gray-500">
            <div className="w-2 h-2 rounded-full bg-[#c1121f] animate-ping" />
            <span>Resolving authorized dashboard...</span>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  const destination = getRoleHomePath(role);
  return <Navigate to={destination} replace />;
}

function HelpdeskRouterBridge() {
  const navigate = useNavigate();
  const { registerNavigator } = useHelpdesk();
  useEffect(() => {
    registerNavigator(navigate);
    return () => registerNavigator(null);
  }, [navigate, registerNavigator]);
  return null;
}

export default function App() {
  return (
    <ThemeProvider>
    <AuthProvider>
      <HelpdeskProvider>
        <SidebarProvider>
        <AssistantProvider>
        <ToastProvider>
          <BrowserRouter>
            <HelpdeskRouterBridge />
            <ErrorBoundary
              title="Application View Error"
              message="An unexpected display error occurred on this page. Click Retry to recover cleanly."
            >
              <Routes>
            {/* Public Auth Routes */}
            <Route path="/login" element={<Login />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />

            {/* Mandatory Set New Password Route */}
            <Route
              path="/set-new-password"
              element={
                <ProtectedRoute>
                  <SetNewPassword />
                </ProtectedRoute>
              }
            />

            {/* Root Gateway (Dynamic role-based home redirection) */}
            <Route path="/" element={<RootGateway />} />

            {/* ======================================================= */}
            {/* 1. SUPER ADMIN REALM (Full System Access & Governance) */}
            {/* ======================================================= */}
            <Route
              path="/super-admin"
              element={
                <ProtectedRoute allowedRoles={['super_admin']}>
                  <SuperAdminLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<Navigate to="/super-admin/dashboard" replace />} />
              <Route path="dashboard" element={<SuperAdminDashboard />} />
              <Route path="tickets" element={<AdminTicketManagement />} />
              <Route path="tickets/:ticketId" element={<AdminTicketDetails />} />
              <Route path="admins" element={<SuperAdminAdminsManagement />} />
              <Route path="employees" element={<AdminEmployeesManagement />} />
              <Route path="it-support" element={<AdminITSupportManagement />} />
              <Route path="categories" element={<AdminCategoriesManagement />} />
              <Route path="knowledge-base" element={<SuperAdminKnowledgeBase />} />
              <Route path="organizations" element={<AdminOrganizationsManagement />} />
              <Route path="organization" element={<Navigate to="/super-admin/organizations" replace />} />
              <Route path="companies" element={<Navigate to="/super-admin/organizations?tab=companies" replace />} />
              <Route path="departments" element={<Navigate to="/super-admin/organizations?tab=departments" replace />} />
              <Route path="reports" element={<AdminReportsAnalytics />} />
              <Route path="audit-logs" element={<SuperAdminAuditLogs />} />
              <Route path="settings" element={<AdminSystemSettings />} />
              <Route path="notifications" element={<Notifications />} />
              <Route path="profile" element={<MyProfile />} />
            </Route>

            {/* ======================================================= */}
            {/* 2. ADMIN REALM (Operational Management)                 */}
            {/* ======================================================= */}
            <Route
              path="/admin"
              element={
                <ProtectedRoute allowedRoles={['admin']}>
                  <AdminLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<Navigate to="/admin/dashboard" replace />} />
              <Route path="dashboard" element={<AdminDashboard />} />
              <Route path="tickets" element={<AdminTicketManagement />} />
              <Route path="tickets/:ticketId" element={<AdminTicketDetails />} />
              <Route path="employees" element={<AdminEmployeesManagement />} />
              <Route path="it-support" element={<AdminITSupportManagement />} />
              <Route path="categories" element={<AdminCategoriesManagement />} />
              <Route path="knowledge-base" element={<SuperAdminKnowledgeBase />} />
              <Route path="organizations" element={<AdminOrganizationsManagement />} />
              <Route path="organization" element={<Navigate to="/admin/organizations" replace />} />
              <Route path="companies" element={<Navigate to="/admin/organizations?tab=companies" replace />} />
              <Route path="departments" element={<Navigate to="/admin/organizations?tab=departments" replace />} />
              <Route path="reports" element={<AdminReportsAnalytics />} />
              <Route path="audit-logs" element={<SuperAdminAuditLogs />} />
              <Route path="settings" element={<AdminSystemSettings />} />
              <Route path="notifications" element={<Notifications />} />
              <Route path="profile" element={<MyProfile />} />
            </Route>

            {/* ======================================================= */}
            {/* 3. IT SUPPORT REALM (Technical Queue & Work Notes)       */}
            {/* ======================================================= */}
            <Route
              path="/it-support"
              element={
                <ProtectedRoute allowedRoles={['it_support']}>
                  <ITSupportLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<Navigate to="/it-support/dashboard" replace />} />
              <Route path="dashboard" element={<ITSupportDashboard />} />
              <Route path="tickets" element={<ITSupportTickets />} />
              <Route path="tickets/:ticketId" element={<ITSupportTicketWorkspace />} />
              <Route path="create-ticket" element={<CreateTicket />} />
              <Route path="knowledge-base" element={<KnowledgeBase />} />
              <Route path="notifications" element={<ITSupportNotifications />} />
              <Route path="profile" element={<MyProfile />} />
            </Route>

            {/* ======================================================= */}
            {/* 4. END-USER REALM (Self-Service Ticket Portal)          */}
            {/* ======================================================= */}
            <Route
              path="/"
              element={
                <ProtectedRoute allowedRoles={['end_user']}>
                  <EndUserLayout />
                </ProtectedRoute>
              }
            >
              <Route path="dashboard" element={<Dashboard />} />
              <Route path="create-ticket" element={<CreateTicket />} />
              <Route path="my-tickets" element={<MyTickets />} />
              <Route path="my-tickets/:ticketId" element={<TicketDetails />} />
              <Route path="tickets/:ticketId" element={<TicketDetails />} />
              <Route path="knowledge-base" element={<KnowledgeBase />} />
              <Route path="troubleshooting" element={<KnowledgeBase />} />
              <Route path="notifications" element={<Notifications />} />
              <Route path="profile" element={<MyProfile />} />
              <Route path="settings" element={<MyProfile />} />
              <Route path="settings/profile" element={<MyProfile />} />
            </Route>

            {/* Catch-all */}
            <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </ErrorBoundary>
            <FloatingHelpdeskAssistant />
          </BrowserRouter>
        </ToastProvider>
        </AssistantProvider>
        </SidebarProvider>
      </HelpdeskProvider>
    </AuthProvider>
    </ThemeProvider>
  );
}
