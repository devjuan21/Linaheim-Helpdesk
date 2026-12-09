import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
} from 'lucide-react';
import Card from '../ui/Card';
import { useEntranceProgress } from '../../hooks/useCountUp';
import { fetchMonthlyTicketMetrics, calculateYAxisScale } from '../../services/admin/adminService';
import { subscribeToTicketChanges } from '../../services/realtimeService';
import { supabase } from '../../utils/supabase';

export { calculateYAxisScale };

// Consistent colors specified in design requirements
const METRIC_CONFIG = {
  inProgress: {
    key: 'inProgress',
    label: 'In Progress',
    color: '#2563EB', // Blue
    hoverColor: '#1D4ED8',
    bgBadge: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  total: {
    key: 'total',
    label: 'Total Tickets',
    color: '#64748B', // Neutral gray
    hoverColor: '#475569',
    bgBadge: 'bg-gray-100 text-gray-700 border-gray-200',
  },
  resolved: {
    key: 'resolved',
    label: 'Resolved',
    color: '#16A34A', // Green
    hoverColor: '#15803D',
    bgBadge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
};

export default function MonthlyTicketOverviewChart({
  role = 'super_admin',
  companyId = null,
  initialYear = new Date().getFullYear(),
  refreshKey = null,
  className = '',
  client = supabase,
}) {
  const [year, setYear] = useState(initialYear);
  const [monthlyData, setMonthlyData] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [hoveredMonthIndex, setHoveredMonthIndex] = useState(null);
  const [hoveredMetricKey, setHoveredMetricKey] = useState(null);

  const loadData = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setIsLoading(true);
      setError(null);
    }
    try {
      const res = await fetchMonthlyTicketMetrics({
        role,
        companyId,
        year,
        client,
      });
      if (res.error && (!res.data || res.data.length === 0)) {
        if (!silent) setError('Unable to load ticket statistics from database.');
      } else if (silent) {
        setError(null);
      }
      setMonthlyData(res.data || []);
    } catch (err) {
      if (!silent) {
        setError(err.message || 'Failed to retrieve monthly ticket data.');
      }
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [role, companyId, year, client]);

  useEffect(() => {
    loadData();
    const unsub = subscribeToTicketChanges(
      () => loadData({ silent: true }),
      { channelPrefix: 'monthly-chart' },
      client
    );
    return () => unsub();
  }, [loadData, refreshKey, client]);

  // Compute maximum count across all months and metrics for dynamic scaling
  const { yMax, yTicks } = useMemo(() => {
    let max = 0;
    if (monthlyData && monthlyData.length > 0) {
      for (const m of monthlyData) {
        if (m.total > max) max = m.total;
        if (m.inProgress > max) max = m.inProgress;
        if (m.resolved > max) max = m.resolved;
      }
    }

    return calculateYAxisScale(max);
  }, [monthlyData]);

  // SVG Geometry constants
  const svgWidth = 920;
  const svgHeight = 290;
  const marginTop = 20;
  const marginBottom = 35;
  const marginLeft = 40;
  const marginRight = 15;
  const plotWidth = svgWidth - marginLeft - marginRight;
  const plotHeight = svgHeight - marginTop - marginBottom;
  const colWidth = plotWidth / 12;

  // 3 bars per group: width 9.5px each, 2.5px gap -> 9.5*3 + 2.5*2 = 33.5px total
  const barWidth = 9.5;
  const barGap = 2.5;
  const groupWidth = barWidth * 3 + barGap * 2;
  const groupOffset = (colWidth - groupWidth) / 2;

  const currentYear = new Date().getFullYear();
  const totalYearTickets = monthlyData.reduce((sum, m) => sum + (m.total || 0), 0);
  const barProgress = useEntranceProgress({
    active: !isLoading && totalYearTickets > 0,
    duration: 850,
    triggerKey: `${year}-${totalYearTickets}`,
  });

  return (
    <Card className={`p-5 space-y-4 border border-gray-200 shadow-xs bg-white ${className}`}>
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-gray-900 tracking-tight">
              Monthly Ticket Overview
            </h3>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-red-50 text-[#ed1c24] border border-red-100">
              {year}
            </span>
          </div>
          <p className="text-xs text-gray-500 mt-0.5">
            Grouped ticket volume, in-progress workload, and resolution statistics (Jan – Dec)
          </p>
        </div>

        {/* Action Controls: Year selector & Refresh */}
        <div className="flex items-center gap-2 self-start sm:self-auto">
          {/* Year selector buttons */}
          <div className="flex items-center bg-gray-50 border border-gray-200 rounded-lg p-0.5 text-xs font-semibold text-gray-700">
            <button
              type="button"
              onClick={() => setYear((prev) => prev - 1)}
              className="p-1 hover:bg-white hover:text-gray-900 rounded transition-colors cursor-pointer"
              title="Previous year"
              aria-label="Previous year"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 select-none">{year}</span>
            <button
              type="button"
              onClick={() => setYear((prev) => prev + 1)}
              className="p-1 hover:bg-white hover:text-gray-900 rounded transition-colors cursor-pointer"
              title="Next year"
              aria-label="Next year"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Quick jump to Current Year if different */}
          {year !== currentYear && (
            <button
              type="button"
              onClick={() => setYear(currentYear)}
              className="text-xs font-medium text-blue-600 hover:text-blue-800 hover:underline px-1.5"
            >
              Current Year
            </button>
          )}

          {/* Refresh button */}
          <button
            type="button"
            onClick={loadData}
            disabled={isLoading}
            className="p-1.5 rounded-lg border border-gray-200 text-gray-600 hover:text-gray-900 hover:bg-gray-50 active:scale-95 transition-all cursor-pointer disabled:opacity-50"
            title="Refresh chart data"
            aria-label="Refresh chart data"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Error Notice */}
      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg flex items-center justify-between text-xs text-red-700">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={loadData}
            className="font-bold underline hover:text-red-900 cursor-pointer ml-2"
          >
            Retry
          </button>
        </div>
      )}

      {/* Chart Canvas Area */}
      <div className="relative">
        {/* Loading overlay */}
        {isLoading && (
          <div className="absolute inset-0 bg-white/70 backdrop-blur-xs flex items-center justify-center z-10 rounded-lg">
            <div className="flex items-center gap-2 text-xs font-medium text-gray-500">
              <RotateCcw className="w-4 h-4 animate-spin text-[#ed1c24]" />
              <span>Updating monthly statistics...</span>
            </div>
          </div>
        )}

        {/* Responsive horizontal scroll wrapper for small devices */}
        <div className="overflow-x-auto -mx-2 px-2 scrollbar-thin">
          <div className="min-w-[720px] select-none">
            <svg
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              className="w-full h-auto block"
              role="img"
              aria-label={`Monthly Ticket Overview for ${year}`}
            >
              {/* Horizontal Gridlines & Y-Axis Labels */}
              {yTicks.map((tickVal) => {
                const yPos = marginTop + plotHeight - (tickVal / yMax) * plotHeight;
                return (
                  <g key={`ytick-${tickVal}`} className="transition-all duration-200">
                    {/* Subtle dashed horizontal gridline */}
                    <line
                      x1={marginLeft}
                      y1={yPos}
                      x2={svgWidth - marginRight}
                      y2={yPos}
                      stroke="#E2E8F0"
                      strokeWidth="1"
                      strokeDasharray={tickVal === 0 ? undefined : '3 3'}
                    />
                    {/* Left Y-axis numerical label */}
                    <text
                      x={marginLeft - 8}
                      y={yPos + 4}
                      textAnchor="end"
                      className="text-[11px] fill-gray-400 font-mono select-none"
                    >
                      {tickVal}
                    </text>
                  </g>
                );
              })}

              {/* 12 Monthly Groups */}
              {monthlyData.map((m, monthIndex) => {
                const groupStartX = marginLeft + monthIndex * colWidth + groupOffset;
                const isHovered = hoveredMonthIndex === monthIndex;

                // Individual X coordinates for the 3 side-by-side bars
                const xInProgress = groupStartX;
                const xTotal = groupStartX + barWidth + barGap;
                const xResolved = groupStartX + (barWidth + barGap) * 2;

                // Heights calculated proportionally
                const calcHeight = (val) => {
                  if (!val || val <= 0) return 1.5; // subtle 1.5px baseline cap for 0 counts
                  return Math.max(1.5, Math.max(3, (val / yMax) * plotHeight) * barProgress);
                };

                const hInProgress = calcHeight(m.inProgress);
                const hTotal = calcHeight(m.total);
                const hResolved = calcHeight(m.resolved);

                const yInProgress = marginTop + plotHeight - hInProgress;
                const yTotal = marginTop + plotHeight - hTotal;
                const yResolved = marginTop + plotHeight - hResolved;

                const monthCenterX = marginLeft + monthIndex * colWidth + colWidth / 2;

                return (
                  <g
                    key={m.month}
                    className="cursor-pointer group"
                    onMouseEnter={() => setHoveredMonthIndex(monthIndex)}
                    onMouseLeave={() => {
                      setHoveredMonthIndex(null);
                      setHoveredMetricKey(null);
                    }}
                  >
                    {/* Hover highlight column background */}
                    <rect
                      x={marginLeft + monthIndex * colWidth + 2}
                      y={marginTop}
                      width={colWidth - 4}
                      height={plotHeight}
                      rx="6"
                      fill={isHovered ? '#F1F5F9' : 'transparent'}
                      className="transition-colors duration-150"
                    />

                    {/* Bar 1: In Progress (Blue) */}
                    <rect
                      x={xInProgress}
                      y={yInProgress}
                      width={barWidth}
                      height={hInProgress}
                      rx="2.5"
                      fill={
                        hoveredMetricKey && hoveredMetricKey !== 'inProgress'
                          ? '#93C5FD'
                          : METRIC_CONFIG.inProgress.color
                      }
                      className="transition-all duration-200"
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        setHoveredMonthIndex(monthIndex);
                        setHoveredMetricKey('inProgress');
                      }}
                      aria-label={`${m.fullName} In Progress: ${m.inProgress}`}
                    />

                    {/* Bar 2: Total Tickets (Neutral Gray) */}
                    <rect
                      x={xTotal}
                      y={yTotal}
                      width={barWidth}
                      height={hTotal}
                      rx="2.5"
                      fill={
                        hoveredMetricKey && hoveredMetricKey !== 'total'
                          ? '#CBD5E1'
                          : METRIC_CONFIG.total.color
                      }
                      className="transition-all duration-200"
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        setHoveredMonthIndex(monthIndex);
                        setHoveredMetricKey('total');
                      }}
                      aria-label={`${m.fullName} Total Tickets: ${m.total}`}
                    />

                    {/* Bar 3: Resolved (Green) */}
                    <rect
                      x={xResolved}
                      y={yResolved}
                      width={barWidth}
                      height={hResolved}
                      rx="2.5"
                      fill={
                        hoveredMetricKey && hoveredMetricKey !== 'resolved'
                          ? '#86EFAC'
                          : METRIC_CONFIG.resolved.color
                      }
                      className="transition-all duration-200"
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        setHoveredMonthIndex(monthIndex);
                        setHoveredMetricKey('resolved');
                      }}
                      aria-label={`${m.fullName} Resolved: ${m.resolved}`}
                    />

                    {/* X-Axis Month Label */}
                    <text
                      x={monthCenterX}
                      y={svgHeight - 12}
                      textAnchor="middle"
                      className={`text-xs font-semibold select-none transition-colors ${
                        isHovered ? 'fill-gray-900 font-bold' : 'fill-gray-500'
                      }`}
                    >
                      {m.month}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Floating Tooltip Card on Hover */}
        {hoveredMonthIndex !== null && monthlyData[hoveredMonthIndex] && (
          <div
            className="pointer-events-none absolute top-2 right-2 bg-white/95 backdrop-blur-md border border-gray-200 shadow-md rounded-lg p-2.5 z-20 min-w-[160px] animate-in fade-in zoom-in-95 duration-150"
            role="tooltip"
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-1 mb-1.5">
              <span className="text-xs font-bold text-gray-900">
                {monthlyData[hoveredMonthIndex].fullName} {year}
              </span>
              <span className="text-[10px] text-gray-400 font-mono">
                M{hoveredMonthIndex + 1}
              </span>
            </div>

            <div className="space-y-1 text-xs">
              <div
                className={`flex items-center justify-between gap-3 px-1.5 py-0.5 rounded ${
                  hoveredMetricKey === 'inProgress' ? 'bg-blue-50 font-bold' : ''
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#2563EB] shrink-0" />
                  <span className="text-gray-600">In Progress:</span>
                </div>
                <span className="font-semibold text-gray-900 tabular-nums">
                  {monthlyData[hoveredMonthIndex].inProgress}
                </span>
              </div>

              <div
                className={`flex items-center justify-between gap-3 px-1.5 py-0.5 rounded ${
                  hoveredMetricKey === 'total' ? 'bg-gray-100 font-bold' : ''
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#64748B] shrink-0" />
                  <span className="text-gray-600">Total Tickets:</span>
                </div>
                <span className="font-semibold text-gray-900 tabular-nums">
                  {monthlyData[hoveredMonthIndex].total}
                </span>
              </div>

              <div
                className={`flex items-center justify-between gap-3 px-1.5 py-0.5 rounded ${
                  hoveredMetricKey === 'resolved' ? 'bg-emerald-50 font-bold' : ''
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#16A34A] shrink-0" />
                  <span className="text-gray-600">Resolved:</span>
                </div>
                <span className="font-semibold text-gray-900 tabular-nums">
                  {monthlyData[hoveredMonthIndex].resolved}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Legend identifying all three metrics */}
      <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-6 pt-2 border-t border-gray-100">
        {/* In Progress */}
        <div
          className="flex items-center gap-2 cursor-pointer select-none group"
          onMouseEnter={() => setHoveredMetricKey('inProgress')}
          onMouseLeave={() => setHoveredMetricKey(null)}
        >
          <span className="w-3 h-3 rounded-full bg-[#2563EB] group-hover:scale-110 transition-transform shrink-0" />
          <span className="text-xs font-medium text-gray-700 group-hover:text-blue-600 transition-colors">
            In Progress
          </span>
        </div>

        {/* Total Tickets */}
        <div
          className="flex items-center gap-2 cursor-pointer select-none group"
          onMouseEnter={() => setHoveredMetricKey('total')}
          onMouseLeave={() => setHoveredMetricKey(null)}
        >
          <span className="w-3 h-3 rounded-full bg-[#64748B] group-hover:scale-110 transition-transform shrink-0" />
          <span className="text-xs font-medium text-gray-700 group-hover:text-gray-900 transition-colors">
            Total Tickets
          </span>
        </div>

        {/* Resolved */}
        <div
          className="flex items-center gap-2 cursor-pointer select-none group"
          onMouseEnter={() => setHoveredMetricKey('resolved')}
          onMouseLeave={() => setHoveredMetricKey(null)}
        >
          <span className="w-3 h-3 rounded-full bg-[#16A34A] group-hover:scale-110 transition-transform shrink-0" />
          <span className="text-xs font-medium text-gray-700 group-hover:text-emerald-700 transition-colors">
            Resolved
          </span>
        </div>
      </div>
    </Card>
  );
}
