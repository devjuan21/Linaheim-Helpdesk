import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

test('1. SidebarContext & useSidebar: State management and persistence key', async () => {
  const contextPath = path.join(rootDir, 'src/context/SidebarContext.jsx');
  const hookPath = path.join(rootDir, 'src/context/useSidebar.js');

  assert.ok(fs.existsSync(contextPath), 'SidebarContext.jsx must exist');
  assert.ok(fs.existsSync(hookPath), 'useSidebar.js must exist');

  const contextContent = fs.readFileSync(contextPath, 'utf8');
  assert.match(contextContent, /linaheim_sidebar_collapsed/, 'Must use linaheim_sidebar_collapsed as localStorage persistence key');
  assert.match(contextContent, /SidebarProvider/, 'Must export SidebarProvider');
  assert.match(contextContent, /useSidebar/, 'Must export useSidebar');
  assert.match(contextContent, /isCollapsed/, 'Must provide isCollapsed state');
  assert.match(contextContent, /toggleCollapsed/, 'Must provide toggleCollapsed handler');

  // Verify App.jsx wraps routes in SidebarProvider
  const appPath = path.join(rootDir, 'src/App.jsx');
  const appContent = fs.readFileSync(appPath, 'utf8');
  assert.match(appContent, /<SidebarProvider>/, 'App.jsx must wrap application routes in SidebarProvider');
});

test('2. Layouts: Dynamic content padding adjustment (lg:pl-20 vs lg:pl-64)', () => {
  const layoutFiles = [
    { name: 'EndUserLayout', path: 'src/components/layout/EndUserLayout.jsx' },
    { name: 'AdminLayout', path: 'src/layouts/AdminLayout.jsx' },
    { name: 'ITSupportLayout', path: 'src/layouts/ITSupportLayout.jsx' },
    { name: 'SuperAdminLayout', path: 'src/layouts/SuperAdminLayout.jsx' },
  ];

  for (const { name, path: relPath } of layoutFiles) {
    const fullPath = path.join(rootDir, relPath);
    assert.ok(fs.existsSync(fullPath), `${name} must exist`);
    const content = fs.readFileSync(fullPath, 'utf8');

    assert.match(content, /useSidebar/, `${name} must consume useSidebar hook`);
    assert.match(content, /isCollapsed/, `${name} must read isCollapsed`);
    assert.match(content, /lg:pl-20/, `${name} must apply lg:pl-20 when collapsed`);
    assert.match(content, /lg:pl-64/, `${name} must apply lg:pl-64 when expanded`);
    assert.match(content, /layout-transition-padding/, `${name} must apply smooth layout-transition-padding`);
  }
});

test('3. Sidebars: Collapsible width, hamburger toggle, and icon-only centering', () => {
  const sidebarFiles = [
    { name: 'EndUserSidebar', path: 'src/components/layout/Sidebar.jsx' },
    { name: 'AdminSidebar', path: 'src/layouts/AdminSidebar.jsx' },
    { name: 'ITSupportSidebar', path: 'src/layouts/ITSupportSidebar.jsx' },
    { name: 'SuperAdminSidebar', path: 'src/layouts/SuperAdminSidebar.jsx' },
  ];

  for (const { name, path: relPath } of sidebarFiles) {
    const fullPath = path.join(rootDir, relPath);
    assert.ok(fs.existsSync(fullPath), `${name} must exist`);
    const content = fs.readFileSync(fullPath, 'utf8');

    assert.match(content, /useSidebar/, `${name} must consume useSidebar`);
    assert.match(content, /Menu/, `${name} must import Menu icon from lucide-react`);
    assert.match(content, /lg:w-20/, `${name} desktop aside must support lg:w-20 collapsed width`);
    assert.match(content, /lg:w-64/, `${name} desktop aside must support lg:w-64 expanded width`);
    assert.match(content, /Expand sidebar/, `${name} must provide accessible Expand sidebar label`);
    assert.match(content, /Collapse sidebar/, `${name} must provide accessible Collapse sidebar label`);
    assert.match(content, /role="tooltip"/, `${name} must provide hover tooltips for icon-only mode`);
    assert.match(content, /hidden lg:flex/, `${name} must preserve hidden lg:flex desktop aside`);
    assert.match(content, /fixed inset-0 z-40 lg:hidden/, `${name} must preserve mobile drawer structure`);
  }
});

test('4. Mobile Drawer: Always full width and never collapsed', () => {
  const sidebarFiles = [
    'src/components/layout/Sidebar.jsx',
    'src/layouts/AdminSidebar.jsx',
    'src/layouts/ITSupportSidebar.jsx',
    'src/layouts/SuperAdminSidebar.jsx',
  ];

  for (const relPath of sidebarFiles) {
    const fullPath = path.join(rootDir, relPath);
    const content = fs.readFileSync(fullPath, 'utf8');

    // Mobile drawer renders with renderSidebarContent(false)
    assert.match(content, /renderSidebarContent\(false\)/, `${relPath} mobile drawer must always render in full/expanded mode`);
    assert.match(content, /w-64 max-w-xs shadow-xl/, `${relPath} mobile drawer must maintain full w-64 width`);
  }
});

test('5. Smooth Transition Architecture: 350ms duration, cubic-bezier easing, and CSS rules', () => {
  const cssPath = path.join(rootDir, 'src/index.css');
  assert.ok(fs.existsSync(cssPath), 'src/index.css must exist');
  const cssContent = fs.readFileSync(cssPath, 'utf8');

  // Verify transition variables & timing
  assert.match(cssContent, /--sidebar-transition-duration:\s*350ms/, 'Must define 350ms transition duration');
  assert.match(cssContent, /cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)/, 'Must use cubic-bezier(0.22, 1, 0.36, 1)');
  assert.match(cssContent, /\.sidebar-transition-width/, 'Must provide .sidebar-transition-width utility');
  assert.match(cssContent, /\.layout-transition-padding/, 'Must provide .layout-transition-padding utility');
  assert.match(cssContent, /\.sidebar-label-transition/, 'Must provide .sidebar-label-transition utility');
  assert.match(cssContent, /prefers-reduced-motion/, 'Must respect prefers-reduced-motion');

  // Verify all 4 sidebars apply smooth transition classes
  const sidebarFiles = [
    'src/components/layout/Sidebar.jsx',
    'src/layouts/AdminSidebar.jsx',
    'src/layouts/ITSupportSidebar.jsx',
    'src/layouts/SuperAdminSidebar.jsx',
  ];

  for (const relPath of sidebarFiles) {
    const fullPath = path.join(rootDir, relPath);
    const content = fs.readFileSync(fullPath, 'utf8');

    assert.match(content, /sidebar-transition-width/, `${relPath} must apply sidebar-transition-width`);
    assert.match(content, /sidebar-label-transition/, `${relPath} must apply sidebar-label-transition`);
    assert.match(content, /whitespace-nowrap/, `${relPath} must prevent label wrapping`);
  }
});

test('6. Linaheim Branding Persistence in Expanded and Minimized Modes', () => {
  const logoPath = path.join(rootDir, 'src/components/ui/LinaheimLogo.jsx');
  assert.ok(fs.existsSync(logoPath), 'LinaheimLogo.jsx must exist');
  const logoContent = fs.readFileSync(logoPath, 'utf8');

  // Verify LinaheimLogo structure
  assert.match(logoContent, /linaLogo/, 'Must import and render official Linaheim logo asset');
  assert.match(logoContent, /alt="Linaheim Logo"/, 'Must provide Linaheim Logo alt text');
  assert.match(logoContent, /Linaheim/, 'Must display company name Linaheim');
  assert.match(logoContent, /IT Helpdesk/i, 'Must display IT Helpdesk subtitle');
  assert.match(logoContent, /collapsed\s*\?/, 'Must support collapsed mode prop');
  assert.match(logoContent, /sidebar-header-transition/, 'Must apply smooth transition to brand text');

  // Verify all 4 sidebars keep logo visible, centered, and toggle accessible
  const sidebarFiles = [
    { name: 'EndUserSidebar', path: 'src/components/layout/Sidebar.jsx' },
    { name: 'AdminSidebar', path: 'src/layouts/AdminSidebar.jsx' },
    { name: 'ITSupportSidebar', path: 'src/layouts/ITSupportSidebar.jsx' },
    { name: 'SuperAdminSidebar', path: 'src/layouts/SuperAdminSidebar.jsx' },
  ];

  for (const { name, path: relPath } of sidebarFiles) {
    const fullPath = path.join(rootDir, relPath);
    const content = fs.readFileSync(fullPath, 'utf8');

    assert.match(content, /<LinaheimLogo\s+collapsed=\{collapsed\}/, `${name} must pass collapsed prop to LinaheimLogo`);
    assert.match(content, /justify-center/, `${name} must center logo horizontally in minimized mode`);
    assert.match(content, /Collapse sidebar/, `${name} must provide accessible Collapse sidebar button in expanded mode`);
    assert.match(content, /Expand sidebar/, `${name} must provide accessible Expand sidebar button in minimized mode`);
  }
});



