import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  Search,
  UserPlus,
  RefreshCw,
  AlertTriangle,
  UserX,
  UserCheck,
  Trash2,
  CheckCircle2,
  Edit2
} from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import { useAuth } from '../../context/useAuth';
import { useToast } from '../../context/useToast';
import {
  fetchDirectoryUsers,
  fetchProvisioningMetadata,
  adminUpdateUserAccount,
  adminSetUserActiveStatus,
  adminDeleteUser,
} from '../../services/authService';
import AccountProvisioningModal from '../../components/auth/AccountProvisioningModal';
import { subscribeToProfileChanges } from '../../services/realtimeService';

export default function SuperAdminAdminsManagement() {
  const { profile } = useAuth();
  const [admins, setAdmins] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');

  const [isProvisionModalOpen, setIsProvisionModalOpen] = useState(false);
  const { toast } = useToast();
  const setFeedback = useCallback((f) => {
    if (!f) return;
    if (f.type === 'success') toast.success(f.message);
    else if (f.type === 'error') toast.error(f.message);
    else if (f.type === 'warning') toast.warning(f.message);
    else toast.info(f.message || String(f));
  }, [toast]);
  const [pendingActionId, setPendingActionId] = useState(null);

  // Deletion modal state
  const [deleteCandidate, setDeleteCandidate] = useState(null);
  const [deleteReason, setDeleteReason] = useState('');

  // Edit modal state
  const [companies, setCompanies] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [editCandidate, setEditCandidate] = useState(null);
  const [editForm, setEditForm] = useState({
    firstName: '',
    lastName: '',
    companyId: '',
    departmentId: '',
  });
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const loadAdmins = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setIsLoading(true);
    try {
      const [{ data, error }, metaRes] = await Promise.all([
        fetchDirectoryUsers(),
        fetchProvisioningMetadata(),
      ]);
      if (!error && data) {
        // Filter strictly for Admin accounts
        const adminAccounts = data.filter((u) => u.role === 'admin');
        setAdmins(adminAccounts);
      } else if (!silent) {
        setFeedback({ type: 'error', message: error?.message || 'Failed to load administrator list.' });
      }
      if (metaRes?.companies) setCompanies(metaRes.companies);
      if (metaRes?.departments) setDepartments(metaRes.departments);
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [setFeedback]);

  useEffect(() => {
    loadAdmins();
  }, [loadAdmins]);

  useEffect(() => {
    const unsubscribe = subscribeToProfileChanges(
      () => {
        loadAdmins({ silent: true });
      },
      { debounceMs: 300 }
    );
    return () => unsubscribe();
  }, [loadAdmins]);

  const handleOpenEdit = (adminUser) => {
    setEditCandidate(adminUser);
    setEditForm({
      firstName: adminUser.firstName || adminUser.name?.split(' ')[0] || '',
      lastName: adminUser.lastName || adminUser.name?.split(' ').slice(1).join(' ') || '',
      companyId: adminUser.companyId ? String(adminUser.companyId) : '',
      departmentId: adminUser.departmentId ? String(adminUser.departmentId) : '',
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editCandidate || !editForm.firstName.trim() || isSavingEdit) return;
    setIsSavingEdit(true);
    try {
      const { error } = await adminUpdateUserAccount({
        targetUserId: editCandidate.id,
        firstName: editForm.firstName.trim(),
        lastName: editForm.lastName.trim(),
        companyId: editForm.companyId ? parseInt(editForm.companyId, 10) : null,
        departmentId: editForm.departmentId ? parseInt(editForm.departmentId, 10) : null,
      });
      if (error) {
        setFeedback({ type: 'error', message: error.message });
        return;
      }
      setFeedback({
        type: 'success',
        message: `Admin account for ${editForm.firstName.trim()} ${editForm.lastName.trim()} updated.`,
      });
      setEditCandidate(null);
      await loadAdmins();
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleToggleActive = async (targetUser) => {
    setPendingActionId(targetUser.id);
    setFeedback(null);
    try {
      const { error } = await adminSetUserActiveStatus({
        targetUserId: targetUser.id,
        isActive: !targetUser.isActive,
        reason: `Super Admin toggle by ${profile?.email}`,
      });

      if (error) {
        setFeedback({ type: 'error', message: error.message });
      } else {
        setAdmins((prev) =>
          prev.map((e) => (e.id === targetUser.id ? { ...e, isActive: !e.isActive } : e))
        );
        setFeedback({
          type: 'success',
          message: `Admin account for ${targetUser.name} has been ${targetUser.isActive ? 'deactivated' : 'reactivated'}.`,
        });
      }
    } finally {
      setPendingActionId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteCandidate) return;
    setPendingActionId(deleteCandidate.id);
    try {
      const { error } = await adminDeleteUser({
        targetUserId: deleteCandidate.id,
        reason: deleteReason.trim() || 'Super Admin deletion from management console',
      });

      if (error) {
        setFeedback({ type: 'error', message: error.message });
      } else {
        setAdmins((prev) => prev.filter((e) => e.id !== deleteCandidate.id));
        setFeedback({
          type: 'success',
          message: `Admin account for ${deleteCandidate.name} has been permanently deleted while preserving ticket history.`,
        });
        setDeleteCandidate(null);
        setDeleteReason('');
      }
    } finally {
      setPendingActionId(null);
    }
  };

  const filteredAdmins = admins.filter((a) => {
    if (statusFilter === 'Active' && !a.isActive) return false;
    if (statusFilter === 'Inactive' && a.isActive) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const nameMatch = (a.name || '').toLowerCase().includes(q);
      const emailMatch = (a.email || '').toLowerCase().includes(q);
      const deptMatch = (a.department || '').toLowerCase().includes(q);
      const idMatch = (a.employeeId || a.employee_id || '').toLowerCase().includes(q);
      return nameMatch || emailMatch || deptMatch || idMatch;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Filter Bar */}
      <div className="bg-white border border-gray-200 rounded-[8px] p-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search Admin accounts by Employee ID, name, email, or department..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 h-9 border border-gray-300 rounded-lg text-xs placeholder:text-[#94A3B8] text-[#1E293B] focus:outline-none focus:border-[#ED1C24] focus:ring-1 focus:ring-[#ED1C24]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#94A3B8] font-semibold uppercase">Status:</span>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-9 text-xs border border-gray-300 rounded-lg px-2.5 bg-white text-[#1E293B] focus:outline-none focus:border-[#ED1C24] focus:ring-1 focus:ring-[#ED1C24]"
              >
                <option value="All">All Statuses</option>
                <option value="Active">Active Only</option>
                <option value="Inactive">Inactive Only</option>
              </select>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={loadAdmins}
                className="h-9 flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => setIsProvisionModalOpen(true)}
                className="h-9 flex items-center gap-1.5 bg-[#ED1C24] hover:bg-[#C1121F]"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Provision Admin</span>
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Admin Accounts Table */}
      <Card noPadding className="bg-white border border-gray-200 rounded-[8px] shadow-xs overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-[#64748B] flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-[#ED1C24]" />
            <span className="text-xs">Loading administrators...</span>
          </div>
        ) : filteredAdmins.length === 0 ? (
          <div className="p-12 text-center text-[#64748B]">
            <ShieldCheck className="w-8 h-8 text-[#94A3B8] mx-auto mb-2" />
            <p className="text-sm font-semibold text-gray-900">No Admin accounts found</p>
            <p className="text-xs text-gray-500 mt-1">Use the "Provision Admin" button to create an administrative staff account.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 text-gray-600 font-semibold border-b border-gray-200">
                <tr>
                  <th className="py-3 px-4">Administrator</th>
                  <th className="py-3 px-4">Department & Company</th>
                  <th className="py-3 px-4">Role Badge</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {filteredAdmins.map((a) => (
                  <tr key={a.id} className="hover:bg-[#FEF2F2]/40 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-bold text-[#1E293B] flex items-center gap-1.5 flex-wrap">
                        <span>{a.name}</span>
                        {(a.employeeId || a.employee_id) && (
                          <span className="font-mono text-[10px] text-[#C1121F] bg-[#FFF1F2] border border-[#FECACA] px-1.5 py-0.2 rounded font-semibold">
                            {a.employeeId || a.employee_id}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#64748B]">{a.email}</div>
                    </td>
                    <td className="py-3 px-4 text-[#1E293B]">
                      <div>{a.department}</div>
                      <div className="text-[11px] text-[#94A3B8]">{a.company}</div>
                    </td>
                    <td className="py-3 px-4">
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold border bg-[#FFF1F2] text-[#C1121F] border-[#FECACA]">
                        Admin
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      {a.isActive ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-gray-600">
                          <span className="w-1.5 h-1.5 rounded-full bg-gray-400" aria-hidden="true" />
                          Deactivated
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(a)}
                          disabled={pendingActionId === a.id}
                          className="p-2 rounded-lg border border-gray-200 text-gray-600 hover:text-gray-900 hover:bg-gray-50 transition-colors cursor-pointer disabled:opacity-50"
                          aria-label={`Edit ${a.name}`}
                          title="Edit admin account"
                        >
                          <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleActive(a)}
                          disabled={pendingActionId === a.id}
                          className={`p-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                            a.isActive
                              ? 'border-gray-200 text-gray-600 hover:text-amber-700 hover:bg-amber-50'
                              : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                          }`}
                          aria-label={a.isActive ? `Deactivate ${a.name}` : `Reactivate ${a.name}`}
                          title={a.isActive ? 'Deactivate account' : 'Reactivate account'}
                        >
                          {a.isActive ? <UserX className="w-3.5 h-3.5" aria-hidden="true" /> : <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteCandidate(a)}
                          disabled={pendingActionId === a.id}
                          className="p-2 rounded-lg border border-gray-200 text-gray-600 hover:text-[#c1121f] hover:bg-red-50 transition-colors cursor-pointer disabled:opacity-50"
                          aria-label={`Permanently delete ${a.name}`}
                          title="Permanently delete account"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Account Provisioning Modal */}
      <AccountProvisioningModal
        isOpen={isProvisionModalOpen}
        onClose={() => setIsProvisionModalOpen(false)}
        onUserProvisioned={loadAdmins}
      />

      {/* Deletion Confirmation Modal */}
      {deleteCandidate && (
        <Modal
          isOpen={true}
          onClose={() => {
            setDeleteCandidate(null);
            setDeleteReason('');
          }}
          title="Delete Admin Account"
        >
          <div className="space-y-4">
            <div className="p-4 bg-[#FEF2F2] border border-[#FECACA] rounded-[8px] flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#ED1C24] shrink-0 mt-0.5" />
              <div className="text-xs text-[#C1121F] leading-relaxed">
                <p className="font-bold">This action permanently deletes this Administrator profile.</p>
                <p className="mt-1">
                  Target: <span className="font-semibold">{deleteCandidate.name} ({deleteCandidate.email})</span>
                </p>
                <p className="mt-1">
                  Ticket assignments and activity history will be safely preserved by setting foreign keys to NULL.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                Reason for Permanent Deletion
              </label>
              <textarea
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder="Enter administrative reason for audit logs..."
                rows={3}
                className="w-full p-2.5 border border-[#E2E8F0] rounded-lg text-xs placeholder:text-[#94A3B8] text-[#1E293B] focus:outline-none focus:border-[#ED1C24] focus:ring-1 focus:ring-[#ED1C24]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setDeleteCandidate(null);
                  setDeleteReason('');
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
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

      {/* Edit Admin Modal */}
      <Modal
        isOpen={Boolean(editCandidate)}
        onClose={() => !isSavingEdit && setEditCandidate(null)}
        title="Edit Admin Account"
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                First Name <span className="text-[#ed1c24]">*</span>
              </label>
              <input
                type="text"
                required
                value={editForm.firstName}
                onChange={(e) => setEditForm((p) => ({ ...p, firstName: e.target.value }))}
                className="w-full p-2 border border-gray-300 rounded-[6px] text-xs focus:outline-none focus:border-[#ed1c24]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Last Name</label>
              <input
                type="text"
                value={editForm.lastName}
                onChange={(e) => setEditForm((p) => ({ ...p, lastName: e.target.value }))}
                className="w-full p-2 border border-gray-300 rounded-[6px] text-xs focus:outline-none focus:border-[#ed1c24]"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Company</label>
              <select
                value={editForm.companyId}
                onChange={(e) => setEditForm((p) => ({ ...p, companyId: e.target.value }))}
                className="w-full p-2 border border-gray-300 rounded-[6px] text-xs bg-white focus:outline-none focus:border-[#ed1c24]"
              >
                <option value="">Select Company</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Department</label>
              <select
                value={editForm.departmentId}
                onChange={(e) => setEditForm((p) => ({ ...p, departmentId: e.target.value }))}
                className="w-full p-2 border border-gray-300 rounded-[6px] text-xs bg-white focus:outline-none focus:border-[#ed1c24]"
              >
                <option value="">Select Department</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
            <Button variant="secondary" size="sm" type="button" onClick={() => setEditCandidate(null)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" disabled={isSavingEdit}>
              {isSavingEdit ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
