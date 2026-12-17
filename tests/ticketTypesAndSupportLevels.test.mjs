import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import {
  TICKET_TYPES,
  TICKET_TYPE_VALUES,
  SUPPORT_LEVELS,
  SUPPORT_LEVEL_VALUES,
} from '../src/data/categories.js';
import {
  validateTicketData,
  buildTicketPayload,
  normalizeDatabaseTicket,
} from '../src/services/ticketService.js';
import {
  escalateTicketToL2,
  claimL2Ticket,
  returnTicketToL1,
} from '../src/services/itSupportService.js';
import { computeReportsAnalytics } from '../src/services/admin/adminService.js';

const repoRoot = path.resolve(process.cwd());

test('categories.js exports Request/Incident/Event ticket types and L1/L2 support levels', () => {
  assert.deepEqual(TICKET_TYPE_VALUES, ['Request', 'Incident', 'Event']);
  assert.equal(TICKET_TYPES.length, 3);
  assert.deepEqual(SUPPORT_LEVEL_VALUES, ['L1', 'L2']);
  assert.equal(SUPPORT_LEVELS.length, 2);
});

test('Migration 36 SQL defines nullable ticket_type, support_level, L2 RLS queue, and escalation RPCs', () => {
  const sqlPath = path.join(repoRoot, 'database', 'supabase', '36_ticket_types_and_support_levels.sql');
  assert.equal(fs.existsSync(sqlPath), true, 'Migration 36 SQL file must exist');
  const sql = fs.readFileSync(sqlPath, 'utf8');

  assert.match(sql, /ADD COLUMN IF NOT EXISTS ticket_type VARCHAR\(20\)/i);
  assert.match(sql, /ticket_type IS NULL OR ticket_type IN \('Request', 'Incident', 'Event'\)/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS support_level/i);
  assert.match(sql, /support_level IN \('L1', 'L2'\)/i);
  assert.match(sql, /CREATE POLICY "tickets_select_l2_queue"/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.escalate_ticket_to_l2/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.claim_l2_ticket/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.return_ticket_to_l1/i);
  assert.match(sql, /trg_profiles_protect_support_level/i);
});

test('validateTicketData requires a valid ticketType (Request, Incident, Event)', () => {
  const missingType = validateTicketData({
    subject: 'Printer offline',
    category: 'Hardware',
    subcategory: 'Printer',
    priority: 'Medium',
    description: 'Floor 3 printer is offline.',
  });
  assert.equal(missingType.isValid, false);
  assert.ok(missingType.errors.ticketType);

  const invalidType = validateTicketData({
    ticketType: 'UnknownType',
    subject: 'Printer offline',
    category: 'Hardware',
    subcategory: 'Printer',
    priority: 'Medium',
    description: 'Floor 3 printer is offline.',
  });
  assert.equal(invalidType.isValid, false);
  assert.ok(invalidType.errors.ticketType);

  for (const validType of ['Request', 'Incident', 'Event']) {
    const res = validateTicketData({
      ticketType: validType,
      subject: 'Valid ticket',
      category: 'Software',
      subcategory: 'Application Error',
      priority: 'High',
      description: 'Valid ticket description.',
    });
    assert.equal(res.isValid, true, `${validType} should be valid`);
  }
});

test('buildTicketPayload and normalizeDatabaseTicket preserve ticket_type and support_level cleanly', () => {
  const payload = buildTicketPayload(
    {
      ticketType: 'Event',
      subject: 'Planned firewall cutover',
      category: 'Network',
      subcategory: 'Firewall',
      priority: 'Medium',
      description: 'Scheduled maintenance window this Friday.',
    },
    { id: 'user-1', fullName: 'Jane Doe', email: 'jane@linaheim.com' }
  );
  assert.equal(payload.ticketType, 'Event');

  const legacyNormalized = normalizeDatabaseTicket({
    id: 'uuid-legacy-1',
    ticket_number: 'TKT-000001',
    subject: 'Legacy ticket',
    status: 'Resolved',
    priority: 'Low',
    ticket_type: null,
    support_level: null,
    created_at: '2026-01-01T00:00:00Z',
  });
  assert.equal(legacyNormalized.ticketType, null);
  assert.equal(legacyNormalized.supportLevel, 'L1');

  const escalatedNormalized = normalizeDatabaseTicket({
    id: 'uuid-esc-1',
    ticket_number: 'TKT-000099',
    subject: 'Core switch issue',
    status: 'In Progress',
    priority: 'Critical',
    ticket_type: 'Incident',
    support_level: 'L2',
    escalation_reason: 'Requires L2 network engineer',
    escalation_count: 1,
    created_at: '2026-05-01T00:00:00Z',
  });
  assert.equal(escalatedNormalized.ticketType, 'Incident');
  assert.equal(escalatedNormalized.supportLevel, 'L2');
  assert.equal(escalatedNormalized.escalationReason, 'Requires L2 network engineer');
  assert.equal(escalatedNormalized.escalationCount, 1);
});

test('L1/L2 escalation, claim, and return RPC wrappers validate inputs and call Supabase RPCs', async () => {
  const calls = [];
  const mockClient = {
    async rpc(fnName, params) {
      calls.push({ fnName, params });
      return { data: { success: true, support_level: fnName === 'return_ticket_to_l1' ? 'L1' : 'L2' }, error: null };
    },
  };

  const sampleUuid = '11111111-1111-4111-8111-111111111111';
  const emptyReasonEsc = await escalateTicketToL2({ ticketId: sampleUuid, reason: '   ' }, mockClient);
  assert.equal(emptyReasonEsc.success, false);

  const okEsc = await escalateTicketToL2(
    { ticketId: sampleUuid, reason: 'Needs L2 database access', targetL2Id: 'tech-l2-1' },
    mockClient
  );
  assert.equal(okEsc.success, true);
  assert.equal(calls[0].fnName, 'escalate_ticket_to_l2');
  assert.deepEqual(calls[0].params, {
    p_ticket_id: sampleUuid,
    p_reason: 'Needs L2 database access',
    p_target_l2_id: 'tech-l2-1',
  });

  const okClaim = await claimL2Ticket(sampleUuid, mockClient);
  assert.equal(okClaim.success, true);
  assert.equal(calls[1].fnName, 'claim_l2_ticket');

  const emptyReturn = await returnTicketToL1({ ticketId: sampleUuid, reason: '' }, mockClient);
  assert.equal(emptyReturn.success, false);

  const okReturn = await returnTicketToL1(
    { ticketId: sampleUuid, reason: 'Standard L1 password unlock' },
    mockClient
  );
  assert.equal(okReturn.success, true);
  assert.equal(calls[2].fnName, 'return_ticket_to_l1');
});

test('computeReportsAnalytics computes ticketTypeDistribution and supportLevelDistribution accurately', () => {
  const sampleTickets = [
    { id: '1', status: 'New', priority: 'Medium', ticket_type: 'Request', support_level: 'L1', escalation_count: 0 },
    { id: '2', status: 'Resolved', priority: 'High', ticket_type: 'Incident', support_level: 'L1', escalation_count: 0 },
    { id: '3', status: 'Resolved', priority: 'Critical', ticket_type: 'Incident', support_level: 'L2', escalation_count: 1 },
    { id: '4', status: 'In Progress', priority: 'Low', ticket_type: 'Event', support_level: 'L2', escalation_count: 1 },
    { id: '5', status: 'Resolved', priority: 'Low', ticket_type: null, support_level: 'L1', escalation_count: 0 },
  ];

  const result = computeReportsAnalytics(sampleTickets, {
    technicians: [
      { id: 'tech-1', first_name: 'Ana', last_name: 'L1', support_level: 'L1' },
      { id: 'tech-2', first_name: 'Ben', last_name: 'L2', support_level: 'L2' },
    ],
  });

  const typeMap = Object.fromEntries(result.ticketTypeDistribution.items.map((i) => [i.key, i.count]));
  assert.equal(typeMap.Request, 1);
  assert.equal(typeMap.Incident, 2);
  assert.equal(typeMap.Event, 1);
  assert.equal(typeMap.Unclassified, 1);

  assert.equal(result.supportLevelDistribution.L1, 3);
  assert.equal(result.supportLevelDistribution.L2, 2);
  assert.equal(result.supportLevelDistribution.escalated, 2);
  assert.equal(result.supportLevelDistribution.resolvedByL1, 2);
  assert.equal(result.supportLevelDistribution.resolvedByL2, 1);
});
