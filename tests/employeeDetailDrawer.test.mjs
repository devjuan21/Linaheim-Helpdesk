import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const projectRoot = path.resolve(import.meta.dirname, '..');

function readFile(relPath) {
  return fs.readFileSync(path.join(projectRoot, relPath), 'utf8');
}

test('EmployeeDetailDrawer implements accessible slide-over, RBAC guards, and no secret exposure', () => {
  const src = readFile('src/components/employees/EmployeeDetailDrawer.jsx');

  assert.match(src, /role="dialog"/);
  assert.match(src, /aria-modal="true"/);
  assert.match(src, /e\.key === 'Escape'/);
  assert.match(src, /w-full md:w-\[540px\] lg:w-\[600px\]/);
  assert.match(src, /isTargetSuperAdmin/);
  assert.match(src, /viewerProfile\?\.company_id/);
  assert.match(src, /Edit Employee/);
  assert.match(src, /Reset Password/);
  assert.match(src, /Deactivate Account/);
  assert.match(src, /Delete Account/);
  assert.ok(!src.includes('adminGetTemporaryPassword'), 'Drawer must never expose temporary passwords');
});

test('Employees Directory and IT Support Team implement clickable rows and remove redundant Actions column', () => {
  const dirSrc = readFile('src/pages/admin/AdminEmployeesManagement.jsx');
  const itSrc = readFile('src/pages/admin/AdminITSupportManagement.jsx');

  for (const [name, src] of [
    ['AdminEmployeesManagement.jsx', dirSrc],
    ['AdminITSupportManagement.jsx', itSrc],
  ]) {
    assert.ok(src.includes('EmployeeDetailDrawer'), `${name} should render EmployeeDetailDrawer`);
    assert.ok(src.includes("e.key === 'Enter'"), `${name} should support keyboard Enter activation`);
    assert.ok(!src.includes('>Actions</th>'), `${name} should not have an empty Actions column`);
    assert.ok(!src.includes('MoreVertical'), `${name} should not render three-dot menus`);
  }
});
