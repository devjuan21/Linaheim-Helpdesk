import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fetchUserCreatedTicketActivityLogs } from '../src/services/admin/adminService.js';

const projectRoot = path.resolve(import.meta.dirname, '..');

function readFile(relPath) {
  return fs.readFileSync(path.join(projectRoot, relPath), 'utf8');
}

test('EmployeeDetailDrawer implements accessible slide-over, RBAC guards, and no secret exposure', () => {
  const src = readFile('src/components/employees/EmployeeDetailDrawer.jsx');

  assert.match(src, /role="dialog"/);
  assert.match(src, /aria-modal="true"/);
  assert.match(src, /e\.key === 'Escape'/);
  assert.match(src, /w-full md:w-\[540px\] lg:w-\[600px\]/);
  assert.match(src, /isTargetSuperAdmin/);
  assert.match(src, /viewerProfile\?\.company_id/);
  assert.match(src, /Edit Employee/);
  assert.match(src, /Reset Password/);
  assert.match(src, /Deactivate Account/);
  assert.match(src, /Delete Account/);
  assert.ok(!src.includes('adminGetTemporaryPassword'), 'Drawer must never expose temporary passwords');
});

test('Employees Directory and IT Support Team implement clickable rows and remove redundant Actions column', () => {
  const dirSrc = readFile('src/pages/admin/AdminEmployeesManagement.jsx');
  const itSrc = readFile('src/pages/admin/AdminITSupportManagement.jsx');

  for (const [name, src] of [
    ['AdminEmployeesManagement.jsx', dirSrc],
    ['AdminITSupportManagement.jsx', itSrc],
  ]) {
    assert.ok(src.includes('EmployeeDetailDrawer'), `${name} should render EmployeeDetailDrawer`);
    assert.ok(src.includes("e.key === 'Enter'"), `${name} should support keyboard Enter activation`);
    assert.ok(!src.includes('>Actions</th>'), `${name} should not have an empty Actions column`);
    assert.ok(!src.includes('MoreVertical'), `${name} should not render three-dot menus`);
  }
});

test('fetchUserCreatedTicketActivityLogs enforces RBAC, creator-only filtering, company scoping, and latest-activity sorting', async () => {
  // 1. Unauthorized roles blocked
  for (const badRole of ['end_user', 'it_support', null]) {
    const res = await fetchUserCreatedTicketActivityLogs({
      userId: 'user-1',
      callerRole: badRole,
      client: {},
    });
    assert.equal(res.data.length, 0);
    assert.equal(res.error?.code, 'forbidden');
  }

  // 2. Mock Supabase client verifying eq('requester_id', userId) only
  const recordedFilters = [];
  const sampleTickets = [
    {
      id: 'tkt-old',
      ticket_number: 'TKT-000010',
      subject: 'Printer jam',
      status: 'In Progress',
      priority: 'Medium',
      requester_id: 'user-1',
      assigned_to: 'tech-1',
      created_at: '2026-12-01T08:00:00Z',
      updated_at: '2026-12-01T08:00:00Z',
      ticket_categories: { id: 6, name: 'Printer' },
      departments: { id: 2, name: 'HR', company_id: 1 },
      requester: { id: 'user-1', company_id: 1 },
      assignee: { id: 'tech-1', first_name: 'Jack', last_name: 'Tech', email: 'jack@linaheim.com' },
    },
    {
      id: 'tkt-other-company',
      ticket_number: 'TKT-000011',
      subject: 'Other org ticket',
      status: 'New',
      priority: 'Low',
      requester_id: 'user-1',
      assigned_to: null,
      created_at: '2026-12-02T08:00:00Z',
      updated_at: '2026-12-02T08:00:00Z',
      ticket_categories: { id: 1, name: 'Hardware' },
      departments: { id: 9, name: 'Ops', company_id: 2 },
      requester: { id: 'user-1', company_id: 2 },
      assignee: null,
    },
  ];

  const sampleActivities = [
    {
      id: 'act-1',
      ticket_id: 'tkt-old',
      activity_type: 'status_change',
      description: 'Status changed to In Progress',
      created_at: '2026-12-05T10:30:00Z',
    },
  ];

  const mockClient = {
    from(table) {
      return {
        select() { return this; },
        eq(col, val) {
          recordedFilters.push({ table, col, val });
          return this;
        },
        in() { return this; },
        order() {
          if (table === 'tickets') return Promise.resolve({ data: sampleTickets, error: null });
          return Promise.resolve({ data: sampleActivities, error: null });
        },
      };
    },
  };

  // Admin scoped to company 1 sees only company 1 ticket
  const adminRes = await fetchUserCreatedTicketActivityLogs({
    userId: 'user-1',
    callerRole: 'admin',
    callerCompanyId: 1,
    client: mockClient,
  });
  assert.equal(adminRes.error, null);
  assert.equal(adminRes.data.length, 1);
  assert.equal(adminRes.data[0].ticket_number, 'TKT-000010');
  assert.equal(adminRes.data[0].categoryName, 'Printer');
  assert.equal(adminRes.data[0].assigneeName, 'Jack Tech');
  assert.equal(adminRes.data[0].latestActivityAt, '2026-12-05T10:30:00Z');
  assert.ok(
    recordedFilters.some((f) => f.table === 'tickets' && f.col === 'requester_id' && f.val === 'user-1'),
    'Must query tickets strictly by requester_id'
  );

  // Super Admin sees all companies sorted newest activity first
  const saRes = await fetchUserCreatedTicketActivityLogs({
    userId: 'user-1',
    callerRole: 'super_admin',
    client: mockClient,
  });
  assert.equal(saRes.error, null);
  assert.equal(saRes.data.length, 2);
  assert.equal(saRes.data[0].id, 'tkt-old', 'Newest activity timestamp must appear first');
});

test('EmployeeDetailDrawer integrates Activity Logs tab and clickable TicketDetailDrawer', () => {
  const src = readFile('src/components/employees/EmployeeDetailDrawer.jsx');
  assert.match(src, /Activity Logs/);
  assert.match(src, /fetchUserCreatedTicketActivityLogs/);
  assert.match(src, /<TicketDetailDrawer/);
  assert.match(src, /setSelectedTicketId\(t\.id\)/);
  assert.match(src, /No tickets created yet/);
  assert.match(src, /size="xs"/);
  assert.match(src, /variant="dangerOutline"/);

  const btnSrc = readFile('src/components/ui/Button.jsx');
  assert.match(btnSrc, /xs:\s*'[^']*min-h-\[28px\]/);
  assert.match(btnSrc, /dangerOutline:/);
});
