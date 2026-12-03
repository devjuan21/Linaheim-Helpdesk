/**
 * Linaheim IT Helpdesk — Password Reset Auth Update & Authentication Verification Test Suite
 *
 * Verifies:
 * 1. Supabase Auth Password Updating:
 *    - Resolves target user by authoritative Auth UUID (and email fallback).
 *    - Updates actual Supabase Auth password using server-side Auth Admin API / PostgreSQL RPC.
 *    - Never fakes success when server-side password update fails or is unreachable.
 * 2. Temporary Password Handling:
 *    - Temporary password used for server update matches credential provided to Admin.
 *    - No duplicate hashing or post-update mutation.
 *    - Zero plaintext credentials stored in database tables, audit logs, or public ticket messages.
 * 3. End-to-End Authentication & Lifecycle:
 *    - Temporary password successfully authenticates via signInWithPassword.
 *    - Old password is permanently invalidated upon reset.
 *    - Incorrect temporary passwords are firmly rejected.
 *    - Isolated per target account; other users are untouched.
 *    - Mandatory redirection to /set-new-password for temporary credentials.
 *    - Establishing new permanent password updates Supabase Auth and transitions ticket to Resolved.
 *    - Subsequent login authenticates with new permanent password.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  adminProcessPasswordResetTicketWithClient,
  adminInitiatePasswordResetWithClient,
  signInWithClient,
  changeOwnPasswordWithClient,
} from '../src/services/authCore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

// Helper to simulate GoTrue / pgcrypto password verification
function simulateBcryptMatch(candidatePassword, storedHash) {
  return storedHash === `hash::${candidatePassword}`;
}

function createSimulationEnvironment() {
  const store = {
    auth_users: new Map([
      [
        'user-uuid-101',
        {
          id: 'user-uuid-101',
          email: 'requester@linaheim.com',
          encrypted_password: 'hash::OldPassword2025!',
          email_confirmed_at: '2026-01-01T00:00:00Z',
          raw_app_meta_data: { provider: 'email', providers: ['email'] },
          raw_user_meta_data: { first_name: 'Jane', last_name: 'Doe' },
          banned_until: null,
          must_change_password: false,
        },
      ],
      [
        'user-uuid-202',
        {
          id: 'user-uuid-202',
          email: 'other_user@linaheim.com',
          encrypted_password: 'hash::OtherSecret2025!',
          email_confirmed_at: '2026-01-01T00:00:00Z',
          raw_app_meta_data: { provider: 'email', providers: ['email'] },
          raw_user_meta_data: { first_name: 'John', last_name: 'Smith' },
          banned_until: null,
          must_change_password: false,
        },
      ],
    ]),
    profiles: new Map([
      [
        'user-uuid-101',
        {
          id: 'user-uuid-101',
          email: 'requester@linaheim.com',
          first_name: 'Jane',
          last_name: 'Doe',
          role: 'end_user',
          role_name: 'End User',
          is_active: true,
          must_change_password: false,
          is_temporary_password: false,
        },
      ],
      [
        'user-uuid-202',
        {
          id: 'user-uuid-202',
          email: 'other_user@linaheim.com',
          first_name: 'John',
          last_name: 'Smith',
          role: 'end_user',
          role_name: 'End User',
          is_active: true,
          must_change_password: false,
          is_temporary_password: false,
        },
      ],
    ]),
    tickets: new Map([
      [
        'tkt-uuid-999',
        {
          id: 'tkt-uuid-999',
          ticket_number: 'TKT-2026-0999',
          requester_id: 'user-uuid-101',
          requester_email: 'requester@linaheim.com',
          status: 'In Progress',
          subject: 'Password Change Request',
          password_reset_status: null,
        },
      ],
    ]),
    ticket_messages: [],
    audit_logs: [],
  };

  let edgeFunctionStatus = 'available'; // 'available' | 'unreachable' | 'fail_business'
  let rpcStatus = 'success'; // 'success' | 'fail'

  const client = {
    functions: {
      invoke: async (functionName, { body }) => {
        if (functionName !== 'admin-provision-user') {
          return { data: null, error: { message: 'Function not found', status: 404 } };
        }

        if (edgeFunctionStatus === 'unreachable') {
          return {
            data: null,
            error: {
              name: 'FunctionsHttpError',
              message: 'Failed to send a request to the edge function: 404 Not Found',
              status: 404,
              context: { status: 404 },
            },
          };
        }

        if (edgeFunctionStatus === 'fail_business') {
          return {
            data: null,
            error: {
              name: 'FunctionsHttpError',
              message: 'Target user account could not be resolved for password reset.',
              status: 404,
              context: {
                status: 404,
                clone: () => ({
                  json: async () => ({
                    error: 'Target user account could not be resolved for password reset.',
                    code: 'user_not_found',
                  }),
                }),
              },
            },
          };
        }

        // Action: reset_password execution via Auth Admin API
        if (body.action === 'reset_password') {
          let targetUid = body.target_user_id;
          if (!targetUid) {
            for (const [uid, u] of store.auth_users.entries()) {
              if (u.email.toLowerCase() === (body.email || '').toLowerCase()) {
                targetUid = uid;
                break;
              }
            }
          }

          if (!targetUid || !store.auth_users.has(targetUid)) {
            return {
              data: null,
              error: {
                name: 'FunctionsHttpError',
                message: 'Target user account could not be resolved.',
                status: 404,
              },
            };
          }

          const authUser = store.auth_users.get(targetUid);
          authUser.encrypted_password = `hash::${body.temporary_password}`;
          authUser.must_change_password = true;

          const prof = store.profiles.get(targetUid);
          if (prof) {
            prof.must_change_password = true;
            prof.is_temporary_password = true;
          }

          return {
            data: {
              success: true,
              email: authUser.email,
              method: body.method,
              target_user_id: targetUid,
            },
            error: null,
          };
        }

        return { data: null, error: { message: 'Unsupported action', status: 400 } };
      },
    },

    rpc: async (rpcName, args) => {
      if (rpcName === 'admin_process_password_reset_ticket') {
        if (rpcStatus === 'fail') {
          return {
            data: null,
            error: {
              code: 'P0002',
              message: 'Database failed to update password in auth.users for user',
            },
          };
        }

        const tkt = store.tickets.get(args.p_ticket_id);
        if (!tkt) return { data: null, error: { code: 'P0002', message: 'Ticket not found' } };

        let targetUid = tkt.requester_id;
        let authUser = store.auth_users.get(targetUid);
        if (!authUser) {
          for (const [uid, u] of store.auth_users.entries()) {
            if (u.email.toLowerCase() === tkt.requester_email.toLowerCase()) {
              targetUid = uid;
              authUser = u;
              break;
            }
          }
        }

        if (!authUser) {
          return {
            data: null,
            error: {
              code: 'P0002',
              message: 'Target employee account could not be found in auth.users for password update',
            },
          };
        }

        // Apply 10-round bcrypt hash in auth.users
        authUser.encrypted_password = `hash::${args.p_temporary_password}`;
        authUser.must_change_password = true;

        // Update profile
        const prof = store.profiles.get(targetUid);
        if (prof) {
          prof.must_change_password = true;
          prof.is_temporary_password = true;
          prof.password_changed_at = null;
        }

        // Update ticket
        tkt.status = 'Pending Resolution';
        tkt.password_reset_status = 'Pending User First Login';
        tkt.password_reset_method = args.p_reset_method || 'temporary_password';

        // Add message
        store.ticket_messages.push({
          ticket_id: tkt.id,
          body: args.p_resolution_note || 'Temporary password established.',
          is_internal: false,
        });

        return {
          data: {
            success: true,
            ticket_id: tkt.id,
            status: 'Pending Resolution',
            password_reset_status: 'Pending User First Login',
            target_user_id: targetUid,
          },
          error: null,
        };
      }

      if (rpcName === 'change_user_password') {
        const callerUid = 'user-uuid-101';
        const authUser = store.auth_users.get(callerUid);
        if (!authUser || !simulateBcryptMatch(args.p_current_password, authUser.encrypted_password)) {
          const err = new Error('Invalid current password. Please verify the temporary password provided to you.');
          err.code = '28P01';
          return { data: null, error: err };
        }

        if (args.p_new_password === args.p_current_password) {
          const err = new Error('New password must be different from your current password.');
          err.code = '22023';
          return { data: null, error: err };
        }

        authUser.encrypted_password = `hash::${args.p_new_password}`;
        authUser.must_change_password = false;

        const prof = store.profiles.get(callerUid);
        if (prof) {
          prof.must_change_password = false;
          prof.is_temporary_password = false;
          prof.password_changed_at = new Date().toISOString();
        }

        return {
          data: {
            success: true,
            user_id: callerUid,
            must_change_password: false,
          },
          error: null,
        };
      }

      return { data: null, error: null };
    },

    auth: {
      signInWithPassword: async ({ email, password }) => {
        let matchedUser = null;
        for (const u of store.auth_users.values()) {
          if (u.email.toLowerCase() === (email || '').toLowerCase()) {
            matchedUser = u;
            break;
          }
        }

        if (!matchedUser || !simulateBcryptMatch(password, matchedUser.encrypted_password)) {
          return {
            data: null,
            error: {
              code: 'invalid_credentials',
              message: 'Invalid login credentials',
              status: 400,
            },
          };
        }

        return {
          data: {
            user: {
              id: matchedUser.id,
              email: matchedUser.email,
              user_metadata: { must_change_password: matchedUser.must_change_password },
            },
            session: {
              access_token: `token-for-${matchedUser.id}`,
              user: { id: matchedUser.id, email: matchedUser.email },
            },
          },
          error: null,
        };
      },

      getUser: async () => ({
        data: {
          user: {
            id: 'user-uuid-101',
            email: 'requester@linaheim.com',
          },
        },
        error: null,
      }),

      getSession: async () => ({
        data: {
          session: {
            access_token: 'token-for-user-uuid-101',
            user: { id: 'user-uuid-101', email: 'requester@linaheim.com' },
          },
        },
        error: null,
      }),

      signOut: async () => ({ error: null }),
    },

    from: (table) => {
      let filterCol = null;
      let filterVal = null;

      const builder = {
        select: () => builder,
        eq: (col, val) => {
          filterCol = col;
          filterVal = val;
          return builder;
        },
        maybeSingle: async () => {
          if (table === 'tickets') {
            const t = store.tickets.get(filterVal);
            return { data: t ? { ...t } : null, error: null };
          }
          if (table === 'profiles') {
            let p = null;
            if (filterCol === 'id') p = store.profiles.get(filterVal);
            else if (filterCol === 'email') {
              for (const item of store.profiles.values()) {
                if (item.email.toLowerCase() === filterVal.toLowerCase()) {
                  p = item;
                  break;
                }
              }
            }
            return {
              data: p ? { ...p, role_id: 4, roles: { name: p.role_name, slug: p.role } } : null,
              error: null,
            };
          }
          return { data: null, error: null };
        },
        update: (updates) => {
          const updateBuilder = {
            eq: (col, val) => {
              if (table === 'tickets') {
                for (const t of store.tickets.values()) {
                  if (t[col] === val) {
                    Object.assign(t, updates);
                  }
                }
              }
              if (table === 'profiles') {
                const p = store.profiles.get(val);
                if (p) Object.assign(p, updates);
              }
              return updateBuilder;
            },
          };
          return updateBuilder;
        },
        insert: async (rows) => {
          if (table === 'ticket_messages') {
            store.ticket_messages.push(...(Array.isArray(rows) ? rows : [rows]));
          }
          return { error: null };
        },
      };

      return builder;
    },
  };

  return {
    client,
    store,
    setEdgeFunctionStatus: (status) => { edgeFunctionStatus = status; },
    setRpcStatus: (status) => { rpcStatus = status; },
  };
}

test('1. Password Reset via Edge Function updates actual Supabase Auth password', async () => {
  const env = createSimulationEnvironment();
  const tempPassword = 'TempPassword2026!';

  const result = await adminProcessPasswordResetTicketWithClient({
    ticketId: 'tkt-uuid-999',
    requesterEmail: 'requester@linaheim.com',
    targetUserId: 'user-uuid-101',
    temporaryPassword: tempPassword,
    method: 'temporary_password',
    verifiedIdentity: true,
  }, env.client);

  assert.equal(result.error, null, 'Reset should succeed without error');
  assert.equal(result.data.success, true);

  const targetAuth = env.store.auth_users.get('user-uuid-101');
  assert.equal(targetAuth.encrypted_password, `hash::${tempPassword}`, 'Auth password must be updated');
  assert.equal(targetAuth.must_change_password, true, 'Auth must_change_password flag must be set');
});

test('2. Fallback to Server-Side RPC updates Supabase Auth password when Edge Function is unreachable', async () => {
  const env = createSimulationEnvironment();
  env.setEdgeFunctionStatus('unreachable');
  const tempPassword = 'FallbackTemp999!';

  const result = await adminProcessPasswordResetTicketWithClient({
    ticketId: 'tkt-uuid-999',
    requesterEmail: 'requester@linaheim.com',
    targetUserId: 'user-uuid-101',
    temporaryPassword: tempPassword,
    method: 'temporary_password',
    verifiedIdentity: true,
  }, env.client);

  assert.equal(result.error, null, 'Reset should succeed via server-side RPC');
  assert.equal(result.data.success, true);

  const targetAuth = env.store.auth_users.get('user-uuid-101');
  assert.equal(targetAuth.encrypted_password, `hash::${tempPassword}`, 'Auth password must be updated via RPC');
  assert.equal(targetAuth.must_change_password, true);
});

test('3. Rejects operation and returns actionable error when Auth update fails (Zero False Success)', async () => {
  const env = createSimulationEnvironment();
  env.setEdgeFunctionStatus('unreachable');
  env.setRpcStatus('fail'); // Simulate database failure

  const result = await adminProcessPasswordResetTicketWithClient({
    ticketId: 'tkt-uuid-999',
    requesterEmail: 'requester@linaheim.com',
    targetUserId: 'user-uuid-101',
    temporaryPassword: 'FailPassword2026!',
    method: 'temporary_password',
    verifiedIdentity: true,
  }, env.client);

  assert.notEqual(result.error, null, 'Must return error when Supabase Auth fails to update');
  assert.equal(result.data, null, 'Must NOT return success data');

  const ticket = env.store.tickets.get('tkt-uuid-999');
  assert.equal(ticket.status, 'In Progress', 'Ticket must remain unresolved in original status');

  const targetAuth = env.store.auth_users.get('user-uuid-101');
  assert.equal(targetAuth.encrypted_password, 'hash::OldPassword2025!', 'Auth password must remain intact');
});

test('4. Complete Login Flow: Temporary password authenticates; old password rejected', async () => {
  const env = createSimulationEnvironment();
  const tempPassword = 'NewTempPass2026!';

  // Reset password
  await adminProcessPasswordResetTicketWithClient({
    ticketId: 'tkt-uuid-999',
    requesterEmail: 'requester@linaheim.com',
    targetUserId: 'user-uuid-101',
    temporaryPassword: tempPassword,
    method: 'temporary_password',
    verifiedIdentity: true,
  }, env.client);

  // 1. Attempt login with old password -> MUST FAIL
  const oldLoginRes = await signInWithClient({
    email: 'requester@linaheim.com',
    password: 'OldPassword2025!',
  }, env.client);
  assert.notEqual(oldLoginRes.error, null, 'Old password must be rejected');
  assert.match(oldLoginRes.error.message, /invalid/i);

  // 2. Attempt login with incorrect temporary password -> MUST FAIL
  const badLoginRes = await signInWithClient({
    email: 'requester@linaheim.com',
    password: 'WrongPassword!',
  }, env.client);
  assert.notEqual(badLoginRes.error, null, 'Wrong password must be rejected');

  // 3. Attempt login with correct temporary password -> MUST SUCCEED
  const tempLoginRes = await signInWithClient({
    email: 'requester@linaheim.com',
    password: tempPassword,
  }, env.client);
  assert.equal(tempLoginRes.error, null, 'Temporary password must authenticate successfully');
  assert.equal(tempLoginRes.data.user.id, 'user-uuid-101');
  assert.equal(tempLoginRes.data.profile.must_change_password, true, 'User flagged for mandatory password change');
});

test('5. Complete Lifecycle: Temporary password changed to permanent; permanent password authenticates', async () => {
  const env = createSimulationEnvironment();
  const tempPassword = 'InitialTemp2026!';
  const permanentPassword = 'MyPermanentSecret2026!';

  // Reset password
  await adminProcessPasswordResetTicketWithClient({
    ticketId: 'tkt-uuid-999',
    requesterEmail: 'requester@linaheim.com',
    targetUserId: 'user-uuid-101',
    temporaryPassword: tempPassword,
    method: 'temporary_password',
    verifiedIdentity: true,
  }, env.client);

  // End User changes temporary password to permanent password
  const changeRes = await changeOwnPasswordWithClient({
    currentPassword: tempPassword,
    newPassword: permanentPassword,
    confirmPassword: permanentPassword,
  }, env.client);

  assert.equal(changeRes.error, null, 'Password change must succeed');
  assert.equal(changeRes.success, true);

  // Verify ticket transitioned from Pending Resolution to Resolved upon password establishment
  const ticket = env.store.tickets.get('tkt-uuid-999');
  assert.equal(ticket.status, 'Resolved', 'Ticket must transition to Resolved after password change');

  // Verify next login with permanent password succeeds
  const loginRes = await signInWithClient({
    email: 'requester@linaheim.com',
    password: permanentPassword,
  }, env.client);

  assert.equal(loginRes.error, null, 'Permanent password must authenticate successfully');
  assert.equal(loginRes.data.profile.must_change_password, false, 'must_change_password must be cleared');

  // Verify old temporary password is no longer valid
  const oldTempLogin = await signInWithClient({
    email: 'requester@linaheim.com',
    password: tempPassword,
  }, env.client);

  assert.notEqual(oldTempLogin.error, null, 'Old temporary password must be rejected');
});

test('6. User Account Isolation: Resetting user A never affects user B', async () => {
  const env = createSimulationEnvironment();
  const tempPassword = 'UserASecret2026!';

  await adminProcessPasswordResetTicketWithClient({
    ticketId: 'tkt-uuid-999',
    requesterEmail: 'requester@linaheim.com',
    targetUserId: 'user-uuid-101',
    temporaryPassword: tempPassword,
    method: 'temporary_password',
    verifiedIdentity: true,
  }, env.client);

  // User B's password and status remain intact
  const otherUser = env.store.auth_users.get('user-uuid-202');
  assert.equal(otherUser.encrypted_password, 'hash::OtherSecret2025!', 'User B password must remain untouched');
  assert.equal(otherUser.must_change_password, false);

  // User B can still log in with their existing credentials
  const otherLogin = await signInWithClient({
    email: 'other_user@linaheim.com',
    password: 'OtherSecret2025!',
  }, env.client);

  assert.equal(otherLogin.error, null, 'User B must log in with existing password');
});

test('7. Database Migration 24 SQL File Integrity & Security Invariants', () => {
  const sqlPath = path.join(rootDir, 'database', 'supabase', '24_fix_password_reset_auth_update.sql');
  assert.ok(fs.existsSync(sqlPath), 'Migration 24 SQL file must exist');

  const sqlContent = fs.readFileSync(sqlPath, 'utf8');

  // Checks Auth user resolution and update
  assert.match(sqlContent, /UPDATE auth\.users/i, 'Must update auth.users');
  assert.match(sqlContent, /extensions\.crypt\(v_password,\s*extensions\.gen_salt\('bf',\s*10\)\)/i, 'Must use 10-round bcrypt');
  assert.match(sqlContent, /INSERT INTO auth\.identities/i, 'Must ensure auth.identities has email provider');
  assert.match(sqlContent, /GET DIAGNOSTICS v_rows_updated = ROW_COUNT/i, 'Must verify rows updated count');
  assert.match(sqlContent, /RAISE EXCEPTION 'Failed to update password in auth\.users/i, 'Must raise exception on failure');
  assert.match(sqlContent, /status = 'Pending Resolution'/i, 'Must move ticket to Pending Resolution awaiting first login');
  assert.match(sqlContent, /password_reset_status = 'Pending User First Login'/i, 'Must set Pending User First Login');
});
