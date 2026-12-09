/**
 * Linaheim IT Helpdesk — Super Admin & Admin Ticket Visibility Tests
 *
 * Verifies:
 * 1. fetchAdminTickets() with no companyId (Super Admin) returns all tickets across companies
 *    without throwing ReferenceError (even when optional joins are null).
 * 2. fetchAdminTickets({ companyId }) (Admin) scopes tickets to the authorized company.
 * 3. fetchAdminTickets surfaces database errors cleanly rather than masking them.
 * 4. AdminTicketManagement distinguishes loadError from empty state and scopes only Admin by companyId.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { fetchAdminTickets } from '../src/services/admin/adminService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function createTicketsMockClient(rows = [], dbError = null) {
  return {
    from() {
      const builder = {
        select() { return builder; },
        order() { return builder; },
        eq() { return builder; },
        in() { return builder; },
        is() { return builder; },
        then(resolve) {
          if (dbError) return resolve({ data: null, error: dbError });
          return resolve({ data: rows, error: null });
        },
      };
      return builder;
    },
  };
}

test('1. Super Admin fetchAdminTickets returns all tickets across companies including null optional joins', async () => {
  const client = createTicketsMockClient([
    {
      id: 't-1',
      ticket_number: 'TKT-000001',
      subject: 'Password Change Request',
      status: 'Resolved',
      priority: 'Medium',
      departments: { id: 1, name: 'IT', company_id: 1 },
      requester: { id: 'u-1', company_id: 1 },
      assignee: null,
    },
    {
      id: 't-2',
      ticket_number: 'TKT-000009',
      subject: 'Test Attachment Verification Ticket',
      status: 'In Progress',
      priority: 'Low',
      departments: null,
      requester: null,
      assignee: null,
    },
    {
      id: 't-3',
      ticket_number: 'TKT-000010',
      subject: 'Branch Printer Offline',
      status: 'New',
      priority: 'High',
      departments: { id: 4, name: 'Sales', company_id: 2 },
      requester: { id: 'u-3', company_id: 2 },
      assignee: null,
    },
  ]);

  const { data, error } = await fetchAdminTickets({}, client);
  assert.equal(error, null);
  assert.equal(data.length, 3, 'Super Admin must see all 3 tickets across all companies');
});

test('2. Admin fetchAdminTickets with companyId filters to authorized company only', async () => {
  const client = createTicketsMockClient([
    {
      id: 't-1',
      ticket_number: 'TKT-000001',
      departments: { id: 1, name: 'IT', company_id: 1 },
      requester: { id: 'u-1', company_id: 1 },
    },
    {
      id: 't-3',
      ticket_number: 'TKT-000010',
      departments: { id: 4, name: 'Sales', company_id: 2 },
      requester: { id: 'u-3', company_id: 2 },
    },
  ]);

  const { data, error } = await fetchAdminTickets({ companyId: 2 }, client);
  assert.equal(error, null);
  assert.deepEqual(data.map((t) => t.id), ['t-3']);
});

test('3. fetchAdminTickets returns error object on DB failure', async () => {
  const client = createTicketsMockClient([], { message: 'permission denied for table tickets' });
  const { data, error } = await fetchAdminTickets({}, client);
  assert.deepEqual(data, []);
  assert.ok(error);
  assert.match(error.message, /permission denied/i);
});

test('4. AdminTicketManagement separates loadError from EmptyState and scopes only Admin', () => {
  const src = fs.readFileSync(
    path.join(ROOT, 'src', 'pages', 'admin', 'AdminTicketManagement.jsx'),
    'utf8'
  );
  assert.ok(src.includes("role === 'admin' ? (profile?.company_id || null) : null"));
  assert.ok(src.includes('loadError ? ('));
  assert.ok(src.includes('Unable to load tickets'));
});
