import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fetchTicketFullAuditTrail } from '../src/services/admin/auditLogService.js';

const projectRoot = path.resolve(import.meta.dirname, '..');

function createAuditTrailMockClient() {
  const tables = {
    audit_logs: [],
    ticket_activity: [],
    ticket_messages: [
      {
        id: 'msg-public',
        ticket_id: 'tkt-1',
        author_id: 'tech-1',
        author_name: 'Jack Jack',
        author_role: 'it_support',
        body: 'Resolution Summary: Fixed',
        is_internal: false,
        created_at: '2026-12-04T10:15:00Z',
      },
      {
        id: 'msg-internal',
        ticket_id: 'tkt-1',
        author_id: 'tech-1',
        author_name: 'Jack Jack',
        author_role: 'it_support',
        body: 'Internal root cause note',
        is_internal: true,
        created_at: '2026-12-04T10:20:00Z',
      },
    ],
    ticket_attachments: [
      {
        id: 'att-public',
        ticket_id: 'tkt-1',
        message_id: 'msg-public',
        uploaded_by: 'tech-1',
        file_name: 'resolution.png',
        file_size_bytes: 26000,
        mime_type: 'image/png',
        storage_path: 'tickets/tkt-1/1700000000-resolution.png',
        created_at: '2026-12-04T10:15:01Z',
      },
      {
        id: 'att-internal',
        ticket_id: 'tkt-1',
        message_id: 'msg-internal',
        uploaded_by: 'tech-1',
        file_name: 'internal-secret.png',
        file_size_bytes: 14000,
        mime_type: 'image/png',
        storage_path: 'tickets/tkt-1/1700000001-internal-secret.png',
        created_at: '2026-12-04T10:20:43Z',
      },
    ],
    profiles: [
      {
        id: 'tech-1',
        first_name: 'Jack',
        last_name: 'Jack',
        email: 'jack@example.com',
        role: 'it_support',
      },
    ],
  };

  return {
    from: (table) => {
      const builder = {
        select: () => builder,
        eq: () => builder,
        in: () => Promise.resolve({ data: tables[table] || [], error: null }),
        order: () => Promise.resolve({ data: tables[table] || [], error: null }),
      };
      return builder;
    },
  };
}

test('1. fetchTicketFullAuditTrail includes storage_path & attachment metadata for authorized admins', async () => {
  const client = createAuditTrailMockClient();
  const res = await fetchTicketFullAuditTrail('tkt-1', 'super_admin', client);

  const attachmentEvents = res.timeline.filter((ev) => ev.categoryType === 'attachment');
  assert.equal(attachmentEvents.length, 2);
  assert.equal(
    attachmentEvents[0].attachment.storage_path,
    'tickets/tkt-1/1700000001-internal-secret.png'
  );
  assert.equal(
    attachmentEvents[1].attachment.storage_path,
    'tickets/tkt-1/1700000000-resolution.png'
  );
});

test('2. fetchTicketFullAuditTrail hides internal note attachments from end_user', async () => {
  const client = createAuditTrailMockClient();
  const res = await fetchTicketFullAuditTrail('tkt-1', 'end_user', client);

  const attachmentEvents = res.timeline.filter((ev) => ev.categoryType === 'attachment');
  assert.equal(attachmentEvents.length, 1);
  assert.equal(attachmentEvents[0].attachment.file_name, 'resolution.png');
});

test('3. AuditDetailDrawer and NoteAttachmentsList render compact preview, zoom, error, and download controls', () => {
  const drawerSrc = fs.readFileSync(
    path.join(projectRoot, 'src/components/audit/AuditDetailDrawer.jsx'),
    'utf8'
  );
  const listSrc = fs.readFileSync(
    path.join(projectRoot, 'src/components/tickets/NoteAttachmentsList.jsx'),
    'utf8'
  );

  assert.match(drawerSrc, /ev\.categoryType === 'attachment' && ev\.attachment\?\.storage_path/);
  assert.match(drawerSrc, /<NoteAttachmentsList attachments=\{\[ev\.attachment\]\} compact=\{true\} \/>/);

  assert.match(listSrc, /ZoomIn/);
  assert.match(listSrc, /ZoomOut/);
  assert.match(listSrc, /Preview unavailable/);
  assert.match(listSrc, /Download to view/);
  assert.ok(!listSrc.includes('getPublicUrl'), 'Never use public URLs for private bucket files');
});
