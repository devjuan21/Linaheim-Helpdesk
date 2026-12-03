import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeMonthlyTicketMetrics, calculateYAxisScale } from '../src/services/admin/adminService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

test('1. Chart Structure & 12 Monthly Groups with 36 Total Bars', () => {
  const chartPath = path.join(rootDir, 'src/components/dashboard/MonthlyTicketOverviewChart.jsx');
  assert.ok(fs.existsSync(chartPath), 'MonthlyTicketOverviewChart.jsx must exist');
  const content = fs.readFileSync(chartPath, 'utf8');

  // Verify chart title
  assert.match(content, /Monthly Ticket Overview/, 'Must include clear chart title "Monthly Ticket Overview"');

  // Verify colors
  assert.match(content, /#2563EB/i, 'In Progress must use blue (#2563EB)');
  assert.match(content, /#64748B/i, 'Total Tickets must use neutral gray (#64748B)');
  assert.match(content, /#16A34A/i, 'Resolved must use green (#16A34A)');

  // Verify legend identifying all three metrics
  assert.match(content, /In Progress/, 'Legend must identify In Progress');
  assert.match(content, /Total Tickets/, 'Legend must identify Total Tickets');
  assert.match(content, /Resolved/, 'Legend must identify Resolved');

  // Verify 3 side-by-side grouped bars (not stacked)
  assert.match(content, /barWidth/, 'Must define side-by-side barWidth for grouped layout');
  assert.match(content, /barGap/, 'Must define barGap between side-by-side grouped bars');

  // Verify tooltip showing actual ticket counts
  assert.match(content, /role="tooltip"/, 'Must provide interactive tooltip for ticket counts');

  // Verify responsive scroll wrapper
  assert.match(content, /overflow-x-auto/, 'Must support horizontal chart scrolling on smaller screens');
});

test('2. Data & Counting Logic: Pure 12-Month Aggregation with Zero Baselines', () => {
  const targetYear = 2026;

  // Test with empty dataset (no tickets)
  const emptyMetrics = computeMonthlyTicketMetrics([], { year: targetYear, role: 'super_admin' });
  assert.equal(emptyMetrics.length, 12, 'Must return exactly 12 monthly groups');

  const expectedMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  expectedMonths.forEach((m, idx) => {
    assert.equal(emptyMetrics[idx].month, m, `Month ${idx} must be ${m}`);
    assert.equal(emptyMetrics[idx].monthIndex, idx, `Month index must be ${idx}`);
    assert.equal(emptyMetrics[idx].total, 0, 'Empty month total must be 0');
    assert.equal(emptyMetrics[idx].inProgress, 0, 'Empty month inProgress must be 0');
    assert.equal(emptyMetrics[idx].resolved, 0, 'Empty month resolved must be 0');
  });

  // Exactly 36 bars across 12 monthly groups (12 months * 3 metrics = 36 values)
  const totalBarCount = emptyMetrics.reduce((acc) => acc + 3, 0);
  assert.equal(totalBarCount, 36, 'Must represent exactly 36 bars across 12 months');
});

test('3. Data & Counting Logic: Status Classification, Non-Double Counting, and Subsets', () => {
  const targetYear = 2026;

  // January (Month 0): 1 New, 1 In Progress, 1 Pending Resolution, 1 Resolved -> Total: 4, InProgress: 1, Resolved: 1
  const sampleTickets = [
    { id: 't1', status: 'New', created_at: `${targetYear}-01-05T10:00:00Z` },
    { id: 't2', status: 'In Progress', created_at: `${targetYear}-01-10T12:00:00Z` },
    { id: 't3', status: 'Pending Resolution', created_at: `${targetYear}-01-15T14:00:00Z` },
    { id: 't4', status: 'Resolved', created_at: `${targetYear}-01-20T16:00:00Z` },

    // March (Month 2): 2 In Progress, 1 Reopened, 1 Pending -> Total: 4, InProgress: 2, Resolved: 0
    { id: 't5', status: 'In Progress', created_at: `${targetYear}-03-02T08:00:00Z` },
    { id: 't6', status: 'In Progress', created_at: `${targetYear}-03-05T09:00:00Z` },
    { id: 't7', status: 'Reopened', created_at: `${targetYear}-03-12T11:00:00Z` },
    { id: 't8', status: 'Pending', created_at: `${targetYear}-03-25T15:00:00Z` },

    // August (Month 7): 3 Resolved -> Total: 3, InProgress: 0, Resolved: 3
    { id: 't9', status: 'Resolved', created_at: `${targetYear}-08-01T10:00:00Z` },
    { id: 't10', status: 'Resolved', created_at: `${targetYear}-08-14T11:00:00Z` },
    { id: 't11', status: 'Resolved', created_at: `${targetYear}-08-28T16:00:00Z` },

    // Different year (2025): Should NOT be counted in 2026
    { id: 't12', status: 'Resolved', created_at: `2025-08-14T11:00:00Z` },
  ];

  const results = computeMonthlyTicketMetrics(sampleTickets, { year: targetYear, role: 'super_admin' });

  // January (Month 0): 1 New, 1 In Progress, 1 Pending Resolution, 1 Resolved -> Total: 4, InProgress: 1, Resolved: 1 (final status)
  assert.equal(results[0].month, 'Jan');
  assert.equal(results[0].total, 4, 'January total must be 4');
  assert.equal(results[0].inProgress, 1, 'January In Progress must be 1');
  assert.equal(results[0].pendingResolution, 1, 'January Pending Resolution must be 1');
  assert.equal(results[0].resolved, 1, 'January Resolved must be 1 (confirmed by End User)');
  assert.ok(results[0].inProgress <= results[0].total, 'In Progress must be subset of Total');
  assert.ok(results[0].resolved <= results[0].total, 'Resolved must be subset of Total');

  // February (index 1): 0 tickets
  assert.equal(results[1].month, 'Feb');
  assert.equal(results[1].total, 0, 'February total must be 0');
  assert.equal(results[1].inProgress, 0, 'February inProgress must be 0');
  assert.equal(results[1].resolved, 0, 'February resolved must be 0');

  // March (index 2)
  assert.equal(results[2].month, 'Mar');
  assert.equal(results[2].total, 4, 'March total must be 4');
  assert.equal(results[2].inProgress, 2, 'March inProgress must be 2');
  assert.equal(results[2].resolved, 0, 'March resolved must be 0');

  // August (index 7)
  assert.equal(results[7].month, 'Aug');
  assert.equal(results[7].total, 3, 'August total must be 3 (excluding 2025 ticket)');
  assert.equal(results[7].inProgress, 0, 'August inProgress must be 0');
  assert.equal(results[7].resolved, 3, 'August resolved must be 3');
});

test('4. Role Scoping: Admin Scoped vs Super Admin System-Wide', () => {
  const targetYear = 2026;
  const companyATickets = [
    {
      id: 'c1',
      status: 'In Progress',
      created_at: `${targetYear}-05-10T10:00:00Z`,
      departments: { id: 10, company_id: 100 },
    },
    {
      id: 'c2',
      status: 'Resolved',
      created_at: `${targetYear}-05-15T12:00:00Z`,
      departments: { id: 10, company_id: 100 },
    },
    {
      id: 'c3',
      status: 'New',
      created_at: `${targetYear}-05-20T14:00:00Z`,
      departments: { id: 20, company_id: 200 }, // Company B
    },
  ];

  // Super Admin: sees all companies (Total: 3 in May)
  const superAdminResults = computeMonthlyTicketMetrics(companyATickets, {
    year: targetYear,
    role: 'super_admin',
  });
  assert.equal(superAdminResults[4].month, 'May');
  assert.equal(superAdminResults[4].total, 3, 'Super Admin must see all tickets across companies');

  // Admin for Company 100: sees only Company 100 tickets (Total: 2 in May)
  const adminResults = computeMonthlyTicketMetrics(companyATickets, {
    year: targetYear,
    role: 'admin',
    companyId: 100,
  });
  assert.equal(adminResults[4].month, 'May');
  assert.equal(adminResults[4].total, 2, 'Admin scoped to company 100 must see only 2 tickets');
  assert.equal(adminResults[4].inProgress, 1);
  assert.equal(adminResults[4].resolved, 1);
});

test('5. Dashboard Integration: Shared Component on Both Dashboards', () => {
  // Verify AdminDashboard.jsx imports and uses MonthlyTicketOverviewChart
  const adminPath = path.join(rootDir, 'src/pages/admin/AdminDashboard.jsx');
  const adminContent = fs.readFileSync(adminPath, 'utf8');
  assert.match(adminContent, /MonthlyTicketOverviewChart/, 'AdminDashboard must import MonthlyTicketOverviewChart');
  assert.match(adminContent, /<MonthlyTicketOverviewChart[\s\S]+?role="admin"/, 'AdminDashboard must render chart with role="admin"');
  assert.match(adminContent, /company_id/, 'AdminDashboard must pass company_id to MonthlyTicketOverviewChart');

  // Verify SuperAdminDashboard.jsx imports and uses MonthlyTicketOverviewChart
  const superAdminPath = path.join(rootDir, 'src/pages/super-admin/SuperAdminDashboard.jsx');
  const superAdminContent = fs.readFileSync(superAdminPath, 'utf8');
  assert.match(superAdminContent, /MonthlyTicketOverviewChart/, 'SuperAdminDashboard must import MonthlyTicketOverviewChart');
  assert.match(superAdminContent, /<MonthlyTicketOverviewChart[\s\S]+?role="super_admin"/, 'SuperAdminDashboard must render chart with role="super_admin"');
});

test('6. Dynamic Ticket Lifecycle & Metric Synchronization', () => {
  const targetYear = 2026;
  let dataset = [];

  // 1. Initial State: Empty dataset -> November is 0/0/0
  let nov = computeMonthlyTicketMetrics(dataset, { year: targetYear, role: 'super_admin' })[10];
  assert.equal(nov.total, 0);
  assert.equal(nov.inProgress, 0);
  assert.equal(nov.resolved, 0);

  // 2. Ticket Created: t1 created in November with status 'New'
  const newTicket = { id: 'tk-1', status: 'New', created_at: `${targetYear}-11-10T14:30:00Z` };
  dataset = [...dataset, newTicket];
  nov = computeMonthlyTicketMetrics(dataset, { year: targetYear, role: 'super_admin' })[10];
  assert.equal(nov.total, 1, 'Creating ticket increases November Total Tickets to 1');
  assert.equal(nov.inProgress, 0);
  assert.equal(nov.resolved, 0);

  // 3. Technician starts work: Status transitions 'New' -> 'In Progress'
  dataset = dataset.map((t) => (t.id === 'tk-1' ? { ...t, status: 'In Progress' } : t));
  nov = computeMonthlyTicketMetrics(dataset, { year: targetYear, role: 'super_admin' })[10];
  assert.equal(nov.total, 1, 'Total remains 1');
  assert.equal(nov.inProgress, 1, 'In Progress updates to 1');
  assert.equal(nov.resolved, 0);

  // 4. Technician marks work completed: Status transitions 'In Progress' -> 'Pending Resolution'
  dataset = dataset.map((t) => (t.id === 'tk-1' ? { ...t, status: 'Pending Resolution' } : t));
  nov = computeMonthlyTicketMetrics(dataset, { year: targetYear, role: 'super_admin' })[10];
  assert.equal(nov.total, 1, 'Total remains 1');
  assert.equal(nov.inProgress, 0, 'In Progress drops to 0');
  assert.equal(nov.pendingResolution, 1, 'Pending Resolution updates to 1');
  assert.equal(nov.resolved, 0, 'Resolved remains 0 until confirmed');

  // 5. End User confirms resolution: Status transitions 'Pending Resolution' -> 'Resolved' (Final)
  dataset = dataset.map((t) => (t.id === 'tk-1' ? { ...t, status: 'Resolved' } : t));
  nov = computeMonthlyTicketMetrics(dataset, { year: targetYear, role: 'super_admin' })[10];
  assert.equal(nov.total, 1, 'Total remains 1');
  assert.equal(nov.inProgress, 0, 'In Progress remains 0');
  assert.equal(nov.pendingResolution, 0, 'Pending Resolution drops to 0');
  assert.equal(nov.resolved, 1, 'Resolved updates to 1 upon End User confirmation');
});

test('7. Realtime Subscription & Auto-Refetch Component Wiring', () => {
  const chartPath = path.join(rootDir, 'src/components/dashboard/MonthlyTicketOverviewChart.jsx');
  const chartContent = fs.readFileSync(chartPath, 'utf8');

  assert.match(chartContent, /subscribeToTicketChanges/, 'Chart must subscribe to Realtime ticket changes');
  assert.match(chartContent, /loadData\(\)/, 'Realtime callback must trigger fresh data fetch');
  assert.match(chartContent, /return\s*\(\)\s*=>\s*unsub\(\)/, 'Chart must safely unsubscribe on unmount');
  assert.match(chartContent, /refreshKey/, 'Chart must support parent refresh triggers');
  assert.match(chartContent, /RotateCcw/, 'Chart must provide manual refresh action');
});

test('8. Dynamic Y-Axis Scaling: Exact Example Specifications', () => {
  // Test all specified examples from requirements:
  // - Highest bar = 5 → Y-axis maximum = 10
  // - Highest bar = 10 → Y-axis maximum = 15
  // - Highest bar = 15 → Y-axis maximum = 25
  // - Highest bar = 20 → Y-axis maximum = 30
  // - Highest bar = 25 → Y-axis maximum = 40
  // - Highest bar = 30 → Y-axis maximum = 45

  const case5 = calculateYAxisScale(5);
  assert.equal(case5.yMax, 10, 'Highest bar = 5 must yield Y-axis maximum = 10');
  assert.deepEqual(case5.yTicks, [0, 5, 10]);

  const case10 = calculateYAxisScale(10);
  assert.equal(case10.yMax, 15, 'Highest bar = 10 must yield Y-axis maximum = 15');
  assert.deepEqual(case10.yTicks, [0, 5, 10, 15]);

  const case15 = calculateYAxisScale(15);
  assert.equal(case15.yMax, 25, 'Highest bar = 15 must yield Y-axis maximum = 25');
  assert.deepEqual(case15.yTicks, [0, 5, 10, 15, 20, 25]);

  const case20 = calculateYAxisScale(20);
  assert.equal(case20.yMax, 30, 'Highest bar = 20 must yield Y-axis maximum = 30');
  assert.deepEqual(case20.yTicks, [0, 5, 10, 15, 20, 25, 30]);

  const case25 = calculateYAxisScale(25);
  assert.equal(case25.yMax, 40, 'Highest bar = 25 must yield Y-axis maximum = 40');
  assert.deepEqual(case25.yTicks, [0, 5, 10, 15, 20, 25, 30, 35, 40]);

  const case30 = calculateYAxisScale(30);
  assert.equal(case30.yMax, 45, 'Highest bar = 30 must yield Y-axis maximum = 45');
  assert.deepEqual(case30.yTicks, [0, 5, 10, 15, 20, 25, 30, 35, 40, 45]);
});

test('9. Y-Axis Ticks & Boundary Invariants', () => {
  // Test across multiple representative values from 1 to 100
  const testValues = [1, 3, 5, 8, 12, 17, 22, 28, 35, 50, 75, 100];

  for (const val of testValues) {
    const scale = calculateYAxisScale(val);

    // 1. Always starts at zero
    assert.equal(scale.yTicks[0], 0, `Ticks for max ${val} must start at 0`);

    // 2. Highest bar never touches top boundary (sufficient headroom)
    assert.ok(val < scale.yMax, `Highest bar (${val}) must be strictly less than yMax (${scale.yMax})`);

    // 3. Last tick equals yMax
    assert.equal(scale.yTicks[scale.yTicks.length - 1], scale.yMax, `Last tick must match yMax for ${val}`);

    // 4. All ticks are integers
    for (const tick of scale.yTicks) {
      assert.ok(Number.isInteger(tick), `Tick ${tick} for max ${val} must be an integer`);
    }

    // 5. Evenly spaced intervals
    const interval = scale.tickInterval;
    for (let i = 1; i < scale.yTicks.length; i++) {
      assert.equal(
        scale.yTicks[i] - scale.yTicks[i - 1],
        interval,
        `Ticks for max ${val} must be evenly spaced by ${interval}`
      );
    }
  }
});

test('10. Empty & Zero Datasets: Sensible Default Without NaN or Infinity', () => {
  const zeroScale = calculateYAxisScale(0);
  assert.equal(zeroScale.yMax, 10, 'Zero max must use sensible default 10');
  assert.deepEqual(zeroScale.yTicks, [0, 5, 10]);

  const nullScale = calculateYAxisScale(null);
  assert.equal(nullScale.yMax, 10, 'Null input must safely fall back to 10');
  assert.ok(!isNaN(nullScale.yMax));

  const undefinedScale = calculateYAxisScale(undefined);
  assert.equal(undefinedScale.yMax, 10, 'Undefined input must safely fall back to 10');

  const nanScale = calculateYAxisScale(NaN);
  assert.equal(nanScale.yMax, 10, 'NaN input must safely fall back to 10');

  const negativeScale = calculateYAxisScale(-5);
  assert.equal(negativeScale.yMax, 10, 'Negative input must safely fall back to 10');
});

test('11. Dynamic Y-Axis Adjustment Across Dataset Growth & Series', () => {
  const targetYear = 2026;

  // Start with 3 tickets in March
  const marchTickets = [
    { id: '1', status: 'In Progress', created_at: `${targetYear}-03-01T10:00:00Z` },
    { id: '2', status: 'In Progress', created_at: `${targetYear}-03-02T10:00:00Z` },
    { id: '3', status: 'New', created_at: `${targetYear}-03-03T10:00:00Z` },
  ];

  let metrics = computeMonthlyTicketMetrics(marchTickets, { year: targetYear, role: 'super_admin' });
  let highestVal = Math.max(...metrics.flatMap((m) => [m.total, m.inProgress, m.resolved]));
  assert.equal(highestVal, 3);
  let scale = calculateYAxisScale(highestVal);
  assert.equal(scale.yMax, 10, 'Highest = 3 yields yMax = 10');

  // Add 7 more tickets to March -> Total becomes 10
  const moreTickets = [
    ...marchTickets,
    ...Array.from({ length: 7 }, (_, i) => ({
      id: `add-${i}`,
      status: 'New',
      created_at: `${targetYear}-03-10T10:00:00Z`,
    })),
  ];

  metrics = computeMonthlyTicketMetrics(moreTickets, { year: targetYear, role: 'super_admin' });
  highestVal = Math.max(...metrics.flatMap((m) => [m.total, m.inProgress, m.resolved]));
  assert.equal(highestVal, 10);
  scale = calculateYAxisScale(highestVal);
  assert.equal(scale.yMax, 15, 'Highest = 10 dynamically scales Y-axis to 15');

  // Add 15 resolved tickets to May -> Resolved becomes 15
  const mayTickets = [
    ...moreTickets,
    ...Array.from({ length: 15 }, (_, i) => ({
      id: `may-${i}`,
      status: 'Resolved',
      created_at: `${targetYear}-05-15T10:00:00Z`,
    })),
  ];

  metrics = computeMonthlyTicketMetrics(mayTickets, { year: targetYear, role: 'super_admin' });
  highestVal = Math.max(...metrics.flatMap((m) => [m.total, m.inProgress, m.resolved]));
  assert.equal(highestVal, 15);
  scale = calculateYAxisScale(highestVal);
  assert.equal(scale.yMax, 25, 'Highest = 15 dynamically scales Y-axis to 25');
});



