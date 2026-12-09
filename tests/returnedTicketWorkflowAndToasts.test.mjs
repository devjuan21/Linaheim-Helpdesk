import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  rejectTicketResolution,
  confirmTicketResolution,
} from '../src/services/ticketService.js';
import {
  submitTicketResolution,
  fetchTechnicianTickets,
  fetchTechnicianMetrics,
  updateAssignedTicketStatus,
} from '../src/services/itSupportService.js';
import {
  assignTicket,
  computeReopenEventsMetrics,
  computeReportsAnalytics,
  fetchDashboardMetrics,
} from '../src/services/admin/adminService.js';
import {
  getNotificationCategoryMeta,
  getNotificationToastType,
  getNotificationTicketsListPath,
} from '../src/services/notificationService.js';

const projectRoot = path.resolve(import.meta.dirname, '..');
const read = (rel) => fs.readFileSync(path.join(projectRoot, rel), 'utf8');

function createWorkflowMockClient({ initialTickets = [], profiles = [] } = {}) {
  const store = {
    tickets: initialTickets.map((t) => ({ ...t })),
    ticket_messages: [],
    ticket_activity: [],
    ticket_attachments: [],
    audit_logs: [],
    notifications: [],
    profiles: profiles.map((p) => ({ ...p })),
  };

  let seq = 1;

  return {
    store,
    from(table) {
      let filters = [];
      let pendingUpdate = null;
      let pendingInsert = null;

      const applyFilters = (rows) =>
        rows.filter((row) =>
          filters.every((fn) => {
            try {
              return fn(row);
            } catch {
              return false;
            }
          })
        );

      const builder = {
        select() {
          return builder;
        },
        eq(col, val) {
          filters.push((r) => String(r[col] ?? '') === String(val ?? ''));
          return builder;
        },
        in(col, vals) {
          const set = new Set((vals || []).map(String));
          filters.push((r) => set.has(String(r[col] ?? '')));
          return builder;
        },
        is(col, val) {
          filters.push((r) => (val === null ? r[col] == null : r[col] === val));
          return builder;
        },
        gte(col, val) {
          filters.push((r) => new Date(r[col]).getTime() >= new Date(val).getTime());
          return builder;
        },
        lte(col, val) {
          filters.push((r) => new Date(r[col]).getTime() <= new Date(val).getTime());
          return builder;
        },
        order() {
          return builder;
        },
        update(patch) {
          pendingUpdate = patch;
          return builder;
        },
        insert(payload) {
          const items = Array.isArray(payload) ? payload : [payload];
          const inserted = items.map((item) => {
            const row = {
              id: item.id || `${table}-${seq++}`,
              created_at: item.created_at || new Date().toISOString(),
              ...item,
            };
            store[table].push(row);
            return row;
          });
          pendingInsert = inserted;
          return builder;
        },
        async single() {
          if (pendingInsert) {
            return { data: pendingInsert[0] || null, error: null };
          }
          if (pendingUpdate) {
            const matched = applyFilters(store[table]);
            matched.forEach((r) => Object.assign(r, pendingUpdate));
            return { data: matched[0] || null, error: null };
          }
          const matched = applyFilters(store[table]);
          return { data: matched[0] || null, error: matched[0] ? null : { message: 'Not found' } };
        },
        async maybeSingle() {
          const matched = applyFilters(store[table]);
          return { data: matched[0] || null, error: null };
        },
        then(resolve, reject) {
          try {
            if (pendingInsert) {
              return Promise.resolve({ data: pendingInsert, error: null }).then(resolve, reject);
            }
            if (pendingUpdate) {
              const matched = applyFilters(store[table]);
              matched.forEach((r) => Object.assign(r, pendingUpdate));
              return Promise.resolve({ data: matched, error: null }).then(resolve, reject);
            }
            const matched = applyFilters(store[table]);
            return Promise.resolve({ data: matched, error: null }).then(resolve, reject);
          } catch (err) {
            return Promise.reject(err).then(resolve, reject);
          }
        },
      };
      return builder;
    },
  };
}

test('1. Migration 35 uses Reopened status only, adds tracking columns, event_key idempotency, and all role-scoped triggers', () => {
  const sql = read('database/supabase/35_returned_ticket_workflow_and_role_notifications.sql');
  assert.match(sql, /ALTER TYPE public\.ticket_status ADD VALUE IF NOT EXISTS 'Reopened'/);
  assert.doesNotMatch(sql, /Returned for Review/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS previous_assigned_to UUID/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS return_reason TEXT/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS returned_at TIMESTAMPTZ/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS return_count INTEGER/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS event_key VARCHAR/);
  assert.match(sql, /ux_notifications_user_event_key/);

  assert.match(sql, /'New Ticket Received'/);
  assert.match(sql, /'Ticket Reopened'/);
  assert.match(sql, /'New Ticket Assigned'/);
  assert.match(sql, /'Resolution Confirmed'/);
  assert.match(sql, /'Ticket Resolution Ready'/);
});

test('2. Complete multi-attempt Reopened Ticket workflow: Tech A -> Reject -> Reopened (Unassigned) -> Admin Reassign Tech B (Reopened) -> Start Working (In Progress) -> Confirm', async () => {
  const ticketUuid = '11111111-2222-4333-8444-555555555555';
  const mock = createWorkflowMockClient({
    initialTickets: [
      {
        id: ticketUuid,
        ticket_number: 'TKT-000014',
        subject: 'App crashes when exporting report',
        description: 'CSV export freezes on step 2',
        status: 'In Progress',
        priority: 'High',
        requester_id: 'user-owner-1',
        requester_name: 'John Vee Perez',
        assigned_to: 'tech-a',
        return_count: 0,
        created_at: '2026-12-04T05:51:00.000Z',
        updated_at: '2026-12-04T05:51:00.000Z',
      },
    ],
    profiles: [
      { id: 'sa-1', is_active: true, roles: { slug: 'super_admin' } },
      { id: 'adm-1', is_active: true, company_id: 1, roles: { slug: 'admin' } },
      { id: 'tech-a', first_name: 'Jack', last_name: 'Tech', is_active: true, roles: { slug: 'it_support' } },
      { id: 'tech-b', first_name: 'Maria', last_name: 'Tech', is_active: true, roles: { slug: 'it_support' } },
      { id: 'user-owner-1', is_active: true, roles: { slug: 'end_user' } },
    ],
  });

  // Step 1: Technician A submits Resolution 1 -> Pending Resolution + notifies End User
  const res1 = await submitTicketResolution(
    ticketUuid,
    'tech-a',
    {
      resolutionSummary: 'Cleared local report cache and updated app build.',
      technicianName: 'Jack Tech',
      requesterId: 'user-owner-1',
      ticketNumber: 'TKT-000014',
    },
    mock
  );
  assert.equal(res1.success, true);
  assert.equal(mock.store.tickets[0].status, 'Pending Resolution');
  assert.ok(
    mock.store.notifications.some(
      (n) =>
        n.user_id === 'user-owner-1' &&
        n.title === 'Ticket Resolution Ready' &&
        n.type === 'ticket_pending_resolution'
    )
  );

  // Validation: non-owner cannot reject, empty reason rejected
  await assert.rejects(
    () =>
      rejectTicketResolution(
        ticketUuid,
        'Not my ticket',
        { callerId: 'impostor-user', callerRole: 'end_user' },
        mock
      ),
    /Unauthorized/
  );
  await assert.rejects(
    () =>
      rejectTicketResolution(
        ticketUuid,
        '   ',
        { callerId: 'user-owner-1', callerRole: 'end_user' },
        mock
      ),
    /rejection reason/i
  );

  // Step 2: End User rejects Resolution 1 -> Reopened on SAME ticket, unassigned from Tech A, notifies Admin + Super Admin
  const rej1 = await rejectTicketResolution(
    ticketUuid,
    'Export still freezes on files over 2 MB.',
    { callerId: 'user-owner-1', callerRole: 'end_user', actorName: 'John Vee Perez' },
    mock
  );
  assert.equal(rej1.success, true);
  assert.equal(mock.store.tickets.length, 1, 'Must never create a duplicate ticket');
  assert.equal(mock.store.tickets[0].id, ticketUuid);
  assert.equal(mock.store.tickets[0].ticket_number, 'TKT-000014');
  assert.equal(mock.store.tickets[0].status, 'Reopened');
  assert.equal(mock.store.tickets[0].assigned_to, null, 'Reopened ticket must not auto-assign to IT Support');
  assert.equal(mock.store.tickets[0].previous_assigned_to, 'tech-a');
  assert.equal(mock.store.tickets[0].return_count, 1);

  // Tech A no longer sees ticket in My Assignments
  const techAQueue = await fetchTechnicianTickets('tech-a', { status: 'All' }, mock);
  assert.equal(techAQueue.tickets.length, 0);

  // Admin + Super Admin notified, NOT Tech A or Tech B
  const reopenNotifs1 = mock.store.notifications.filter((n) => n.type === 'ticket_reopened');
  assert.deepEqual(reopenNotifs1.map((n) => n.user_id).sort(), ['adm-1', 'sa-1']);
  assert.equal(reopenNotifs1[0].title, 'Ticket Reopened');

  // Step 3: Admin reviews and reassigns to Technician B -> status stays 'Reopened' until Start Working!
  const assignRes1 = await assignTicket(
    ticketUuid,
    'tech-b',
    { actorId: 'adm-1', actorName: 'Operations Admin' },
    mock
  );
  assert.equal(assignRes1.error, null);
  assert.equal(mock.store.tickets[0].status, 'Reopened', 'Reassigned ticket must retain Reopened status until Start Working');
  assert.equal(mock.store.tickets[0].assigned_to, 'tech-b');
  assert.equal(mock.store.tickets[0].previous_assigned_to, 'tech-a');

  // Only Tech B receives assignment notification
  const assignNotifs1 = mock.store.notifications.filter((n) => n.type === 'ticket_assigned');
  assert.equal(assignNotifs1.length, 1);
  assert.equal(assignNotifs1[0].user_id, 'tech-b');
  assert.equal(assignNotifs1[0].title, 'New Ticket Assigned');
  assert.ok(
    mock.store.audit_logs.some(
      (a) =>
        a.action === 'reopened_ticket_reassigned' &&
        a.details.previous_technician_id === 'tech-a' &&
        a.details.new_technician_id === 'tech-b'
    )
  );

  // Tech B sees ticket in My Assignments with 'Reopened' status, then explicitly starts work -> In Progress
  const techBQueue = await fetchTechnicianTickets('tech-b', { status: 'All' }, mock);
  assert.equal(techBQueue.tickets.length, 1);
  assert.equal(techBQueue.tickets[0].status, 'Reopened');

  const techBMetricsBefore = await fetchTechnicianMetrics('tech-b', mock);
  assert.equal(techBMetricsBefore.assigned, 1);
  assert.equal(techBMetricsBefore.reopened, 1);
  assert.equal(techBMetricsBefore.inProgress, 0);

  const startWork1 = await updateAssignedTicketStatus(ticketUuid, 'tech-b', 'In Progress', 'Resuming investigation', mock);
  assert.equal(startWork1.success, true);
  assert.equal(mock.store.tickets[0].status, 'In Progress');

  // Step 4: Tech B submits Resolution 2 -> End User rejects again (Attempt 2)
  await submitTicketResolution(
    ticketUuid,
    'tech-b',
    { resolutionSummary: 'Increased export worker memory limit.', requesterId: 'user-owner-1', ticketNumber: 'TKT-000014' },
    mock
  );
  await rejectTicketResolution(
    ticketUuid,
    'Memory fix worked for 5 MB, still fails on 10 MB CSV.',
    { callerId: 'user-owner-1', callerRole: 'end_user', actorName: 'John Vee Perez' },
    mock
  );
  assert.equal(mock.store.tickets[0].status, 'Reopened');
  assert.equal(mock.store.tickets[0].return_count, 2);
  assert.equal(mock.store.tickets[0].previous_assigned_to, 'tech-b');

  // Step 5: Admin reassigns Tech B -> Start Working -> Submit Resolution 3 -> End User Confirms!
  await assignTicket(ticketUuid, 'tech-b', { actorId: 'sa-1', actorName: 'Super Admin' }, mock);
  await updateAssignedTicketStatus(ticketUuid, 'tech-b', 'In Progress', 'Streaming CSV chunks', mock);
  await submitTicketResolution(
    ticketUuid,
    'tech-b',
    { resolutionSummary: 'Implemented streaming CSV export for large files.', requesterId: 'user-owner-1', ticketNumber: 'TKT-000014' },
    mock
  );

  const confirmRes = await confirmTicketResolution(
    ticketUuid,
    { callerId: 'user-owner-1', callerRole: 'end_user' },
    mock
  );
  assert.equal(confirmRes.success, true);
  assert.equal(mock.store.tickets[0].status, 'Resolved');
  assert.ok(mock.store.tickets[0].confirmed_at);

  const confirmedNotifs = mock.store.notifications.filter((n) => n.type === 'ticket_resolved');
  assert.equal(confirmedNotifs.length, 1);
  assert.equal(confirmedNotifs[0].user_id, 'tech-b');
  assert.equal(confirmedNotifs[0].title, 'Resolution Confirmed');

  // All 3 resolution attempts + 2 rejection messages preserved on same ticket
  const resolutionMsgs = mock.store.ticket_messages.filter((m) => m.body.startsWith('Resolution Summary:'));
  const rejectionMsgs = mock.store.ticket_messages.filter((m) => m.body.startsWith('Resolution Rejected'));
  assert.equal(resolutionMsgs.length, 3);
  assert.equal(rejectionMsgs.length, 2);
});

test('3. Notification category mapping, toast types, click-navigation, and single All Tickets list (no Returned Ticket Queue)', () => {
  assert.equal(getNotificationCategoryMeta('ticket_reopened').label, 'Resolution Rejected / Reopened');
  assert.equal(getNotificationToastType({ type: 'ticket_created' }), 'brand');
  assert.equal(getNotificationToastType({ type: 'ticket_reopened' }), 'brand');
  assert.equal(getNotificationToastType({ type: 'ticket_pending_resolution' }), 'warning');
  assert.equal(getNotificationToastType({ type: 'ticket_resolved', title: 'Resolution Confirmed' }), 'success');
  assert.equal(getNotificationToastType({ type: 'ticket_assigned' }), 'info');

  assert.equal(
    getNotificationTicketsListPath({ ticket_id: 'tkt-1', type: 'ticket_reopened' }, 'admin'),
    '/admin/tickets?openTicket=tkt-1'
  );
  assert.equal(
    getNotificationTicketsListPath({ ticket_id: 'tkt-1', type: 'ticket_reopened' }, 'super_admin'),
    '/super-admin/tickets?openTicket=tkt-1'
  );
  assert.equal(
    getNotificationTicketsListPath({ ticket_id: 'tkt-1', type: 'ticket_assigned' }, 'it_support'),
    '/it-support/tickets?openTicket=tkt-1'
  );
  assert.equal(
    getNotificationTicketsListPath({ ticket_id: 'tkt-1', type: 'ticket_pending_resolution' }, 'end_user'),
    '/my-tickets?openTicket=tkt-1'
  );

  // Verify no separate Returned Ticket Queue exists in AdminTicketManagement
  const adminTicketsSrc = read('src/pages/admin/AdminTicketManagement.jsx');
  assert.doesNotMatch(adminTicketsSrc, /Returned Ticket Queue/);
  assert.doesNotMatch(adminTicketsSrc, /Returned for Review/);

  assert.match(read('src/App.jsx'), /HelpdeskRouterBridge/);
  assert.match(read('src/context/ToastContext.jsx'), /handleCardActivate/);
});

test('4. Reopened Analytics accurately counts current Reopened tickets, multi-reopen events, deduplicates writes, and never double-counts total', async () => {
  const tickets = [
    {
      id: 't-reo-1',
      status: 'Reopened',
      priority: 'High',
      created_at: '2026-11-10T04:00:00.000Z',
      departments: { id: 1, name: 'IT', company_id: 10 },
    },
    {
      id: 't-res-1',
      status: 'Resolved',
      priority: 'Medium',
      created_at: '2026-11-12T04:00:00.000Z',
      departments: { id: 1, name: 'IT', company_id: 10 },
    },
    {
      id: 't-other-comp',
      status: 'Reopened',
      priority: 'Low',
      created_at: '2026-12-01T04:00:00.000Z',
      departments: { id: 2, name: 'HR', company_id: 20 },
    },
  ];

  const activities = [
    {
      id: 'act-1',
      ticket_id: 't-reo-1',
      activity_type: 'ticket_reopened',
      new_value: 'Reopened',
      created_at: '2026-11-15T06:00:00.000Z',
    },
    {
      id: 'act-1-dup',
      ticket_id: 't-reo-1',
      activity_type: 'status_change',
      new_value: 'Reopened',
      created_at: '2026-11-15T06:00:01.000Z', // deduplicated
    },
    {
      id: 'act-2',
      ticket_id: 't-reo-1',
      activity_type: 'ticket_reopened',
      new_value: 'Reopened',
      created_at: '2026-12-02T06:00:00.000Z',
    },
    {
      id: 'act-3',
      ticket_id: 't-other-comp',
      activity_type: 'ticket_reopened',
      new_value: 'Reopened',
      created_at: '2026-12-03T06:00:00.000Z',
    },
    {
      id: 'act-ordinary',
      ticket_id: 't-res-1',
      activity_type: 'status_change',
      new_value: 'In Progress',
      created_at: '2026-12-03T07:00:00.000Z',
    },
  ];

  const saMetrics = computeReopenEventsMetrics(activities, tickets, { year: 2026, role: 'super_admin' });
  assert.equal(saMetrics.totalReopenEvents, 3);
  assert.equal(saMetrics.monthlyTrend[10].reopenEvents, 1);
  assert.equal(saMetrics.monthlyTrend[11].reopenEvents, 2);

  const adminAnalytics = computeReportsAnalytics(tickets, {
    activities,
    role: 'admin',
    companyId: 10,
  });
  assert.equal(adminAnalytics.kpis.totalVolume, 2, 'Reopened ticket must not be double-counted in total');
  assert.equal(adminAnalytics.kpis.reopenedCount, 1);
  assert.equal(adminAnalytics.kpis.totalReopenEvents, 2);
  assert.equal(adminAnalytics.kpis.resolvedCount, 1);

  const mockDashClient = createWorkflowMockClient({ initialTickets: tickets });
  mockDashClient.store.ticket_activity.push(...activities);
  const dash = await fetchDashboardMetrics('super_admin', null, mockDashClient);
  assert.equal(dash.total, 3);
  assert.equal(dash.reopened, 2);
  assert.equal(dash.resolved, 1);
  assert.equal(dash.inProgress, 0);

  assert.match(read('src/pages/admin/AdminDashboard.jsx'), /ReturnedTicketAnalyticsCard/);
  assert.match(read('src/pages/super-admin/SuperAdminDashboard.jsx'), /ReturnedTicketAnalyticsCard/);
  assert.match(read('src/pages/admin/AdminReportsAnalytics.jsx'), /ReturnedTicketAnalyticsCard/);
});
