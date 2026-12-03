/**
 * Linaheim IT Helpdesk — Ticket Processing Lifecycle Test Suite
 *
 * Verifies strict compliance with the Approved Ticket Lifecycle Flowchart:
 * START -> CREATE TICKET -> NEW -> TRIAGE/VALIDATION -> CLASSIFICATION -> PRIORITY ASSIGNMENT ->
 * ASSIGN TO IT -> IN PROGRESS -> DIAGNOSIS/TROUBLESHOOTING -> RESOLVABLE BY IT?
 *   - YES: RESOLVE -> RESOLVED
 *   - NO:  ESCALATE -> VENDOR / APPROVER / MANAGEMENT -> RESOLVED (after escalation work completed)
 * AFTER RESOLVED -> USER CONFIRMED?
 *   - YES: CLOSED
 *   - NO:  REOPEN -> IN PROGRESS
 *
 * Process Button & Lifecycle Requirements:
 * 1. New tickets can be processed by authorized users (enabled).
 * 2. In Progress tickets can continue to be processed (enabled).
 * 3. Resolved tickets must have the Process button disabled.
 * 4. Closed tickets must have the Process button permanently disabled.
 * 5. Reopened tickets must become processable again (enabled).
 * 6. Escalated tickets must follow the escalation process and must not be prematurely marked Resolved.
 * 7. When a ticket is reopened, restore it to the appropriate IT Support queue and allow further work.
 * 8. Prevent duplicate processing, repeated password reset operations, and concurrent requests.
 * 9. Use persisted ticket status as the source of truth.
 * 10. Enforce restrictions on both frontend and backend.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  adminProcessPasswordResetTicketWithClient,
} from '../src/services/authCore.js';

import {
  confirmTicketResolution,
  reopenTicket,
} from '../src/services/ticketService.js';

import {
  submitTicketResolution,
  updateAssignedTicketStatus,
  fetchTechnicianMetrics,
} from '../src/services/itSupportService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

// Helper to create mock database client with lifecycle state tracking
function createLifecycleMockClient({
  callerRole = 'admin',
  callerId = 'adm-001',
  tickets = [],
} = {}) {
  const store = {
    tickets: new Map(tickets.map((t) => [t.id, { ...t }])),
    ticket_activity: [],
    ticket_messages: [],
    notifications: [],
    audit_logs: [],
  };

  const client = {
    auth: {
      admin: {
        updateUserById: async () => ({ data: {}, error: null }),
        listUsers: async () => ({
          data: {
            users: Array.from(store.tickets.values()).map((t) => ({
              id: t.requester_id || 'usr-mock',
              email: t.requester_email || 'emp@linaheim.com',
            })),
          },
          error: null,
        }),
      },
    },
    from: (table) => {
      let selectedFields = '*';
      let whereFilters = {};
      let orderClause = null;
      let limitCount = null;

      const builder = {
        select: (fields) => {
          selectedFields = fields;
          return builder;
        },
        eq: (col, val) => {
          whereFilters[col] = val;
          return builder;
        },
        ilike: (col, val) => {
          whereFilters[col] = String(val).toLowerCase();
          return builder;
        },
        in: (col, vals) => {
          whereFilters[col] = { $in: vals };
          return builder;
        },
        order: (col, opts) => {
          orderClause = { col, ...opts };
          return builder;
        },
        limit: (n) => {
          limitCount = n;
          return builder;
        },
        then: (resolve) => {
          return Promise.resolve({ data: getFilteredRows(), error: null }).then(resolve);
        },
        maybeSingle: async () => {
          const rows = getFilteredRows();
          return { data: rows[0] || null, error: null };
        },
        single: async () => {
          const rows = getFilteredRows();
          if (rows.length === 0) {
            return { data: null, error: { message: 'Row not found', code: 'P0002' } };
          }
          return { data: rows[0], error: null };
        },
        insert: async (records) => {
          const arr = Array.isArray(records) ? records : [records];
          for (const item of arr) {
            const row = { id: `id-${Date.now()}-${Math.random()}`, ...item, created_at: new Date().toISOString() };
            if (!store[table]) store[table] = [];
            store[table].push(row);
          }
          return { data: arr, error: null };
        },
        update: (updates) => {
          return {
            eq: (col, val) => {
              whereFilters[col] = val;
              return {
                eq: (c2, v2) => {
                  whereFilters[c2] = v2;
                  return executeUpdate(updates);
                },
                select: async () => {
                  const updated = executeUpdateSync(updates);
                  return { data: updated, error: null };
                },
                then: (resolve) => resolve(executeUpdate(updates)),
              };
            },
          };
        },
      };

      function getFilteredRows() {
        let items = [];
        if (table === 'tickets') {
          items = Array.from(store.tickets.values());
        } else {
          items = store[table] || [];
        }

        return items.filter((item) => {
          for (const [k, v] of Object.entries(whereFilters)) {
            if (typeof v === 'object' && v?.$in) {
              if (!v.$in.includes(item[k])) return false;
            } else if (String(item[k]).toLowerCase() !== String(v).toLowerCase()) {
              return false;
            }
          }
          return true;
        });
      }

      function executeUpdateSync(updates) {
        const rows = getFilteredRows();
        for (const row of rows) {
          Object.assign(row, updates);
          if (table === 'tickets') {
            store.tickets.set(row.id, row);
          }
        }
        return rows;
      }

      async function executeUpdate(updates) {
        const rows = executeUpdateSync(updates);
        return { data: rows, error: null };
      }

      return builder;
    },
    rpc: async (fnName, args) => {
      if (fnName === 'current_user_role') {
        return { data: callerRole, error: null };
      }
      if (fnName === 'admin_process_password_reset_ticket') {
        const t = store.tickets.get(args.p_ticket_id);
        if (!t) {
          return { data: null, error: { message: 'Ticket not found', code: 'P0002' } };
        }
        if (t.status === 'Resolved') {
          return {
            data: null,
            error: {
              message: 'Cannot process ticket: Ticket is already Resolved. Processing is disabled while awaiting End User confirmation.',
              code: 'ticket_already_resolved',
            },
          };
        }
        if (t.status === 'Closed') {
          return {
            data: null,
            error: {
              message: 'Cannot process ticket: Ticket is permanently Closed.',
              code: 'ticket_closed',
            },
          };
        }
        t.status = 'Resolved';
        t.resolved_at = new Date().toISOString();
        return {
          data: {
            success: true,
            ticket_id: t.id,
            status: 'Resolved',
          },
          error: null,
        };
      }
      return { data: null, error: null };
    },
    functions: {
      invoke: async (fnName, { body }) => {
        if (body?.action === 'reset_password') {
          if (!['super_admin', 'admin'].includes(callerRole)) {
            return {
              data: null,
              error: { message: 'Forbidden', code: '42501' },
            };
          }
          const t = store.tickets.get(body?.ticketId || body?.ticket_id);
          if (t) {
            if (t.status === 'Resolved') {
              return {
                data: null,
                error: {
                  message: 'Cannot process password reset: Ticket is already Resolved. Processing is disabled while awaiting End User confirmation.',
                  code: 'ticket_already_resolved',
                },
              };
            }
            if (t.status === 'Closed') {
              return {
                data: null,
                error: {
                  message: 'Cannot process password reset: Ticket is permanently Closed.',
                  code: 'ticket_closed',
                },
              };
            }
          }
          return { data: { success: true, email: body.email }, error: null };
        }
        return { data: { success: true }, error: null };
      },
    },
  };

  return { client, store };
}

// =============================================================================
// SUITE: TICKET PROCESSING LIFECYCLE & FLOWCHART COMPLIANCE
// =============================================================================

test('1. Process Button Requirement: New tickets can be processed by authorized users', () => {
  const adminDetailsSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/admin/AdminTicketDetails.jsx'),
    'utf8'
  );
  const itWorkspaceSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/it-support/ITSupportTicketWorkspace.jsx'),
    'utf8'
  );

  // In AdminTicketDetails: New status renders active Process Ticket / Process Password Reset button
  assert.match(
    adminDetailsSrc,
    /ticket\.status === 'New' \|\| ticket\.status === 'In Progress' \|\| ticket\.status === 'Reopened'/,
    'AdminTicketDetails must enable Process Password Reset for New, In Progress, Reopened'
  );
  assert.match(
    adminDetailsSrc,
    /canResolve && ticket\.status === 'New'/,
    'AdminTicketDetails must render active Process Ticket for New standard tickets'
  );

  // In ITSupportTicketWorkspace: New status renders Process Ticket (Start Working)
  assert.match(
    itWorkspaceSrc,
    /ticket\.status === 'New'[\s\S]*?Process Ticket \(Start Working\)/,
    'ITSupportTicketWorkspace must render active Process Ticket (Start Working) button for New tickets'
  );
});

test('2. Process Button Requirement: In Progress tickets can continue to be processed', () => {
  const adminDetailsSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/admin/AdminTicketDetails.jsx'),
    'utf8'
  );
  const itWorkspaceSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/it-support/ITSupportTicketWorkspace.jsx'),
    'utf8'
  );

  // Admin: In Progress allows processing
  assert.match(
    adminDetailsSrc,
    /canResolve && ticket\.status === 'In Progress'[\s\S]*?Resolve Ticket/,
    'AdminTicketDetails allows resolving in progress tickets'
  );

  // IT Support: In Progress allows diagnosis, notes, replies, escalation, and resolution
  assert.match(
    itWorkspaceSrc,
    /ticket\.status === 'In Progress'[\s\S]*?Submit Resolution/,
    'ITSupportTicketWorkspace allows submitting resolution for In Progress tickets'
  );
  assert.match(
    itWorkspaceSrc,
    /ticket\.status === 'In Progress'[\s\S]*?Escalate \/ Mark as Pending/,
    'ITSupportTicketWorkspace allows escalating In Progress tickets'
  );
});

test('3. Process Button Requirement: Resolved tickets must have the Process button DISABLED', () => {
  const adminDetailsSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/admin/AdminTicketDetails.jsx'),
    'utf8'
  );
  const itWorkspaceSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/it-support/ITSupportTicketWorkspace.jsx'),
    'utf8'
  );

  // Admin Password Reset: Resolved tickets render disabled Process button with descriptive title
  assert.match(
    adminDetailsSrc,
    /ticket\.status === 'Resolved'[\s\S]*?disabled=\{true\}[\s\S]*?title="Processing is disabled while ticket is Resolved\. Awaiting End User confirmation\."[\s\S]*?Process Password Reset/,
    'AdminTicketDetails must render disabled Process Password Reset button when ticket is Resolved'
  );

  // Admin Standard Ticket: Resolved tickets render disabled Process Ticket button
  assert.match(
    adminDetailsSrc,
    /canResolve && ticket\.status === 'Resolved'[\s\S]*?disabled=\{true\}[\s\S]*?Process Ticket/,
    'AdminTicketDetails must render disabled Process Ticket button when ticket is Resolved'
  );

  // IT Support Workspace: Resolved tickets render disabled Process Ticket button
  assert.match(
    itWorkspaceSrc,
    /ticket\.status === 'Resolved'[\s\S]*?disabled=\{true\}[\s\S]*?title="Processing is disabled while ticket is Resolved\. Awaiting End User confirmation\."[\s\S]*?Process Ticket/,
    'ITSupportTicketWorkspace must render disabled Process Ticket button when ticket is Resolved'
  );
});

test('4. Process Button Requirement: Closed tickets must have the Process button DISABLED PERMANENTLY', () => {
  const adminDetailsSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/admin/AdminTicketDetails.jsx'),
    'utf8'
  );
  const itWorkspaceSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/it-support/ITSupportTicketWorkspace.jsx'),
    'utf8'
  );

  // Admin Password Reset: Closed tickets render permanently disabled Process button
  assert.match(
    adminDetailsSrc,
    /ticket\.status === 'Closed'[\s\S]*?disabled=\{true\}[\s\S]*?title="Processing is permanently disabled for Closed tickets\."[\s\S]*?Process Password Reset/,
    'AdminTicketDetails must render permanently disabled Process button for Closed tickets'
  );

  // Admin Standard Ticket: Closed tickets render permanently disabled Process Ticket button
  assert.match(
    adminDetailsSrc,
    /canResolve && ticket\.status === 'Closed'[\s\S]*?disabled=\{true\}[\s\S]*?title="Processing is permanently disabled for Closed tickets\."[\s\S]*?Process Ticket/,
    'AdminTicketDetails must render permanently disabled Process Ticket button for Closed tickets'
  );

  // IT Support Workspace: Closed tickets render permanently disabled Process Ticket button
  assert.match(
    itWorkspaceSrc,
    /ticket\.status === 'Closed'[\s\S]*?disabled=\{true\}[\s\S]*?title="Processing is permanently disabled for Closed tickets\."[\s\S]*?Process Ticket/,
    'ITSupportTicketWorkspace must render permanently disabled Process Ticket button for Closed tickets'
  );
});

test('5. Process Button Requirement: Reopened tickets must become processable again', () => {
  const adminDetailsSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/admin/AdminTicketDetails.jsx'),
    'utf8'
  );
  const itWorkspaceSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/it-support/ITSupportTicketWorkspace.jsx'),
    'utf8'
  );

  // Admin: Reopened tickets render Process Reopened Ticket button
  assert.match(
    adminDetailsSrc,
    /canResolve && ticket\.status === 'Reopened'[\s\S]*?Process Reopened Ticket/,
    'AdminTicketDetails must allow processing reopened tickets'
  );

  // IT Support Workspace: Reopened tickets render Process Reopened Ticket button
  assert.match(
    itWorkspaceSrc,
    /ticket\.status === 'Reopened'[\s\S]*?Process Reopened Ticket/,
    'ITSupportTicketWorkspace must allow processing reopened tickets'
  );
});

test('6. Escalated tickets must follow the escalation process and must not be prematurely marked Resolved', async () => {
  const { client, store } = createLifecycleMockClient({
    callerRole: 'it_support',
    callerId: 'tech-001',
    tickets: [
      {
        id: 'tkt-escalated-1',
        ticket_number: 'TKT-ESC-001',
        status: 'Pending',
        assigned_to: 'tech-001',
        requester_id: 'usr-001',
      },
    ],
  });

  // Attempting to resolve an escalated ticket without verifying escalation work completion is REJECTED
  const prematureRes = await submitTicketResolution(
    'tkt-escalated-1',
    'tech-001',
    {
      resolutionSummary: 'Attempting to resolve before vendor finishes work.',
      escalationCompleted: false,
    },
    client
  );

  assert.equal(prematureRes.success, false);
  assert.match(prematureRes.error, /Cannot mark escalated ticket as Resolved without verifying/i);

  // Status must remain Pending
  assert.equal(store.tickets.get('tkt-escalated-1').status, 'Pending');

  // Once escalation work is verified (escalationCompleted = true), resolution succeeds
  const validRes = await submitTicketResolution(
    'tkt-escalated-1',
    'tech-001',
    {
      resolutionSummary: 'Vendor completed ISP line repair. Router connectivity restored.',
      escalationCompleted: true,
    },
    client
  );

  assert.equal(validRes.success, true);
  assert.equal(store.tickets.get('tkt-escalated-1').status, 'Pending Resolution');
});

test('7. When a ticket is reopened, restore it to the appropriate IT Support queue and allow further work', async () => {
  const { client, store } = createLifecycleMockClient({
    callerRole: 'it_support',
    callerId: 'tech-001',
    tickets: [
      {
        id: 'tkt-reopen-1',
        ticket_number: 'TKT-REO-001',
        status: 'Resolved',
        assigned_to: 'tech-001',
        requester_id: 'usr-001',
      },
    ],
  });

  // Check metrics before reopening: resolved = 1, inProgress = 0
  const beforeMetrics = await fetchTechnicianMetrics('tech-001', client);
  assert.equal(beforeMetrics.resolved, 1);
  assert.equal(beforeMetrics.inProgress, 0);

  // Requester reopens ticket
  const reopenRes = await reopenTicket('tkt-reopen-1', 'Credentials still giving error code 401 on VPN login.', client);
  assert.equal(reopenRes.success, true);

  // Status updated to In Progress
  const updated = store.tickets.get('tkt-reopen-1');
  assert.equal(updated.status, 'In Progress');

  // In-app notification dispatched to assigned technician
  assert.equal(store.notifications.length, 1);
  assert.equal(store.notifications[0].user_id, 'tech-001');
  assert.equal(store.notifications[0].type, 'ticket_reopened');

  // Ticket activity logged
  assert.equal(store.ticket_activity.length, 1);
  assert.equal(store.ticket_activity[0].activity_type, 'status_change');
  assert.equal(store.ticket_activity[0].old_value, 'Resolved');
  assert.equal(store.ticket_activity[0].new_value, 'In Progress');

  // Metrics reflect restored queue: inProgress includes reopened workload
  const afterMetrics = await fetchTechnicianMetrics('tech-001', client);
  assert.equal(afterMetrics.inProgress, 1);
  assert.equal(afterMetrics.resolved, 0);

  // Technician resumes work on reopened ticket (transitions to In Progress per flowchart)
  const resumeRes = await updateAssignedTicketStatus(
    'tkt-reopen-1',
    'tech-001',
    'In Progress',
    'Investigating VPN certificate issue after requester report.',
    client
  );
  assert.equal(resumeRes.success, true);
  assert.equal(store.tickets.get('tkt-reopen-1').status, 'In Progress');
});

test('8. Backend & Frontend Guards: Resolved tickets reject password reset operations', async () => {
  const { client, store } = createLifecycleMockClient({
    callerRole: 'admin',
    callerId: 'adm-001',
    tickets: [
      {
        id: 'tkt-pwd-resolved',
        ticket_number: 'TKT-PWD-RES',
        status: 'Resolved',
        requester_id: 'usr-001',
        requester_email: 'emp@linaheim.com',
      },
    ],
  });

  // Attempting to execute password reset on an already Resolved ticket is rejected
  const res = await adminProcessPasswordResetTicketWithClient(
    {
      ticketId: 'tkt-pwd-resolved',
      requesterEmail: 'emp@linaheim.com',
      method: 'temporary_password',
      temporaryPassword: 'TempPassword123!',
      verifiedIdentity: true,
    },
    client
  );

  assert.ok(res.error, 'Must return error for Resolved ticket');
  assert.equal(res.error.code, 'ticket_already_resolved');
  assert.match(res.error.message, /already Resolved/i);
});

test('9. Backend & Frontend Guards: Closed tickets permanently reject password reset operations', async () => {
  const { client, store } = createLifecycleMockClient({
    callerRole: 'admin',
    callerId: 'adm-001',
    tickets: [
      {
        id: 'tkt-pwd-closed',
        ticket_number: 'TKT-PWD-CLS',
        status: 'Closed',
        requester_id: 'usr-001',
        requester_email: 'emp@linaheim.com',
      },
    ],
  });

  // Attempting to execute password reset on a Closed ticket is rejected
  const res = await adminProcessPasswordResetTicketWithClient(
    {
      ticketId: 'tkt-pwd-closed',
      requesterEmail: 'emp@linaheim.com',
      method: 'temporary_password',
      temporaryPassword: 'TempPassword123!',
      verifiedIdentity: true,
    },
    client
  );

  assert.ok(res.error, 'Must return error for Closed ticket');
  assert.equal(res.error.code, 'ticket_closed');
  assert.match(res.error.message, /permanently Closed/i);
});

test('10. Edge Function & SQL Guards: Server-side status checks prevent duplicate and unauthorized resets', () => {
  // Edge Function inspection
  const edgeFnSrc = fs.readFileSync(
    path.join(projectRoot, 'supabase/functions/admin-provision-user/index.ts'),
    'utf8'
  );
  assert.match(
    edgeFnSrc,
    /targetTicketId[\s\S]*?ticketRecord\.status === 'Resolved'[\s\S]*?ticket_already_resolved/,
    'Edge function must reject password reset when target ticket is Resolved'
  );
  assert.match(
    edgeFnSrc,
    /targetTicketId[\s\S]*?ticketRecord\.status === 'Closed'[\s\S]*?ticket_closed/,
    'Edge function must reject password reset when target ticket is Closed'
  );

  // SQL Migration 17 inspection
  const migration17Src = fs.readFileSync(
    path.join(projectRoot, 'database/supabase/17_custom_password_reset_workflow.sql'),
    'utf8'
  );
  assert.match(
    migration17Src,
    /IF v_ticket\.status = 'Resolved' THEN[\s\S]*?RAISE EXCEPTION[\s\S]*?already Resolved/,
    'PostgreSQL RPC must guard against processing tickets that are already Resolved'
  );
  assert.match(
    migration17Src,
    /ELSIF v_ticket\.status = 'Closed' THEN[\s\S]*?RAISE EXCEPTION[\s\S]*?permanently Closed/,
    'PostgreSQL RPC must guard against processing tickets that are permanently Closed'
  );
});

test('11. Password Reset Modal: Status checks and concurrency locks prevent duplicate executions', () => {
  const modalSrc = fs.readFileSync(
    path.join(projectRoot, 'src/components/tickets/PasswordResetProcessModal.jsx'),
    'utf8'
  );

  // Verifies status guard in handleExecuteReset
  assert.match(
    modalSrc,
    /ticket\?\.status === 'Resolved'[\s\S]*?already Resolved/,
    'Modal must block execution if ticket is Resolved'
  );
  assert.match(
    modalSrc,
    /ticket\?\.status === 'Closed'[\s\S]*?permanently Closed/,
    'Modal must block execution if ticket is Closed'
  );

  // Verifies isProcessing concurrency lock
  assert.match(
    modalSrc,
    /if \(isProcessing \|\| isProcessingRef\.current\) return;/,
    'Modal must have concurrency guard against concurrent or repeated clicks'
  );
  assert.match(
    modalSrc,
    /isProcessingRef\.current = true;[\s\S]*?setIsProcessing\(true\);/,
    'Modal must lock execution flag synchronously'
  );

  // Verifies disabled buttons when ticket is not processable
  assert.match(
    modalSrc,
    /const isTicketProcessable = ticket\?\.status !== 'Resolved' && ticket\?\.status !== 'Closed';/,
    'Modal must compute authoritative isTicketProcessable boolean'
  );
});

test('12. End-User Confirmation resolves ticket; IT Support cannot resolve on behalf of End User', async () => {
  const { client, store } = createLifecycleMockClient({
    callerRole: 'end_user',
    callerId: 'usr-001',
    tickets: [
      {
        id: 'tkt-confirm-1',
        ticket_number: 'TKT-CONF-001',
        status: 'Pending Resolution',
        assigned_to: 'tech-001',
        requester_id: 'usr-001',
      },
    ],
  });

  // End-User confirms resolution -> Transitions to final status Resolved
  const confirmRes = await confirmTicketResolution('tkt-confirm-1', client);
  assert.equal(confirmRes.success, true);
  assert.equal(store.tickets.get('tkt-confirm-1').status, 'Resolved');

  // Verify notification sent to technician
  assert.equal(store.notifications.length, 1);
  assert.equal(store.notifications[0].user_id, 'tech-001');
  assert.equal(store.notifications[0].type, 'ticket_resolved');

  // IT Support cannot directly confirm tickets on behalf of End User
  await assert.rejects(
    async () => {
      await confirmTicketResolution(
        'tkt-confirm-1',
        { callerId: 'tech-001', callerRole: 'it_support' },
        client
      );
    },
    /Forbidden.*IT Support cannot confirm resolution/i
  );
});

test('13. Zero Plaintext Passwords exposed in messages, logs, or storage', () => {
  const authCoreSrc = fs.readFileSync(
    path.join(projectRoot, 'src/services/authCore.js'),
    'utf8'
  );
  const itSupportSrc = fs.readFileSync(
    path.join(projectRoot, 'src/services/itSupportService.js'),
    'utf8'
  );

  // In authCore, ticket messages must never insert plaintext password
  assert.doesNotMatch(
    authCoreSrc,
    /body: `.*?password.*?:\s*\$\{effectivePassword\}/i,
    'Plaintext password must not be logged in ticket_messages'
  );

  // In itSupportService, zero password references
  assert.doesNotMatch(
    itSupportSrc,
    /temporaryPassword/i,
    'IT Support service must not manipulate raw password credentials'
  );
});
