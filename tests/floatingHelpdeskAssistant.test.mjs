import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ASSISTANT_POSITION_STORAGE_KEY,
  LAUNCHER_MARGIN,
  LAUNCHER_SIZE,
  DRAG_THRESHOLD_PX,
  clampLauncherPosition,
  snapLauncherToEdge,
  loadLauncherPosition,
  saveLauncherPosition,
} from '../src/utils/assistantPosition.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function readFile(relPath) {
  const fullPath = path.join(rootDir, relPath);
  assert.ok(fs.existsSync(fullPath), `${relPath} must exist`);
  return fs.readFileSync(fullPath, 'utf8');
}

test('1. FloatingHelpdeskAssistant and AssistantProvider are mounted globally across all authorized roles', () => {
  const appSrc = readFile('src/App.jsx');
  assert.match(appSrc, /import\s+\{\s*AssistantProvider\s*\}\s+from\s+'\.\/context\/AssistantContext';/);
  assert.match(appSrc, /<AssistantProvider>/);
  assert.match(appSrc, /import\s+FloatingHelpdeskAssistant\s+from\s+'\.\/components\/assistant\/FloatingHelpdeskAssistant';/);
  assert.match(appSrc, /<FloatingHelpdeskAssistant\s*\/>/);
});

test('2. FloatingHelpdeskAssistant renders docked right-side workspace on desktop, overlay on tablet, full-screen on mobile', () => {
  const src = readFile('src/components/assistant/FloatingHelpdeskAssistant.jsx');

  // Floating launcher + tooltip + Linaheim red branding
  assert.match(src, /data-testid="floating-assistant-launcher"/);
  assert.match(src, /fixed\s+top-0\s+left-0/);
  assert.match(src, /onPointerDown=\{handleLauncherPointerDown\}/);
  assert.match(src, /onPointerMove=\{handleLauncherPointerMove\}/);
  assert.match(src, /onPointerUp=\{finishLauncherDrag\}/);
  assert.match(src, /onPointerCancel=\{finishLauncherDrag\}/);
  assert.match(src, /suppressClickRef/);
  assert.match(src, /touch-none/);
  assert.match(src, /select-none/);
  assert.match(src, /bg-\[#ed1c24\]/);
  assert.match(src, /role="tooltip"/);

  // Docked right-side panel with 380px desktop width, full height, slide-in transition & safe-area
  assert.match(src, /data-testid="floating-assistant-window"/);
  assert.match(src, /role="complementary"/);
  assert.match(src, /fixed\s+inset-y-0\s+right-0/);
  assert.match(src, /w-full\s+sm:w-\[380px\]/);
  assert.match(src, /h-\[100dvh\]/);
  assert.match(src, /xl:shadow-none/);
  assert.match(src, /translate-x-0/);
  assert.match(src, /translate-x-full/);
  assert.match(src, /safe-area-inset-bottom/);

  // Header controls: title, aligned h-16, minimize, close
  assert.match(src, /h-16/);
  assert.match(src, /IT Helpdesk Assistant/);
  assert.match(src, /data-testid="floating-assistant-minimize"/);
  assert.match(src, /data-testid="floating-assistant-close"/);

  // Composer: placeholder, Enter to send, Shift+Enter newline, duplicate submission guard
  assert.match(src, /placeholder="Ask me anything\.\.\."/);
  assert.match(src, /e\.key === 'Enter' && !e\.shiftKey/);
  assert.match(src, /isSendingRef/);
});

test('3. All 4 role layouts reserve 380px on desktop (xl:pr-[380px]) when the assistant is open', () => {
  const layouts = [
    'src/components/layout/EndUserLayout.jsx',
    'src/layouts/AdminLayout.jsx',
    'src/layouts/ITSupportLayout.jsx',
    'src/layouts/SuperAdminLayout.jsx',
  ];

  for (const rel of layouts) {
    const src = readFile(rel);
    assert.match(src, /useAssistant/, `${rel} must subscribe to AssistantContext`);
    assert.match(src, /xl:pr-\[380px\]/, `${rel} must shift main content beside the 380px docked assistant on desktop`);
  }

  const css = readFile('src/index.css');
  assert.match(css, /\.layout-transition-padding\s*\{[\s\S]*?padding-right\s+350ms/);
});

test('4. FloatingHelpdeskAssistant reuses genuine kbAssistantService without hardcoded KB answers', () => {
  const src = readFile('src/components/assistant/FloatingHelpdeskAssistant.jsx');

  assert.match(src, /fetchPublishedAssistantArticles/);
  assert.match(src, /askHelpdeskAssistant/);
  assert.match(src, /buildTicketDraftFromConversation/);
  assert.match(src, /loadUserConversations/);
  assert.match(src, /saveUserConversations/);

  // Auth gating: hidden on public auth routes and requires authentication
  assert.match(src, /PUBLIC_AUTH_ROUTES\s*=\s*\['\/login',\s*'\/forgot-password',\s*'\/set-new-password'\]/);
  assert.match(src, /isAuthenticated && activeUserId && !isAuthPage/);

  // Suggestions derived from genuinely published KB articles
  assert.match(src, /a\.status === 'published'/);
  assert.match(src, /data-testid="floating-assistant-suggestions"/);
});

test('5. AssistantIcon renders transparent navy+red headset-and-chat-bubble SVG consistently across the app', () => {
  const iconSrc = readFile('src/components/assistant/AssistantIcon.jsx');
  assert.match(iconSrc, /viewBox="0 0 64 64"/);
  assert.match(iconSrc, /fill="none"/);
  assert.match(iconSrc, /stroke="#ed1c24"/);
  assert.match(iconSrc, /fill="#ed1c24"/);
  assert.match(iconSrc, /dark:text-\[#cbd5e1\]/);

  const assistantSrc = readFile('src/components/assistant/FloatingHelpdeskAssistant.jsx');
  assert.match(assistantSrc, /import AssistantIcon from '\.\/AssistantIcon';/);
  assert.equal((assistantSrc.match(/<AssistantIcon/g) || []).length, 3, 'Must appear in header, message avatar, and launcher');

  const kbSrc = readFile('src/pages/end-user/KnowledgeBase.jsx');
  assert.match(kbSrc, /import AssistantIcon from '\.\.\/\.\.\/components\/assistant\/AssistantIcon';/);
  assert.match(kbSrc, /<AssistantIcon/);
});

test('6. FloatingHelpdeskAssistant auto-closes and hides on dedicated IT Helpdesk Assistant routes', () => {
  const src = readFile('src/components/assistant/FloatingHelpdeskAssistant.jsx');

  assert.match(src, /DEDICATED_ASSISTANT_ROUTES\s*=\s*\[/);
  assert.match(src, /'\/knowledge-base'/);
  assert.match(src, /'\/troubleshooting'/);
  assert.match(src, /'\/it-support\/knowledge-base'/);
  assert.match(src, /isAuthenticated && activeUserId && !isAuthPage && !isDedicatedAssistantPage/);
  assert.match(src, /if \(isDedicatedAssistantPage && isOpen\)\s*\{\s*closeAssistant\(\);\s*\}/);
});

test('7. assistantPosition clamps inside viewport, snaps to nearest edge, and safely persists coordinates', () => {
  assert.ok(DRAG_THRESHOLD_PX >= 4 && DRAG_THRESHOLD_PX <= 12);

  // Clamping out-of-bounds coordinates (all 4 edges)
  assert.deepEqual(clampLauncherPosition({ x: -100, y: -50 }, 1280, 720), {
    x: LAUNCHER_MARGIN,
    y: LAUNCHER_MARGIN,
  });
  assert.deepEqual(clampLauncherPosition({ x: 5000, y: 5000 }, 1280, 720), {
    x: 1280 - LAUNCHER_SIZE - LAUNCHER_MARGIN,
    y: 720 - LAUNCHER_SIZE - LAUNCHER_MARGIN,
  });

  // Edge snapping (left half snaps left, right half snaps right, keeps Y)
  assert.deepEqual(snapLauncherToEdge({ x: 200, y: 300 }, 1280, 720), {
    x: LAUNCHER_MARGIN,
    y: 300,
  });
  assert.deepEqual(snapLauncherToEdge({ x: 900, y: 300 }, 1280, 720), {
    x: 1280 - LAUNCHER_SIZE - LAUNCHER_MARGIN,
    y: 300,
  });

  // Save + restore + viewport resize clamping
  const mem = new Map();
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, v),
  };
  saveLauncherPosition({ x: 1216, y: 656 }, storage);
  assert.ok(mem.has(ASSISTANT_POSITION_STORAGE_KEY));
  // When viewport shrinks, loaded position is clamped inside smaller screen
  const restoredSmall = loadLauncherPosition(390, 844, storage);
  assert.equal(restoredSmall.x, 390 - LAUNCHER_SIZE - LAUNCHER_MARGIN);
  assert.equal(restoredSmall.y, 656);

  // Corrupt storage falls back safely to bottom-right default
  storage.setItem(ASSISTANT_POSITION_STORAGE_KEY, '{bad-json');
  const fallback = loadLauncherPosition(1280, 720, storage);
  assert.equal(fallback.x, 1280 - LAUNCHER_SIZE - 20);
  assert.equal(fallback.y, 720 - LAUNCHER_SIZE - 20);
});
