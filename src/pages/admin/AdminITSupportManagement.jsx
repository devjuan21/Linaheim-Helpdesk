import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Search,
  UserPlus,
  RefreshCw,
  AlertTriangle,
  Users,
  CheckCircle2,
  XCircle,
  X,
  ChevronLeft,
  ChevronRight,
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
  adminInitiatePasswordReset,
} from '../../services/authService';
import { useAuth } from '../../context/useAuth';
import { useToast } from '../../context/useToast';
import AccountProvisioningModal from '../../components/auth/AccountProvisioningModal';
import EmployeeDetailDrawer from '../../components/employees/EmployeeDetailDrawer';
import SupportLevelBadge from '../../components/ui/SupportLevelBadge';
import { subscribeToProfileChanges } from '../../services/realtimeService';

const PAGE_SIZE = 10;

function getInitials(firstName, lastName, email) {
  const f = (firstName || '').trim();
  const l = (lastName || '').trim();
  if (f && l) return `${f[0]}${l[0]}`.toUpperCase();
  if (f) return f.slice(0, 2).toUpperCase();
  if (email) return email[0].toUpperCase();
  return 'IT';
}

export default function AdminITSupportManagement() {
  const { profile, role } = useAuth();
  const { toast } = useToast();

  const [technicians, setTechnicians] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'active' | 'inactive'
  const [levelFilter, setLevelFilter] = useState('all'); // 'all' | 'L1' | 'L2'
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);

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
    supportLevel: 'L1',
  });
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Delete Technician Confirmation Modal
  const [deleteCandidate, setDeleteCandidate] = useState(null);
  const [deleteReason, setDeleteReason] = useState('');

  // Right-side Employee Details Drawer state
  const [selectedTechId, setSelectedTechId] = useState(null);
  const [selectedTechSummary, setSelectedTechSummary] = useState(null);
  const [drawerRefreshKey, setDrawerRefreshKey] = useState(0);
  const [resetCandidate, setResetCandidate] = useState(null);
  const [isSendingReset, setIsSendingReset] = useState(false);

  const handleOpenTechDrawer = (tech) => {
    setSelectedTechId(tech.id);
    setSelectedTechSummary(tech);
  };

  const loadTeam = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setIsLoading(true);
      setLoadError(null);
    }
    try {
      const [{ data, error }, metaRes] = await Promise.all([
        fetchITSupportTeam(),
        fetchProvisioningMetadata(),
      ]);
      if (error) {
        if (!silent) {
          setTechnicians([]);
          setLoadError(error.message || 'Failed to load IT Support team.');
        }
      } else {
        const rawList = data || [];
        const scopedList =
          role === 'admin' && profile?.company_id
            ? rawList.filter(
                (t) =>
                  String(t.company_id ?? t.companies?.id ?? '') ===
                  String(profile.company_id)
              )
            : rawList;
        setTechnicians(scopedList);
        if (silent) setLoadError(null);
      }
      if (metaRes?.companies) setCompanies(metaRes.companies);
      if (metaRes?.departments) setDepartments(metaRes.departments);
    } catch (err) {
      if (!silent) {
        setTechnicians([]);
        setLoadError(err?.message || 'Failed to load IT Support team.');
      }
    } finally {
      if (!silent) {
        setIsLoading(false);
      }
    }
  }, [role, profile?.company_id]);

  useEffect(() => {
    loadTeam();
  }, [loadTeam]);

  useEffect(() => {
    const unsubscribe = subscribeToProfileChanges(
      () => {
        loadTeam({ silent: true });
      },
      { debounceMs: 300 }
    );
    return () => unsubscribe();
  }, [loadTeam]);

  // Summary Statistics (strictly from actual Supabase records)
  const summaryStats = useMemo(() => {
    const total = technicians.length;
    const active = technicians.filter((t) => t.is_active !== false).length;
    const inactive = technicians.filter((t) => t.is_active === false).length;
    return { total, active, inactive };
  }, [technicians]);

  // Department options derived from metadata or active records
  const departmentOptions = useMemo(() => {
    const map = new Map();
    departments.forEach((d) => {
      if (d?.id != null && d?.name) map.set(String(d.id), d.name);
    });
    technicians.forEach((t) => {
      const deptId = t.department_id ?? t.departments?.id;
      const deptName = t.departments?.name;
      if (deptId != null && deptName && !map.has(String(deptId))) {
        map.set(String(deptId), deptName);
      }
    });
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [departments, technicians]);

  const filteredTeam = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return technicians.filter((t) => {
      if (statusFilter === 'active' && t.is_active === false) return false;
      if (statusFilter === 'inactive' && t.is_active !== false) return false;
      if (levelFilter !== 'all' && (t.support_level || 'L1') !== levelFilter) return false;

      if (departmentFilter !== 'all') {
        const deptId = String(t.department_id ?? t.departments?.id ?? '');
        if (deptId !== departmentFilter) return false;
      }

      if (q) {
        const name = `${t.first_name || ''} ${t.last_name || ''}`.toLowerCase();
        const email = (t.email || '').toLowerCase();
        const dept = (t.departments?.name || '').toLowerCase();
        const empId = (t.employee_id || t.employeeId || '').toLowerCase();
        if (!name.includes(q) && !email.includes(q) && !dept.includes(q) && !empId.includes(q)) {
          return false;
        }
      }

      return true;
    });
  }, [technicians, searchQuery, statusFilter, levelFilter, departmentFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredTeam.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedTeam = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredTeam.slice(start, start + PAGE_SIZE);
  }, [filteredTeam, safePage]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    statusFilter !== 'all' ||
    levelFilter !== 'all' ||
    departmentFilter !== 'all';

  const handleClearFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setLevelFilter('all');
    setDepartmentFilter('all');
    setCurrentPage(1);
  };

  const handleOpenEdit = (tech) => {
    setEditCandidate(tech);
    setEditForm({
      firstName: tech.first_name || '',
      lastName: tech.last_name || '',
      departmentId: String(tech.department_id ?? tech.departments?.id ?? ''),
      companyId: String(tech.company_id ?? tech.companies?.id ?? ''),
      supportLevel: tech.support_level === 'L2' ? 'L2' : 'L1',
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
        supportLevel: editForm.supportLevel,
      });
      if (error) {
        toast.error(error.message || 'Failed to update technician.');
        return;
      }
      toast.success(`Technician ${editForm.firstName.trim()} ${editForm.lastName.trim()} updated.`);
      setEditCandidate(null);
      await loadTeam();
      setDrawerRefreshKey((k) => k + 1);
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
      setDrawerRefreshKey((k) => k + 1);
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
      if (selectedTechId === deleteCandidate.id) {
        setSelectedTechId(null);
        setSelectedTechSummary(null);
      }
      toast.success(`Technician account for ${fullName} deleted while preserving ticket history.`);
      setDeleteCandidate(null);
      setDeleteReason('');
    } finally {
      setPendingActionId(null);
    }
  };

  const statCards = [
    {
      label: 'Total Technicians',
      value: isLoading ? '—' : summaryStats.total,
      icon: Users,
      iconClass: 'text-[#ed1c24] bg-red-50',
    },
    {
      label: 'Active Technicians',
      value: isLoading ? '—' : summaryStats.active,
      icon: CheckCircle2,
      iconClass: 'text-emerald-700 bg-emerald-50',
    },
    {
      label: 'Inactive Technicians',
      value: isLoading ? '—' : summaryStats.inactive,
      icon: XCircle,
      iconClass: 'text-gray-600 bg-gray-100',
    },
  ];

  const selectClass =
    'h-9 px-2.5 border border-gray-200 rounded-[6px] text-xs font-medium bg-white text-gray-800 focus:outline-none focus:border-[#ed1c24] transition-colors cursor-pointer';

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900 tracking-tight">IT Support Team</h1>
          <p className="text-xs text-gray-600 mt-0.5">
            Manage technicians, account status, and team information.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => setIsProvisionModalOpen(true)}
            icon={UserPlus}
            className="h-9 bg-[#ed1c24] hover:bg-[#c1121f] text-white"
          >
            Add Technician
          </Button>
        </div>
      </div>

      {/* Compact Summary Statistics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="bg-white border border-gray-200 rounded-[8px] px-4 py-3 flex items-center justify-between"
            >
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                  {card.label}
                </p>
                <p className="text-2xl font-bold text-gray-900 tabular-nums mt-0.5">
                  {card.value}
                </p>
              </div>
              <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${card.iconClass}`}>
                <Icon className="w-4 h-4" aria-hidden="true" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Unified Search & Filter Toolbar */}
      <Card noPadding className="p-3.5 bg-white border border-gray-200 rounded-[8px]">
        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              placeholder="Search by Employee ID, name, email, or department..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Search technicians"
              className="w-full h-9 pl-9 pr-3 border border-gray-200 rounded-[6px] text-xs text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-[#ed1c24]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Filter by account status"
              className={selectClass}
            >
              <option value="all">Status: All</option>
              <option value="active">Status: Active</option>
              <option value="inactive">Status: Inactive</option>
            </select>

            <select
              value={levelFilter}
              onChange={(e) => {
                setLevelFilter(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Filter by support level"
              className={selectClass}
            >
              <option value="all">Level: All</option>
              <option value="L1">Level 1 (L1)</option>
              <option value="L2">Level 2 (L2)</option>
            </select>

            <select
              value={departmentFilter}
              onChange={(e) => {
                setDepartmentFilter(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Filter by department"
              className={selectClass}
            >
              <option value="all">Department: All</option>
              {departmentOptions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="inline-flex items-center gap-1 h-9 px-2.5 rounded-[6px] border border-gray-200 bg-gray-50 hover:bg-gray-100 text-xs font-medium text-gray-700 cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Clear</span>
              </button>
            )}

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={loadTeam}
              disabled={isLoading}
              icon={RefreshCw}
              className="h-9"
            >
              Refresh
            </Button>

            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => setIsProvisionModalOpen(true)}
              icon={UserPlus}
              className="h-9 bg-[#ed1c24] hover:bg-[#c1121f] text-white sm:hidden"
            >
              Add Technician
            </Button>
          </div>
        </div>

        <div className="mt-2.5 pt-2 border-t border-gray-100 flex items-center justify-between text-[11px] text-gray-500">
          <span className="tabular-nums">
            Showing <strong className="text-gray-900">{filteredTeam.length}</strong> of{' '}
            <strong className="text-gray-900">{technicians.length}</strong> technician(s)
          </span>
          {totalPages > 1 && (
            <span className="tabular-nums">
              Page {safePage} of {totalPages}
            </span>
          )}
        </div>
      </Card>

      {/* Technician Directory */}
      {isLoading ? (
        <Card noPadding className="p-10 bg-white border border-gray-200 rounded-[8px]">
          <div className="flex items-center justify-center gap-2 text-xs text-gray-500">
            <RefreshCw className="w-4 h-4 animate-spin text-[#ed1c24]" aria-hidden="true" />
            <span>Loading IT Support technicians...</span>
          </div>
        </Card>
      ) : loadError ? (
        <Card noPadding className="p-10 bg-white border border-red-200 rounded-[8px] text-center space-y-3">
          <AlertTriangle className="w-7 h-7 text-[#c1121f] mx-auto" aria-hidden="true" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-gray-900">Unable to load IT Support Team</p>
            <p className="text-xs text-[#c1121f]">{loadError}</p>
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={loadTeam}>
            Retry
          </Button>
        </Card>
      ) : filteredTeam.length === 0 ? (
        <Card noPadding className="p-10 bg-white border border-gray-200 rounded-[8px] text-center space-y-3">
          <Users className="w-8 h-8 text-gray-300 mx-auto" aria-hidden="true" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-gray-900">
              {hasActiveFilters ? 'No matching technicians found' : 'No IT Support technicians found'}
            </p>
            <p className="text-xs text-gray-500 max-w-md mx-auto">
              {hasActiveFilters
                ? 'Try clearing or adjusting your search query and filter selections.'
                : 'No technician accounts exist yet. Click "Add Technician" to provision a new specialist account.'}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2">
            {hasActiveFilters ? (
              <Button type="button" variant="secondary" size="sm" onClick={handleClearFilters}>
                Clear Filters
              </Button>
            ) : (
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => setIsProvisionModalOpen(true)}
                icon={UserPlus}
                className="bg-[#ed1c24] hover:bg-[#c1121f] text-white"
              >
                Add Technician
              </Button>
            )}
          </div>
        </Card>
      ) : (
        <Card noPadding className="bg-white border border-gray-200 rounded-[8px] overflow-hidden">
          {/* Desktop Full-Width Directory Table */}
          <div className="hidden md:block w-full overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[#f9fafb] text-[10px] font-semibold uppercase tracking-wider text-gray-500 border-b border-gray-200">
                <tr>
                  <th className="py-3 px-4">Technician</th>
                  <th className="py-3 px-4">Position</th>
                  <th className="py-3 px-4">Email</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {paginatedTeam.map((tech) => {
                  const fullName =
                    `${tech.first_name || ''} ${tech.last_name || ''}`.trim() || tech.email;
                  const empId = tech.employee_id || tech.employeeId || null;
                  const initials = getInitials(tech.first_name, tech.last_name, tech.email);
                  const isActive = tech.is_active !== false;

                  return (
                    <tr
                      key={tech.id}
                      tabIndex={0}
                      onClick={() => handleOpenTechDrawer(tech)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleOpenTechDrawer(tech);
                        }
                      }}
                      className="hover:bg-gray-50/80 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ed1c24] focus:bg-red-50/40"
                    >
                      {/* 1. Technician */}
                      <td className="py-3 px-4 align-middle">
                        <div className="flex items-center gap-3 min-w-0">
                          {tech.avatar_url ? (
                            <img
                              src={tech.avatar_url}
                              alt={fullName}
                              className="w-8 h-8 rounded-full object-cover border border-gray-200 shrink-0"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-red-50 text-[#ed1c24] font-semibold text-xs flex items-center justify-center border border-red-200 shrink-0">
                              {initials}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="font-semibold text-gray-900 truncate">{fullName}</div>
                            {empId && (
                              <div className="font-mono text-[11px] text-gray-500 truncate">
                                {empId}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* 2. Position */}
                      <td className="py-3 px-4 align-middle text-gray-700 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span>{tech.job_title || 'IT Support Specialist'}</span>
                          <SupportLevelBadge level={tech.support_level || 'L1'} />
                        </div>
                      </td>

                      {/* 3. Email */}
                      <td className="py-3 px-4 align-middle">
                        <div className="text-gray-800 font-mono text-[11px] truncate max-w-[240px]">
                          {tech.email}
                        </div>
                        {tech.phone_number && (
                          <div className="text-[11px] text-gray-500 font-mono">
                            {tech.phone_number}
                          </div>
                        )}
                      </td>

                      {/* 4. Department */}
                      <td className="py-3 px-4 align-middle">
                        <div className="font-medium text-gray-800">
                          {tech.departments?.name || 'IT Operations'}
                        </div>
                        {tech.companies?.name && (
                          <div className="text-[11px] text-gray-500">{tech.companies.name}</div>
                        )}
                      </td>

                      {/* 5. Status */}
                      <td className="py-3 px-4 align-middle whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-[4px] text-[11px] font-semibold ${
                            isActive
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-gray-100 text-gray-600 border border-gray-200'
                          }`}
                        >
                          {isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Compact Cards */}
          <div className="md:hidden divide-y divide-gray-100">
            {paginatedTeam.map((tech) => {
              const fullName =
                `${tech.first_name || ''} ${tech.last_name || ''}`.trim() || tech.email;
              const empId = tech.employee_id || tech.employeeId || null;
              const initials = getInitials(tech.first_name, tech.last_name, tech.email);
              const isActive = tech.is_active !== false;

              return (
                <div
                  key={tech.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleOpenTechDrawer(tech)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleOpenTechDrawer(tech);
                    }
                  }}
                  className="p-4 space-y-3 hover:bg-gray-50/80 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ed1c24]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {tech.avatar_url ? (
                        <img
                          src={tech.avatar_url}
                          alt={fullName}
                          className="w-9 h-9 rounded-full object-cover border border-gray-200 shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-red-50 text-[#ed1c24] font-semibold text-xs flex items-center justify-center border border-red-200 shrink-0">
                          {initials}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-gray-900 truncate">
                          {fullName}
                        </div>
                        <div className="text-[11px] text-gray-500">
                          {tech.job_title || 'IT Support Specialist'}
                          {empId ? ` • ${empId}` : ''}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-[4px] text-[10px] font-semibold shrink-0 ${
                        isActive
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-gray-100 text-gray-600 border border-gray-200'
                      }`}
                    >
                      {isActive ? 'Active' : 'Inactive'}
                    </span>
                  </div>

                  <div className="text-xs text-gray-600 space-y-1">
                    <div className="font-mono text-[11px] truncate">{tech.email}</div>
                    <div>
                      {tech.departments?.name || 'IT Operations'}
                      {tech.companies?.name ? ` • ${tech.companies.name}` : ''}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="px-4 py-3 border-t border-gray-100 bg-[#f9fafb]/70 flex items-center justify-between text-xs text-gray-600">
              <span className="tabular-nums">
                Page {safePage} of {totalPages}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Previous</span>
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </Card>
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

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">IT Support Level</label>
            <select
              value={editForm.supportLevel}
              onChange={(e) => setEditForm((p) => ({ ...p, supportLevel: e.target.value }))}
              className="w-full p-2 border border-gray-300 rounded-[6px] text-xs bg-white focus:outline-none focus:border-[#ed1c24]"
            >
              <option value="L1">Level 1 (L1) — Frontline Support</option>
              <option value="L2">Level 2 (L2) — Escalation & Specialist</option>
            </select>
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
            <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">IT Support Level</label>
            <select
              value={editForm.supportLevel}
              onChange={(e) => setEditForm((p) => ({ ...p, supportLevel: e.target.value }))}
              className="w-full p-2 border border-gray-300 rounded-[6px] text-xs bg-white focus:outline-none focus:border-[#ed1c24]"
            >
              <option value="L1">Level 1 (L1) — Frontline Support</option>
              <option value="L2">Level 2 (L2) — Escalation & Specialist</option>
            </select>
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
                onClick={handleConfirmDelete}
                disabled={pendingActionId === deleteCandidate.id}
                className="bg-[#c1121f] hover:bg-red-800 text-white"
              >
                {pendingActionId === deleteCandidate.id ? 'Deleting...' : 'Confirm Delete'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Right-Side Employee Details Drawer */}
      <EmployeeDetailDrawer
        isOpen={Boolean(selectedTechId)}
        employeeId={selectedTechId}
        initialEmployee={selectedTechSummary}
        refreshTrigger={drawerRefreshKey}
        onClose={() => {
          setSelectedTechId(null);
          setSelectedTechSummary(null);
        }}
        onEdit={(emp) => handleOpenEdit(emp)}
        onResetPassword={(emp) => setResetCandidate(emp)}
        onToggleActive={(emp) => handleToggleActive(emp)}
        onDelete={(emp) => setDeleteCandidate(emp)}
        pendingActionId={pendingActionId}
      />

      {/* Password Reset Confirmation Modal */}
      <Modal
        isOpen={Boolean(resetCandidate)}
        onClose={() => setResetCandidate(null)}
        title="Send Password Reset Link"
      >
        {resetCandidate && (
          <div className="space-y-4 text-xs">
            <p className="text-gray-600 leading-relaxed">
              Send a secure password reset email to{' '}
              <strong className="text-gray-900">{resetCandidate.email}</strong>?
            </p>
            <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">IT Support Level</label>
            <select
              value={editForm.supportLevel}
              onChange={(e) => setEditForm((p) => ({ ...p, supportLevel: e.target.value }))}
              className="w-full p-2 border border-gray-300 rounded-[6px] text-xs bg-white focus:outline-none focus:border-[#ed1c24]"
            >
              <option value="L1">Level 1 (L1) — Frontline Support</option>
              <option value="L2">Level 2 (L2) — Escalation & Specialist</option>
            </select>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
              <Button
                variant="secondary"
                size="sm"
                type="button"
                onClick={() => setResetCandidate(null)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                type="button"
                disabled={isSendingReset}
                onClick={async () => {
                  setIsSendingReset(true);
                  try {
                    const { error } = await adminInitiatePasswordReset({ email: resetCandidate.email });
                    if (error) {
                      toast.error(error.message || 'Failed to send password reset link.');
                    } else {
                      toast.success(`Password reset link sent to ${resetCandidate.email}.`);
                      setResetCandidate(null);
                    }
                  } finally {
                    setIsSendingReset(false);
                  }
                }}
              >
                {isSendingReset ? 'Sending...' : 'Send Reset Link'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
