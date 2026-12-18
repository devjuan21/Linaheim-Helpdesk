import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('.');

test('EndUserLayout removes narrow max-w-7xl constraint for full-width workspace', () => {
  const layoutSrc = fs.readFileSync(
    path.join(root, 'src/components/layout/EndUserLayout.jsx'),
    'utf8'
  );
  assert.ok(!layoutSrc.includes('max-w-7xl'), 'EndUserLayout should not constrain main width to max-w-7xl');
  assert.ok(layoutSrc.includes('w-full'), 'EndUserLayout main should span w-full');
});

test('End User Dashboard includes header CTA, 5-col metric cards, Recent Tickets table, and secondary status/activity panels', () => {
  const dashSrc = fs.readFileSync(
    path.join(root, 'src/pages/end-user/Dashboard.jsx'),
    'utf8'
  );

  // Header + primary Create New Ticket CTA
  assert.ok(dashSrc.includes('Create New Ticket'));
  assert.ok(dashSrc.includes('to="/create-ticket"'));

  // 5-column metric cards without xl:grid-cols-6 or fixed h-[118px]
  assert.ok(dashSrc.includes('lg:grid-cols-5'));
  assert.ok(!dashSrc.includes('xl:grid-cols-6'));
  assert.ok(!dashSrc.includes('h-[118px]'));

  // Recent Tickets structured table + View All Tickets
  assert.ok(dashSrc.includes('View All Tickets'));
  assert.ok(dashSrc.includes('Ticket #'));
  assert.ok(dashSrc.includes('Ticket Type'));
  assert.ok(dashSrc.includes('Category'));
  assert.ok(dashSrc.includes('Status'));
  assert.ok(dashSrc.includes('Last Updated'));
  assert.ok(dashSrc.includes('StatusBadge'));

  // Two-column secondary section
  assert.ok(dashSrc.includes('My Ticket Status'));
  assert.ok(dashSrc.includes('Recent Ticket Activity'));
  assert.ok(dashSrc.includes('No recent ticket activity recorded.'));

  // Preserved confirmation/reopen workflows
  assert.ok(dashSrc.includes('Confirm Resolved'));
  assert.ok(dashSrc.includes('setIsReopenModalOpen'));
});

test('MyTickets supports ?status= query filtering for dashboard metric card links', () => {
  const myTicketsSrc = fs.readFileSync(
    path.join(root, 'src/pages/end-user/MyTickets.jsx'),
    'utf8'
  );
  assert.ok(myTicketsSrc.includes('useSearchParams'));
  assert.ok(myTicketsSrc.includes("searchParams.get('status')"));
});
