import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const projectRoot = path.resolve(import.meta.dirname, '..');

function readFile(relPath) {
  return fs.readFileSync(path.join(projectRoot, relPath), 'utf8');
}

test('TicketDetailDrawer links IT Support and Admin note attachments to message_id and handles partial failures', () => {
  const drawerSrc = readFile('src/components/tickets/TicketDetailDrawer.jsx');

  // IT Support passes messageId: savedMessageId to uploadTicketAttachment
  assert.match(drawerSrc, /uploadTicketAttachment\(ticket\.id,\s*profile\.id,\s*file,\s*\{\s*isInternal,\s*messageId:\s*savedMessageId/);

  // Admin / Super Admin uses exact schema column file_size_bytes (not file_size) and checks attInsertErr
  assert.match(drawerSrc, /file_size_bytes:\s*file\.size/);
  assert.ok(!drawerSrc.includes('file_size: file.size'), 'Must use file_size_bytes column');
  assert.match(drawerSrc, /if\s*\(attInsertErr\)/);

  // Safe partial-failure retry without duplicating the note
  assert.match(drawerSrc, /pendingRetryMessageId/);
  assert.match(drawerSrc, /Retry Upload/);

  // Ticket-level section excludes note attachments; NoteAttachmentsList renders under each note
  assert.match(drawerSrc, /ticketOnly=\{true\}/);
  assert.match(drawerSrc, /<NoteAttachmentsList attachments=\{attachmentsByMessageId\[msg\.id\] \|\| \[\]\} \/>/);
});

test('NoteAttachmentsList uses short-lived signed URLs for thumbnails, previews, and downloads', () => {
  const listSrc = readFile('src/components/tickets/NoteAttachmentsList.jsx');

  assert.match(listSrc, /getAuthorizedAttachmentPreviewUrl/);
  assert.match(listSrc, /downloadAttachment/);
  assert.ok(!listSrc.includes('getPublicUrl'), 'Private attachments must never use getPublicUrl');
  assert.match(listSrc, /Preview/);
  assert.match(listSrc, /Download/);
});

test('TicketAttachmentsSection supports ticketOnly filtering to avoid duplicating note attachments', () => {
  const secSrc = readFile('src/components/tickets/TicketAttachmentsSection.jsx');
  assert.match(secSrc, /ticketOnly = false/);
  assert.match(secSrc, /list\.filter\(\(item\) => !item\.message_id\)/);
});

test('Supabase RLS policies isolate internal work note attachments from End Users', () => {
  const rlsSrc = readFile('database/supabase/03_rls_security_policies.sql');
  assert.match(rlsSrc, /CREATE POLICY "attachments_select"/);
  assert.match(rlsSrc, /m\.is_internal = FALSE/);
});
