import React, { useState, useEffect, useMemo, useCallback, useContext } from 'react';
import {
  RefreshCw,
  Ticket,
  Activity,
  CheckCircle2,
  Wrench,
} from 'lucide-react';
import Button from '../../components/ui/Button';
import AuditMetricCard from '../../components/audit/AuditMetricCard';
import AuditFilterToolbar from '../../components/audit/AuditFilterToolbar';
import AuditLogTable from '../../components/audit/AuditLogTable';
import AuditDetailDrawer from '../../components/audit/AuditDetailDrawer';
import { AuthContext } from '../../context/AuthContext';
import {
  fetchTicketAuditList,
  filterTicketAuditGroups,
} from '../../services/admin/auditLogService';
import {
  subscribeToAuditLogChanges,
  subscribeToTicketChanges,
} from '../../services/realtimeService';

const PAGE_SIZE = 25;

export default function SuperAdminAuditLogs() {
  const { profile } = useContext(AuthContext) || {};
  const viewerRole = profile?.role || 'admin';

  const [ticketGroups, setTicketGroups] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  // Search & Multi-Facet Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [departmentFilter, setDepartmentFilter] = useState('All');
  const [assignedToFilter, setAssignedToFilter] = useState('All');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Sorting, Pagination & Detail Drawer
  const [sortField, setSortField] = useState('lastActionDate');
  const [sortDir, setSortDir] = useState('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedTicket, setSelectedTicket] = useState(null);

  const loadAuditedTickets = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setIsLoading(true);
      setLoadError(null);
    }
    try {
      const { data, error } = await fetchTicketAuditList({ limit: 500 });
      if (error) {
        if (!silent) {
          setLoadError(error.message || 'Unable to load ticket audit trail.');
          setTicketGroups([]);
        }
      } else {
        setTicketGroups(data || []);
        if (silent) setLoadError(null);
      }
    } finally {
      if (!silent) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadAuditedTickets();
  }, [loadAuditedTickets]);

  useEffect(() => {
    const refreshSilently = () => loadAuditedTickets({ silent: true });
    const unsubAudit = subscribeToAuditLogChanges(refreshSilently, { debounceMs: 300 });
    const unsubTickets = subscribeToTicketChanges(refreshSilently, { debounceMs: 300 });
    return () => {
      unsubAudit();
      unsubTickets();
    };
  }, [loadAuditedTickets]);

  const filterOptions = useMemo(() => {
    const categories = new Set();
    const statuses = new Set();
    const departments = new Set();
    const techMap = new Map();

    ticketGroups.forEach((g) => {
      if (g.category) categories.add(g.category);
      if (g.status) statuses.add(g.status);
      if (g.department) departments.add(g.department);
      if (g.assignedToId && g.assignedToName && g.assignedToName !== 'Unassigned') {
        techMap.set(g.assignedToId, g.assignedToName);
      }
    });

    return {
      categories: Array.from(categories).sort(),
      statuses: Array.from(statuses).sort(),
      departments: Array.from(departments).sort(),
      technicians: Array.from(techMap.entries()).sort((a, b) => a[1].localeCompare(b[1])),
    };
  }, [ticketGroups]);

  const filteredTickets = useMemo(() => {
    const matched = filterTicketAuditGroups(ticketGroups, {
      search: searchQuery,
      category: categoryFilter,
      status: statusFilter,
      department: departmentFilter,
      assignedTo: assignedToFilter,
      dateFrom,
      dateTo,
    });

    return [...matched].sort((a, b) => {
      let cmp = 0;
      if (sortField === 'lastActionDate') {
        cmp = new Date(a.lastActionDate).getTime() - new Date(b.lastActionDate).getTime();
      } else if (sortField === 'ticketNumber') {
        cmp = String(a.ticketNumber || '').localeCompare(String(b.ticketNumber || ''));
      } else if (sortField === 'category') {
        cmp = String(a.category || '').localeCompare(String(b.category || ''));
      } else if (sortField === 'status') {
        cmp = String(a.status || '').localeCompare(String(b.status || ''));
      } else if (sortField === 'totalActivities') {
        cmp = (a.totalActivities || 0) - (b.totalActivities || 0);
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [
    ticketGroups,
    searchQuery,
    categoryFilter,
    statusFilter,
    departmentFilter,
    assignedToFilter,
    dateFrom,
    dateTo,
    sortField,
    sortDir,
  ]);

  const metrics = useMemo(() => {
    let totalEvents = 0;
    let resolvedCount = 0;
    let withTechActivity = 0;

    filteredTickets.forEach((t) => {
      totalEvents += t.totalActivities || 0;
      if (t.status === 'Resolved' || t.status === 'Closed') resolvedCount += 1;
      if (t.lastItSupportActivity) withTechActivity += 1;
    });

    return {
      auditedTickets: filteredTickets.length,
      totalEvents,
      resolvedCount,
      withTechActivity,
    };
  }, [filteredTickets]);

  const totalPages = Math.max(1, Math.ceil(filteredTickets.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedTickets = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredTickets.slice(start, start + PAGE_SIZE);
  }, [filteredTickets, safePage]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    categoryFilter !== 'All' ||
    statusFilter !== 'All' ||
    departmentFilter !== 'All' ||
    assignedToFilter !== 'All' ||
    dateFrom !== '' ||
    dateTo !== '';

  const resetAllFilters = () => {
    setSearchQuery('');
    setCategoryFilter('All');
    setStatusFilter('All');
    setDepartmentFilter('All');
    setAssignedToFilter('All');
    setDateFrom('');
    setDateTo('');
    setCurrentPage(1);
  };

  const handleSortChange = (field) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'lastActionDate' || field === 'totalActivities' ? 'desc' : 'asc');
    }
    setCurrentPage(1);
  };

  const updateFilter = (setter) => (value) => {
    setter(value);
    setCurrentPage(1);
  };

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900 tracking-tight">Audit Logs</h1>
          <p className="text-xs text-gray-600 mt-0.5">
            Track ticket lifecycle activity, last actors, and complete chronological audit trails.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={RefreshCw}
            onClick={loadAuditedTickets}
            disabled={isLoading}
            className="h-9"
          >
            Refresh
          </Button>
        </div>
      </div>

      {/* Summary Metrics (Computed strictly from genuine ticket audit records) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <AuditMetricCard
          label="Audited Tickets"
          value={isLoading ? '—' : metrics.auditedTickets}
          icon={Ticket}
          tone="brand"
        />
        <AuditMetricCard
          label="Recorded Activities"
          value={isLoading ? '—' : metrics.totalEvents}
          icon={Activity}
          tone="neutral"
        />
        <AuditMetricCard
          label="With IT Support Activity"
          value={isLoading ? '—' : metrics.withTechActivity}
          icon={Wrench}
          tone="neutral"
        />
        <AuditMetricCard
          label="Resolved Tickets"
          value={isLoading ? '—' : metrics.resolvedCount}
          icon={CheckCircle2}
          tone="success"
        />
      </div>

      {/* Search & Filter Toolbar */}
      <AuditFilterToolbar
        searchQuery={searchQuery}
        onSearchChange={updateFilter(setSearchQuery)}
        categoryFilter={categoryFilter}
        onCategoryChange={updateFilter(setCategoryFilter)}
        statusFilter={statusFilter}
        onStatusChange={updateFilter(setStatusFilter)}
        departmentFilter={departmentFilter}
        onDepartmentChange={updateFilter(setDepartmentFilter)}
        assignedToFilter={assignedToFilter}
        onAssignedToChange={updateFilter(setAssignedToFilter)}
        dateFrom={dateFrom}
        onDateFromChange={updateFilter(setDateFrom)}
        dateTo={dateTo}
        onDateToChange={updateFilter(setDateTo)}
        filterOptions={filterOptions}
        hasActiveFilters={hasActiveFilters}
        onResetFilters={resetAllFilters}
        totalFiltered={filteredTickets.length}
        pageCount={paginatedTickets.length}
      />

      {/* Level 1: Ticket-Based Audit List */}
      <AuditLogTable
        tickets={paginatedTickets}
        isLoading={isLoading}
        loadError={loadError}
        hasActiveFilters={hasActiveFilters}
        onResetFilters={resetAllFilters}
        onSelectTicket={setSelectedTicket}
        selectedTicketId={selectedTicket?.ticketId || null}
        sortField={sortField}
        onSortChange={handleSortChange}
        currentPage={safePage}
        totalPages={totalPages}
        totalMatching={filteredTickets.length}
        pageSize={PAGE_SIZE}
        onPageChange={setCurrentPage}
        viewerRole={viewerRole}
      />

      {/* Level 2 & 3: Ticket Audit Details & Complete Audit Trail Drawer */}
      <AuditDetailDrawer
        isOpen={Boolean(selectedTicket)}
        onClose={() => setSelectedTicket(null)}
        ticketAudit={selectedTicket}
        viewerRole={viewerRole}
      />
    </div>
  );
}
