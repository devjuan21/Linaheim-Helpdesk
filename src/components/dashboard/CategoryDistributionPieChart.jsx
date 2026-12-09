import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  RotateCcw,
  AlertCircle,
} from 'lucide-react';
import Card from '../ui/Card';
import AnimatedNumber from '../ui/AnimatedNumber';
import { useEntranceProgress } from '../../hooks/useCountUp';
import {
  fetchCategoryDistribution,
  getWeekDateRange,
  FIXED_TICKET_CATEGORIES,
} from '../../services/admin/adminService';
import { subscribeToTicketChanges } from '../../services/realtimeService';
import { supabase } from '../../utils/supabase';

/**
 * Calculates SVG path and label position for a traditional 2D circular pie slice.
 * Slices originate at (cx, cy) and arc along radius r.
 */
function describePieSlice(cx, cy, r, startAngle, endAngle) {
  let sweep = endAngle - startAngle;
  if (sweep >= 359.999) {
    return {
      isFullCircle: true,
      pathData: '',
      xLabel: cx,
      yLabel: cy,
      canShowLabel: true,
      dx: 0,
      dy: 0,
    };
  }

  const toRad = (deg) => ((deg - 90) * Math.PI) / 180;
  const a1 = toRad(startAngle);
  const a2 = toRad(endAngle);

  const x1 = cx + r * Math.cos(a1);
  const y1 = cy + r * Math.sin(a1);
  const x2 = cx + r * Math.cos(a2);
  const y2 = cy + r * Math.sin(a2);

  const largeArcFlag = sweep > 180 ? 1 : 0;

  const pathData = [
    'M',
    cx,
    cy,
    'L',
    x1.toFixed(2),
    y1.toFixed(2),
    'A',
    r,
    r,
    0,
    largeArcFlag,
    1,
    x2.toFixed(2),
    y2.toFixed(2),
    'Z',
  ].join(' ');

  const midAngle = startAngle + sweep / 2;
  const aMid = toRad(midAngle);
  // Position percentage label inside the slice at 65% of radius
  const rLabel = r * 0.65;
  const xLabel = cx + rLabel * Math.cos(aMid);
  const yLabel = cy + rLabel * Math.sin(aMid);

  // Slight outward offset vector for hovered pop-out animation
  const dx = 6 * Math.cos(aMid);
  const dy = 6 * Math.sin(aMid);

  return {
    isFullCircle: false,
    pathData,
    xLabel: Number(xLabel.toFixed(2)),
    yLabel: Number(yLabel.toFixed(2)),
    canShowLabel: sweep >= 18, // Readable when slice is at least 5% (18 degrees)
    dx: Number(dx.toFixed(2)),
    dy: Number(dy.toFixed(2)),
  };
}

const EMPTY_CATEGORY_DISTRIBUTION = {
  categories: FIXED_TICKET_CATEGORIES.map((c) => ({
    ...c,
    count: 0,
    percentage: 0,
  })),
  totalTickets: 0,
};

export default function CategoryDistributionPieChart({
  role = 'super_admin',
  companyId = null,
  data = null,
  rangeLabel = null,
  isLoading: controlledLoading = null,
  error: controlledError = null,
  onRetry = null,
  refreshKey = null,
  className = '',
  client = supabase,
}) {
  const isControlled = data !== null || controlledLoading !== null || controlledError !== null;

  // Pre-seed with all 8 fixed categories so the legend is always complete and static
  const [distribution, setDistribution] = useState(() => EMPTY_CATEGORY_DISTRIBUTION);
  const [isLoading, setIsLoading] = useState(!isControlled);
  const [error, setError] = useState(null);
  const [hoveredCategory, setHoveredCategory] = useState(null);

  // Default weekly range for uncontrolled dashboard usage (Asia/Manila UTC+8)
  const weekRange = useMemo(() => {
    return getWeekDateRange({ filterType: 'this_week' });
  }, []);

  const loadDistribution = useCallback(async ({ silent = false } = {}) => {
    if (isControlled) {
      if (!silent && typeof onRetry === 'function') {
        onRetry();
      }
      return;
    }
    if (!silent) {
      setIsLoading(true);
      setError(null);
    }
    try {
      const res = await fetchCategoryDistribution({
        role,
        companyId,
        startDate: weekRange.startDate,
        endDate: weekRange.endDate,
        client,
      });

      if (res.error) {
        throw res.error;
      }
      setDistribution(res.data || EMPTY_CATEGORY_DISTRIBUTION);
      if (silent) setError(null);
    } catch (err) {
      console.error('Failed to load category distribution:', err);
      if (!silent) {
        setError('Unable to load category analytics. Please check your connection or try again.');
      }
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [isControlled, onRetry, role, companyId, weekRange.startDate, weekRange.endDate, client]);

  // Initial and range change fetch (uncontrolled mode only)
  useEffect(() => {
    if (isControlled) return;
    loadDistribution();
  }, [isControlled, loadDistribution, refreshKey]);

  // Real-time subscription to ticket changes (uncontrolled mode only; controlled mode subscribes at page level)
  useEffect(() => {
    if (isControlled) return undefined;
    const unsubscribe = subscribeToTicketChanges(
      () => {
        loadDistribution({ silent: true });
      },
      { channelPrefix: 'category-analytics' },
      client
    );
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [isControlled, loadDistribution, client]);

  const effectiveDistribution = isControlled ? (data || EMPTY_CATEGORY_DISTRIBUTION) : distribution;
  const effectiveLoading = controlledLoading !== null ? controlledLoading : isLoading;
  const effectiveError = controlledError !== null ? controlledError : error;
  const periodTriggerKey = rangeLabel || weekRange.formattedRange;

  const pieProgress = useEntranceProgress({
    active: !effectiveLoading && !effectiveError && (effectiveDistribution.totalTickets || 0) > 0,
    duration: 900,
    triggerKey: `${periodTriggerKey}-${effectiveDistribution.totalTickets || 0}`,
  });

  // Prepare traditional pie slices
  // Only categories with count > 0 receive visible pie slices
  const slices = useMemo(() => {
    const total = effectiveDistribution.totalTickets || 0;
    if (total === 0 || !effectiveDistribution.categories?.length) return [];

    const nonZeroCategories = effectiveDistribution.categories.filter((cat) => cat.count > 0);
    if (!nonZeroCategories.length) return [];

    let currentAngle = 0;
    return nonZeroCategories.map((cat) => {
      const sliceAngle = (cat.count / total) * 360;
      const startAngle = currentAngle;
      const endAngle = currentAngle + sliceAngle;
      currentAngle = endAngle;

      const isHovered = hoveredCategory && hoveredCategory.name === cat.name;
      const geometry = describePieSlice(160, 160, 140, startAngle, endAngle);

      return {
        ...cat,
        startAngle,
        endAngle,
        ...geometry,
        isHovered,
      };
    });
  }, [effectiveDistribution, hoveredCategory]);

  const headerTotalBadge = (
    <div className="inline-flex items-center gap-1.5 bg-gray-50 border border-gray-200 px-3 py-1 rounded-lg">
      <span className="text-xs font-medium text-gray-600">Total Tickets:</span>
      <span className="text-xs font-bold text-gray-900 tabular-nums">
        {effectiveLoading ? '...' : (
          <AnimatedNumber
            value={effectiveDistribution.totalTickets}
            triggerKey={periodTriggerKey}
          />
        )}
      </span>
    </div>
  );

  return (
    <Card
      title="Ticket Distribution by Category"
      subtitle={
        rangeLabel
          ? `Breakdown of submitted tickets across categories (${rangeLabel})`
          : 'Breakdown of submitted tickets across categories'
      }
      headerAction={headerTotalBadge}
      className={`relative ${className}`}
    >
      {/* Loading State */}
      {effectiveLoading ? (
        <div className="py-16 flex flex-col items-center justify-center gap-3 text-gray-400">
          <div className="w-8 h-8 border-3 border-red-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-xs font-medium text-gray-500">Loading category analytics...</p>
        </div>
      ) : effectiveError ? (
        /* Error State */
        <div className="py-12 px-4 flex flex-col items-center justify-center text-center">
          <div className="w-10 h-10 rounded-full bg-red-50 flex items-center justify-center text-red-600 mb-2">
            <AlertCircle className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-gray-900 mb-1">Failed to load analytics</p>
          <p className="text-xs text-gray-500 max-w-sm mb-4">
            {typeof effectiveError === 'string'
              ? effectiveError
              : 'Unable to load category analytics. Please check your connection or try again.'}
          </p>
          <button
            type="button"
            onClick={loadDistribution}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-900 text-white text-xs font-medium rounded-lg hover:bg-gray-800 transition cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      ) : (
        /* Traditional Pie Chart & Static Fixed Category List Display */
        <div className="flex-1 flex flex-col md:flex-row items-center gap-5 md:gap-6">
          {/* Circular 2D Pie Chart Container (Left 45%) */}
          <div className="w-full md:w-[45%] relative shrink-0 flex flex-col items-center justify-center">
            <svg
              viewBox="0 0 320 320"
              className="w-[232px] h-[232px] sm:w-[256px] sm:h-[256px] overflow-visible select-none"
              aria-label="Ticket Category Distribution Pie Chart"
              role="img"
            >
              <defs>
                <filter id="pieSliceShadow" x="-15%" y="-15%" width="130%" height="130%">
                  <feDropShadow dx="0" dy="2" stdDeviation="3" floodOpacity="0.25" />
                </filter>
              </defs>

              {/* Empty Pie State (when zero tickets in period) */}
              {slices.length === 0 ? (
                <g>
                  <circle
                    cx="160"
                    cy="160"
                    r="140"
                    fill="#F8FAFC"
                    stroke="#CBD5E1"
                    strokeWidth="2"
                    strokeDasharray="5 5"
                  />
                  <text
                    x="160"
                    y="152"
                    textAnchor="middle"
                    className="fill-gray-500 font-semibold text-xs select-none"
                  >
                    No tickets
                  </text>
                  <text
                    x="160"
                    y="170"
                    textAnchor="middle"
                    className="fill-gray-400 text-[11px] select-none"
                  >
                    in this period
                  </text>
                </g>
              ) : (
                /* Traditional Pie Slices */
                slices.map((slice) => {
                  const animatedEndAngle =
                    slice.startAngle + (slice.endAngle - slice.startAngle) * pieProgress;
                  const animatedGeom =
                    pieProgress < 1
                      ? describePieSlice(160, 160, 140, slice.startAngle, animatedEndAngle)
                      : slice;

                  if (slice.isFullCircle && pieProgress >= 1) {
                    return (
                      <g key={slice.name}>
                        <circle
                          cx="160"
                          cy="160"
                          r="140"
                          fill={slice.color}
                          stroke="#FFFFFF"
                          strokeWidth="2"
                          className="cursor-pointer transition-all duration-200"
                          onMouseEnter={() => setHoveredCategory(slice)}
                          onMouseLeave={() => setHoveredCategory(null)}
                        />
                        <text
                          x="160"
                          y="160"
                          textAnchor="middle"
                          dominantBaseline="central"
                          className="fill-white font-bold text-sm pointer-events-none select-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]"
                        >
                          100%
                        </text>
                      </g>
                    );
                  }

                  return (
                    <g
                      key={slice.name}
                      transform={
                        slice.isHovered ? `translate(${slice.dx}, ${slice.dy})` : undefined
                      }
                      className="transition-transform duration-200"
                    >
                      <path
                        d={animatedGeom.pathData}
                        fill={slice.color}
                        stroke="#FFFFFF"
                        strokeWidth="2"
                        strokeLinejoin="round"
                        filter={slice.isHovered ? 'url(#pieSliceShadow)' : 'none'}
                        className="cursor-pointer transition-all duration-200"
                        onMouseEnter={() => setHoveredCategory(slice)}
                        onMouseLeave={() => setHoveredCategory(null)}
                      />

                      {/* Percentage text rendered inside slice when readable */}
                      {slice.canShowLabel && (
                        <text
                          x={slice.xLabel}
                          y={slice.yLabel}
                          textAnchor="middle"
                          dominantBaseline="central"
                          className="fill-white font-bold text-xs pointer-events-none select-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]"
                        >
                          {Math.round(slice.percentage)}%
                        </text>
                      )}
                    </g>
                  );
                })
              )}
            </svg>

            {/* Empty state caption below pie when zero tickets in period */}
            {effectiveDistribution.totalTickets === 0 && (
              <p className="text-xs text-gray-500 text-center mt-2 font-medium">
                No tickets submitted during this period.
              </p>
            )}

            {/* Hover Tooltip Overlay */}
            {hoveredCategory && (
              <div
                className="absolute -bottom-3 bg-gray-900 text-white px-3 py-1.5 rounded-md shadow-xl text-xs pointer-events-none transition-all flex flex-col items-center z-20 animate-in fade-in zoom-in-95 duration-150"
              >
                <span className="font-semibold">{hoveredCategory.name}</span>
                <span className="text-[11px] text-gray-300">
                  {hoveredCategory.count} {hoveredCategory.count === 1 ? 'ticket' : 'tickets'} (
                  {hoveredCategory.percentage}%)
                </span>
              </div>
            )}
          </div>

          {/* Static Fixed Category List (Right 55%) - Exactly 8 categories always */}
          <div className="w-full md:w-[55%] min-w-0 flex flex-col justify-center">
            <div className="flex items-center justify-between mb-1.5 pb-1 border-b border-gray-100">
              <h5 className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                Helpdesk Categories ({effectiveDistribution.categories.length})
              </h5>
              <span className="text-[11px] text-gray-400 font-medium">Count & Share</span>
            </div>

            <div className="space-y-1">
              {effectiveDistribution.categories.map((cat) => {
                const isHovered = hoveredCategory && hoveredCategory.name === cat.name;
                const hasTickets = cat.count > 0;
                return (
                  <div
                    key={cat.name}
                    onMouseEnter={() => hasTickets && setHoveredCategory(cat)}
                    onMouseLeave={() => setHoveredCategory(null)}
                    className={`flex items-center justify-between px-2.5 py-1.5 rounded-[5px] border transition-colors ${
                      hasTickets ? 'cursor-pointer' : 'cursor-default'
                    } ${
                      isHovered
                        ? 'bg-gray-50 border-gray-300'
                        : 'bg-white border-gray-200/80 hover:border-gray-300/80'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 pr-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span
                        className={`text-[11px] whitespace-nowrap truncate ${
                          isHovered
                            ? 'font-bold text-gray-900'
                            : hasTickets
                            ? 'font-semibold text-gray-800'
                            : 'font-medium text-gray-600'
                        }`}
                        title={cat.name}
                      >
                        {cat.name}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`text-[11px] tabular-nums whitespace-nowrap ${
                          hasTickets ? 'font-semibold text-gray-900' : 'font-normal text-gray-500'
                        }`}
                      >
                        <AnimatedNumber
                          value={cat.count}
                          triggerKey={periodTriggerKey}
                        />{' '}
                        {cat.count === 1 ? 'ticket' : 'tickets'}
                      </span>
                      <span
                        className={`text-[11px] font-semibold tabular-nums w-10 text-right ${
                          hasTickets ? 'text-gray-900' : 'text-gray-400'
                        }`}
                      >
                        {cat.percentage}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
