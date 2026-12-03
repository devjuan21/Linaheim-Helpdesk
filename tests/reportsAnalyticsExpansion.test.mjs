/**
 * Linaheim IT Helpdesk — Reports & Analytics Expansion Verification Suite
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  getAnalyticsDateRange,
  filterTicketsByScopeAndDate,
  computeReportsAnalytics,
  computeMonthlyTicketMetrics,
  computeCategoryDistribution,
  FIXED_TICKET_CATEGORIES,
} from '../src/services/admin/adminService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const SAMPLE_DEPARTMENTS = [
  { id: 1, name: 'IT', company_id: 10 },
  { id: 2, name: 'Finance', company_id: 10 },
  { id: 3, name: 'Logistics', company_id: 20 },
  { id: 4, name: 'Legal', company_id: 10 }, // 0-ticket department
];

const SAMPLE_TECHS = [
  { id: 'tech-1', first_name: 'Alice', last_name: 'Reyes', email: 'alice@linaheim.com', company_id: 10 },
  { id: 'tech-2', first_name: 'Marco', last_name: 'Cruz', email: 'marco@linaheim.com', company_id: 20 },
];

test('1. Ticket creation & lifecycle updates KPIs, Status Donut, Priority Bar, and never counts Pending Resolution as Resolved', () => {
  const tickets = [
    {
      id: 't1',
      status: 'New',
      priority: 'High',
      category_id: 1,
      department_id: 1,
      assigned_to: 'tech-1',
      created_at: '2026-11-10T03:00:00.000Z',
      ticket_categories: { id: 1, name: 'Hardware' },
      departments: { id: 1, name: 'IT', company_id: 10 },
    },
    {
      id: 't2',
      status: 'In Progress',
      priority: 'Critical',
      category_id: 6,
      department_id: 2,
      assigned_to: 'tech-1',
      created_at: '2026-11-11T03:00:00.000Z',
      ticket_categories: { id: 6, name: 'Printer' },
      departments: { id: 2, name: 'Finance', company_id: 10 },
    },
    {
      id: 't3',
      status: 'Pending Resolution',
      priority: 'Medium',
      category_id: 2,
      department_id: 2,
      assigned_to: 'tech-1',
      created_at: '2026-11-12T03:00:00.000Z',
      ticket_categories: { id: 2, name: 'Software' },
      departments: { id: 2, name: 'Finance', company_id: 10 },
    },
    {
      id: 't4',
      status: 'Resolved',
      priority: 'Low',
      category_id: 3,
      department_id: 3,
      assigned_to: 'tech-2',
      created_at: '2026-11-13T03:00:00.000Z',
      ticket_categories: { id: 3, name: 'Network/Internet' },
      departments: { id: 3, name: 'Logistics', company_id: 20 },
    },
  ];

  const result = computeReportsAnalytics(tickets, {
    departments: SAMPLE_DEPARTMENTS,
    technicians: SAMPLE_TECHS,
    role: 'super_admin',
  });

  // KPIs
  assert.equal(result.kpis.totalVolume, 4);
  assert.equal(result.kpis.resolvedCount, 1, 'Pending Resolution must NOT count as Resolved');
  assert.equal(result.kpis.resolutionRate, 25);
  assert.equal(result.kpis.pendingBacklog, 3);
  assert.equal(result.kpis.hardwarePrinterCount, 2);

  // Status Distribution (no Closed status)
  const statusMap = Object.fromEntries(result.statusDistribution.items.map((i) => [i.key, i.count]));
  assert.equal(statusMap.New, 1);
  assert.equal(statusMap['In Progress'], 1);
  assert.equal(statusMap['Pending Resolution'], 1);
  assert.equal(statusMap.Resolved, 1);
  assert.equal(statusMap.Closed, undefined);

  // Priority Distribution
  const priorityMap = Object.fromEntries(result.priorityDistribution.items.map((i) => [i.key, i.count]));
  assert.equal(priorityMap['High / Critical'], 2);
  assert.equal(priorityMap.Medium, 1);
  assert.equal(priorityMap.Low, 1);

  // End User confirms resolution on t3 -> Resolved increments
  tickets[2].status = 'Resolved';
  const afterConfirm = computeReportsAnalytics(tickets, {
    departments: SAMPLE_DEPARTMENTS,
    technicians: SAMPLE_TECHS,
    role: 'super_admin',
  });
  assert.equal(afterConfirm.kpis.resolvedCount, 2);
  assert.equal(afterConfirm.kpis.resolutionRate, 50);
  assert.equal(afterConfirm.kpis.pendingBacklog, 2);
});

test('2. Monthly Ticket Trends accurately tracks 12 months by selected year', () => {
  const tickets = [
    { id: 'm1', status: 'In Progress', created_at: '2026-03-15T08:00:00Z' },
    { id: 'm2', status: 'Resolved', created_at: '2026-03-20T08:00:00Z' },
    { id: 'm3', status: 'Pending Resolution', created_at: '2026-03-22T08:00:00Z' },
    { id: 'm4', status: 'Resolved', created_at: '2025-03-10T08:00:00Z' },
  ];

  const data2026 = computeMonthlyTicketMetrics(tickets, { year: 2026, role: 'super_admin' });
  assert.equal(data2026.length, 12);
  assert.equal(data2026[2].total, 3);
  assert.equal(data2026[2].inProgress, 1);
  assert.equal(data2026[2].pendingResolution, 1);
  assert.equal(data2026[2].resolved, 1);

  const data2025 = computeMonthlyTicketMetrics(tickets, { year: 2025, role: 'super_admin' });
  assert.equal(data2025[2].total, 1);
  assert.equal(data2025[2].resolved, 1);
});

test('3. Departments with zero tickets are preserved & sorted by volume', () => {
  const tickets = [
    { id: 'd1', status: 'New', department_id: 2, departments: { id: 2, name: 'Finance', company_id: 10 } },
    { id: 'd2', status: 'New', department_id: 2, departments: { id: 2, name: 'Finance', company_id: 10 } },
    { id: 'd3', status: 'New', department_id: 1, departments: { id: 1, name: 'IT', company_id: 10 } },
  ];

  const result = computeReportsAnalytics(tickets, {
    departments: SAMPLE_DEPARTMENTS,
    technicians: SAMPLE_TECHS,
    role: 'super_admin',
  });

  assert.equal(result.departmentComparison[0].name, 'Finance');
  assert.equal(result.departmentComparison[0].count, 2);
  const legal = result.departmentComparison.find((d) => d.name === 'Legal');
  assert.ok(legal, '0-ticket department Legal must remain visible');
  assert.equal(legal.count, 0);
});

test('4. Fixed 8 categories always remain visible in legend even with zero tickets', () => {
  const dist = computeCategoryDistribution([], { role: 'super_admin' });
  assert.equal(dist.totalTickets, 0);
  assert.equal(dist.categories.length, FIXED_TICKET_CATEGORIES.length);
  dist.categories.forEach((c) => {
    assert.equal(c.count, 0);
    assert.equal(c.percentage, 0);
  });
});

test('5. Asia/Manila (UTC+8) date presets and custom date range filter consistently', () => {
  const now = new Date('2026-11-18T10:00:00+08:00');
  const thisMonth = getAnalyticsDateRange({ preset: 'this_month', now });
  assert.equal(thisMonth.startDateStr, '2026-11-01');
  assert.equal(thisMonth.endDateStr, '2026-11-30');

  const lastMonth = getAnalyticsDateRange({ preset: 'last_month', now });
  assert.equal(lastMonth.startDateStr, '2026-10-01');
  assert.equal(lastMonth.endDateStr, '2026-10-31');

  const thisYear = getAnalyticsDateRange({ preset: 'this_year', now });
  assert.equal(thisYear.startDateStr, '2026-01-01');
  assert.equal(thisYear.endDateStr, '2026-12-31');

  const custom = getAnalyticsDateRange({
    preset: 'custom',
    customStart: '2026-11-05',
    customEnd: '2026-11-12',
  });
  const filtered = filterTicketsByScopeAndDate(
    [
      { id: 'in', created_at: '2026-11-06T00:00:00+08:00' },
      { id: 'out', created_at: '2026-11-13T00:00:00+08:00' },
    ],
    { startUtcIso: custom.startUtcIso, endUtcIso: custom.endUtcIso }
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 'in');
});

test('6. Role-based scoping restricts Admin to company scope while Super Admin sees all', () => {
  const tickets = [
    {
      id: 'c10',
      status: 'New',
      assigned_to: 'tech-1',
      departments: { id: 1, name: 'IT', company_id: 10 },
    },
    {
      id: 'c20',
      status: 'Resolved',
      assigned_to: 'tech-2',
      departments: { id: 3, name: 'Logistics', company_id: 20 },
    },
  ];

  const adminView = computeReportsAnalytics(tickets, {
    departments: SAMPLE_DEPARTMENTS,
    technicians: SAMPLE_TECHS,
    role: 'admin',
    companyId: 10,
  });

  assert.equal(adminView.kpis.totalVolume, 1);
  assert.equal(adminView.technicianWorkload.length, 1);
  assert.equal(adminView.technicianWorkload[0].id, 'tech-1');
  assert.equal(adminView.departmentComparison.some((d) => d.name === 'Logistics'), false);
});

test('7. AdminReportsAnalytics integrates all 6 sections and preserves CSV export', () => {
  const pageSrc = fs.readFileSync(
    path.join(rootDir, 'src', 'pages', 'admin', 'AdminReportsAnalytics.jsx'),
    'utf8'
  );

  assert.match(pageSrc, /MonthlyTicketTrendsLineChart/);
  assert.match(pageSrc, /CategoryDistributionPieChart/);
  assert.match(pageSrc, /TicketStatusDonutChart/);
  assert.match(pageSrc, /TicketPriorityBarChart/);
  assert.match(pageSrc, /DepartmentComparisonBarChart/);
  assert.match(pageSrc, /ITSupportWorkloadChart/);
  assert.match(pageSrc, /Departmental Ticket Distribution/);
  assert.match(pageSrc, /Export CSV Report/);
  assert.match(pageSrc, /subscribeToTicketChanges/);
});
