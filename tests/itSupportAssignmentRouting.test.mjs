/**
 * Linaheim IT Helpdesk — IT Support Assignment Routing Tests
 *
 * Verifies:
 * 1. Assigning a New ticket keeps status === 'New' and sets assigned_to without auto-setting 'In Progress'.
 * 2. Reassigning a ticket preserves its current status.
 * 3. fetchTechnicianMetrics counts New assignments in newAssignments and only 'In Progress' in inProgress.
 * 4. fetchTechnicianTickets routes status='New' to My Assignments (New) and status='In Progress' only after Start Working.
 * 5. updateAssignedTicketStatus enforces technician ownership before transitioning 'New' -> 'In Progress'.
 * 6. AdminTicketManagement optimistic assign handler does not force status='In Progress'.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  fetchTechnicianMetrics,
  fetchTechnicianTickets,
  updateAssignedTicketStatus,
} from '../src/services/itSupportService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function createInMemoryTicketClient(initialTickets = []) {
  const db = {
    tickets: initialTickets.map((t) => ({ ...t })),
    ticket_activity: [],
    notifications: [],
  };

  function makeBuilder(tableName) {
    const state = {
      filters: [],
      singleRow: false,
      action: 'select',
      payload: null,
    };

    const builder = {
      select() {
        return builder;
      },
      eq(col, val) {
        state.filters.push((row) => row[col] === val);
        return builder;
      },
      order() {
        return builder;
      },
      single() {
        state.singleRow = true;
        return builder;
      },
      update(payload) {
        state.action = 'update';
        state.payload = payload;
        return builder;
      },
      insert(payload) {
        state.action = 'insert';
        state.payload = Array.isArray(payload) ? payload : [payload];
        return builder;
      },
      then(resolve) {
        const rows = db[tableName] || [];
        const matched = rows.filter((r) => state.filters.every((fn) => fn(r)));

        if (state.action === 'update') {
          matched.forEach((r) => Object.assign(r, state.payload));
          return resolve({ data: matched.map((r) => ({ ...r })), error: null });
        }

        if (state.action === 'insert') {
          db[tableName].push(...state.payload.map((p) => ({ ...p })));
          return resolve({ data: state.payload, error: null });
        }

        if (state.singleRow) {
          return resolve({
            data: matched[0] ? { ...matched[0] } : null,
            error: matched[0] ? null : { message: 'Not found' },
          });
        }

        return resolve({ data: matched.map((r) => ({ ...r })), error: null });
      },
    };

    return builder;
  }

  return {
    db,
    from(tableName) {
      return makeBuilder(tableName);
    },
  };
}

test('adminService.assignTicket preserves ticket status and does not auto-set In Progress', () => {
  const adminServiceSrc = fs.readFileSync(
    path.join(ROOT, 'src', 'services', 'admin', 'adminService.js'),
    'utf8'
  );
  const fnStart = adminServiceSrc.indexOf('export async function assignTicket(');
  const fnEnd = adminServiceSrc.indexOf('export async function updateTicketPriority(');
  assert.ok(fnStart !== -1 && fnEnd > fnStart, 'assignTicket function should exist');

  const assignTicketBody = adminServiceSrc.slice(fnStart, fnEnd);
  assert.ok(
    assignTicketBody.includes('assigned_to: technicianId || null'),
    'assignTicket should update assigned_to'
  );
  assert.ok(
    !assignTicketBody.includes("'In Progress'"),
    'assignTicket must NOT set status to In Progress on assignment'
  );
});

test('AdminTicketManagement quick assign preserves existing ticket status', () => {
  const mgmtSrc = fs.readFileSync(
    path.join(ROOT, 'src', 'pages', 'admin', 'AdminTicketManagement.jsx'),
    'utf8'
  );
  const fnStart = mgmtSrc.indexOf('const handleQuickAssign = async () =>');
  const fnEnd = mgmtSrc.indexOf('const handleOpenResetModal = async () =>');
  assert.ok(fnStart !== -1 && fnEnd > fnStart, 'handleQuickAssign should exist');

  const quickAssignBody = mgmtSrc.slice(fnStart, fnEnd);
  assert.ok(
    !quickAssignBody.includes("'In Progress'"),
    'handleQuickAssign must NOT optimistically overwrite status to In Progress'
  );
});

test('Assigned New ticket appears in My Assignments (New) and not in In Progress until Start Working', async () => {
  const client = createInMemoryTicketClient([
    {
      id: 't-1',
      ticket_number: 'TKT-000101',
      subject: 'Laptop cannot connect to VPN',
      status: 'New',
      priority: 'High',
      assigned_to: 'tech-1',
      requester_id: 'user-1',
      updated_at: '2026-12-02T10:00:00.000Z',
    },
    {
      id: 't-2',
      ticket_number: 'TKT-000102',
      subject: 'Reopened printer issue',
      status: 'Reopened',
      priority: 'Medium',
      assigned_to: 'tech-1',
      requester_id: 'user-2',
      updated_at: '2026-12-02T09:00:00.000Z',
    },
    {
      id: 't-3',
      ticket_number: 'TKT-000103',
      subject: 'Unassigned ticket',
      status: 'New',
      priority: 'Low',
      assigned_to: null,
      requester_id: 'user-3',
      updated_at: '2026-12-02T08:00:00.000Z',
    },
  ]);

  // Before Start Working: t-1 is New, t-2 is Reopened, 0 In Progress
  const beforeMetrics = await fetchTechnicianMetrics('tech-1', client);
  assert.equal(beforeMetrics.assigned, 2);
  assert.equal(beforeMetrics.newAssignments, 1);
  assert.equal(beforeMetrics.reopened, 1);
  assert.equal(beforeMetrics.inProgress, 0, 'In Progress must strictly count status === In Progress');

  const { tickets: allAssigned } = await fetchTechnicianTickets('tech-1', { status: 'All' }, client);
  assert.deepEqual(
    allAssigned.map((t) => t.id),
    ['t-1', 't-2'],
    'My Assignments should list assigned tickets and exclude unassigned t-3'
  );

  const { tickets: inProgressBefore } = await fetchTechnicianTickets(
    'tech-1',
    { status: 'In Progress' },
    client
  );
  assert.equal(inProgressBefore.length, 0, 'In Progress queue must be empty before Start Working');

  // Unauthorized technician cannot Start Working on t-1
  const wrongTechResult = await updateAssignedTicketStatus('t-1', 'tech-2', 'In Progress', '', client);
  assert.equal(wrongTechResult.success, false);
  assert.equal(client.db.tickets[0].status, 'New');

  // Assigned technician clicks Start Working -> transitions New -> In Progress
  const startResult = await updateAssignedTicketStatus('t-1', 'tech-1', 'In Progress', '', client);
  assert.equal(startResult.success, true);
  assert.equal(client.db.tickets[0].status, 'In Progress');

  const afterMetrics = await fetchTechnicianMetrics('tech-1', client);
  assert.equal(afterMetrics.newAssignments, 0);
  assert.equal(afterMetrics.inProgress, 1);

  const { tickets: inProgressAfter } = await fetchTechnicianTickets(
    'tech-1',
    { status: 'In Progress' },
    client
  );
  assert.deepEqual(
    inProgressAfter.map((t) => t.id),
    ['t-1'],
    'In Progress queue should contain t-1 after Start Working'
  );
});
