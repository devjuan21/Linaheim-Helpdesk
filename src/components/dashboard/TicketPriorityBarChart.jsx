import React, { useState } from 'react';
import { BarChart3 } from 'lucide-react';
import Card from '../ui/Card';
import EmptyState from '../ui/EmptyState';
import AnimatedNumber from '../ui/AnimatedNumber';
import { useEntranceProgress } from '../../hooks/useCountUp';

export default function TicketPriorityBarChart({
  data = { total: 0, items: [] },
  isLoading = false,
  className = '',
}) {
  const [hoveredKey, setHoveredKey] = useState(null);
  const total = data?.total || 0;
  const items = Array.isArray(data?.items) ? data.items : [];
  const maxCount = Math.max(...items.map((i) => i.count || 0), 1);
  const hoveredItem = hoveredKey ? items.find((i) => i.key === hoveredKey) : null;
  const progress = useEntranceProgress({
    active: !isLoading && total > 0,
    duration: 850,
    triggerKey: total,
  });

  return (
    <Card
      title="Ticket Priority Distribution"
      subtitle="Comparison of High / Critical, Medium, and Low priority tickets"
      className={className}
      data-testid="ticket-priority-bar-chart"
    >
      {isLoading ? (
        <div className="h-[240px] flex items-end justify-around gap-6 px-6 pb-6 animate-pulse" aria-busy="true">
          <div className="w-16 h-28 bg-gray-100 rounded-t-lg" />
          <div className="w-16 h-40 bg-gray-100 rounded-t-lg" />
          <div className="w-16 h-20 bg-gray-100 rounded-t-lg" />
        </div>
      ) : total === 0 ? (
        <EmptyState
          icon={BarChart3}
          title="No priority data for this period"
          description="No tickets match the selected date filter."
          className="py-10"
        />
      ) : (
        <div className="space-y-4 relative">
          {hoveredItem && (
            <div className="pointer-events-none absolute top-0 right-0 z-20 bg-white/95 border border-gray-200 shadow-md rounded-lg px-3 py-2 text-xs">
              <div className="font-bold text-gray-900">{hoveredItem.label}</div>
              <div className="text-gray-600 tabular-nums mt-0.5">
                {hoveredItem.count} tickets ({hoveredItem.percentage}%)
              </div>
              {hoveredItem.key === 'High / Critical' && (
                <div className="text-[11px] text-gray-500 mt-0.5 tabular-nums">
                  Critical: {hoveredItem.criticalCount || 0} · High: {hoveredItem.highCount || 0}
                </div>
              )}
            </div>
          )}

          {/* Vertical Bar Chart */}
          <div className="h-[210px] pt-6 px-2 sm:px-6 flex items-end justify-around gap-4 border-b border-gray-200">
            {items.map((item) => {
              const heightPct = maxCount > 0 ? Math.max((item.count / maxCount) * 100, item.count > 0 ? 6 : 0) : 0;
              const isHovered = hoveredKey === item.key;
              return (
                <div
                  key={item.key}
                  onMouseEnter={() => setHoveredKey(item.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  className="flex-1 max-w-[110px] h-full flex flex-col items-center justify-end gap-1.5 group cursor-default"
                >
                  <span className="text-xs font-bold text-gray-900 tabular-nums">
                    <AnimatedNumber value={item.count} />
                  </span>
                  <div className="w-full flex-1 flex items-end justify-center">
                    <div
                      className="w-12 sm:w-14 rounded-t-lg transition-all duration-200"
                      style={{
                        height: `${heightPct * progress}%`,
                        backgroundColor: item.color,
                        opacity: hoveredKey && !isHovered ? 0.6 : 1,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* X-Axis Labels */}
          <div className="px-2 sm:px-6 flex items-start justify-around gap-4 text-center">
            {items.map((item) => (
              <div key={`${item.key}-label`} className="flex-1 max-w-[110px]">
                <div className="text-xs font-semibold text-gray-800">{item.label}</div>
                <div className="text-[11px] text-gray-500 tabular-nums">{item.percentage}%</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}
