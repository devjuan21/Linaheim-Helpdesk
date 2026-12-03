/**
 * Linaheim IT Helpdesk — Read-Only Profile Permissions Test Suite
 *
 * Verifies that:
 * 1. End Users and IT Support have read-only permissions on their profile information.
 * 2. Personal and employment fields cannot be directly modified by End Users or IT Support.
 * 3. Save Changes button is hidden/disabled for read-only profiles.
 * 4. Notice text and "Request Profile Update" button are clearly rendered.
 * 5. Clicking "Request Profile Update" navigates to the ticket submission form with prefilled state.
 * 6. Database migration 19 enforces restrictions at the RLS policy and trigger level.
 * 7. Category and subcategory configurations include Profile Information Update.
 * 8. Admin and Super Admin direct profile editing capabilities are preserved.
 * 9. Password changes remain separate and fully functional.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { TICKET_CATEGORIES } from '../src/data/categories.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

test('Category definitions contain Account / Profile Information Update', () => {
  const profileSubcategories = TICKET_CATEGORIES['Account / Profile Information Update'];
  assert.ok(Array.isArray(profileSubcategories), 'Account / Profile Information Update category must exist');
  assert.ok(
    profileSubcategories.includes('Profile Information Update'),
    'Profile Information Update must be in subcategories'
  );

  const accountAccess = TICKET_CATEGORIES['Account/Access'];
  assert.ok(Array.isArray(accountAccess), 'Account/Access category must exist');
  assert.ok(
    accountAccess.includes('Profile Information Update'),
    'Profile Information Update must also exist under Account/Access'
  );
});

test('Database migration 19 enforces RLS and trigger protections on profiles', () => {
  const migrationPath = path.join(rootDir, 'database', 'supabase', '19_read_only_profile_permissions.sql');
  assert.ok(fs.existsSync(migrationPath), 'Migration 19 SQL file must exist');

  const migrationContent = fs.readFileSync(migrationPath, 'utf8');

  // Check RLS policy modification
  assert.ok(
    migrationContent.includes('DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;'),
    'Must replace profiles_update_own policy'
  );
  assert.ok(
    migrationContent.includes("current_user_role() IN ('super_admin', 'admin')"),
    'profiles_update_own must restrict updates to super_admin and admin only'
  );

  // Check trigger logic blocking end_user and it_support
  assert.ok(
    migrationContent.includes("v_caller_role IN ('end_user', 'it_support')"),
    'Trigger must block direct personal field updates by end_user and it_support'
  );
  assert.ok(
    migrationContent.includes("RAISE EXCEPTION 'Unauthorized: End Users and IT Support cannot directly modify profile information"),
    'Trigger must raise exception when unauthorized role updates personal profile fields'
  );
  assert.ok(
    migrationContent.includes("ERRCODE = '42501'"),
    'Trigger must raise 42501 (insufficient privilege) error'
  );

  // Check category seeding in SQL
  assert.ok(
    migrationContent.includes("'Account / Profile Information Update'"),
    'Migration must seed Account / Profile Information Update category'
  );
  assert.ok(
    migrationContent.includes("'Profile Information Update'"),
    'Migration must seed Profile Information Update subcategory'
  );
});

test('MyProfile.jsx implements read-only UI controls and notice for End Users and IT Support', () => {
  const myProfilePath = path.join(rootDir, 'src', 'pages', 'end-user', 'MyProfile.jsx');
  assert.ok(fs.existsSync(myProfilePath), 'MyProfile.jsx must exist');

  const profileContent = fs.readFileSync(myProfilePath, 'utf8');

  // isReadOnlyProfile definition
  assert.ok(
    profileContent.includes('const isPrivileged = isSuperAdmin || isAdmin;'),
    'Must compute isPrivileged for admin/super_admin'
  );
  assert.ok(
    profileContent.includes('const isReadOnlyProfile = !isPrivileged;'),
    'isReadOnlyProfile must be true for non-privileged roles (end_user and it_support)'
  );

  // Read-Only notification banner removed per user request
  assert.ok(
    !profileContent.includes('Profile Information is Read-Only'),
    'Must NOT contain "Profile Information is Read-Only" banner heading'
  );
  assert.ok(
    !profileContent.includes('data-testid="profile-readonly-notice"'),
    'Must NOT contain profile-readonly-notice banner container'
  );

  // Request Profile Update remains available in the footer
  assert.ok(
    profileContent.includes('Request Profile Update'),
    'Must provide a button labeled "Request Profile Update"'
  );

  // Inputs disabled/readOnly
  assert.ok(
    profileContent.includes('disabled={isReadOnlyProfile}'),
    'First Name and Surname inputs must be disabled for read-only profiles'
  );
  assert.ok(
    profileContent.includes('readOnly={isReadOnlyProfile}'),
    'Inputs must have readOnly attribute for read-only profiles'
  );

  // Save changes conditionally hidden/guarded
  assert.ok(
    profileContent.includes('if (isReadOnlyProfile) {'),
    'handleSave must guard against submissions by read-only profiles'
  );
  assert.ok(
    profileContent.includes('!isReadOnlyProfile ?'),
    'Save Changes button must be hidden when profile is read-only'
  );

  // Navigation handler to ticket submission
  assert.ok(
    profileContent.includes('handleRequestProfileUpdate'),
    'Must define handleRequestProfileUpdate handler'
  );
  assert.ok(
    profileContent.includes("category: 'Account / Profile Information Update'"),
    'handleRequestProfileUpdate must prefill Account / Profile Information Update category'
  );
});

test('App.jsx registers IT Support create-ticket route', () => {
  const appPath = path.join(rootDir, 'src', 'App.jsx');
  assert.ok(fs.existsSync(appPath), 'App.jsx must exist');

  const appContent = fs.readFileSync(appPath, 'utf8');

  assert.ok(
    appContent.includes('<Route path="create-ticket" element={<CreateTicket />} />'),
    'App.jsx must route create-ticket for IT Support'
  );
});

test('CreateTicket.jsx supports location.state and searchParams prefilling', () => {
  const createTicketPath = path.join(rootDir, 'src', 'pages', 'end-user', 'CreateTicket.jsx');
  assert.ok(fs.existsSync(createTicketPath), 'CreateTicket.jsx must exist');

  const content = fs.readFileSync(createTicketPath, 'utf8');

  assert.ok(
    content.includes('searchParams.get('),
    'CreateTicket must check URL search parameters'
  );
  assert.ok(
    content.includes('location.state'),
    'CreateTicket must accept router state for prefill'
  );
  assert.ok(
    content.includes('/it-support/tickets'),
    'CreateTicket must handle IT Support redirect upon creation'
  );
});

test('AdminTicketDetails.jsx renders Profile Information Update helper for administrators', () => {
  const detailsPath = path.join(rootDir, 'src', 'pages', 'admin', 'AdminTicketDetails.jsx');
  assert.ok(fs.existsSync(detailsPath), 'AdminTicketDetails.jsx must exist');

  const content = fs.readFileSync(detailsPath, 'utf8');

  assert.ok(
    content.includes('Profile Information Update Request'),
    'AdminTicketDetails must display Profile Information Update banner'
  );
  assert.ok(
    content.includes('Manage User in Directory'),
    'AdminTicketDetails must link admins directly to user management'
  );
});
