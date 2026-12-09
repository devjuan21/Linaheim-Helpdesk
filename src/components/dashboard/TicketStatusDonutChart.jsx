import React, { useState } from 'react';
import Card from '../ui/Card';
import AnimatedNumber from '../ui/AnimatedNumber';
import { useCountUp, useEntranceProgress } from '../../hooks/useCountUp';
import { ANALYTICS_STATUS_CONFIG } from '../../services/admin/adminService';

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
  const rawItems = Array.isArray(data?.items) && data.items.length > 0
    ? data.items
    : ANALYTICS_STATUS_CONFIG.map((cfg) => ({ ...cfg, count: 0, percentage: 0 }));
  const items = rawItems;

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

  const animatedTotal = useCountUp(total, {
    duration: 800,
    triggerKey: total,
  });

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
        <div className="flex-1 flex flex-col md:flex-row items-center gap-5 md:gap-6 py-2 animate-pulse" aria-busy="true">
          <div className="w-full md:w-[45%] flex items-center justify-center shrink-0">
            <div className="w-[232px] h-[232px] sm:w-[256px] sm:h-[256px] rounded-full border-[32px] border-gray-100" />
          </div>
          <div className="w-full md:w-[55%] space-y-1.5">
            {[1, 2, 3, 4, 5].map((n) => (
              <div key={n} className="h-8 bg-gray-100 rounded-[5px] w-full" />
            ))}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col md:flex-row items-center gap-5 md:gap-6 relative">
          {hoveredItem && total > 0 && (
            <div className="pointer-events-none absolute top-0 right-0 z-20 bg-white/95 border border-gray-200 shadow-sm rounded-[6px] px-3 py-1.5 text-xs">
              <div className="font-semibold text-gray-900 flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-full inline-block"
                  style={{ backgroundColor: hoveredItem.color }}
                  aria-hidden="true"
                />
                <span>{hoveredItem.label}</span>
              </div>
              <div className="text-gray-600 mt-0.5 tabular-nums">
                {hoveredItem.count} {hoveredItem.count === 1 ? 'ticket' : 'tickets'} ({hoveredItem.percentage}%)
              </div>
            </div>
          )}

          {/* Left Column (45%): Enlarged Donut Chart */}
          <div className="w-full md:w-[45%] shrink-0 flex items-center justify-center">
            <svg
              viewBox="0 0 200 200"
              className="w-[232px] h-[232px] sm:w-[256px] sm:h-[256px]"
              role="img"
              aria-label={`Ticket status distribution donut chart showing ${total} total tickets`}
            >
              {total === 0 ? (
                <circle
                  cx={100}
                  cy={100}
                  r={75}
                  fill="none"
                  stroke="#E5E7EB"
                  strokeWidth={30}
                />
              ) : (
                slices.map((s) => {
                  const animatedEndAngle = s.startAngle + (s.endAngle - s.startAngle) * progress;
                  const { isFullRing, pathData } = describeArc(100, 100, 90, 60, s.startAngle, animatedEndAngle);
                  const isHovered = hoveredKey === s.key;
                  if (isFullRing) {
                    return (
                      <circle
                        key={s.key}
                        cx={100}
                        cy={100}
                        r={75}
                        fill="none"
                        stroke={s.color}
                        strokeWidth={30}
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
                })
              )}

              {/* Center Total (plain text inside SVG <text> for reliable rendering) */}
              <text
                x={100}
                y={95}
                textAnchor="middle"
                className="fill-gray-900 text-3xl font-bold tabular-nums"
              >
                {animatedTotal}
              </text>
              <text
                x={100}
                y={116}
                textAnchor="middle"
                className="fill-gray-500 text-xs font-medium"
              >
                Total Tickets
              </text>
            </svg>
          </div>

          {/* Right Column (55%): Thinner 5-Status Breakdown */}
          <div className="w-full md:w-[55%] min-w-0 flex flex-col justify-center space-y-1.5">
            {items.map((item) => (
              <div
                key={item.key}
                onMouseEnter={() => total > 0 && setHoveredKey(item.key)}
                onMouseLeave={() => setHoveredKey(null)}
                className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[5px] border transition-colors cursor-default ${
                  hoveredKey === item.key && total > 0
                    ? 'bg-gray-50 border-gray-300'
                    : 'bg-white border-gray-200/80 hover:border-gray-300/80'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: item.color }}
                    aria-hidden="true"
                  />
                  <span className="text-[11px] font-medium text-gray-800 whitespace-nowrap truncate">
                    {item.label}
                  </span>
                </div>
                <div className="flex items-center gap-3 shrink-0 text-[11px] tabular-nums">
                  <span className="font-semibold text-gray-900">
                    <AnimatedNumber value={item.count} />
                  </span>
                  <span className="text-gray-500 font-semibold w-10 text-right">{item.percentage}%</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}
