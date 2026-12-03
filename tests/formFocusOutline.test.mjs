import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

test('1. Global CSS: Unified Linaheim primary red (#ed1c24) focus indicator on form controls', () => {
  const cssPath = path.join(rootDir, 'src/index.css');
  assert.ok(fs.existsSync(cssPath), 'index.css must exist');
  const css = fs.readFileSync(cssPath, 'utf8');

  // Verify form controls focus rules in index.css
  assert.match(css, /textarea:focus/, 'Must style textarea:focus in global CSS');
  assert.match(css, /select:focus/, 'Must style select:focus in global CSS');
  assert.match(css, /border-color:\s*#ed1c24/i, 'Must set border-color to Linaheim primary red #ed1c24');
  assert.match(css, /outline:\s*none/i, 'Must remove default or conflicting outer outline on form controls');
});

test('2. UI Components: Single clean #ed1c24 focus without conflicting pink/light-red rings', () => {
  const textareaPath = path.join(rootDir, 'src/components/ui/Textarea.jsx');
  const inputPath = path.join(rootDir, 'src/components/ui/Input.jsx');
  const selectPath = path.join(rootDir, 'src/components/ui/Select.jsx');

  const textareaContent = fs.readFileSync(textareaPath, 'utf8');
  const inputContent = fs.readFileSync(inputPath, 'utf8');
  const selectContent = fs.readFileSync(selectPath, 'utf8');

  for (const [name, content] of [['Textarea', textareaContent], ['Input', inputContent], ['Select', selectContent]]) {
    assert.match(content, /focus:border-\[#ed1c24\]/i, `${name} must focus with Linaheim red border`);
    assert.match(content, /focus:ring-\[#ed1c24\]/i, `${name} must focus with Linaheim red ring`);
    assert.doesNotMatch(content, /focus:ring-red-100/, `${name} must NOT contain pale red-100 ring`);
    assert.doesNotMatch(content, /focus:ring-red-200/, `${name} must NOT contain pale red-200 ring`);
  }
});

test('3. IT Support Workspace: Zero green (emerald) or amber focus rings on resolution & composer textareas', () => {
  const workspacePath = path.join(rootDir, 'src/pages/it-support/ITSupportTicketWorkspace.jsx');
  const content = fs.readFileSync(workspacePath, 'utf8');

  // Zero green inner border or ring on resolution summary textarea
  assert.doesNotMatch(content, /focus:ring-emerald-500/, 'Must NOT contain green focus:ring-emerald-500');
  assert.doesNotMatch(content, /focus:border-emerald-500/, 'Must NOT contain green focus:border-emerald-500');
  assert.doesNotMatch(content, /focus:border-amber-500/, 'Must NOT contain amber focus:border-amber-500');

  // Must use Linaheim primary red
  assert.match(content, /focus:border-\[#ed1c24\]/i, 'Resolution textarea must use Linaheim red focus');
});

test('4. Admin & Super Admin Views: Consistent #ed1c24 focus across textareas, inputs, and selects', () => {
  const adminDetailsPath = path.join(rootDir, 'src/pages/admin/AdminTicketDetails.jsx');
  const superAdminsPath = path.join(rootDir, 'src/pages/super-admin/SuperAdminAdminsManagement.jsx');
  const superAuditPath = path.join(rootDir, 'src/pages/super-admin/SuperAdminAuditLogs.jsx');

  const adminDetailsContent = fs.readFileSync(adminDetailsPath, 'utf8');
  const superAdminsContent = fs.readFileSync(superAdminsPath, 'utf8');
  const superAuditContent = fs.readFileSync(superAuditPath, 'utf8');

  // AdminTicketDetails
  assert.doesNotMatch(adminDetailsContent, /focus:border-amber-500/, 'Admin ticket details must not use amber focus border');
  assert.match(adminDetailsContent, /focus:border-\[#ed1c24\]/i, 'Admin ticket details must use #ed1c24 focus');

  // SuperAdminAdminsManagement
  assert.doesNotMatch(superAdminsContent, /focus:ring-\[#FCA5A5\]/, 'Must NOT contain pale pink #FCA5A5 ring');
  assert.match(superAdminsContent, /focus:border-\[#ED1C24\]/i, 'Must use #ED1C24 focus border');

  // SuperAdminAuditLogs & AuditFilterToolbar
  const auditToolbarPath = path.join(rootDir, 'src/components/audit/AuditFilterToolbar.jsx');
  const auditToolbarContent = fs.readFileSync(auditToolbarPath, 'utf8');
  assert.doesNotMatch(superAuditContent, /focus:ring-\[#FCA5A5\]/, 'Must NOT contain pale pink #FCA5A5 ring');
  assert.doesNotMatch(auditToolbarContent, /focus:ring-\[#FCA5A5\]/, 'Must NOT contain pale pink #FCA5A5 ring');
  assert.match(auditToolbarContent, /focus:border-\[#ED1C24\]/i, 'Audit filter toolbar must use #ED1C24 focus border');
});

