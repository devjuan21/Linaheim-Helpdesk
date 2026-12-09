import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { easeOutCubic } from '../src/hooks/useCountUp.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function readSrc(relPath) {
  const fullPath = path.join(rootDir, relPath);
  assert.ok(fs.existsSync(fullPath), `${relPath} must exist`);
  return fs.readFileSync(fullPath, 'utf8');
}

test('1. easeOutCubic easing function produces smooth decelerating curve from 0 to 1', () => {
  assert.equal(easeOutCubic(0), 0);
  assert.equal(easeOutCubic(1), 1);
  assert.equal(easeOutCubic(-0.5), 0);
  assert.equal(easeOutCubic(1.5), 1);

  const mid = easeOutCubic(0.5);
  assert.ok(mid > 0.5 && mid < 1, `Expected easeOutCubic(0.5) > 0.5 and < 1, got ${mid}`);
  assert.ok(easeOutCubic(0.25) < mid && mid < easeOutCubic(0.75), 'Curve must be strictly increasing');
});

test('2. useCountUp hook & AnimatedNumber component support reduced motion, RAF cleanup, and tabular-nums', () => {
  const hookSrc = readSrc('src/hooks/useCountUp.js');
  assert.match(hookSrc, /prefers-reduced-motion:\s*reduce/, 'Hook must respect prefers-reduced-motion');
  assert.match(hookSrc, /requestAnimationFrame/, 'Hook must use requestAnimationFrame');
  assert.match(hookSrc, /cancelAnimationFrame/, 'Hook must cancel animation frame on cleanup');
  assert.match(hookSrc, /export function useCountUp/, 'Must export useCountUp');
  assert.match(hookSrc, /export function useEntranceProgress/, 'Must export useEntranceProgress');

  const compSrc = readSrc('src/components/ui/AnimatedNumber.jsx');
  assert.match(compSrc, /useCountUp/, 'AnimatedNumber must use useCountUp');
  assert.match(compSrc, /tabular-nums/, 'AnimatedNumber must apply tabular-nums to prevent layout shift');
  assert.match(compSrc, /maxDisplay/, 'AnimatedNumber must support maxDisplay (e.g. 99+)');
});

test('3. All 4 role dashboards and Reports KPIs animate numerical metric cards', () => {
  const dashboardFiles = [
    'src/pages/super-admin/SuperAdminDashboard.jsx',
    'src/pages/admin/AdminDashboard.jsx',
    'src/pages/it-support/ITSupportDashboard.jsx',
    'src/pages/end-user/Dashboard.jsx',
    'src/pages/admin/AdminReportsAnalytics.jsx',
    'src/components/dashboard/ReturnedTicketAnalyticsCard.jsx',
  ];

  for (const relPath of dashboardFiles) {
    const src = readSrc(relPath);
    assert.match(src, /<AnimatedNumber\b/, `${relPath} must render <AnimatedNumber> for KPIs/cards`);
  }
});

test('4. Tab counters, ticket counts, and notification badges use AnimatedNumber', () => {
  const uiFiles = [
    'src/components/notifications/NotificationDropdown.jsx',
    'src/pages/end-user/MyTickets.jsx',
    'src/pages/it-support/ITSupportTickets.jsx',
    'src/pages/admin/AdminTicketManagement.jsx',
    'src/pages/end-user/Notifications.jsx',
    'src/pages/it-support/ITSupportNotifications.jsx',
    'src/components/tickets/TicketDetailDrawer.jsx',
  ];

  for (const relPath of uiFiles) {
    const src = readSrc(relPath);
    assert.match(src, /<AnimatedNumber\b/, `${relPath} must render <AnimatedNumber> for counters/badges`);
  }

  // Verify tab-switch replay triggers exist on tabbed views
  assert.match(readSrc('src/pages/end-user/Notifications.jsx'), /triggerKey=\{filter\}/);
  assert.match(readSrc('src/pages/it-support/ITSupportNotifications.jsx'), /triggerKey=\{filter\}/);
  assert.match(readSrc('src/components/tickets/TicketDetailDrawer.jsx'), /triggerKey=\{activeFeedTab\}/);
  assert.match(readSrc('src/pages/admin/AdminTicketManagement.jsx'), /triggerKey=\{selectedStatus\}/);
});

test('5. All 8 dashboard charts & analytics components animate bars, slices, or trend lines', () => {
  const chartFiles = [
    'src/components/dashboard/TicketPriorityBarChart.jsx',
    'src/components/dashboard/DepartmentComparisonBarChart.jsx',
    'src/components/dashboard/ITSupportWorkloadChart.jsx',
    'src/components/dashboard/MonthlyTicketOverviewChart.jsx',
    'src/components/dashboard/TicketStatusDonutChart.jsx',
    'src/components/dashboard/CategoryDistributionPieChart.jsx',
    'src/components/dashboard/MonthlyTicketTrendsLineChart.jsx',
    'src/components/dashboard/ReturnedTicketAnalyticsCard.jsx',
  ];

  for (const relPath of chartFiles) {
    const src = readSrc(relPath);
    assert.match(src, /useEntranceProgress/, `${relPath} must use useEntranceProgress for chart entrance`);
  }
});
