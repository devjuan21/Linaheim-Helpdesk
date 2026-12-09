import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  formatProfile,
  classifyAuthError,
  signInWithClient,
  getCurrentSessionWithClient,
  adminProvisionUserWithClient,
  adminSetUserActiveStatusWithClient,
  adminDeleteUserWithClient,
} from '../src/services/authCore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

/**
 * Creates an in-memory mock Supabase client that enforces the exact 4-role RBAC
 * and FK ON DELETE SET NULL / deactivation semantics of Migrations 06 & 07
 * without touching any live Supabase accounts or network endpoints.
 */
function createMockSupabaseEnv({ rpcMissing = false, authFailure = null } = {}) {
  const state = {
    callerId: null,
    signOutCalls: 0,
    rpcCalls: [],
    auditLogs: [],
    profiles: new Map([
      [
        'sa-1',
        {
          id: 'sa-1',
          email: 'superadmin@linaheim.com',
          first_name: 'Lina',
          last_name: 'Root',
          role_id: 1,
          roles: { id: 1, name: 'Super Admin', slug: 'super_admin' },
          department_id: 1,
          departments: { id: 1, name: 'Executive IT' },
          company_id: 1,
          companies: { id: 1, name: 'Linaheim Corporate', code: 'LINA' },
          is_active: true,
        },
      ],
      [
        'admin-1',
        {
          id: 'admin-1',
          email: 'admin@linaheim.com',
          first_name: 'Alex',
          last_name: 'Admin',
          role_id: 2,
          roles: { id: 2, name: 'Admin', slug: 'admin' },
          department_id: 1,
          departments: { id: 1, name: 'IT Operations' },
          company_id: 1,
          companies: { id: 1, name: 'Linaheim Corporate', code: 'LINA' },
          is_active: true,
        },
      ],
      [
        'tech-1',
        {
          id: 'tech-1',
          email: 'tech@linaheim.com',
          first_name: 'Sam',
          last_name: 'Support',
          role_id: 3,
          roles: { id: 3, name: 'IT Support', slug: 'it_support' },
          department_id: 1,
          departments: { id: 1, name: 'Service Desk' },
          company_id: 1,
          companies: { id: 1, name: 'Linaheim Corporate', code: 'LINA' },
          is_active: true,
        },
      ],
      [
        'user-1',
        {
          id: 'user-1',
          email: 'employee@linaheim.com',
          first_name: 'Jamie',
          last_name: 'Employee',
          role_id: 4,
          roles: { id: 4, name: 'End User', slug: 'end_user' },
          department_id: 2,
          departments: { id: 2, name: 'Finance' },
          company_id: 1,
          companies: { id: 1, name: 'Linaheim Corporate', code: 'LINA' },
          is_active: true,
        },
      ],
    ]),
    tickets: [
      {
        id: 'tkt-101',
        ticket_number: 'TKT-000101',
        requester_id: 'user-1',
        requester_name: 'Jamie Employee',
        requester_email: 'employee@linaheim.com',
        assigned_to: 'tech-1',
        subject: 'Cannot access payroll portal',
      },
    ],
    ticketMessages: [
      {
        id: 'msg-1',
        ticket_id: 'tkt-101',
        author_id: 'user-1',
        author_name: 'Jamie Employee',
        body: 'Locked out since morning.',
        is_internal: false,
      },
      {
        id: 'msg-2',
        ticket_id: 'tkt-101',
        author_id: 'tech-1',
        author_name: 'Sam Support',
        body: 'Internal work note: verified SSO assertion.',
        is_internal: true,
      },
    ],
  };

  function getActiveCallerRole() {
    if (!state.callerId) return null;
    const caller = state.profiles.get(state.callerId);
    if (!caller || !caller.is_active) return null;
    return caller.roles.slug;
  }

  const client = {
    auth: {
      async signInWithPassword({ email }) {
        if (authFailure) {
          return { data: { user: null, session: null }, error: authFailure };
        }
        const matched = [...state.profiles.values()].find(
          (p) => p.email.toLowerCase() === email.toLowerCase()
        );
        if (!matched) {
          return {
            data: { user: null, session: null },
            error: {
              code: 'invalid_credentials',
              message: 'Invalid login credentials',
              status: 400,
            },
          };
        }
        if (matched.banned_until) {
          return {
            data: { user: null, session: null },
            error: {
              code: 'user_banned',
              message: 'User is banned',
              status: 400,
            },
          };
        }
        return {
          data: {
            user: { id: matched.id, email: matched.email },
            session: { access_token: 'mock-jwt-token', user: { id: matched.id } },
          },
          error: null,
        };
      },
      async signOut() {
        state.signOutCalls += 1;
        return { error: null };
      },
      async getSession() {
        if (!state.callerId) {
          return { data: { session: null }, error: null };
        }
        return {
          data: { session: { user: { id: state.callerId } } },
          error: null,
        };
      },
    },
    from(table) {
      return {
        select() {
          return {
            eq(col, val) {
              return {
                async maybeSingle() {
                  if (table === 'profiles' && col === 'id') {
                    return { data: state.profiles.get(val) || null, error: null };
                  }
                  return { data: null, error: null };
                },
              };
            },
          };
        },
      };
    },
    async rpc(fnName, params) {
      state.rpcCalls.push({ fnName, params });

      if (rpcMissing && fnName === 'admin_provision_user') {
        return {
          data: null,
          error: {
            code: 'PGRST202',
            status: 404,
            message:
              'Could not find the function public.admin_provision_user(p_company_id, p_department_id, p_email, p_first_name, p_last_name, p_password, p_phone_number, p_role_slug) in the schema cache',
          },
        };
      }

      const callerRole = getActiveCallerRole();

      if (fnName === 'admin_provision_user') {
        if (!state.callerId) {
          return { data: null, error: { code: '42501', message: 'Unauthorized: Authentication required' } };
        }
        if (!['super_admin', 'admin'].includes(callerRole)) {
          return {
            data: null,
            error: {
              code: '42501',
              message: 'Forbidden: Only active Admins and Super Admins can provision accounts',
            },
          };
        }
        if (params.p_role_slug === 'super_admin') {
          return {
            data: null,
            error: {
              code: '42501',
              message: 'Forbidden: Super Admin accounts cannot be created via standard provisioning',
            },
          };
        }
        if (callerRole === 'admin' && !['it_support', 'end_user'].includes(params.p_role_slug)) {
          return {
            data: null,
            error: {
              code: '42501',
              message: 'Forbidden: Admins can only create IT Support and End-User accounts',
            },
          };
        }

        const newId = `prov-${state.profiles.size + 1}`;
        const roleMap = {
          admin: { id: 2, name: 'Admin', slug: 'admin' },
          it_support: { id: 3, name: 'IT Support', slug: 'it_support' },
          end_user: { id: 4, name: 'End User', slug: 'end_user' },
        };
        state.profiles.set(newId, {
          id: newId,
          email: params.p_email,
          first_name: params.p_first_name,
          last_name: params.p_last_name,
          role_id: roleMap[params.p_role_slug].id,
          roles: roleMap[params.p_role_slug],
          department_id: params.p_department_id,
          company_id: params.p_company_id ?? 1,
          is_active: true,
        });
        state.auditLogs.push({
          actor_id: state.callerId,
          action: 'account_provisioned',
          entity_id: newId,
        });
        return {
          data: {
            success: true,
            user_id: newId,
            email: params.p_email,
            role: params.p_role_slug,
          },
          error: null,
        };
      }

      if (fnName === 'admin_set_user_active_status') {
        if (!['super_admin', 'admin'].includes(callerRole)) {
          return {
            data: null,
            error: {
              code: '42501',
              message: 'Forbidden: Only active Admins and Super Admins can manage account status',
            },
          };
        }
        if (params.p_target_user_id === state.callerId) {
          return {
            data: null,
            error: { code: '42501', message: 'Forbidden: You cannot modify your own active status' },
          };
        }
        const target = state.profiles.get(params.p_target_user_id);
        if (!target) {
          return { data: null, error: { code: 'P0002', message: 'Target account profile not found' } };
        }
        if (target.roles.slug === 'super_admin') {
          return {
            data: null,
            error: {
              code: '42501',
              message: 'Forbidden: Super Admin accounts cannot be deactivated via standard account management',
            },
          };
        }
        if (callerRole === 'admin' && !['it_support', 'end_user'].includes(target.roles.slug)) {
          return {
            data: null,
            error: {
              code: '42501',
              message: 'Forbidden: Admins can only activate or deactivate IT Support and End-User accounts',
            },
          };
        }
        target.is_active = params.p_is_active;
        target.banned_until = params.p_is_active ? null : '2999-12-31T23:59:59Z';
        state.auditLogs.push({
          actor_id: state.callerId,
          action: params.p_is_active ? 'account_reactivated' : 'account_deactivated',
          entity_id: target.id,
          reason: params.p_reason,
        });
        return {
          data: { success: true, user_id: target.id, email: target.email, is_active: target.is_active },
          error: null,
        };
      }

      if (fnName === 'admin_delete_user') {
        if (!['super_admin', 'admin'].includes(callerRole)) {
          return {
            data: null,
            error: { code: 'P0001', message: 'You are not authorized to delete this profile.' },
          };
        }
        if (params.p_target_user_id === state.callerId) {
          return {
            data: null,
            error: { code: 'P0001', message: 'Forbidden: You cannot delete your own active account.' },
          };
        }
        const target = state.profiles.get(params.p_target_user_id);
        if (!target) {
          return { data: null, error: { code: 'P0002', message: 'Target account profile not found' } };
        }
        if (callerRole === 'admin' && target.roles.slug === 'super_admin') {
          return {
            data: null,
            error: {
              code: 'P0001',
              message: 'Forbidden: Admins cannot delete Super Admin accounts.',
            },
          };
        }
        if (target.roles.slug === 'super_admin' && target.is_active) {
          const remaining = [...state.profiles.values()].filter(
            (p) => p.roles.slug === 'super_admin' && p.is_active && p.id !== target.id
          ).length;
          if (remaining < 1) {
            return {
              data: null,
              error: {
                code: 'P0001',
                message: 'Forbidden: Cannot delete the last active Super Admin account.',
              },
            };
          }
        }
        state.profiles.delete(target.id);
        // Simulate ON DELETE SET NULL on tickets & ticket_messages
        for (const tkt of state.tickets) {
          if (tkt.requester_id === target.id) tkt.requester_id = null;
          if (tkt.assigned_to === target.id) tkt.assigned_to = null;
        }
        for (const msg of state.ticketMessages) {
          if (msg.author_id === target.id) msg.author_id = null;
        }
        state.auditLogs.push({
          actor_id: state.callerId,
          action: 'account_deleted',
          entity_id: target.id,
          reason: params.p_reason,
        });
        return {
          data: { success: true, deleted_user_id: target.id, email: target.email, role: target.roles.slug },
          error: null,
        };
      }

      return { data: null, error: { code: 'PGRST202', message: `Unknown RPC ${fnName}` } };
    },
  };

  return { state, client };
}

test('1. Authorized & unauthorized account deletion allows Super Admin and Admin (except targeting Super Admin), blocks self-delete, and preserves ticket history', async () => {
  const { state, client } = createMockSupabaseEnv();

  // Unauthorized: Admin cannot permanently delete a Super Admin account
  state.callerId = 'admin-1';
  const adminDelSa = await adminDeleteUserWithClient({ targetUserId: 'sa-1' }, client);
  assert.equal(adminDelSa.data, null);
  assert.equal(adminDelSa.error.code, 'P0001');
  assert.match(adminDelSa.error.message, /cannot delete Super Admin/i);
  assert.ok(state.profiles.has('sa-1'));

  // Unauthorized: Admin cannot delete their own active account
  const adminSelfDel = await adminDeleteUserWithClient({ targetUserId: 'admin-1' }, client);
  assert.equal(adminSelfDel.error.code, 'P0001');
  assert.match(adminSelfDel.error.message, /cannot delete your own active account/i);

  // Unauthorized: IT Support cannot delete accounts
  state.callerId = 'tech-1';
  const techDel = await adminDeleteUserWithClient({ targetUserId: 'user-1' }, client);
  assert.equal(techDel.error.code, 'P0001');

  // Unauthorized: Super Admin cannot delete their own active account
  state.callerId = 'sa-1';
  const selfDel = await adminDeleteUserWithClient({ targetUserId: 'sa-1' }, client);
  assert.equal(selfDel.error.code, 'P0001');
  assert.match(selfDel.error.message, /cannot delete your own active account/i);

  // Authorized: Admin permanently deletes End-User account; ticket & comments remain via SET NULL
  state.callerId = 'admin-1';
  const authorizedDel = await adminDeleteUserWithClient(
    { targetUserId: 'user-1', reason: 'GDPR erasure request' },
    client
  );
  assert.equal(authorizedDel.error, null);
  assert.equal(authorizedDel.data.deleted_user_id, 'user-1');
  assert.equal(state.profiles.has('user-1'), false);

  // Ticket, public comment, and internal work note remain intact
  assert.equal(state.tickets.length, 1);
  assert.equal(state.tickets[0].requester_id, null);
  assert.equal(state.tickets[0].requester_name, 'Jamie Employee');
  assert.equal(state.ticketMessages.length, 2);
  assert.equal(state.ticketMessages[0].author_id, null);
  assert.equal(state.ticketMessages[1].is_internal, true);

  // Audit log recorded
  assert.equal(state.auditLogs.at(-1).action, 'account_deleted');
  assert.equal(state.auditLogs.at(-1).reason, 'GDPR erasure request');
});

test('2. Account deactivation workflow blocks login & revokes active session while preserving 100% of ticket attribution', async () => {
  const { state, client } = createMockSupabaseEnv();

  // Admin deactivates End-User
  state.callerId = 'admin-1';
  const deactRes = await adminSetUserActiveStatusWithClient(
    { targetUserId: 'user-1', isActive: false, reason: 'Employee offboarded' },
    client
  );
  assert.equal(deactRes.error, null);
  assert.equal(deactRes.data.is_active, false);

  // Ticket history remains directly linked to user-1
  assert.equal(state.tickets[0].requester_id, 'user-1');
  assert.equal(state.ticketMessages[0].author_id, 'user-1');
  assert.equal(state.auditLogs.at(-1).action, 'account_deactivated');

  // Deactivated user attempting login gets user_banned classification
  const loginRes = await signInWithClient(
    { email: 'employee@linaheim.com', password: 'Password123!' },
    client
  );
  assert.equal(loginRes.data, null);
  assert.equal(loginRes.error.code, 'user_banned');

  // If a pre-existing JWT session existed while profile.is_active became false, getCurrentSession signs out
  state.callerId = 'user-1';
  const sessionCheck = await getCurrentSessionWithClient(client);
  assert.equal(sessionCheck.session, null);
  assert.equal(sessionCheck.profile, null);
  assert.ok(state.signOutCalls >= 1);
});

test('3. Admin & Super Admin account provisioning permissions match exact RPC signature and 4-role model', async () => {
  const { state, client } = createMockSupabaseEnv();

  // Super Admin can provision Admin, IT Support, and End-User
  state.callerId = 'sa-1';
  const provAdmin = await adminProvisionUserWithClient(
    {
      email: 'New.Admin@Linaheim.com ',
      password: 'TempPassword#1',
      firstName: 'Dana',
      lastName: 'Director',
      roleSlug: 'admin',
      departmentId: '1',
      companyId: '1',
      phoneNumber: '+63 917 000 0000',
    },
    client
  );
  assert.equal(provAdmin.error, null);
  assert.equal(provAdmin.data.email, 'new.admin@linaheim.com');
  assert.equal(provAdmin.data.role, 'admin');

  // Verify exact RPC parameter names sent to PostgREST
  assert.deepEqual(state.rpcCalls[0], {
    fnName: 'admin_provision_user',
    params: {
      p_email: 'new.admin@linaheim.com',
      p_password: 'TempPassword#1',
      p_first_name: 'Dana',
      p_last_name: 'Director',
      p_role_slug: 'admin',
      p_department_id: 1,
      p_company_id: 1,
      p_phone_number: '+63 917 000 0000',
    },
  });

  // Admin can provision IT Support and End-User
  state.callerId = 'admin-1';
  const provTech = await adminProvisionUserWithClient(
    {
      email: 'new.tech@linaheim.com',
      password: 'TempPassword#1',
      firstName: 'Taylor',
      lastName: 'Tech',
      roleSlug: 'it_support',
      departmentId: 1,
      companyId: 1,
    },
    client
  );
  assert.equal(provTech.error, null);
  assert.equal(provTech.data.role, 'it_support');
});

test('4. Unauthorized role escalation is blocked on both client guard and server RPC', async () => {
  const { state, client } = createMockSupabaseEnv();

  // Super Admin or Admin attempting to provision super_admin is rejected before RPC call
  state.callerId = 'sa-1';
  const saAttempt = await adminProvisionUserWithClient(
    {
      email: 'root2@linaheim.com',
      password: 'TempPassword#1',
      firstName: 'Root',
      lastName: 'Two',
      roleSlug: 'super_admin',
    },
    client
  );
  assert.equal(saAttempt.data, null);
  assert.equal(saAttempt.error.code, 'forbidden');
  assert.equal(state.rpcCalls.length, 0);

  // Admin attempting to provision another Admin is rejected by trusted server-side check
  state.callerId = 'admin-1';
  const adminCreateAdmin = await adminProvisionUserWithClient(
    {
      email: 'peer.admin@linaheim.com',
      password: 'TempPassword#1',
      firstName: 'Peer',
      lastName: 'Admin',
      roleSlug: 'admin',
    },
    client
  );
  assert.equal(adminCreateAdmin.data, null);
  assert.equal(adminCreateAdmin.error.code, '42501');

  // IT Support attempting to provision End-User is rejected by server-side check
  state.callerId = 'tech-1';
  const techCreateUser = await adminProvisionUserWithClient(
    {
      email: 'unauthorized@linaheim.com',
      password: 'TempPassword#1',
      firstName: 'Unauth',
      lastName: 'User',
      roleSlug: 'end_user',
    },
    client
  );
  assert.equal(techCreateUser.data, null);
  assert.equal(techCreateUser.error.code, '42501');

  // Admin attempting to deactivate another Admin or Super Admin is rejected
  state.callerId = 'admin-1';
  const adminDeactSa = await adminSetUserActiveStatusWithClient(
    { targetUserId: 'sa-1', isActive: false },
    client
  );
  assert.equal(adminDeactSa.error.code, '42501');
});

test('5. Missing RPC (HTTP 404 / PGRST202) and invalid provisioning inputs return actionable errors', async () => {
  const { state, client } = createMockSupabaseEnv({ rpcMissing: true });
  state.callerId = 'sa-1';

  // Invalid email
  const badEmail = await adminProvisionUserWithClient(
    {
      email: 'invalid-email',
      password: 'TempPassword#1',
      firstName: 'Test',
      lastName: 'User',
      roleSlug: 'end_user',
    },
    client
  );
  assert.equal(badEmail.error.code, 'validation_failed');

  // Short password
  const shortPw = await adminProvisionUserWithClient(
    {
      email: 'valid@linaheim.com',
      password: 'short',
      firstName: 'Test',
      lastName: 'User',
      roleSlug: 'end_user',
    },
    client
  );
  assert.equal(shortPw.error.code, 'validation_failed');

  // Missing RPC (404 / PGRST202) surfaces explicit deployment/schema-cache diagnostic
  const missingRpc = await adminProvisionUserWithClient(
    {
      email: 'valid@linaheim.com',
      password: 'TempPassword#1',
      firstName: 'Test',
      lastName: 'User',
      roleSlug: 'end_user',
    },
    client
  );
  assert.equal(missingRpc.data, null);
  assert.equal(missingRpc.error.code, 'rpc_not_found');
  assert.match(missingRpc.error.message, /Migration 06/i);
});

test('6. Login HTTP 400 error handling classifies distinct GoTrue error_code responses without assuming cause', async () => {
  // 6a. invalid_credentials
  const errInvalid = classifyAuthError({
    code: 'invalid_credentials',
    message: 'Invalid login credentials',
    status: 400,
  });
  assert.equal(errInvalid.code, 'invalid_credentials');
  assert.equal(errInvalid.status, 400);

  // 6b. email_not_confirmed
  const errUnconfirmed = classifyAuthError({
    error_code: 'email_not_confirmed',
    message: 'Email not confirmed',
    status: 400,
  });
  assert.equal(errUnconfirmed.code, 'email_not_confirmed');

  // 6c. user_banned
  const errBanned = classifyAuthError({
    code: 'user_banned',
    message: 'User is banned',
    status: 400,
  });
  assert.equal(errBanned.code, 'user_banned');

  // 6d. email_provider_disabled
  const errDisabled = classifyAuthError({
    code: 'email_provider_disabled',
    message: 'Email logins are disabled',
    status: 400,
  });
  assert.equal(errDisabled.code, 'email_provider_disabled');

  // 6e. GoTrue NULL token scan schema error
  const errSchema = classifyAuthError({
    message: 'Database error querying schema',
    status: 500,
  });
  assert.equal(errSchema.code, 'auth_schema_error');

  // 6f. Profile normalization preserves isActive = false
  const formatted = formatProfile({
    id: 'u-inactive',
    email: 'inactive@linaheim.com',
    first_name: 'Ina',
    last_name: 'Active',
    is_active: false,
    roles: { slug: 'end_user', name: 'End User' },
  });
  assert.equal(formatted.isActive, false);
});

test('7. SQL migrations preserve security invariants, least-privilege grants, and no direct auth.* writes or service_role exposure', () => {
  const mig01 = fs.readFileSync(
    path.join(projectRoot, 'database/supabase/01_init_schema.sql'),
    'utf8'
  );
  const mig02 = fs.readFileSync(
    path.join(projectRoot, 'database/supabase/02_functions_and_triggers.sql'),
    'utf8'
  );
  const mig03 = fs.readFileSync(
    path.join(projectRoot, 'database/supabase/03_rls_security_policies.sql'),
    'utf8'
  );
  const mig04 = fs.readFileSync(
    path.join(projectRoot, 'database/supabase/04_seed_data.sql'),
    'utf8'
  );
  const mig05 = fs.readFileSync(
    path.join(projectRoot, 'database/supabase/05_verification.sql'),
    'utf8'
  );
  const mig06 = fs.readFileSync(
    path.join(projectRoot, 'database/supabase/06_admin_provision_user.sql'),
    'utf8'
  );
  const mig07 = fs.readFileSync(
    path.join(projectRoot, 'database/supabase/07_fix_user_deletion_and_rbac.sql'),
    'utf8'
  );
  const runAll = fs.readFileSync(
    path.join(projectRoot, 'database/supabase/run_all.sql'),
    'utf8'
  );
  const edgeFn = fs.readFileSync(
    path.join(projectRoot, 'supabase/functions/admin-provision-user/index.ts'),
    'utf8'
  );

  // run_all.sql must NOT contain psql \ir or \i meta-commands (outside comments)
  const runAllNonComments = runAll
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  assert.doesNotMatch(runAllNonComments, /\\ir\b|\\i\b/);
  assert.match(runAll, /06_admin_provision_user\.sql/);
  assert.match(runAll, /07_fix_user_deletion_and_rbac\.sql/);

  // Migration 01 must NOT contain destructive DROP TABLE ... CASCADE
  assert.doesNotMatch(mig01, /DROP TABLE[\s\S]*CASCADE/i);
  assert.match(mig01, /ALTER COLUMN ticket_number DROP DEFAULT/);

  // Migration 02 & 03 enforce active caller & anti-spoofing
  assert.match(mig02, /fn_ticket_messages_before_insert/);
  assert.match(mig03, /public\.current_user_role\(\) IS NOT NULL/);
  assert.match(mig03, /settings_super_admin_all/);
  assert.match(mig03, /settings_admin_update_authorized/);

  // Migration 04 defaults NULL role_id to least-privilege 'end_user', NEVER 'super_admin'
  assert.doesNotMatch(
    mig04,
    /SET role_id = \(SELECT id FROM public\.roles WHERE slug = 'super_admin'/
  );
  assert.match(mig04, /SET role_id = \(SELECT id FROM public\.roles WHERE slug = 'end_user'/);

  // Migration 05 is strictly read-only (zero INSERT INTO / UPDATE / DELETE FROM / nextval calls)
  const mig05NonComments = mig05
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  assert.doesNotMatch(
    mig05NonComments,
    /\b(INSERT\s+INTO|UPDATE\s+\w+|DELETE\s+FROM|DROP\s+TABLE|ALTER\s+TABLE|nextval\s*\()/i
  );

  // Migration 06 & 07 do NOT directly write to auth.users or auth.identities
  const mig06NonComments = mig06
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  const mig07NonComments = mig07
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  assert.doesNotMatch(mig06NonComments, /INSERT\s+INTO\s+auth\.(users|identities)/i);
  assert.doesNotMatch(mig07NonComments, /DELETE\s+FROM\s+auth\.(users|sessions)/i);
  assert.doesNotMatch(mig07NonComments, /UPDATE\s+auth\.users/i);

  // Migration 06 restricts admin_complete_user_provisioning strictly to service_role
  assert.match(
    mig06,
    /REVOKE ALL ON FUNCTION public\.admin_complete_user_provisioning[\s\S]*FROM PUBLIC, anon, authenticated/
  );
  assert.match(
    mig06,
    /GRANT EXECUTE ON FUNCTION public\.admin_complete_user_provisioning[\s\S]*TO service_role/
  );
  assert.match(mig06, /NOTIFY pgrst, 'reload schema'/);

  // Migration 07 targeted trigger cleanup & Super Admin safeguards
  assert.match(mig07, /DROP POLICY IF EXISTS "profiles_admin_all" ON public\.profiles/);
  assert.match(mig07, /ILIKE '%You are not authorized to delete this profile%'/);
  assert.match(mig07, /Cannot delete the last active Super Admin account/);
  assert.match(mig07, /You cannot delete your own active account/);
  assert.match(mig07, /admin_set_user_active_status/);
  assert.match(mig07, /admin_authorize_user_deletion/);
  assert.match(mig07, /admin_delete_user/);

  // Edge Function uses official Supabase Auth Admin API
  assert.match(edgeFn, /auth\.admin\.createUser/);
  assert.match(edgeFn, /auth\.admin\.updateUserById/);
  assert.match(edgeFn, /auth\.admin\.deleteUser/);
});

test('8. Frontend authCore invokes admin-provision-user Edge Function when functions.invoke is present without exposing service_role', async () => {
  const calls = [];
  const edgeClient = {
    functions: {
      async invoke(fnName, options) {
        calls.push({ fnName, body: options.body });
        if (options.body.action === 'provision') {
          return {
            data: {
              success: true,
              user_id: 'edge-u-1',
              email: options.body.email,
              role: options.body.role_slug,
            },
            error: null,
          };
        }
        if (options.body.action === 'set_active_status') {
          return {
            data: {
              success: true,
              user_id: options.body.target_user_id,
              is_active: options.body.is_active,
            },
            error: null,
          };
        }
        if (options.body.action === 'delete_user') {
          return {
            data: {
              success: true,
              deleted_user_id: options.body.target_user_id,
            },
            error: null,
          };
        }
        return { data: null, error: new Error('Unexpected action') };
      },
    },
  };

  const provRes = await adminProvisionUserWithClient(
    {
      email: 'Edge.User@Linaheim.com',
      password: 'StrongPassword#1',
      firstName: 'Edge',
      lastName: 'User',
      roleSlug: 'end_user',
      departmentId: '2',
      companyId: '1',
    },
    edgeClient
  );
  assert.equal(provRes.error, null);
  assert.equal(provRes.data.user_id, 'edge-u-1');
  assert.equal(calls[0].fnName, 'admin-provision-user');
  assert.equal(calls[0].body.action, 'provision');
  assert.equal(calls[0].body.email, 'edge.user@linaheim.com');

  const statusRes = await adminSetUserActiveStatusWithClient(
    { targetUserId: 'edge-u-1', isActive: false, reason: 'Leave of absence' },
    edgeClient
  );
  assert.equal(statusRes.error, null);
  assert.equal(statusRes.data.is_active, false);
  assert.equal(calls[1].body.action, 'set_active_status');

  const delRes = await adminDeleteUserWithClient(
    { targetUserId: 'edge-u-1', reason: 'Test account cleanup' },
    edgeClient
  );
  assert.equal(delRes.error, null);
  assert.equal(delRes.data.deleted_user_id, 'edge-u-1');
  assert.equal(calls[2].body.action, 'delete_user');
});

test('9. Network/fetch errors and unconfigured Supabase placeholder URLs never surface raw "Failed to fetch" or false credential errors', async () => {
  // 9a. classifyAuthError handles AuthRetryableFetchError / Failed to fetch
  const netErr = classifyAuthError({
    name: 'AuthRetryableFetchError',
    message: 'Failed to fetch',
    status: 0,
  });
  assert.equal(netErr.code, 'network_error');
  assert.doesNotMatch(netErr.message, /invalid email or password/i);
  assert.match(netErr.message, /unable to connect to the authentication service/i);

  // 9b. signInWithClient catches thrown TypeError('Failed to fetch')
  const throwingClient = {
    supabaseUrl: 'https://valid-project.supabase.co',
    auth: {
      async signInWithPassword() {
        throw new TypeError('Failed to fetch');
      },
    },
  };
  const thrownRes = await signInWithClient(
    { email: 'danica@example.com', password: 'password123' },
    throwingClient
  );
  assert.equal(thrownRes.data, null);
  assert.equal(thrownRes.error.code, 'network_error');
  assert.match(thrownRes.error.message, /unable to connect to the authentication service/i);

  // 9c. signInWithClient detects unconfigured placeholder URL
  const placeholderClient = {
    supabaseUrl: 'https://placeholder-project.supabase.co',
    auth: {
      async signInWithPassword() {
        throw new Error('Should not be called when placeholder URL is active');
      },
    },
  };
  const placeholderRes = await signInWithClient(
    { email: 'danica@example.com', password: 'password123' },
    placeholderClient
  );
  assert.equal(placeholderRes.data, null);
  assert.equal(placeholderRes.error.code, 'supabase_not_configured');
  assert.match(placeholderRes.error.message, /VITE_SUPABASE_URL/);

  // 9d. supabase.js supports both VITE_SUPABASE_PUBLISHABLE_KEY and VITE_SUPABASE_ANON_KEY
  const supabaseSrc = fs.readFileSync(path.join(projectRoot, 'src/utils/supabase.js'), 'utf8');
  assert.match(supabaseSrc, /VITE_SUPABASE_PUBLISHABLE_KEY/);
  assert.match(supabaseSrc, /VITE_SUPABASE_ANON_KEY/);
  assert.match(supabaseSrc, /isSupabaseConfigured/);
  assert.doesNotMatch(supabaseSrc, /service_role/i);
});

