import React, { useState } from 'react';
import { Search, X, Filter, RotateCcw } from 'lucide-react';
import Button from '../ui/Button';

export default function AuditFilterToolbar({
  searchQuery,
  onSearchChange,
  categoryFilter,
  onCategoryChange,
  statusFilter,
  onStatusChange,
  departmentFilter,
  onDepartmentChange,
  assignedToFilter,
  onAssignedToChange,
  dateFrom,
  onDateFromChange,
  dateTo,
  onDateToChange,
  filterOptions,
  hasActiveFilters,
  onResetFilters,
  totalFiltered,
  pageCount,
}) {
  const [showAdvanced, setShowAdvanced] = useState(false);

  const activeChips = [
    searchQuery.trim()
      ? { key: 'search', label: `Search: "${searchQuery.trim()}"`, clear: () => onSearchChange('') }
      : null,
    categoryFilter !== 'All'
      ? { key: 'category', label: `Category: ${categoryFilter}`, clear: () => onCategoryChange('All') }
      : null,
    statusFilter !== 'All'
      ? { key: 'status', label: `Status: ${statusFilter}`, clear: () => onStatusChange('All') }
      : null,
    departmentFilter !== 'All'
      ? { key: 'department', label: `Department: ${departmentFilter}`, clear: () => onDepartmentChange('All') }
      : null,
    assignedToFilter !== 'All'
      ? { key: 'assignedTo', label: 'Filtered by Technician', clear: () => onAssignedToChange('All') }
      : null,
    dateFrom
      ? { key: 'from', label: `From: ${dateFrom}`, clear: () => onDateFromChange('') }
      : null,
    dateTo
      ? { key: 'to', label: `To: ${dateTo}`, clear: () => onDateToChange('') }
      : null,
  ].filter(Boolean);

  return (
    <div className="bg-white border border-gray-200 rounded-lg p-4 space-y-3">
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
        {/* Search Input */}
        <div className="relative flex-1">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
            <Search className="w-4 h-4" aria-hidden="true" />
          </div>
          <input
            type="text"
            placeholder="Search by ticket #, ticket type, requester, or IT Support technician..."
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            aria-label="Search audited tickets"
            className="w-full pl-9 pr-8 h-9 border border-gray-300 rounded-lg text-xs text-gray-900 placeholder-gray-400 bg-white focus:outline-none focus:border-[#ed1c24] focus:ring-2 focus:ring-[#ed1c24]/15"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-gray-400 hover:text-gray-700 cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Primary Facets */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={categoryFilter}
            onChange={(e) => onCategoryChange(e.target.value)}
            aria-label="Filter by category"
            className="h-9 px-2.5 border border-gray-200 rounded-[6px] text-xs font-medium bg-white text-gray-800 focus:outline-none focus:border-[#ed1c24] cursor-pointer"
          >
            <option value="All">All Categories</option>
            {(filterOptions.categories || []).map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => onStatusChange(e.target.value)}
            aria-label="Filter by status"
            className="h-9 px-2.5 border border-gray-200 rounded-[6px] text-xs font-medium bg-white text-gray-800 focus:outline-none focus:border-[#ed1c24] cursor-pointer"
          >
            <option value="All">All Statuses</option>
            {(filterOptions.statuses || []).map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={Filter}
            onClick={() => setShowAdvanced((prev) => !prev)}
            className="h-9"
          >
            {showAdvanced ? 'Less Filters' : 'More Filters'}
          </Button>

          {hasActiveFilters && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              icon={RotateCcw}
              onClick={onResetFilters}
              className="h-9"
            >
              Clear Filters
            </Button>
          )}
        </div>
      </div>

      {/* Expandable Multi-Facet Filters */}
      {showAdvanced && (
        <div className="pt-3 border-t border-gray-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div>
            <label className="block text-[11px] font-semibold text-gray-500 uppercase mb-1">
              From Date
            </label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => onDateFromChange(e.target.value)}
              className="w-full h-9 px-2.5 border border-gray-300 rounded-lg text-xs bg-white text-gray-800 focus:outline-none focus:border-[#ed1c24]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-gray-500 uppercase mb-1">
              To Date
            </label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => onDateToChange(e.target.value)}
              className="w-full h-9 px-2.5 border border-gray-300 rounded-lg text-xs bg-white text-gray-800 focus:outline-none focus:border-[#ed1c24]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-gray-500 uppercase mb-1">
              Department
            </label>
            <select
              value={departmentFilter}
              onChange={(e) => onDepartmentChange(e.target.value)}
              className="w-full h-9 px-2.5 border border-gray-300 rounded-lg text-xs bg-white text-gray-800 focus:outline-none focus:border-[#ed1c24]"
            >
              <option value="All">All Departments</option>
              {(filterOptions.departments || []).map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-gray-500 uppercase mb-1">
              Assigned Technician
            </label>
            <select
              value={assignedToFilter}
              onChange={(e) => onAssignedToChange(e.target.value)}
              className="w-full h-9 px-2.5 border border-gray-300 rounded-lg text-xs bg-white text-gray-800 focus:outline-none focus:border-[#ed1c24]"
            >
              <option value="All">All Technicians</option>
              <option value="unassigned">Unassigned</option>
              {(filterOptions.technicians || []).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Active Filter Indicators & Result Count */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-gray-500">
        <div className="flex flex-wrap items-center gap-1.5">
          <span>
            Showing <strong className="text-gray-900 tabular-nums">{pageCount}</strong> of{' '}
            <strong className="text-gray-900 tabular-nums">{totalFiltered}</strong> audited ticket(s)
          </span>
          {activeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={chip.clear}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 hover:bg-gray-200 border border-gray-200 cursor-pointer"
            >
              <span>{chip.label}</span>
              <X className="w-3 h-3" aria-hidden="true" />
            </button>
          ))}
        </div>
        <span className="font-mono text-gray-400">Ticket-Based Audit Ledger</span>
      </div>
    </div>
  );
}
