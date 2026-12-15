import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

test('Global Typography & Design System: Inter font and enterprise radii are configured', () => {
  const indexHtml = fs.readFileSync(path.join(projectRoot, 'index.html'), 'utf8');
  const indexCss = fs.readFileSync(path.join(projectRoot, 'src/index.css'), 'utf8');

  assert.match(indexHtml, /fonts\.googleapis\.com\/css2\?family=Inter:wght@400;500;600;700&display=swap/);
  assert.match(indexCss, /--font-sans:\s*'Inter'/);
  assert.match(indexCss, /font-family:\s*'Inter'/);
  assert.match(indexCss, /--radius-panel:\s*8px/);
  assert.match(indexCss, /--radius-control:\s*6px/);
  assert.match(indexCss, /button,\s*input,\s*select,\s*textarea\s*\{\s*font-family:\s*inherit;/);

  const buttonSrc = fs.readFileSync(path.join(projectRoot, 'src/components/ui/Button.jsx'), 'utf8');
  assert.match(buttonSrc, /rounded-\[6px\]/);

  const cardSrc = fs.readFileSync(path.join(projectRoot, 'src/components/ui/Card.jsx'), 'utf8');
  assert.match(cardSrc, /rounded-\[8px\]/);

  const statusBadgeSrc = fs.readFileSync(path.join(projectRoot, 'src/components/ui/StatusBadge.jsx'), 'utf8');
  assert.match(statusBadgeSrc, /rounded-full/);
  assert.match(statusBadgeSrc, /w-1\.5 h-1\.5/);
});
