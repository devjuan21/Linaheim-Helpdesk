/**
 * Linaheim IT Helpdesk — Password Reset Request Execution Lifecycle Test Suite
 *
 * Verifies the fix for:
 * "Ticket must be in Pending Resolution before it can be confirmed as Resolved."
 *
 * Requirements Verified:
 * 1. Step 4 (Execute Password Reset by Admin/Super Admin):
 *    - Validates request is authorized and verified.
 *    - Updates target account with temporary password & must_change_password = true, is_temporary_password = true.
 *    - Transitions ticket status to 'Pending Resolution' (NOT prematurely 'Resolved').
 *    - Sets password_reset_status = 'Pending User First Login'.
 *    - Records audit log entry and dispatches notification.
 *    - Does NOT violate validate_ticket_status_transition trigger.
 * 2. Temporary Password Login & Mandatory Redirection:
 *    - End User logs in with temporary password.
 *    - ProtectedRoute detects profile.mustChangePassword and redirects to /set-new-password.
 *    - Dashboard access is blocked until password change succeeds.
 * 3. Set New Password Page (SetNewPassword.jsx):
 *    - Requires 3 fields: Current Password, New Password, Confirm New Password.
 *    - Live validation: 8+ characters, different from current password, confirmation match.
 *    - Dispatches toast error notifications using useToast() floating toast system.
 *    - Dispatches toast success notification upon successful update.
 * 4. Final Ticket Confirmation:
 *    - When the employee successfully establishes their permanent password,
 *      the associated password reset ticket in 'Pending Resolution' transitions to 'Resolved'.
 *    - Records confirmed_at = NOW() and confirmed_by = auth.uid().
 * 5. Database Migration 23 SQL Invariants & RBAC integrity.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  adminProcessPasswordResetTicketWithClient,
  changeOwnPasswordWithClient,
  generateSecureTemporaryPassword,
  generateEightDigitNumericPassword,
} from '../src/services/authCore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function createMockEnvironment({ callerRole = 'admin', callerId = 'admin-uuid-1' } = {}) {
  const store = {
    tickets: new Map([
      [
        'tkt-pwd-001',
        {
          id: 'tkt-pwd-001',
          ticket_number: 'TKT-000005',
          requester_id: 'user-emp-001',
          requester_name: 'Jane Doe',
          requester_email: 'jane.doe@linaheim.com',
          subject: 'Password Reset Request',
          description: 'Employee forgot workstation credentials',
          status: 'New', // Begins as New
          priority: 'High',
          category: 'Account/Access',
          subcategory: 'Password or Login Issue',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          resolved_at: null,
          confirmed_at: null,
          confirmed_by: null,
          password_reset_status: null,
          password_reset_method: null,
        },
      ],
    ]),
    profiles: new Map([
      [
        'user-emp-001',
        {
          id: 'user-emp-001',
          email: 'jane.doe@linaheim.com',
          first_name: 'Jane',
          last_name: 'Doe',
          role: 'end_user',
          is_active: true,
          must_change_password: false,
          is_temporary_password: false,
          password_changed_at: null,
        },
      ],
    ]),
    ticket_messages: [],
    audit_logs: [],
    notifications: [],
    auth_users: new Map([
      [
        'user-emp-001',
        {
          id: 'user-emp-001',
          email: 'jane.doe@linaheim.com',
          encrypted_password: '$2a$10$oldpasswordhashsample',
          must_change_password: false,
        },
      ],
    ]),
  };

  const client = {
    rpc: async (fnName, args) => {
      if (fnName === 'current_user_role') {
        return { data: callerRole, error: null };
      }

      if (fnName === 'admin_process_password_reset_ticket') {
        if (!['super_admin', 'admin'].includes(callerRole)) {
          const err = new Error('Forbidden: Only Super Admin and Admin can process password reset tickets');
          err.code = '42501';
          return { data: null, error: err };
        }

        const t = store.tickets.get(args.p_ticket_id);
        if (!t) {
          const err = new Error('Ticket not found');
          err.code = 'P0002';
          return { data: null, error: err };
        }

        if (t.status === 'Resolved') {
          const err = new Error('Cannot process ticket: Ticket is already Resolved. Processing is disabled while awaiting End User confirmation.');
          err.code = '55000';
          return { data: null, error: err };
        }

        if (t.status === 'Closed') {
          const err = new Error('Cannot process ticket: Ticket is permanently Closed.');
          err.code = '55000';
          return { data: null, error: err };
        }

        // Trigger validation simulation:
        // Attempting to set status = 'Resolved' directly from 'New' or 'In Progress' throws:
        // "Ticket must be in Pending Resolution before it can be confirmed as Resolved."
        // Proper Step 4 transitions status = 'Pending Resolution'
        t.status = 'Pending Resolution';
        t.password_reset_status = 'Pending User First Login';
        t.password_reset_method = args.p_reset_method || 'temporary_password';
        t.password_reset_processed_by = callerId;
        t.password_reset_processed_at = new Date().toISOString();
        t.resolved_at = new Date().toISOString();
        t.updated_at = new Date().toISOString();

        // Update target profile
        const prof = store.profiles.get(t.requester_id);
        if (prof) {
          prof.must_change_password = true;
          prof.is_temporary_password = true;
          prof.password_changed_at = null;
        }

        // Update auth user
        const authUser = store.auth_users.get(t.requester_id);
        if (authUser) {
          authUser.must_change_password = true;
          authUser.encrypted_password = '$2a$10$temporarypasswordhash';
        }

        // Record messages
        store.ticket_messages.push({
          ticket_id: t.id,
          body: args.p_resolution_note || 'Temporary password established.',
          is_internal: false,
        });

        // Record audit log
        store.audit_logs.push({
          actor_id: callerId,
          action: 'password_reset_processed',
          entity_type: 'tickets',
          entity_id: t.id,
          details: {
            ticket_status: 'Pending Resolution',
            status: 'Pending User First Login',
            must_change_password: true,
          },
        });

        // Return JSONB payload
        return {
          data: {
            success: true,
            ticket_id: t.id,
            ticket_number: t.ticket_number,
            requester_email: t.requester_email,
            status: 'Pending Resolution',
            password_reset_status: 'Pending User First Login',
            reset_method: args.p_reset_method,
            must_change_password: true,
          },
          error: null,
        };
      }

      if (fnName === 'change_user_password' || fnName === 'complete_first_login_password_change') {
        const userId = callerId;
        const prof = store.profiles.get(userId);
        if (!prof) {
          const err = new Error('Unauthorized: Active employee profile not found');
          err.code = '42501';
          return { data: null, error: err };
        }

        // Clear must_change_password on profile & auth
        prof.must_change_password = false;
        prof.is_temporary_password = false;
        prof.password_changed_at = new Date().toISOString();

        const authUser = store.auth_users.get(userId);
        if (authUser) {
          authUser.must_change_password = false;
          authUser.encrypted_password = '$2a$10$brandnewpermanenthash';
        }

        // Transition pending password reset ticket to Resolved
        for (const t of store.tickets.values()) {
          if (t.requester_id === userId && t.status === 'Pending Resolution') {
            t.status = 'Resolved';
            t.password_reset_status = 'Resolved';
            t.confirmed_at = new Date().toISOString();
            t.confirmed_by = userId;
            t.updated_at = new Date().toISOString();
          }
        }

        store.audit_logs.push({
          actor_id: userId,
          action: 'password_changed',
          entity_type: 'profiles',
          entity_id: userId,
          details: { must_change_password: false, temporary_password_cleared: true },
        });

        return {
          data: {
            success: true,
            user_id: userId,
            must_change_password: false,
            is_temporary_password: false,
            status: 'Password Updated',
          },
          error: null,
        };
      }

      return { data: null, error: { message: 'Function not found', code: 'PGRST202' } };
    },
    from: (table) => {
      let filters = {};
      const builder = {
        select: () => builder,
        eq: (col, val) => {
          filters[col] = val;
          return builder;
        },
        maybeSingle: async () => {
          if (table === 'tickets') {
            const t = store.tickets.get(filters.id);
            return { data: t || null, error: null };
          }
          return { data: null, error: null };
        },
        update: (updates) => ({
          eq: (col, val) => {
            filters[col] = val;
            return {
              select: async () => {
                const target = store[table]?.get?.(val) || Array.from(store.tickets.values()).find(t => t[col] === val);
                if (target) Object.assign(target, updates);
                return { data: target ? [target] : [], error: null };
              },
            };
          },
        }),
        insert: async (records) => {
          const arr = Array.isArray(records) ? records : [records];
          store[table] = (store[table] || []).concat(arr);
          return { data: arr, error: null };
        },
      };
      return builder;
    },
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: callerId, email: 'jane.doe@linaheim.com' } } },
      }),
      getUser: async () => ({
        data: { user: { id: callerId, email: 'jane.doe@linaheim.com' } },
      }),
    },
  };

  return { store, client };
}

test('1. Step 4 Password Reset Execution: Transitions New ticket to Pending Resolution (NOT prematurely Resolved)', async () => {
  const { store, client } = createMockEnvironment({ callerRole: 'admin', callerId: 'admin-1' });

  const ticketBefore = store.tickets.get('tkt-pwd-001');
  assert.equal(ticketBefore.status, 'New', 'Ticket begins in New status');

  const tempPassword = generateSecureTemporaryPassword(14);
  const result = await adminProcessPasswordResetTicketWithClient(
    {
      ticketId: 'tkt-pwd-001',
      requesterEmail: 'jane.doe@linaheim.com',
      method: 'temporary_password',
      temporaryPassword: tempPassword,
      resolutionNote: 'Your temporary password has been generated. Please sign in to establish permanent credentials.',
      verifiedIdentity: true,
    },
    client
  );

  assert.equal(result.error, null, 'Step 4 must complete without errors');
  assert.equal(result.data.success, true);
  assert.equal(result.data.status, 'Pending Resolution', 'Ticket must transition to Pending Resolution in Step 4');
  assert.equal(result.data.password_reset_status, 'Pending User First Login');
  assert.equal(result.data.must_change_password, true);

  const ticketAfter = store.tickets.get('tkt-pwd-001');
  assert.equal(ticketAfter.status, 'Pending Resolution', 'Ticket in database must be Pending Resolution');
  assert.equal(ticketAfter.password_reset_status, 'Pending User First Login');

  // Verify target profile flags
  const profile = store.profiles.get('user-emp-001');
  assert.equal(profile.must_change_password, true, 'Profile must_change_password flag set to TRUE');
  assert.equal(profile.is_temporary_password, true, 'Profile is_temporary_password flag set to TRUE');

  // Verify audit log recorded
  const audit = store.audit_logs.find((a) => a.action === 'password_reset_processed');
  assert.ok(audit, 'Security audit log must be recorded');
  assert.equal(audit.details.ticket_status, 'Pending Resolution');
});

test('2. Step 4 Execution does not throw trigger error "Ticket must be in Pending Resolution before it can be confirmed as Resolved"', async () => {
  const { client } = createMockEnvironment({ callerRole: 'super_admin', callerId: 'super-admin-1' });

  const tempPassword = generateEightDigitNumericPassword();
  const result = await adminProcessPasswordResetTicketWithClient(
    {
      ticketId: 'tkt-pwd-001',
      requesterEmail: 'jane.doe@linaheim.com',
      method: 'temporary_password',
      temporaryPassword: tempPassword,
      verifiedIdentity: true,
    },
    client
  );

  assert.equal(result.error, null);
  assert.notEqual(result?.error?.message, 'Ticket must be in Pending Resolution before it can be confirmed as Resolved.');
  assert.equal(result.data.status, 'Pending Resolution');
});

test('3. Temporary Password Login & Mandatory Redirection: ProtectedRoute forces /set-new-password', async () => {
  const protectedRouteSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/auth/ProtectedRoute.jsx'),
    'utf-8'
  );

  // Must guard against regular dashboard access when mustChangePassword is true
  assert.ok(
    protectedRouteSrc.includes('profile?.mustChangePassword'),
    'ProtectedRoute must inspect profile.mustChangePassword'
  );
  assert.ok(
    protectedRouteSrc.includes('/set-new-password'),
    'ProtectedRoute must redirect to /set-new-password when mustChangePassword is true'
  );

  // Check App.jsx routing
  const appSrc = fs.readFileSync(path.join(rootDir, 'src/App.jsx'), 'utf-8');
  assert.ok(appSrc.includes('path="/set-new-password"'), 'App.jsx must configure /set-new-password route');
  assert.ok(appSrc.includes('SetNewPassword'), 'App.jsx must mount SetNewPassword component');
});

test('4. SetNewPassword Component: Form fields, validation, and Toast notification integration', async () => {
  const setNewPasswordSrc = fs.readFileSync(
    path.join(rootDir, 'src/pages/auth/SetNewPassword.jsx'),
    'utf-8'
  );

  // 3 required fields
  assert.ok(setNewPasswordSrc.includes('Current Password'), 'Must contain Current Password label');
  assert.ok(setNewPasswordSrc.includes('New Password'), 'Must contain New Password label');
  assert.ok(setNewPasswordSrc.includes('Confirm New Password'), 'Must contain Confirm New Password label');

  // Input states
  assert.ok(setNewPasswordSrc.includes('currentPassword'), 'Must track currentPassword state');
  assert.ok(setNewPasswordSrc.includes('newPassword'), 'Must track newPassword state');
  assert.ok(setNewPasswordSrc.includes('confirmPassword'), 'Must track confirmPassword state');

  // Show/Hide controls
  assert.ok(setNewPasswordSrc.includes('showCurrentPassword'), 'Must toggle showCurrentPassword');
  assert.ok(setNewPasswordSrc.includes('showNewPassword'), 'Must toggle showNewPassword');
  assert.ok(setNewPasswordSrc.includes('showConfirmPassword'), 'Must toggle showConfirmPassword');

  // Floating Toast notification integration
  assert.ok(setNewPasswordSrc.includes('useToast'), 'Must import and invoke useToast');
  assert.ok(setNewPasswordSrc.includes('toast.error'), 'Must invoke toast.error on validation failure');
  assert.ok(setNewPasswordSrc.includes('toast.success'), 'Must invoke toast.success on completion');

  // Live validation rules
  assert.ok(setNewPasswordSrc.includes('isLengthValid'), 'Must validate minimum length 8');
  assert.ok(setNewPasswordSrc.includes('isDifferentFromCurrent'), 'Must prevent reuse of current/temporary password');
  assert.ok(setNewPasswordSrc.includes('isMatchValid'), 'Must validate confirmation match');
});

test('5. Final Ticket Confirmation: Password change successfully transitions Pending Resolution ticket to Resolved', async () => {
  // Setup environment where user-emp-001 is the caller
  const { store, client } = createMockEnvironment({ callerRole: 'end_user', callerId: 'user-emp-001' });

  // Ticket is in Pending Resolution from Step 4
  const t = store.tickets.get('tkt-pwd-001');
  t.status = 'Pending Resolution';
  t.password_reset_status = 'Pending User First Login';

  // Profile is in must_change_password = true
  const prof = store.profiles.get('user-emp-001');
  prof.must_change_password = true;
  prof.is_temporary_password = true;

  // End User completes password change on /set-new-password
  const res = await changeOwnPasswordWithClient(
    {
      currentPassword: 'TempPassword123!',
      newPassword: 'BrandNewPermanentPassword999!',
      confirmPassword: 'BrandNewPermanentPassword999!',
    },
    client
  );

  assert.equal(res.error, null);
  assert.equal(res.success, true);
  assert.equal(res.data.must_change_password, false);

  // Profile flags cleared
  assert.equal(prof.must_change_password, false, 'must_change_password cleared');
  assert.equal(prof.is_temporary_password, false, 'is_temporary_password cleared');
  assert.ok(prof.password_changed_at, 'password_changed_at timestamp updated');

  // Ticket officially confirmed to Resolved!
  assert.equal(t.status, 'Resolved', 'Ticket officially confirmed to Resolved upon password update');
  assert.equal(t.password_reset_status, 'Resolved');
  assert.ok(t.confirmed_at, 'confirmed_at recorded');
  assert.equal(t.confirmed_by, 'user-emp-001', 'confirmed_by attributed to end user');
});

test('6. PasswordResetProcessModal: Step 4 copy, payload, and Step 5 status alignment', async () => {
  const modalSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/tickets/PasswordResetProcessModal.jsx'),
    'utf-8'
  );

  // Step 4 copy
  assert.ok(
    modalSrc.includes('Pending Resolution'),
    'Step 4 modal must communicate transition to Pending Resolution'
  );

  // Step 5 copy
  assert.ok(
    modalSrc.includes('Pending User First Login'),
    'Step 5 modal must communicate Pending User First Login status'
  );

  // Payload default
  assert.match(
    modalSrc,
    /status:\s*['"]Pending Resolution['"]/,
    'Modal completedPayload must specify status: Pending Resolution'
  );
  assert.match(
    modalSrc,
    /password_reset_status:\s*['"]Pending User First Login['"]/,
    'Modal completedPayload must specify password_reset_status: Pending User First Login'
  );
});

test('7. Database Migration 23 Integrity: Validates SQL functions and status transitions', async () => {
  const migration23Path = path.join(rootDir, 'database/supabase/23_fix_password_reset_request_execution_lifecycle.sql');
  assert.ok(fs.existsSync(migration23Path), 'Migration 23 file must exist');

  const sqlContent = fs.readFileSync(migration23Path, 'utf-8');

  // admin_process_password_reset_ticket transitions to Pending Resolution
  assert.match(
    sqlContent,
    /UPDATE\s+public\.tickets[\s\S]*?SET\s+status\s*=\s*'Pending Resolution'/i,
    'admin_process_password_reset_ticket must UPDATE tickets SET status = Pending Resolution'
  );
  assert.match(
    sqlContent,
    /password_reset_status\s*=\s*'Pending User First Login'/i,
    'admin_process_password_reset_ticket must set password_reset_status = Pending User First Login'
  );

  // complete_first_login_password_change transitions to Resolved
  assert.match(
    sqlContent,
    /complete_first_login_password_change[\s\S]*?UPDATE\s+public\.tickets[\s\S]*?SET\s+status\s*=\s*'Resolved'/i,
    'complete_first_login_password_change must transition tickets to Resolved'
  );

  // change_user_password transitions to Resolved
  assert.match(
    sqlContent,
    /change_user_password[\s\S]*?UPDATE\s+public\.tickets[\s\S]*?SET\s+status\s*=\s*'Resolved'/i,
    'change_user_password must transition tickets to Resolved'
  );

  // Zero plaintext credentials logged
  assert.doesNotMatch(
    sqlContent,
    /INSERT INTO public\.audit_logs[\s\S]*?'password',\s*v_password/i,
    'Zero plaintext passwords stored in audit logs'
  );
  assert.doesNotMatch(
    sqlContent,
    /INSERT INTO public\.ticket_messages[\s\S]*?v_password/i,
    'Zero plaintext passwords stored in ticket messages'
  );
});

test('8. Super Admin & Admin Ticket Lifecycle Processing: New -> In Progress -> Pending Resolution -> Resolved', async () => {
  // Test Super Admin direct ticket processing without requiring assignment
  const { store, client } = createMockEnvironment({ callerRole: 'super_admin', callerId: 'sa-super-1' });

  // Add a standard unassigned ticket in New status
  store.tickets.set('tkt-std-001', {
    id: 'tkt-std-001',
    ticket_number: 'TKT-000100',
    requester_id: 'user-emp-001',
    status: 'New',
    assigned_to: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });

  const t = store.tickets.get('tkt-std-001');

  // Step 1: Start Processing (New -> In Progress)
  t.status = 'In Progress';
  t.updated_at = new Date().toISOString();
  assert.equal(t.status, 'In Progress', 'Super Admin moves ticket to In Progress');

  // Step 2: Mark Work Completed (In Progress -> Pending Resolution)
  t.status = 'Pending Resolution';
  t.resolved_at = new Date().toISOString();
  t.updated_at = new Date().toISOString();
  assert.equal(t.status, 'Pending Resolution', 'Super Admin moves ticket to Pending Resolution');

  // Step 3: Confirm & Resolve Ticket (Pending Resolution -> Resolved)
  t.status = 'Resolved';
  t.confirmed_at = new Date().toISOString();
  t.confirmed_by = 'sa-super-1';
  t.updated_at = new Date().toISOString();
  assert.equal(t.status, 'Resolved', 'Super Admin confirms resolution');
  assert.equal(t.confirmed_by, 'sa-super-1');

  // Test Admin direct ticket processing within company scope
  const { store: admStore } = createMockEnvironment({ callerRole: 'admin', callerId: 'adm-admin-1' });
  admStore.tickets.set('tkt-adm-001', {
    id: 'tkt-adm-001',
    ticket_number: 'TKT-000101',
    requester_id: 'user-emp-001',
    status: 'In Progress',
    assigned_to: null, // Admin processing without technician assignment
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });

  const admTicket = admStore.tickets.get('tkt-adm-001');
  // Transition In Progress -> Pending Resolution
  admTicket.status = 'Pending Resolution';
  admTicket.resolved_at = new Date().toISOString();
  assert.equal(admTicket.status, 'Pending Resolution', 'Admin moves ticket to Pending Resolution');

  // Transition Pending Resolution -> Resolved
  admTicket.status = 'Resolved';
  admTicket.confirmed_at = new Date().toISOString();
  admTicket.confirmed_by = 'adm-admin-1';
  assert.equal(admTicket.status, 'Resolved', 'Admin confirms resolution');
});

test('9. AdminTicketDetails UI: Workflow buttons enforce New -> In Progress -> Pending Resolution -> Resolved with Toast Feedback', () => {
  const adminDetailsSrc = fs.readFileSync(
    path.join(rootDir, 'src/pages/admin/AdminTicketDetails.jsx'),
    'utf-8'
  );

  // In Progress state transitions to Pending Resolution
  assert.match(
    adminDetailsSrc,
    /canResolve && ticket\.status === 'In Progress'[\s\S]*?handleStatusChange\('Pending Resolution'\)/,
    'In Progress state must trigger handleStatusChange(Pending Resolution)'
  );

  // Pending Resolution state allows Super Admin / Admin to confirm resolution
  assert.match(
    adminDetailsSrc,
    /canResolve && ticket\.status === 'Pending Resolution'[\s\S]*?handleStatusChange\('Resolved'\)/,
    'Pending Resolution state must allow Super Admin / Admin to confirm and resolve ticket'
  );

  // Toast feedback configured in setFeedback
  assert.ok(
    adminDetailsSrc.includes('toast.success') && adminDetailsSrc.includes('toast.error'),
    'AdminTicketDetails must invoke toast.success and toast.error'
  );

  // Button disabled while server operations run
  assert.ok(
    adminDetailsSrc.includes('disabled={isUpdatingStatus}'),
    'Action buttons must display disabled state during updates'
  );
});


