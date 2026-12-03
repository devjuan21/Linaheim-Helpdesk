import test from 'node:test';
import assert from 'node:assert/strict';

import {
  formatProfile,
  fetchUserProfileWithClient,
  getRoleHomePath,
} from '../src/services/authCore.js';

test('1. Role Identification: Accurately identifies all 4 authoritative roles from database records', () => {
  // Super Admin
  const superAdminRecord = {
    id: 'sa-001',
    email: 'sadmin@linaheim.com',
    first_name: 'Super',
    last_name: 'Admin',
    roles: { id: 1, name: 'Super Admin', slug: 'super_admin' },
    is_active: true,
  };
  const saProfile = formatProfile(superAdminRecord);
  assert.equal(saProfile.role, 'super_admin');
  assert.equal(saProfile.roleName, 'Super Admin');
  assert.equal(saProfile.hasValidRole, true);

  // Admin
  const adminRecord = {
    id: 'adm-001',
    email: 'admin@linaheim.com',
    first_name: 'Operations',
    last_name: 'Admin',
    roles: { id: 2, name: 'Admin', slug: 'admin' },
    is_active: true,
  };
  const admProfile = formatProfile(adminRecord);
  assert.equal(admProfile.role, 'admin');
  assert.equal(admProfile.roleName, 'Admin');
  assert.equal(admProfile.hasValidRole, true);

  // IT Support
  const itSupportRecord = {
    id: 'tech-001',
    email: 'tech@linaheim.com',
    first_name: 'Support',
    last_name: 'Tech',
    roles: { id: 3, name: 'IT Support', slug: 'it_support' },
    is_active: true,
  };
  const techProfile = formatProfile(itSupportRecord);
  assert.equal(techProfile.role, 'it_support');
  assert.equal(techProfile.roleName, 'IT Support');
  assert.equal(techProfile.hasValidRole, true);

  // End User
  const endUserRecord = {
    id: 'usr-001',
    email: 'employee@linaheim.com',
    first_name: 'Jane',
    last_name: 'Doe',
    roles: { id: 4, name: 'End User', slug: 'end_user' },
    is_active: true,
  };
  const usrProfile = formatProfile(endUserRecord);
  assert.equal(usrProfile.role, 'end_user');
  assert.equal(usrProfile.roleName, 'End User');
  assert.equal(usrProfile.hasValidRole, true);
});

test('2. PostgREST Array Handling: Correctly normalizes role when PostgREST returns roles as single-element array', () => {
  const recordWithArrayRole = {
    id: 'sa-002',
    email: 'sadmin@linaheim.com',
    first_name: 'Super',
    last_name: 'Admin',
    // In PostgREST resource embeds, joined relations frequently return as arrays
    roles: [{ id: 1, name: 'Super Admin', slug: 'super_admin' }],
    departments: [{ id: 2, name: 'IT' }],
    companies: [{ id: 1, name: 'Linaheim Corporate', code: 'LINA' }],
    is_active: true,
  };

  const profile = formatProfile(recordWithArrayRole);
  assert.equal(profile.role, 'super_admin', 'Must not fail or default to end_user when roles is an array');
  assert.equal(profile.roleName, 'Super Admin');
  assert.equal(profile.department, 'IT');
  assert.equal(profile.company, 'Linaheim Corporate');
  assert.equal(profile.hasValidRole, true);
});

test('3. No Silent End-User Fallback: Unassigned or invalid roles return null, preventing unauthorized access', () => {
  const recordWithNoRole = {
    id: 'orphan-001',
    email: 'unassigned@linaheim.com',
    first_name: 'Unknown',
    last_name: 'User',
    roles: null,
    role_id: null,
    is_active: true,
  };

  const profile = formatProfile(recordWithNoRole);
  assert.equal(profile.role, null, 'Must NEVER silently assign end_user when role retrieval fails');
  assert.equal(profile.roleName, null);
  assert.equal(profile.hasValidRole, false);
});

test('4. Authoritative RPC Fallback: Uses current_user_role SECURITY DEFINER RPC when join is ambiguous', async () => {
  const mockClient = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              id: 'sa-rpc-001',
              email: 'sadmin@linaheim.com',
              first_name: 'Super',
              last_name: 'Admin',
              role_id: 1,
              roles: null, // join was empty
              is_active: true,
            },
            error: null,
          }),
        }),
      }),
    }),
    rpc: async (fnName) => {
      if (fnName === 'current_user_role') {
        return { data: 'super_admin', error: null };
      }
      return { data: null, error: new Error('Unknown RPC') };
    },
  };

  const profile = await fetchUserProfileWithClient('sa-rpc-001', mockClient);
  assert.ok(profile);
  assert.equal(profile.role, 'super_admin');
  assert.equal(profile.roleName, 'Super Admin');
  assert.equal(profile.hasValidRole, true);
});

test('5. Role-Based Navigation: Enforces 4 distinct dashboard home destinations', () => {
  assert.equal(getRoleHomePath('super_admin'), '/super-admin/dashboard');
  assert.equal(getRoleHomePath('admin'), '/admin/dashboard');
  assert.equal(getRoleHomePath('it_support'), '/it-support/dashboard');
  assert.equal(getRoleHomePath('end_user'), '/dashboard');
  assert.equal(getRoleHomePath('invalid_role'), '/login');
  assert.equal(getRoleHomePath(null), '/login');
});
