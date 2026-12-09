import React, { useState } from 'react';
import { Users } from 'lucide-react';
import Card from '../ui/Card';
import EmptyState from '../ui/EmptyState';
import AnimatedNumber from '../ui/AnimatedNumber';
import { useEntranceProgress } from '../../hooks/useCountUp';

export default function ITSupportWorkloadChart({
  technicians = [],
  isLoading = false,
  className = '',
}) {
  const [hoveredTechId, setHoveredTechId] = useState(null);
  const items = Array.isArray(technicians) ? technicians : [];
  const maxAssigned = Math.max(...items.map((t) => t.assigned || 0), 1);
  const hoveredTech = hoveredTechId ? items.find((t) => t.id === hoveredTechId) : null;
  const progress = useEntranceProgress({
    active: !isLoading && items.length > 0,
    duration: 850,
    triggerKey: items.length,
  });

  return (
    <Card
      title="IT Support Workload"
      subtitle="Assigned, In Progress, and Resolved ticket distribution by technician"
      className={className}
      data-testid="it-support-workload-chart"
    >
      {isLoading ? (
        <div className="h-[220px] flex flex-col justify-center gap-3 px-2 animate-pulse" aria-busy="true">
          <div className="h-6 bg-gray-100 rounded w-3/4" />
          <div className="h-6 bg-gray-100 rounded w-2/3" />
          <div className="h-6 bg-gray-100 rounded w-1/2" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No IT Support accounts found"
          description="Assigned technician workload will appear once IT Support accounts are active in scope."
          className="py-10"
        />
      ) : (
        <div className="space-y-4 relative">
          {/* Legend */}
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <span className="inline-flex items-center gap-1.5 text-gray-600">
              <span className="w-2.5 h-2.5 rounded-xs bg-slate-500 inline-block" aria-hidden="true" />
              Assigned Total
            </span>
            <span className="inline-flex items-center gap-1.5 text-gray-600">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#2563EB] inline-block" aria-hidden="true" />
              In Progress
            </span>
            <span className="inline-flex items-center gap-1.5 text-gray-600">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#16A34A] inline-block" aria-hidden="true" />
              Resolved
            </span>
          </div>

          {hoveredTech && (
            <div className="pointer-events-none absolute top-0 right-0 z-20 bg-white/95 border border-gray-200 shadow-md rounded-lg px-3 py-2 text-xs">
              <div className="font-bold text-gray-900">{hoveredTech.name}</div>
              <div className="mt-1 space-y-0.5 tabular-nums text-gray-600">
                <div>Assigned: <strong className="text-gray-900">{hoveredTech.assigned}</strong></div>
                <div>In Progress: <strong className="text-blue-700">{hoveredTech.inProgress}</strong></div>
                <div>Pending Resolution: <strong className="text-purple-700">{hoveredTech.pendingResolution}</strong></div>
                <div>Resolved: <strong className="text-emerald-700">{hoveredTech.resolved}</strong></div>
              </div>
            </div>
          )}

          {/* Horizontal Bars */}
          <div className="space-y-3.5">
            {items.map((tech) => {
              const assignedPct = tech.assigned > 0 ? Math.max((tech.assigned / maxAssigned) * 100, 4) : 0;
              const inProgressPct = tech.inProgress > 0 ? Math.max((tech.inProgress / maxAssigned) * 100, 4) : 0;
              const resolvedPct = tech.resolved > 0 ? Math.max((tech.resolved / maxAssigned) * 100, 4) : 0;

              return (
                <div
                  key={tech.id}
                  onMouseEnter={() => setHoveredTechId(tech.id)}
                  onMouseLeave={() => setHoveredTechId(null)}
                  className="p-3 rounded-lg border border-gray-100 hover:border-gray-200 hover:bg-gray-50/60 transition-colors cursor-default"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-gray-900 truncate">{tech.name}</div>
                      {tech.email && (
                        <div className="text-[11px] text-gray-500 truncate">{tech.email}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-xs tabular-nums shrink-0">
                      <span className="text-gray-700">Assigned: <strong><AnimatedNumber value={tech.assigned} /></strong></span>
                      <span className="text-blue-700">In Progress: <strong><AnimatedNumber value={tech.inProgress} /></strong></span>
                      <span className="text-emerald-700">Resolved: <strong><AnimatedNumber value={tech.resolved} /></strong></span>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-slate-500 rounded-full transition-all duration-200"
                        style={{ width: `${assignedPct * progress}%` }}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#2563EB] rounded-full transition-all duration-200"
                          style={{ width: `${inProgressPct * progress}%` }}
                        />
                      </div>
                      <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#16A34A] rounded-full transition-all duration-200"
                          style={{ width: `${resolvedPct * progress}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Card>
  );
}
