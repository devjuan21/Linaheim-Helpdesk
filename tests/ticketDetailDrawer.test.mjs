import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const projectRoot = path.resolve(import.meta.dirname, '..');

function readFile(relPath) {
  return fs.readFileSync(path.join(projectRoot, relPath), 'utf8');
}

test('TicketDetailDrawer implements accessible slide-over, RBAC boundaries, and workflow actions', () => {
  const src = readFile('src/components/tickets/TicketDetailDrawer.jsx');

  // Dialog semantics, focus management, Escape close, responsive widths
  assert.match(src, /role="dialog"/);
  assert.match(src, /aria-modal="true"/);
  assert.match(src, /e\.key === 'Escape'/);
  assert.match(src, /previousFocusRef\.current/);
  assert.match(src, /w-full md:w-\[580px\] lg:w-\[660px\]/);

  // Role-based fetching & isolation
  assert.match(src, /fetchEndUserTicketById/);
  assert.match(src, /fetchTechnicianTicketWorkspace/);
  assert.match(src, /profile\?\.company_id/);
  assert.match(src, /!m\.is_internal/);

  // Realtime updates, loading skeleton, error/unauthorized state
  assert.match(src, /subscribeToTicketStream|subscribeToTicketChanges/);
  assert.match(src, /DrawerSkeleton/);
  assert.match(src, /Access Restricted/);

  // Attachments & role-specific actions
  assert.match(src, /TicketAttachmentsSection/);
  assert.match(src, /PasswordResetProcessModal/);
  assert.match(src, /Accept Assignment/);
  assert.match(src, /Submit Resolution/);
  assert.match(src, /Confirm Resolved/);
  assert.match(src, /Reject \/ Reopen/);
});

test('All 7 ticket-list pages open TicketDetailDrawer on row click without route navigation', () => {
  const pages = [
    'src/pages/admin/AdminTicketManagement.jsx',
    'src/pages/admin/AdminDashboard.jsx',
    'src/pages/super-admin/SuperAdminDashboard.jsx',
    'src/pages/it-support/ITSupportTickets.jsx',
    'src/pages/it-support/ITSupportDashboard.jsx',
    'src/pages/end-user/MyTickets.jsx',
    'src/pages/end-user/Dashboard.jsx',
  ];

  for (const pagePath of pages) {
    const src = readFile(pagePath);
    assert.ok(src.includes('TicketDetailDrawer'), `${pagePath} should render TicketDetailDrawer`);
    assert.ok(src.includes('setSelectedTicketId('), `${pagePath} should set selectedTicketId on click`);
    assert.ok(!src.includes('useNavigate'), `${pagePath} should not import useNavigate for row clicks`);
    assert.ok(src.includes("e.key === 'Enter'"), `${pagePath} should support Enter keyboard activation`);
  }
});
