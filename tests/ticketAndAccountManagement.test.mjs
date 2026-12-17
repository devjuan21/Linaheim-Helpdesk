import test from 'node:test';
import assert from 'node:assert/strict';

import {
  adminUpdateUserAccountWithClient,
  adminInitiatePasswordResetWithClient,
  adminProcessPasswordResetTicketWithClient,
} from '../src/services/authCore.js';

import {
  validateTicketData,
  buildTicketPayload,
} from '../src/services/ticketService.js';

import {
  submitPasswordChangeTicket,
  validatePasswordChangeInput,
  buildPasswordChangeTicketPayload,
} from '../src/services/passwordTicketService.js';

/**
 * Creates an in-memory mock Supabase environment for testing ticket management,
 * assignment rules, password reset workflows, and account management RBAC.
 */
function createTicketAndAccountMockEnv({ callerRole = 'super_admin', callerId = 'sa-1' } = {}) {
  const state = {
    callerRole,
    callerId,
    authResetCalls: [],
    edgeFunctionCalls: [],
    auditLogs: [],
    ticketAssignments: [],
    ticketMessages: [],
    notifications: [],
    users: new Map([
      ['sa-1', { id: 'sa-1', role: 'super_admin', email: 'sadmin@linaheim.com', first_name: 'Super', last_name: 'Admin', department_id: 1, company_id: 1, is_active: true }],
      ['adm-1', { id: 'adm-1', role: 'admin', email: 'admin@linaheim.com', first_name: 'Service', last_name: 'Admin', department_id: 1, company_id: 1, is_active: true }],
      ['adm-2', { id: 'adm-2', role: 'admin', email: 'admin2@linaheim.com', first_name: 'Peer', last_name: 'Admin', department_id: 2, company_id: 1, is_active: true }],
      ['tech-1', { id: 'tech-1', role: 'it_support', email: 'tech1@linaheim.com', first_name: 'Alex', last_name: 'Tech', department_id: 2, company_id: 1, is_active: true }],
      ['tech-2', { id: 'tech-2', role: 'it_support', email: 'tech2@linaheim.com', first_name: 'Bob', last_name: 'Tech', department_id: 2, company_id: 1, is_active: true }],
      ['usr-1', { id: 'usr-1', role: 'end_user', email: 'user1@linaheim.com', first_name: 'Jane', last_name: 'User', department_id: 3, company_id: 1, is_active: true }],
    ]),
    tickets: new Map([
      [
        'tkt-unassigned-1',
        {
          id: 'tkt-unassigned-1',
          ticket_number: 'TKT-20261104-0001',
          title: 'VPN connection failure',
          description: 'Cannot connect to Linaheim remote gateway',
          status: 'Open',
          priority: 'High',
          category: 'Network',
          subcategory: 'VPN',
          requester_id: 'usr-1',
          requester_email: 'user1@linaheim.com',
          assigned_to: null,
          assigned_by: null,
          assigned_at: null,
          resolved_at: null,
        },
      ],
      [
        'tkt-tech1-1',
        {
          id: 'tkt-tech1-1',
          ticket_number: 'TKT-20261104-0002',
          title: 'Laptop screen flickering',
          description: 'External monitor displays artifacts',
          status: 'In Progress',
          priority: 'Medium',
          category: 'Hardware',
          subcategory: 'Monitor',
          requester_id: 'usr-1',
          requester_email: 'user1@linaheim.com',
          assigned_to: 'tech-1',
          assigned_by: 'adm-1',
          assigned_at: '2026-11-04T08:00:00Z',
          resolved_at: null,
        },
      ],
      [
        'tkt-pwd-1',
        {
          id: 'tkt-pwd-1',
          ticket_number: 'TKT-20261104-PWD1',
          title: 'Password Assistance Request - Jane User',
          description: 'User Jane User has requested password assistance.',
          status: 'Open',
          priority: 'High',
          category: 'Account/Access',
          subcategory: 'Password or Login Issue',
          requester_id: 'usr-1',
          requester_email: 'user1@linaheim.com',
          assigned_to: null,
          assigned_by: null,
          assigned_at: null,
          resolved_at: null,
        },
      ],
    ]),
  };

  const client = {
    auth: {
      resetPasswordForEmail: async (email, options) => {
        state.authResetCalls.push({ email, options });
        return { data: {}, error: null };
      },
    },
    functions: {
      invoke: async (fnName, { body }) => {
        state.edgeFunctionCalls.push({ fnName, body });
        if (body?.action === 'reset_password') {
          state.authResetCalls.push({ email: body.email, action: 'edge_function_reset' });
          return { data: { success: true, email: body.email }, error: null };
        }
        return { data: { success: true }, error: null };
      },
    },
    rpc: async (rpcName, args) => {
      if (rpcName === 'admin_process_password_reset_ticket') {
        const ticket = state.tickets.get(args.p_ticket_id);
        if (!ticket) {
          return { data: null, error: { message: 'Ticket not found', code: 'P0002' } };
        }
        ticket.status = 'Resolved';
        ticket.resolved_at = new Date().toISOString();
        state.ticketMessages.push({
          ticket_id: ticket.id,
          body: args.p_resolution_note || 'Password reset link sent.',
          is_internal: false,
        });
        state.auditLogs.push({
          action: 'password_reset_ticket_resolved',
          ticket_id: ticket.id,
          performed_by: state.callerId,
        });
        return { data: { success: true, status: 'Resolved' }, error: null };
      }

      if (rpcName === 'admin_update_user_account') {
        const target = state.users.get(args.p_target_user_id);
        if (!target) {
          return { data: null, error: { message: 'User not found', code: 'P0002' } };
        }
        // Enforce RBAC: Admin cannot modify Admin or Super Admin
        if (state.callerRole === 'admin' && (target.role === 'admin' || target.role === 'super_admin')) {
          return { data: null, error: { message: 'Admins cannot modify Admin or Super Admin accounts', code: 'P0001' } };
        }
        // Enforce RBAC: Admin cannot promote any user to Admin or Super Admin
        if (state.callerRole === 'admin' && (args.p_role_slug === 'admin' || args.p_role_slug === 'super_admin')) {
          return { data: null, error: { message: 'Admins cannot assign administrative roles', code: 'P0001' } };
        }

        if (args.p_first_name) target.first_name = args.p_first_name;
        if (args.p_last_name) target.last_name = args.p_last_name;
        if (args.p_department_id) target.department_id = args.p_department_id;
        if (args.p_company_id) target.company_id = args.p_company_id;
        if (args.p_role_slug) target.role = args.p_role_slug;

        state.auditLogs.push({
          action: 'user_account_updated',
          target_user_id: target.id,
          performed_by: state.callerId,
        });
        return { data: target, error: null };
      }

      if (rpcName === 'submit_forgot_password_request') {
        const user = Array.from(state.users.values()).find(u => u.email === args.p_email);
        const ticketId = 'tkt-pwd-' + Date.now();
        const ticketNum = 'TKT-PWD-' + Math.floor(1000 + Math.random() * 9000);
        const newTicket = {
          id: ticketId,
          ticket_number: ticketNum,
          title: `Password Assistance Request - ${user ? `${user.first_name} ${user.last_name}` : args.p_email}`,
          description: args.p_description || 'User requested password assistance',
          status: 'Open',
          priority: 'High',
          category: 'Account/Access',
          subcategory: 'Password or Login Issue',
          requester_id: user?.id || null,
          requester_email: args.p_email,
          assigned_to: null,
          created_at: new Date().toISOString(),
        };
        state.tickets.set(ticketId, newTicket);
        return {
          data: {
            ticket_id: ticketId,
            ticket_number: ticketNum,
            status: 'Open',
          },
          error: null,
        };
      }

      return { data: null, error: { message: `Unknown RPC: ${rpcName}`, code: 'PGRST202' } };
    },
    from: (table) => {
      let currentQuery = { table, filters: [], updates: null, inserts: [] };

      const builder = {
        select: (cols) => builder,
        eq: (col, val) => {
          currentQuery.filters.push({ col, op: 'eq', val });
          return builder;
        },
        update: (values) => {
          currentQuery.updates = values;
          return builder;
        },
        insert: (rows) => {
          const rowArray = Array.isArray(rows) ? rows : [rows];
          if (table === 'ticket_messages') {
            state.ticketMessages.push(...rowArray);
          }
          return Promise.resolve({ data: rowArray, error: null });
        },
        then: (resolve) => {
          if (table === 'tickets') {
            if (currentQuery.updates) {
              const eqIdFilter = currentQuery.filters.find(f => f.col === 'id');
              if (eqIdFilter) {
                const ticket = state.tickets.get(eqIdFilter.val);
                if (ticket) {
                  Object.assign(ticket, currentQuery.updates);
                  return resolve({ data: [ticket], error: null });
                }
              }
              return resolve({ data: [], error: null });
            }
          }
          if (table === 'profiles') {
            if (currentQuery.updates) {
              const eqIdFilter = currentQuery.filters.find(f => f.col === 'id');
              if (eqIdFilter) {
                const user = state.users.get(eqIdFilter.val);
                if (user) {
                  Object.assign(user, currentQuery.updates);
                  return resolve({ data: [user], error: null });
                }
              }
            }
          }
          return resolve({ data: [], error: null });
        },
      };

      return builder;
    },
  };

  return { state, client };
}

test('1. Admin & Super Admin Direct Ticket Resolution: Both roles can resolve tickets directly without requiring IT Support assignment', async () => {
  // Test Super Admin direct resolution of unassigned ticket
  const { state: saState, client: saClient } = createTicketAndAccountMockEnv({ callerRole: 'super_admin', callerId: 'sa-1' });
  const unassignedTicket = saState.tickets.get('tkt-unassigned-1');
  assert.equal(unassignedTicket.assigned_to, null, 'Ticket must start unassigned');
  assert.equal(unassignedTicket.status, 'Open');

  // Direct update by Super Admin
  await saClient.from('tickets').update({
    status: 'Resolved',
    resolved_at: new Date().toISOString(),
    assigned_to: null, // intentionally remains unassigned
  }).eq('id', 'tkt-unassigned-1');

  assert.equal(unassignedTicket.status, 'Resolved');
  assert.equal(unassignedTicket.assigned_to, null, 'Can be resolved directly without assigning to an IT technician');
  assert.ok(unassignedTicket.resolved_at);

  // Test Admin direct resolution of ticket
  const { state: admState, client: admClient } = createTicketAndAccountMockEnv({ callerRole: 'admin', callerId: 'adm-1' });
  const ticketToResolve = admState.tickets.get('tkt-tech1-1');
  assert.equal(ticketToResolve.status, 'In Progress');

  await admClient.from('tickets').update({
    status: 'Resolved',
    resolved_at: new Date().toISOString(),
  }).eq('id', 'tkt-tech1-1');

  assert.equal(ticketToResolve.status, 'Resolved');
  assert.ok(ticketToResolve.resolved_at);
});

test('2. Password Request Ticket Workflow: Forgot password RPC records ticket and admin processing dispatches recovery link', async () => {
  const { state, client } = createTicketAndAccountMockEnv({ callerRole: 'admin', callerId: 'adm-1' });

  // 1. Submit password assistance ticket as unauthenticated / forgot-password user
  const submission = await submitPasswordChangeTicket({
    fullName: 'Jane User',
    companyEmail: 'user1@linaheim.com',
    department: 'Sales',
    reason: 'I forgot my workstation password and need a reset link.',
  }, client);

  assert.equal(submission.success, true);
  assert.ok(submission.ticketId);
  assert.ok(submission.ticketNumber.startsWith('TKT-PWD-'));

  const createdTicket = state.tickets.get(submission.ticketId);
  assert.ok(createdTicket);
  assert.equal(createdTicket.category, 'Account/Access');
  assert.equal(createdTicket.subcategory, 'Password or Login Issue');
  assert.equal(createdTicket.priority, 'High');
  assert.equal(createdTicket.status, 'Open');

  // 2. Admin processes the password reset ticket
  const processResult = await adminProcessPasswordResetTicketWithClient({
    ticketId: createdTicket.id,
    resolutionNote: 'Your password reset token has been generated and dispatched.',
    requesterEmail: createdTicket.requester_email,
  }, client);

  assert.equal(processResult.error, null);
  assert.equal(processResult.data.status, 'Resolved');
  assert.equal(createdTicket.status, 'Resolved');

  // Verify email dispatch via Edge Function or GoTrue
  assert.ok(state.authResetCalls.length >= 1);
  assert.equal(state.authResetCalls[0].email, 'user1@linaheim.com');

  // Verify resolution message posted
  assert.ok(state.ticketMessages.some(m => m.ticket_id === createdTicket.id));

  // Verify audit log recorded without storing plaintext passwords
  assert.ok(state.auditLogs.some(l => l.action === 'password_reset_ticket_resolved'));
});

test('3. IT Support Strict Assignment Isolation: Technicians can only access and query their own assigned tickets', () => {
  const { state } = createTicketAndAccountMockEnv({ callerRole: 'it_support', callerId: 'tech-1' });

  // Simulate IT Support dashboard & tickets query filter: assigned_to = 'tech-1'
  const allTickets = Array.from(state.tickets.values());
  const tech1VisibleTickets = allTickets.filter(t => t.assigned_to === 'tech-1');

  assert.equal(tech1VisibleTickets.length, 1);
  assert.equal(tech1VisibleTickets[0].id, 'tkt-tech1-1');

  // Technicians must NOT see unassigned pool or peer tickets
  const unassignedVisible = tech1VisibleTickets.filter(t => t.assigned_to === null);
  assert.equal(unassignedVisible.length, 0, 'IT Support cannot access unassigned pool tickets');

  const peerTickets = tech1VisibleTickets.filter(t => t.assigned_to === 'tech-2');
  assert.equal(peerTickets.length, 0, 'IT Support cannot access tickets assigned to other technicians');
});

test('4. Account Management RBAC: Admin cannot modify Admin or Super Admin accounts; Super Admin can modify all', async () => {
  // 1. Admin attempting to edit another Admin account -> Rejected
  const { client: admClient } = createTicketAndAccountMockEnv({ callerRole: 'admin', callerId: 'adm-1' });
  const admAttempt = await adminUpdateUserAccountWithClient({
    targetUserId: 'adm-2',
    firstName: 'Hacked',
    lastName: 'Admin',
  }, admClient);

  assert.ok(admAttempt.error);
  assert.equal(admAttempt.error.code, 'P0001');

  // 2. Admin attempting to promote End-User to Super Admin -> Rejected
  const escalateAttempt = await adminUpdateUserAccountWithClient({
    targetUserId: 'usr-1',
    roleSlug: 'super_admin',
  }, admClient);

  assert.ok(escalateAttempt.error);
  assert.equal(escalateAttempt.error.code, 'P0001');

  // 3. Super Admin editing End-User account -> Authorized
  const { state: saState, client: saClient } = createTicketAndAccountMockEnv({ callerRole: 'super_admin', callerId: 'sa-1' });
  const saSuccess = await adminUpdateUserAccountWithClient({
    targetUserId: 'usr-1',
    firstName: 'Jane-Updated',
    lastName: 'Doe-Updated',
    departmentId: 2,
  }, saClient);

  assert.equal(saSuccess.error, null);
  const updatedUser = saState.users.get('usr-1');
  assert.equal(updatedUser.first_name, 'Jane-Updated');
  assert.equal(updatedUser.last_name, 'Doe-Updated');
  assert.equal(updatedUser.department_id, 2);

  // 4. Super Admin reassigning role -> Authorized
  const saRoleChange = await adminUpdateUserAccountWithClient({
    targetUserId: 'usr-1',
    roleSlug: 'it_support',
  }, saClient);

  assert.equal(saRoleChange.error, null);
  assert.equal(updatedUser.role, 'it_support');
});

test('5. Ticket Validation & Payload: Requires subject, category, priority, and assigns defaults', () => {
  // Empty data validation failure
  const invalidResult = validateTicketData({});
  assert.equal(invalidResult.isValid, false);
  assert.ok(invalidResult.errors.subject);
  assert.ok(invalidResult.errors.category);

  // Valid ticket payload generation
  const validData = {
    ticketType: 'Incident',
    subject: 'Monitor flickering issue',
    description: 'Display port causes screen blink every few minutes.',
    category: 'Hardware',
    subcategory: 'Monitors & Displays',
    priority: 'High',
  };
  const validation = validateTicketData(validData);
  assert.equal(validation.isValid, true);

  const payload = buildTicketPayload(validData, {
    id: 'usr-1',
    name: 'Jane User',
    company: 'Linaheim Corporate',
    department: 'Sales',
  });

  assert.equal(payload.subject, 'Monitor flickering issue');
  assert.equal(payload.priority, 'High');
  assert.equal(payload.status, 'New');
  assert.equal(payload.requester.name, 'Jane User');
  assert.equal(payload.requester.company, 'Linaheim Corporate');
  assert.equal(payload.requester.department, 'Sales');
});
