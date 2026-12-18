import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve('.');

test('ITSupportLayout uses wide balanced container (max-w-[1600px]) instead of narrow max-w-7xl', () => {
  const layoutSrc = fs.readFileSync(
    path.join(rootDir, 'src/layouts/ITSupportLayout.jsx'),
    'utf8'
  );
  assert.ok(!layoutSrc.includes('max-w-7xl'));
  assert.ok(layoutSrc.includes('max-w-[1600px]'));
});

test('ITSupportTickets Assigned Work Queue includes compact header, single-row filter toolbar, 10-column table, and mobile cards', () => {
  const src = fs.readFileSync(
    path.join(rootDir, 'src/pages/it-support/ITSupportTickets.jsx'),
    'utf8'
  );

  // Header & Card noPadding
  assert.ok(src.includes('Assigned Work Queue'));
  assert.ok(src.includes('<Card noPadding'));

  // Filter controls
  assert.ok(src.includes('aria-label="Search assigned tickets"'));
  assert.ok(src.includes('aria-label="Filter by status"'));
  assert.ok(src.includes('aria-label="Filter by priority"'));
  assert.ok(src.includes('aria-label="Filter by category"'));
  assert.ok(src.includes('aria-label="Sort tickets"'));
  assert.ok(src.includes('Refresh'));

  // 10 Table Columns & no-wrap protections
  for (const col of [
    'Ticket Number',
    'Ticket Type / Level',
    'Requester',
    'Department',
    'Category',
    'Priority',
    'Status',
    'Submitted',
    'Last Updated',
    'Action',
  ]) {
    assert.ok(src.includes(col), `Missing column: ${col}`);
  }
  assert.ok(src.includes('setSelectedTicketId(t.id)'));
  assert.ok(src.includes('TicketDetailDrawer'));
  assert.ok(src.includes('md:hidden'));
  assert.ok(src.includes('fetchTechnicianTickets'));
});
