import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  getWeekDateRange,
  computeCategoryDistribution,
  FIXED_TICKET_CATEGORIES,
} from '../src/services/admin/adminService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

test('1. Weekly Date Filtering Logic (Asia/Manila UTC+8 timezone, Monday start, Sunday end)', () => {
  // Test with a known Wednesday in Manila: 2026-11-11
  const thisWeek = getWeekDateRange({
    selectedDate: '2026-11-11',
    filterType: 'this_week',
  });

  assert.equal(thisWeek.startLocal, '2026-11-09', 'Week must start on Monday Nov 9');
  assert.equal(thisWeek.endLocal, '2026-11-15', 'Week must end on Sunday Nov 15');
  assert.equal(thisWeek.formattedRange, 'Nov 9, 2026 – Nov 15, 2026');

  // Verify UTC conversion for Manila (UTC+8):
  // 2026-11-09 00:00:00 Manila = 2026-11-08 16:00:00 UTC
  // 2026-11-15 23:59:59.999 Manila = 2026-11-15 15:59:59.999 UTC
  assert.equal(thisWeek.startDate, '2026-11-08T16:00:00.000Z');
  assert.equal(thisWeek.endDate, '2026-11-15T15:59:59.999Z');

  // Test Last Week
  const lastWeek = getWeekDateRange({
    selectedDate: '2026-11-11',
    filterType: 'last_week',
  });
  assert.equal(lastWeek.startLocal, '2026-11-02');
  assert.equal(lastWeek.endLocal, '2026-11-08');
  assert.equal(lastWeek.formattedRange, 'Nov 2, 2026 – Nov 8, 2026');

  // Test Select Week on a Sunday (boundary condition)
  const sundayPick = getWeekDateRange({
    selectedDate: '2026-11-15',
    filterType: 'select_week',
  });
  assert.equal(sundayPick.startLocal, '2026-11-09', 'Sunday belongs to that same week');
  assert.equal(sundayPick.endLocal, '2026-11-15');

  // Test Select Week with offsetWeeks navigation (+1 week)
  const nextWeekNav = getWeekDateRange({
    selectedDate: '2026-11-11',
    filterType: 'select_week',
    offsetWeeks: 1,
  });
  assert.equal(nextWeekNav.startLocal, '2026-11-16');
  assert.equal(nextWeekNav.endLocal, '2026-11-22');
});

test('2. Static 8 Categories: Always 8 categories in exact order with consistent colors and counts', () => {
  assert.equal(FIXED_TICKET_CATEGORIES.length, 8, 'Must define exactly 8 fixed categories');
  const sampleTickets = [
    { id: 1, status: 'New', category_id: 1, ticket_categories: { id: 1, name: 'Hardware' } },
    { id: 2, status: 'In Progress', category_id: 1, ticket_categories: { id: 1, name: 'Hardware' } },
    { id: 3, status: 'Pending Resolution', category_id: 2, ticket_categories: { id: 2, name: 'Software' } },
    { id: 4, status: 'Resolved', category_id: 3, ticket_categories: { id: 3, name: 'Network/Internet' } },
    { id: 5, status: 'Resolved', category_id: 8, ticket_categories: { id: 8, name: 'Other' } },
  ];

  const result = computeCategoryDistribution(sampleTickets, { role: 'super_admin' });

  assert.equal(result.totalTickets, 5, 'Total tickets must equal 5');
  assert.equal(result.categories.length, 8, 'Must always contain exactly 8 categories');

  // Check exact order of the 8 fixed categories
  const expectedOrder = [
    'Hardware',
    'Software',
    'Network/Internet',
    'Email/Outlook',
    'Account/Access',
    'Printer',
    'System/Application',
    'Other',
  ];
  result.categories.forEach((cat, index) => {
    assert.equal(cat.name, expectedOrder[index], `Category ${index + 1} must be ${expectedOrder[index]}`);
    assert.equal(cat.id, index + 1);
  });

  // Hardware: 2 out of 5 = 40.0%
  const hardware = result.categories[0];
  assert.equal(hardware.count, 2);
  assert.equal(hardware.percentage, 40.0);
  assert.equal(hardware.color, '#ED1C24');

  // Software: 1 out of 5 = 20.0%
  const software = result.categories[1];
  assert.equal(software.count, 1);
  assert.equal(software.percentage, 20.0);
  assert.equal(software.color, '#2563EB');

  // Network/Internet: 1 out of 5 = 20.0%
  const network = result.categories[2];
  assert.equal(network.count, 1);
  assert.equal(network.percentage, 20.0);

  // Email/Outlook: 0 out of 5 = 0%
  const email = result.categories[3];
  assert.equal(email.count, 0);
  assert.equal(email.percentage, 0);

  // Other: 1 out of 5 = 20.0%
  const other = result.categories[7];
  assert.equal(other.count, 1);
  assert.equal(other.percentage, 20.0);

  // Percentages sum to 100%
  const totalPercentage = result.categories.reduce((acc, c) => acc + c.percentage, 0);
  assert.ok(Math.abs(totalPercentage - 100) < 0.2, 'Percentages must total ~100%');
});

test('3. Role-Based Scoping: Super Admin (all companies) vs Admin (authorized company only)', () => {
  const mixedTickets = [
    {
      id: 101,
      company_id: 1,
      departments: { id: 10, company_id: 1 },
      ticket_categories: { id: 1, name: 'Hardware' },
    },
    {
      id: 102,
      company_id: 1,
      departments: { id: 10, company_id: 1 },
      ticket_categories: { id: 2, name: 'Software' },
    },
    {
      id: 103,
      company_id: 2, // Other company
      departments: { id: 20, company_id: 2 },
      ticket_categories: { id: 1, name: 'Hardware' },
    },
  ];

  // Super Admin sees all 3 tickets
  const superAdminResult = computeCategoryDistribution(mixedTickets, { role: 'super_admin' });
  assert.equal(superAdminResult.totalTickets, 3);
  const saHardware = superAdminResult.categories.find((c) => c.name === 'Hardware');
  assert.equal(saHardware.count, 2);

  // Admin for Company 1 sees only company 1 tickets (2 tickets)
  const adminResult = computeCategoryDistribution(mixedTickets, {
    role: 'admin',
    companyId: 1,
  });
  assert.equal(adminResult.totalTickets, 2);
  const adminHardware = adminResult.categories.find((c) => c.name === 'Hardware');
  assert.equal(adminHardware.count, 1);

  // Admin scoping via requester profile fallback
  const requesterScopedTickets = [
    {
      id: 201,
      department_id: null,
      departments: null,
      requester: { id: 'usr-1', company_id: 1 },
      ticket_categories: { id: 1, name: 'Hardware' },
    },
    {
      id: 202,
      department_id: null,
      departments: null,
      requester: { id: 'usr-2', company_id: 2 },
      ticket_categories: { id: 1, name: 'Hardware' },
    },
  ];
  const adminRequesterResult = computeCategoryDistribution(requesterScopedTickets, {
    role: 'admin',
    companyId: 1,
  });
  assert.equal(adminRequesterResult.totalTickets, 1);
});

test('4. Empty State: Returns all 8 categories with 0 tickets and 0%', () => {
  const result = computeCategoryDistribution([], { role: 'super_admin' });
  assert.equal(result.totalTickets, 0);
  assert.equal(result.categories.length, 8, 'Must return all 8 fixed categories even when tickets is empty');
  result.categories.forEach((cat) => {
    assert.equal(cat.count, 0, `${cat.name} must have count 0`);
    assert.equal(cat.percentage, 0, `${cat.name} must have percentage 0`);
  });
});

test('5. UI Components & Dashboard Integration verification', () => {
  const chartComponentPath = path.join(
    rootDir,
    'src/components/dashboard/CategoryDistributionPieChart.jsx'
  );
  assert.ok(fs.existsSync(chartComponentPath), 'CategoryDistributionPieChart.jsx must exist');
  const chartContent = fs.readFileSync(chartComponentPath, 'utf8');

  // Verifies required UI elements and removal of independent date controls
  assert.match(chartContent, /Ticket Distribution by Category/, 'Must render title');
  assert.match(
    chartContent,
    /Breakdown of submitted tickets across categories/,
    'Must render subtitle'
  );
  assert.doesNotMatch(chartContent, /This Week/, 'Must NOT render independent This Week filter');
  assert.doesNotMatch(chartContent, /Last Week/, 'Must NOT render independent Last Week filter');
  assert.doesNotMatch(chartContent, /Select Week/, 'Must NOT render independent Select Week filter');
  assert.doesNotMatch(chartContent, /type="date"/, 'Must NOT render independent date picker');
  assert.doesNotMatch(chartContent, /Active Period:/, 'Must NOT duplicate Active Period bar');
  assert.match(
    chartContent,
    /No tickets submitted during this period\./,
    'Must render standard empty state'
  );
  assert.match(chartContent, /subscribeToTicketChanges/, 'Must listen to real-time ticket changes');

  // Verify Reports & Analytics page passes global date-filtered categoryDistribution and rangeLabel
  const reportsPagePath = path.join(rootDir, 'src/pages/admin/AdminReportsAnalytics.jsx');
  const reportsContent = fs.readFileSync(reportsPagePath, 'utf8');
  assert.match(reportsContent, /data=\{categoryDistribution\}/, 'Reports page must pass global categoryDistribution');
  assert.match(reportsContent, /rangeLabel=\{activeRangeLabel\}/, 'Reports page must pass global activeRangeLabel');

  // Verify Super Admin Dashboard placement
  const superAdminDashboardPath = path.join(
    rootDir,
    'src/pages/super-admin/SuperAdminDashboard.jsx'
  );
  const saContent = fs.readFileSync(superAdminDashboardPath, 'utf8');
  assert.match(
    saContent,
    /CategoryDistributionPieChart/,
    'SuperAdminDashboard must import and render CategoryDistributionPieChart'
  );
  assert.match(
    saContent,
    /<CategoryDistributionPieChart\s+role="super_admin"/,
    'Must render for role="super_admin"'
  );

  // Verify Admin Dashboard placement
  const adminDashboardPath = path.join(rootDir, 'src/pages/admin/AdminDashboard.jsx');
  const adminContent = fs.readFileSync(adminDashboardPath, 'utf8');
  assert.match(
    adminContent,
    /CategoryDistributionPieChart/,
    'AdminDashboard must import and render CategoryDistributionPieChart'
  );
  assert.match(
    adminContent,
    /<CategoryDistributionPieChart\s+role="admin"/,
    'Must render for role="admin"'
  );
  assert.match(adminContent, /companyId=\{profile\?\.company_id/, 'Must pass Admin companyId');
});

test('6. Database Query Schema: Zero references to nonexistent tickets.company_id and correct relations used', () => {
  const adminServicePath = path.join(rootDir, 'src/services/admin/adminService.js');
  const serviceContent = fs.readFileSync(adminServicePath, 'utf8');

  // Verify fetchCategoryDistribution does NOT select company_id from tickets
  const fetchFnMatch = serviceContent.match(/export async function fetchCategoryDistribution[\s\S]*?\n\}/m);
  assert.ok(fetchFnMatch, 'fetchCategoryDistribution must exist in adminService.js');
  const fetchFnBody = serviceContent.slice(serviceContent.indexOf('export async function fetchCategoryDistribution'));

  assert.doesNotMatch(
    fetchFnBody,
    /\bcategory_id,\s*company_id\b/,
    'Must NOT select company_id directly on tickets'
  );
  assert.match(
    fetchFnBody,
    /departments\s*\(\s*id,\s*company_id\s*\)/,
    'Must query company_id through departments relationship'
  );
  assert.match(
    fetchFnBody,
    /ticket_categories\s*\(\s*id,\s*name\s*\)/,
    'Must query category through ticket_categories relationship'
  );

  // Check whole adminService for erroneous t.company_id
  assert.doesNotMatch(
    serviceContent,
    /t\.company_id === targetCompId/,
    'Must not rely on non-existent t.company_id'
  );
});

test('7. Clean Error Handling: Friendly user error without raw database exceptions', () => {
  const chartComponentPath = path.join(
    rootDir,
    'src/components/dashboard/CategoryDistributionPieChart.jsx'
  );
  const chartContent = fs.readFileSync(chartComponentPath, 'utf8');

  // Error boundary and user-friendly error message
  assert.match(
    chartContent,
    /console\.error\('Failed to load category distribution:'/,
    'Must log technical errors to console.error'
  );
  assert.match(
    chartContent,
    /Unable to load category analytics/,
    'Must provide friendly error text instead of raw database error string'
  );
  assert.match(
    chartContent,
    /<button[^>]*onClick=\{loadDistribution\}[^>]*>[\s\S]*?Retry[\s\S]*?<\/button>/,
    'Must maintain a functional Retry button'
  );
});

test('8. Traditional 2D Circular Pie Chart: Solid slices from center, percentages inside slices, no donut cutout', () => {
  const chartComponentPath = path.join(
    rootDir,
    'src/components/dashboard/CategoryDistributionPieChart.jsx'
  );
  const chartContent = fs.readFileSync(chartComponentPath, 'utf8');

  // Must be traditional pie slice geometry (solid slices from center (cx, cy))
  assert.match(
    chartContent,
    /describePieSlice/,
    'Must use traditional pie slice calculation (describePieSlice)'
  );
  assert.doesNotMatch(
    chartContent,
    /describeDonutArc/,
    'Must NOT use donut arc generator'
  );

  // Must NOT have inner cutout circle that turns it into a donut
  assert.doesNotMatch(
    chartContent,
    /<circle[^>]*r="62"[^>]*fill="white"/,
    'Must NOT contain donut center cutout'
  );

  // Must display percentage inside slice when readable
  assert.match(
    chartContent,
    /Math\.round\(slice\.percentage\)/,
    'Must render percentage inside readable slices'
  );

  // Must display total tickets prominently above/near chart
  assert.match(
    chartContent,
    /Total Tickets:/,
    'Must display Total Tickets summary above or near the chart'
  );

  // Must position legend beside or below chart with responsive flex
  assert.match(
    chartContent,
    /flex-col (?:md|lg):flex-row/,
    'Must arrange pie chart and legend side-by-side on tablet/desktop (flex-row) and stacked on mobile (flex-col)'
  );
});


