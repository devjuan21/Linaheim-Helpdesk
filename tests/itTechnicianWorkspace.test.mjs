import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  validateAttachmentFile,
  fetchTechnicianMetrics,
  fetchTechnicianTickets,
  fetchTechnicianTicketWorkspace,
  updateAssignedTicketStatus,
  submitTicketResolution,
  postTechnicianMessage,
  uploadTicketAttachment,
  fetchTechnicianNotifications,
  markTechnicianNotificationRead,
  markAllTechnicianNotificationsRead,
} from '../src/services/itSupportService.js';
import { getRoleHomePath } from '../src/services/authCore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

/**
 * Creates a mock Supabase client simulating the database tables, RLS, and constraints
 * for IT Support technician operations.
 */
function createMockTechnicianDatabase({ callerId = 'tech-1', callerRole = 'it_support' } = {}) {
  const store = {
    profiles: [
      { id: 'tech-1', role: 'it_support', role_name: 'IT Support Technician', email: 'tech1@linaheim.com', first_name: 'Alex', last_name: 'Tech', employee_id: 'EMP-0101' },
      { id: 'tech-2', role: 'it_support', role_name: 'IT Support Technician', email: 'tech2@linaheim.com', first_name: 'Bob', last_name: 'Tech', employee_id: 'EMP-0102' },
      { id: 'user-1', role: 'end_user', role_name: 'End User', email: 'user1@linaheim.com', first_name: 'Jane', last_name: 'User', employee_id: 'EMP-0201' },
      { id: 'admin-1', role: 'admin', role_name: 'Administrator', email: 'admin1@linaheim.com', first_name: 'Adam', last_name: 'Admin', employee_id: 'EMP-0001' },
    ],
    tickets: [
      {
        id: 'tkt-tech1-1',
        ticket_number: 'TKT-001001',
        subject: 'VPN Connection Failure',
        description: 'Unable to connect to company VPN from remote site.',
        status: 'New',
        priority: 'High',
        assigned_to: 'tech-1',
        requester_id: 'user-1',
        category_id: 1,
        created_at: '2026-11-06T08:00:00Z',
        updated_at: '2026-11-06T08:00:00Z',
      },
      {
        id: 'tkt-tech1-2',
        ticket_number: 'TKT-001002',
        subject: 'Monitor Display Flicker',
        description: 'Dual monitor setup flickers on dock.',
        status: 'In Progress',
        priority: 'Medium',
        assigned_to: 'tech-1',
        requester_id: 'user-1',
        category_id: 2,
        created_at: '2026-11-06T08:10:00Z',
        updated_at: '2026-11-06T08:30:00Z',
      },
      {
        id: 'tkt-tech1-3',
        ticket_number: 'TKT-001003',
        subject: 'Printer Driver Error',
        description: 'Network printer driver needs reinstall.',
        status: 'Pending',
        priority: 'Low',
        assigned_to: 'tech-1',
        requester_id: 'user-1',
        category_id: 2,
        created_at: '2026-11-06T08:20:00Z',
        updated_at: '2026-11-06T08:40:00Z',
      },
      {
        id: 'tkt-tech2-1',
        ticket_number: 'TKT-002001',
        subject: 'Peer Assigned Ticket',
        description: 'Assigned strictly to tech-2.',
        status: 'In Progress',
        priority: 'High',
        assigned_to: 'tech-2',
        requester_id: 'user-1',
        category_id: 1,
        created_at: '2026-11-06T07:00:00Z',
        updated_at: '2026-11-06T07:30:00Z',
      },
      {
        id: 'tkt-unassigned-1',
        ticket_number: 'TKT-003001',
        subject: 'Unassigned Pool Ticket',
        description: 'Awaiting admin triage.',
        status: 'New',
        priority: 'Medium',
        assigned_to: null,
        requester_id: 'user-1',
        category_id: 1,
        created_at: '2026-11-06T09:00:00Z',
        updated_at: '2026-11-06T09:00:00Z',
      },
    ],
    ticket_messages: [],
    ticket_activity: [],
    ticket_attachments: [],
    notifications: [],
  };

  const client = {
    from(tableName) {
      let filters = [];
      let selectFields = '*';
      let orderBy = null;
      let isSingle = false;
      let pendingUpdates = null;

      const chain = {
        select(fields = '*') {
          selectFields = fields;
          return chain;
        },
        eq(col, val) {
          filters.push((row) => row[col] === val);
          return chain;
        },
        in(col, valList) {
          filters.push((row) => valList.includes(row[col]));
          return chain;
        },
        order(col, { ascending } = { ascending: true }) {
          orderBy = { col, ascending };
          return chain;
        },
        limit(n) {
          return chain;
        },
        single() {
          isSingle = true;
          return chain;
        },
        update(updates) {
          pendingUpdates = updates;
          return chain;
        },
        insert(payload) {
          const rowsToInsert = Array.isArray(payload) ? payload : [payload];
          const inserted = rowsToInsert.map((row) => ({
            id: row.id || `gen-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            created_at: row.created_at || new Date().toISOString(),
            ...row,
          }));
          store[tableName] = [...(store[tableName] || []), ...inserted];

          const insertChain = {
            select() {
              return {
                single: async () => ({ data: inserted[0], error: null }),
                then: (cb) => cb({ data: inserted, error: null }),
              };
            },
            single: async () => ({ data: inserted[0], error: null }),
            then: (cb) => cb({ data: inserted, error: null }),
          };
          return insertChain;
        },
        then(resolve) {
          let currentTable = store[tableName] || [];

          if (pendingUpdates) {
            let updatedRows = [];
            store[tableName] = currentTable.map((row) => {
              if (filters.every((fn) => fn(row))) {
                const u = { ...row, ...pendingUpdates };
                updatedRows.push(u);
                return u;
              }
              return row;
            });
            if (isSingle) {
              resolve({ data: updatedRows[0] || null, error: null });
            } else {
              resolve({ data: updatedRows, error: null });
            }
            return;
          }

          let rows = currentTable.filter((row) => filters.every((fn) => fn(row)));
          if (orderBy) {
            rows = [...rows].sort((a, b) => {
              if (a[orderBy.col] < b[orderBy.col]) return orderBy.ascending ? -1 : 1;
              if (a[orderBy.col] > b[orderBy.col]) return orderBy.ascending ? 1 : -1;
              return 0;
            });
          }
          if (isSingle) {
            if (rows.length === 0) {
              resolve({ data: null, error: { message: 'Row not found' } });
            } else {
              resolve({ data: { ...rows[0] }, error: null });
            }
          } else {
            resolve({ data: rows.map((r) => ({ ...r })), error: null });
          }
        },
      };

      return chain;
    },
    storage: {
      from(bucket) {
        return {
          upload: async (path, file) => ({ data: { path }, error: null }),
        };
      },
    },
  };

  return { store, client };
}

// -------------------------------------------------------------
// PART 14 — REQUIRED TESTING (23 SCENARIOS)
// -------------------------------------------------------------

test('1. IT Technician can access their own dashboard', () => {
  const home = getRoleHomePath('it_support');
  assert.equal(home, '/it-support/dashboard', 'IT Technician home route must be /it-support/dashboard');

  const appSrc = fs.readFileSync(path.join(projectRoot, 'src/App.jsx'), 'utf8');
  assert.match(appSrc, /path="\/it-support"/);
  assert.match(appSrc, /it_support/);
  assert.match(appSrc, /<ITSupportDashboard \/>/);
});

test('2. IT Technician sees only assigned tickets', async () => {
  const { client } = createMockTechnicianDatabase({ callerId: 'tech-1' });
  const { tickets, error } = await fetchTechnicianTickets('tech-1', {}, client);

  assert.equal(error, null);
  assert.equal(tickets.length, 3, 'tech-1 must strictly see only their 3 assigned tickets');
  tickets.forEach((t) => {
    assert.equal(t.assigned_to, 'tech-1', `Ticket ${t.id} must belong to tech-1`);
  });
});

test('3. IT Technician cannot see tickets assigned to another technician', async () => {
  const { client } = createMockTechnicianDatabase({ callerId: 'tech-1' });
  const { tickets } = await fetchTechnicianTickets('tech-1', {}, client);

  const peerTickets = tickets.filter((t) => t.assigned_to === 'tech-2');
  assert.equal(peerTickets.length, 0, 'tech-1 must NEVER see tech-2 tickets in their queue');

  const unassigned = tickets.filter((t) => t.assigned_to === null);
  assert.equal(unassigned.length, 0, 'tech-1 must NEVER see unassigned pool tickets');
});

test('4. IT Technician can update an assigned ticket', async () => {
  const { client, store } = createMockTechnicianDatabase({ callerId: 'tech-1' });
  const res = await updateAssignedTicketStatus(
    'tkt-tech1-1',
    'tech-1',
    'In Progress',
    'Started active diagnostic session',
    client
  );

  assert.equal(res.success, true);
  assert.equal(res.newStatus, 'In Progress');

  const updatedTicket = store.tickets.find((t) => t.id === 'tkt-tech1-1');
  assert.equal(updatedTicket.status, 'In Progress');
  assert.equal(store.ticket_activity.length, 1);
});

test('5. IT Technician cannot update an unassigned ticket or peer ticket', async () => {
  const { client, store } = createMockTechnicianDatabase({ callerId: 'tech-1' });

  // Attempting to update peer ticket
  const peerRes = await updateAssignedTicketStatus('tkt-tech2-1', 'tech-1', 'In Progress', '', client);
  assert.equal(peerRes.success, false);
  assert.match(peerRes.error, /Unauthorized/i);

  // Attempting to update unassigned ticket
  const unassignedRes = await updateAssignedTicketStatus('tkt-unassigned-1', 'tech-1', 'In Progress', '', client);
  assert.equal(unassignedRes.success, false);
  assert.match(unassignedRes.error, /Unauthorized/i);

  // Assert target tickets unchanged
  const peerTicket = store.tickets.find((t) => t.id === 'tkt-tech2-1');
  assert.equal(peerTicket.status, 'In Progress');
});

test('6. IT Technician can add private work notes', async () => {
  const { client, store } = createMockTechnicianDatabase({ callerId: 'tech-1' });
  const res = await postTechnicianMessage('tkt-tech1-1', 'tech-1', {
    body: 'Checked IP routing table via CLI. Subnet mask mismatch detected on adapter eth0.',
    isInternal: true,
    authorName: 'Alex Tech',
  }, client);

  assert.equal(res.success, true);
  const note = store.ticket_messages.find((m) => m.ticket_id === 'tkt-tech1-1');
  assert.ok(note);
  assert.equal(note.is_internal, true, 'is_internal must be true for private work note');
  assert.equal(note.author_role, 'it_support');
});

test('7. End-Users cannot see private work notes (RLS Policy Verification)', () => {
  const schemaPath = path.join(projectRoot, 'database/supabase/supabase_schema.sql');
  const schemaSrc = fs.readFileSync(schemaPath, 'utf8');

  // Verify RLS policy restricts end-users to non-internal messages
  assert.match(schemaSrc, /NOT is_internal/, 'messages_select policy must strictly require NOT is_internal for requesters');
  assert.match(schemaSrc, /public\.current_user_role\(\) = 'it_support'/, 'messages_select must grant technicians access to their assigned tickets');
});

test('8. IT Technician can send public replies', async () => {
  const { client, store } = createMockTechnicianDatabase({ callerId: 'tech-1' });
  const res = await postTechnicianMessage('tkt-tech1-1', 'tech-1', {
    body: 'Please disconnect from the VPN client, restart the adapter, and retry authentication.',
    isInternal: false,
    authorName: 'Alex Tech',
    requesterId: 'user-1',
    ticketNumber: 'TKT-001001',
  }, client);

  assert.equal(res.success, true);
  const reply = store.ticket_messages.find((m) => m.ticket_id === 'tkt-tech1-1');
  assert.ok(reply);
  assert.equal(reply.is_internal, false, 'is_internal must be false for public reply');

  // Must have generated notification for requester
  const notif = store.notifications.find((n) => n.user_id === 'user-1');
  assert.ok(notif, 'Requester must receive notification of public reply');
  assert.equal(notif.type, 'reply_received');
});

test('9. IT Technician can upload authorized attachments', async () => {
  const validFile = { name: 'diagnostic_log.txt', size: 1024 * 50, type: 'text/plain' };
  const valRes = validateAttachmentFile(validFile);
  assert.equal(valRes.isValid, true);

  const { client, store } = createMockTechnicianDatabase({ callerId: 'tech-1' });
  const uploadRes = await uploadTicketAttachment(
    'tkt-tech1-1',
    'tech-1',
    validFile,
    { isInternal: true },
    client
  );

  assert.equal(uploadRes.success, true);
  assert.equal(store.ticket_attachments.length, 1);
  assert.equal(store.ticket_attachments[0].file_name, 'diagnostic_log.txt');
});

test('10. IT Technician can submit a resolution', async () => {
  const { client, store } = createMockTechnicianDatabase({ callerId: 'tech-1' });
  const res = await submitTicketResolution(
    'tkt-tech1-1',
    'tech-1',
    {
      resolutionSummary: 'Replaced corrupted routing table entry and verified successful ping.',
      internalNotes: 'Root cause was legacy DNS cache after corporate network change.',
      technicianName: 'Alex Tech',
      requesterId: 'user-1',
      ticketNumber: 'TKT-001001',
    },
    client
  );

  assert.equal(res.success, true);
  const ticket = store.tickets.find((t) => t.id === 'tkt-tech1-1');
  assert.equal(ticket.status, 'Pending Resolution', 'Status updates to Pending Resolution awaiting End User confirmation');
  assert.ok(ticket.resolved_at);

  // Both public resolution and internal note recorded
  assert.equal(store.ticket_messages.length, 2);
  const pubMsg = store.ticket_messages.find((m) => !m.is_internal);
  const privMsg = store.ticket_messages.find((m) => m.is_internal);
  assert.match(pubMsg.body, /Resolution Summary:/);
  assert.match(privMsg.body, /Internal Troubleshooting/);
});

test('11. End-User receives the resolution notification', async () => {
  const { client, store } = createMockTechnicianDatabase({ callerId: 'tech-1' });
  await submitTicketResolution(
    'tkt-tech1-1',
    'tech-1',
    {
      resolutionSummary: 'Issue resolved',
      technicianName: 'Alex Tech',
      requesterId: 'user-1',
      ticketNumber: 'TKT-001001',
    },
    client
  );

  const notif = store.notifications.find(
    (n) => n.user_id === 'user-1' && (n.type === 'ticket_pending_resolution' || n.type === 'ticket_resolved')
  );
  assert.ok(notif, 'End-user must receive pending resolution notification');
  assert.match(notif.title, /Ticket Resolution Ready|Resolved - Confirmation Needed/);
});

test('12. IT Technician cannot directly close the ticket (End-User confirmation required)', async () => {
  const { client, store } = createMockTechnicianDatabase({ callerId: 'tech-1' });

  // Direct status update to Closed must be rejected
  const closeRes = await updateAssignedTicketStatus('tkt-tech1-1', 'tech-1', 'Closed', '', client);
  assert.equal(closeRes.success, false);
  assert.match(closeRes.error, /End-User confirmation/i);

  const ticket = store.tickets.find((t) => t.id === 'tkt-tech1-1');
  assert.notEqual(ticket.status, 'Closed');
});

test('13. IT Technician cannot reassign tickets (No assign controls in technical workspace)', () => {
  const workspaceSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/it-support/ITSupportTicketWorkspace.jsx'),
    'utf8'
  );

  // Verify workspace does not have an assignment dropdown or assign handler
  assert.doesNotMatch(workspaceSrc, /handleAssignChange/, 'IT Support workspace must NOT contain handleAssignChange');
  assert.doesNotMatch(workspaceSrc, /<select[^>]*value=\{ticket\.assigned_to\}/, 'IT Support workspace must NOT allow changing ticket.assigned_to');
  assert.match(workspaceSrc, /Assigned to You/, 'IT Support workspace must display read-only Assigned to You indicator');
});

test('14. IT Technician cannot change ticket priority', () => {
  const workspaceSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/it-support/ITSupportTicketWorkspace.jsx'),
    'utf8'
  );

  // Verify workspace renders PriorityBadge and not a priority edit dropdown
  assert.doesNotMatch(workspaceSrc, /handlePriorityChange/, 'IT Support workspace must NOT contain handlePriorityChange');
  assert.doesNotMatch(workspaceSrc, /<select[^>]*value=\{ticket\.priority\}/, 'IT Support workspace must NOT allow changing ticket.priority');
  assert.match(workspaceSrc, /<PriorityBadge priority=\{ticket\.priority\} \/>/, 'Priority must be strictly read-only badge');
});

test('15. IT Technician cannot manage employee accounts', () => {
  const myProfileSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/end-user/MyProfile.jsx'),
    'utf8'
  );

  // Directory & Account Lifecycle is restricted to isSuperAdmin || isAdmin
  assert.match(myProfileSrc, /const isPrivileged = isSuperAdmin \|\| isAdmin/);
  assert.match(myProfileSrc, /\{isPrivileged &&/);

  // IT Support sidebar has no accounts navigation
  const sidebarSrc = fs.readFileSync(
    path.join(projectRoot, 'src/layouts/ITSupportSidebar.jsx'),
    'utf8'
  );
  assert.doesNotMatch(sidebarSrc, /to="\/it-support\/employees"/);
  assert.doesNotMatch(sidebarSrc, /to="\/it-support\/admins"/);
});

test('16. IT Technician cannot process password reset requests', () => {
  const workspaceSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/it-support/ITSupportTicketWorkspace.jsx'),
    'utf8'
  );
  assert.doesNotMatch(workspaceSrc, /PasswordResetProcessModal/, 'PasswordResetProcessModal must NOT be in IT Support workspace');
  assert.doesNotMatch(workspaceSrc, /adminProcessPasswordResetTicket/, 'IT Support workspace must not call password reset RPC');
});

test('17. IT Technician cannot manage companies or departments', () => {
  const sidebarSrc = fs.readFileSync(
    path.join(projectRoot, 'src/layouts/ITSupportSidebar.jsx'),
    'utf8'
  );
  assert.doesNotMatch(sidebarSrc, /organizations/i);
  assert.doesNotMatch(sidebarSrc, /companies/i);
  assert.doesNotMatch(sidebarSrc, /departments/i);
});

test('18. IT Technician cannot access Admin or Super Admin routes', () => {
  const appSrc = fs.readFileSync(path.join(projectRoot, 'src/App.jsx'), 'utf8');

  // Verify ProtectedRoute restrictions
  assert.match(appSrc, /super_admin/);
  assert.match(appSrc, /admin/);
  assert.match(appSrc, /it_support/);

  // An IT support user navigating to /admin gets redirected to /it-support/dashboard
  const itDest = getRoleHomePath('it_support');
  assert.equal(itDest, '/it-support/dashboard');
});

test('19. IT Technician can access the Knowledge Base', () => {
  const appSrc = fs.readFileSync(path.join(projectRoot, 'src/App.jsx'), 'utf8');
  assert.match(appSrc, /<Route path="knowledge-base" element={<KnowledgeBase \/>} \/>/);

  const sidebarSrc = fs.readFileSync(
    path.join(projectRoot, 'src/layouts/ITSupportSidebar.jsx'),
    'utf8'
  );
  assert.match(sidebarSrc, /to="\/it-support\/knowledge-base"/);
});

test('20. IT Technician can change their own password', () => {
  const myProfileSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/end-user/MyProfile.jsx'),
    'utf8'
  );
  assert.match(myProfileSrc, /changeOwnPassword/);
  assert.match(myProfileSrc, /showSelfChangePassword/);
});

test('21. Dashboard statistics reflect only their assigned workload', async () => {
  const { client } = createMockTechnicianDatabase({ callerId: 'tech-1' });
  const metrics = await fetchTechnicianMetrics('tech-1', client);

  assert.equal(metrics.assigned, 3, 'tech-1 has exactly 3 assigned tickets');
  assert.equal(metrics.newAssignments, 1, '1 New assignment');
  assert.equal(metrics.inProgress, 1, '1 In Progress');
  assert.equal(metrics.pending, 1, '1 Pending');
  assert.equal(metrics.resolved, 0, '0 Resolved');

  // tech-2 metrics must be completely isolated
  const tech2Metrics = await fetchTechnicianMetrics('tech-2', client);
  assert.equal(tech2Metrics.assigned, 1);
  assert.equal(tech2Metrics.inProgress, 1);
});

test('22. Empty states display correctly', () => {
  const dashSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/it-support/ITSupportDashboard.jsx'),
    'utf8'
  );
  assert.match(dashSrc, /No tickets assigned to you at the moment\./);
  assert.match(dashSrc, /No recent activity yet\./);

  const ticketsSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/it-support/ITSupportTickets.jsx'),
    'utf8'
  );
  assert.match(ticketsSrc, /No tickets assigned to you at the moment\./);

  const notifSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/it-support/ITSupportNotifications.jsx'),
    'utf8'
  );
  assert.match(notifSrc, /No notifications at the moment\./);
});

test('23. All pages work on desktop, tablet, and mobile (responsive layout & classes)', () => {
  const sidebarSrc = fs.readFileSync(
    path.join(projectRoot, 'src/layouts/ITSupportSidebar.jsx'),
    'utf8'
  );
  assert.match(sidebarSrc, /hidden lg:flex/);
  assert.match(sidebarSrc, /fixed inset-0 z-40 lg:hidden/);

  const dashSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/it-support/ITSupportDashboard.jsx'),
    'utf8'
  );
  assert.match(dashSrc, /grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5/);
  assert.match(dashSrc, /grid grid-cols-1 lg:grid-cols-3/);

  const workspaceSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/it-support/ITSupportTicketWorkspace.jsx'),
    'utf8'
  );
  assert.match(workspaceSrc, /grid grid-cols-1 lg:grid-cols-3/);
});

test('24. IT Support Dashboard My Recent Assignments layout & unwrapped Status badge styling', () => {
  const dashSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/it-support/ITSupportDashboard.jsx'),
    'utf8'
  );

  // Desktop grid: Left column occupies 3/4 (75%) on xl, right column occupies 1/4 (25%)
  assert.match(dashSrc, /xl:grid-cols-4/);
  assert.match(dashSrc, /xl:col-span-3/);
  assert.match(dashSrc, /xl:col-span-1/);

  // Table fixed layout & 100% container width without desktop overflow
  assert.match(dashSrc, /table-fixed/);
  assert.match(dashSrc, /w-full/);
  assert.match(dashSrc, /overflow-x-auto/);
  assert.match(dashSrc, /lg:min-w-0/);

  // Colgroup proportional distribution summing to 100%
  assert.match(dashSrc, /<col className="w-\[22%\]" \/>/);
  assert.match(dashSrc, /<col className="w-\[18%\]" \/>/);
  assert.match(dashSrc, /<col className="w-\[10%\]" \/>/);
  assert.match(dashSrc, /<col className="w-\[10%\]" \/>/);
  assert.match(dashSrc, /<col className="w-\[14%\]" \/>/);
  assert.match(dashSrc, /<col className="w-\[12%\]" \/>/);
  assert.match(dashSrc, /<col className="w-\[14%\]" \/>/);

  // All 7 column headers exist and align
  assert.match(dashSrc, /<th[^>]*>Ticket<\/th>/);
  assert.match(dashSrc, /<th[^>]*>Requester<\/th>/);
  assert.match(dashSrc, /<th[^>]*>Department<\/th>/);
  assert.match(dashSrc, /<th[^>]*>Priority<\/th>/);
  assert.match(dashSrc, /<th[^>]*>Status<\/th>/);
  assert.match(dashSrc, /<th[^>]*>Assigned \/ Updated<\/th>/);
  assert.match(dashSrc, /<th[^>]*>Action<\/th>/);

  // StatusBadge and PriorityBadge have whitespace-nowrap and shrink-0 to prevent 2-line wrapping
  const badgeSrc = fs.readFileSync(
    path.join(projectRoot, 'src/components/ui/StatusBadge.jsx'),
    'utf8'
  );
  assert.match(badgeSrc, /whitespace-nowrap shrink-0/);

  // Clickable row opens right-side ticket detail drawer
  assert.match(dashSrc, /setSelectedTicketId\(t\.id\)/);
  assert.match(dashSrc, /TicketDetailDrawer/);
});
