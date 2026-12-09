import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { RotateCcw, ChevronLeft, ChevronRight, AlertCircle, BarChart3 } from 'lucide-react';
import Card from '../ui/Card';
import AnimatedNumber from '../ui/AnimatedNumber';
import { useEntranceProgress } from '../../hooks/useCountUp';
import { fetchMonthlyTicketMetrics, calculateYAxisScale } from '../../services/admin/adminService';
import { subscribeToTicketChanges } from '../../services/realtimeService';
import { supabase } from '../../utils/supabase';

const SERIES_CONFIG = [
  { key: 'total', label: 'Total Tickets', color: '#ed1c24' },
  { key: 'inProgress', label: 'In Progress', color: '#2563EB' },
  { key: 'resolved', label: 'Resolved', color: '#16A34A' },
];

function toSafeCount(value) {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

function normalizeMonthlyTrendPoints(rawList) {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter((item) => item && typeof item === 'object')
    .map((item, idx) => ({
      key: item.monthKey || `${item.year || 'yr'}-${item.month || idx}`,
      month: String(item.month || ''),
      fullName: String(item.fullName || item.month || ''),
      year: item.year ?? '',
      total: toSafeCount(item.total),
      inProgress: toSafeCount(item.inProgress),
      pendingResolution: toSafeCount(item.pendingResolution),
      resolved: toSafeCount(item.resolved),
    }));
}

export default function MonthlyTicketTrendsLineChart({
  role = 'super_admin',
  companyId = null,
  initialYear = new Date().getFullYear(),
  refreshKey = null,
  className = '',
  client = supabase,
  data = undefined,
  rangeLabel = null,
  isLoading: controlledLoading = false,
  error: controlledError = null,
  onRetry = null,
}) {
  const isControlled = data !== undefined;

  const [year, setYear] = useState(initialYear);
  const [standaloneData, setStandaloneData] = useState([]);
  const [standaloneLoading, setStandaloneLoading] = useState(!isControlled);
  const [standaloneError, setStandaloneError] = useState(null);
  const [hoveredMonthIndex, setHoveredMonthIndex] = useState(null);

  const loadData = useCallback(async ({ silent = false } = {}) => {
    if (isControlled) return;
    if (!silent) {
      setStandaloneLoading(true);
      setStandaloneError(null);
    }
    try {
      const res = await fetchMonthlyTicketMetrics(
        { role, companyId, year },
        client
      );
      if (!res || res.error || !Array.isArray(res.data)) {
        console.error('MonthlyTicketTrendsLineChart fetch failed:', res?.error || 'Invalid response');
        if (!silent) {
          setStandaloneData([]);
          setStandaloneError('Unable to load monthly ticket trends. Please try again.');
        }
        return;
      }
      setStandaloneData(normalizeMonthlyTrendPoints(res.data));
      if (silent) setStandaloneError(null);
    } catch (err) {
      console.error('MonthlyTicketTrendsLineChart unexpected error:', err);
      if (!silent) {
        setStandaloneData([]);
        setStandaloneError('Unable to load monthly ticket trends. Please try again.');
      }
    } finally {
      if (!silent) setStandaloneLoading(false);
    }
  }, [isControlled, role, companyId, year, client]);

  useEffect(() => {
    if (!isControlled) {
      loadData();
    }
  }, [isControlled, loadData, refreshKey]);

  useEffect(() => {
    if (isControlled) return undefined;
    const unsubscribe = subscribeToTicketChanges(
      () => {
        loadData({ silent: true });
      },
      { channelPrefix: `reports-monthly-trends-${role}-${year}`, debounceMs: 300 },
      client
    );
    return () => unsubscribe();
  }, [isControlled, loadData, role, year, client]);

  const monthlyData = useMemo(() => {
    if (isControlled) {
      return normalizeMonthlyTrendPoints(data);
    }
    return standaloneData;
  }, [isControlled, data, standaloneData]);

  const effectiveLoading = isControlled ? Boolean(controlledLoading) : standaloneLoading;
  const effectiveError = isControlled ? controlledError : standaloneError;

  const handleRetry = useCallback(() => {
    setHoveredMonthIndex(null);
    if (isControlled && typeof onRetry === 'function') {
      onRetry();
      return;
    }
    loadData();
  }, [isControlled, onRetry, loadData]);

  const yScale = useMemo(() => {
    let maxVal = 0;
    monthlyData.forEach((m) => {
      maxVal = Math.max(maxVal, m.total, m.inProgress, m.resolved);
    });
    const scale = calculateYAxisScale(maxVal);
    const yTicks = Array.isArray(scale?.yTicks) ? scale.yTicks : [0, 5, 10];
    const yMax = Number.isFinite(scale?.yMax) && scale.yMax > 0 ? scale.yMax : 10;
    return { ...scale, yTicks, yMax };
  }, [monthlyData]);

  const svgWidth = 860;
  const svgHeight = 290;
  const padLeft = 44;
  const padRight = 24;
  const padTop = 20;
  const padBottom = 38;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;

  const getX = (idx) => {
    if (monthlyData.length <= 1) return padLeft + plotW / 2;
    return padLeft + (idx / (monthlyData.length - 1)) * plotW;
  };

  const getY = (val) => {
    const safeMax = yScale.yMax || 10;
    const clamped = Math.max(0, Math.min(val || 0, safeMax));
    return padTop + plotH - (clamped / safeMax) * plotH;
  };

  const buildPolylinePoints = (key) =>
    monthlyData.map((m, idx) => `${getX(idx).toFixed(1)},${getY(m[key]).toFixed(1)}`).join(' ');

  const periodTotals = useMemo(
    () =>
      monthlyData.reduce(
        (acc, m) => ({
          total: acc.total + m.total,
          inProgress: acc.inProgress + m.inProgress,
          resolved: acc.resolved + m.resolved,
        }),
        { total: 0, inProgress: 0, resolved: 0 }
      ),
    [monthlyData]
  );

  const trendsProgress = useEntranceProgress({
    active: !effectiveLoading && monthlyData.length > 0 && periodTotals.total > 0,
    duration: 900,
    triggerKey: `${rangeLabel || year}-${periodTotals.total}`,
  });

  const safeHoveredIdx =
    hoveredMonthIndex !== null && hoveredMonthIndex < monthlyData.length
      ? hoveredMonthIndex
      : null;
  const hoveredMonth = safeHoveredIdx !== null ? monthlyData[safeHoveredIdx] : null;
  const periodContext = isControlled
    ? `${rangeLabel || 'Selected Period'} · Asia/Manila (UTC+8)`
    : `12-month volume comparison of Total, In Progress, and Resolved tickets (${year})`;

  return (
    <Card className={`p-5 ${className}`} data-testid="monthly-ticket-trends-chart">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-gray-100">
        <div>
          <h3 className="text-base font-semibold text-gray-900 tracking-tight">
            Monthly Ticket Trends
          </h3>
          <p className="text-xs text-gray-500 mt-0.5">{periodContext}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isControlled && (
            <div className="inline-flex items-center rounded-[6px] border border-gray-200 bg-gray-50/70 p-0.5">
              <button
                type="button"
                onClick={() => setYear((y) => y - 1)}
                className="p-1.5 rounded-[5px] text-gray-600 hover:text-gray-900 hover:bg-white transition-colors cursor-pointer"
                aria-label="Previous year"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <span className="px-2.5 text-xs font-semibold text-gray-800 tabular-nums" data-testid="trends-year-label">
                {year}
              </span>
              <button
                type="button"
                onClick={() => setYear((y) => y + 1)}
                className="p-1.5 rounded-[5px] text-gray-600 hover:text-gray-900 hover:bg-white transition-colors cursor-pointer"
                aria-label="Next year"
              >
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleRetry}
            disabled={effectiveLoading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-gray-200 bg-white text-xs font-medium text-gray-600 hover:text-gray-900 hover:bg-gray-50 transition-colors cursor-pointer disabled:opacity-50"
            aria-label="Refresh monthly trends"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${effectiveLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {/* Summary Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          {SERIES_CONFIG.map((s) => (
            <div key={s.key} className="inline-flex items-center gap-2">
              <span
                className="w-3 h-0.5 rounded-full inline-block"
                style={{ backgroundColor: s.color }}
                aria-hidden="true"
              />
              <span className="text-gray-600 font-medium">{s.label}:</span>
              <span className="font-bold text-gray-900 tabular-nums">
                <AnimatedNumber value={periodTotals[s.key]} triggerKey={rangeLabel || year} />
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* State 1: Loading */}
      {effectiveLoading ? (
        <div className="h-[260px] flex flex-col justify-center gap-3 p-4" aria-busy="true">
          <div className="space-y-3 animate-pulse">
            <div className="h-3 bg-gray-100 rounded w-full" />
            <div className="h-3 bg-gray-100 rounded w-11/12" />
            <div className="h-3 bg-gray-100 rounded w-full" />
            <div className="h-3 bg-gray-100 rounded w-10/12" />
          </div>
          <p className="text-xs text-gray-400 text-center pt-2">Loading monthly ticket trends...</p>
        </div>
      ) : effectiveError ? (
        /* State 2: Error */
        <div className="h-[220px] flex flex-col items-center justify-center text-center p-6 rounded-[6px] bg-red-50/70 border border-red-200">
          <AlertCircle className="w-6 h-6 text-[#ed1c24] mb-2" aria-hidden="true" />
          <p className="text-sm font-semibold text-gray-900">Unable to load monthly ticket trends</p>
          <p className="text-xs text-gray-600 mt-1 max-w-md">
            {typeof effectiveError === 'string'
              ? effectiveError
              : 'There was a problem retrieving ticket analytics for the selected period.'}
          </p>
          <button
            type="button"
            onClick={handleRetry}
            className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#ed1c24] hover:bg-[#c1121f] text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : monthlyData.length === 0 || periodTotals.total === 0 ? (
        /* State 3: Empty */
        <div className="h-[220px] flex flex-col items-center justify-center text-center p-6 rounded-[6px] bg-gray-50/70 border border-gray-200/80">
          <BarChart3 className="w-6 h-6 text-gray-400 mb-2" aria-hidden="true" />
          <p className="text-sm font-medium text-gray-700">No ticket activity in the selected period.</p>
          <p className="text-xs text-gray-500 mt-1">
            Try selecting a different reporting period or date range.
          </p>
        </div>
      ) : (
        /* State 4: Chart */
        <div className="relative">
          {hoveredMonth && (
            <div
              className="pointer-events-none absolute top-2 right-2 z-20 bg-white/95 backdrop-blur-xs border border-gray-200 shadow-md rounded-[8px] p-3 min-w-[175px] text-xs"
              role="status"
            >
              <div className="font-bold text-gray-900 mb-1.5 border-b border-gray-100 pb-1">
                {hoveredMonth.fullName} {hoveredMonth.year}
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-gray-600">Total Tickets</span>
                  <span className="font-bold text-[#ed1c24] tabular-nums">{hoveredMonth.total}</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-blue-700">In Progress</span>
                  <span className="font-bold text-blue-700 tabular-nums">{hoveredMonth.inProgress}</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-purple-700">Pending Resolution</span>
                  <span className="font-bold text-purple-700 tabular-nums">{hoveredMonth.pendingResolution}</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-emerald-700">Resolved</span>
                  <span className="font-bold text-emerald-700 tabular-nums">{hoveredMonth.resolved}</span>
                </div>
              </div>
            </div>
          )}

          <div className="overflow-x-auto -mx-2 px-2">
            <div className="min-w-[640px] select-none">
              <svg
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                className="w-full h-auto block"
                role="img"
                aria-label={`Monthly ticket trends line chart for ${rangeLabel || year}`}
              >
                <defs>
                  <clipPath id="monthly-trends-reveal-clip">
                    <rect
                      x={padLeft - 8}
                      y={0}
                      width={(plotW + 16) * trendsProgress}
                      height={svgHeight}
                    />
                  </clipPath>
                </defs>
                {/* Horizontal gridlines & Y-axis labels */}
                {yScale.yTicks.map((tick) => {
                  const y = getY(tick);
                  return (
                    <g key={tick}>
                      <line
                        x1={padLeft}
                        y1={y}
                        x2={svgWidth - padRight}
                        y2={y}
                        stroke="#E5E7EB"
                        strokeDasharray={tick === 0 ? undefined : '4 4'}
                        strokeWidth={1}
                      />
                      <text
                        x={padLeft - 8}
                        y={y + 4}
                        textAnchor="end"
                        className="fill-gray-500 text-[11px]"
                      >
                        {tick}
                      </text>
                    </g>
                  );
                })}

                {/* Active column vertical guide */}
                {safeHoveredIdx !== null && (
                  <line
                    x1={getX(safeHoveredIdx)}
                    y1={padTop}
                    x2={getX(safeHoveredIdx)}
                    y2={padTop + plotH}
                    stroke="#ED1C24"
                    strokeOpacity={0.25}
                    strokeWidth={1.5}
                    strokeDasharray="3 3"
                  />
                )}

                {/* Lines */}
                <g clipPath="url(#monthly-trends-reveal-clip)">
                  {monthlyData.length > 1 &&
                    SERIES_CONFIG.map((series) => (
                      <polyline
                        key={series.key}
                        fill="none"
                        stroke={series.color}
                        strokeWidth={2.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={buildPolylinePoints(series.key)}
                      />
                    ))}
                </g>

                {/* Data points & interactive hover columns */}
                {monthlyData.map((m, idx) => {
                  const cx = getX(idx);
                  const isHovered = safeHoveredIdx === idx;
                  const colW = plotW / Math.max(monthlyData.length, 1);
                  return (
                    <g
                      key={m.key}
                      onMouseEnter={() => setHoveredMonthIndex(idx)}
                      onMouseLeave={() => setHoveredMonthIndex(null)}
                    >
                      <rect
                        x={cx - colW / 2}
                        y={padTop}
                        width={colW}
                        height={plotH + padBottom}
                        fill="transparent"
                        className="cursor-pointer"
                      />
                      {SERIES_CONFIG.map((series) => (
                        <circle
                          key={`${m.key}-${series.key}`}
                          cx={cx}
                          cy={getY(m[series.key])}
                          r={isHovered ? 5 : 3.5}
                          fill="#FFFFFF"
                          stroke={series.color}
                          strokeWidth={isHovered ? 2.5 : 2}
                        />
                      ))}
                      <text
                        x={cx}
                        y={svgHeight - 10}
                        textAnchor="middle"
                        className={`text-[11px] ${
                          isHovered ? 'fill-gray-900 font-bold' : 'fill-gray-500 font-medium'
                        }`}
                      >
                        {monthlyData.length === 1 ? `${m.month} ${m.year}` : m.month}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
