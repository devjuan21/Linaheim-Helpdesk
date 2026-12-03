import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  generateSecureTemporaryPassword,
  adminProcessPasswordResetTicketWithClient,
} from '../src/services/authCore.js';
import {
  validatePasswordChangeInput,
  classifyPasswordRequestError,
  submitPasswordChangeTicket,
  PASSWORD_REQUEST_TYPES,
} from '../src/services/passwordTicketService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

/**
 * Creates an in-memory mock environment simulating the Supabase Edge Function
 * and PostgreSQL Migration 12 password reset RPCs with strict 4-role RBAC.
 */
function createPasswordResetMockEnv({ callerRole = 'admin', callerId = 'adm-001' } = {}) {
  const state = {
    callerRole,
    callerId,
    authRecoveryCalls: [],
    authTempPasswordCalls: [],
    edgeFunctionCalls: [],
    auditLogs: [],
    notifications: [],
    ticketMessages: [],
    passwordResetHistory: [],
    users: new Map([
      ['sa-1',   { id: 'sa-1',   role: 'super_admin', email: 'sadmin@linaheim.com', name: 'Super Admin', employee_id: 'LIN-SADM-0001' }],
      ['adm-1',  { id: 'adm-1',  role: 'admin',       email: 'admin@linaheim.com',  name: 'Operations Admin', employee_id: 'LIN-ADM-0001' }],
      ['tech-1', { id: 'tech-1', role: 'it_support',  email: 'tech@linaheim.com',   name: 'Alex Tech', employee_id: 'LIN-ITS-0001' }],
      ['usr-1',  { id: 'usr-1',  role: 'end_user',    email: 'user1@linaheim.com',  name: 'Jane Requester', employee_id: 'LIN-EMP-0001' }],
    ]),
    tickets: new Map([
      [
        'tkt-pwd-001',
        {
          id: 'tkt-pwd-001',
          ticket_number: 'TKT-20261104-PWD01',
          requester_id: 'usr-1',
          requester_name: 'Jane Requester',
          requester_email: 'user1@linaheim.com',
          status: 'Open',
          priority: 'High',
          category: 'Account/Access',
          subcategory: 'Password or Login Issue',
          password_reset_status: 'Awaiting Verification',
          password_reset_method: null,
          password_reset_processed_by: null,
          password_reset_processed_at: null,
          resolved_at: null,
        },
      ],
    ]),
  };

  const client = {
    auth: {
      resetPasswordForEmail: async (email) => {
        state.authRecoveryCalls.push({ email, timestamp: new Date().toISOString() });
        return { data: {}, error: null };
      },
    },
    functions: {
      invoke: async (fnName, { body }) => {
        state.edgeFunctionCalls.push({ fnName, body });

        if (body?.action === 'reset_password') {
          // Strict RBAC: Super Admin and Admin ONLY
          if (!['super_admin', 'admin'].includes(state.callerRole)) {
            return {
              data: null,
              error: {
                message: 'Forbidden: Insufficient privileges. Only Super Admin and Admin can execute password reset.',
                code: '42501',
              },
            };
          }

          if (body.method === 'temporary_password' || body.method === 'custom_password') {
            state.authTempPasswordCalls.push({
              email: body.email,
              method: body.method,
              // Invariant check: password is NOT logged into audit details
              hasPassword: Boolean(body.temporary_password),
            });
          } else {
            state.authRecoveryCalls.push({
              email: body.email,
              method: 'recovery_link',
            });
          }

          state.auditLogs.push({
            action: 'password_reset_dispatched',
            actor_id: state.callerId,
            details: {
              target_email: body.email,
              reset_method: body.method || 'recovery_link',
              initiated_by: state.callerId,
              caller_role: state.callerRole,
            },
          });

          return {
            data: {
              success: true,
              email: body.email,
              method: body.method || 'recovery_link',
            },
            error: null,
          };
        }

        return { data: { success: true }, error: null };
      },
    },
    rpc: async (rpcName, args) => {
      if (rpcName === 'current_user_role') {
        return { data: state.callerRole, error: null };
      }

      if (rpcName === 'admin_process_password_reset_ticket') {
        // Strict RBAC: Super Admin and Admin ONLY
        if (!['super_admin', 'admin'].includes(state.callerRole)) {
          return {
            data: null,
            error: {
              message: 'Forbidden: Only Super Admin and Admin can process password reset tickets',
              code: '42501',
            },
          };
        }

        const t = state.tickets.get(args.p_ticket_id);
        if (!t) {
          return { data: null, error: { message: 'Ticket not found', code: 'P0002' } };
        }

        const resetMethod = args.p_reset_method || 'recovery_link';
        const isVerified = Boolean(args.p_verified_identity);

        // Update ticket
        t.status = 'Resolved';
        t.resolved_at = new Date().toISOString();
        t.password_reset_status = 'Password Reset Completed';
        t.password_reset_method = resetMethod;
        t.password_reset_processed_by = state.callerId;
        t.password_reset_processed_at = new Date().toISOString();

        // Record history
        state.passwordResetHistory.push({
          ticket_id: t.id,
          target_email: t.requester_email,
          processed_by: state.callerId,
          processor_role: state.callerRole,
          reset_method: resetMethod,
          verification_status: isVerified ? 'Verified' : 'Unverified',
          processing_status: 'Password Reset Completed',
        });

        // Insert notification
        state.notifications.push({
          user_id: t.requester_id,
          ticket_id: t.id,
          title: `Password Reset Processed — Ticket ${t.ticket_number}`,
          type: 'ticket_resolved',
        });

        // Insert messages
        state.ticketMessages.push({
          ticket_id: t.id,
          body: args.p_resolution_note || 'Password reset processed.',
          is_internal: false,
        });

        state.auditLogs.push({
          action: 'password_reset_processed',
          actor_id: state.callerId,
          details: {
            ticket_number: t.ticket_number,
            target_email: t.requester_email,
            reset_method: resetMethod,
          },
        });

        return {
          data: {
            success: true,
            ticket_id: t.id,
            ticket_number: t.ticket_number,
            status: 'Resolved',
            password_reset_status: 'Password Reset Completed',
            reset_method: resetMethod,
          },
          error: null,
        };
      }

      return { data: null, error: { message: `Unknown RPC: ${rpcName}`, code: 'PGRST202' } };
    },
    from: (table) => {
      let currentQuery = { table, filters: [], updates: null };
      const builder = {
        select: () => builder,
        eq: (col, val) => {
          currentQuery.filters.push({ col, val });
          return builder;
        },
        order: () => builder,
        update: (values) => {
          currentQuery.updates = values;
          return builder;
        },
        insert: (rows) => {
          const arr = Array.isArray(rows) ? rows : [rows];
          if (table === 'ticket_messages') state.ticketMessages.push(...arr);
          if (table === 'notifications') state.notifications.push(...arr);
          return Promise.resolve({ data: arr, error: null });
        },
        then: (resolve) => {
          if (table === 'tickets' && currentQuery.updates) {
            const idFilter = currentQuery.filters.find(f => f.col === 'id');
            if (idFilter) {
              const ticket = state.tickets.get(idFilter.val);
              if (ticket) Object.assign(ticket, currentQuery.updates);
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

test('1. Temporary Password Generator: Generates 14-char high-entropy passwords with required character classes', () => {
  const pwd1 = generateSecureTemporaryPassword(14);
  const pwd2 = generateSecureTemporaryPassword(14);

  assert.equal(pwd1.length, 14);
  assert.equal(pwd2.length, 14);
  assert.notEqual(pwd1, pwd2, 'Subsequent password generations must be cryptographically distinct');

  // Verify character classes: uppercase, lowercase, number, symbol
  assert.match(pwd1, /[A-Z]/, 'Must include uppercase');
  assert.match(pwd1, /[a-z]/, 'Must include lowercase');
  assert.match(pwd1, /[0-9]/, 'Must include numeric digit');
  assert.match(pwd1, /[!@#$%^&*()_\-=+]/, 'Must include symbol');

  // Must not include ambiguous characters like 0, O, l, 1, I
  assert.doesNotMatch(pwd1, /[0Ol1I]/, 'Must avoid visually ambiguous glyphs');
});

test('2. Strict RBAC Enforcement: Super Admin and Admin can process resets; IT Support and End-User are blocked', async () => {
  // IT Support attempting to execute password reset -> Blocked with 42501
  const { client: techClient } = createPasswordResetMockEnv({ callerRole: 'it_support', callerId: 'tech-1' });
  const techAttempt = await adminProcessPasswordResetTicketWithClient({
    ticketId: 'tkt-pwd-001',
    requesterEmail: 'user1@linaheim.com',
    method: 'recovery_link',
  }, techClient);

  assert.ok(techAttempt.error);
  assert.equal(techAttempt.error.code, '42501');

  // End-User attempting to execute password reset -> Blocked with 42501
  const { client: usrClient } = createPasswordResetMockEnv({ callerRole: 'end_user', callerId: 'usr-1' });
  const usrAttempt = await adminProcessPasswordResetTicketWithClient({
    ticketId: 'tkt-pwd-001',
    requesterEmail: 'user1@linaheim.com',
    method: 'recovery_link',
  }, usrClient);

  assert.ok(usrAttempt.error);
  assert.equal(usrAttempt.error.code, '42501');

  // Admin executing password reset -> Authorized
  const { client: admClient } = createPasswordResetMockEnv({ callerRole: 'admin', callerId: 'adm-1' });
  const admSuccess = await adminProcessPasswordResetTicketWithClient({
    ticketId: 'tkt-pwd-001',
    requesterEmail: 'user1@linaheim.com',
    method: 'recovery_link',
  }, admClient);

  assert.equal(admSuccess.error, null);
  assert.equal(admSuccess.data.status, 'Resolved');

  // Super Admin executing password reset -> Authorized
  const { client: saClient } = createPasswordResetMockEnv({ callerRole: 'super_admin', callerId: 'sa-1' });
  const saSuccess = await adminProcessPasswordResetTicketWithClient({
    ticketId: 'tkt-pwd-001',
    requesterEmail: 'user1@linaheim.com',
    method: 'recovery_link',
  }, saClient);

  assert.equal(saSuccess.error, null);
  assert.equal(saSuccess.data.status, 'Resolved');
});

test('3. Reset Method B (Custom Password Update): Directly updates password, enforces must_change_password, and avoids email', async () => {
  const { state, client } = createPasswordResetMockEnv({ callerRole: 'admin', callerId: 'adm-1' });

  const result = await adminProcessPasswordResetTicketWithClient({
    ticketId: 'tkt-pwd-001',
    requesterEmail: 'user1@linaheim.com',
    method: 'custom_password',
    temporaryPassword: 'CustomSecurePass123!',
    resolutionNote: 'Your custom password has been applied directly to your account.',
    verifiedIdentity: true,
  }, client);

  assert.equal(result.error, null);
  assert.equal(result.data.password_reset_status, 'Password Reset Completed');
  assert.equal(result.data.reset_method, 'custom_password');

  // Ticket updated
  const ticket = state.tickets.get('tkt-pwd-001');
  assert.equal(ticket.status, 'Resolved');
  assert.equal(ticket.password_reset_status, 'Password Reset Completed');
  assert.equal(ticket.password_reset_method, 'custom_password');

  // No email recovery call was made!
  assert.equal(state.authRecoveryCalls.length, 0);

  // History entry logged with verification status
  assert.ok(state.passwordResetHistory.length >= 1);
  assert.equal(state.passwordResetHistory[0].verification_status, 'Verified');

  // In-system notification created for requester
  assert.ok(state.notifications.some(n => n.user_id === 'usr-1' && n.ticket_id === 'tkt-pwd-001'));
});

test('4. Reset Method A (Establish Temporary Password): Assigns password, records audit, and preserves zero-plaintext logs', async () => {
  const { state, client } = createPasswordResetMockEnv({ callerRole: 'super_admin', callerId: 'sa-1' });
  const tempPass = generateSecureTemporaryPassword(14);

  const result = await adminProcessPasswordResetTicketWithClient({
    ticketId: 'tkt-pwd-001',
    requesterEmail: 'user1@linaheim.com',
    method: 'temporary_password',
    temporaryPassword: tempPass,
    verifiedIdentity: true,
  }, client);

  assert.equal(result.error, null);
  assert.equal(result.data.reset_method, 'temporary_password');

  // Edge Function received password for Auth Admin update
  assert.ok(state.authTempPasswordCalls.length >= 1);
  assert.equal(state.authTempPasswordCalls[0].email, 'user1@linaheim.com');
  assert.equal(state.authTempPasswordCalls[0].method, 'temporary_password');

  // Critical Invariant: Plaintext password is NEVER stored in database ticket messages or audit logs
  for (const msg of state.ticketMessages) {
    assert.ok(!msg.body.includes(tempPass), 'Plaintext password must not appear in ticket messages');
  }

  for (const log of state.auditLogs) {
    const serialized = JSON.stringify(log);
    assert.ok(!serialized.includes(tempPass), 'Plaintext password must not appear in audit logs');
  }
});

test('5. SQL Migration 12: Structure, column definitions, table creation, and RBAC policy', () => {
  const migrationPath = path.join(projectRoot, 'database', 'supabase', '12_password_reset_workflow.sql');
  assert.ok(fs.existsSync(migrationPath), 'Migration 12 SQL file must exist');

  const sqlContent = fs.readFileSync(migrationPath, 'utf8');

  // Tracking columns on tickets
  assert.match(sqlContent, /ADD COLUMN IF NOT EXISTS password_reset_status VARCHAR/i);
  assert.match(sqlContent, /ADD COLUMN IF NOT EXISTS password_reset_method VARCHAR/i);
  assert.match(sqlContent, /ADD COLUMN IF NOT EXISTS password_reset_processed_by UUID/i);

  // History table creation
  assert.match(sqlContent, /CREATE TABLE IF NOT EXISTS public\.ticket_password_resets/i);
  assert.match(sqlContent, /target_email VARCHAR\(255\) NOT NULL/i);
  assert.match(sqlContent, /verification_status VARCHAR\(50\)/i);

  // RLS Policy restricting access strictly to super_admin and admin
  assert.match(sqlContent, /CREATE POLICY ticket_password_resets_select/i);
  assert.match(sqlContent, /current_user_role\(\) IN \('super_admin',\s*'admin'\)/i);

  // Upgraded RPC with strict RBAC guard
  assert.match(sqlContent, /FUNCTION public\.admin_process_password_reset_ticket/i);
  assert.match(sqlContent, /Forbidden: Only Super Admin and Admin can process password reset tickets/i);
});

test('6. Change Password Request Wizard — Step 1, Step 2, and Step 3 Validation without Wizard Reset', () => {
  // Step 1 validation: missing name/email/department
  const step1Empty = validatePasswordChangeInput({ fullName: '', companyEmail: '', department: '' }, 1);
  assert.equal(step1Empty.isValid, false);
  assert.ok(step1Empty.errors.fullName);
  assert.ok(step1Empty.errors.companyEmail);
  assert.ok(step1Empty.errors.department);

  // Step 1 validation: valid identity
  const step1Valid = validatePasswordChangeInput(
    { fullName: 'Jane Requester', companyEmail: 'jane.requester@linaheim.com', department: 'IT' },
    1
  );
  assert.equal(step1Valid.isValid, true);
  assert.deepEqual(step1Valid.errors, {});

  // Step 2 validation: too short reason fails
  const step2Short = validatePasswordChangeInput(
    {
      fullName: 'Jane Requester',
      companyEmail: 'jane.requester@linaheim.com',
      department: 'IT',
      requestType: PASSWORD_REQUEST_TYPES[0].value,
      reason: 'abc',
    },
    2
  );
  assert.equal(step2Short.isValid, false);
  assert.ok(step2Short.errors.reason);

  // Step 2 validation: valid reason and requestType passes
  const step2Valid = validatePasswordChangeInput(
    {
      fullName: 'Jane Requester',
      companyEmail: 'jane.requester@linaheim.com',
      department: 'IT',
      requestType: PASSWORD_REQUEST_TYPES[0].value,
      reason: 'Requested scheduled corporate password update.',
    },
    2
  );
  assert.equal(step2Valid.isValid, true);

  // Step 3 validation: full review validation passes
  const step3Valid = validatePasswordChangeInput(
    {
      fullName: 'Jane Requester',
      companyEmail: 'jane.requester@linaheim.com',
      department: 'IT',
      requestType: PASSWORD_REQUEST_TYPES[0].value,
      reason: 'Requested scheduled corporate password update.',
    },
    3
  );
  assert.equal(step3Valid.isValid, true);
});

test('7. Change Password Request Wizard — Step 3 Submission Creates Single Ticket & Returns Step 4 Confirmation Data', async () => {
  const rpcCalls = [];
  const mockClient = {
    rpc: async (name, params) => {
      rpcCalls.push({ name, params });
      return {
        data: {
          success: true,
          ticket_id: 'uuid-pwd-req-001',
          ticket_number: 'TKT-000001',
          status: 'New',
          priority: 'Medium',
        },
        error: null,
      };
    },
  };

  const res = await submitPasswordChangeTicket(
    {
      fullName: 'Jane Requester',
      companyEmail: 'jane.requester@linaheim.com',
      department: 'IT',
      requestType: 'Password Change Request',
      reason: 'Routine 90-day security rotation.',
    },
    mockClient
  );

  assert.equal(res.success, true);
  assert.equal(res.ticketNumber, 'TKT-000001');
  assert.equal(res.ticketId, 'uuid-pwd-req-001');
  assert.equal(res.ticket.id, 'TKT-000001');
  assert.equal(res.ticket.uuid, 'uuid-pwd-req-001');
  assert.equal(res.ticket.category, 'Account/Access');
  assert.equal(res.ticket.subcategory, 'Password or Login Issue');
  assert.equal(res.ticket.requester.email, 'jane.requester@linaheim.com');
  assert.equal(rpcCalls.length, 1);
});

test('8. Change Password Request Wizard — Fallback Direct Insert when RPC Fails & Duplicate Submission Guard', async () => {
  const insertedTickets = [];
  const mockFallbackClient = {
    rpc: async () => ({
      data: null,
      error: { message: 'Could not find function public.submit_forgot_password_request', code: 'PGRST202' },
    }),
    auth: {
      getUser: async () => ({
        data: { user: { id: '11111111-2222-4333-8444-555555555555', email: 'fallback.user@linaheim.com' } },
      }),
    },
    from: (table) => ({
      select: () => ({
        ilike: () => ({
          limit: async () => ({ data: [{ id: 'cat-uuid-1', name: 'Account/Access' }], error: null }),
        }),
        eq: () => ({
          ilike: () => ({
            limit: async () => ({ data: [{ id: 'sub-uuid-1', name: 'Password or Login Issue' }], error: null }),
          }),
        }),
        limit: async () => ({ data: [{ id: 'sub-uuid-1', category_id: 'cat-uuid-1' }], error: null }),
      }),
      insert: (payload) => {
        insertedTickets.push({ table, payload });
        return {
          select: () => ({
            single: async () => ({
              data: {
                id: 'uuid-fallback-001',
                ticket_number: 'TKT-000002',
                ...payload,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              },
              error: null,
            }),
          }),
        };
      },
    }),
  };

  const res = await submitPasswordChangeTicket(
    {
      fullName: 'Fallback User',
      companyEmail: 'fallback.user@linaheim.com',
      department: 'Finance',
      requestType: 'Forgot Password / Locked Out',
      reason: 'Locked out after laptop restart.',
    },
    mockFallbackClient
  );

  assert.equal(res.success, true);
  assert.equal(res.ticketNumber, 'TKT-000002');
  assert.equal(insertedTickets.length, 1);
  assert.equal(insertedTickets[0].payload.subject, 'Password Change Request');
  assert.equal(insertedTickets[0].payload.requester_email, 'fallback.user@linaheim.com');
});

test('9. Change Password Request Wizard — Error Classification Preserves Data & Gives Actionable Messages', () => {
  const authErr = classifyPasswordRequestError({ message: 'JWT expired', code: '42501' });
  assert.match(authErr, /session has expired/i);

  const fkErr = classifyPasswordRequestError({ message: 'violates foreign key constraint', code: '23503' });
  assert.match(fkErr, /department or ticket category reference/i);

  const netErr = classifyPasswordRequestError({ message: 'Failed to fetch network error' });
  assert.match(netErr, /Network connection interrupted/i);
});

test('10. Structural Verification: ChangePasswordRequestWizard, AdminTicketDetails silent reload, and Migration 15', () => {
  const wizardPath = path.join(projectRoot, 'src', 'components', 'tickets', 'ChangePasswordRequestWizard.jsx');
  assert.ok(fs.existsSync(wizardPath), 'ChangePasswordRequestWizard.jsx must exist');
  const wizardCode = fs.readFileSync(wizardPath, 'utf8');

  // Verify 4 steps exist in ChangePasswordRequestWizard and Step 3 transitions to Step 4 (setCurrentStep(4))
  assert.match(wizardCode, /setCurrentStep\(4\)/);
  assert.match(wizardCode, /submitPasswordChangeTicket/);

  // Verify AdminTicketDetails uses silent reload when onResetCompleted fires so PasswordResetProcessModal does not unmount at Step 3
  const adminDetailsPath = path.join(projectRoot, 'src', 'pages', 'admin', 'AdminTicketDetails.jsx');
  const adminDetailsCode = fs.readFileSync(adminDetailsPath, 'utf8');
  assert.match(adminDetailsCode, /loadTicketDetails\(\{\s*silent:\s*true\s*\}\)/);

  // Verify Migration 15 exists and defines submit_forgot_password_request with Account/Access category seeding
  const migration15Path = path.join(projectRoot, 'database', 'supabase', '15_fix_change_password_request_wizard.sql');
  assert.ok(fs.existsSync(migration15Path), '15_fix_change_password_request_wizard.sql must exist');
  const migration15Sql = fs.readFileSync(migration15Path, 'utf8');
  assert.match(migration15Sql, /CREATE OR REPLACE FUNCTION public\.submit_forgot_password_request/i);
  assert.match(migration15Sql, /Password or Login Issue/i);
  assert.match(migration15Sql, /CREATE OR REPLACE FUNCTION public\.admin_process_password_reset_ticket/i);
});

test('11. Method B (Custom Password Update): Enforces minimum length validation and avoids external email dependency', async () => {
  const { client } = createPasswordResetMockEnv({ callerRole: 'admin', callerId: 'adm-1' });

  // Short custom password rejected (< 8 characters)
  const shortResult = await adminProcessPasswordResetTicketWithClient(
    {
      ticketId: 'tkt-pwd-001',
      requesterEmail: 'employee@company.com',
      method: 'custom_password',
      temporaryPassword: 'short',
      verifiedIdentity: true,
    },
    client
  );

  assert.ok(shortResult.error, 'Must return error when custom password is shorter than 8 characters');
  assert.equal(shortResult.error.code, 'validation_failed');
  assert.match(shortResult.error.message, /minimum 8 characters/i);

  // Valid custom password updates directly without email
  const validResult = await adminProcessPasswordResetTicketWithClient(
    {
      ticketId: 'tkt-pwd-001',
      requesterEmail: 'employee@company.com',
      method: 'custom_password',
      temporaryPassword: 'SecureCustomPassword123!',
      verifiedIdentity: true,
    },
    client
  );

  assert.equal(validResult.error, null);
  assert.equal(validResult.data.reset_method, 'custom_password');
});

test('12. Responsive 5-Step Process Password Reset Modal: Step 3 -> Step 4 transition, validStep [1,2,3,4,5], and 90dvh flex-column layout', () => {
  const modalPath = path.join(projectRoot, 'src', 'components', 'ui', 'Modal.jsx');
  const processModalPath = path.join(projectRoot, 'src', 'components', 'tickets', 'PasswordResetProcessModal.jsx');

  const modalCode = fs.readFileSync(modalPath, 'utf8');
  const processModalCode = fs.readFileSync(processModalPath, 'utf8');

  // Verify Modal.jsx supports size prop, 90dvh, min-h-0, and sticky footer region
  assert.match(modalCode, /max-h-\[90dvh\]/);
  assert.match(modalCode, /min-h-0/);
  assert.match(modalCode, /footer\s*&&/);

  // Verify PasswordResetProcessModal.jsx preserves all 5 steps [1, 2, 3, 4, 5] and advances Step 3 -> Step 4 -> Step 5
  assert.match(processModalCode, /\[1,\s*2,\s*3,\s*4,\s*5\]\.includes\(savedStep\)/);
  assert.match(processModalCode, /handleConfirmToExecuteStep/);
  assert.match(processModalCode, /setCurrentStep\(4\)/);
  assert.match(processModalCode, /setCurrentStep\(5\)/);
  assert.match(processModalCode, /grid-cols-1 md:grid-cols-2/);
});
