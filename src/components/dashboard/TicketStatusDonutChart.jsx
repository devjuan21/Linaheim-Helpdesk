import React, { useState } from 'react';
import { PieChart } from 'lucide-react';
import Card from '../ui/Card';
import EmptyState from '../ui/EmptyState';
import AnimatedNumber from '../ui/AnimatedNumber';
import { useEntranceProgress } from '../../hooks/useCountUp';

function describeArc(cx, cy, outerR, innerR, startAngle, endAngle) {
  const sweep = endAngle - startAngle;
  if (sweep >= 359.999) {
    return { isFullRing: true, pathData: '' };
  }
  const toRad = (deg) => ((deg - 90) * Math.PI) / 180;
  const a1 = toRad(startAngle);
  const a2 = toRad(endAngle);

  const x1Out = cx + outerR * Math.cos(a1);
  const y1Out = cy + outerR * Math.sin(a1);
  const x2Out = cx + outerR * Math.cos(a2);
  const y2Out = cy + outerR * Math.sin(a2);

  const x1In = cx + innerR * Math.cos(a2);
  const y1In = cy + innerR * Math.sin(a2);
  const x2In = cx + innerR * Math.cos(a1);
  const y2In = cy + innerR * Math.sin(a1);

  const largeArc = sweep > 180 ? 1 : 0;

  const pathData = [
    'M', x1Out.toFixed(2), y1Out.toFixed(2),
    'A', outerR, outerR, 0, largeArc, 1, x2Out.toFixed(2), y2Out.toFixed(2),
    'L', x1In.toFixed(2), y1In.toFixed(2),
    'A', innerR, innerR, 0, largeArc, 0, x2In.toFixed(2), y2In.toFixed(2),
    'Z',
  ].join(' ');

  return { isFullRing: false, pathData };
}

export default function TicketStatusDonutChart({
  data = { total: 0, items: [] },
  isLoading = false,
  className = '',
}) {
  const [hoveredKey, setHoveredKey] = useState(null);
  const total = data?.total || 0;
  const items = Array.isArray(data?.items) ? data.items : [];

  const slices = [];
  if (total > 0) {
    let angle = 0;
    items.forEach((item) => {
      if (item.count > 0) {
        const sweep = (item.count / total) * 360;
        slices.push({
          ...item,
          startAngle: angle,
          endAngle: angle + sweep,
        });
        angle += sweep;
      }
    });
  }

  const hoveredItem = hoveredKey ? items.find((i) => i.key === hoveredKey) : null;

  const progress = useEntranceProgress({
    active: !isLoading && total > 0,
    duration: 900,
    triggerKey: total,
  });

  return (
    <Card
      title="Ticket Status Distribution"
      subtitle="Breakdown across active and resolved workflow states"
      className={className}
      data-testid="ticket-status-donut-chart"
    >
      {isLoading ? (
        <div className="h-[260px] flex items-center justify-center animate-pulse" aria-busy="true">
          <div className="w-40 h-40 rounded-full border-[18px] border-gray-100" />
        </div>
      ) : total === 0 ? (
        <EmptyState
          icon={PieChart}
          title="No tickets in selected period"
          description="Try selecting another date range to view status distribution."
          className="py-10"
        />
      ) : (
        <div className="flex flex-col sm:flex-row items-center gap-6 relative">
          {hoveredItem && (
            <div className="pointer-events-none absolute top-0 right-0 z-20 bg-white/95 border border-gray-200 shadow-md rounded-lg px-3 py-2 text-xs">
              <div className="font-bold text-gray-900 flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-full inline-block"
                  style={{ backgroundColor: hoveredItem.color }}
                  aria-hidden="true"
                />
                <span>{hoveredItem.label}</span>
              </div>
              <div className="text-gray-600 mt-0.5 tabular-nums">
                {hoveredItem.count} tickets ({hoveredItem.percentage}%)
              </div>
            </div>
          )}

          <div className="w-48 h-48 shrink-0">
            <svg
              viewBox="0 0 200 200"
              className="w-full h-full"
              role="img"
              aria-label={`Ticket status distribution donut chart showing ${total} total tickets`}
            >
              {slices.map((s) => {
                const animatedEndAngle = s.startAngle + (s.endAngle - s.startAngle) * progress;
                const { isFullRing, pathData } = describeArc(100, 100, 86, 54, s.startAngle, animatedEndAngle);
                const isHovered = hoveredKey === s.key;
                if (isFullRing) {
                  return (
                    <circle
                      key={s.key}
                      cx={100}
                      cy={100}
                      r={70}
                      fill="none"
                      stroke={s.color}
                      strokeWidth={32}
                      className="cursor-pointer transition-opacity"
                      onMouseEnter={() => setHoveredKey(s.key)}
                      onMouseLeave={() => setHoveredKey(null)}
                    />
                  );
                }
                return (
                  <path
                    key={s.key}
                    d={pathData}
                    fill={s.color}
                    stroke="#FFFFFF"
                    strokeWidth={2}
                    opacity={hoveredKey && !isHovered ? 0.55 : 1}
                    className="cursor-pointer transition-opacity"
                    onMouseEnter={() => setHoveredKey(s.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                  />
                );
              })}

              {/* Center Total */}
              <text
                x={100}
                y={96}
                textAnchor="middle"
                className="fill-gray-900 text-2xl font-bold"
              >
                <AnimatedNumber value={total} />
              </text>
              <text
                x={100}
                y={115}
                textAnchor="middle"
                className="fill-gray-500 text-[11px] font-medium"
              >
                Total Tickets
              </text>
            </svg>
          </div>

          {/* Status Legend */}
          <div className="flex-1 w-full space-y-2">
            {items.map((item) => (
              <div
                key={item.key}
                onMouseEnter={() => setHoveredKey(item.key)}
                onMouseLeave={() => setHoveredKey(null)}
                className={`flex items-center justify-between gap-3 px-3 py-2 rounded-lg border transition-colors cursor-default ${
                  hoveredKey === item.key
                    ? 'bg-gray-50 border-gray-300'
                    : 'bg-white border-gray-100'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: item.color }}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-medium text-gray-800 truncate">
                    {item.label}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0 text-xs tabular-nums">
                  <span className="font-bold text-gray-900"><AnimatedNumber value={item.count} /></span>
                  <span className="text-gray-500 w-12 text-right">{item.percentage}%</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}
