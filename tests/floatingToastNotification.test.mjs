import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

test('1. ToastContext & useToast: Floating positioning, 4 notification types, and auto-dismissal', () => {
  const contextPath = path.join(rootDir, 'src/context/ToastContext.jsx');
  const hookPath = path.join(rootDir, 'src/context/useToast.js');

  assert.ok(fs.existsSync(contextPath), 'ToastContext.jsx must exist');
  assert.ok(fs.existsSync(hookPath), 'useToast.js must exist');

  const content = fs.readFileSync(contextPath, 'utf8');

  // Fixed top-right floating positioning with high z-index
  assert.match(content, /fixed top-\d right-\d/, 'Must position notifications at top-right viewport');
  assert.match(content, /z-\[9999\]/, 'Must use z-[9999] to float above cards, tables, sidebars, and modals');
  assert.match(content, /pointer-events-none/, 'Container must allow click-throughs to page content');
  assert.match(content, /pointer-events-auto/, 'Toast cards must be interactive');

  // 4 semantic notification types
  assert.match(content, /success:/, 'Must support success notification type');
  assert.match(content, /error:/, 'Must support error notification type');
  assert.match(content, /warning:/, 'Must support warning notification type');
  assert.match(content, /info:/, 'Must support info notification type');

  // Linaheim branding & semantic icons/colors
  assert.match(content, /#ed1c24/i, 'Error notifications must use Linaheim primary red #ed1c24');
  assert.match(content, /CheckCircle2/, 'Success notifications must display CheckCircle2');
  assert.match(content, /AlertCircle/, 'Error notifications must display AlertCircle');
  assert.match(content, /AlertTriangle/, 'Warning notifications must display AlertTriangle');
  assert.match(content, /Info/, 'Info notifications must display Info icon');

  // Auto-dismissal and manual dismissal controls
  assert.match(content, /DEFAULT_DURATION\s*=\s*4000/, 'Must auto-dismiss after ~4 seconds');
  assert.match(content, /aria-label="Dismiss notification"/, 'Must provide accessible manual dismissal button');
  assert.match(content, /onMouseEnter/, 'Must support hover pause on mouse enter');
  assert.match(content, /onMouseLeave/, 'Must resume timer on mouse leave');
});

test('2. App.jsx: ToastProvider wraps application routes', () => {
  const appPath = path.join(rootDir, 'src/App.jsx');
  const content = fs.readFileSync(appPath, 'utf8');

  assert.match(content, /<ToastProvider>/, 'App.jsx must wrap routes inside ToastProvider');
  assert.match(content, /<\/ToastProvider>/, 'App.jsx must close ToastProvider');
});

test('3. Replacement of inline banners across Super Admin, Admin, and IT Support views', () => {
  const targetPages = [
    { name: 'AdminEmployeesManagement', path: 'src/pages/admin/AdminEmployeesManagement.jsx' },
    { name: 'AdminCategoriesManagement', path: 'src/pages/admin/AdminCategoriesManagement.jsx' },
    { name: 'AdminOrganizationsManagement', path: 'src/pages/admin/AdminOrganizationsManagement.jsx' },
    { name: 'AdminSystemSettings', path: 'src/pages/admin/AdminSystemSettings.jsx' },
    { name: 'AdminTicketDetails', path: 'src/pages/admin/AdminTicketDetails.jsx' },
    { name: 'ITSupportTicketWorkspace', path: 'src/pages/it-support/ITSupportTicketWorkspace.jsx' },
    { name: 'SuperAdminAdminsManagement', path: 'src/pages/super-admin/SuperAdminAdminsManagement.jsx' },
    { name: 'SuperAdminKnowledgeBase', path: 'src/pages/super-admin/SuperAdminKnowledgeBase.jsx' },
  ];

  for (const { name, path: relPath } of targetPages) {
    const fullPath = path.join(rootDir, relPath);
    assert.ok(fs.existsSync(fullPath), `${name} must exist`);
    const content = fs.readFileSync(fullPath, 'utf8');

    // Must consume useToast
    assert.match(content, /useToast/, `${name} must import and use useToast hook`);

    // Must NOT contain full-width inline feedback banner
    assert.doesNotMatch(content, /\{feedback\s*&&/, `${name} must not render inline feedback banner`);
  }
});

test('4. Toast Dimensions: Desktop 380px, Tablet 360px, Mobile calc(100vw - 32px), 16px edge spacing', () => {
  const contextPath = path.join(rootDir, 'src/context/ToastContext.jsx');
  const content = fs.readFileSync(contextPath, 'utf8');

  // Fixed top-right with 16px spacing from viewport edges
  assert.match(content, /top-4\s+right-4/, 'Must use top-4 right-4 for exact 16px edge spacing');

  // Responsive widths
  assert.match(content, /lg:w-\[380px\]/, 'Desktop width must be fixed at 380px');
  assert.match(content, /sm:w-\[360px\]/, 'Tablet width must be fixed at 360px');
  assert.match(content, /w-\[calc\(100vw-32px\)\]/, 'Mobile width must be calc(100vw - 32px)');
  assert.match(content, /max-w-\[380px\]/, 'Maximum width must be capped at 380px');

  // Box sizing and natural text wrapping
  assert.match(content, /box-border/, 'Must explicitly use box-sizing: border-box');
  assert.match(content, /break-words/, 'Must allow long messages to wrap naturally without stretching');
  assert.match(content, /min-w-0/, 'Text container must allow flex shrinking to prevent horizontal expansion');
});

test('5. Redesigned Toast Cards: Semantic pastel backgrounds, left accent bars, and circular icon badges', () => {
  const contextPath = path.join(rootDir, 'src/context/ToastContext.jsx');
  assert.ok(fs.existsSync(contextPath), 'ToastContext.jsx must exist');
  const content = fs.readFileSync(contextPath, 'utf8');

  // Semantic pastel card backgrounds matching reference image
  assert.match(content, /bg-\[#e9f3e8\]/, 'Success must use soft mint background #e9f3e8');
  assert.match(content, /bg-\[#f8e9e9\]/, 'Error must use soft blush background #f8e9e9');
  assert.match(content, /bg-\[#fcf9e9\]/, 'Warning must use soft cream background #fcf9e9');
  assert.match(content, /bg-\[#ecf0fc\]/, 'Info must use soft azure background #ecf0fc');

  // Exact left border accents matching reference image
  assert.match(content, /border-l-\[#387a23\]/, 'Success must use leaf/forest green border #387a23');
  assert.match(content, /border-l-\[#c93026\]/, 'Error must use crimson border #c93026');
  assert.match(content, /border-l-\[#e9c141\]/, 'Warning must use golden amber border #e9c141');
  assert.match(content, /border-l-\[#3664dd\]/, 'Info must use royal blue border #3664dd');

  // Circular solid icon badges matching left accents
  assert.match(content, /rounded-full/, 'Icons must be circular');
  assert.match(content, /bg-\[#387a23\]/, 'Success icon background must match left border');
  assert.match(content, /bg-\[#c93026\]/, 'Error icon background must match left border');
  assert.match(content, /bg-\[#e9c141\]/, 'Warning icon background must match left border');
  assert.match(content, /bg-\[#3664dd\]/, 'Info icon background must match left border');

  // White glyphs inside badges
  assert.match(content, /Check className="w-3\.5 h-3\.5 text-white/, 'Success must display white checkmark');
  assert.match(content, /X className="w-3\.5 h-3\.5 text-white/, 'Error must display white X');

  // Realistic elevation, subtle rounding and close button
  assert.match(content, /rounded-\[4px\]/, 'Card corners must have subtle 4px rounding');
  assert.match(content, /shadow-/, 'Card must have soft elevation shadow');
  assert.match(content, /absolute top-3 right-3/, 'Close button must be positioned at top-right');
});

