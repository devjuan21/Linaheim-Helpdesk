import React from 'react';
import { Layers, Globe } from 'lucide-react';
import { AuditStatusBadge, AuditActionBadge } from './AuditStatusBadge';
import { formatActionLabel } from '../../services/admin/auditLogService';

export default function AuditEventSummary({
  auditLog,
  relatedEntity,
  formattedTimestamp,
}) {
  if (!auditLog) return null;

  const ticketNumber =
    auditLog.ticketNumber || relatedEntity?.ticket_number || null;

  const originParts = [
    auditLog.sourceInfo?.source ? `Source: ${auditLog.sourceInfo.source}` : null,
    auditLog.sourceInfo?.ipAddress ? `IP: ${auditLog.sourceInfo.ipAddress}` : null,
    auditLog.sourceInfo?.userAgent ? `UA: ${auditLog.sourceInfo.userAgent}` : null,
  ].filter(Boolean);

  const metadataEntries = Object.entries(auditLog.details || {}).filter(
    ([, val]) => val !== undefined && val !== null && val !== ''
  );

  return (
    <div className="space-y-4">
      {/* Event Information */}
      <section className="p-4 bg-[#f9fafb] border border-gray-200 rounded-lg space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <AuditStatusBadge status={auditLog.status} />
            <AuditActionBadge
              action={auditLog.action}
              label={auditLog.actionLabel}
              operationType={auditLog.operationType}
            />
            <span className="text-[11px] font-mono text-gray-500 bg-white border border-gray-200 px-2 py-0.5 rounded-md">
              {auditLog.action}
            </span>
          </div>
          <span className="text-xs font-mono text-gray-500 tabular-nums">
            Event #{auditLog.id}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1 text-xs">
          <div>
            <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">
              Ticket # / Reference
            </span>
            <span className="text-gray-900 font-mono font-semibold">
              {ticketNumber || auditLog.entity_id || 'Not available'}
            </span>
          </div>
          <div>
            <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">
              Category
            </span>
            <span className="text-gray-900 font-medium">
              {auditLog.category || relatedEntity?.category || '—'}
            </span>
          </div>
          <div>
            <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">
              Module
            </span>
            <span className="text-gray-900 font-medium">{auditLog.module}</span>
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">
              Full Timestamp
            </span>
            <span className="text-gray-900 font-medium tabular-nums">
              {formattedTimestamp || 'Not available'}
            </span>
          </div>
        </div>
      </section>

      {/* Affected Record & Available Metadata */}
      <section className="p-4 bg-white border border-gray-200 rounded-lg space-y-3.5">
        <div className="border-b border-gray-100 pb-2">
          <h4 className="text-xs font-bold text-gray-900 uppercase tracking-wider flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-gray-500" aria-hidden="true" />
            <span>Affected Record</span>
          </h4>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">
              Complete Record Description
            </span>
            <p className="text-sm font-semibold text-gray-900 mt-0.5 leading-snug">
              {auditLog.description || 'Not available'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">
                Affected Table / Entity
              </span>
              <span className="text-gray-900 font-mono">
                {auditLog.entity_type || 'Not available'} ({auditLog.module})
              </span>
            </div>
            <div>
              <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">
                Record ID
              </span>
              <span className="text-gray-900 font-mono break-all">
                {auditLog.entity_id || 'Not available'}
              </span>
            </div>
            <div>
              <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">
                Related Ticket Number
              </span>
              <span className="text-gray-900 font-mono">
                {ticketNumber || 'Not available'}
              </span>
            </div>
            <div>
              <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">
                Target User / Subject
              </span>
              <span className="text-gray-900">
                {auditLog.targetUserName ||
                  relatedEntity?.subject ||
                  relatedEntity?.title ||
                  'Not available'}
              </span>
            </div>
            <div className="sm:col-span-2">
              <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider flex items-center gap-1">
                <Globe className="w-3 h-3" aria-hidden="true" />
                <span>Origin / Source</span>
              </span>
              <span className="text-gray-700 font-mono text-[11px] break-all block mt-0.5">
                {originParts.length > 0
                  ? originParts.join(' • ')
                  : 'Not available (recorded via database trigger or internal RPC)'}
              </span>
            </div>
          </div>

          {metadataEntries.length > 0 && (
            <div className="pt-2 border-t border-gray-100 space-y-2">
              <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">
                Recorded Metadata
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {metadataEntries.map(([key, value]) => (
                  <div
                    key={key}
                    className="p-2 bg-[#f9fafb] border border-gray-200 rounded-md"
                  >
                    <span className="text-[10px] font-semibold text-gray-500 uppercase block">
                      {formatActionLabel(key)}
                    </span>
                    <span className="text-xs font-mono text-gray-900 break-all mt-0.5 block">
                      {typeof value === 'object' ? JSON.stringify(value) : String(value)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
