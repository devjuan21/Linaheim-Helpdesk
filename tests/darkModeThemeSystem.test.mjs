import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  THEME_STORAGE_KEY,
  THEME_TRANSITION_DURATION_MS,
  resolveInitialTheme,
  computeMaxCircleRadius,
} from '../src/utils/themeUtils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function readFile(relPath) {
  const fullPath = path.join(rootDir, relPath);
  assert.ok(fs.existsSync(fullPath), `${relPath} must exist`);
  return fs.readFileSync(fullPath, 'utf8');
}

test('1. resolveInitialTheme respects persisted preference and OS prefers-color-scheme fallback', () => {
  const darkStorage = { getItem: (k) => (k === THEME_STORAGE_KEY ? 'dark' : null) };
  const lightStorage = { getItem: (k) => (k === THEME_STORAGE_KEY ? 'light' : null) };
  const emptyStorage = { getItem: () => null };
  const osDark = () => ({ matches: true });
  const osLight = () => ({ matches: false });

  assert.equal(resolveInitialTheme({ storage: darkStorage, matchMedia: osLight }), 'dark');
  assert.equal(resolveInitialTheme({ storage: lightStorage, matchMedia: osDark }), 'light');
  assert.equal(resolveInitialTheme({ storage: emptyStorage, matchMedia: osDark }), 'dark');
  assert.equal(resolveInitialTheme({ storage: emptyStorage, matchMedia: osLight }), 'light');
});

test('2. computeMaxCircleRadius covers the farthest corner of the viewport', () => {
  const r1 = computeMaxCircleRadius(0, 0, 1000, 1000);
  assert.ok(Math.abs(r1 - Math.hypot(1000, 1000)) < 0.01);

  const r2 = computeMaxCircleRadius(1200, 32, 1280, 720);
  assert.ok(Math.abs(r2 - Math.hypot(1200, 688)) < 0.01);

  assert.ok(THEME_TRANSITION_DURATION_MS >= 550 && THEME_TRANSITION_DURATION_MS <= 750);
});

test('3. ThemeContext drives expanding Light->Dark and shrinking Dark->Light via Frame-0 CSS keyframes with zero post-transition flicker', () => {
  const src = readFile('src/context/ThemeContext.jsx');

  assert.match(src, /document\.startViewTransition/);
  assert.match(src, /theme-circle-expand/);
  assert.match(src, /theme-circle-shrink/);
  assert.match(src, /--vt-old-z/);
  assert.match(src, /--vt-new-z/);
  assert.match(src, /--vt-old-anim/);
  assert.match(src, /--vt-new-anim/);
  assert.match(src, /clearViewTransitionVars/);
  assert.doesNotMatch(src, /flushSync/, 'Must not block snapshot capture with synchronous React flushSync');
  assert.doesNotMatch(src, /useEffect\(\(\)\s*=>\s*\{[\s\S]*?applyThemeClass\(theme\)/, 'Must not re-apply theme class on post-transition React state sync');
  assert.doesNotMatch(src, /animate\(\s*\{[^}]*opacity/i, 'Must never animate opacity during theme circular wipe');
  assert.match(src, /prefers-reduced-motion:\s*reduce/);
  assert.match(src, /isTransitioningRef/);
  assert.match(src, /runFallbackRadialTransition/);
  assert.match(src, /dataset\.themeTransition\s*=\s*nextTheme/);
});

test('4. index.html prevents FOUC, App wraps ThemeProvider, and Topbar + Login mount ThemeToggle', () => {
  const html = readFile('index.html');
  assert.match(html, /localStorage\.getItem\('linaheim-theme'\)/);
  assert.match(html, /classList\.add\('dark'\)/);

  const appSrc = readFile('src/App.jsx');
  assert.match(appSrc, /<ThemeProvider>/);

  const topbarSrc = readFile('src/components/layout/Topbar.jsx');
  assert.match(topbarSrc, /<ThemeToggle\s*\/>/);

  const loginSrc = readFile('src/pages/auth/Login.jsx');
  assert.match(loginSrc, /<ThemeToggle\s*\/>/);

  const toggleSrc = readFile('src/components/ui/ThemeToggle.jsx');
  assert.match(toggleSrc, /aria-pressed=\{isDark\}/);
  assert.match(toggleSrc, /Switch to light mode/);
  assert.match(toggleSrc, /Switch to dark mode/);
});

test('5. index.css uses bare view-transition selectors with CSS vars, expand/shrink keyframes, transition freeze, and charcoal palette', () => {
  const css = readFile('src/index.css');

  assert.match(css, /@custom-variant\s+dark\s+\(&:where\(\.dark,\s*\.dark \*\)\);/);
  assert.match(css, /html\[data-theme-transition\]\s*\*[\s\S]*?transition:\s*none\s*!important;/);
  assert.match(css, /@keyframes\s+theme-circle-expand/);
  assert.match(css, /@keyframes\s+theme-circle-shrink/);
  assert.match(css, /::view-transition-image-pair\(root\)\s*\{\s*isolation:\s*isolate;\s*\}/);
  assert.match(css, /::view-transition-old\(root\)\s*\{[\s\S]*?z-index:\s*var\(--vt-old-z,\s*1\);[\s\S]*?animation:\s*var\(--vt-old-anim,\s*none\);/);
  assert.match(css, /::view-transition-new\(root\)\s*\{[\s\S]*?z-index:\s*var\(--vt-new-z,\s*9999\);[\s\S]*?animation:\s*var\(--vt-new-anim,\s*none\);/);
  assert.doesNotMatch(css, /html\[data-theme-transition=/, 'Must not rely on element-qualified ::view-transition selectors');
  assert.match(css, /background-color:\s*#0d1017/);
  assert.match(css, /background-color:\s*#151922/);
  assert.match(css, /html\.dark\s+svg\s+text\.fill-gray-900/);
  assert.doesNotMatch(css, /html\.dark\s+img\s*\{[^}]*filter:/i, 'Must never apply dark filters to images/logos');
});

test('6. Every light-mode hover/focus/active background class used in src/ has a Dark Mode override in index.css', () => {
  const css = readFile('src/index.css');
  const srcDir = path.join(rootDir, 'src');

  const jsxFiles = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.jsx') || entry.name.endsWith('.js')) jsxFiles.push(full);
    }
  };
  walk(srcDir);

  const lightBgPattern =
    /\b(?:hover|focus|active):bg-(?:white|gray-(?:50|100|200)|slate-(?:50|100)|red-(?:50|100)|rose-50|blue-(?:50|100)|amber-(?:50|100)|emerald-(?:50|100)|\[#(?:F8FAFC|f9fafb|FEF2F2|fef2f2)\])(?:\/[0-9]+)?/g;

  const found = new Set();
  for (const file of jsxFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const matches = content.match(lightBgPattern);
    if (matches) {
      for (const m of matches) found.add(m);
    }
  }

  assert.ok(found.has('hover:bg-gray-50/80'), 'End User Dashboard ticket row hover class must be audited');

  const escapeForCssClass = (cls) =>
    cls.replace(/([:/\[\]#])/g, '\\$1');

  const missing = [];
  for (const cls of found) {
    const escaped = escapeForCssClass(cls);
    const pseudo = cls.startsWith('hover:') ? ':hover' : cls.startsWith('focus:') ? ':focus' : ':active';
    const expectedSelector = `html.dark .${escaped}${pseudo}`;
    if (!css.includes(expectedSelector)) {
      missing.push(cls);
    }
  }

  assert.deepEqual(missing, [], `Light-mode interactive backgrounds missing Dark Mode overrides: ${missing.join(', ')}`);
});

test('7. Every base light-mode background class used in src/ (dropzones, selected cards, alerts) has a Dark Mode override in index.css', () => {
  const css = readFile('src/index.css');
  const srcDir = path.join(rootDir, 'src');

  const jsxFiles = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.jsx') || entry.name.endsWith('.js')) jsxFiles.push(full);
    }
  };
  walk(srcDir);

  const baseLightBgPattern =
    /(?<![a-zA-Z0-9:-])bg-(?:white|gray-(?:50|100|200)|slate-(?:50|100)|red-(?:50|100)|rose-(?:50|100)|blue-(?:50|100)|sky-50|amber-(?:50|100)|orange-50|purple-(?:50|100)|emerald-(?:50|100)|green-(?:50|100)|\[#(?:f9fafb|F9FAFB|f8fafc|F8FAFC|f3f4f6|F1F5F9|fef2f2|FEF2F2|f8e9e9|ecf0fc|fcf9e9|e9f3e8)\])(?:\/[0-9]+)?/g;

  const found = new Set();
  for (const file of jsxFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const matches = content.match(baseLightBgPattern);
    if (matches) {
      for (const m of matches) found.add(m);
    }
  }

  assert.ok(found.has('bg-red-50/50'), 'CreateTicket selected priority bg-red-50/50 must be audited');

  const escapeForCssClass = (cls) =>
    cls.replace(/([:/\[\]#])/g, '\\$1');

  const missing = [];
  for (const cls of found) {
    const escaped = escapeForCssClass(cls);
    const expectedSelector = `html.dark .${escaped}`;
    if (!css.includes(expectedSelector)) {
      missing.push(cls);
    }
  }

  assert.deepEqual(missing, [], `Base light-mode backgrounds missing Dark Mode overrides: ${missing.join(', ')}`);
});

test('8. TicketProgressIndicator renders a neutral gray track with dynamic step-based #ed1c24 progress fill', () => {
  const src = readFile('src/components/tickets/TicketProgressIndicator.jsx');
  const css = readFile('src/index.css');

  assert.match(src, /max-sm:bg-gray-50\s+sm:bg-transparent/);
  assert.match(src, /edgeInsetPercent\s*=\s*stages\.length\s*>\s*0\s*\?\s*\(1\s*\/\s*\(2\s*\*\s*stages\.length\)\)\s*\*\s*100\s*:\s*0/);
  assert.match(src, /data-testid="lifecycle-progress-track"/);
  assert.match(src, /bg-gray-200\s+dark:bg-\[#2a3142\]/);
  assert.match(src, /data-testid="lifecycle-progress-fill"/);
  assert.match(src, /bg-\[#ed1c24\].*transition-\[width\]/);
  assert.match(src, /bg-\[#ffffff\]/, 'Active stage center dot must stay crisp white in Dark Mode');
  assert.match(src, /dark:ring-\[#ed1c24\]\/25/);
  assert.match(css, /html\.dark\s+\.sm\\:bg-transparent\s*\{\s*background-color:\s*transparent\s*!important;\s*\}/);
});

test('9. Custom slim rounded scrollbars use shared theme tokens across both Light Mode and Dark Mode', () => {
  const css = readFile('src/index.css');

  assert.match(css, /--scrollbar-track:\s*#f3f4f6;/);
  assert.match(css, /--scrollbar-thumb:\s*#cbd5e1;/);
  assert.match(css, /--scrollbar-thumb-hover:\s*#94a3b8;/);
  assert.match(css, /--scrollbar-track:\s*#0d1017;/);
  assert.match(css, /--scrollbar-thumb:\s*#2a3142;/);
  assert.match(css, /--scrollbar-thumb-hover:\s*#3b455e;/);
  assert.match(css, /\*::-webkit-scrollbar\s*\{[\s\S]*?width:\s*8px;[\s\S]*?height:\s*8px;/);
  assert.match(css, /\*::-webkit-scrollbar-thumb\s*\{[\s\S]*?background:\s*var\(--scrollbar-thumb\);[\s\S]*?border-radius:\s*4px;/);
  assert.match(css, /\*::-webkit-scrollbar-thumb:hover\s*\{\s*background:\s*var\(--scrollbar-thumb-hover\);\s*\}/);
  assert.doesNotMatch(css, /html\.dark\s+::-webkit-scrollbar/, 'Scrollbars must be shared across both themes, not Dark Mode only');
});

test('10. StatusBadge renders minimal semantic icon + neutral text indicators without pill backgrounds or borders', () => {
  const src = readFile('src/components/ui/StatusBadge.jsx');

  assert.doesNotMatch(src, /bg-(?:blue|amber|purple|orange|emerald|gray)-50\b/, 'Must not use colored pill backgrounds');
  assert.doesNotMatch(src, /border-(?:blue|amber|purple|orange|emerald|gray)-200\b/, 'Must not use pill borders');
  assert.match(src, /w-4\s+h-4\s+rounded-full/);
  assert.match(src, /text-gray-700\s+dark:text-gray-200/);
  assert.match(src, /icon:\s*Plus/);
  assert.match(src, /icon:\s*Clock/);
  assert.match(src, /icon:\s*Hourglass/);
  assert.match(src, /icon:\s*RotateCw/);
  assert.match(src, /icon:\s*Check/);
});

test('11. PriorityBadge renders solid rounded badges with crisp white text matching the reference design', () => {
  const src = readFile('src/components/ui/PriorityBadge.jsx');

  assert.match(src, /text-\[#ffffff\]/);
  assert.match(src, /bg-\[#f40e3d\]/);
  assert.match(src, /bg-\[#f47c20\]/);
  assert.match(src, /bg-\[#007fd0\]/);
  assert.match(src, /bg-\[#9ca3af\]/);
  assert.doesNotMatch(src, /rounded-full/, 'Priority badges must be solid rounded rectangles without dots');
});

test('12. Dark Mode divide-gray rules use Tailwind v4 :not(:last-child) selector so first row dividers match', () => {
  const css = readFile('src/index.css');

  assert.match(css, /html\.dark\s+\.divide-gray-100\s*>\s*:not\(:last-child\)/);
  assert.match(css, /html\.dark\s+\.divide-gray-200\s*>\s*:not\(:last-child\)/);
  assert.doesNotMatch(css, /html\.dark\s+\.divide-gray-100\s*>\s*:not\(\[hidden\]\)/);
});

test('13. Admin and Super Admin sidebars use the same Dark Mode-safe active nav styling as End User', () => {
  for (const rel of ['src/layouts/AdminSidebar.jsx', 'src/layouts/SuperAdminSidebar.jsx']) {
    const src = readFile(rel);
    assert.match(src, /bg-red-50 text-\[#ed1c24\] font-semibold border-l-4 border-\[#ed1c24\] pl-2/);
    assert.doesNotMatch(src, /bg-\[#FFF1F2\]/);
  }
});

test('14. Floating toasts use solid opaque Dark Mode surfaces and readable close button', () => {
  const css = readFile('src/index.css');
  assert.ok(css.includes('html.dark .bg-\\[\\#e9f3e8\\] {\n  background-color: #16261a !important;'));
  assert.ok(css.includes('html.dark .bg-\\[\\#f8e9e9\\],\nhtml.dark [data-toast-surface="brand"] {\n  background-color: #2a1719 !important;'));
  assert.ok(css.includes('html.dark .bg-\\[\\#fcf9e9\\] {\n  background-color: #282214 !important;'));
  assert.ok(css.includes('html.dark .bg-\\[\\#ecf0fc\\] {\n  background-color: #152033 !important;'));

  const toastSrc = readFile('src/context/ToastContext.jsx');
  assert.match(toastSrc, /data-toast-surface=/);
  assert.doesNotMatch(toastSrc, /text-black\s+hover:text-gray-700/, 'Toast close button must stay visible in Dark Mode');
});
