import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  formatProfile,
  fetchUserProfileWithClient,
  adminUpdateUserAccountWithClient,
} from '../src/services/authCore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

/**
 * Creates an in-memory mock environment simulating PostgreSQL sequence / transactional
 * counter table logic for custom Employee IDs matching Migration 11 specifications.
 */
function createEmployeeIdMockEnv() {
  const counters = new Map([
    ['super_admin', { prefix: 'LIN-SADM-', last_value: 0 }],
    ['admin',       { prefix: 'LIN-ADM-',  last_value: 0 }],
    ['it_support',  { prefix: 'LIN-ITS-',  last_value: 0 }],
    ['end_user',    { prefix: 'LIN-EMP-',  last_value: 0 }],
  ]);

  const profiles = new Map();

  function generateEmployeeId(roleSlug) {
    const slug = (roleSlug || 'end_user').toLowerCase();
    const counter = counters.get(slug) || counters.get('end_user');
    counter.last_value += 1;
    const padded = String(counter.last_value).padStart(4, '0');
    return `${counter.prefix}${padded}`;
  }

  function insertProfile({ id, email, first_name, last_name, role_slug, employee_id = null }) {
    const empId = employee_id || generateEmployeeId(role_slug);
    // Check uniqueness constraint
    for (const p of profiles.values()) {
      if (p.employee_id === empId) {
        throw new Error(`Unique constraint violation: employee_id '${empId}' already exists`);
      }
    }
    const record = {
      id,
      email,
      first_name,
      last_name,
      role: role_slug,
      employee_id: empId,
      created_at: new Date().toISOString(),
    };
    profiles.set(id, record);
    return record;
  }

  const client = {
    rpc: async (rpcName, args) => {
      if (rpcName === 'admin_update_user_account') {
        const target = profiles.get(args.p_target_user_id);
        if (!target) {
          return { data: null, error: { message: 'Target account not found', code: 'P0002' } };
        }
        // Invariant: employee_id NEVER changes on role modification or account update
        if (args.p_first_name) target.first_name = args.p_first_name;
        if (args.p_last_name) target.last_name = args.p_last_name;
        if (args.p_role_slug) target.role = args.p_role_slug;

        return {
          data: {
            success: true,
            user_id: target.id,
            email: target.email,
            employee_id: target.employee_id, // Stays permanent
            role: target.role,
          },
          error: null,
        };
      }
      return { data: null, error: { message: 'Unknown RPC', code: 'PGRST202' } };
    },
    from: () => ({
      update: () => ({ eq: () => ({ select: () => Promise.resolve({ data: [], error: null }) }) }),
    }),
  };

  return { counters, profiles, generateEmployeeId, insertProfile, client };
}

test('1. Role-based Employee ID format: Correct prefixes and four-digit zero-padded sequential numbers', () => {
  const env = createEmployeeIdMockEnv();

  // Super Admin
  const sa1 = env.insertProfile({ id: 'sa-1', email: 'sadmin@linaheim.com', first_name: 'Super', last_name: 'Admin', role_slug: 'super_admin' });
  assert.equal(sa1.employee_id, 'LIN-SADM-0001');

  // Admin
  const adm1 = env.insertProfile({ id: 'adm-1', email: 'admin1@linaheim.com', first_name: 'Alice', last_name: 'Admin', role_slug: 'admin' });
  assert.equal(adm1.employee_id, 'LIN-ADM-0001');

  const adm2 = env.insertProfile({ id: 'adm-2', email: 'admin2@linaheim.com', first_name: 'Adam', last_name: 'Admin', role_slug: 'admin' });
  assert.equal(adm2.employee_id, 'LIN-ADM-0002');

  // IT Support
  const tech1 = env.insertProfile({ id: 'tech-1', email: 'tech1@linaheim.com', first_name: 'Bob', last_name: 'Tech', role_slug: 'it_support' });
  assert.equal(tech1.employee_id, 'LIN-ITS-0001');

  // End User
  const emp1 = env.insertProfile({ id: 'emp-1', email: 'emp1@linaheim.com', first_name: 'Charlie', last_name: 'User', role_slug: 'end_user' });
  assert.equal(emp1.employee_id, 'LIN-EMP-0001');

  const emp2 = env.insertProfile({ id: 'emp-2', email: 'emp2@linaheim.com', first_name: 'Dana', last_name: 'User', role_slug: 'end_user' });
  assert.equal(emp2.employee_id, 'LIN-EMP-0002');
});

test('2. Immutability on role modification: Employee ID remains permanent when Super Admin changes account role', async () => {
  const env = createEmployeeIdMockEnv();

  // Create End-User account
  const user = env.insertProfile({
    id: 'user-promo-1',
    email: 'promoted@linaheim.com',
    first_name: 'Promoted',
    last_name: 'Staff',
    role_slug: 'end_user',
  });

  const originalEmployeeId = user.employee_id;
  assert.equal(originalEmployeeId, 'LIN-EMP-0001');

  // Super Admin promotes employee to IT Support
  const updateResult = await adminUpdateUserAccountWithClient({
    targetUserId: 'user-promo-1',
    firstName: 'Promoted',
    lastName: 'Staff',
    roleSlug: 'it_support',
  }, env.client);

  assert.equal(updateResult.error, null);
  assert.equal(updateResult.data.role, 'it_support');
  assert.equal(updateResult.data.employee_id, originalEmployeeId, 'Employee ID must NEVER change on role modification');

  const updatedProfile = env.profiles.get('user-promo-1');
  assert.equal(updatedProfile.role, 'it_support');
  assert.equal(updatedProfile.employee_id, originalEmployeeId, 'Profile employee_id remains permanent in store');
});

test('3. Format Profile & UUID Preservation: formatProfile populates employeeId and preserves underlying UUID', () => {
  const rawRecord = {
    id: '47ebe090-5b3b-4062-8251-94151eeb63b8',
    employee_id: 'LIN-ADM-0001',
    email: 'operations@linaheim.com',
    first_name: 'Operations',
    last_name: 'Lead',
    roles: { id: 2, name: 'Admin', slug: 'admin' },
    departments: { id: 2, name: 'IT' },
    companies: { id: 1, name: 'Linaheim Corporate', code: 'LINA' },
    is_active: true,
    created_at: '2026-10-30T00:00:00Z',
  };

  const formatted = formatProfile(rawRecord);

  // Employee ID is surfaced for UI display
  assert.equal(formatted.employeeId, 'LIN-ADM-0001');
  assert.equal(formatted.employee_id, 'LIN-ADM-0001');

  // Supabase Auth UUID is fully preserved internally
  assert.equal(formatted.id, '47ebe090-5b3b-4062-8251-94151eeb63b8');
  assert.equal(formatted.role, 'admin');
  assert.equal(formatted.name, 'Operations Lead');
});

test('4. Account Search: Directory filter successfully matches accounts by Employee ID', () => {
  const accounts = [
    { id: '1', name: 'Super Admin', email: 'sadmin@linaheim.com', employeeId: 'LIN-SADM-0001', department: 'Executive' },
    { id: '2', name: 'Alex Manager', email: 'alex@linaheim.com', employeeId: 'LIN-ADM-0001', department: 'IT' },
    { id: '3', name: 'Sam Tech', email: 'sam@linaheim.com', employeeId: 'LIN-ITS-0001', department: 'Support' },
    { id: '4', name: 'Jamie User', email: 'jamie@linaheim.com', employeeId: 'LIN-EMP-0001', department: 'Sales' },
  ];

  // Helper function matching AdminEmployeesManagement filter logic
  function searchAccounts(list, query) {
    const q = query.trim().toLowerCase();
    return list.filter((e) => {
      const n = (e.name || '').toLowerCase();
      const em = (e.email || '').toLowerCase();
      const empId = (e.employeeId || '').toLowerCase();
      const d = (e.department || '').toLowerCase();
      return n.includes(q) || em.includes(q) || empId.includes(q) || d.includes(q);
    });
  }

  // Exact Employee ID match
  const matchAdmin = searchAccounts(accounts, 'LIN-ADM-0001');
  assert.equal(matchAdmin.length, 1);
  assert.equal(matchAdmin[0].id, '2');

  // Partial Employee ID match
  const matchIts = searchAccounts(accounts, 'LIN-ITS');
  assert.equal(matchIts.length, 1);
  assert.equal(matchIts[0].name, 'Sam Tech');

  // Case-insensitive match
  const matchLower = searchAccounts(accounts, 'lin-emp-0001');
  assert.equal(matchLower.length, 1);
  assert.equal(matchLower[0].name, 'Jamie User');
});

test('5. Database Migration 11: SQL file structure, unique constraints, and backfill logic', () => {
  const migrationPath = path.join(projectRoot, 'database', 'supabase', '11_custom_employee_id_system.sql');
  assert.ok(fs.existsSync(migrationPath), 'Migration 11 SQL file must exist');

  const sqlContent = fs.readFileSync(migrationPath, 'utf8');

  // 1. Column and unique constraint
  assert.match(sqlContent, /ADD COLUMN IF NOT EXISTS employee_id VARCHAR/i);
  assert.match(sqlContent, /uq_profiles_employee_id/i);

  // 2. Transactional counter table
  assert.match(sqlContent, /CREATE TABLE IF NOT EXISTS public\.employee_id_counters/i);
  assert.match(sqlContent, /'LIN-SADM-',/i);
  assert.match(sqlContent, /'LIN-ADM-',/i);
  assert.match(sqlContent, /'LIN-ITS-',/i);
  assert.match(sqlContent, /'LIN-EMP-',/i);

  // 3. Concurrency-safe generation function
  assert.match(sqlContent, /FUNCTION public\.fn_generate_employee_id/i);
  assert.match(sqlContent, /LPAD\(v_next_val::TEXT,\s*4,\s*'0'\)/i);

  // 4. Backfill logic
  assert.match(sqlContent, /ORDER BY p\.created_at ASC, p\.id ASC/i);

  // 5. Trigger for automatic ID assignment and immutability
  assert.match(sqlContent, /FUNCTION public\.fn_profiles_set_employee_id/i);
  assert.match(sqlContent, /NEW\.employee_id := OLD\.employee_id/i);
});

test('6. Graceful Backward Compatibility: fetchUserProfileWithClient succeeds and falls back seamlessly when employee_id column is not yet present in Supabase', async () => {
  let selectCallCount = 0;
  const mockClient = {
    from: (table) => {
      assert.equal(table, 'profiles');
      return {
        select: (cols) => {
          selectCallCount++;
          const hasEmployeeId = cols.includes('employee_id');
          return {
            eq: (col, val) => {
              assert.equal(col, 'id');
              assert.equal(val, 'sa-test-id');
              return {
                maybeSingle: async () => {
                  if (hasEmployeeId) {
                    // Simulate PostgreSQL error when employee_id column has not been added to profiles table yet
                    return {
                      data: null,
                      error: {
                        message: 'column profiles.employee_id does not exist',
                        code: '42703',
                      },
                    };
                  }
                  // Fallback query succeeds with existing schema
                  return {
                    data: {
                      id: 'sa-test-id',
                      email: 'sadmin@linaheim.com',
                      first_name: 'Super',
                      last_name: 'Admin',
                      role_id: 1,
                      roles: { id: 1, name: 'Super Admin', slug: 'super_admin' },
                      is_active: true,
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

  const profile = await fetchUserProfileWithClient('sa-test-id', mockClient);

  assert.ok(profile, 'Profile must not be null when employee_id column is absent');
  assert.equal(profile.id, 'sa-test-id');
  assert.equal(profile.role, 'super_admin');
  assert.equal(profile.email, 'sadmin@linaheim.com');
  assert.equal(selectCallCount, 2, 'Must attempt primary select and then fall back gracefully');
});


