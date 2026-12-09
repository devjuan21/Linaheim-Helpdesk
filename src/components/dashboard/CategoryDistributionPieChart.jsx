import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Calendar,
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

export default function CategoryDistributionPieChart({
  role = 'super_admin',
  companyId = null,
  refreshKey = null,
  className = '',
  client = supabase,
}) {
  const [filterType, setFilterType] = useState('this_week'); // 'this_week' | 'last_week' | 'select_week'
  const [selectedDate, setSelectedDate] = useState(() => {
    const today = new Date();
    return today.toISOString().split('T')[0];
  });
  const [offsetWeeks, setOffsetWeeks] = useState(0);

  // Pre-seed with all 8 fixed categories so the legend is always complete and static
  const [distribution, setDistribution] = useState(() => ({
    categories: FIXED_TICKET_CATEGORIES.map((c) => ({
      ...c,
      count: 0,
      percentage: 0,
    })),
    totalTickets: 0,
  }));
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [hoveredCategory, setHoveredCategory] = useState(null);

  // Compute active week range based on state (Asia/Manila UTC+8)
  const weekRange = useMemo(() => {
    return getWeekDateRange({
      filterType,
      selectedDate: filterType === 'select_week' ? selectedDate : null,
      offsetWeeks: filterType === 'select_week' ? offsetWeeks : 0,
    });
  }, [filterType, selectedDate, offsetWeeks]);

  const loadDistribution = useCallback(async ({ silent = false } = {}) => {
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
      setDistribution(
        res.data || {
          categories: FIXED_TICKET_CATEGORIES.map((c) => ({
            ...c,
            count: 0,
            percentage: 0,
          })),
          totalTickets: 0,
        }
      );
      if (silent) setError(null);
    } catch (err) {
      console.error('Failed to load category distribution:', err);
      if (!silent) {
        setError('Unable to load category analytics. Please check your connection or try again.');
      }
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [role, companyId, weekRange.startDate, weekRange.endDate, client]);

  // Initial and range change fetch
  useEffect(() => {
    loadDistribution();
  }, [loadDistribution, refreshKey]);

  // Real-time subscription to ticket changes
  useEffect(() => {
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
  }, [loadDistribution, client]);

  // Handle filter changes
  const handleFilterSelect = (type) => {
    setFilterType(type);
    if (type !== 'select_week') {
      setOffsetWeeks(0);
    }
  };

  const handlePrevWeek = () => {
    setOffsetWeeks((prev) => prev - 1);
  };

  const handleNextWeek = () => {
    setOffsetWeeks((prev) => prev + 1);
  };

  const handleDateChange = (e) => {
    setSelectedDate(e.target.value);
    setOffsetWeeks(0);
  };

  const pieProgress = useEntranceProgress({
    active: !isLoading && !error && (distribution.totalTickets || 0) > 0,
    duration: 900,
    triggerKey: `${weekRange.formattedRange}-${distribution.totalTickets || 0}`,
  });

  // Prepare traditional pie slices
  // Only categories with count > 0 receive visible pie slices
  const slices = useMemo(() => {
    const total = distribution.totalTickets || 0;
    if (total === 0 || !distribution.categories?.length) return [];

    const nonZeroCategories = distribution.categories.filter((cat) => cat.count > 0);
    if (!nonZeroCategories.length) return [];

    let currentAngle = 0;
    return nonZeroCategories.map((cat) => {
      const sliceAngle = (cat.count / total) * 360;
      const startAngle = currentAngle;
      const endAngle = currentAngle + sliceAngle;
      currentAngle = endAngle;

      const isHovered = hoveredCategory && hoveredCategory.name === cat.name;
      const geometry = describePieSlice(160, 160, 120, startAngle, endAngle);

      return {
        ...cat,
        startAngle,
        endAngle,
        ...geometry,
        isHovered,
      };
    });
  }, [distribution, hoveredCategory]);

  const headerControls = (
    <div className="flex flex-col sm:flex-row items-end sm:items-center gap-2">
      {/* Filter Tabs */}
      <div className="inline-flex items-center bg-gray-100 p-1 rounded-lg text-xs font-medium text-gray-600">
        <button
          type="button"
          onClick={() => handleFilterSelect('this_week')}
          className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
            filterType === 'this_week'
              ? 'bg-white text-gray-900 shadow-xs font-semibold'
              : 'hover:text-gray-900'
          }`}
        >
          This Week
        </button>
        <button
          type="button"
          onClick={() => handleFilterSelect('last_week')}
          className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
            filterType === 'last_week'
              ? 'bg-white text-gray-900 shadow-xs font-semibold'
              : 'hover:text-gray-900'
          }`}
        >
          Last Week
        </button>
        <button
          type="button"
          onClick={() => handleFilterSelect('select_week')}
          className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
            filterType === 'select_week'
              ? 'bg-white text-gray-900 shadow-xs font-semibold'
              : 'hover:text-gray-900'
          }`}
        >
          Select Week
        </button>
      </div>

      {/* Date Range Navigation for Select Week */}
      {filterType === 'select_week' && (
        <div className="inline-flex items-center gap-1.5 bg-gray-50 border border-gray-200 px-2 py-1 rounded-lg text-xs">
          <button
            type="button"
            onClick={handlePrevWeek}
            title="Previous week"
            aria-label="Previous week"
            className="p-1 hover:bg-gray-200 rounded text-gray-600 transition cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          <label className="flex items-center gap-1 cursor-pointer">
            <Calendar className="w-3.5 h-3.5 text-gray-400 shrink-0" />
            <input
              type="date"
              value={selectedDate}
              onChange={handleDateChange}
              aria-label="Select week date"
              className="text-xs bg-transparent border-0 text-gray-700 font-medium focus:ring-0 p-0 cursor-pointer"
            />
          </label>

          <button
            type="button"
            onClick={handleNextWeek}
            title="Next week"
            aria-label="Next week"
            className="p-1 hover:bg-gray-200 rounded text-gray-600 transition cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );

  return (
    <Card
      title="Ticket Distribution by Category"
      subtitle="Breakdown of submitted tickets across categories"
      headerAction={headerControls}
      className={`relative ${className}`}
    >
      {/* Active Period & Total Tickets Summary Banner */}
      <div className="mb-4 pb-3 border-b border-gray-100 flex items-center justify-between flex-wrap gap-2 text-xs">
        <div className="flex items-center gap-1.5 font-medium text-gray-700">
          <Calendar className="w-4 h-4 text-gray-400 shrink-0" />
          <span>Active Period:</span>
          <span className="font-semibold text-gray-900 bg-gray-100 px-2 py-0.5 rounded">
            {weekRange.formattedRange}
          </span>
          <span className="text-gray-400 text-[11px] ml-1">(Asia/Manila UTC+8)</span>
        </div>

        {/* Total number of tickets displayed prominently above/near the chart */}
        <div className="inline-flex items-center gap-1.5 bg-gray-50 border border-gray-200 px-3 py-1 rounded-lg">
          <span className="text-xs font-medium text-gray-600">Total Tickets:</span>
          <span className="text-xs font-bold text-gray-900 tabular-nums">
            {isLoading ? '...' : (
              <AnimatedNumber
                value={distribution.totalTickets}
                triggerKey={weekRange.formattedRange}
              />
            )}
          </span>
        </div>
      </div>

      {/* Loading State */}
      {isLoading ? (
        <div className="py-16 flex flex-col items-center justify-center gap-3 text-gray-400">
          <div className="w-8 h-8 border-3 border-red-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-xs font-medium text-gray-500">Loading category analytics...</p>
        </div>
      ) : error ? (
        /* Error State */
        <div className="py-12 px-4 flex flex-col items-center justify-center text-center">
          <div className="w-10 h-10 rounded-full bg-red-50 flex items-center justify-center text-red-600 mb-2">
            <AlertCircle className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-gray-900 mb-1">Failed to load analytics</p>
          <p className="text-xs text-gray-500 max-w-sm mb-4">{error}</p>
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
        <div className="flex flex-col lg:flex-row items-center justify-center lg:justify-around gap-8 pt-2">
          {/* Circular 2D Pie Chart Container (Left Side) */}
          <div className="relative shrink-0 flex flex-col items-center justify-center">
            <svg
              viewBox="0 0 320 320"
              className="w-64 h-64 sm:w-72 sm:h-72 overflow-visible select-none"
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
                    r="120"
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
                      ? describePieSlice(160, 160, 120, slice.startAngle, animatedEndAngle)
                      : slice;

                  if (slice.isFullCircle && pieProgress >= 1) {
                    return (
                      <g key={slice.name}>
                        <circle
                          cx="160"
                          cy="160"
                          r="120"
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
            {distribution.totalTickets === 0 && (
              <p className="text-xs text-gray-500 text-center mt-2 font-medium">
                No tickets submitted during this week.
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

          {/* Static Fixed Category List (Right Side) - Exactly 8 categories always */}
          <div className="w-full max-w-md flex flex-col">
            <div className="flex items-center justify-between mb-3 pb-1 border-b border-gray-100">
              <h5 className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                Helpdesk Categories ({distribution.categories.length})
              </h5>
              <span className="text-xs text-gray-400 font-medium">Count & Share</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
              {distribution.categories.map((cat) => {
                const isHovered = hoveredCategory && hoveredCategory.name === cat.name;
                const hasTickets = cat.count > 0;
                return (
                  <div
                    key={cat.name}
                    onMouseEnter={() => hasTickets && setHoveredCategory(cat)}
                    onMouseLeave={() => setHoveredCategory(null)}
                    className={`flex items-center justify-between px-3 py-2 rounded-lg border transition-all ${
                      hasTickets ? 'cursor-pointer' : 'cursor-default'
                    } ${
                      isHovered
                        ? 'bg-gray-50 border-gray-300 shadow-xs'
                        : 'bg-white border-gray-100 hover:border-gray-200'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 pr-2">
                      <span
                        className="w-3 h-3 rounded-xs shrink-0 shadow-2xs"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span
                        className={`text-xs truncate ${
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

                    <div className="flex items-center gap-4 shrink-0">
                      <span
                        className={`text-xs tabular-nums ${
                          hasTickets ? 'font-bold text-gray-900' : 'font-normal text-gray-500'
                        }`}
                      >
                        <AnimatedNumber
                          value={cat.count}
                          triggerKey={weekRange.formattedRange}
                        />{' '}
                        {cat.count === 1 ? 'ticket' : 'tickets'}
                      </span>
                      <span
                        className={`text-xs font-bold tabular-nums min-w-[44px] text-right px-1.5 py-0.5 rounded ${
                          hasTickets
                            ? 'bg-gray-100 text-gray-900'
                            : 'bg-gray-50 text-gray-400'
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
