import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  confirmTicketResolution,
  reopenTicket,
  fetchEndUserTicketById,
  normalizeDatabaseTicket,
} from '../src/services/ticketService.js';
import { submitTicketResolution } from '../src/services/itSupportService.js';

const rootDir = path.resolve('.');

function createLifecycleMockDb({ initialTickets = [] } = {}) {
  const store = {
    tickets: JSON.parse(JSON.stringify(initialTickets)),
    ticket_messages: [],
    ticket_activity: [],
    audit_logs: [],
    notifications: [],
  };
  let seq = 1;

  const client = {
    from(table) {
      let filters = [];
      let op = 'select';
      let payload = null;
      let isSingle = false;

      const applyFilters = (rows) =>
        rows.filter((row) => filters.every(([col, val]) => String(row[col]) === String(val)));

      const execute = async () => {
        if (op === 'insert') {
          const row = { id: `${table}-${seq++}`, created_at: new Date().toISOString(), ...payload };
          store[table].push(row);
          return { data: isSingle ? row : [row], error: null };
        }
        if (op === 'update') {
          const matched = applyFilters(store[table]);
          matched.forEach((r) => Object.assign(r, payload));
          return { data: isSingle ? matched[0] || null : matched, error: null };
        }

        const matched = applyFilters(store[table]).map((row) => {
          if (table === 'tickets') {
            return {
              ...row,
              ticket_messages: store.ticket_messages.filter((m) => m.ticket_id === row.id),
              ticket_activity: store.ticket_activity.filter((a) => a.ticket_id === row.id),
            };
          }
          return row;
        });

        return { data: isSingle ? matched[0] || null : matched, error: null };
      };

      const chain = {
        select() { return chain; },
        insert(data) { op = 'insert'; payload = data; return chain; },
        update(data) { op = 'update'; payload = data; return chain; },
        eq(col, val) { filters.push([col, val]); return chain; },
        maybeSingle() { isSingle = true; return execute(); },
        single() { isSingle = true; return execute(); },
        then(resolve, reject) { return execute().then(resolve, reject); },
      };
      return chain;
    },
    _store: store,
  };
  return client;
}

test('1. Full lifecycle: IT submits resolution -> End User rejects -> In Progress -> IT re-resolves -> End User confirms', async () => {
  const ticketUuid = '11111111-1111-4111-8111-111111111111';
  const db = createLifecycleMockDb({
    initialTickets: [
      {
        id: ticketUuid,
        ticket_number: 'TKT-000200',
        subject: 'VPN fails to connect',
        status: 'In Progress',
        requester_id: 'user-1',
        requester_name: 'Alice Requester',
        assigned_to: 'tech-1',
        assignee: { id: 'tech-1', first_name: 'Bob', last_name: 'Tech' },
      },
    ],
  });

  // 1. Technician submits resolution -> Pending Resolution
  const res1 = await submitTicketResolution(
    ticketUuid,
    'tech-1',
    {
      resolutionSummary: 'Reset VPN profile and cleared stale credentials.',
      technicianName: 'Bob Tech',
      requesterId: 'user-1',
      ticketNumber: 'TKT-000200',
    },
    db
  );
  assert.equal(res1.success, true);
  assert.equal(db._store.tickets[0].status, 'Pending Resolution');

  // Duplicate submission while Pending Resolution is blocked
  const dupRes = await submitTicketResolution(
    ticketUuid,
    'tech-1',
    { resolutionSummary: 'Duplicate attempt', technicianName: 'Bob Tech' },
    db
  );
  assert.equal(dupRes.success, false);

  // 2. End User fetches live ticket details -> sees resolution summary & technician
  const fetched = await fetchEndUserTicketById(ticketUuid, { callerId: 'user-1', client: db });
  assert.ok(fetched.data);
  const normalized = normalizeDatabaseTicket(fetched.data);
  assert.equal(normalized.status, 'Pending Resolution');
  assert.equal(normalized.resolutionSummary, 'Reset VPN profile and cleared stale credentials.');
  assert.equal(normalized.technicianName, 'Bob Tech');

  // Unauthorized user cannot fetch or reject
  const unauthFetch = await fetchEndUserTicketById(ticketUuid, { callerId: 'other-user', client: db });
  assert.equal(unauthFetch.data, null);

  await assert.rejects(
    () => reopenTicket(ticketUuid, 'Still broken', { callerId: 'other-user', callerRole: 'end_user' }, db),
    /Unauthorized/
  );

  // 3. End User rejects resolution with reason -> transitions to In Progress, preserves prior resolution summary
  const rej = await reopenTicket(
    ticketUuid,
    'Still getting error 720 after reboot.',
    { callerId: 'user-1', callerRole: 'end_user', actorName: 'Alice Requester' },
    db
  );
  assert.equal(rej.success, true);
  assert.equal(db._store.tickets[0].status, 'In Progress');
  assert.ok(db._store.ticket_messages.some((m) => m.body.includes('Reset VPN profile')));
  assert.ok(db._store.ticket_messages.some((m) => m.body.includes('Still getting error 720')));
  assert.ok(db._store.audit_logs.some((a) => a.action === 'ticket_reopened'));

  // 4. Technician resumes work and submits second resolution -> Pending Resolution again
  const res2 = await submitTicketResolution(
    ticketUuid,
    'tech-1',
    {
      resolutionSummary: 'Reinstalled TAP-Windows virtual adapter and verified tunnel.',
      technicianName: 'Bob Tech',
      requesterId: 'user-1',
      ticketNumber: 'TKT-000200',
    },
    db
  );
  assert.equal(res2.success, true);
  assert.equal(db._store.tickets[0].status, 'Pending Resolution');

  // 5. End User confirms resolution -> finalized
  const confirmed = await confirmTicketResolution(
    ticketUuid,
    { callerId: 'user-1', callerRole: 'end_user' },
    db
  );
  assert.equal(confirmed.success, true);
  assert.equal(db._store.tickets[0].status, 'Resolved');
  assert.ok(db._store.tickets[0].confirmed_at);
});

test('2. End User TicketDetails displays Resolution Pending Your Confirmation with both action buttons', () => {
  const src = fs.readFileSync(path.join(rootDir, 'src/pages/end-user/TicketDetails.jsx'), 'utf8');
  assert.ok(src.includes('Resolution Pending Your Confirmation'));
  assert.ok(src.includes('Confirm Resolution'));
  assert.ok(src.includes('Reject Resolution / Reopen Ticket'));
  assert.ok(src.includes('fetchEndUserTicketById'));
});
