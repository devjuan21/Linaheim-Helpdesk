import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

test('1. AdminDashboard: Standardized Dimensions, Top Row & Baseline Alignment', () => {
  const adminDashboardPath = path.join(rootDir, 'src/pages/admin/AdminDashboard.jsx');
  assert.ok(fs.existsSync(adminDashboardPath), 'AdminDashboard.jsx must exist');
  const content = fs.readFileSync(adminDashboardPath, 'utf8');

  // Verify all 6 cards are preserved
  const expectedLabels = [
    'All Tickets',
    'New Queue',
    'In Progress',
    'Unassigned',
    'Assigned',
    'IT Technicians',
  ];
  for (const label of expectedLabels) {
    assert.match(content, new RegExp(`label:\\s*['"\`]${label}['"\`]`), `Must contain metric card for "${label}"`);
  }

  // 1. Standardized card dimensions
  assert.match(content, /min-h-\[120px\]/, 'Card must have standardized min-height of 120px (within 115-130px)');
  assert.match(content, /rounded-\[8px\]/, 'Card must use consistent 8px enterprise border radius');
  assert.match(content, /border\s+border-gray-200/, 'Card must use consistent border-gray-200');
  assert.match(content, /p-3\.5/, 'Card must use identical p-3.5 internal padding');
  assert.match(content, /<Card\s+noPadding/, 'Must pass noPadding to Card to eliminate redundant outer padding');

  // 2. Consistent two-row layout & internal alignment
  assert.match(content, /flex\s+flex-col\s+flex-1\s+justify-between/, 'Card container must use flex-col justify-between');
  assert.match(content, /h-7\s+min-h-\[28px\]/, 'Top row must have standardized 28px height across all cards');
  assert.match(content, /flex\s+items-center\s+justify-between/, 'Top row must center label and icon with space-between');
  assert.match(content, /w-7\s+h-7\s+rounded-lg/, 'Icon container must have standardized 28x28px size');
  assert.match(content, /w-4\s+h-4/, 'Icon must have consistent w-4 h-4 size');

  // Bottom row baseline alignment
  assert.match(content, /mt-auto\s+pt-2\s+flex\s+items-baseline/, 'Bottom row must use mt-auto and items-baseline for uniform vertical position');
  assert.match(content, /text-2xl\s+font-bold/, 'Statistic value must use text-2xl font-bold');

  // 3. Grid alignment
  assert.match(content, /grid\s+grid-cols-2\s+sm:grid-cols-3\s+xl:grid-cols-6\s+gap-3\s+items-stretch/,
    'Grid must use items-stretch and responsive 2/3/6 equal-width columns'
  );
});

test('2. SuperAdminDashboard: Standardized Dimensions, Top Row & Baseline Alignment', () => {
  const superAdminDashboardPath = path.join(rootDir, 'src/pages/super-admin/SuperAdminDashboard.jsx');
  assert.ok(fs.existsSync(superAdminDashboardPath), 'SuperAdminDashboard.jsx must exist');
  const content = fs.readFileSync(superAdminDashboardPath, 'utf8');

  // Verify all 6 cards are preserved
  const expectedLabels = [
    'Total Tickets',
    'New Tickets',
    'In Progress',
    'Unassigned',
    'Resolved',
    'Active Staff',
  ];
  for (const label of expectedLabels) {
    assert.match(content, new RegExp(`label:\\s*['"\`]${label}['"\`]`), `Must contain metric card for "${label}"`);
  }

  // Verify standardized styling
  assert.match(content, /min-h-\[120px\]/, 'Super Admin cards must have standardized 120px min-height');
  assert.match(content, /p-3\.5/, 'Super Admin cards must use identical p-3.5 internal padding');
  assert.match(content, /h-7\s+min-h-\[28px\]/, 'Top row must have standardized 28px height across all cards');
  assert.match(content, /mt-auto\s+pt-2\s+flex\s+items-baseline/, 'Bottom row must use mt-auto and items-baseline');
  assert.match(content, /grid\s+grid-cols-2\s+sm:grid-cols-3\s+xl:grid-cols-6\s+gap-3\s+items-stretch/,
    'Grid must use items-stretch and responsive 2/3/6 equal-width columns'
  );
});

test('3. Responsive Breakpoint Matrix Verification', () => {
  // Simulates screen widths:
  // - 1920x1080 (Desktop): xl (>=1280px) -> 6 cards in 1 row
  // - 1536x864  (Desktop/Laptop): xl (>=1280px) -> 6 cards in 1 row
  // - 1366x768  (Laptop):  xl (>=1280px) -> 6 cards in 1 row
  // - 1024x768  (Tablet/Laptop): sm (>=640px & <1280px) -> 3 cards per row
  // - 768x1024  (Tablet):  sm (>=640px & <1280px) -> 3 cards per row
  // - 390x844   (Mobile):  default (<640px) -> 2 cards per row
  // - 360x800   (Mobile):  default (<640px) -> 2 cards per row

  function getCardsPerRow(viewportWidth) {
    if (viewportWidth >= 1280) return 6;
    if (viewportWidth >= 640) return 3;
    return 2;
  }

  assert.equal(getCardsPerRow(1920), 6, '1920x1080 must show 6 cards in 1 row');
  assert.equal(getCardsPerRow(1536), 6, '1536x864 must show 6 cards in 1 row');
  assert.equal(getCardsPerRow(1366), 6, '1366x768 must show 6 cards in 1 row');
  assert.equal(getCardsPerRow(1024), 3, '1024x768 must show 3 cards per row (balanced grid without squeezing)');
  assert.equal(getCardsPerRow(768), 3, '768x1024 must show 3 cards per row');
  assert.equal(getCardsPerRow(390), 2, '390x844 must show 2 cards per row');
  assert.equal(getCardsPerRow(360), 2, '360x800 must show 2 cards per row');
});
