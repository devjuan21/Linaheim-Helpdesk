import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Search,
  UserPlus,
  RefreshCw,
  AlertTriangle,
  Trash2,
  ChevronLeft,
  ChevronRight,
  X
} from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import { useAuth } from '../../context/useAuth';
import { useToast } from '../../context/useToast';
import {
  fetchDirectoryUsers,
  adminSetUserActiveStatus,
  adminDeleteUser,
  fetchProvisioningMetadata,
  adminUpdateUserAccount,
  adminInitiatePasswordReset,
} from '../../services/authService';
import AccountProvisioningModal from '../../components/auth/AccountProvisioningModal';
import EmployeeDetailDrawer from '../../components/employees/EmployeeDetailDrawer';
import { subscribeToProfileChanges } from '../../services/realtimeService';

export default function AdminEmployeesManagement() {
  const { profile, role } = useAuth();
  const isSuperAdmin = role === 'super_admin';
  const isAdmin = role === 'admin';

  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [departmentFilter, setDepartmentFilter] = useState('All');
  const [companyFilter, setCompanyFilter] = useState('All');

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;

  // Toast notifications
  const { toast } = useToast();
  const setFeedback = useCallback((f) => {
    if (!f) return;
    if (f.type === 'success') toast.success(f.message);
    else if (f.type === 'error') toast.error(f.message);
    else if (f.type === 'warning') toast.warning(f.message);
    else toast.info(f.message || String(f));
  }, [toast]);
  const [pendingActionId, setPendingActionId] = useState(null);

  // Modals state
  const [isProvisionModalOpen, setIsProvisionModalOpen] = useState(false);

  // Right-side Employee Details Drawer state
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(null);
  const [selectedEmployeeSummary, setSelectedEmployeeSummary] = useState(null);
  const [drawerRefreshKey, setDrawerRefreshKey] = useState(0);

  // Edit Account Modal
  const [editCandidate, setEditCandidate] = useState(null);
  const [editForm, setEditForm] = useState({
    firstName: '',
    lastName: '',
    departmentId: '',
    companyId: '',
    roleSlug: '',
  });
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Password Reset Confirmation Modal
  const [resetCandidate, setResetCandidate] = useState(null);
  const [isSendingReset, setIsSendingReset] = useState(false);

  // Deletion Modal (Super Admin only)
  const [deleteCandidate, setDeleteCandidate] = useState(null);
  const [deleteReason, setDeleteReason] = useState('');

  const loadData = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setIsLoading(true);
      setLoadError(null);
    }
    try {
      const [userRes, metaRes] = await Promise.all([
        fetchDirectoryUsers(),
        fetchProvisioningMetadata(),
      ]);

      if (userRes.data) {
        const scopedUsers =
          isAdmin && !isSuperAdmin && profile?.company_id
            ? userRes.data.filter(
                (u) => String(u.companyId ?? u.company_id ?? '') === String(profile.company_id)
              )
            : userRes.data;
        setEmployees(scopedUsers);
        if (silent) setLoadError(null);
      } else if (userRes.error && !silent) {
        setEmployees([]);
        setLoadError(userRes.error.message || 'Failed to load user directory.');
        setFeedback({ type: 'error', message: userRes.error.message || 'Failed to load user directory.' });
      }

      if (metaRes.departments) setDepartments(metaRes.departments);
      if (metaRes.companies) setCompanies(metaRes.companies);
    } catch (err) {
      if (!silent) {
        setEmployees([]);
        setLoadError(err?.message || 'Failed to load user directory.');
      }
    } finally {
      if (!silent) {
        setIsLoading(false);
      }
    }
  }, [isAdmin, isSuperAdmin, profile?.company_id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const unsubscribe = subscribeToProfileChanges(
      () => {
        loadData({ silent: true });
      },
      { debounceMs: 300 }
    );
    return () => unsubscribe();
  }, [loadData]);

  const handleOpenEmployeeDrawer = (user) => {
    setSelectedEmployeeId(user.id);
    setSelectedEmployeeSummary(user);
  };

  // Open Edit Account Modal
  const handleOpenEdit = (user) => {
    setEditCandidate(user);
    setEditForm({
      firstName: user.firstName || '',
      lastName: user.lastName || '',
      departmentId: user.departmentId ? String(user.departmentId) : '',
      companyId: user.companyId ? String(user.companyId) : '',
      roleSlug: user.role || 'end_user',
      supportLevel: user.supportLevel === 'L2' || user.support_level === 'L2' ? 'L2' : 'L1',
    });
  };

  // Save Account Edit
  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editCandidate) return;

    setIsSavingEdit(true);
    setFeedback(null);
    try {
      const payload = {
        targetUserId: editCandidate.id,
        firstName: editForm.firstName.trim(),
        lastName: editForm.lastName.trim(),
        departmentId: editForm.departmentId ? parseInt(editForm.departmentId, 10) : null,
        companyId: editForm.companyId ? parseInt(editForm.companyId, 10) : null,
        roleSlug: isSuperAdmin ? editForm.roleSlug : null,
        supportLevel: (isSuperAdmin ? editForm.roleSlug : editCandidate.role) === 'it_support'
          ? editForm.supportLevel
          : null,
      };

      const { error } = await adminUpdateUserAccount(payload);
      if (error) {
        setFeedback({ type: 'error', message: error.message || 'Failed to update account information.' });
      } else {
        setFeedback({
          type: 'success',
          message: `Account details for ${editForm.firstName} ${editForm.lastName} updated successfully.`,
        });
        setEditCandidate(null);
        loadData();
        setDrawerRefreshKey((k) => k + 1);
      }
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Initiate Password Reset
  const handleConfirmPasswordReset = async () => {
    if (!resetCandidate) return;
    setIsSendingReset(true);
    setFeedback(null);
    try {
      const { error } = await adminInitiatePasswordReset({ email: resetCandidate.email });
      if (error) {
        setFeedback({ type: 'error', message: error.message || 'Failed to send password reset link.' });
      } else {
        setFeedback({
          type: 'success',
          message: `A secure password reset link has been dispatched to ${resetCandidate.email}.`,
        });
        setResetCandidate(null);
      }
    } finally {
      setIsSendingReset(false);
    }
  };

  // Toggle Active / Deactivated
  const handleToggleActive = async (user) => {
    setPendingActionId(user.id);
    setFeedback(null);
    try {
      const { error } = await adminSetUserActiveStatus({
        targetUserId: user.id,
        isActive: !user.isActive,
        reason: `Account status toggled by ${profile?.email}`,
      });

      if (error) {
        setFeedback({ type: 'error', message: error.message });
      } else {
        setEmployees((prev) =>
          prev.map((e) => (e.id === user.id ? { ...e, isActive: !e.isActive } : e))
        );
        setDrawerRefreshKey((k) => k + 1);
        setFeedback({
          type: 'success',
          message: `Account for ${user.name} has been ${user.isActive ? 'deactivated' : 'reactivated'}.`,
        });
      }
    } finally {
      setPendingActionId(null);
    }
  };

  // Permanent Delete (Super Admin and Admin [except Super Admin accounts])
  const handleConfirmDelete = async () => {
    if (!deleteCandidate) return;
    setPendingActionId(deleteCandidate.id);
    try {
      const { error } = await adminDeleteUser({
        targetUserId: deleteCandidate.id,
        reason:
          deleteReason.trim() ||
          `${isSuperAdmin ? 'Super Admin' : 'Admin'} deletion from management console`,
      });

      if (error) {
        setFeedback({ type: 'error', message: error.message });
      } else {
        setEmployees((prev) => prev.filter((e) => e.id !== deleteCandidate.id));
        if (selectedEmployeeId === deleteCandidate.id) {
          setSelectedEmployeeId(null);
          setSelectedEmployeeSummary(null);
        }
        setFeedback({
          type: 'success',
          message: `Account ${deleteCandidate.name} was permanently removed. Ticket attribution preserved as SET NULL.`,
        });
        setDeleteCandidate(null);
        setDeleteReason('');
      }
    } finally {
      setPendingActionId(null);
    }
  };

  // Filter accounts
  const filteredEmployees = employees.filter((e) => {
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const n = (e.name || '').toLowerCase();
      const fn = (e.firstName || '').toLowerCase();
      const ln = (e.lastName || '').toLowerCase();
      const em = (e.email || '').toLowerCase();
      const empId = (e.employeeId || e.employee_id || '').toLowerCase();
      const d = (e.department || '').toLowerCase();
      const c = (e.company || '').toLowerCase();
      if (!n.includes(q) && !fn.includes(q) && !ln.includes(q) && !em.includes(q) && !empId.includes(q) && !d.includes(q) && !c.includes(q)) {
        return false;
      }
    }
    if (roleFilter !== 'All' && e.role !== roleFilter) return false;
    if (statusFilter !== 'All') {
      const targetActive = statusFilter === 'active';
      if (e.isActive !== targetActive) return false;
    }
    if (departmentFilter !== 'All' && e.department !== departmentFilter) return false;
    if (companyFilter !== 'All' && e.company !== companyFilter) return false;
    return true;
  });

  // Pagination calculation
  const totalItems = filteredEmployees.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const startIndex = (currentPage - 1) * pageSize;
  const paginatedEmployees = filteredEmployees.slice(startIndex, startIndex + pageSize);

  const getRoleBadgeStyle = (roleSlug) => {
    switch (roleSlug) {
      case 'super_admin':
        return 'bg-[#FFF1F2] text-[#C1121F] border-[#FECACA] font-semibold';
      case 'admin':
        return 'bg-red-50 text-[#c1121f] border-red-200 font-semibold';
      case 'it_support':
        return 'bg-blue-50 text-blue-700 border-blue-200 font-semibold';
      case 'end_user':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200 font-semibold';
      default:
        return 'bg-gray-100 text-gray-700 border-gray-200';
    }
  };

  const getInitials = (name, email) => {
    const clean = (name || '').trim();
    if (clean) {
      const parts = clean.split(/\s+/);
      if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
      return clean.slice(0, 2).toUpperCase();
    }
    return (email || 'U')[0].toUpperCase();
  };

  const formatCreatedDate = (iso) => {
    if (!iso) return 'N/A';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'N/A';
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    roleFilter !== 'All' ||
    statusFilter !== 'All' ||
    departmentFilter !== 'All' ||
    companyFilter !== 'All';

  const handleClearFilters = () => {
    setSearchQuery('');
    setRoleFilter('All');
    setStatusFilter('All');
    setDepartmentFilter('All');
    setCompanyFilter('All');
    setCurrentPage(1);
  };

  const selectClass =
    'h-9 px-2.5 border border-gray-200 rounded-[6px] text-xs font-medium bg-white text-gray-800 focus:outline-none focus:border-[#ed1c24] transition-colors cursor-pointer';

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900 tracking-tight">Employees Directory</h1>
          <p className="text-xs text-gray-600 mt-0.5">
            Manage registered employee accounts, roles, and access status.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="secondary"
            size="sm"
            onClick={loadData}
            disabled={isLoading}
            icon={RefreshCw}
            className="h-9"
          >
            Refresh
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setIsProvisionModalOpen(true)}
            icon={UserPlus}
            className="h-9 bg-[#ed1c24] hover:bg-[#c1121f] text-white"
          >
            Create Account
          </Button>
        </div>
      </div>

      {/* Compact Search & Filter Toolbar */}
      <Card noPadding className="p-3.5 bg-white border border-gray-200 rounded-[8px]">
        <div className="flex flex-col xl:flex-row xl:items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              placeholder="Search by Employee ID, name, email, department, or company..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Search employees"
              className="w-full h-9 pl-9 pr-3 border border-gray-200 rounded-[6px] text-xs text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-[#ed1c24]"
            />
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
            {/* Role Filter */}
            <select
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Filter by role"
              className={selectClass}
            >
              <option value="All">All Roles</option>
              <option value="end_user">End User</option>
              <option value="it_support">IT Support</option>
              <option value="admin">Admin</option>
              {isSuperAdmin && <option value="super_admin">Super Admin</option>}
            </select>

            {/* Department Filter */}
            <select
              value={departmentFilter}
              onChange={(e) => {
                setDepartmentFilter(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Filter by department"
              className={selectClass}
            >
              <option value="All">All Departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.name}>{d.name}</option>
              ))}
            </select>

            {/* Company Filter */}
            <select
              value={companyFilter}
              onChange={(e) => {
                setCompanyFilter(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Filter by company"
              className={selectClass}
            >
              <option value="All">All Companies</option>
              {companies.map((c) => (
                <option key={c.id} value={c.name}>{c.name}</option>
              ))}
            </select>

            {/* Status Filter */}
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Filter by status"
              className={selectClass}
            >
              <option value="All">All Statuses</option>
              <option value="active">Active Only</option>
              <option value="deactivated">Inactive Only</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="inline-flex items-center justify-center gap-1 h-9 px-2.5 rounded-[6px] border border-gray-200 bg-gray-50 hover:bg-gray-100 text-xs font-medium text-gray-700 cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        <div className="mt-2.5 pt-2 border-t border-gray-100 flex items-center justify-between text-[11px] text-gray-500">
          <span className="tabular-nums">
            Showing <strong className="text-gray-900">{totalItems}</strong> of{' '}
            <strong className="text-gray-900">{employees.length}</strong> account(s)
          </span>
          {totalPages > 1 && (
            <span className="tabular-nums">
              Page {currentPage} of {totalPages}
            </span>
          )}
        </div>
      </Card>

      {/* Directory Table */}
      <Card noPadding className="bg-white border border-gray-200 rounded-[8px] overflow-hidden">
        {isLoading ? (
          <div className="py-16 text-center text-xs text-gray-500 flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-[#ed1c24]" aria-hidden="true" />
            <span>Loading registered accounts...</span>
          </div>
        ) : loadError ? (
          <div className="p-10 text-center space-y-3">
            <AlertTriangle className="w-7 h-7 text-[#c1121f] mx-auto" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-gray-900">Unable to load Employees Directory</p>
              <p className="text-xs text-[#c1121f]">{loadError}</p>
            </div>
            <Button type="button" variant="secondary" size="sm" onClick={loadData}>
              Retry
            </Button>
          </div>
        ) : paginatedEmployees.length === 0 ? (
          <div className="p-12 text-center space-y-2.5">
            <Users className="w-8 h-8 text-gray-300 mx-auto" aria-hidden="true" />
            <p className="text-sm font-semibold text-gray-800">No accounts found</p>
            <p className="text-xs text-gray-500">
              {hasActiveFilters
                ? 'Try adjusting your search criteria or filters.'
                : 'No employee accounts have been registered yet.'}
            </p>
            {hasActiveFilters && (
              <Button type="button" variant="secondary" size="sm" onClick={handleClearFilters}>
                Clear Filters
              </Button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop & Tablet Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#f9fafb] text-gray-500 uppercase tracking-wider text-[10px] font-semibold border-b border-gray-200">
                  <tr>
                    <th className="py-3 px-4 whitespace-nowrap">Employee ID</th>
                    <th className="py-3 px-4">Name</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Department &amp; Company</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 whitespace-nowrap">Date Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {paginatedEmployees.map((user) => {
                    const isSelf = user.id === profile?.id;
                    const empId = user.employeeId || user.employee_id;
                    const initials = getInitials(user.name, user.email);

                    return (
                      <tr
                        key={user.id}
                        tabIndex={0}
                        onClick={() => handleOpenEmployeeDrawer(user)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleOpenEmployeeDrawer(user);
                          }
                        }}
                        className="hover:bg-gray-50/80 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ed1c24] focus:bg-red-50/40"
                      >
                        {/* 1. Employee ID */}
                        <td className="py-3 px-4 align-middle whitespace-nowrap">
                          {empId ? (
                            <span className="font-mono text-[11px] font-semibold text-gray-800 bg-gray-100 border border-gray-200 px-2 py-0.5 rounded-[4px]">
                              {empId}
                            </span>
                          ) : (
                            <span className="text-gray-400 font-mono text-[11px]">—</span>
                          )}
                        </td>

                        {/* 2. Name & Email */}
                        <td className="py-3 px-4 align-middle">
                          <div className="flex items-center gap-3 min-w-0">
                            {user.avatarUrl || user.avatar_url ? (
                              <img
                                src={user.avatarUrl || user.avatar_url}
                                alt={user.name}
                                className="w-8 h-8 rounded-full object-cover border border-gray-200 shrink-0"
                              />
                            ) : (
                              <div className="w-8 h-8 rounded-full bg-red-50 text-[#ed1c24] font-semibold text-xs flex items-center justify-center border border-red-200 shrink-0">
                                {initials}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-semibold text-gray-900 truncate">
                                  {user.name}
                                </span>
                                {isSelf && (
                                  <span className="px-1.5 py-0.5 text-[10px] rounded bg-gray-100 text-gray-600 font-medium">
                                    You
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] font-mono text-gray-500 truncate">
                                {user.email}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* 2. Role */}
                        <td className="py-3 px-4 align-middle whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-[4px] text-[11px] border ${getRoleBadgeStyle(
                              user.role
                            )}`}
                          >
                            {user.roleName || user.role}
                          </span>
                        </td>

                        {/* 3. Department & Company */}
                        <td className="py-3 px-4 align-middle">
                          <div className="font-medium text-gray-900">
                            {user.department || 'General'}
                          </div>
                          <div className="text-[11px] text-gray-500">
                            {user.company || 'Linaheim'}
                          </div>
                        </td>

                        {/* 4. Account Status */}
                        <td className="py-3 px-4 align-middle whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-[4px] text-[11px] font-semibold border ${
                              user.isActive
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-gray-100 text-gray-600 border-gray-200'
                            }`}
                          >
                            {user.isActive ? 'Active' : 'Inactive'}
                          </span>
                        </td>

                        {/* 5. Date Created */}
                        <td className="py-3 px-4 align-middle text-gray-600 text-[11px] whitespace-nowrap tabular-nums">
                          {formatCreatedDate(user.createdAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Compact Cards (<768px) */}
            <div className="md:hidden divide-y divide-gray-100">
              {paginatedEmployees.map((user) => {
                const empId = user.employeeId || user.employee_id;
                const initials = getInitials(user.name, user.email);

                return (
                  <div
                    key={user.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleOpenEmployeeDrawer(user)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleOpenEmployeeDrawer(user);
                      }
                    }}
                    className="p-4 space-y-3 hover:bg-gray-50/80 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ed1c24]"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-red-50 text-[#ed1c24] font-semibold text-xs flex items-center justify-center border border-red-200 shrink-0">
                          {initials}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-gray-900 truncate">
                            {user.name}
                          </div>
                          <div className="text-[11px] font-mono text-gray-500 truncate">
                            {empId ? `${empId} • ` : ''}
                            {user.email}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-[4px] text-[10px] font-semibold border shrink-0 ${
                          user.isActive
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-gray-100 text-gray-600 border-gray-200'
                        }`}
                      >
                        {user.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-[4px] text-[11px] border ${getRoleBadgeStyle(
                          user.role
                        )}`}
                      >
                        {user.roleName || user.role}
                      </span>
                      <span className="text-[11px] text-gray-500">
                        {user.department || 'General'} • {user.company || 'Linaheim'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-gray-500 pt-2 border-t border-gray-100">
                      <span className="tabular-nums">Created {formatCreatedDate(user.createdAt)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* Pagination Bar */}
        {totalItems > 0 && (
          <div className="p-3.5 border-t border-gray-200 bg-[#f9fafb] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-gray-500">
            <div className="tabular-nums">
              Showing <span className="font-semibold text-gray-900">{startIndex + 1}</span> to{' '}
              <span className="font-semibold text-gray-900">{Math.min(startIndex + pageSize, totalItems)}</span> of{' '}
              <span className="font-semibold text-gray-900">{totalItems}</span> registered accounts
            </div>

            <div className="flex items-center gap-1">
              <Button
                variant="secondary"
                size="sm"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span className="ml-1">Previous</span>
              </Button>

              <div className="px-2 text-xs font-semibold text-gray-700 tabular-nums">
                Page {currentPage} of {totalPages}
              </div>

              <Button
                variant="secondary"
                size="sm"
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1"
              >
                <span className="mr-1">Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Right-Side Employee Details Drawer */}
      <EmployeeDetailDrawer
        isOpen={Boolean(selectedEmployeeId)}
        employeeId={selectedEmployeeId}
        initialEmployee={selectedEmployeeSummary}
        refreshTrigger={drawerRefreshKey}
        onClose={() => {
          setSelectedEmployeeId(null);
          setSelectedEmployeeSummary(null);
        }}
        onEdit={(emp) => handleOpenEdit(emp)}
        onResetPassword={(emp) => setResetCandidate(emp)}
        onToggleActive={(emp) => handleToggleActive(emp)}
        onDelete={(emp) => setDeleteCandidate(emp)}
        pendingActionId={pendingActionId}
      />

      {/* Edit Account Modal */}
      {editCandidate && (
        <Modal
          isOpen={true}
          onClose={() => setEditCandidate(null)}
          title="Edit Account Information"
        >
          <form onSubmit={handleSaveEdit} className="space-y-4 text-xs">
            <div className="p-3 bg-gray-50 border border-gray-200 rounded-[8px] text-gray-600 flex items-center justify-between">
              <div>
                Updating account for: <strong>{editCandidate.email}</strong>
              </div>
              {(editCandidate.employeeId || editCandidate.employee_id) && (
                <span className="font-mono text-xs font-bold text-gray-800 bg-white border border-gray-300 px-2 py-0.5 rounded">
                  {editCandidate.employeeId || editCandidate.employee_id}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-gray-800 mb-1">First Name</label>
                <input
                  type="text"
                  required
                  value={editForm.firstName}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, firstName: e.target.value }))}
                  className="w-full p-2 border border-gray-300 rounded-lg text-xs focus:outline-none focus:border-[#ed1c24]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-800 mb-1">Surname</label>
                <input
                  type="text"
                  required
                  value={editForm.lastName}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, lastName: e.target.value }))}
                  className="w-full p-2 border border-gray-300 rounded-lg text-xs focus:outline-none focus:border-[#ed1c24]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-gray-800 mb-1">Department</label>
                <select
                  value={editForm.departmentId}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, departmentId: e.target.value }))}
                  className="w-full p-2 border border-gray-300 rounded-lg text-xs bg-white text-gray-800"
                >
                  <option value="">-- Select Department --</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-800 mb-1">Company</label>
                <select
                  value={editForm.companyId}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, companyId: e.target.value }))}
                  className="w-full p-2 border border-gray-300 rounded-lg text-xs bg-white text-gray-800"
                >
                  <option value="">-- Select Company --</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Role Modification (Super Admin Only) */}
            {isSuperAdmin && (
              <div>
                <label className="block text-xs font-semibold text-gray-800 mb-1">
                  System Role (Super Admin Privilege)
                </label>
                <select
                  value={editForm.roleSlug}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, roleSlug: e.target.value }))}
                  className="w-full p-2 border border-gray-300 rounded-lg text-xs bg-white text-gray-800"
                >
                  <option value="end_user">End User</option>
                  <option value="it_support">IT Support</option>
                  <option value="admin">Admin</option>
                  {editCandidate.role === 'super_admin' && <option value="super_admin">Super Admin</option>}
                </select>
                <p className="text-[10px] text-gray-400 mt-1">
                  Server-side authorization triggers will audit role changes.
                </p>
              </div>
            )}

            {(isSuperAdmin ? editForm.roleSlug : editCandidate.role) === 'it_support' && (
              <div>
                <label className="block text-xs font-semibold text-gray-800 mb-1">
                  IT Support Level
                </label>
                <select
                  value={editForm.supportLevel}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, supportLevel: e.target.value }))}
                  className="w-full p-2 border border-gray-300 rounded-lg text-xs bg-white text-gray-800"
                >
                  <option value="L1">Level 1 (L1) — Frontline Support</option>
                  <option value="L2">Level 2 (L2) — Escalation & Specialist</option>
                </select>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
              <Button type="button" variant="secondary" size="sm" onClick={() => setEditCandidate(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={isSavingEdit}
                className="bg-[#ED1C24] hover:bg-[#C1121F]"
              >
                {isSavingEdit ? 'Saving Changes...' : 'Save Changes'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Password Reset Modal */}
      {resetCandidate && (
        <Modal
          isOpen={true}
          onClose={() => setResetCandidate(null)}
          title="Dispatch Password Reset"
        >
          <div className="space-y-4 text-xs">
            <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-[8px] flex items-start gap-3">
              <KeyRound className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
              <div className="text-blue-900 leading-relaxed">
                <p className="font-bold">Authorized Password Reset Initiation</p>
                <p className="mt-1">
                  Target Account: <strong>{resetCandidate.name}</strong> ({resetCandidate.email})
                </p>
                <p className="mt-1">
                  This procedure immediately dispatches an official Supabase recovery link to the employee's registered email. Existing passwords are never retrieved, exposed, or stored.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setResetCandidate(null)}
                disabled={isSendingReset}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={handleConfirmPasswordReset}
                disabled={isSendingReset}
                className="bg-[#ED1C24] hover:bg-[#C1121F] text-white flex items-center gap-1.5"
              >
                {isSendingReset ? 'Dispatching...' : 'Dispatch Reset Email'}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Account Provisioning Modal */}
      <AccountProvisioningModal
        isOpen={isProvisionModalOpen}
        onClose={() => setIsProvisionModalOpen(false)}
        onAccountCreated={() => {
          loadData();
          setFeedback({ type: 'success', message: 'Account provisioned successfully!' });
        }}
      />

      {/* Delete Confirmation Dialog */}
      {deleteCandidate && (
        <Modal
          isOpen={true}
          onClose={() => {
            setDeleteCandidate(null);
            setDeleteReason('');
          }}
          title="Confirm Permanent Account Deletion"
        >
          <div className="space-y-4 text-xs">
            <div className="p-3.5 bg-red-50 border border-red-200 rounded-[8px] flex items-start gap-3 text-red-900">
              <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Permanent Account Deletion</p>
                <p className="mt-1">
                  Are you sure you want to delete <strong className="text-red-950">{deleteCandidate.name} ({deleteCandidate.email})</strong>?
                </p>
                <p className="mt-1 text-[11px] text-red-700">
                  Ticket assignments and activity history will be safely preserved by setting foreign keys to NULL.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-800 mb-1">
                Reason for Permanent Deletion (for Audit Logs)
              </label>
              <textarea
                rows={2}
                placeholder="Administrative reason..."
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                className="w-full p-2 border border-gray-300 rounded-lg text-xs focus:outline-none focus:border-[#ed1c24]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
              <Button variant="secondary" size="sm" onClick={() => setDeleteCandidate(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={handleConfirmDelete}
                disabled={pendingActionId === deleteCandidate.id}
                className="bg-[#ED1C24] hover:bg-[#C1121F] text-white"
              >
                Confirm Delete
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
