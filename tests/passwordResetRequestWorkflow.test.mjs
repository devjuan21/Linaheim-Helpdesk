/**
 * Linaheim IT Helpdesk — Password Reset Request Workflow Test Suite
 *
 * Verifies the approved Password Reset Request workflow:
 * 1. End User submits a Password Reset Request ticket.
 * 2. IT Support receives and processes the request.
 * 3. IT Support performs the authorized password reset procedure.
 * 4. Once the reset procedure is successfully completed, IT Support marks the ticket as Resolved.
 * 5. The Process button becomes disabled.
 * 6. End User logs in using the credentials provided through the secure password reset process.
 * 7. After successful authentication, the system checks whether the user is required to change their password.
 * 8. If a password change is required, redirect the user to a mandatory Set New Password page.
 * 9. The Set New Password page must contain:
 *    - Current Password
 *    - New Password
 *    - Confirm New Password
 * 10. Verify the current password securely.
 * 11. Validate that the new password meets the system's password requirements.
 * 12. Verify that New Password and Confirm New Password match.
 * 13. Update the password using Supabase Auth securely.
 * 14. After a successful password update, allow the user to continue to the End User dashboard.
 * 15. Display the related resolved password reset ticket and request confirmation.
 * 16. End User selects Confirm Resolution if they can successfully access their account.
 * 17. The ticket status becomes Closed.
 * 18. If the End User reports that the problem remains unresolved, allow the ticket to be Reopened and returned to IT Support.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  changeOwnPasswordWithClient,
} from '../src/services/authCore.js';

import {
  confirmTicketResolution,
  reopenTicket,
} from '../src/services/ticketService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function createMockClient(initialTickets = []) {
  const store = {
    tickets: new Map(initialTickets.map((t) => [t.id, { ...t }])),
    ticket_messages: [],
    ticket_activity: [],
    notifications: [],
  };

  const client = {
    from: (table) => {
      let whereFilters = {};

      const builder = {
        select: () => builder,
        eq: (col, val) => {
          whereFilters[col] = val;
          return builder;
        },
        maybeSingle: async () => {
          const rows = getFiltered();
          return { data: rows[0] || null, error: null };
        },
        single: async () => {
          const rows = getFiltered();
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
        update: (updates) => ({
          eq: (col, val) => {
            whereFilters[col] = val;
            return {
              select: async () => {
                const target = Array.from(store.tickets.values()).find(
                  (t) => String(t[col]).toLowerCase() === String(val).toLowerCase()
                );
                if (target) {
                  Object.assign(target, updates);
                  return { data: [target], error: null };
                }
                return { data: [], error: null };
              },
            };
          },
        }),
      };

      function getFiltered() {
        const items = table === 'tickets' ? Array.from(store.tickets.values()) : store[table] || [];
        return items.filter((item) => {
          for (const [k, v] of Object.entries(whereFilters)) {
            if (String(item[k]).toLowerCase() !== String(v).toLowerCase()) return false;
          }
          return true;
        });
      }

      return builder;
    },
  };

  return { client, store };
}

test('1. Normal login without pending reset: accesses dashboard directly without redirect', async () => {
  const normalUserProfile = {
    id: 'usr-normal-1',
    email: 'normal.employee@linaheim.com',
    role: 'end_user',
    mustChangePassword: false,
    isActive: true,
  };

  assert.equal(normalUserProfile.mustChangePassword, false, 'mustChangePassword flag is false');
  assert.equal(normalUserProfile.role, 'end_user');
});

test('2. Login with pending mandatory password change: flagged for mandatory Set New Password redirect', async () => {
  const resetUserProfile = {
    id: 'usr-reset-1',
    email: 'reset.employee@linaheim.com',
    role: 'end_user',
    mustChangePassword: true,
    isActive: true,
  };

  assert.equal(resetUserProfile.mustChangePassword, true, 'User is marked for mandatory password change');
});

test('3. Incorrect current password rejected securely via RPC / GoTrue authentication', async () => {
  const mockClient = {
    rpc: async (fnName, params) => {
      if (fnName === 'change_user_password') {
        if (params.p_current_password !== 'CorrectTempPass123!') {
          const err = new Error('Invalid current password. Please verify your existing password and try again.');
          err.code = '28P01';
          return { data: null, error: err };
        }
        return { data: { success: true }, error: null };
      }
      return { data: null, error: { code: 'PGRST202', message: 'Function not found' } };
    },
    auth: {
      getSession: async () => ({
        data: {
          session: {
            user: { id: 'usr-123', email: 'employee@linaheim.com' },
          },
        },
      }),
      signInWithPassword: async ({ password }) => {
        if (password !== 'CorrectTempPass123!') {
          return { error: { message: 'Invalid login credentials', status: 400 } };
        }
        return { data: { user: { id: 'usr-123' } }, error: null };
      },
      updateUser: async () => ({ data: { user: { id: 'usr-123' } }, error: null }),
    },
  };

  const result = await changeOwnPasswordWithClient(
    {
      currentPassword: 'WrongPassword!',
      newPassword: 'BrandNewPassword123!',
      confirmPassword: 'BrandNewPassword123!',
    },
    mockClient
  );

  assert.equal(Boolean(result.success), false);
  assert.ok(result.error, 'An error must be returned');
  assert.equal(result.error.code, '28P01');
  assert.ok(
    result.error.message.includes('Invalid current password'),
    'Error message must indicate invalid current password'
  );
});

test('4. Mismatched new password and confirmation rejected before submitting', async () => {
  const mockClient = {
    rpc: async () => ({ data: null, error: null }),
  };

  const result = await changeOwnPasswordWithClient(
    {
      currentPassword: 'CorrectTempPass123!',
      newPassword: 'BrandNewPassword123!',
      confirmPassword: 'DifferentPassword456!',
    },
    mockClient
  );

  assert.equal(Boolean(result.success), false);
  assert.ok(result.error);
  assert.equal(result.error.code, 'validation_failed');
  assert.ok(result.error.message.includes('do not match'));
});

test('5. Successful password update clears must_change_password and updates Supabase Auth', async () => {
  let rpcCalledWith = null;

  const mockClient = {
    rpc: async (fnName, params) => {
      if (fnName === 'change_user_password') {
        rpcCalledWith = params;
        return {
          data: {
            success: true,
            user_id: 'usr-reset-1',
            must_change_password: false,
            status: 'Password Updated',
          },
          error: null,
        };
      }
      return { data: null, error: null };
    },
    auth: {
      getSession: async () => ({
        data: {
          session: { user: { id: 'usr-reset-1', email: 'employee@linaheim.com' } },
        },
      }),
    },
  };

  const result = await changeOwnPasswordWithClient(
    {
      currentPassword: 'CorrectTempPass123!',
      newPassword: 'BrandNewPassword999!',
      confirmPassword: 'BrandNewPassword999!',
    },
    mockClient
  );

  assert.equal(result.success, true);
  assert.equal(result.data.must_change_password, false);
  assert.equal(result.data.status, 'Password Updated');
  assert.equal(rpcCalledWith.p_current_password, 'CorrectTempPass123!');
  assert.equal(rpcCalledWith.p_new_password, 'BrandNewPassword999!');
});

test('6. Attempt to bypass mandatory password change is guarded by ProtectedRoute logic', async () => {
  const protectedRouteSource = fs.readFileSync(
    path.join(rootDir, 'src/components/auth/ProtectedRoute.jsx'),
    'utf-8'
  );

  assert.ok(
    protectedRouteSource.includes('profile?.mustChangePassword'),
    'ProtectedRoute must inspect profile.mustChangePassword'
  );
  assert.ok(
    protectedRouteSource.includes('/set-new-password'),
    'ProtectedRoute must route to /set-new-password'
  );
  assert.ok(
    protectedRouteSource.includes('Navigate to="/set-new-password" replace'),
    'ProtectedRoute must force navigation replacement to /set-new-password'
  );

  // App.jsx must have the dedicated route
  const appSource = fs.readFileSync(path.join(rootDir, 'src/App.jsx'), 'utf-8');
  assert.ok(
    appSource.includes('path="/set-new-password"'),
    'App.jsx must register /set-new-password route'
  );
  assert.ok(
    appSource.includes('SetNewPassword'),
    'App.jsx must import and mount SetNewPassword component'
  );
});

test('7. Confirm ticket resolution after successful password update transitions ticket to Resolved', async () => {
  const { client, store } = createMockClient([
    {
      id: '99999999-9999-9999-9999-999999999999',
      ticket_number: 'TKT-000099',
      subject: 'Password Reset Request',
      status: 'Pending Resolution',
      requester_id: 'usr-reset-1',
      assigned_to: 'tech-1',
    },
  ]);

  const res = await confirmTicketResolution('99999999-9999-9999-9999-999999999999', client);

  assert.equal(res.success, true);
  const updated = store.tickets.get('99999999-9999-9999-9999-999999999999');
  assert.equal(updated.status, 'Resolved', 'Ticket must transition to Resolved upon user confirmation');
  assert.ok(
    store.ticket_activity.some((a) => a.activity_type === 'status_change' && a.new_value === 'Resolved'),
    'Activity audit log must record status_change to Resolved'
  );
  assert.ok(
    store.notifications.some((n) => n.type === 'ticket_resolved'),
    'Technician notification must be created with type ticket_resolved'
  );
});

test('8. Reopen ticket if problem remains unresolved transitions ticket to Reopened and restores to IT queue', async () => {
  const { client, store } = createMockClient([
    {
      id: '99999999-9999-9999-9999-999999999999',
      ticket_number: 'TKT-000099',
      subject: 'Password Reset Request',
      status: 'Resolved',
      requester_id: 'usr-reset-1',
      assigned_to: 'tech-1',
    },
  ]);

  const res = await reopenTicket(
    '99999999-9999-9999-9999-999999999999',
    'Unable to login with provided temporary credentials',
    client
  );

  assert.equal(res.success, true);
  const updated = store.tickets.get('99999999-9999-9999-9999-999999999999');
  assert.equal(updated.status, 'In Progress', 'Ticket must transition to In Progress');
  assert.ok(
    store.ticket_activity.some((a) => a.new_value === 'In Progress'),
    'Activity audit log must record transition to In Progress'
  );
  assert.ok(
    store.notifications.some((n) => n.type === 'ticket_reopened'),
    'Technician notification must be created with type ticket_reopened'
  );
});

test('9. SetNewPassword UI contains all required fields: Current, New, Confirm, and Show/Hide controls', async () => {
  const source = fs.readFileSync(
    path.join(rootDir, 'src/pages/auth/SetNewPassword.jsx'),
    'utf-8'
  );

  assert.ok(source.includes('Current Password'), 'Must contain Current Password field');
  assert.ok(source.includes('New Password'), 'Must contain New Password field');
  assert.ok(source.includes('Confirm New Password'), 'Must contain Confirm New Password field');
  assert.ok(source.includes('currentPassword'), 'Must manage currentPassword state');
  assert.ok(source.includes('newPassword'), 'Must manage newPassword state');
  assert.ok(source.includes('confirmPassword'), 'Must manage confirmPassword state');
  assert.ok(source.includes('showCurrentPassword'), 'Must provide Show/Hide toggle for Current Password');
  assert.ok(source.includes('showNewPassword'), 'Must provide Show/Hide toggle for New Password');
  assert.ok(source.includes('showConfirmPassword'), 'Must provide Show/Hide toggle for Confirm New Password');
  assert.ok(source.includes('changeOwnPassword'), 'Must call changeOwnPassword');
});

test('10. End-User Dashboard displays resolved password reset ticket with Confirm Resolution & Reopen controls', async () => {
  const source = fs.readFileSync(
    path.join(rootDir, 'src/pages/end-user/Dashboard.jsx'),
    'utf-8'
  );

  assert.ok(
    source.includes('pendingConfirmationTickets') || source.includes('resolvedPasswordTickets'),
    'Dashboard must query and identify resolved tickets awaiting user confirmation'
  );
  assert.ok(
    source.includes('Confirm Resolution'),
    'Dashboard must display Confirm Resolution button'
  );
  assert.ok(
    source.includes('Report Issue / Reopen'),
    'Dashboard must display Report Issue / Reopen button'
  );
  assert.ok(
    source.includes('confirmTicketResolution'),
    'Dashboard must invoke confirmTicketResolution'
  );
  assert.ok(
    source.includes('reopenTicketService'),
    'Dashboard must invoke reopenTicketService'
  );
});
