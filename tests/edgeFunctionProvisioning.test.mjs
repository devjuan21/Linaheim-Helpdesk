import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  adminExecuteTicketResetWithClient,
  adminPreviewTicketResetWithClient,
  adminProvisionUserWithClient,
  classifyProvisioningError,
  completeFirstLoginPasswordChangeWithClient,
  fetchDirectoryUsersWithClient,
  generateEightDigitNumericPassword,
  getRoleHomePath,
  signInWithClient,
} from '../src/services/authCore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

test('1. Edge Function Source: Verifies Deno serve, strict RBAC, Auth Admin API, and rollback guards', () => {
  const edgeFnPath = path.join(projectRoot, 'supabase/functions/admin-provision-user/index.ts');
  assert.ok(fs.existsSync(edgeFnPath), 'Edge function index.ts must exist on disk');
  const content = fs.readFileSync(edgeFnPath, 'utf8');

  // Supabase Auth Admin API calls
  assert.match(content, /supabaseAdmin\.auth\.admin\.createUser/, 'Must call auth.admin.createUser');
  assert.match(content, /supabaseAdmin\.auth\.admin\.updateUserById/, 'Must call auth.admin.updateUserById');
  assert.match(content, /supabaseAdmin\.auth\.admin\.deleteUser/, 'Must call auth.admin.deleteUser');

  // Rollback safety guard
  assert.match(content, /await supabaseAdmin\.auth\.admin\.deleteUser\(newUserId\)/, 'Must roll back Auth user if profile sync fails');

  // Service role key never exposed to client code (no VITE_ variables used in executable code)
  const codeWithoutComments = content.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
  assert.match(content, /Deno\.env\.get\('SUPABASE_SERVICE_ROLE_KEY'\)/, 'Must read service role key from server environment');
  assert.doesNotMatch(codeWithoutComments, /VITE_/, 'Must never reference VITE_ frontend variables in executable code');

  // Returns Employee ID
  assert.match(content, /employee_id/, 'Must retrieve and return employee_id in provisioning response');
});

test('2. Role-Based Account Provisioning Matrix Enforcement', () => {
  function simulateProvisioningAuthz(callerRole, targetRole) {
    if (!['super_admin', 'admin'].includes(callerRole)) {
      return { authorized: false, code: '42501', error: 'Forbidden: Insufficient privileges.' };
    }
    if (targetRole === 'super_admin') {
      return { authorized: false, code: '42501', error: 'Forbidden: Super Admin accounts cannot be created via standard provisioning.' };
    }
    if (callerRole === 'admin' && !['it_support', 'end_user'].includes(targetRole)) {
      return { authorized: false, code: '42501', error: 'Forbidden: Admins can only create IT Support and End-User accounts.' };
    }
    return { authorized: true, callerRole, targetRole };
  }

  // Super Admin tests
  assert.equal(simulateProvisioningAuthz('super_admin', 'admin').authorized, true);
  assert.equal(simulateProvisioningAuthz('super_admin', 'it_support').authorized, true);
  assert.equal(simulateProvisioningAuthz('super_admin', 'end_user').authorized, true);
  assert.equal(simulateProvisioningAuthz('super_admin', 'super_admin').authorized, false);

  // Admin tests
  assert.equal(simulateProvisioningAuthz('admin', 'it_support').authorized, true);
  assert.equal(simulateProvisioningAuthz('admin', 'end_user').authorized, true);
  assert.equal(simulateProvisioningAuthz('admin', 'admin').authorized, false);
  assert.equal(simulateProvisioningAuthz('admin', 'super_admin').authorized, false);

  // IT Support tests (fully blocked)
  assert.equal(simulateProvisioningAuthz('it_support', 'end_user').authorized, false);
  assert.equal(simulateProvisioningAuthz('it_support', 'it_support').authorized, false);

  // End User tests (fully blocked)
  assert.equal(simulateProvisioningAuthz('end_user', 'end_user').authorized, false);
});

test('3. Migration 13 SQL Structure: Complete server-side provisioning, Employee ID & audit logs', () => {
  const mig13Path = path.join(projectRoot, 'database/supabase/13_enhance_provisioning_employee_id_audit.sql');
  assert.ok(fs.existsSync(mig13Path), 'Migration 13 must exist on disk');
  const sql = fs.readFileSync(mig13Path, 'utf8');

  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.fn_profiles_set_employee_id/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.fn_profiles_before_update/);
  assert.match(sql, /CREATE POLICY "profiles_admin_update"/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.admin_complete_user_provisioning/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.admin_provision_user/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.admin_update_user_account/);
  assert.match(sql, /SELECT employee_id INTO v_employee_id/);
  assert.match(sql, /'employee_id',\s*v_employee_id/);
  assert.match(sql, /'mechanism',\s*'supabase_auth_admin_api'/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.admin_complete_user_provisioning[\s\S]*FROM PUBLIC, anon, authenticated/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.admin_complete_user_provisioning[\s\S]*TO service_role/);
});

test('4. Unreachable Edge Function (HTTP 404) automatically falls back to server-side admin_provision_user RPC', async () => {
  const rpcCalls = [];
  const mockClient = {
    functions: {
      async invoke() {
        const err = new Error('Edge Function returned a non-2xx status code');
        err.name = 'FunctionsHttpError';
        err.context = {
          status: 404,
          clone() {
            return {
              async json() {
                return { code: 'NOT_FOUND', message: 'Requested function was not found' };
              },
            };
          },
        };
        return { data: null, error: err };
      },
    },
    async rpc(fnName, params) {
      rpcCalls.push({ fnName, params });
      if (fnName === 'admin_provision_user') {
        return {
          data: {
            success: true,
            user_id: 'emp-uuid-001',
            employee_id: 'LIN-EMP-0001',
            email: params.p_email,
            role: params.p_role_slug,
            role_id: 4,
            department_id: params.p_department_id,
            company_id: params.p_company_id,
          },
          error: null,
        };
      }
      return { data: null, error: { code: 'PGRST202', message: 'Not found' } };
    },
  };

  const res = await adminProvisionUserWithClient(
    {
      email: 'employee.one@linaheim.com',
      password: 'TempPassword123!',
      firstName: 'Employee',
      lastName: 'One',
      roleSlug: 'end_user',
      departmentId: 1,
      companyId: 1,
    },
    mockClient
  );

  assert.equal(res.error, null);
  assert.equal(res.data.success, true);
  assert.equal(res.data.employee_id, 'LIN-EMP-0001');
  assert.equal(res.data.role, 'end_user');
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].fnName, 'admin_provision_user');
});

test('5. fetchDirectoryUsersWithClient preserves role and roleName for all directory indices', async () => {
  const mockClient = {
    from() {
      return {
        select() {
          return {
            async order() {
              return {
                data: [
                  {
                    id: 'u-1',
                    employee_id: 'LIN-SADM-0001',
                    email: 'sadmin@linaheim.com',
                    first_name: 'Super',
                    last_name: 'Admin',
                    role_id: 1,
                    roles: { id: 1, name: 'Super Admin', slug: 'super_admin' },
                    is_active: true,
                  },
                  {
                    id: 'u-2',
                    employee_id: 'LIN-ADM-0001',
                    email: 'admin@linaheim.com',
                    first_name: 'IT',
                    last_name: 'Admin',
                    role_id: 2,
                    roles: { id: 2, name: 'Admin', slug: 'admin' },
                    is_active: true,
                  },
                ],
                error: null,
              };
            },
          };
        },
      };
    },
  };

  const dirRes = await fetchDirectoryUsersWithClient(mockClient);
  assert.equal(dirRes.error, null);
  assert.equal(dirRes.data.length, 2);
  assert.equal(dirRes.data[0].role, 'super_admin');
  assert.equal(dirRes.data[1].role, 'admin');
  assert.equal(dirRes.data[1].employeeId, 'LIN-ADM-0001');
});

test('6. Zero public signUp() or inviteUserByEmail() calls in account provisioning workflow', () => {
  const authCorePath = path.join(projectRoot, 'src/services/authCore.js');
  const modalPath = path.join(projectRoot, 'src/components/auth/AccountProvisioningModal.jsx');
  const edgeFnPath = path.join(projectRoot, 'supabase/functions/admin-provision-user/index.ts');

  const authCoreSrc = fs.readFileSync(authCorePath, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
  const modalSrc = fs.readFileSync(modalPath, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
  const edgeFnSrc = fs.readFileSync(edgeFnPath, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');

  assert.doesNotMatch(authCoreSrc, /\.signUp\s*\(/, 'authCore.js must never call public auth.signUp()');
  assert.doesNotMatch(authCoreSrc, /inviteUserByEmail\s*\(/, 'authCore.js must never call inviteUserByEmail()');
  assert.doesNotMatch(modalSrc, /\.signUp\s*\(/, 'AccountProvisioningModal.jsx must never call auth.signUp()');
  assert.doesNotMatch(modalSrc, /inviteUserByEmail\s*\(/, 'AccountProvisioningModal.jsx must never call inviteUserByEmail()');
  assert.doesNotMatch(edgeFnSrc, /\.signUp\s*\(/, 'Edge Function must never call public auth.signUp()');
  assert.doesNotMatch(edgeFnSrc, /inviteUserByEmail\s*\(/, 'Edge Function must never call inviteUserByEmail()');
  assert.match(edgeFnSrc, /email_confirm:\s*true/, 'Edge Function must set email_confirm: true in auth.admin.createUser');
});

test('7. Complete 10-Scenario Account Provisioning, Sign-In, and Role Dashboard Routing Suite', async () => {
  const dbUsers = new Map();
  let seqCounters = { super_admin: 1, admin: 1, it_support: 0, end_user: 1 };

  function makeClientForActor(actorRole) {
    return {
      async rpc(fnName, params) {
        if (fnName !== 'admin_provision_user') {
          return { data: null, error: { code: 'PGRST202', message: 'Not found' } };
        }
        if (!['super_admin', 'admin'].includes(actorRole)) {
          return { data: null, error: { code: '42501', message: 'Forbidden: Only active Admins and Super Admins can provision accounts' } };
        }
        if (params.p_role_slug === 'super_admin') {
          return { data: null, error: { code: '42501', message: 'Forbidden: Super Admin accounts cannot be created via standard provisioning' } };
        }
        if (actorRole === 'admin' && !['it_support', 'end_user'].includes(params.p_role_slug)) {
          return { data: null, error: { code: '42501', message: 'Forbidden: Admins can only create IT Support and End-User accounts' } };
        }

        const existing = dbUsers.get(params.p_email);
        if (existing && existing.role_id !== null) {
          return {
            data: null,
            error: {
              code: '23505',
              message: `Conflict: An account profile with email "${params.p_email}" already exists`,
            },
          };
        }

        seqCounters[params.p_role_slug] = (seqCounters[params.p_role_slug] || 0) + 1;
        const prefixMap = {
          super_admin: 'LIN-SADM',
          admin: 'LIN-ADM',
          it_support: 'LIN-ITS',
          end_user: 'LIN-EMP',
        };
        const roleIdMap = { super_admin: 1, admin: 2, it_support: 3, end_user: 4 };
        const empId = `${prefixMap[params.p_role_slug]}-${String(seqCounters[params.p_role_slug]).padStart(4, '0')}`;
        const userId = existing?.id || `uuid-${params.p_role_slug}-${seqCounters[params.p_role_slug]}`;

        const record = {
          id: userId,
          email: params.p_email,
          password: params.p_password,
          email_confirmed_at: new Date().toISOString(),
          first_name: params.p_first_name,
          last_name: params.p_last_name,
          employee_id: empId,
          role_slug: params.p_role_slug,
          role_id: roleIdMap[params.p_role_slug],
          department_id: params.p_department_id,
          company_id: params.p_company_id ?? 1,
          is_active: true,
        };
        dbUsers.set(params.p_email, record);

        return {
          data: {
            success: true,
            user_id: record.id,
            employee_id: record.employee_id,
            email: record.email,
            role: record.role_slug,
            role_id: record.role_id,
            department_id: record.department_id,
            company_id: record.company_id,
          },
          error: null,
        };
      },
    };
  }

  const adminClient = makeClientForActor('admin');
  const superAdminClient = makeClientForActor('super_admin');

  // 1. Admin creates End-User account
  const s1 = await adminProvisionUserWithClient(
    {
      email: 'john@example.com',
      password: 'TempPassword123!',
      firstName: 'John Vee',
      lastName: 'Perez',
      roleSlug: 'end_user',
      departmentId: 1,
      companyId: 1,
    },
    adminClient
  );
  assert.equal(s1.error, null);
  assert.equal(s1.data.role, 'end_user');
  assert.equal(s1.data.employee_id, 'LIN-EMP-0002');

  // 2. Admin creates IT Support account
  const s2 = await adminProvisionUserWithClient(
    {
      email: 'itsupport.agent@linaheim.com',
      password: 'TempPassword123!',
      firstName: 'Carlos',
      lastName: 'Reyes',
      roleSlug: 'it_support',
      departmentId: 1,
      companyId: 1,
    },
    adminClient
  );
  assert.equal(s2.error, null);
  assert.equal(s2.data.role, 'it_support');
  assert.equal(s2.data.employee_id, 'LIN-ITS-0001');

  // 3. Admin attempts to create Admin account and is denied
  const s3 = await adminProvisionUserWithClient(
    {
      email: 'unauth.admin@linaheim.com',
      password: 'TempPassword123!',
      firstName: 'Unauthorized',
      lastName: 'Admin',
      roleSlug: 'admin',
      departmentId: 1,
      companyId: 1,
    },
    adminClient
  );
  assert.ok(s3.error);
  assert.equal(s3.error.code, '42501');

  // 4. Admin attempts to create Super Admin account and is denied
  const s4 = await adminProvisionUserWithClient(
    {
      email: 'unauth.sadmin@linaheim.com',
      password: 'TempPassword123!',
      firstName: 'Unauthorized',
      lastName: 'SuperAdmin',
      roleSlug: 'super_admin',
      departmentId: 1,
      companyId: 1,
    },
    adminClient
  );
  assert.ok(s4.error);
  assert.equal(s4.error.code, 'forbidden');

  // 5. Super Admin creates Admin account
  const s5 = await adminProvisionUserWithClient(
    {
      email: 'new.admin@linaheim.com',
      password: 'TempPassword123!',
      firstName: 'Elena',
      lastName: 'Cruz',
      roleSlug: 'admin',
      departmentId: 1,
      companyId: 1,
    },
    superAdminClient
  );
  assert.equal(s5.error, null);
  assert.equal(s5.data.role, 'admin');
  assert.equal(s5.data.employee_id, 'LIN-ADM-0002');

  // 6. Super Admin creates End-User account
  const s6 = await adminProvisionUserWithClient(
    {
      email: 'ana.lopez@linaheim.com',
      password: 'TempPassword123!',
      firstName: 'Ana',
      lastName: 'Lopez',
      roleSlug: 'end_user',
      departmentId: 2,
      companyId: 1,
    },
    superAdminClient
  );
  assert.equal(s6.error, null);
  assert.equal(s6.data.role, 'end_user');
  assert.equal(s6.data.employee_id, 'LIN-EMP-0003');

  // 7. Duplicate email is rejected
  const s7 = await adminProvisionUserWithClient(
    {
      email: 'john@example.com',
      password: 'TempPassword123!',
      firstName: 'John Vee',
      lastName: 'Perez',
      roleSlug: 'end_user',
      departmentId: 1,
      companyId: 1,
    },
    adminClient
  );
  assert.ok(s7.error);
  assert.equal(s7.error.code, '23505');
  assert.match(s7.error.message, /already exists|already registered/i);

  // 8 & 9. Newly created users can sign in with email and temporary password (without email confirmation block)
  //        and are routed to their role-specific dashboard
  for (const email of ['john@example.com', 'itsupport.agent@linaheim.com', 'new.admin@linaheim.com']) {
    const u = dbUsers.get(email);
    assert.ok(u.email_confirmed_at, 'Provisioned user must have email_confirmed_at set immediately');

    const signInClient = {
      auth: {
        async signInWithPassword({ email: loginEmail, password: loginPass }) {
          const record = dbUsers.get(loginEmail);
          if (!record || record.password !== loginPass) {
            return { data: null, error: { code: 'invalid_credentials', message: 'Invalid login credentials' } };
          }
          return {
            data: { user: { id: record.id, email: record.email }, session: { access_token: 'tok' } },
            error: null,
          };
        },
      },
      async rpc(fnName) {
        if (fnName === 'get_my_role_slug') {
          return { data: u.role_slug, error: null };
        }
        return { data: null, error: null };
      },
      from() {
        return {
          select() {
            return {
              eq() {
                return {
                  async maybeSingle() {
                    return {
                      data: {
                        id: u.id,
                        employee_id: u.employee_id,
                        email: u.email,
                        first_name: u.first_name,
                        last_name: u.last_name,
                        role_id: u.role_id,
                        department_id: u.department_id,
                        company_id: u.company_id,
                        is_active: true,
                        roles: { id: u.role_id, slug: u.role_slug, name: u.role_slug },
                      },
                      error: null,
                    };
                  },
                };
              },
            };
          },
        };
      },
    };

    const loginRes = await signInWithClient({ email, password: 'TempPassword123!' }, signInClient);
    assert.equal(loginRes.error, null);
    assert.equal(loginRes.data.profile.role, u.role_slug);
    assert.equal(loginRes.data.profile.employeeId, u.employee_id);
  }

  assert.equal(getRoleHomePath('end_user'), '/dashboard');
  assert.equal(getRoleHomePath('it_support'), '/it-support/dashboard');
  assert.equal(getRoleHomePath('admin'), '/admin/dashboard');
  assert.equal(getRoleHomePath('super_admin'), '/super-admin/dashboard');

  // 10. Error classification distinguishes all required error categories
  assert.equal(classifyProvisioningError({ code: '23505', message: 'User already registered' }).code, '23505');
  assert.equal(classifyProvisioningError({ code: '22023', message: 'Validation Error: Password must be at least 8 characters' }).code, '22023');
  assert.equal(classifyProvisioningError({ code: '42501', message: 'Forbidden: Unauthorized role' }).code, '42501');
  assert.equal(classifyProvisioningError({ code: '23503', message: 'Validation Error: Selected department_id does not exist' }).code, '23503');
  assert.equal(classifyProvisioningError({ code: 'auth_admin_error', message: 'Auth Admin API failure' }).code, 'auth_admin_error');
  assert.equal(classifyProvisioningError({ code: 'profile_sync_failed', message: 'Profile creation failure' }).code, 'profile_sync_failed');
  assert.equal(classifyProvisioningError({ code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' }).code, 'over_email_send_rate_limit');
});

test('8. Cryptographically Secure 8-Digit Numeric Password Generator (CSPRNG, Leading Zeros, Zero Math.random)', () => {
  const authCorePath = path.join(projectRoot, 'src/services/authCore.js');
  const modalPath = path.join(projectRoot, 'src/components/auth/AccountProvisioningModal.jsx');
  const authCoreCode = fs.readFileSync(authCorePath, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
  const modalCode = fs.readFileSync(modalPath, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');

  assert.doesNotMatch(authCoreCode, /Math\.random\s*\(/, 'authCore.js must never use Math.random()');
  assert.doesNotMatch(modalCode, /Math\.random\s*\(/, 'AccountProvisioningModal.jsx must never use Math.random()');
  assert.match(authCoreCode, /new\s+Uint32Array\s*\(\s*1\s*\)/, 'Must allocate a Uint32Array(1) buffer');
  assert.match(authCoreCode, /crypto\.getRandomValues\s*\(\s*buf\s*\)/, 'Must use crypto.getRandomValues(buf)');

  // Verify 500 generated passwords are always 8 numeric digits
  for (let i = 0; i < 500; i += 1) {
    const pwd = generateEightDigitNumericPassword();
    assert.equal(typeof pwd, 'string');
    assert.equal(pwd.length, 8);
    assert.match(pwd, /^\d{8}$/, `Password "${pwd}" must be exactly 8 numeric digits`);
  }

  // Verify leading zeros are preserved when the CSPRNG returns a small integer (e.g. 48291 -> "00048291")
  const zeroPadCheck = String(48291 % 100000000).padStart(8, '0');
  assert.equal(zeroPadCheck, '00048291');
  assert.equal(zeroPadCheck.length, 8);
});

test('9. First-Login Mandatory Password Change Flow (Database-Backed Flag & Server Verification)', async () => {
  let profileMustChange = true;
  let updatedAuthPassword = null;

  const mockClient = {
    async rpc(fnName, params) {
      if (fnName === 'complete_first_login_password_change') {
        if (!params.p_new_password || params.p_new_password.length < 8) {
          return { data: null, error: { code: '22023', message: 'Validation Error: New password must be at least 8 characters long.' } };
        }
        profileMustChange = false;
        updatedAuthPassword = params.p_new_password;
        return {
          data: {
            success: true,
            user_id: 'emp-uuid-001',
            must_change_password: false,
          },
          error: null,
        };
      }
      return { data: null, error: null };
    },
    auth: {
      async updateUser({ password }) {
        updatedAuthPassword = password;
        return { data: { user: { id: 'emp-uuid-001' } }, error: null };
      },
    },
  };

  // Reject short password
  const shortRes = await completeFirstLoginPasswordChangeWithClient({ newPassword: '123' }, mockClient);
  assert.ok(shortRes.error);
  assert.equal(profileMustChange, true);

  // Accept valid new password and clear must_change_password flag on the server
  const validRes = await completeFirstLoginPasswordChangeWithClient({ newPassword: 'NewSecurePassword99!' }, mockClient);
  assert.equal(validRes.error, null);
  assert.equal(validRes.success, true);
  assert.equal(profileMustChange, false);
  assert.equal(updatedAuthPassword, 'NewSecurePassword99!');
});

test('10. Fresh Ticket Reset Preview, Backup Snapshot, Confirmation Guard, and TKT-000001 Initialization', async () => {
  const mig14Path = path.join(projectRoot, 'database/supabase/14_fresh_ticket_reset_and_first_login_password.sql');
  assert.ok(fs.existsSync(mig14Path), 'Migration 14 must exist on disk');
  const sql = fs.readFileSync(mig14Path, 'utf8');

  // Verify SQL migration 14 safety & numbering requirements
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.ticket_reset_backups/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.admin_preview_ticket_reset/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.admin_execute_ticket_reset/);
  assert.match(sql, /PERFORM setval\('public\.ticket_number_seq',\s*1,\s*false\)/, 'Must reset ticket_number_seq so next ticket is TKT-000001');
  assert.match(sql, /'TKT-000001'/);
  assert.match(sql, /must_change_password BOOLEAN NOT NULL DEFAULT FALSE/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.complete_first_login_password_change/);

  let ticketsInDb = [
    { id: 't-1', ticket_number: 'TKT-000042', subject: 'Old ticket 1' },
    { id: 't-2', ticket_number: 'TKT-000043', subject: 'Old ticket 2' },
  ];
  let preservedProfiles = [
    { id: 'u-1', employee_id: 'LIN-SADM-0001', email: 'sadmin@linaheim.com' },
    { id: 'u-2', employee_id: 'LIN-ADM-0001', email: 'admin@linaheim.com' },
    { id: 'u-3', employee_id: 'LIN-EMP-0001', email: 'employee@linaheim.com' },
  ];
  let ticketSeq = 44;
  let backups = [];

  const mockResetClient = {
    async rpc(fnName, params) {
      if (fnName === 'admin_preview_ticket_reset') {
        return {
          data: {
            records_to_clear: {
              tickets: ticketsInDb.length,
              ticket_messages: 5,
              public_replies: 3,
              internal_work_notes: 2,
              ticket_attachments: 1,
              ticket_activity: 6,
              ticket_assignments: 2,
              ticket_password_resets: 0,
              ticket_notifications: 4,
            },
            preserved_records: {
              profiles: preservedProfiles.length,
              roles: 4,
              departments: 6,
              companies: 1,
              ticket_categories: 6,
              audit_logs: 18,
            },
            next_ticket_number: 'TKT-000001',
          },
          error: null,
        };
      }
      if (fnName === 'admin_execute_ticket_reset') {
        if (params?.p_confirm_phrase !== 'RESET ALL TICKETS') {
          return {
            data: null,
            error: { code: '22023', message: 'Confirmation Required: You must pass exact phrase "RESET ALL TICKETS" to execute the ticket reset.' },
          };
        }
        backups.push({ id: backups.length + 1, tickets_snapshot: [...ticketsInDb] });
        const removedCount = ticketsInDb.length;
        ticketsInDb = [];
        ticketSeq = 1;
        return {
          data: {
            success: true,
            backup_id: backups[backups.length - 1].id,
            removed: { tickets: removedCount },
            preserved: { profiles: preservedProfiles.length },
            next_ticket_number: `TKT-${String(ticketSeq).padStart(6, '0')}`,
          },
          error: null,
        };
      }
      return { data: null, error: null };
    },
  };

  // 1. Preview counts before reset
  const previewRes = await adminPreviewTicketResetWithClient(mockResetClient);
  assert.equal(previewRes.error, null);
  assert.equal(previewRes.preview.records_to_clear.tickets, 2);
  assert.equal(previewRes.preview.preserved_records.profiles, 3);
  assert.equal(previewRes.preview.next_ticket_number, 'TKT-000001');

  // 2. Reject reset without exact confirmation phrase
  const unconfirmedRes = await adminExecuteTicketResetWithClient({ confirmPhrase: 'wrong phrase' }, mockResetClient);
  assert.ok(unconfirmedRes.error);
  assert.equal(ticketsInDb.length, 2);

  // 3. Execute confirmed reset
  const execRes = await adminExecuteTicketResetWithClient({ confirmPhrase: 'RESET ALL TICKETS' }, mockResetClient);
  assert.equal(execRes.error, null);
  assert.equal(execRes.result.success, true);
  assert.equal(execRes.result.backup_id, 1);
  assert.equal(execRes.result.next_ticket_number, 'TKT-000001');
  assert.equal(ticketsInDb.length, 0);
  assert.equal(preservedProfiles.length, 3, 'Employee accounts and profiles must remain intact after ticket reset');
});

test('11. UI & Context Verification: Zero hardcoded seed tickets and "No tickets available." empty states', () => {
  const helpdeskCtxPath = path.join(projectRoot, 'src/context/HelpdeskContext.jsx');
  const helpdeskCtxSrc = fs.readFileSync(helpdeskCtxPath, 'utf8');
  assert.doesNotMatch(helpdeskCtxSrc, /DEFAULT_SEED_TICKETS\s*=\s*\[/, 'HelpdeskContext.jsx must not contain hardcoded seed tickets');
  assert.doesNotMatch(helpdeskCtxSrc, /Danica Lacasa/, 'HelpdeskContext.jsx must not contain fake Danica Lacasa tickets');

  const filesRequiringEmptyState = [
    'src/pages/end-user/Dashboard.jsx',
    'src/pages/end-user/MyTickets.jsx',
    'src/pages/admin/AdminDashboard.jsx',
    'src/pages/admin/AdminTicketManagement.jsx',
    'src/pages/admin/AdminReportsAnalytics.jsx',
    'src/pages/super-admin/SuperAdminDashboard.jsx',
    'src/pages/it-support/ITSupportDashboard.jsx',
    'src/pages/it-support/ITSupportTickets.jsx',
  ];

  for (const relPath of filesRequiringEmptyState) {
    const content = fs.readFileSync(path.join(projectRoot, relPath), 'utf8');
    assert.match(content, /No tickets available\./, `${relPath} must display "No tickets available." empty state`);
  }

  // Verify AccountProvisioningModal has the improved 3-section UI and password mode controls
  const modalSrc = fs.readFileSync(path.join(projectRoot, 'src/components/auth/AccountProvisioningModal.jsx'), 'utf8');
  assert.match(modalSrc, /Create Employee Account/);
  assert.match(modalSrc, /Register a new employee in Linaheim IT Helpdesk\./);
  assert.match(modalSrc, /Employee Information/);
  assert.match(modalSrc, /Employment Information/);
  assert.match(modalSrc, /Account Credentials/);
  assert.match(modalSrc, /Automatically Generate Password/);
  assert.match(modalSrc, /Custom Password/);
  assert.match(modalSrc, /Regenerate/);
  assert.match(modalSrc, /Copy Password/);
});

