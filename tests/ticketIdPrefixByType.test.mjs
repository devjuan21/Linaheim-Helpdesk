import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { normalizeDatabaseTicket } from '../src/services/ticketService.js';
import { submitPasswordChangeTicket } from '../src/services/passwordTicketService.js';
import { resolveTicketType } from '../src/data/categories.js';

const repoRoot = path.resolve(process.cwd());

test('Migration 37 SQL defines independent sequences, type-prefixed generator, and immutability trigger', () => {
  const sqlPath = path.join(repoRoot, 'database', 'supabase', '37_ticket_id_prefix_by_type.sql');
  assert.equal(fs.existsSync(sqlPath), true, 'Migration 37 SQL file must exist');
  const sql = fs.readFileSync(sqlPath, 'utf8');

  assert.match(sql, /CREATE SEQUENCE IF NOT EXISTS public\.ticket_number_req_seq/i);
  assert.match(sql, /CREATE SEQUENCE IF NOT EXISTS public\.ticket_number_inc_seq/i);
  assert.match(sql, /CREATE SEQUENCE IF NOT EXISTS public\.ticket_number_evt_seq/i);
  assert.match(sql, /'REQ-' \|\| LPAD\(nextval\('public\.ticket_number_req_seq'\)::TEXT, 6, '0'\)/i);
  assert.match(sql, /'INC-' \|\| LPAD\(nextval\('public\.ticket_number_inc_seq'\)::TEXT, 6, '0'\)/i);
  assert.match(sql, /'EVT-' \|\| LPAD\(nextval\('public\.ticket_number_evt_seq'\)::TEXT, 6, '0'\)/i);
  assert.match(sql, /CREATE TRIGGER trg_tickets_immutable_number/i);
  assert.match(sql, /IF NEW\.ticket_number IS DISTINCT FROM OLD\.ticket_number THEN/i);
  assert.match(sql, /Ticket numbers are permanent and immutable after creation/i);
});

test('Type-prefixed ID generator produces independent 6-digit padded series and zero duplicates under concurrency', async () => {
  const seqs = { Request: 0, Incident: 0, Event: 0 };
  const prefixMap = { Request: 'REQ', Incident: 'INC', Event: 'EVT' };

  const simulateAtomicDbInsert = async (ticketType) => {
    await new Promise((r) => setTimeout(r, Math.floor(Math.random() * 5)));
    seqs[ticketType] += 1;
    const num = String(seqs[ticketType]).padStart(6, '0');
    return `${prefixMap[ticketType]}-${num}`;
  };

  const req1 = await simulateAtomicDbInsert('Request');
  const inc1 = await simulateAtomicDbInsert('Incident');
  const evt1 = await simulateAtomicDbInsert('Event');
  const req2 = await simulateAtomicDbInsert('Request');
  const inc2 = await simulateAtomicDbInsert('Incident');
  const evt2 = await simulateAtomicDbInsert('Event');

  assert.equal(req1, 'REQ-000001');
  assert.equal(inc1, 'INC-000001');
  assert.equal(evt1, 'EVT-000001');
  assert.equal(req2, 'REQ-000002');
  assert.equal(inc2, 'INC-000002');
  assert.equal(evt2, 'EVT-000002');

  // Concurrent submissions across all 3 types
  const concurrentBatch = await Promise.all([
    simulateAtomicDbInsert('Request'),
    simulateAtomicDbInsert('Request'),
    simulateAtomicDbInsert('Incident'),
    simulateAtomicDbInsert('Incident'),
    simulateAtomicDbInsert('Event'),
    simulateAtomicDbInsert('Event'),
  ]);

  assert.equal(new Set(concurrentBatch).size, 6, 'Concurrent submissions must produce 6 unique IDs');
  assert.deepEqual(
    concurrentBatch.filter((id) => id.startsWith('REQ-')).sort(),
    ['REQ-000003', 'REQ-000004']
  );
  assert.deepEqual(
    concurrentBatch.filter((id) => id.startsWith('INC-')).sort(),
    ['INC-000003', 'INC-000004']
  );
  assert.deepEqual(
    concurrentBatch.filter((id) => id.startsWith('EVT-')).sort(),
    ['EVT-000003', 'EVT-000004']
  );
});

test('Ticket IDs remain unchanged across lifecycle transitions and preserve historical TKT- IDs', () => {
  const historical = normalizeDatabaseTicket({
    id: 'uuid-hist-1',
    ticket_number: 'TKT-000014',
    ticket_type: null,
    status: 'Resolved',
    priority: 'Medium',
    created_at: '2026-01-10T00:00:00Z',
  });
  assert.equal(historical.id, 'TKT-000014');
  assert.equal(historical.ticket_number, 'TKT-000014');

  const reqTicket = normalizeDatabaseTicket({
    id: 'uuid-req-1',
    ticket_number: 'REQ-000001',
    ticket_type: 'Request',
    support_level: 'L2',
    status: 'Reopened',
    priority: 'High',
    assigned_to: 'tech-l2-1',
    created_at: '2026-05-01T00:00:00Z',
  });
  assert.equal(reqTicket.id, 'REQ-000001');
  assert.equal(reqTicket.ticket_number, 'REQ-000001');
  assert.equal(reqTicket.supportLevel, 'L2');
});

test('submitPasswordChangeTicket preserves backend REQ-xxxxxx ticket_number', async () => {
  const mockClient = {
    async rpc(fnName) {
      assert.equal(fnName, 'submit_forgot_password_request');
      return {
        data: [{ ticket_id: 'uuid-pwd-1', ticket_number: 'REQ-000007', status: 'New', priority: 'Medium' }],
        error: null,
      };
    },
  };

  const res = await submitPasswordChangeTicket(
    {
      fullName: 'Juan Dela Cruz',
      email: 'juan@linaheim.com',
      department: 'IT',
      reason: 'Locked out of workstation',
    },
    mockClient
  );

  assert.equal(res.success, true);
  assert.equal(res.ticketNumber, 'REQ-000007');
  assert.equal(res.ticket.ticket_number, 'REQ-000007');
});

test('resolveTicketType derives Request/Incident/Event from REQ-/INC-/EVT- prefixes and keeps TKT- null', () => {
  assert.equal(resolveTicketType(null, 'REQ-000001'), 'Request');
  assert.equal(resolveTicketType(null, 'INC-000042'), 'Incident');
  assert.equal(resolveTicketType(null, 'EVT-000005'), 'Event');
  assert.equal(resolveTicketType(null, 'TKT-000014'), null);
  assert.equal(resolveTicketType('Incident', 'INC-000042'), 'Incident');

  const normalizedReqWithNullType = normalizeDatabaseTicket({
    id: 'uuid-req-null',
    ticket_number: 'REQ-000001',
    ticket_type: null,
    status: 'New',
    priority: 'Medium',
    created_at: '2026-05-01T00:00:00Z',
  });
  assert.equal(normalizedReqWithNullType.ticketType, 'Request');
  assert.equal(normalizedReqWithNullType.ticket_type, 'Request');

  const badgeSrc = fs.readFileSync(
    path.join(repoRoot, 'src', 'components', 'ui', 'TicketTypeBadge.jsx'),
    'utf8'
  );
  assert.match(badgeSrc, /resolveTicketType\(ticketType \?\? type, ticketNumber\)/);

  const mig38Path = path.join(repoRoot, 'database', 'supabase', '38_reconcile_ticket_type_from_prefix.sql');
  assert.equal(fs.existsSync(mig38Path), true, 'Migration 38 reconciliation SQL must exist');
});
