import React from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronRight,
  ChevronLeft,
  ArrowUpDown,
  AlertTriangle,
} from 'lucide-react';
import Button from '../ui/Button';
import StatusBadge from '../ui/StatusBadge';
import { AuditLoadingState, AuditEmptyState } from './AuditEmptyState';

function formatDateTime(ts) {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(ts);
  }
}

export default function AuditLogTable({
  tickets,
  isLoading,
  loadError,
  hasActiveFilters,
  onResetFilters,
  onSelectTicket,
  selectedTicketId = null,
  sortField,
  onSortChange,
  currentPage,
  totalPages,
  totalMatching = 0,
  pageSize = 25,
  onPageChange,
  viewerRole = 'admin',
}) {
  const rolePrefix = viewerRole === 'super_admin' ? '/super-admin' : '/admin';

  const handleRowKeyDown = (e, item) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelectTicket(item);
    }
  };

  const renderSortButton = (field, label) => {
    const active = sortField === field;
    return (
      <button
        type="button"
        onClick={() => onSortChange(field)}
        className={`inline-flex items-center gap-1 text-left leading-tight font-semibold uppercase tracking-wide cursor-pointer hover:text-gray-900 ${
          active ? 'text-[#ed1c24]' : 'text-gray-600'
        }`}
      >
        <span>{label}</span>
        <ArrowUpDown className="w-3 h-3 shrink-0" aria-hidden="true" />
      </button>
    );
  };

  if (loadError) {
    return (
      <div className="bg-white border border-gray-200 rounded-lg p-10 text-center space-y-2">
        <AlertTriangle className="w-6 h-6 text-[#c1121f] mx-auto" aria-hidden="true" />
        <p className="text-sm font-semibold text-gray-900">Unable to load audited tickets</p>
        <p className="text-xs text-gray-600">{loadError}</p>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
        <AuditLoadingState />
      </div>
    );
  }

  if (!tickets || tickets.length === 0) {
    return (
      <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
        <AuditEmptyState
          hasActiveFilters={hasActiveFilters}
          onResetFilters={onResetFilters}
        />
      </div>
    );
  }

  return (
    <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
      {/* Desktop & Tablet Table: 9 Columns fitted to 100% width with no horizontal scroll */}
      <div className="hidden md:block w-full">
        <table className="w-full table-fixed text-left text-xs border-collapse">
          <colgroup>
            <col className="w-[9%]" />
            <col className="w-[21%]" />
            <col className="w-[10%]" />
            <col className="w-[14%]" />
            <col className="w-[10%]" />
            <col className="w-[12%]" />
            <col className="w-[12%]" />
            <col className="w-[6%]" />
            <col className="w-[6%]" />
          </colgroup>
          <thead className="bg-[#f9fafb] text-[10px] border-b border-gray-200">
            <tr>
              <th className="py-2.5 px-2">
                {renderSortButton('ticketNumber', 'Ticket #')}
              </th>
              <th className="py-2.5 px-2 font-semibold text-gray-600 uppercase tracking-wide leading-tight">
                Ticket Subject
              </th>
              <th className="py-2.5 px-2">
                {renderSortButton('category', 'Category')}
              </th>
              <th className="py-2.5 px-2 font-semibold text-gray-600 uppercase tracking-wide leading-tight">
                Requester
              </th>
              <th className="py-2.5 px-2">
                {renderSortButton('status', 'Status')}
              </th>
              <th className="py-2.5 px-2">
                {renderSortButton('lastActionDate', 'Last Action')}
              </th>
              <th className="py-2.5 px-2 font-semibold text-gray-600 uppercase tracking-wide leading-tight">
                Last Actor
              </th>
              <th className="py-2.5 px-2 text-center">
                {renderSortButton('totalActivities', 'Logs')}
              </th>
              <th className="py-2.5 px-2 text-right font-semibold text-gray-600 uppercase tracking-wide leading-tight">
                Trail
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {tickets.map((t) => {
              const isSelected = selectedTicketId != null && selectedTicketId === t.ticketId;
              const lastActor = t.lastActivity?.actor;

              return (
                <tr
                  key={t.ticketId}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectTicket(t)}
                  onKeyDown={(e) => handleRowKeyDown(e, t)}
                  className={`group cursor-pointer transition-colors focus:outline-none ${
                    isSelected
                      ? 'bg-[#fef2f2]/80'
                      : 'hover:bg-[#fef2f2]/50 focus:bg-[#fef2f2]/60'
                  }`}
                >
                  {/* 1. Ticket # */}
                  <td className="py-2.5 px-2 align-middle font-mono text-[11px] truncate">
                    <Link
                      to={`${rolePrefix}/tickets/${t.ticketId}`}
                      onClick={(e) => e.stopPropagation()}
                      className="text-[#ed1c24] hover:text-[#c1121f] font-semibold hover:underline"
                      title={`Open ticket ${t.ticketNumber}`}
                    >
                      {t.ticketNumber}
                    </Link>
                  </td>

                  {/* 2. Ticket Subject */}
                  <td className="py-2.5 px-2 align-middle">
                    <div
                      className="font-semibold text-gray-900 truncate text-xs"
                      title={t.subject}
                    >
                      {t.subject}
                    </div>
                    {t.department && (
                      <div className="text-[11px] text-gray-500 truncate">
                        {t.department}
                      </div>
                    )}
                  </td>

                  {/* 3. Category */}
                  <td className="py-2.5 px-2 align-middle truncate">
                    {t.category ? (
                      <span className="text-xs font-medium text-gray-800" title={t.category}>
                        {t.category}
                      </span>
                    ) : (
                      <span className="text-xs text-gray-400">—</span>
                    )}
                  </td>

                  {/* 4. Requester */}
                  <td className="py-2.5 px-2 align-middle">
                    <div className="font-medium text-gray-900 truncate text-xs" title={t.requesterName}>
                      {t.requesterName}
                    </div>
                    <div className="text-[11px] text-gray-500 font-mono truncate" title={t.requesterEmail || ''}>
                      {t.requesterEmail || '—'}
                    </div>
                  </td>

                  {/* 5. Current Status */}
                  <td className="py-2.5 px-2 align-middle">
                    <StatusBadge status={t.status} />
                  </td>

                  {/* 6. Last Action Date */}
                  <td className="py-2.5 px-2 font-mono text-[11px] text-gray-700 tabular-nums align-middle leading-tight">
                    {formatDateTime(t.lastActionDate)}
                  </td>

                  {/* 7. Last Action By */}
                  <td className="py-2.5 px-2 align-middle">
                    <div className="font-medium text-gray-900 truncate text-xs" title={lastActor?.fullName || 'System'}>
                      {lastActor?.fullName || 'System'}
                    </div>
                    <div className="text-[11px] text-gray-500 truncate">
                      {lastActor?.roleLabel || 'System'}
                    </div>
                  </td>

                  {/* 8. Total Activities */}
                  <td className="py-2.5 px-2 text-center align-middle">
                    <span className="inline-flex items-center justify-center min-w-[26px] px-1.5 py-0.5 rounded-md text-xs font-semibold bg-gray-100 text-gray-800 border border-gray-200 tabular-nums">
                      {t.totalActivities}
                    </span>
                  </td>

                  {/* 9. View Audit Trail */}
                  <td className="py-2.5 px-2 text-right align-middle">
                    <span className="inline-flex items-center justify-end gap-0.5 text-xs font-semibold text-gray-600 group-hover:text-[#ed1c24] transition-colors">
                      <span>View</span>
                      <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Compact Cards (<768px) */}
      <div className="md:hidden divide-y divide-gray-100">
        {tickets.map((t) => {
          const isSelected = selectedTicketId != null && selectedTicketId === t.ticketId;
          const lastActor = t.lastActivity?.actor;

          return (
            <div
              key={t.ticketId}
              role="button"
              tabIndex={0}
              onClick={() => onSelectTicket(t)}
              onKeyDown={(e) => handleRowKeyDown(e, t)}
              className={`p-4 space-y-2.5 cursor-pointer transition-colors focus:outline-none ${
                isSelected ? 'bg-[#fef2f2]/80' : 'hover:bg-[#fef2f2]/50 active:bg-[#fef2f2]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <Link
                  to={`${rolePrefix}/tickets/${t.ticketId}`}
                  onClick={(e) => e.stopPropagation()}
                  className="font-mono text-xs font-bold text-[#ed1c24] hover:underline"
                >
                  {t.ticketNumber}
                </Link>
                <StatusBadge status={t.status} />
              </div>

              <div className="text-sm font-semibold text-gray-900 leading-snug">
                {t.subject}
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] text-gray-600">
                <div>
                  <span className="text-gray-400 block">Category</span>
                  <span className="font-medium text-gray-800">{t.category || '—'}</span>
                </div>
                <div>
                  <span className="text-gray-400 block">Requester</span>
                  <span className="font-medium text-gray-800 truncate block">{t.requesterName}</span>
                </div>
                <div>
                  <span className="text-gray-400 block">Last Action By</span>
                  <span className="font-medium text-gray-800 truncate block">
                    {lastActor?.fullName || 'System'}
                  </span>
                </div>
                <div>
                  <span className="text-gray-400 block">Last Action Date</span>
                  <span className="font-mono text-gray-700">{formatDateTime(t.lastActionDate)}</span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-1 text-xs">
                <span className="px-2 py-0.5 rounded bg-gray-100 text-gray-700 font-semibold tabular-nums text-[11px]">
                  {t.totalActivities} audit event(s)
                </span>
                <span className="inline-flex items-center gap-0.5 font-semibold text-[#ed1c24]">
                  <span>View Audit Trail</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Pagination Footer */}
      <div className="px-4 py-3 border-t border-gray-200 bg-[#f9fafb] flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
        <span className="tabular-nums">
          Page <strong>{currentPage}</strong> of <strong>{totalPages}</strong>
          <span className="text-gray-400 mx-1.5">•</span>
          <span>
            <strong>{totalMatching || tickets.length}</strong> audited ticket(s) ({pageSize}/page)
          </span>
        </span>
        {totalPages > 1 && (
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              icon={ChevronLeft}
              disabled={currentPage <= 1}
              onClick={() => onPageChange(Math.max(1, currentPage - 1))}
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
              disabled={currentPage >= totalPages}
            >
              Next
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
