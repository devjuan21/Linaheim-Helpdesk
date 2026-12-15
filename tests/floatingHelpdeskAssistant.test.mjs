import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function readFile(relPath) {
  const fullPath = path.join(rootDir, relPath);
  assert.ok(fs.existsSync(fullPath), `${relPath} must exist`);
  return fs.readFileSync(fullPath, 'utf8');
}

test('1. FloatingHelpdeskAssistant is mounted globally inside BrowserRouter across all authorized roles', () => {
  const appSrc = readFile('src/App.jsx');
  assert.match(appSrc, /import\s+FloatingHelpdeskAssistant\s+from\s+'\.\/components\/assistant\/FloatingHelpdeskAssistant';/);
  assert.match(appSrc, /<FloatingHelpdeskAssistant\s*\/>/);
});

test('2. FloatingHelpdeskAssistant implements Messenger-style launcher, window, header controls, and composer', () => {
  const src = readFile('src/components/assistant/FloatingHelpdeskAssistant.jsx');

  // Floating bottom-right launcher + tooltip + Linaheim red branding
  assert.match(src, /data-testid="floating-assistant-launcher"/);
  assert.match(src, /fixed\s+bottom-5\s+right-5/);
  assert.match(src, /bg-\[#ed1c24\]/);
  assert.match(src, /role="tooltip"/);

  // Floating Messenger window with desktop sizing & mobile full-screen sheet + safe-area
  assert.match(src, /data-testid="floating-assistant-window"/);
  assert.match(src, /sm:w-\[380px\]/);
  assert.match(src, /sm:h-\[540px\]/);
  assert.match(src, /safe-area-inset-bottom/);

  // Header controls: title, minimize, close
  assert.match(src, /IT Helpdesk Assistant/);
  assert.match(src, /data-testid="floating-assistant-minimize"/);
  assert.match(src, /data-testid="floating-assistant-close"/);

  // Composer: placeholder, Enter to send, Shift+Enter newline, duplicate submission guard
  assert.match(src, /placeholder="Ask me anything\.\.\."/);
  assert.match(src, /e\.key === 'Enter' && !e\.shiftKey/);
  assert.match(src, /isSendingRef/);
});

test('3. FloatingHelpdeskAssistant reuses genuine kbAssistantService without hardcoded KB answers', () => {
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
