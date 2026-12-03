import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Search,
  UserPlus,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  UserX,
  UserCheck,
  Trash2,
  Edit2,
  Eye,
  EyeOff,
  Copy,
  Check,
  KeyRound,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  Lock
} from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import { useAuth } from '../../context/useAuth';
import { useToast } from '../../context/useToast';
import { supabase } from '../../utils/supabase';
import {
  fetchDirectoryUsers,
  adminSetUserActiveStatus,
  adminDeleteUser,
  fetchProvisioningMetadata,
  adminUpdateUserAccount,
  adminInitiatePasswordReset,
  adminGetTemporaryPassword,
} from '../../services/authService';
import AccountProvisioningModal from '../../components/auth/AccountProvisioningModal';

export default function AdminEmployeesManagement() {
  const { profile, role } = useAuth();
  const isSuperAdmin = role === 'super_admin';
  const isAdmin = role === 'admin';

  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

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

  // Account Details View Modal
  const [selectedAccount, setSelectedAccount] = useState(null);
  const [accountTickets, setAccountTickets] = useState([]);
  const [isLoadingTickets, setIsLoadingTickets] = useState(false);
  const [retrievedTempPassword, setRetrievedTempPassword] = useState(null);
  const [showTempPassword, setShowTempPassword] = useState(false);
  const [isLoadingTempPassword, setIsLoadingTempPassword] = useState(false);
  const [copiedTempPassword, setCopiedTempPassword] = useState(false);
  const [tempPasswordError, setTempPasswordError] = useState('');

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

  const loadData = async () => {
    setIsLoading(true);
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
      } else if (userRes.error) {
        setFeedback({ type: 'error', message: userRes.error.message || 'Failed to load user directory.' });
      }

      if (metaRes.departments) setDepartments(metaRes.departments);
      if (metaRes.companies) setCompanies(metaRes.companies);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Fetch account-related ticket history when viewing details
  const handleOpenDetails = async (user) => {
    setSelectedAccount(user);
    setAccountTickets([]);
    setIsLoadingTickets(true);
    setRetrievedTempPassword(null);
    setShowTempPassword(false);
    setCopiedTempPassword(false);
    setTempPasswordError('');
    try {
      const { data } = await supabase
        .from('tickets')
        .select('id, ticket_number, subject, status, priority, created_at')
        .or(`requester_id.eq.${user.id},assigned_to.eq.${user.id}`)
        .order('created_at', { ascending: false })
        .limit(6);

      setAccountTickets(data || []);
    } catch (err) {
      console.warn('Error loading account ticket history:', err);
    } finally {
      setIsLoadingTickets(false);
    }
  };

  const handleFetchTemporaryPassword = async () => {
    if (!selectedAccount?.id) return;
    setIsLoadingTempPassword(true);
    setTempPasswordError('');
    try {
      const { data, error } = await adminGetTemporaryPassword({ targetUserId: selectedAccount.id });
      if (error) {
        setTempPasswordError(error.message || 'Unable to retrieve temporary password.');
      } else if (data?.temporary_password) {
        setRetrievedTempPassword(data.temporary_password);
        setShowTempPassword(true);
      } else {
        setTempPasswordError('Temporary password is no longer available.');
      }
    } catch (err) {
      setTempPasswordError(err.message || 'An unexpected error occurred.');
    } finally {
      setIsLoadingTempPassword(false);
    }
  };

  const handleCopyTemporaryPassword = async () => {
    if (!retrievedTempPassword) return;
    try {
      await navigator.clipboard.writeText(retrievedTempPassword);
      setCopiedTempPassword(true);
      setTimeout(() => setCopiedTempPassword(false), 2000);
    } catch {
      setCopiedTempPassword(true);
      setTimeout(() => setCopiedTempPassword(false), 2000);
    }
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

  return (
    <div className="space-y-6">
      {/* Filter & Search Bar */}
      <Card className="p-4 bg-white border border-gray-200 rounded-[8px] shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by Employee ID, name, email, department, or company..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full pl-9 pr-4 py-2 border border-gray-300 rounded-lg text-xs placeholder:text-gray-400 focus:outline-none focus:border-[#ed1c24]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Role Filter */}
            <select
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="px-2.5 py-2 border border-gray-300 rounded-lg text-xs bg-white text-gray-700"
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
              className="px-2.5 py-2 border border-gray-300 rounded-lg text-xs bg-white text-gray-700"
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
              className="px-2.5 py-2 border border-gray-300 rounded-lg text-xs bg-white text-gray-700"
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
              className="px-2.5 py-2 border border-gray-300 rounded-lg text-xs bg-white text-gray-700"
            >
              <option value="All">All Statuses</option>
              <option value="active">Active Only</option>
              <option value="deactivated">Deactivated Only</option>
            </select>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="secondary"
                size="sm"
                onClick={loadData}
                disabled={isLoading}
                icon={RefreshCw}
              >
                Refresh
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => setIsProvisionModalOpen(true)}
                icon={UserPlus}
                className="bg-[#ED1C24] hover:bg-[#C1121F]"
              >
                Create Account
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {/* Directory Table */}
      <Card className="bg-white border border-gray-200 rounded-[8px] shadow-xs overflow-hidden">
        {isLoading ? (
          <div className="py-16 text-center text-xs text-gray-500 flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-[#ED1C24]" />
            <span>Loading registered accounts...</span>
          </div>
        ) : paginatedEmployees.length === 0 ? (
          <div className="p-12 text-center text-gray-400">
            <Users className="w-8 h-8 text-gray-300 mx-auto mb-2" />
            <p className="text-sm font-semibold text-gray-700">No accounts found</p>
            <p className="text-xs text-gray-400 mt-1">Try adjusting your search criteria or filters.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] text-gray-500 uppercase tracking-wider text-[10px] border-b border-gray-200">
                <tr>
                  <th className="py-3 px-4">Account Holder</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Department & Company</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Date Created</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {paginatedEmployees.map((user) => {
                  const isSelf = user.id === profile?.id;
                  const isTargetSuperAdmin = user.role === 'super_admin';
                  const isTargetAdmin = user.role === 'admin';

                  // RBAC permission guards:
                  // Super Admin can modify all.
                  // Admin can modify IT Support and End-User, but CANNOT modify Super Admin or other Admins.
                  const canEdit = isSuperAdmin || (isAdmin && !isTargetSuperAdmin && !isTargetAdmin);
                  const canDeactivate = isSuperAdmin || (isAdmin && !isTargetSuperAdmin && !isTargetAdmin);
                  const canResetPassword = isSuperAdmin || (isAdmin && !isTargetSuperAdmin && !isTargetAdmin);
                  const canDelete = (isSuperAdmin || (isAdmin && !isTargetSuperAdmin && !isTargetAdmin)) && !isSelf;

                  return (
                    <tr key={user.id} className="hover:bg-[#FEF2F2]/40 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-gray-900 flex items-center gap-1.5 flex-wrap">
                          <span>{user.name}</span>
                          {(user.employeeId || user.employee_id) && (
                            <span className="font-mono text-[10px] text-gray-700 bg-gray-100 border border-gray-200 px-1.5 py-0.5 rounded font-semibold">
                              {user.employeeId || user.employee_id}
                            </span>
                          )}
                          {isSelf && (
                            <span className="px-1.5 py-0.2 text-[10px] rounded bg-gray-100 text-gray-600 font-medium">
                              You
                            </span>
                          )}
                        </div>
                        <div className="text-gray-500 text-[11px]">{user.email}</div>
                      </td>

                      <td className="py-3.5 px-4">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] border ${getRoleBadgeStyle(user.role)}`}>
                          {user.roleName || user.role}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-gray-700">
                        <div className="font-medium text-gray-900">{user.department || 'General'}</div>
                        <div className="text-[11px] text-gray-400">{user.company || 'Linaheim'}</div>
                      </td>

                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            user.isActive
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-gray-100 text-gray-500 border-gray-200'
                          }`}
                        >
                          {user.isActive ? 'Active' : 'Deactivated'}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-gray-500 text-[11px] whitespace-nowrap">
                        {user.createdAt ? new Date(user.createdAt).toLocaleDateString() : 'N/A'}
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {/* View Account Details */}
                          <button
                            type="button"
                            onClick={() => handleOpenDetails(user)}
                            className="p-1.5 rounded-lg border border-gray-200 text-gray-600 hover:text-gray-900 hover:bg-gray-100 transition-colors"
                            title="View Account Details & Ticket History"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>

                          {/* Edit Account Info */}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(user)}
                              className="p-1.5 rounded-lg border border-gray-200 text-gray-600 hover:text-[#C1121F] hover:bg-[#FEF2F2] transition-colors"
                              title="Edit Account Information"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {/* Initiate Password Reset */}
                          {canResetPassword && (
                            <button
                              type="button"
                              onClick={() => setResetCandidate(user)}
                              className="p-1.5 rounded-lg border border-gray-200 text-gray-600 hover:text-[#ED1C24] hover:bg-[#FEF2F2] transition-colors"
                              title="Dispatch Password Reset Link"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {/* Toggle Active / Deactivated */}
                          {canDeactivate && !isSelf ? (
                            <button
                              type="button"
                              disabled={pendingActionId === user.id}
                              onClick={() => handleToggleActive(user)}
                              className={`p-1.5 rounded-lg border text-xs font-medium transition-colors ${
                                user.isActive
                                  ? 'border-amber-200 text-amber-700 hover:bg-amber-50'
                                  : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                              }`}
                              title={user.isActive ? 'Deactivate account' : 'Reactivate account'}
                            >
                              {user.isActive ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                            </button>
                          ) : isSelf ? (
                            <span className="text-[10px] text-gray-400 italic px-1">Active</span>
                          ) : (
                            <span className="text-[10px] text-gray-400 italic px-1">Protected</span>
                          )}

                          {/* Permanent Delete (Super Admin only) */}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setDeleteCandidate(user)}
                              className="p-1.5 rounded-lg border border-gray-200 text-gray-500 hover:text-[#C1121F] hover:bg-[#FEF2F2] transition-colors"
                              title="Permanently delete account"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Bar */}
        {totalItems > 0 && (
          <div className="p-3.5 border-t border-gray-200 bg-[#F8FAFC] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-gray-500">
            <div>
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
                <span className="ml-1">Prev</span>
              </Button>

              <div className="px-2 text-xs font-semibold text-gray-700">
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

      {/* Account Details & History Modal */}
      {selectedAccount && (
        <Modal
          isOpen={true}
          onClose={() => setSelectedAccount(null)}
          title="Account Details & History"
        >
          <div className="space-y-4 text-xs">
            {/* Header summary */}
            <div className="p-4 bg-gray-50 rounded-[8px] border border-gray-200 flex items-start justify-between">
              <div>
                <h3 className="font-bold text-sm text-gray-900">{selectedAccount.name}</h3>
                <p className="text-gray-500 text-xs">{selectedAccount.email}</p>
                <div className="flex items-center gap-2 mt-2">
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] border ${getRoleBadgeStyle(selectedAccount.role)}`}>
                    {selectedAccount.roleName || selectedAccount.role}
                  </span>
                  <span className="text-gray-400">•</span>
                  <span className="text-gray-600">{selectedAccount.department}</span>
                  <span className="text-gray-400">•</span>
                  <span className="text-gray-600">{selectedAccount.company}</span>
                </div>
              </div>

              <span
                className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                  selectedAccount.isActive
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-gray-100 text-gray-500 border-gray-200'
                }`}
              >
                {selectedAccount.isActive ? 'Active' : 'Deactivated'}
              </span>
            </div>

            {/* Profile Attributes */}
            <div className="grid grid-cols-2 gap-3 p-3 bg-white border border-gray-200 rounded-[8px] text-xs">
              <div>
                <span className="text-gray-400 block text-[11px]">First Name</span>
                <span className="font-semibold text-gray-800">{selectedAccount.firstName || 'N/A'}</span>
              </div>
              <div>
                <span className="text-gray-400 block text-[11px]">Surname</span>
                <span className="font-semibold text-gray-800">{selectedAccount.lastName || 'N/A'}</span>
              </div>
              <div>
                <span className="text-gray-400 block text-[11px]">Employee ID</span>
                <span className="font-mono text-xs font-bold text-gray-900 bg-gray-100 border border-gray-200 px-2 py-0.5 rounded inline-block mt-0.5">
                  {selectedAccount.employeeId || selectedAccount.employee_id || 'N/A'}
                </span>
              </div>
              <div>
                <span className="text-gray-400 block text-[11px]">Account Created</span>
                <span className="text-gray-700">
                  {selectedAccount.createdAt ? new Date(selectedAccount.createdAt).toLocaleString() : 'N/A'}
                </span>
              </div>
            </div>

            {/* PART 1 — Temporary Password Section (Visible to authorized Admin / Super Admin) */}
            <div className="p-3.5 bg-gray-50 border border-gray-200 rounded-[8px] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-gray-900 flex items-center gap-1.5 text-xs">
                  <KeyRound className="w-3.5 h-3.5 text-[#ED1C24]" />
                  <span>Temporary Password</span>
                </span>

                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                    selectedAccount.mustChangePassword
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  }`}
                >
                  {selectedAccount.mustChangePassword ? 'Password Change Required' : 'Password Updated'}
                </span>
              </div>

              {selectedAccount.mustChangePassword ? (
                <div className="space-y-2">
                  <p className="text-[11px] text-gray-600 leading-relaxed">
                    This employee has not yet changed their temporary password.
                  </p>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 border-t border-gray-200/60">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold px-2.5 py-1 rounded bg-white border border-gray-300 text-gray-900 select-all tracking-wider">
                        {retrievedTempPassword
                          ? (showTempPassword ? retrievedTempPassword : '••••••••')
                          : '••••••••'}
                      </span>

                      {!retrievedTempPassword ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={isLoadingTempPassword}
                          onClick={handleFetchTemporaryPassword}
                          icon={Eye}
                          className="text-[11px] px-2 py-1"
                        >
                          {isLoadingTempPassword ? 'Retrieving...' : 'Reveal Password'}
                        </Button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setShowTempPassword((prev) => !prev)}
                          className="p-1.5 rounded-lg border border-gray-200 text-gray-600 hover:text-gray-900 hover:bg-gray-100 transition-colors cursor-pointer"
                          title={showTempPassword ? 'Hide password' : 'Show password'}
                          aria-label={showTempPassword ? 'Hide password' : 'Show password'}
                        >
                          {showTempPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      )}
                    </div>

                    {retrievedTempPassword && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={handleCopyTemporaryPassword}
                        icon={copiedTempPassword ? Check : Copy}
                        className={`text-[11px] px-2.5 py-1 ${copiedTempPassword ? 'text-emerald-700 bg-emerald-50 border-emerald-200' : ''}`}
                      >
                        {copiedTempPassword ? 'Copied' : 'Copy'}
                      </Button>
                    )}
                  </div>

                  {tempPasswordError && (
                    <div className="text-[11px] text-[#C1121F] bg-red-50 p-2 rounded border border-red-100">
                      {tempPasswordError}
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-[11px] text-gray-500">
                  The employee has already updated their temporary password. Temporary password details are securely cleared.
                </div>
              )}
            </div>

            {/* Associated Ticket History */}
            <div className="space-y-2 pt-2 border-t border-gray-100">
              <h4 className="font-bold text-gray-900 flex items-center justify-between">
                <span>Account-Related Ticket History</span>
                <span className="text-gray-400 text-[11px] font-normal">Recent activity</span>
              </h4>

              {isLoadingTickets ? (
                <div className="py-4 text-center text-gray-400">Loading ticket records...</div>
              ) : accountTickets.length === 0 ? (
                <div className="p-4 text-center text-gray-400 bg-gray-50 rounded-lg">
                  No ticket records associated with this account.
                </div>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {accountTickets.map((t) => (
                    <div
                      key={t.id}
                      className="p-2.5 rounded-lg border border-gray-200 flex items-center justify-between hover:bg-gray-50"
                    >
                      <div className="min-w-0 pr-2">
                        <span className="font-mono font-semibold text-gray-900">{t.ticket_number}</span>
                        <p className="text-[11px] text-gray-600 truncate">{t.subject}</p>
                      </div>
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold border bg-gray-50 text-gray-700 border-gray-200 shrink-0">
                        {t.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-gray-100">
              <div>
                {(isSuperAdmin || (isAdmin && selectedAccount.role !== 'super_admin')) &&
                  selectedAccount.id !== profile?.id && (
                    <Button
                      variant="danger"
                      size="sm"
                      icon={Trash2}
                      onClick={() => {
                        const target = selectedAccount;
                        setSelectedAccount(null);
                        setDeleteCandidate(target);
                      }}
                      className="bg-[#ED1C24] hover:bg-[#C1121F] text-white"
                    >
                      Delete Account
                    </Button>
                  )}
              </div>
              <Button variant="secondary" size="sm" onClick={() => setSelectedAccount(null)}>
                Close
              </Button>
            </div>
          </div>
        </Modal>
      )}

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
