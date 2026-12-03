import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Building2,
  Building,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Power,
  RefreshCw,
  Edit2,
  Trash2,
} from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import {
  fetchOrganizationData,
  updateCompanyEntity,
  deleteCompanyEntity,
  updateDepartmentEntity,
  deleteDepartmentEntity,
} from '../../services/admin/adminService';
import { supabase } from '../../utils/supabase';
import { useToast } from '../../context/useToast';

export default function AdminOrganizationsManagement() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState(
    requestedTab === 'departments' ? 'departments' : 'companies'
  );

  const [companies, setCompanies] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const { toast } = useToast();
  const setFeedback = useCallback((f) => {
    if (!f) return;
    if (f.type === 'success') toast.success(f.message);
    else if (f.type === 'error') toast.error(f.message);
    else if (f.type === 'warning') toast.warning(f.message);
    else toast.info(f.message || String(f));
  }, [toast]);

  // Add Department Modal State
  const [isAddDeptModal, setIsAddDeptModal] = useState(false);
  const [newDeptName, setNewDeptName] = useState('');
  const [newDeptCompId, setNewDeptCompId] = useState('');
  const [isSubmittingDept, setIsSubmittingDept] = useState(false);

  // Add Company Modal State
  const [isAddCompModal, setIsAddCompModal] = useState(false);
  const [newCompName, setNewCompName] = useState('');
  const [newCompCode, setNewCompCode] = useState('');
  const [isSubmittingComp, setIsSubmittingComp] = useState(false);

  // Edit Company / Department State
  const [editCompTarget, setEditCompTarget] = useState(null);
  const [editCompForm, setEditCompForm] = useState({ name: '', code: '' });
  const [isSavingCompEdit, setIsSavingCompEdit] = useState(false);

  const [editDeptTarget, setEditDeptTarget] = useState(null);
  const [editDeptForm, setEditDeptForm] = useState({ name: '', companyId: '' });
  const [isSavingDeptEdit, setIsSavingDeptEdit] = useState(false);

  // Delete Confirmation State
  const [deleteTarget, setDeleteTarget] = useState(null); // { type: 'company' | 'department', item }
  const [deleteBlockedMsg, setDeleteBlockedMsg] = useState(null);
  const [isDeletingOrg, setIsDeletingOrg] = useState(false);

  // Sync tab state with URL parameter if it changes externally
  useEffect(() => {
    if (requestedTab === 'departments' || requestedTab === 'companies') {
      setActiveTab(requestedTab);
    }
  }, [requestedTab]);

  const handleTabChange = (tab) => {
    setActiveTab(tab);
    setSearchParams({ tab });
  };

  const loadData = async () => {
    setIsLoading(true);
    try {
      const { companies: comps, departments: depts, error } = await fetchOrganizationData();
      if (!error) {
        setCompanies(comps || []);
        setDepartments(depts || []);
        if (comps?.length > 0 && !newDeptCompId) {
          setNewDeptCompId(comps[0].id);
        }
      } else {
        setFeedback({ type: 'error', message: error.message || 'Failed to load organization data.' });
      }
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'An unexpected error occurred.' });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Handle adding a new department
  const handleCreateDept = async (e) => {
    e.preventDefault();
    if (!newDeptName.trim()) return;

    setIsSubmittingDept(true);
    try {
      const targetCompId = newDeptCompId ? parseInt(newDeptCompId, 10) : companies[0]?.id || null;
      const { error } = await supabase
        .from('departments')
        .insert({
          name: newDeptName.trim(),
          company_id: targetCompId,
          is_active: true,
        })
        .select();

      if (error) {
        setFeedback({ type: 'error', message: error.message });
      } else {
        setFeedback({
          type: 'success',
          message: `Department "${newDeptName.trim()}" added successfully!`,
        });
        setNewDeptName('');
        setIsAddDeptModal(false);
        await loadData();
      }
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setIsSubmittingDept(false);
    }
  };

  // Handle adding a new company entity
  const handleCreateComp = async (e) => {
    e.preventDefault();
    if (!newCompName.trim()) return;

    setIsSubmittingComp(true);
    try {
      const { error } = await supabase
        .from('companies')
        .insert({
          name: newCompName.trim(),
          code: newCompCode.trim().toUpperCase() || null,
        })
        .select();

      if (error) {
        setFeedback({ type: 'error', message: error.message });
      } else {
        setFeedback({
          type: 'success',
          message: `Company "${newCompName.trim()}" created successfully!`,
        });
        setNewCompName('');
        setNewCompCode('');
        setIsAddCompModal(false);
        await loadData();
      }
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setIsSubmittingComp(false);
    }
  };

  // Toggle department active status
  const handleToggleDeptStatus = async (dept) => {
    try {
      const newStatus = !dept.is_active;
      const { error } = await supabase
        .from('departments')
        .update({ is_active: newStatus, updated_at: new Date().toISOString() })
        .eq('id', dept.id);

      if (error) {
        setFeedback({ type: 'error', message: error.message });
      } else {
        setFeedback({
          type: 'success',
          message: `Department "${dept.name}" ${newStatus ? 'activated' : 'deactivated'} successfully.`,
        });
        await loadData();
      }
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    }
  };

  const handleSaveCompEdit = async (e) => {
    e.preventDefault();
    if (!editCompTarget || !editCompForm.name.trim() || isSavingCompEdit) return;
    setIsSavingCompEdit(true);
    try {
      const { error } = await updateCompanyEntity(editCompTarget.id, {
        name: editCompForm.name,
        code: editCompForm.code,
      });
      if (error) throw error;
      setFeedback({ type: 'success', message: `Company "${editCompForm.name.trim()}" updated.` });
      setEditCompTarget(null);
      await loadData();
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Failed to update company.' });
    } finally {
      setIsSavingCompEdit(false);
    }
  };

  const handleSaveDeptEdit = async (e) => {
    e.preventDefault();
    if (!editDeptTarget || !editDeptForm.name.trim() || isSavingDeptEdit) return;
    setIsSavingDeptEdit(true);
    try {
      const { error } = await updateDepartmentEntity(editDeptTarget.id, {
        name: editDeptForm.name,
        companyId: editDeptForm.companyId ? parseInt(editDeptForm.companyId, 10) : null,
      });
      if (error) throw error;
      setFeedback({ type: 'success', message: `Department "${editDeptForm.name.trim()}" updated.` });
      setEditDeptTarget(null);
      await loadData();
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Failed to update department.' });
    } finally {
      setIsSavingDeptEdit(false);
    }
  };

  const handleConfirmDeleteOrg = async () => {
    if (!deleteTarget || isDeletingOrg) return;
    setIsDeletingOrg(true);
    setDeleteBlockedMsg(null);
    try {
      const res =
        deleteTarget.type === 'company'
          ? await deleteCompanyEntity(deleteTarget.item.id)
          : await deleteDepartmentEntity(deleteTarget.item.id);

      if (res.error) {
        if (res.blockedByDependencies) {
          setDeleteBlockedMsg(res.error.message);
        } else {
          setFeedback({ type: 'error', message: res.error.message });
        }
        return;
      }

      setFeedback({
        type: 'success',
        message: `${deleteTarget.type === 'company' ? 'Company' : 'Department'} "${deleteTarget.item.name}" permanently deleted.`,
      });
      setDeleteTarget(null);
      await loadData();
    } finally {
      setIsDeletingOrg(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Organization Management Tabs & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-1 text-xs font-semibold" aria-label="Organization Management">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => handleTabChange('companies')}
            className={`pb-3 px-4 border-b-2 flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'companies'
                ? 'border-[#ed1c24] text-[#ed1c24]'
                : 'border-transparent text-gray-500 hover:text-gray-900'
            }`}
          >
            <Building className="w-4 h-4" />
            <span>Companies ({companies.length})</span>
          </button>
          <button
            type="button"
            onClick={() => handleTabChange('departments')}
            className={`pb-3 px-4 border-b-2 flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'departments'
                ? 'border-[#ed1c24] text-[#ed1c24]'
                : 'border-transparent text-gray-500 hover:text-gray-900'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>Departments ({departments.length})</span>
          </button>
        </div>

        <div className="pb-2">
          {activeTab === 'companies' ? (
            <Button
              variant="primary"
              size="sm"
              icon={Plus}
              onClick={() => setIsAddCompModal(true)}
              className="bg-[#ED1C24] hover:bg-[#C1121F]"
            >
              Add Company
            </Button>
          ) : (
            <Button
              variant="primary"
              size="sm"
              icon={Plus}
              onClick={() => setIsAddDeptModal(true)}
              className="bg-[#ED1C24] hover:bg-[#C1121F]"
            >
              Add Department
            </Button>
          )}
        </div>
      </div>

      {/* Content Card */}
      <Card noPadding className="border-gray-200 shadow-xs rounded-[8px] overflow-hidden">
        {isLoading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-2 text-xs text-gray-500">
            <RefreshCw className="w-5 h-5 animate-spin text-[#ED1C24]" />
            <span>Loading organization data...</span>
          </div>
        ) : activeTab === 'companies' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50/80 text-gray-500 uppercase tracking-wider text-[10px] border-b border-gray-100">
                <tr>
                  <th className="py-3.5 px-4 font-semibold">Company Entity</th>
                  <th className="py-3.5 px-4 font-semibold">Code</th>
                  <th className="py-3.5 px-4 font-semibold">Associated Departments</th>
                  <th className="py-3.5 px-4 font-semibold">Created Date</th>
                  <th className="py-3.5 px-4 font-semibold">Status</th>
                  <th className="py-3.5 px-4 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {companies.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-gray-400">
                      No company entities registered yet. Click "Add Company" to create one.
                    </td>
                  </tr>
                ) : (
                  companies.map((comp) => {
                    const deptsInComp = departments.filter((d) => d.company_id === comp.id);
                    return (
                      <tr key={comp.id} className="hover:bg-gray-50/60 transition-colors">
                        <td className="py-3.5 px-4 font-semibold text-gray-900 flex items-center gap-2.5">
                          <div className="p-1.5 rounded-lg bg-gray-100 text-gray-600">
                            <Building className="w-4 h-4" />
                          </div>
                          <span>{comp.name}</span>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-gray-100 text-gray-700 font-semibold">
                            {comp.code || 'LINA'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-gray-600">
                          {deptsInComp.length} {deptsInComp.length === 1 ? 'department' : 'departments'}
                        </td>
                        <td className="py-3.5 px-4 text-gray-500">
                          {comp.created_at ? new Date(comp.created_at).toLocaleDateString() : '—'}
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-[4px] text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Active Entity
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditCompForm({ name: comp.name || '', code: comp.code || '' });
                                setEditCompTarget(comp);
                              }}
                              className="p-1.5 rounded-[6px] border border-gray-200 text-gray-600 hover:text-gray-900 hover:bg-gray-50 transition-colors cursor-pointer"
                              aria-label={`Edit company ${comp.name}`}
                              title="Edit Company"
                            >
                              <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteBlockedMsg(null);
                                setDeleteTarget({ type: 'company', item: comp });
                              }}
                              className="p-1.5 rounded-[6px] border border-gray-200 text-gray-600 hover:text-[#c1121f] hover:bg-red-50 transition-colors cursor-pointer"
                              aria-label={`Delete company ${comp.name}`}
                              title="Delete Company"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50/80 text-gray-500 uppercase tracking-wider text-[10px] border-b border-gray-100">
                <tr>
                  <th className="py-3.5 px-4 font-semibold">Department Name</th>
                  <th className="py-3.5 px-4 font-semibold">Company Entity</th>
                  <th className="py-3.5 px-4 font-semibold">Identifier</th>
                  <th className="py-3.5 px-4 font-semibold">Status</th>
                  <th className="py-3.5 px-4 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {departments.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-gray-400">
                      No departments configured yet. Click "Add Department" to create one.
                    </td>
                  </tr>
                ) : (
                  departments.map((dept) => (
                    <tr key={dept.id} className="hover:bg-gray-50/60 transition-colors">
                      <td className="py-3.5 px-4 font-semibold text-gray-900 flex items-center gap-2.5">
                        <div className="p-1.5 rounded-lg bg-red-50 text-[#ED1C24]">
                          <Building2 className="w-4 h-4" />
                        </div>
                        <span>{dept.name}</span>
                      </td>
                      <td className="py-3.5 px-4 text-gray-600">
                        {dept.companies?.name || 'Linaheim Corporate'}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[11px] text-gray-500">
                        DEP-{String(dept.id).padStart(4, '0')}
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            dept.is_active
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-gray-100 text-gray-500 border-gray-300'
                          }`}
                        >
                          {dept.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditDeptForm({
                                name: dept.name || '',
                                companyId: dept.company_id ? String(dept.company_id) : '',
                              });
                              setEditDeptTarget(dept);
                            }}
                            className="p-1.5 rounded-[6px] border border-gray-200 text-gray-600 hover:text-gray-900 hover:bg-gray-50 transition-colors cursor-pointer"
                            aria-label={`Edit department ${dept.name}`}
                            title="Edit Department"
                          >
                            <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleDeptStatus(dept)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] text-[11px] font-medium transition-colors cursor-pointer border ${
                              dept.is_active
                                ? 'text-gray-600 hover:text-amber-700 hover:bg-amber-50 border-gray-200'
                                : 'text-emerald-700 hover:bg-emerald-50 border-emerald-200'
                            }`}
                          >
                            <Power className="w-3 h-3" />
                            <span>{dept.is_active ? 'Deactivate' : 'Activate'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteBlockedMsg(null);
                              setDeleteTarget({ type: 'department', item: dept });
                            }}
                            className="p-1.5 rounded-[6px] border border-gray-200 text-gray-600 hover:text-[#c1121f] hover:bg-red-50 transition-colors cursor-pointer"
                            aria-label={`Delete department ${dept.name}`}
                            title="Delete Department"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Add Department Modal */}
      {isAddDeptModal && (
        <div className="fixed inset-0 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleCreateDept}
            className="bg-white rounded-[8px] shadow-xl max-w-md w-full p-5 space-y-4 border border-gray-200"
          >
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#ED1C24]" />
                <span>Add Corporate Department</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsAddDeptModal(false)}
                className="text-gray-400 hover:text-gray-600 font-bold cursor-pointer"
              >
                ×
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Department Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Legal & Compliance"
                  value={newDeptName}
                  onChange={(e) => setNewDeptName(e.target.value)}
                  className="w-full p-2.5 border border-gray-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#ED1C24]/20 focus:border-[#ED1C24]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Parent Company Entity <span className="text-red-500">*</span>
                </label>
                <select
                  value={newDeptCompId}
                  onChange={(e) => setNewDeptCompId(e.target.value)}
                  className="w-full p-2.5 border border-gray-300 rounded-lg text-xs bg-white focus:outline-none focus:border-[#ED1C24] focus:ring-1 focus:ring-[#ED1C24]"
                >
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.code ? `(${c.code})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
              <Button
                variant="secondary"
                size="sm"
                type="button"
                onClick={() => setIsAddDeptModal(false)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                type="submit"
                disabled={isSubmittingDept}
                className="bg-[#ED1C24] hover:bg-[#C1121F]"
              >
                {isSubmittingDept ? 'Adding...' : 'Add Department'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Add Company Modal */}
      {isAddCompModal && (
        <div className="fixed inset-0 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleCreateComp}
            className="bg-white rounded-[8px] shadow-xl max-w-md w-full p-5 space-y-4 border border-gray-200"
          >
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                <Building className="w-4 h-4 text-[#ED1C24]" />
                <span>Add Company Entity</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsAddCompModal(false)}
                className="text-gray-400 hover:text-gray-600 font-bold cursor-pointer"
              >
                ×
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Company Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Linaheim Financial Services Inc."
                  value={newCompName}
                  onChange={(e) => setNewCompName(e.target.value)}
                  className="w-full p-2.5 border border-gray-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#ED1C24]/20 focus:border-[#ED1C24]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Company Code (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. LINA-FIN"
                  value={newCompCode}
                  onChange={(e) => setNewCompCode(e.target.value)}
                  className="w-full p-2.5 border border-gray-300 rounded-lg text-xs uppercase font-mono focus:outline-none focus:ring-2 focus:ring-[#ED1C24]/20 focus:border-[#ED1C24]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
              <Button
                variant="secondary"
                size="sm"
                type="button"
                onClick={() => setIsAddCompModal(false)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                type="submit"
                disabled={isSubmittingComp}
                className="bg-[#ED1C24] hover:bg-[#C1121F]"
              >
                {isSubmittingComp ? 'Creating...' : 'Create Company'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Company Modal */}
      <Modal
        isOpen={Boolean(editCompTarget)}
        onClose={() => !isSavingCompEdit && setEditCompTarget(null)}
        title="Edit Company Entity"
      >
        <form onSubmit={handleSaveCompEdit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Company Name <span className="text-[#ed1c24]">*</span>
            </label>
            <input
              type="text"
              required
              value={editCompForm.name}
              onChange={(e) => setEditCompForm((p) => ({ ...p, name: e.target.value }))}
              className="w-full p-2 border border-gray-300 rounded-[6px] text-xs focus:outline-none focus:border-[#ed1c24]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Company Code</label>
            <input
              type="text"
              value={editCompForm.code}
              onChange={(e) => setEditCompForm((p) => ({ ...p, code: e.target.value }))}
              className="w-full p-2 border border-gray-300 rounded-[6px] text-xs uppercase font-mono focus:outline-none focus:border-[#ed1c24]"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
            <Button variant="secondary" size="sm" type="button" onClick={() => setEditCompTarget(null)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" disabled={isSavingCompEdit}>
              {isSavingCompEdit ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Department Modal */}
      <Modal
        isOpen={Boolean(editDeptTarget)}
        onClose={() => !isSavingDeptEdit && setEditDeptTarget(null)}
        title="Edit Department"
      >
        <form onSubmit={handleSaveDeptEdit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Department Name <span className="text-[#ed1c24]">*</span>
            </label>
            <input
              type="text"
              required
              value={editDeptForm.name}
              onChange={(e) => setEditDeptForm((p) => ({ ...p, name: e.target.value }))}
              className="w-full p-2 border border-gray-300 rounded-[6px] text-xs focus:outline-none focus:border-[#ed1c24]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Company Entity</label>
            <select
              value={editDeptForm.companyId}
              onChange={(e) => setEditDeptForm((p) => ({ ...p, companyId: e.target.value }))}
              className="w-full p-2 border border-gray-300 rounded-[6px] text-xs bg-white focus:outline-none focus:border-[#ed1c24]"
            >
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
            <Button variant="secondary" size="sm" type="button" onClick={() => setEditDeptTarget(null)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" disabled={isSavingDeptEdit}>
              {isSavingDeptEdit ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Company / Department Confirmation Modal */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => !isDeletingOrg && setDeleteTarget(null)}
        title={deleteTarget?.type === 'company' ? 'Delete Company Entity' : 'Delete Department'}
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-xs text-gray-700 leading-relaxed">
              Are you sure you want to permanently delete{' '}
              {deleteTarget.type === 'company' ? 'company' : 'department'}{' '}
              <strong className="text-gray-900">&ldquo;{deleteTarget.item.name}&rdquo;</strong>?
            </p>
            {deleteBlockedMsg && (
              <div className="p-3 rounded-[6px] bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{deleteBlockedMsg}</span>
              </div>
            )}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
              <Button variant="secondary" size="sm" type="button" onClick={() => setDeleteTarget(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                type="button"
                icon={Trash2}
                onClick={handleConfirmDeleteOrg}
                disabled={isDeletingOrg || Boolean(deleteBlockedMsg)}
              >
                {isDeletingOrg ? 'Deleting...' : 'Delete'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
