import React from 'react';
import { FileSearch, RotateCcw } from 'lucide-react';
import Button from '../ui/Button';

export function AuditLoadingState() {
  return (
    <div className="divide-y divide-gray-100" aria-busy="true" aria-label="Loading audit logs">
      {Array.from({ length: 6 }).map((_, idx) => (
        <div key={idx} className="px-4 py-3.5 flex items-center justify-between gap-4 animate-pulse">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-7 h-7 rounded-full bg-gray-200 shrink-0" />
            <div className="space-y-1.5 flex-1 max-w-md">
              <div className="h-3 bg-gray-200 rounded w-2/5" />
              <div className="h-2.5 bg-gray-100 rounded w-3/5" />
            </div>
          </div>
          <div className="hidden md:flex items-center gap-4">
            <div className="h-5 w-24 bg-gray-100 rounded" />
            <div className="h-5 w-16 bg-gray-100 rounded" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function AuditEmptyState({ hasActiveFilters, onResetFilters }) {
  return (
    <div className="py-14 px-4 text-center space-y-2.5">
      <div className="w-10 h-10 rounded-lg bg-gray-100 border border-gray-200 text-gray-500 flex items-center justify-center mx-auto">
        <FileSearch className="w-5 h-5" aria-hidden="true" />
      </div>
      <div className="space-y-1">
        <p className="text-sm font-semibold text-gray-900">
          {hasActiveFilters ? 'No matching audit records' : 'No audit events recorded yet'}
        </p>
        <p className="text-xs text-gray-500 max-w-md mx-auto">
          {hasActiveFilters
            ? 'Adjust your search terms or filter criteria to inspect other recorded events.'
            : 'System and administrative actions will appear here automatically as they occur.'}
        </p>
      </div>
      {hasActiveFilters && onResetFilters && (
        <div className="pt-1">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={RotateCcw}
            onClick={onResetFilters}
          >
            Clear Filters
          </Button>
        </div>
      )}
    </div>
  );
}
