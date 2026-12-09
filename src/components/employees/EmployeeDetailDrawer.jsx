import React, { useState, useEffect, useCallback, useRef, useId } from 'react';
import {
  X,
  ArrowLeft,
  User,
  Mail,
  Building2,
  Briefcase,
  Phone,
  Calendar,
  ShieldCheck,
  Edit2,
  UserX,
  UserCheck,
  Trash2,
  KeyRound,
  AlertCircle,
  ShieldAlert,
  RefreshCw,
  Ticket,
  Lock,
} from 'lucide-react';
import Button from '../ui/Button';
import StatusBadge from '../ui/StatusBadge';
import PriorityBadge from '../ui/PriorityBadge';
import { useAuth } from '../../context/useAuth';
import { supabase } from '../../utils/supabase';
import {
  subscribeToProfileChanges,
  subscribeToTicketChanges,
} from '../../services/realtimeService';

function getInitials(firstName, lastName, fullName, email) {
  const f = (firstName || '').trim();
  const l = (lastName || '').trim();
  if (f && l) return `${f[0]}${l[0]}`.toUpperCase();
  const name = (fullName || '').trim();
  if (name) {
    const parts = name.split(/\s+/);
    if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    return parts[0].slice(0, 2).toUpperCase();
  }
  if (email) return email[0].toUpperCase();
  return 'EM';
}

function getRoleLabel(roleSlug, fallbackName) {
  if (fallbackName) return fallbackName;
  switch (roleSlug) {
    case 'super_admin':
      return 'Super Admin';
    case 'admin':
      return 'Admin';
    case 'it_support':
      return 'IT Support';
    default:
      return 'End User';
  }
}

function getRoleBadgeStyle(roleSlug) {
  switch (roleSlug) {
    case 'super_admin':
      return 'bg-red-50 text-[#c1121f] border-red-200 font-semibold';
    case 'admin':
      return 'bg-rose-50 text-[#ed1c24] border-rose-200 font-semibold';
    case 'it_support':
      return 'bg-blue-50 text-blue-700 border-blue-200 font-medium';
    default:
      return 'bg-emerald-50 text-emerald-700 border-emerald-200 font-medium';
  }
}

function formatDate(isoString) {
  if (!isoString) return 'Not available';
  try {
    return new Date(isoString).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return String(isoString);
  }
}

function DrawerSkeleton() {
  return (
    <div className="p-5 sm:p-6 space-y-5 animate-pulse" aria-busy="true" aria-label="Loading employee details">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-lg border border-gray-200 bg-white">
        <div className="h-10 rounded bg-gray-200/80" />
        <div className="h-10 rounded bg-gray-200/80" />
        <div className="h-10 rounded bg-gray-200/80" />
        <div className="h-10 rounded bg-gray-200/80" />
      </div>
      <div className="h-28 rounded-lg bg-white border border-gray-200" />
      <div className="h-32 rounded-lg bg-white border border-gray-200" />
    </div>
  );
}

/**
 * Reusable Right-Side Employee Details Drawer.
 * Shared by Employees Directory and IT Support Team.
 * Loads live Supabase profile & activity records, enforces RBAC & company scoping,
 * and exposes authorized account management actions without exposing secrets.
 */
export default function EmployeeDetailDrawer({
  isOpen,
  employeeId,
  initialEmployee = null,
  refreshTrigger = 0,
  onClose,
  onEdit,
  onResetPassword,
  onToggleActive,
  onDelete,
  pendingActionId = null,
}) {
  const { profile: viewerProfile, role: viewerRole } = useAuth();
  const isSuperAdmin = viewerRole === 'super_admin';
  const isAdmin = viewerRole === 'admin';

  const titleId = useId();
  const drawerRef = useRef(null);
  const previousFocusRef = useRef(null);
  const onCloseRef = useRef(onClose);

  const [employee, setEmployee] = useState(null);
  const [recentTickets, setRecentTickets] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingTickets, setIsLoadingTickets] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [isUnauthorized, setIsUnauthorized] = useState(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return undefined;
    previousFocusRef.current = document.activeElement;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && onCloseRef.current) {
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    const frame = window.requestAnimationFrame(() => {
      if (drawerRef.current && !drawerRef.current.contains(document.activeElement)) {
        drawerRef.current.focus();
      }
    });

    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = 'unset';
      window.removeEventListener('keydown', handleKeyDown);
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus();
      }
    };
  }, [isOpen]);

  const loadEmployeeDetails = useCallback(async ({ silent = false } = {}) => {
    if (!isOpen || !employeeId) return;
    if (!silent) {
      setIsLoading(true);
      setLoadError(null);
      setIsUnauthorized(false);
      setEmployee(null);
      setRecentTickets([]);
    }

    try {
      let { data, error } = await supabase
        .from('profiles')
        .select(`
          id,
          employee_id,
          email,
          first_name,
          last_name,
          phone_number,
          role_id,
          department_id,
          company_id,
          avatar_url,
          is_active,
          created_at,
          roles:role_id ( id, name, slug ),
          departments:department_id ( id, name ),
          companies:company_id ( id, name, code )
        `)
        .eq('id', employeeId)
        .single();

      if (
        error &&
        (error.message?.includes('employee_id') ||
          error.code === '42703' ||
          error.code === 'PGRST204')
      ) {
        const fallback = await supabase
          .from('profiles')
          .select(`
            id,
            email,
            first_name,
            last_name,
            phone_number,
            role_id,
            department_id,
            company_id,
            avatar_url,
            is_active,
            created_at,
            roles:role_id ( id, name, slug ),
            departments:department_id ( id, name ),
            companies:company_id ( id, name, code )
          `)
          .eq('id', employeeId)
          .single();
        data = fallback.data;
        error = fallback.error;
      }

      if (error || !data) {
        setLoadError(error?.message || 'Employee record could not be found.');
        return;
      }

      // Enforce company isolation for non-Super-Admin administrators
      if (
        isAdmin &&
        !isSuperAdmin &&
        viewerProfile?.company_id &&
        data.company_id &&
        String(data.company_id) !== String(viewerProfile.company_id)
      ) {
        setIsUnauthorized(true);
        setLoadError('Access restricted: This employee belongs to a different organization.');
        return;
      }

      setEmployee(data);

      // Load recent ticket activity for this employee
      setIsLoadingTickets(true);
      try {
        const { data: ticketRows } = await supabase
          .from('tickets')
          .select('id, ticket_number, subject, status, priority, created_at')
          .or(`requester_id.eq.${employeeId},assigned_to.eq.${employeeId}`)
          .order('created_at', { ascending: false })
          .limit(6);
        setRecentTickets(ticketRows || []);
      } catch {
        setRecentTickets([]);
      } finally {
        if (!silent) setIsLoadingTickets(false);
      }
    } catch (err) {
      if (!silent) {
        setLoadError(err?.message || 'Failed to load employee details.');
      }
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [isOpen, employeeId, isAdmin, isSuperAdmin, viewerProfile?.company_id]);

  useEffect(() => {
    loadEmployeeDetails();
  }, [loadEmployeeDetails, refreshTrigger]);

  useEffect(() => {
    if (!isOpen || !employeeId) return undefined;
    const refreshSilently = () => loadEmployeeDetails({ silent: true });
    const unsubProfile = subscribeToProfileChanges(refreshSilently, {
      filter: `id=eq.${employeeId}`,
      debounceMs: 250,
    });
    const unsubTickets = subscribeToTicketChanges(refreshSilently, {
      debounceMs: 350,
    });
    return () => {
      unsubProfile();
      unsubTickets();
    };
  }, [isOpen, employeeId, loadEmployeeDetails]);

  if (!isOpen) return null;

  const record = employee || (!loadError && !isUnauthorized ? initialEmployee : null);
  const firstName = record?.first_name ?? record?.firstName ?? '';
  const lastName = record?.last_name ?? record?.lastName ?? '';
  const fullName =
    `${firstName} ${lastName}`.trim() ||
    record?.name ||
    record?.email ||
    'Employee Details';
  const email = record?.email || '—';
  const empId = record?.employee_id || record?.employeeId || null;
  const roleSlug = record?.roles?.slug || record?.role || 'end_user';
  const roleName = getRoleLabel(roleSlug, record?.roles?.name || record?.roleName);
  const departmentName = record?.departments?.name || record?.department || 'General';
  const companyName = record?.companies?.name || record?.company || 'Linaheim';
  const isActive =
    record?.is_active !== undefined
      ? record.is_active !== false
      : record?.isActive !== false;
  const avatarUrl = record?.avatar_url || record?.avatarUrl || null;
  const initials = getInitials(firstName, lastName, fullName, email);
  const jobPosition =
    record?.job_title ||
    (roleSlug === 'it_support' ? 'IT Support Specialist' : null);

  const isSelf = Boolean(record?.id && viewerProfile?.id && record.id === viewerProfile.id);
  const isTargetSuperAdmin = roleSlug === 'super_admin';
  const isTargetAdmin = roleSlug === 'admin';

  const canManageTarget =
    Boolean(employee) &&
    (isSuperAdmin || (isAdmin && !isTargetSuperAdmin && !isTargetAdmin));
  const canEdit = canManageTarget && typeof onEdit === 'function';
  const canResetPassword = canManageTarget && typeof onResetPassword === 'function';
  const canToggleActive = canManageTarget && !isSelf && typeof onToggleActive === 'function';
  const canDelete = canManageTarget && !isSelf && typeof onDelete === 'function';
  const isActionBusy = Boolean(pendingActionId && record?.id && pendingActionId === record.id);

  // Normalized object passed back to parent modal handlers
  const actionPayload = employee
    ? {
        ...employee,
        id: employee.id,
        firstName: employee.first_name || '',
        lastName: employee.last_name || '',
        first_name: employee.first_name || '',
        last_name: employee.last_name || '',
        name: fullName,
        email: employee.email,
        employeeId: employee.employee_id || null,
        employee_id: employee.employee_id || null,
        departmentId: employee.department_id,
        department_id: employee.department_id,
        companyId: employee.company_id,
        company_id: employee.company_id,
        role: roleSlug,
        roleName,
        isActive,
        is_active: isActive,
      }
    : null;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden flex justify-end">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-gray-900/40 backdrop-blur-[1px] transition-opacity duration-200 motion-reduce:transition-none"
        onClick={() => onCloseRef.current && onCloseRef.current()}
        aria-hidden="true"
      />

      {/* Slide-Over Employee Panel (500–650px desktop, full-screen mobile) */}
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative z-10 w-full md:w-[540px] lg:w-[600px] max-w-full h-full bg-white border-l border-gray-200 shadow-2xl flex flex-col min-h-0 focus:outline-none transition-transform duration-200 ease-out motion-reduce:transition-none"
      >
        {/* Fixed Header */}
        <header className="px-4 py-4 sm:px-6 border-b border-gray-200 bg-white flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onCloseRef.current && onCloseRef.current()}
              className="md:hidden mt-1 inline-flex items-center gap-1 text-xs font-semibold text-gray-600 hover:text-gray-900 shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back</span>
            </button>

            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={fullName}
                className="w-11 h-11 rounded-full object-cover border border-gray-200 shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-full bg-red-50 text-[#ed1c24] font-semibold text-sm flex items-center justify-center border border-red-200 shrink-0">
                {initials}
              </div>
            )}

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2
                  id={titleId}
                  className="text-base sm:text-lg font-bold text-gray-900 leading-tight truncate"
                >
                  {isLoading && !record ? 'Loading employee...' : fullName}
                </h2>
                {isSelf && (
                  <span className="px-1.5 py-0.5 text-[10px] rounded bg-gray-100 text-gray-600 font-medium">
                    You
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {empId && (
                  <span className="font-mono text-[11px] font-semibold text-gray-800 bg-gray-100 border border-gray-200 px-2 py-0.5 rounded-[4px]">
                    {empId}
                  </span>
                )}
                {record && (
                  <>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-[4px] text-[11px] border ${getRoleBadgeStyle(
                        roleSlug
                      )}`}
                    >
                      {roleName}
                    </span>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-[4px] text-[11px] font-semibold border ${
                        isActive
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-gray-100 text-gray-600 border-gray-200'
                      }`}
                    >
                      {isActive ? 'Active' : 'Inactive'}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onCloseRef.current && onCloseRef.current()}
            aria-label="Close employee details"
            className="p-2 -mr-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ed1c24]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto min-h-0 bg-[#f9fafb]">
          {isLoading ? (
            <DrawerSkeleton />
          ) : loadError || !employee ? (
            <div className="p-6 sm:p-10 text-center space-y-4">
              <div className="w-11 h-11 rounded-full bg-red-50 border border-red-100 flex items-center justify-center mx-auto">
                {isUnauthorized ? (
                  <ShieldAlert className="w-5 h-5 text-[#ed1c24]" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-5 h-5 text-[#ed1c24]" aria-hidden="true" />
                )}
              </div>
              <div className="space-y-1 max-w-sm mx-auto">
                <p className="text-sm font-semibold text-gray-900">
                  {isUnauthorized ? 'Access Restricted' : 'Unable to load employee'}
                </p>
                <p className="text-xs text-gray-600 leading-relaxed">{loadError}</p>
              </div>
              <div className="flex items-center justify-center gap-2">
                {!isUnauthorized && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    icon={RefreshCw}
                    onClick={loadEmployeeDetails}
                  >
                    Retry
                  </Button>
                )}
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => onCloseRef.current && onCloseRef.current()}
                >
                  Close Panel
                </Button>
              </div>
            </div>
          ) : (
            <div className="p-4 sm:p-6 space-y-5">
              {/* Authorized Account Actions */}
              <section className="bg-white border border-gray-200 rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                    Account Actions
                  </h3>
                  {!canManageTarget && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-gray-500">
                      <Lock className="w-3 h-3" aria-hidden="true" />
                      Protected Account
                    </span>
                  )}
                </div>

                {canManageTarget ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {canEdit && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        icon={Edit2}
                        disabled={isActionBusy}
                        onClick={() => onEdit(actionPayload)}
                      >
                        Edit Employee
                      </Button>
                    )}

                    {canResetPassword && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        icon={KeyRound}
                        disabled={isActionBusy}
                        onClick={() => onResetPassword(actionPayload)}
                      >
                        Reset Password
                      </Button>
                    )}

                    {canToggleActive && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        icon={isActive ? UserX : UserCheck}
                        disabled={isActionBusy}
                        onClick={() => onToggleActive(actionPayload)}
                        className={
                          isActive
                            ? 'text-amber-700 border-amber-200 hover:bg-amber-50'
                            : 'text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                        }
                      >
                        {isActionBusy
                          ? 'Updating...'
                          : isActive
                          ? 'Deactivate Account'
                          : 'Activate Account'}
                      </Button>
                    )}

                    {canDelete && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        icon={Trash2}
                        disabled={isActionBusy}
                        onClick={() => onDelete(actionPayload)}
                        className="text-[#c1121f] border-red-200 hover:bg-red-50"
                      >
                        Delete Account
                      </Button>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-gray-500">
                    {isTargetSuperAdmin
                      ? 'Super Admin accounts cannot be modified or deleted by Admin accounts.'
                      : 'You have read-only access to this account record.'}
                  </p>
                )}
              </section>

              {/* Employee Information */}
              <section className="bg-white border border-gray-200 rounded-lg p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-gray-400" aria-hidden="true" />
                  Employee Information
                </h3>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 text-xs">
                  <div>
                    <dt className="text-gray-500">Full Name</dt>
                    <dd className="font-semibold text-gray-900 mt-0.5">{fullName}</dd>
                  </div>
                  <div>
                    <dt className="text-gray-500 flex items-center gap-1">
                      <Mail className="w-3 h-3 text-gray-400" aria-hidden="true" />
                      Email Address
                    </dt>
                    <dd className="font-mono text-gray-800 mt-0.5 break-all">{email}</dd>
                  </div>
                  <div>
                    <dt className="text-gray-500">Employee ID</dt>
                    <dd className="font-mono font-medium text-gray-900 mt-0.5">
                      {empId || 'Not assigned'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-gray-500">Department</dt>
                    <dd className="font-medium text-gray-900 mt-0.5">{departmentName}</dd>
                  </div>
                  <div>
                    <dt className="text-gray-500 flex items-center gap-1">
                      <Building2 className="w-3 h-3 text-gray-400" aria-hidden="true" />
                      Company
                    </dt>
                    <dd className="font-medium text-gray-900 mt-0.5">{companyName}</dd>
                  </div>
                  {jobPosition && (
                    <div>
                      <dt className="text-gray-500 flex items-center gap-1">
                        <Briefcase className="w-3 h-3 text-gray-400" aria-hidden="true" />
                        Job Position
                      </dt>
                      <dd className="font-medium text-gray-900 mt-0.5">{jobPosition}</dd>
                    </div>
                  )}
                  {record?.phone_number && (
                    <div>
                      <dt className="text-gray-500 flex items-center gap-1">
                        <Phone className="w-3 h-3 text-gray-400" aria-hidden="true" />
                        Phone Number
                      </dt>
                      <dd className="font-mono text-gray-800 mt-0.5">{record.phone_number}</dd>
                    </div>
                  )}
                  <div>
                    <dt className="text-gray-500 flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-gray-400" aria-hidden="true" />
                      Account Created
                    </dt>
                    <dd className="font-medium text-gray-800 mt-0.5 tabular-nums">
                      {formatDate(record?.created_at || record?.createdAt)}
                    </dd>
                  </div>
                </dl>
              </section>

              {/* Account Information */}
              <section className="bg-white border border-gray-200 rounded-lg p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-gray-400" aria-hidden="true" />
                  Account Information
                </h3>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 text-xs">
                  <div>
                    <dt className="text-gray-500">Account Status</dt>
                    <dd className="mt-1">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-[4px] text-[11px] font-semibold border ${
                          isActive
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-gray-100 text-gray-600 border-gray-200'
                        }`}
                      >
                        {isActive ? 'Active' : 'Inactive'}
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-gray-500">Assigned Role</dt>
                    <dd className="mt-1">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-[4px] text-[11px] border ${getRoleBadgeStyle(
                          roleSlug
                        )}`}
                      >
                        {roleName}
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-gray-500">Profile Identifier</dt>
                    <dd className="font-mono text-[11px] text-gray-600 mt-0.5 break-all">
                      {record?.id}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-gray-500">Directory Scope</dt>
                    <dd className="font-medium text-gray-800 mt-0.5">
                      {record?.companies?.code
                        ? `${companyName} (${record.companies.code})`
                        : companyName}
                    </dd>
                  </div>
                </dl>
              </section>

              {/* Recent Account Ticket Activity */}
              <section className="bg-white border border-gray-200 rounded-lg p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 flex items-center gap-1.5">
                  <Ticket className="w-3.5 h-3.5 text-gray-400" aria-hidden="true" />
                  Recent Ticket Activity
                </h3>
                {isLoadingTickets ? (
                  <p className="text-xs text-gray-500 py-2">Loading recent activity...</p>
                ) : recentTickets.length === 0 ? (
                  <p className="text-xs text-gray-500 py-2">
                    No ticket activity recorded for this account yet.
                  </p>
                ) : (
                  <div className="divide-y divide-gray-100">
                    {recentTickets.map((t) => (
                      <div key={t.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-gray-800">
                              {t.ticket_number || t.id.slice(0, 8)}
                            </span>
                            <StatusBadge status={t.status} />
                            <PriorityBadge priority={t.priority} />
                          </div>
                          <p className="text-gray-700 font-medium truncate mt-0.5" title={t.subject}>
                            {t.subject}
                          </p>
                        </div>
                        <span className="text-[11px] text-gray-400 whitespace-nowrap tabular-nums">
                          {formatDate(t.created_at)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
