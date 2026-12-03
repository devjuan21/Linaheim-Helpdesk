import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  UserPlus,
  RefreshCw,
  Phone,
  Mail,
  Building,
  Edit2,
  UserX,
  UserCheck,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import { fetchITSupportTeam } from '../../services/admin/adminService';
import {
  fetchProvisioningMetadata,
  adminUpdateUserAccount,
  adminSetUserActiveStatus,
  adminDeleteUser,
} from '../../services/authService';
import { useAuth } from '../../context/useAuth';
import { useToast } from '../../context/useToast';
import AccountProvisioningModal from '../../components/auth/AccountProvisioningModal';

export default function AdminITSupportManagement() {
  const { profile } = useAuth();
  const { toast } = useToast();

  const [technicians, setTechnicians] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [isProvisionModalOpen, setIsProvisionModalOpen] = useState(false);

  const [companies, setCompanies] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [pendingActionId, setPendingActionId] = useState(null);

  // Edit Technician Modal
  const [editCandidate, setEditCandidate] = useState(null);
  const [editForm, setEditForm] = useState({
    firstName: '',
    lastName: '',
    departmentId: '',
    companyId: '',
  });
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Delete Technician Confirmation Modal
  const [deleteCandidate, setDeleteCandidate] = useState(null);
  const [deleteReason, setDeleteReason] = useState('');

  const loadTeam = useCallback(async () => {
    setIsLoading(true);
    try {
      const [{ data, error }, metaRes] = await Promise.all([
        fetchITSupportTeam(),
        fetchProvisioningMetadata(),
      ]);
      if (error) {
        toast.error(error.message || 'Failed to load IT Support team.');
      } else {
        setTechnicians(data || []);
      }
      if (metaRes?.companies) setCompanies(metaRes.companies);
      if (metaRes?.departments) setDepartments(metaRes.departments);
    } finally {
      setIsLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadTeam();
  }, [loadTeam]);

  const handleOpenEdit = (tech) => {
    setEditCandidate(tech);
    setEditForm({
      firstName: tech.first_name || '',
      lastName: tech.last_name || '',
      departmentId: tech.department_id ? String(tech.department_id) : '',
      companyId: tech.company_id ? String(tech.company_id) : '',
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
        departmentId: editForm.departmentId ? parseInt(editForm.departmentId, 10) : null,
        companyId: editForm.companyId ? parseInt(editForm.companyId, 10) : null,
      });
      if (error) {
        toast.error(error.message || 'Failed to update technician.');
        return;
      }
      toast.success(`Technician ${editForm.firstName.trim()} ${editForm.lastName.trim()} updated.`);
      setEditCandidate(null);
      await loadTeam();
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleToggleActive = async (tech) => {
    const fullName = `${tech.first_name || ''} ${tech.last_name || ''}`.trim() || tech.email;
    setPendingActionId(tech.id);
    try {
      const { error } = await adminSetUserActiveStatus({
        targetUserId: tech.id,
        isActive: !tech.is_active,
        reason: `IT Support status toggle by ${profile?.email || 'Admin'}`,
      });
      if (error) {
        toast.error(error.message || 'Failed to update status.');
        return;
      }
      setTechnicians((prev) =>
        prev.map((t) => (t.id === tech.id ? { ...t, is_active: !t.is_active } : t))
      );
      toast.success(`${fullName} has been ${tech.is_active ? 'deactivated' : 'reactivated'}.`);
    } finally {
      setPendingActionId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteCandidate) return;
    const fullName =
      `${deleteCandidate.first_name || ''} ${deleteCandidate.last_name || ''}`.trim() ||
      deleteCandidate.email;
    setPendingActionId(deleteCandidate.id);
    try {
      const { error } = await adminDeleteUser({
        targetUserId: deleteCandidate.id,
        reason: deleteReason.trim() || 'Removed from IT Support Management console',
      });
      if (error) {
        toast.error(error.message || 'Failed to delete technician account.');
        return;
      }
      setTechnicians((prev) => prev.filter((t) => t.id !== deleteCandidate.id));
      toast.success(`Technician account for ${fullName} deleted while preserving ticket history.`);
      setDeleteCandidate(null);
      setDeleteReason('');
    } finally {
      setPendingActionId(null);
    }
  };

  const filteredTeam = technicians.filter((t) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    const name = `${t.first_name} ${t.last_name || ''}`.toLowerCase();
    const email = (t.email || '').toLowerCase();
    const dept = (t.departments?.name || '').toLowerCase();
    const empId = (t.employee_id || t.employeeId || '').toLowerCase();
    return name.includes(q) || email.includes(q) || dept.includes(q) || empId.includes(q);
  });

  return (
    <div className="space-y-6">
      {/* Search & Actions */}
      <Card className="p-4">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search technician by Employee ID, name, email, or department..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 border border-gray-300 rounded-[6px] text-xs focus:outline-none focus:border-[#ed1c24]"
            />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button variant="secondary" size="sm" onClick={loadTeam} icon={RefreshCw}>
              Refresh
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsProvisionModalOpen(true)}
              icon={UserPlus}
            >
              Add Technician
            </Button>
          </div>
        </div>
      </Card>

      {/* Team Cards Grid */}
      {isLoading ? (
        <div className="py-16 text-center text-xs text-gray-500">Loading technician team...</div>
      ) : filteredTeam.length === 0 ? (
        <Card className="p-10 text-center text-xs text-gray-500">
          No IT Support technicians found. Click &quot;Add Technician&quot; to provision a new specialist account.
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredTeam.map((tech) => {
            const fullName = `${tech.first_name || ''} ${tech.last_name || ''}`.trim() || tech.email;
            return (
              <Card key={tech.id} className="p-5 space-y-4 hover:border-gray-300 transition-all">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-blue-100 text-blue-700 font-bold text-sm flex items-center justify-center border border-blue-200 shrink-0">
                      {tech.first_name ? tech.first_name[0].toUpperCase() : 'T'}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3 className="text-sm font-bold text-gray-900 leading-snug truncate">
                          {fullName}
                        </h3>
                        {(tech.employee_id || tech.employeeId) && (
                          <span className="font-mono text-[10px] text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.2 rounded-[4px] font-semibold">
                            {tech.employee_id || tech.employeeId}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-medium text-blue-700 bg-blue-50 px-2 py-0.5 rounded-[4px] border border-blue-100 inline-block mt-0.5">
                        IT Support Specialist
                      </span>
                    </div>
                  </div>

                  <span
                    className={`px-2 py-0.5 rounded-[4px] text-[10px] font-semibold shrink-0 ${
                      tech.is_active
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-gray-100 text-gray-600 border border-gray-200'
                    }`}
                  >
                    {tech.is_active ? 'Active' : 'Deactivated'}
                  </span>
                </div>

                <div className="space-y-1.5 text-xs text-gray-600 border-t border-gray-100 pt-3">
                  <div className="flex items-center gap-2">
                    <Mail className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                    <span className="truncate">{tech.email}</span>
                  </div>
                  {tech.phone_number && (
                    <div className="flex items-center gap-2">
                      <Phone className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                      <span>{tech.phone_number}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <Building className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                    <span>{tech.departments?.name || 'IT Operations'}</span>
                  </div>
                </div>

                {/* Actions Footer */}
                <div className="flex items-center justify-end gap-1.5 border-t border-gray-100 pt-3">
                  <button
                    type="button"
                    onClick={() => handleOpenEdit(tech)}
                    disabled={pendingActionId === tech.id}
                    className="p-1.5 rounded-[6px] border border-gray-200 text-gray-600 hover:text-gray-900 hover:bg-gray-50 transition-colors cursor-pointer disabled:opacity-50"
                    aria-label={`Edit ${fullName}`}
                    title="Edit technician"
                  >
                    <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleActive(tech)}
                    disabled={pendingActionId === tech.id}
                    className={`p-1.5 rounded-[6px] border text-xs transition-colors cursor-pointer disabled:opacity-50 ${
                      tech.is_active
                        ? 'border-gray-200 text-gray-600 hover:text-amber-700 hover:bg-amber-50'
                        : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                    }`}
                    aria-label={tech.is_active ? `Deactivate ${fullName}` : `Reactivate ${fullName}`}
                    title={tech.is_active ? 'Deactivate account' : 'Reactivate account'}
                  >
                    {tech.is_active ? (
                      <UserX className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteCandidate(tech)}
                    disabled={pendingActionId === tech.id}
                    className="p-1.5 rounded-[6px] border border-gray-200 text-gray-600 hover:text-[#c1121f] hover:bg-red-50 transition-colors cursor-pointer disabled:opacity-50"
                    aria-label={`Delete ${fullName}`}
                    title="Permanently delete account"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Account Provisioning Modal */}
      <AccountProvisioningModal
        isOpen={isProvisionModalOpen}
        onClose={() => setIsProvisionModalOpen(false)}
        onUserProvisioned={loadTeam}
      />

      {/* Edit Technician Modal */}
      <Modal
        isOpen={Boolean(editCandidate)}
        onClose={() => !isSavingEdit && setEditCandidate(null)}
        title="Edit Technician Account"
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

      {/* Delete Technician Confirmation Modal */}
      <Modal
        isOpen={Boolean(deleteCandidate)}
        onClose={() => {
          setDeleteCandidate(null);
          setDeleteReason('');
        }}
        title="Delete Technician Account"
      >
        {deleteCandidate && (
          <div className="space-y-4">
            <div className="p-3 rounded-[6px] bg-red-50 border border-red-200 text-xs text-red-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-[#ed1c24] shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                You are about to permanently delete{' '}
                <strong>
                  {deleteCandidate.first_name} {deleteCandidate.last_name}
                </strong>{' '}
                ({deleteCandidate.email}). Historical ticket records remain preserved.
              </span>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Reason (optional)
              </label>
              <input
                type="text"
                placeholder="e.g. Offboarded technician"
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                className="w-full p-2 border border-gray-300 rounded-[6px] text-xs focus:outline-none focus:border-[#ed1c24]"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
              <Button
                variant="secondary"
                size="sm"
                type="button"
                onClick={() => {
                  setDeleteCandidate(null);
                  setDeleteReason('');
                }}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                type="button"
                icon={Trash2}
                onClick={handleConfirmDelete}
                disabled={pendingActionId === deleteCandidate.id}
              >
                {pendingActionId === deleteCandidate.id ? 'Deleting...' : 'Delete Account'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
