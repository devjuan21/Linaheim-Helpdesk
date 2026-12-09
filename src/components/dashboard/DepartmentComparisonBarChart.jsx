import React, { useState } from 'react';
import { Building2 } from 'lucide-react';
import Card from '../ui/Card';
import EmptyState from '../ui/EmptyState';
import AnimatedNumber from '../ui/AnimatedNumber';
import { useEntranceProgress } from '../../hooks/useCountUp';

export default function DepartmentComparisonBarChart({
  departments = [],
  isLoading = false,
  className = '',
}) {
  const [hoveredName, setHoveredName] = useState(null);
  const items = Array.isArray(departments) ? departments : [];
  const maxCount = Math.max(...items.map((d) => d.count || 0), 1);
  const hoveredItem = hoveredName ? items.find((d) => d.name === hoveredName) : null;
  const progress = useEntranceProgress({
    active: !isLoading && items.length > 0,
    duration: 850,
    triggerKey: items.length,
  });

  return (
    <Card
      title="Departmental Ticket Comparison"
      subtitle="Departments sorted by submitted ticket volume"
      className={className}
      data-testid="department-comparison-bar-chart"
    >
      {isLoading ? (
        <div className="h-[240px] flex flex-col justify-center gap-3 px-2 animate-pulse" aria-busy="true">
          <div className="h-5 bg-gray-100 rounded w-5/6" />
          <div className="h-5 bg-gray-100 rounded w-4/6" />
          <div className="h-5 bg-gray-100 rounded w-3/6" />
          <div className="h-5 bg-gray-100 rounded w-2/6" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No departments available"
          description="Department comparisons will appear once departments are configured."
          className="py-10"
        />
      ) : (
        <div className="space-y-3 relative">
          {hoveredItem && (
            <div className="pointer-events-none absolute top-0 right-0 z-20 bg-white/95 border border-gray-200 shadow-md rounded-lg px-3 py-2 text-xs">
              <div className="font-bold text-gray-900">{hoveredItem.name}</div>
              <div className="text-gray-600 tabular-nums mt-0.5">
                {hoveredItem.count} tickets ({hoveredItem.percentage}%)
              </div>
            </div>
          )}

          <div className="space-y-2.5 max-h-[260px] overflow-y-auto pr-1">
            {items.map((dept) => {
              const widthPct = maxCount > 0 && dept.count > 0 ? Math.max((dept.count / maxCount) * 100, 4) : 0;
              const isHovered = hoveredName === dept.name;
              return (
                <div
                  key={dept.name}
                  onMouseEnter={() => setHoveredName(dept.name)}
                  onMouseLeave={() => setHoveredName(null)}
                  className="space-y-1 cursor-default"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-gray-800 truncate">{dept.name}</span>
                    <span className="font-bold text-gray-900 tabular-nums shrink-0">
                      <AnimatedNumber value={dept.count} />{' '}
                      <span className="font-normal text-gray-500">({dept.percentage}%)</span>
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-gray-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-200"
                      style={{
                        width: `${widthPct * progress}%`,
                        backgroundColor: isHovered ? '#C1121F' : '#ED1C24',
                      }}
                    />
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
