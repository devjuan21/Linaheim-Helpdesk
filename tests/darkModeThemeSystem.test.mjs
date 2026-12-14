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

test('3. ThemeContext implements expanding Light->Dark and shrinking Dark->Light circular wipe with zero fade and zero mid-animation re-renders', () => {
  const src = readFile('src/context/ThemeContext.jsx');

  assert.match(src, /document\.startViewTransition/);
  assert.match(src, /::view-transition-new\(root\)/);
  assert.match(src, /::view-transition-old\(root\)/);
  assert.match(src, /circle\(0px at \$\{x\}px \$\{y\}px\)/);
  assert.match(src, /circle\(\$\{endRadius\}px at \$\{x\}px \$\{y\}px\)/);
  assert.doesNotMatch(src, /flushSync/, 'Must not block snapshot capture with synchronous React flushSync');
  assert.doesNotMatch(src, /animate\(\s*\{[^}]*opacity/i, 'Must never animate opacity during theme circular wipe');
  assert.match(src, /prefers-reduced-motion:\s*reduce/);
  assert.match(src, /isTransitioningRef/);
  assert.match(src, /activeAnimationRef/);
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

test('5. index.css disables UA fade/CSS transitions, sets opposite expand/shrink z-index stacking, and preserves charcoal palette', () => {
  const css = readFile('src/index.css');

  assert.match(css, /@custom-variant\s+dark\s+\(&:where\(\.dark,\s*\.dark \*\)\);/);
  assert.match(css, /html\[data-theme-transition\]\s*\*[\s\S]*?transition:\s*none\s*!important;/);
  assert.match(css, /::view-transition-group\(root\)\s*\{\s*animation:\s*none\s*!important;\s*\}/);
  assert.match(css, /::view-transition-old\(root\),\s*::view-transition-new\(root\)\s*\{[\s\S]*?animation:\s*none\s*!important;[\s\S]*?mix-blend-mode:\s*normal\s*!important;[\s\S]*?opacity:\s*1\s*!important;/);
  assert.match(css, /html\[data-theme-transition="dark"\]::view-transition-old\(root\)\s*\{\s*z-index:\s*1;\s*\}/);
  assert.match(css, /html\[data-theme-transition="dark"\]::view-transition-new\(root\)\s*\{\s*z-index:\s*9999;\s*\}/);
  assert.match(css, /html\[data-theme-transition="light"\]::view-transition-old\(root\)\s*\{\s*z-index:\s*9999;\s*\}/);
  assert.match(css, /html\[data-theme-transition="light"\]::view-transition-new\(root\)\s*\{\s*z-index:\s*1;\s*\}/);
  assert.match(css, /background-color:\s*#0d1017/);
  assert.match(css, /background-color:\s*#151922/);
  assert.match(css, /html\.dark\s+svg\s+text\.fill-gray-900/);
  assert.doesNotMatch(css, /html\.dark\s+img\s*\{[^}]*filter:/i, 'Must never apply dark filters to images/logos');
});
