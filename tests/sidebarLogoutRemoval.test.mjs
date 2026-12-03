/**
 * Linaheim IT Helpdesk — Sidebar Logout Removal Test Suite
 *
 * Requirements:
 * 1. Remove Logout navigation item from:
 *    - Super Admin sidebar
 *    - Admin sidebar
 *    - IT Support sidebar
 *    - End User sidebar
 * 2. Keep existing Logout functionality accessible through user profile dropdown in top navigation bar.
 * 3. Ensure Logout action still signs user out through Supabase Auth, clears authenticated session,
 *    and redirects to login page.
 * 4. Preserve all other sidebar navigation items and their functionality.
 * 5. Ensure the sidebar remains properly aligned in both expanded and minimized (icon-only) modes.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const sidebars = [
  { name: 'Super Admin', path: 'src/layouts/SuperAdminSidebar.jsx' },
  { name: 'Admin', path: 'src/layouts/AdminSidebar.jsx' },
  { name: 'IT Support', path: 'src/layouts/ITSupportSidebar.jsx' },
  { name: 'End User', path: 'src/components/layout/Sidebar.jsx' },
];

test('1. Verify Logout / Sign Out does not appear in any sidebar across all 4 roles', () => {
  for (const { name, path: relPath } of sidebars) {
    const fullPath = path.join(rootDir, relPath);
    assert.ok(fs.existsSync(fullPath), `${name} sidebar file (${relPath}) must exist`);
    const content = fs.readFileSync(fullPath, 'utf8');

    // Must NOT contain LogOut icon import or usage
    assert.doesNotMatch(
      content,
      /\bLogOut\b/,
      `${name} sidebar must NOT import or reference the LogOut icon`
    );

    // Must NOT contain "Log Out" or "Logout" text
    assert.doesNotMatch(
      content,
      />\s*Log\s*Out\s*</i,
      `${name} sidebar must NOT render "Log Out" text`
    );

    // Must NOT contain "Sign Out" text
    assert.doesNotMatch(
      content,
      />\s*Sign\s*Out\s*</i,
      `${name} sidebar must NOT render "Sign Out" text`
    );

    // Must NOT invoke logout() from auth context
    assert.doesNotMatch(
      content,
      /\blogout\s*\(/,
      `${name} sidebar must NOT invoke logout()`
    );
  }
});

test('2. Verify Logout functionality remains fully accessible in Topbar AccountDropdown', () => {
  const dropdownPath = path.join(rootDir, 'src/components/layout/AccountDropdown.jsx');
  assert.ok(fs.existsSync(dropdownPath), 'AccountDropdown.jsx must exist');
  const content = fs.readFileSync(dropdownPath, 'utf8');

  // Must import LogOut icon
  assert.match(content, /\bLogOut\b/, 'AccountDropdown must import LogOut icon');

  // Must render Sign Out text / action
  assert.match(content, /Sign Out/, 'AccountDropdown must render Sign Out button');

  // Must call logout() from useAuth
  assert.match(content, /const\s*\{\s*[^}]*logout[^}]*\}\s*=\s*useAuth\(\)/, 'AccountDropdown must consume logout from useAuth');
  assert.match(content, /await\s+logout\(\)/, 'handleLogout must call await logout()');

  // Must redirect to /login
  assert.match(content, /navigate\('\/login',\s*\{\s*replace:\s*true\s*\}\)/, 'handleLogout must redirect to /login with replace');

  // Must verify Topbar embeds AccountDropdown
  const topbarPath = path.join(rootDir, 'src/components/layout/Topbar.jsx');
  assert.ok(fs.existsSync(topbarPath), 'Topbar.jsx must exist');
  const topbarContent = fs.readFileSync(topbarPath, 'utf8');
  assert.match(topbarContent, /<AccountDropdown\s*\/>/, 'Topbar must include <AccountDropdown />');
});

test('3. Verify AuthContext logout() clears session via Supabase Auth and state', () => {
  const authContextPath = path.join(rootDir, 'src/context/AuthContext.jsx');
  assert.ok(fs.existsSync(authContextPath), 'AuthContext.jsx must exist');
  const content = fs.readFileSync(authContextPath, 'utf8');

  // Must call apiSignOut() which invokes client.auth.signOut()
  assert.match(content, /await\s+apiSignOut\(\)/, 'logout() must invoke apiSignOut()');

  // Must clear session and profile state
  assert.match(content, /setSession\(null\)/, 'logout() must clear session state');
  assert.match(content, /setUser\(null\)/, 'logout() must clear user state');
  assert.match(content, /setProfile\(null\)/, 'logout() must clear profile state');

  // Verify authCore signOutWithClient invokes client.auth.signOut()
  const authCorePath = path.join(rootDir, 'src/services/authCore.js');
  const authCoreContent = fs.readFileSync(authCorePath, 'utf8');
  assert.match(authCoreContent, /client\.auth\.signOut\(\)/, 'authCore must call client.auth.signOut()');
});

test('4. Verify all standard sidebar navigation items remain intact for all roles', () => {
  // End User sidebar items
  const endUserContent = fs.readFileSync(path.join(rootDir, 'src/components/layout/Sidebar.jsx'), 'utf8');
  assert.match(endUserContent, /'\/dashboard'/, 'End User sidebar must retain Dashboard link');
  assert.match(endUserContent, /'\/create-ticket'/, 'End User sidebar must retain Create Ticket link');
  assert.match(endUserContent, /'\/my-tickets'/, 'End User sidebar must retain My Tickets link');
  assert.match(endUserContent, /'\/knowledge-base'/, 'End User sidebar must retain Knowledge Base link');
  assert.match(endUserContent, /to="\/settings"/, 'End User sidebar must retain Settings link');

  // IT Support sidebar items
  const itSupportContent = fs.readFileSync(path.join(rootDir, 'src/layouts/ITSupportSidebar.jsx'), 'utf8');
  assert.match(itSupportContent, /to="\/it-support\/dashboard"/, 'IT Support sidebar must retain Dashboard link');
  assert.match(itSupportContent, /to="\/it-support\/tickets"/, 'IT Support sidebar must retain My Assigned Tickets link');
  assert.match(itSupportContent, /to="\/it-support\/notifications"/, 'IT Support sidebar must retain Notifications link');
  assert.match(itSupportContent, /to="\/it-support\/knowledge-base"/, 'IT Support sidebar must retain Knowledge Base link');

  // Admin sidebar items
  const adminContent = fs.readFileSync(path.join(rootDir, 'src/layouts/AdminSidebar.jsx'), 'utf8');
  assert.match(adminContent, /to="\/admin\/dashboard"/, 'Admin sidebar must retain Dashboard link');
  assert.match(adminContent, /to="\/admin\/tickets"/, 'Admin sidebar must retain Ticket Queue link');
  assert.match(adminContent, /to="\/admin\/notifications"/, 'Admin sidebar must retain Notifications link');
  assert.match(adminContent, /to="\/admin\/employees"/, 'Admin sidebar must retain Employees Directory link');
  assert.match(adminContent, /to="\/admin\/it-support"/, 'Admin sidebar must retain IT Support Team link');
  assert.match(adminContent, /to="\/admin\/categories"/, 'Admin sidebar must retain Categories link');
  assert.match(adminContent, /to="\/admin\/knowledge-base"/, 'Admin sidebar must retain Knowledge Base link');
  assert.match(adminContent, /to="\/admin\/organizations"/, 'Admin sidebar must retain Organizations link');
  assert.match(adminContent, /to="\/admin\/reports"/, 'Admin sidebar must retain Reports link');
  assert.match(adminContent, /to="\/admin\/settings"/, 'Admin sidebar must retain Settings link');

  // Super Admin sidebar items
  const superContent = fs.readFileSync(path.join(rootDir, 'src/layouts/SuperAdminSidebar.jsx'), 'utf8');
  assert.match(superContent, /to="\/super-admin\/dashboard"/, 'Super Admin sidebar must retain Dashboard link');
  assert.match(superContent, /to="\/super-admin\/tickets"/, 'Super Admin sidebar must retain Tickets link');
  assert.match(superContent, /to="\/super-admin\/notifications"/, 'Super Admin sidebar must retain Notifications link');
  assert.match(superContent, /to="\/super-admin\/admins"/, 'Super Admin sidebar must retain Admins link');
  assert.match(superContent, /to="\/super-admin\/it-support"/, 'Super Admin sidebar must retain IT Support link');
  assert.match(superContent, /to="\/super-admin\/employees"/, 'Super Admin sidebar must retain Employees link');
  assert.match(superContent, /to="\/super-admin\/categories"/, 'Super Admin sidebar must retain Categories link');
  assert.match(superContent, /to="\/super-admin\/knowledge-base"/, 'Super Admin sidebar must retain Knowledge Base link');
  assert.match(superContent, /to="\/super-admin\/organizations"/, 'Super Admin sidebar must retain Organizations link');
  assert.match(superContent, /to="\/super-admin\/reports"/, 'Super Admin sidebar must retain Reports link');
  assert.match(superContent, /to="\/super-admin\/audit-logs"/, 'Super Admin sidebar must retain Audit Logs link');
  assert.match(superContent, /to="\/super-admin\/settings"/, 'Super Admin sidebar must retain Settings link');
});

test('5. Verify sidebar maintains proper alignment, hamburger toggle, and icon-only mode', () => {
  for (const { name, path: relPath } of sidebars) {
    const fullPath = path.join(rootDir, relPath);
    const content = fs.readFileSync(fullPath, 'utf8');

    // Hamburger toggle button
    assert.match(content, /toggleCollapsed/, `${name} sidebar must provide hamburger toggle action`);
    assert.match(content, /Menu/, `${name} sidebar must render Menu hamburger icon`);

    // Minimized (icon-only) & expanded width support
    assert.match(content, /lg:w-20/, `${name} sidebar must support narrow 80px (w-20) icon-only mode`);
    assert.match(content, /lg:w-64/, `${name} sidebar must support expanded 256px (w-64) mode`);

    // Tooltip for icon-only mode
    assert.match(content, /role="tooltip"/, `${name} sidebar must provide tooltips when collapsed`);

    // Icon centering in collapsed mode
    assert.match(content, /justify-center/, `${name} sidebar must center icons when collapsed`);
  }
});
