import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { confirmTicketResolution } from '../src/services/ticketService.js';
import { fetchDashboardMetrics, computeMonthlyTicketMetrics } from '../src/services/admin/adminService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

/**
 * Creates an in-memory mock Supabase client simulating the database tables,
 * triggers, and RLS checks for ticket resolution confirmation.
 */
function createMockHelpdeskDatabase({ initialTickets = [], initialProfiles = [] } = {}) {
  const store = {
    tickets: JSON.parse(JSON.stringify(initialTickets)),
    profiles: JSON.parse(JSON.stringify(initialProfiles)),
    ticket_activity: [],
    audit_logs: [],
    notifications: [],
  };

  const client = {
    auth: {
      getUser: async () => ({
        data: { user: { id: 'enduser-001', email: 'requester@linaheim.com' } },
        error: null,
      }),
    },
    from: (table) => {
      let filters = [];
      let selectFields = '*';
      let orderBy = null;
      let isSingle = false;

      const chain = {
        select(fields = '*') {
          selectFields = fields;
          return chain;
        },
        eq(col, val) {
          filters.push((row) => String(row[col]) === String(val));
          return chain;
        },
        in(col, vals) {
          filters.push((row) => vals.map(String).includes(String(row[col])));
          return chain;
        },
        order(col, { ascending = true } = {}) {
          orderBy = { col, ascending };
          return chain;
        },
        limit(n) {
          return chain;
        },
        range(start, end) {
          return chain;
        },
        maybeSingle() {
          isSingle = true;
          return chain.then
            ? chain.then((res) => ({ data: res.data?.[0] || null, error: null }))
            : (async () => {
                const res = await chain;
                return { data: res.data?.[0] || null, error: null };
              })();
        },
        insert: async (records) => {
          const recArray = Array.isArray(records) ? records : [records];
          const inserted = recArray.map((r, i) => ({
            id: r.id || `gen-${Date.now()}-${i}`,
            created_at: r.created_at || new Date().toISOString(),
            ...r,
          }));
          if (store[table]) {
            store[table].push(...inserted);
          }
          return { data: inserted, error: null };
        },
        update: (updates) => {
          let updateFilters = [];
          const updateChain = {
            eq(col, val) {
              updateFilters.push((row) => String(row[col]) === String(val));
              return updateChain;
            },
            select: async () => {
              const rows = (store[table] || []).filter((r) =>
                updateFilters.every((fn) => fn(r))
              );
              rows.forEach((r) => {
                Object.assign(r, updates);
              });
              return { data: rows, error: null };
            },
            then(resolve) {
              return updateChain.select().then(resolve);
            },
          };
          return updateChain;
        },
        then(resolve) {
          let result = (store[table] || []).filter((r) =>
            filters.every((fn) => fn(r))
          );
          if (orderBy) {
            result.sort((a, b) => {
              const vA = a[orderBy.col];
              const vB = b[orderBy.col];
              return orderBy.ascending ? (vA > vB ? 1 : -1) : (vA < vB ? 1 : -1);
            });
          }
          return Promise.resolve({ data: result, error: null }).then(resolve);
        },
      };

      return chain;
    },
    _getStore: () => store,
  };

  return client;
}

test('1. End User Confirmation: Transitions Pending Resolution ticket to Resolved and records confirmation metadata', async () => {
  const db = createMockHelpdeskDatabase({
    initialTickets: [
      {
        id: '11111111-1111-1111-1111-111111111111',
        ticket_number: 'TKT-000101',
        status: 'Pending Resolution',
        requester_id: 'enduser-001',
        requester_name: 'Jane Doe',
        assigned_to: 'tech-001',
      },
    ],
  });

  const res = await confirmTicketResolution(
    '11111111-1111-1111-1111-111111111111',
    { callerId: 'enduser-001', callerRole: 'end_user' },
    db
  );

  assert.equal(res.success, true);
  const ticket = db._getStore().tickets[0];
  assert.equal(ticket.status, 'Resolved', 'Ticket must transition to Resolved as final status');
  assert.ok(ticket.confirmed_at, 'Must record confirmed_at timestamp');
  assert.equal(ticket.confirmed_by, 'enduser-001', 'Must record user who confirmed resolution');
});

test('2. Security: IT Support cannot confirm closure on behalf of the End User', async () => {
  const db = createMockHelpdeskDatabase({
    initialTickets: [
      {
        id: '22222222-2222-2222-2222-222222222222',
        ticket_number: 'TKT-000102',
        status: 'Pending Resolution',
        requester_id: 'enduser-001',
        assigned_to: 'tech-001',
      },
    ],
  });

  await assert.rejects(
    async () => {
      await confirmTicketResolution(
        '22222222-2222-2222-2222-222222222222',
        { callerId: 'tech-001', callerRole: 'it_support' },
        db
      );
    },
    /Forbidden.*IT Support cannot confirm resolution/i,
    'Must strictly block IT Support technicians from confirming resolution'
  );

  // Ticket remains Pending Resolution
  assert.equal(db._getStore().tickets[0].status, 'Pending Resolution');
});

test('3. Security & Validation: Prevent confirmation if ticket is not currently Pending Resolution', async () => {
  const db = createMockHelpdeskDatabase({
    initialTickets: [
      {
        id: '33333333-3333-3333-3333-333333333333',
        ticket_number: 'TKT-000103',
        status: 'In Progress',
        requester_id: 'enduser-001',
      },
    ],
  });

  await assert.rejects(
    async () => {
      await confirmTicketResolution(
        '33333333-3333-3333-3333-333333333333',
        { callerId: 'enduser-001', callerRole: 'end_user' },
        db
      );
    },
    /Only tickets in 'Pending Resolution' status can be confirmed/i,
    'Must reject confirmation for tickets not in Pending Resolution status'
  );
});

test('4. Idempotency: Prevent duplicate confirmation and repeated state updates', async () => {
  const db = createMockHelpdeskDatabase({
    initialTickets: [
      {
        id: '44444444-4444-4444-4444-444444444444',
        ticket_number: 'TKT-000104',
        status: 'Resolved',
        confirmed_at: '2026-11-11T12:00:00Z',
        requester_id: 'enduser-001',
      },
    ],
  });

  const res = await confirmTicketResolution(
    '44444444-4444-4444-4444-444444444444',
    { callerId: 'enduser-001', callerRole: 'end_user' },
    db
  );

  assert.equal(res.success, true);
  assert.match(res.message, /already been confirmed/i, 'Must acknowledge ticket resolution is already confirmed');
  assert.equal(db._getStore().ticket_activity.length, 0, 'Must not create duplicate activity log entries');
});

test('5. Unauthorized End User: Block non-requester end users from confirming resolution', async () => {
  const db = createMockHelpdeskDatabase({
    initialTickets: [
      {
        id: '55555555-5555-5555-5555-555555555555',
        ticket_number: 'TKT-000105',
        status: 'Pending Resolution',
        requester_id: 'enduser-001',
      },
    ],
  });

  await assert.rejects(
    async () => {
      await confirmTicketResolution(
        '55555555-5555-5555-5555-555555555555',
        { callerId: 'different-enduser-999', callerRole: 'end_user' },
        db
      );
    },
    /Unauthorized.*Only the ticket requester can confirm resolution/i,
    'Must prevent third-party end users from confirming other users tickets'
  );
});

test('6. Audit Logs & Notifications: Records confirmation audit log and dispatches technician notification', async () => {
  const db = createMockHelpdeskDatabase({
    initialTickets: [
      {
        id: '66666666-6666-6666-6666-666666666666',
        ticket_number: 'TKT-000106',
        status: 'Pending Resolution',
        requester_id: 'enduser-001',
        requester_name: 'Jane Doe',
        assigned_to: 'tech-001',
      },
    ],
  });

  await confirmTicketResolution(
    '66666666-6666-6666-6666-666666666666',
    { callerId: 'enduser-001', callerRole: 'end_user' },
    db
  );

  // Verify Audit Log
  const audits = db._getStore().audit_logs;
  assert.equal(audits.length, 1, 'Must insert exactly 1 audit log entry');
  const audit = audits[0];
  assert.equal(audit.action, 'ticket_confirmed_resolved');
  assert.equal(audit.entity_type, 'ticket');
  assert.equal(audit.details.ticket_number, 'TKT-000106');
  assert.equal(audit.details.previous_status, 'Pending Resolution');
  assert.equal(audit.details.new_status, 'Resolved');
  assert.equal(audit.details.confirmed_by, 'End User');
  assert.ok(audit.details.confirmation_timestamp);

  // Verify Technician Notification
  const notifs = db._getStore().notifications;
  assert.equal(notifs.length, 1, 'Must insert exactly 1 notification for technician');
  const notif = notifs[0];
  assert.equal(notif.user_id, 'tech-001');
  assert.equal(notif.type, 'ticket_resolved');
  assert.match(notif.title, /Resolution Confirmed/i);
  assert.match(notif.message, /TKT-000106/i);
});

test('7. Dashboard Synchronization: Confirmed tickets increment Resolved metric and remove Closed', () => {
  const sampleTickets = [
    { id: 't1', status: 'New', created_at: '2026-05-01T10:00:00Z' },
    { id: 't2', status: 'In Progress', created_at: '2026-05-02T10:00:00Z' },
    { id: 't3', status: 'Pending Resolution', created_at: '2026-05-03T10:00:00Z' },
    { id: 't4', status: 'Resolved', created_at: '2026-05-04T10:00:00Z' },
  ];

  // Before confirmation: 1 Pending Resolution (awaiting confirmation), 1 Resolved (confirmed)
  const beforeMay = computeMonthlyTicketMetrics(sampleTickets, { year: 2026, role: 'super_admin' })[4];
  assert.equal(beforeMay.pendingResolution, 1, 'Monthly Pending Resolution metric counts tickets awaiting confirmation');
  assert.equal(beforeMay.resolved, 1, 'Monthly Resolved metric counts confirmed tickets');
  assert.equal(beforeMay.total, 4);

  // After confirmation: t3 transitions Pending Resolution -> Resolved
  const updatedTickets = sampleTickets.map((t) =>
    t.id === 't3' ? { ...t, status: 'Resolved' } : t
  );

  const afterMay = computeMonthlyTicketMetrics(updatedTickets, { year: 2026, role: 'super_admin' })[4];
  assert.equal(afterMay.total, 4, 'Total monthly count remains stable');
  assert.equal(afterMay.pendingResolution, 0, 'Pending Resolution drops to 0');
  assert.equal(afterMay.resolved, 2, 'Resolved metric increases by one upon End User confirmation');
});

test('8. UI Components: End User views implement review modal, Confirm Resolved button, and disablement', () => {
  const dashboardPath = path.join(rootDir, 'src/pages/end-user/Dashboard.jsx');
  const detailsPath = path.join(rootDir, 'src/pages/end-user/TicketDetails.jsx');

  const dashContent = fs.readFileSync(dashboardPath, 'utf8');
  const detailsContent = fs.readFileSync(detailsPath, 'utf8');

  // Dashboard.jsx
  assert.match(dashContent, /selectedTicketForConfirm/, 'Dashboard must have confirm review state');
  assert.match(dashContent, /Confirm Resolved/, 'Dashboard must provide Confirm Resolved action');
  assert.match(dashContent, /confirmTicketResolution/, 'Dashboard must invoke confirmTicketResolution');

  // TicketDetails.jsx
  assert.match(detailsContent, /Confirm Resolved/, 'TicketDetails must provide Confirm Resolved action');
  assert.match(detailsContent, /canConfirmResolution/, 'TicketDetails must guard confirmation by status');
  assert.match(detailsContent, /isConfirmModalOpen/, 'TicketDetails must allow reviewing resolution before confirming');
});

test('9. Realtime Service & Database Migration 20 Integrity', () => {
  const realtimeServicePath = path.join(rootDir, 'src/services/realtimeService.js');
  const migration20Path = path.join(rootDir, 'database/supabase/20_ticket_resolution_confirmation_and_sync.sql');

  assert.ok(fs.existsSync(realtimeServicePath), 'realtimeService.js must exist');
  assert.ok(fs.existsSync(migration20Path), '20_ticket_resolution_confirmation_and_sync.sql must exist');

  const serviceContent = fs.readFileSync(realtimeServicePath, 'utf8');
  const migrationContent = fs.readFileSync(migration20Path, 'utf8');

  // Realtime Service
  assert.match(serviceContent, /subscribeToTicketChanges/, 'Must export subscribeToTicketChanges');
  assert.match(serviceContent, /subscribeToAuditLogChanges/, 'Must export subscribeToAuditLogChanges');
  assert.match(serviceContent, /debounceTimer/, 'Must implement debouncing to prevent event spam');

  // Migration 20
  assert.match(migrationContent, /closed_by UUID REFERENCES public\.profiles/, 'Must add closed_by column');
  assert.match(migrationContent, /confirmed_at TIMESTAMPTZ/, 'Must add confirmed_at column');
  assert.match(migrationContent, /fn_tickets_before_update/, 'Must enforce transition invariants');
  assert.match(migrationContent, /fn_tickets_after_update/, 'Must record status change and audit log');
  assert.match(migrationContent, /supabase_realtime/, 'Must add tickets and audit_logs to supabase_realtime publication');
});

test('10. Resolved Metric Counting Logic: Reflects exact database status (Total 5, Pending Resolution 1, Resolved 4, Closed 0)', async () => {
  const db = createMockHelpdeskDatabase({
    initialTickets: [
      { id: 't1', status: 'Pending Resolution', priority: 'Medium', assigned_to: 'tech-1' },
      { id: 't2', status: 'Resolved', priority: 'High', assigned_to: 'tech-1' },
      { id: 't3', status: 'Resolved', priority: 'Low', assigned_to: 'tech-2' },
      { id: 't4', status: 'Resolved', priority: 'Critical', assigned_to: 'tech-2' },
      { id: 't5', status: 'Resolved', priority: 'Medium', assigned_to: 'tech-3' },
    ],
  });

  const metrics = await fetchDashboardMetrics({ role: 'super_admin', client: db });

  // Verify exact counts matching user scenario
  assert.equal(metrics.total, 5, 'Total tickets must be 5');
  assert.equal(metrics.new, 0, 'New tickets must be 0');
  assert.equal(metrics.inProgress, 0, 'In Progress must be 0');
  assert.equal(metrics.unassigned, 0, 'Unassigned must be 0');
  assert.equal(metrics.pendingResolution, 1, 'Pending Resolution metric MUST be 1 (strictly tickets awaiting confirmation)');
  assert.equal(metrics.resolved, 4, 'Resolved metric MUST be 4 (strictly confirmed Resolved tickets)');
  assert.equal(metrics.closed, 0, 'No separate Closed metric');
});

test('11. Admin Scoped Resolved Metric: Counts Resolved tickets within Admin company', async () => {
  const db = createMockHelpdeskDatabase({
    initialTickets: [
      // Company 1 (Admin company): 2 Resolved, 1 Pending Resolution -> Total: 3, Pending: 1, Resolved: 2
      { id: 't1', status: 'Resolved', department_id: 1, departments: { id: 1, company_id: 1 }, assigned_to: 'tech-1' },
      { id: 't2', status: 'Resolved', department_id: 1, departments: { id: 1, company_id: 1 }, assigned_to: 'tech-1' },
      { id: 't3', status: 'Pending Resolution', department_id: 2, departments: { id: 2, company_id: 1 }, assigned_to: 'tech-2' },

      // Company 2 (Different company): 2 Resolved -> Should be excluded from Admin company 1
      { id: 't4', status: 'Resolved', department_id: 3, departments: { id: 3, company_id: 2 }, assigned_to: 'tech-3' },
      { id: 't5', status: 'Resolved', department_id: 3, departments: { id: 3, company_id: 2 }, assigned_to: 'tech-3' },
    ],
  });

  // Admin for Company 1
  const adminMetrics = await fetchDashboardMetrics({ role: 'admin', companyId: 1, client: db });
  assert.equal(adminMetrics.total, 3, 'Admin total must be 3 for Company 1');
  assert.equal(adminMetrics.pendingResolution, 1, 'Admin pending resolution must be 1 (strictly awaiting confirmation)');
  assert.equal(adminMetrics.resolved, 2, 'Admin resolved must be 2 (strictly confirmed)');

  // Super Admin (all companies)
  const superAdminMetrics = await fetchDashboardMetrics({ role: 'super_admin', client: db });
  assert.equal(superAdminMetrics.total, 5, 'Super Admin sees all 5 tickets');
  assert.equal(superAdminMetrics.pendingResolution, 1, 'Super Admin sees 1 awaiting confirmation');
  assert.equal(superAdminMetrics.resolved, 4, 'Super Admin sees 4 resolved tickets');
});

test('12. IT Support Dashboard Metrics: Strict Status Consistency & Zero Closed Leakage', async () => {
  const { fetchTechnicianMetrics } = await import('../src/services/itSupportService.js');

  const mockDb = {
    from: () => ({
      select: () => ({
        eq: () => Promise.resolve({
          data: [
            { id: 'tk-1', status: 'New', assigned_to: 'tech-1' },
            { id: 'tk-2', status: 'In Progress', assigned_to: 'tech-1' },
            { id: 'tk-3', status: 'Pending Resolution', assigned_to: 'tech-1' }, // Awaiting confirmation
            { id: 'tk-4', status: 'Resolved', assigned_to: 'tech-1' },           // Confirmed & resolved
          ],
          error: null,
        }),
      }),
    }),
  };

  const metrics = await fetchTechnicianMetrics('tech-1', mockDb);

  assert.equal(metrics.assigned, 4, 'Total assigned tickets must be 4');
  assert.equal(metrics.newAssignments, 1, 'New assignments must be 1');
  assert.equal(metrics.inProgress, 1, 'In Progress must be 1 (excludes Resolved and Pending Resolution)');
  assert.equal(metrics.pendingResolution, 1, 'Pending Resolution must be 1 (strictly awaiting confirmation)');
  assert.equal(metrics.resolved, 1, 'Resolved must be 1 (strictly confirmed tickets)');
  assert.equal(metrics.closed, 0, 'No separate Closed metric');

  // Verify that Resolved ticket is NOT included in pendingResolution or inProgress
  assert.ok(metrics.pendingResolution < metrics.assigned, 'Resolved tickets do not count in Pending Resolution');
  assert.ok(metrics.inProgress < metrics.assigned, 'Resolved tickets do not count in In Progress');
});

test('13. End User Confirmation Notifications & Immediate Card Removal', () => {
  const dashPath = path.join(rootDir, 'src/pages/end-user/Dashboard.jsx');
  const detailsPath = path.join(rootDir, 'src/pages/end-user/TicketDetails.jsx');
  const contextPath = path.join(rootDir, 'src/context/HelpdeskContext.jsx');

  const dashContent = fs.readFileSync(dashPath, 'utf8');
  const detailsContent = fs.readFileSync(detailsPath, 'utf8');
  const contextContent = fs.readFileSync(contextPath, 'utf8');

  // 1. Zero permanent green inline banners
  assert.doesNotMatch(dashContent, /\{actionNotice\s*&&/, 'Dashboard must not render persistent inline alert banner');
  assert.doesNotMatch(detailsContent, /\{actionNotice\s*&&/, 'TicketDetails must not render persistent inline alert banner');

  // 2. Uses floating toast exclusively for resolution confirmation
  assert.match(dashContent, /useToast/, 'Dashboard must consume useToast hook');
  assert.match(detailsContent, /useToast/, 'TicketDetails must consume useToast hook');
  assert.match(dashContent, /Ticket successfully marked as Resolved\./, 'Dashboard must show exact confirmation success message');
  assert.match(detailsContent, /Ticket successfully marked as Resolved\./, 'TicketDetails must show exact confirmation success message');

  // 3. Concurrency locking & error toast
  assert.match(dashContent, /isProcessingAction/, 'Dashboard must guard against concurrent double-click confirmations');
  assert.match(dashContent, /toast\.error/, 'Dashboard must show floating error toast on failure');

  // 4. Persistence across browser refresh: confirmed_at retained in context and queries
  assert.match(contextContent, /confirmed_at:\s*row\.confirmed_at/, 'normalizeDatabaseTicket must preserve confirmed_at');
  assert.match(contextContent, /confirmed_by:\s*row\.confirmed_by/, 'normalizeDatabaseTicket must preserve confirmed_by');
  assert.match(contextContent, /confirmed_at,\s*\n\s*confirmed_by/, 'refreshUserTickets query must fetch confirmed_at and confirmed_by');

  // 5. Confirmation card removal simulation
  const unconfirmedTicket = {
    id: 'TKT-000005',
    status: 'Pending Resolution',
    confirmed_at: null,
  };

  const isPending = (t) => t.status === 'Pending Resolution' || (t.status === 'Resolved' && !t.confirmed_at);
  assert.equal(isPending(unconfirmedTicket), true, 'Pending Resolution ticket appears in confirmation card section');

  // Once confirmed:
  const confirmedTicket = {
    ...unconfirmedTicket,
    status: 'Resolved',
    confirmed_at: new Date().toISOString(),
  };
  assert.equal(isPending(confirmedTicket), false, 'Confirmed ticket is immediately dismissed from confirmation card section');
});

