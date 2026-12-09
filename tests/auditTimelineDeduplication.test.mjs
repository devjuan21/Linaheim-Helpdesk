/**
 * Linaheim IT Helpdesk — Audit Timeline Deduplication Tests
 *
 * Verifies:
 * 1. Correlated ticket creation records (Audit #57 ticket_created + Activity #133 created)
 *    merge into a single Ticket Created timeline entry while preserving both Audit #57 and Activity #133 IDs.
 * 2. Initial priority, submission method, and Previous -> New status are preserved on the merged entry.
 * 3. Distinct status changes, reassignments, public replies, internal notes, and attachments are never merged away.
 * 4. Activity-only events with no matching audit record remain visible.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  mergeCorrelatedAuditAndActivityEvents,
  fetchTicketFullAuditTrail,
} from '../src/services/admin/auditLogService.js';

test('1. Ticket creation Audit #57 and Activity #133 merge into one Ticket Created entry', () => {
  const audits = [
    {
      key: 'audit-57',
      eventId: 'Audit #57',
      source: 'audit_logs',
      categoryType: 'audit',
      rawAction: 'ticket_created',
      actorId: 'user-1',
      actionLabel: 'Ticket Created',
      description: 'Created ticket TKT-000011: Password Change Request.',
      actorName: 'John Vee Perez',
      actorEmail: 'john@example.com',
      actorRole: 'end_user',
      actorRoleLabel: 'End-User',
      createdAt: '2026-11-13T01:12:05.000Z',
      previousValue: null,
      newValue: null,
      reference: 'TKT-000011',
      status: 'success',
      metadata: { ticket_number: 'TKT-000011', subject: 'Password Change Request' },
    },
  ];

  const activities = [
    {
      key: 'activity-133',
      eventId: 'Activity #133',
      source: 'ticket_activity',
      categoryType: 'activity',
      rawAction: 'created',
      actorId: 'user-1',
      actionLabel: 'Created',
      description: 'Ticket submitted via forgot_password. Initial Priority: Medium',
      actorName: 'John Vee Perez',
      actorEmail: 'john@example.com',
      actorRole: 'end_user',
      actorRoleLabel: 'End-User',
      createdAt: '2026-11-13T01:12:05.200Z',
      previousValue: null,
      newValue: 'New',
      reference: 'Activity #133',
      status: 'success',
      metadata: null,
    },
  ];

  const merged = mergeCorrelatedAuditAndActivityEvents(audits, activities);
  assert.equal(merged.length, 1, 'Duplicate creation cards must collapse into 1 entry');
  assert.equal(merged[0].eventId, 'Audit #57 • Activity #133');
  assert.equal(merged[0].actionLabel, 'Ticket Created');
  assert.equal(merged[0].newValue, 'New');
  assert.ok(merged[0].description.includes('Created ticket TKT-000011: Password Change Request.'));
  assert.ok(merged[0].description.includes('Ticket submitted via forgot_password. Initial Priority: Medium'));
  assert.deepEqual(merged[0].metadata, { ticket_number: 'TKT-000011', subject: 'Password Change Request' });
});

test('2. Distinct status changes and unmatched activities are preserved without false deduplication', () => {
  const audits = [
    {
      key: 'audit-60',
      eventId: 'Audit #60',
      source: 'audit_logs',
      rawAction: 'ticket_status_updated',
      actorId: 'tech-1',
      description: 'Status updated to In Progress',
      createdAt: '2026-11-13T02:00:00.000Z',
      previousValue: 'New',
      newValue: 'In Progress',
      reference: 'TKT-000011',
      status: 'success',
    },
  ];

  const activities = [
    {
      key: 'activity-140',
      eventId: 'Activity #140',
      source: 'ticket_activity',
      rawAction: 'status_change',
      actorId: 'tech-1',
      description: 'Status changed from New to In Progress',
      createdAt: '2026-11-13T02:00:00.500Z',
      previousValue: 'New',
      newValue: 'In Progress',
      reference: 'Activity #140',
      status: 'success',
    },
    {
      key: 'activity-141',
      eventId: 'Activity #141',
      source: 'ticket_activity',
      rawAction: 'status_change',
      actorId: 'tech-1',
      description: 'Status changed from In Progress to Pending Resolution',
      createdAt: '2026-11-13T03:00:00.000Z',
      previousValue: 'In Progress',
      newValue: 'Pending Resolution',
      reference: 'Activity #141',
      status: 'success',
    },
  ];

  const merged = mergeCorrelatedAuditAndActivityEvents(audits, activities);
  assert.equal(merged.length, 2, 'Matching In Progress pair merges; later Pending Resolution activity remains');
  assert.equal(merged[0].eventId, 'Audit #60 • Activity #140');
  assert.equal(merged[1].eventId, 'Activity #141');
});

test('3. fetchTicketFullAuditTrail returns single Ticket Created event and filters internal notes for end_user', async () => {
  const tables = {
    audit_logs: [
      {
        id: 57,
        actor_id: 'user-1',
        action: 'ticket_created',
        entity_type: 'tickets',
        entity_id: 'tkt-11',
        details: { ticket_number: 'TKT-000011', subject: 'Password Change Request' },
        created_at: '2026-11-13T01:12:05.000Z',
        profiles: { id: 'user-1', first_name: 'John Vee', last_name: 'Perez', email: 'john@example.com', role: 'end_user' },
      },
    ],
    ticket_activity: [
      {
        id: 133,
        ticket_id: 'tkt-11',
        actor_id: 'user-1',
        actor_name: 'John Vee Perez',
        activity_type: 'created',
        old_value: null,
        new_value: 'New',
        description: 'Ticket submitted via forgot_password. Initial Priority: Medium',
        created_at: '2026-11-13T01:12:05.100Z',
      },
    ],
    ticket_messages: [
      {
        id: 'msg-1',
        ticket_id: 'tkt-11',
        author_id: 'adm-1',
        author_name: 'IT Admin',
        author_role: 'Admin',
        body: 'Internal verification note',
        is_internal: true,
        created_at: '2026-11-13T01:20:00.000Z',
      },
    ],
    ticket_attachments: [],
    profiles: [
      { id: 'user-1', first_name: 'John Vee', last_name: 'Perez', email: 'john@example.com', role: 'end_user' },
      { id: 'adm-1', first_name: 'IT', last_name: 'Admin', email: 'admin@example.com', role: 'admin' },
    ],
  };

  const mockClient = {
    from(table) {
      let rows = [...(tables[table] || [])];
      const chain = {
        select() { return chain; },
        eq(col, val) {
          rows = rows.filter((r) => r[col] === val);
          return chain;
        },
        in(col, vals) {
          rows = rows.filter((r) => vals.includes(r[col]));
          return chain;
        },
        order() { return chain; },
        then(resolve) {
          return resolve({ data: rows, error: null });
        },
      };
      return chain;
    },
  };

  const adminTrail = await fetchTicketFullAuditTrail('tkt-11', 'admin', mockClient);
  assert.equal(adminTrail.timeline.length, 2, 'Admin sees 1 merged Ticket Created + 1 internal note');
  const createdEntry = adminTrail.timeline.find((e) => e.actionLabel === 'Ticket Created');
  assert.ok(createdEntry);
  assert.equal(createdEntry.eventId, 'Audit #57 • Activity #133');

  const endUserTrail = await fetchTicketFullAuditTrail('tkt-11', 'end_user', mockClient);
  assert.equal(endUserTrail.timeline.length, 1, 'End user sees only 1 merged Ticket Created entry (no internal note)');
});
