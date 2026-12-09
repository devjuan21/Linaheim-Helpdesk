import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

test('1. AdminSidebar: Minimal 4-Group Structure & Zero Duplicate Profile/Logout Actions', () => {
  const sidebarPath = path.join(rootDir, 'src/layouts/AdminSidebar.jsx');
  assert.ok(fs.existsSync(sidebarPath), 'AdminSidebar.jsx must exist');
  const content = fs.readFileSync(sidebarPath, 'utf8');

  // Verify the 4 exact clean groups aligned with SuperAdminSidebar
  assert.match(content, /Overview/, 'Must contain "Overview" section header');
  assert.match(content, /Access &amp; Identity/, 'Must contain "Access & Identity" section header');
  assert.match(content, /Service &amp; Structure/, 'Must contain "Service & Structure" section header');
  assert.match(content, /Governance &amp; Audit/, 'Must contain "Governance & Audit" section header');

  // Verify Group 1: OPERATIONS CONSOLE
  assert.match(content, /to="\/admin\/dashboard"/, 'Must link to /admin/dashboard');
  assert.match(content, /to="\/admin\/tickets"/, 'Must link to /admin/tickets');
  assert.match(content, /to="\/admin\/notifications"/, 'Must link to /admin/notifications');

  // Verify Group 2: PERSONNEL
  assert.match(content, /to="\/admin\/employees"/, 'Must link to /admin/employees');
  assert.match(content, /to="\/admin\/it-support"/, 'Must link to /admin/it-support');
  assert.match(content, /to="\/admin\/categories"/, 'Must link to /admin/categories');
  assert.match(content, /to="\/admin\/knowledge-base"/, 'Must link to /admin/knowledge-base');

  // Verify Group 3: ORGANIZATION (Combined Single Link)
  assert.match(content, /to="\/admin\/organizations"/, 'Must link to /admin/organizations');
  assert.doesNotMatch(content, /to="\/admin\/companies"/, 'Sidebar must NOT contain separate /admin/companies link');
  assert.doesNotMatch(content, /to="\/admin\/departments"/, 'Sidebar must NOT contain separate /admin/departments link');

  // Verify Group 4: INSIGHTS & SETTINGS
  assert.match(content, /to="\/admin\/reports"/, 'Must link to /admin/reports');
  assert.match(content, /to="\/admin\/settings"/, 'Must link to /admin/settings');

  // Verify Zero Duplicate Profile / Logout actions in sidebar
  assert.doesNotMatch(content, /Account Profile/, 'Sidebar must NOT contain duplicate Account Profile item');
  assert.doesNotMatch(content, /Sign Out/, 'Sidebar footer must NOT contain duplicate Sign Out button');
  assert.doesNotMatch(content, /<button[^>]*>\s*<LogOut/, 'Sidebar footer must NOT contain logout button');

  // Verify "Admin Console" banner and "IT Admin" footer removed from sidebar
  assert.doesNotMatch(content, /Admin Console/, 'Sidebar must NOT contain redundant "Admin Console" banner');
  assert.doesNotMatch(content, /profile\?\.fullName/, 'Sidebar must NOT contain redundant user identity footer');

  // Verify SuperAdminSidebar also has "Super Admin Console" and profile footer removed
  const superSidebarPath = path.join(rootDir, 'src/layouts/SuperAdminSidebar.jsx');
  assert.ok(fs.existsSync(superSidebarPath), 'SuperAdminSidebar.jsx must exist');
  const superContent = fs.readFileSync(superSidebarPath, 'utf8');
  assert.doesNotMatch(superContent, /Super Admin Console/, 'SuperAdminSidebar must NOT contain redundant "Super Admin Console" banner');
  assert.doesNotMatch(superContent, /profile\?\.fullName/, 'SuperAdminSidebar must NOT contain redundant user identity footer');
  assert.doesNotMatch(superContent, /profile\?\.firstName/, 'SuperAdminSidebar must NOT contain redundant user avatar footer');
});

test('2. Topbar & AccountDropdown: Sole Authoritative Location for Profile & Sign Out', () => {
  const topbarPath = path.join(rootDir, 'src/components/layout/Topbar.jsx');
  const dropdownPath = path.join(rootDir, 'src/components/layout/AccountDropdown.jsx');

  const topbarContent = fs.readFileSync(topbarPath, 'utf8');
  const dropdownContent = fs.readFileSync(dropdownPath, 'utf8');

  // Topbar contains page title, notifications bell dropdown, and AccountDropdown
  assert.match(topbarContent, /currentTitle/, 'Topbar must display current page title');
  assert.match(topbarContent, /<NotificationDropdown/, 'Topbar must display notifications bell dropdown');
  assert.match(topbarContent, /<AccountDropdown/, 'Topbar must include AccountDropdown');

  // AccountDropdown contains profile info, My Account Profile, and Sign Out
  assert.match(dropdownContent, /My Account Profile/, 'AccountDropdown must contain My Account Profile');
  assert.match(dropdownContent, /Sign Out/, 'AccountDropdown must contain Sign Out action');
  assert.match(dropdownContent, /profile\?\.email/, 'AccountDropdown must display user email');
  assert.match(dropdownContent, /profile\?\.department/, 'AccountDropdown must display department & company info');
  assert.match(dropdownContent, /logout\(\)/, 'AccountDropdown must invoke Supabase logout()');
});

test('3. Organization Management: Combined Page with Companies & Departments Tabs', () => {
  const orgPagePath = path.join(rootDir, 'src/pages/admin/AdminOrganizationsManagement.jsx');
  assert.ok(fs.existsSync(orgPagePath), 'AdminOrganizationsManagement.jsx must exist');
  const content = fs.readFileSync(orgPagePath, 'utf8');

  // Page Title
  assert.match(content, /Organization Management/, 'Must have Organization Management header');

  // Two Tabs: Companies & Departments
  assert.match(content, /Companies\s*\(\{companies\.length\}\)/, 'Must have Companies tab with count');
  assert.match(content, /Departments\s*\(\{departments\.length\}\)/, 'Must have Departments tab with count');

  // Tab switching & URL param support
  assert.match(content, /useSearchParams/, 'Must support useSearchParams for tab routing (?tab=companies / ?tab=departments)');

  // Tab 1: Companies operations
  assert.match(content, /Add Company/, 'Must contain Add Company action');
  assert.match(content, /handleCreateComp/, 'Must handle company creation in database');
  assert.match(content, /\.from\('companies'\)\s*\.insert/, 'Must insert companies into Supabase companies table');

  // Tab 2: Departments operations
  assert.match(content, /Add Department/, 'Must contain Add Department action');
  assert.match(content, /handleCreateDept/, 'Must handle department creation in database');
  assert.match(content, /\.from\('departments'\)\s*\.insert/, 'Must insert departments into Supabase departments table');
  assert.match(content, /handleToggleDeptStatus/, 'Must support toggling department active/inactive status');
  assert.match(content, /\.from\('departments'\)\s*\.update/, 'Must update department status in Supabase');
});

test('4. Route Consolidation & Backward Compatibility in App.jsx', () => {
  const appPath = path.join(rootDir, 'src/App.jsx');
  const appContent = fs.readFileSync(appPath, 'utf8');

  // Admin routes:
  assert.match(appContent, /path="organizations"\s+element={<AdminOrganizationsManagement/, 'Admin must route "organizations" to AdminOrganizationsManagement');
  assert.match(appContent, /path="organization"\s+element={<Navigate to="\/admin\/organizations"/, 'Admin must redirect "organization" to "organizations"');
  assert.match(appContent, /path="companies"\s+element={<Navigate to="\/admin\/organizations\?tab=companies"/, 'Admin must redirect legacy "companies" to organizations?tab=companies');
  assert.match(appContent, /path="departments"\s+element={<Navigate to="\/admin\/organizations\?tab=departments"/, 'Admin must redirect legacy "departments" to organizations?tab=departments');

  // Super Admin routes:
  assert.match(appContent, /path="organizations"\s+element={<AdminOrganizationsManagement/, 'Super Admin must route "organizations" to AdminOrganizationsManagement');
  assert.match(appContent, /path="companies"\s+element={<Navigate to="\/super-admin\/organizations\?tab=companies"/, 'Super Admin must redirect legacy "companies"');
  assert.match(appContent, /path="departments"\s+element={<Navigate to="\/super-admin\/organizations\?tab=departments"/, 'Super Admin must redirect legacy "departments"');
});

test('5. Responsive Mobile Navigation Closes on Link Click', () => {
  const sidebarPath = path.join(rootDir, 'src/layouts/AdminSidebar.jsx');
  const content = fs.readFileSync(sidebarPath, 'utf8');

  // Verify onClick={onClose} on all NavLinks to auto-close drawer on mobile
  const navLinkMatches = content.match(/<NavLink[^>]*onClick=\{onClose\}/g);
  assert.ok(navLinkMatches && navLinkMatches.length >= 10, 'Every sidebar NavLink must call onClick={onClose} to close drawer on mobile');

  // Verify mobile overlay and close button
  assert.match(content, /lg:hidden/, 'Must contain mobile drawer controls hidden on desktop');
  assert.match(content, /aria-label="Close navigation"/, 'Must contain accessible mobile close button');
});
