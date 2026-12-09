import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { submitTicketResolution } from '../src/services/itSupportService.js';

const projectRoot = path.resolve(import.meta.dirname, '..');

function createMockResolutionClient({
  ticketStatus = 'In Progress',
  assignedTo = 'tech-1',
  failOnFileName = null,
} = {}) {
  const store = {
    tickets: [
      {
        id: 'tkt-1',
        ticket_number: 'TKT-000101',
        assigned_to: assignedTo,
        requester_id: 'user-1',
        status: ticketStatus,
        subject: 'VPN issue',
        description: 'Cannot connect to VPN',
        request_source: 'portal',
      },
    ],
    ticket_messages: [],
    ticket_attachments: [],
    ticket_activity: [],
    notifications: [],
    storageUploads: [],
  };

  let msgSeq = 1;
  let attSeq = 1;

  const client = {
    storage: {
      from: (bucket) => ({
        upload: async (storagePath, file) => {
          if (failOnFileName && file.name === failOnFileName) {
            return { error: { message: `Simulated upload failure for ${file.name}` } };
          }
          store.storageUploads.push({ bucket, storagePath, fileName: file.name });
          return { error: null };
        },
      }),
    },
    from: (table) => {
      const filters = {};
      const builder = {
        select: () => builder,
        eq: (col, val) => {
          filters[col] = val;
          return builder;
        },
        single: async () => {
          if (table === 'tickets') {
            const found = store.tickets.find((t) => t.id === filters.id);
            return { data: found || null, error: found ? null : { message: 'Not found' } };
          }
          return { data: null, error: null };
        },
        update: (updates) => ({
          eq: (col, val) => ({
            eq: async (col2, val2) => {
              const found = store.tickets.find((t) => t[col] === val && t[col2] === val2);
              if (!found) return { error: { message: 'Not authorized' } };
              Object.assign(found, updates);
              return { error: null };
            },
          }),
        }),
        insert: (row) => {
          if (table === 'ticket_messages') {
            const inserted = { id: `msg-${msgSeq++}`, ...row };
            store.ticket_messages.push(inserted);
            return {
              select: () => ({
                single: async () => ({ data: inserted, error: null }),
              }),
            };
          }
          if (table === 'ticket_attachments') {
            const inserted = { id: `att-${attSeq++}`, ...row };
            store.ticket_attachments.push(inserted);
            return {
              select: () => ({
                single: async () => ({ data: inserted, error: null }),
              }),
            };
          }
          store[table]?.push(row);
          return Promise.resolve({ data: row, error: null });
        },
      };
      return builder;
    },
  };

  return { client, store };
}

test('1. Resolution submission without attachments succeeds and returns resolutionMessage', async () => {
  const { client, store } = createMockResolutionClient();
  const res = await submitTicketResolution(
    'tkt-1',
    'tech-1',
    { resolutionSummary: 'Reset VPN profile and verified connection.' },
    client
  );

  assert.equal(res.success, true);
  assert.equal(store.tickets[0].status, 'Pending Resolution');
  assert.equal(store.ticket_messages.length, 1);
  assert.equal(store.ticket_messages[0].is_internal, false);
  assert.ok(res.resolutionMessage?.id);
  assert.equal(store.ticket_attachments.length, 0);
});

test('2. Resolution submission rejects invalid evidence files before changing ticket status', async () => {
  const { client, store } = createMockResolutionClient();
  const oversized = { name: 'huge.png', size: 12 * 1024 * 1024, type: 'image/png' };

  const res = await submitTicketResolution(
    'tkt-1',
    'tech-1',
    { resolutionSummary: 'Fixed', files: [oversized] },
    client
  );

  assert.equal(res.success, false);
  assert.equal(store.tickets[0].status, 'In Progress');
  assert.equal(store.ticket_messages.length, 0);
});

test('3. Resolution submission links multiple evidence files to specific resolution message_id and preserves history across reopen', async () => {
  const { client, store } = createMockResolutionClient();
  const img1 = { name: 'proof1.png', size: 1024, type: 'image/png' };
  const doc1 = { name: 'report.pdf', size: 2048, type: 'application/pdf' };

  const firstRes = await submitTicketResolution(
    'tkt-1',
    'tech-1',
    { resolutionSummary: 'Attempt 1 fix', files: [img1, doc1] },
    client
  );
  assert.equal(firstRes.success, true);
  assert.equal(store.ticket_attachments.length, 2);
  assert.equal(store.ticket_attachments[0].message_id, firstRes.resolutionMessage.id);
  assert.equal(store.ticket_attachments[1].message_id, firstRes.resolutionMessage.id);

  // Simulate End User rejection returning ticket to In Progress
  store.tickets[0].status = 'In Progress';

  const img2 = { name: 'proof2.png', size: 1500, type: 'image/png' };
  const secondRes = await submitTicketResolution(
    'tkt-1',
    'tech-1',
    { resolutionSummary: 'Attempt 2 fix', files: [img2] },
    client
  );
  assert.equal(secondRes.success, true);
  assert.notEqual(secondRes.resolutionMessage.id, firstRes.resolutionMessage.id);
  assert.equal(store.ticket_attachments.length, 3);
  assert.equal(store.ticket_attachments[2].message_id, secondRes.resolutionMessage.id);
});

test('4. Partial upload failure reports error and returns failedFiles + resolutionMessage for safe retry', async () => {
  const { client } = createMockResolutionClient({ failOnFileName: 'bad.png' });
  const good = { name: 'good.png', size: 1024, type: 'image/png' };
  const bad = { name: 'bad.png', size: 1024, type: 'image/png' };

  const res = await submitTicketResolution(
    'tkt-1',
    'tech-1',
    { resolutionSummary: 'Fixed with proof', files: [good, bad] },
    client
  );

  assert.equal(res.success, false);
  assert.equal(res.partialFailure, true);
  assert.ok(res.resolutionMessage?.id);
  assert.equal(res.failedFiles.length, 1);
  assert.equal(res.failedFiles[0].name, 'bad.png');
});

test('5. UI components wire up resolution evidence upload and display for End Users and IT Support', () => {
  const drawerSrc = fs.readFileSync(
    path.join(projectRoot, 'src/components/tickets/TicketDetailDrawer.jsx'),
    'utf8'
  );
  const workspaceSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/it-support/ITSupportTicketWorkspace.jsx'),
    'utf8'
  );
  const endUserSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/end-user/TicketDetails.jsx'),
    'utf8'
  );

  assert.match(drawerSrc, /Submit for Confirmation/);
  assert.match(drawerSrc, /Resolution Attachments \(Optional Evidence\)/);
  assert.match(drawerSrc, /latestResolutionAttachments/);

  assert.match(workspaceSrc, /Submit for Confirmation/);
  assert.match(workspaceSrc, /Resolution Attachments \(Optional Evidence\)/);
  assert.match(workspaceSrc, /files:\s*resolutionFiles/);

  assert.match(endUserSrc, /NoteAttachmentsList/);
  assert.match(endUserSrc, /ticketOnly=\{true\}/);
});
