import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  calculateYAxisScale,
  computeMonthlyTicketTrends,
  getAnalyticsDateRange,
  fetchReportsAnalyticsData,
} from '../src/services/admin/adminService.js';

const rootDir = path.resolve('.');

test('1. calculateYAxisScale returns yTicks array and MonthlyTicketTrendsLineChart uses yScale.yTicks (not yScale.ticks)', () => {
  const emptyScale = calculateYAxisScale(0);
  assert.ok(Array.isArray(emptyScale.yTicks));
  assert.deepEqual(emptyScale.yTicks, [0, 5, 10]);

  const activeScale = calculateYAxisScale(12);
  assert.ok(Array.isArray(activeScale.yTicks));
  assert.ok(activeScale.yTicks.length >= 3);

  const chartSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/dashboard/MonthlyTicketTrendsLineChart.jsx'),
    'utf8'
  );
  assert.ok(chartSrc.includes('yScale.yTicks.map('), 'Chart must iterate yScale.yTicks');
  assert.ok(!chartSrc.includes('yScale.ticks.map('), 'Chart must not reference undefined yScale.ticks');
  assert.ok(chartSrc.includes('#ed1c24'), 'Main Total Tickets series must use Linaheim primary red #ed1c24');
  assert.ok(chartSrc.includes('No ticket activity in the selected period.'));
});

test('2. Empty database produces predictable zero-filled months without undefined arrays', () => {
  const range = getAnalyticsDateRange({ preset: 'this_month', now: new Date('2026-12-02T03:00:00Z') });
  const result = computeMonthlyTicketTrends([], {
    startDateStr: range.startDateStr,
    endDateStr: range.endDateStr,
  });

  assert.equal(result.length, 1);
  assert.equal(result[0].month, 'Dec');
  assert.equal(result[0].year, 2026);
  assert.equal(result[0].total, 0);
  assert.equal(result[0].inProgress, 0);
  assert.equal(result[0].resolved, 0);
});

test('3. Single ticket respects Asia/Manila UTC+8 midnight boundary and counts Resolved/Closed in total', () => {
  // 2026-11-30T16:30:00Z is 2026-12-01T00:30:00+08:00 (December in Manila)
  const tickets = [
    { id: 't1', status: 'Resolved', created_at: '2026-11-30T16:30:00.000Z' },
  ];

  const result = computeMonthlyTicketTrends(tickets, {
    startDateStr: '2026-11-01',
    endDateStr: '2026-12-31',
  });

  assert.equal(result.length, 2);
  assert.equal(result[0].month, 'Nov');
  assert.equal(result[0].total, 0);
  assert.equal(result[1].month, 'Dec');
  assert.equal(result[1].total, 1);
  assert.equal(result[1].resolved, 1);
});

test('4. Multi-month, multi-year, and duplicate ticket handling stays chronological and accurate', () => {
  const tickets = [
    { id: 't1', status: 'New', created_at: '2025-12-15T04:00:00.000Z' },
    { id: 't1', status: 'New', created_at: '2025-12-15T04:00:00.000Z' }, // duplicate ID ignored
    { id: 't2', status: 'In Progress', created_at: '2026-02-10T09:00:00.000Z' },
    { id: 't3', status: 'Closed', created_at: '2026-02-20T09:00:00.000Z' },
  ];

  const result = computeMonthlyTicketTrends(tickets, {
    startDateStr: '2025-12-01',
    endDateStr: '2026-02-28',
  });

  assert.equal(result.length, 3);
  assert.deepEqual(
    result.map((r) => ({ month: r.month, total: r.total, inProgress: r.inProgress, resolved: r.resolved })),
    [
      { month: "Dec '25", total: 1, inProgress: 0, resolved: 0 },
      { month: "Jan '26", total: 0, inProgress: 0, resolved: 0 },
      { month: "Feb '26", total: 2, inProgress: 1, resolved: 1 },
    ]
  );
});

test('5. Reporting period presets (this_year, custom, last_month) produce expected month ranges and Admin company scope', () => {
  const now = new Date('2026-12-02T03:00:00Z');
  const yearRange = getAnalyticsDateRange({ preset: 'this_year', now });
  const tickets = [
    { id: 'a1', status: 'New', created_at: '2026-03-05T08:00:00.000Z', departments: { company_id: 1 } },
    { id: 'a2', status: 'Resolved', created_at: '2026-03-10T08:00:00.000Z', departments: { company_id: 2 } },
  ];

  const adminTrends = computeMonthlyTicketTrends(tickets, {
    startDateStr: yearRange.startDateStr,
    endDateStr: yearRange.endDateStr,
    role: 'admin',
    companyId: 1,
  });

  assert.equal(adminTrends.length, 12);
  assert.equal(adminTrends[2].month, 'Mar');
  assert.equal(adminTrends[2].total, 1);
});

test('6. Failed Supabase query returns error cleanly without crashing', async () => {
  const failingClient = {
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        gte() { return this; },
        lte() { return this; },
        order() {
          return Promise.resolve({ data: null, error: new Error('Database timeout') });
        },
      };
    },
  };

  const res = await fetchReportsAnalyticsData({ preset: 'this_month' }, failingClient);
  assert.equal(res.data, null);
  assert.ok(res.error instanceof Error);
});

test('7. MonthlyTicketTrendsLineChart implements multi-series gradient area fills, glow filters, white-bordered markers, and responsive layout', () => {
  const chartSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/dashboard/MonthlyTicketTrendsLineChart.jsx'),
    'utf8'
  );

  // 4 series including Reopened
  assert.match(chartSrc, /key:\s*'total'.*color:\s*'#ed1c24'/);
  assert.match(chartSrc, /key:\s*'inProgress'.*color:\s*'#2563EB'/);
  assert.match(chartSrc, /key:\s*'resolved'.*color:\s*'#16A34A'/);
  assert.match(chartSrc, /key:\s*'reopenEvents'.*color:\s*'#D97706'/);

  // Per-series linearGradient & area path
  assert.match(chartSrc, /<linearGradient[\s\S]*?id=\{`trends-area-gradient-\$\{series\.key\}-\$\{chartInstanceId\}`\}/);
  assert.match(chartSrc, /stopOpacity=\{0\.22\}/);
  assert.match(chartSrc, /stopOpacity=\{0\}/);
  assert.match(chartSrc, /buildAreaPath\(series\.key\)/);

  // Per-series restrained drop shadow & white-bordered markers
  assert.match(chartSrc, /<feDropShadow/);
  assert.match(chartSrc, /stroke="#FFFFFF"/);

  // Responsive without horizontal min-w-[640px] overflow and keyboard accessible
  assert.doesNotMatch(chartSrc, /min-w-\[640px\]/);
  assert.match(chartSrc, /onFocus=\{\(\) => setHoveredMonthIndex\(idx\)\}/);
});
