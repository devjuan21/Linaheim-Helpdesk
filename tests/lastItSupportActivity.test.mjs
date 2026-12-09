import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchTicketFullAuditTrail } from '../src/services/admin/auditLogService.js';

function createAuditMockClient({
  audit_logs = [],
  ticket_activity = [],
  ticket_messages = [],
  ticket_attachments = [],
  profiles = [],
} = {}) {
  const tables = {
    audit_logs,
    ticket_activity,
    ticket_messages,
    ticket_attachments,
    profiles,
  };

  return {
    from: (table) => {
      const builder = {
        select: () => builder,
        eq: () => builder,
        in: (_col, ids) => {
          const rows = (tables[table] || []).filter((r) => ids.includes(r.id));
          return Promise.resolve({ data: rows, error: null });
        },
        order: () => Promise.resolve({ data: tables[table] || [], error: null }),
      };
      return builder;
    },
  };
}

const USER_1_ID = '11111111-1111-4111-8111-111111111111';
const TECH_JACK_ID = '22222222-2222-4222-8222-222222222222';
const TECH_ALEX_ID = '33333333-3333-4333-8333-333333333333';
const ADMIN_1_ID = '44444444-4444-4444-8444-444444444444';

const END_USER_PROFILE = {
  id: USER_1_ID,
  first_name: 'John Vee',
  last_name: 'Perez',
  email: 'john@example.com',
  roles: { id: 4, name: 'End User', slug: 'end_user' },
};

const TECH_JACK = {
  id: TECH_JACK_ID,
  first_name: 'Jack',
  last_name: 'Jack',
  email: 'jack@example.com',
  roles: { id: 3, name: 'IT Support', slug: 'it_support' },
};

const TECH_ALEX = {
  id: TECH_ALEX_ID,
  first_name: 'Alex',
  last_name: 'Reyes',
  email: 'alex@example.com',
  roles: { id: 3, name: 'IT Support', slug: 'it_support' },
};

const ADMIN_PROFILE = {
  id: ADMIN_1_ID,
  first_name: 'IT',
  last_name: 'Admin',
  email: 'admin@linaheim.com',
  roles: { id: 2, name: 'Admin', slug: 'admin' },
};

test('1 & 8. Ticket with only End User activity returns null lastItSupportActivity', async () => {
  const client = createAuditMockClient({
    ticket_activity: [
      {
        id: 'act-1',
        ticket_id: 'tkt-1',
        actor_id: USER_1_ID,
        actor_name: 'John Vee Perez',
        activity_type: 'ticket_created',
        description: 'Created ticket TKT-000012.',
        created_at: '2026-12-03T07:00:44Z',
      },
    ],
    profiles: [END_USER_PROFILE],
  });

  const res = await fetchTicketFullAuditTrail('tkt-1', 'super_admin', client);
  assert.equal(res.lastItSupportActivity, null);
  assert.equal(res.lastActivity.actorName, 'John Vee Perez');
  assert.equal(res.lastActivity.actorRole, 'end_user');
});

test('2 & 3. IT Support Internal Work Note & Attachment Upload via roles.slug are recognized in Last IT Support Activity', async () => {
  const client = createAuditMockClient({
    ticket_activity: [
      {
        id: 'act-1',
        ticket_id: 'tkt-1',
        actor_id: USER_1_ID,
        actor_name: 'John Vee Perez',
        activity_type: 'ticket_created',
        description: 'Created ticket TKT-000012.',
        created_at: '2026-12-03T07:00:44Z',
      },
    ],
    ticket_messages: [
      {
        id: 'msg-1',
        ticket_id: 'tkt-1',
        author_id: TECH_JACK_ID,
        author_name: 'Jack Jack',
        author_role: 'it_support',
        body: 'complete',
        is_internal: true,
        created_at: '2026-12-04T02:20:42Z',
      },
    ],
    ticket_attachments: [
      {
        id: 'att-1',
        ticket_id: 'tkt-1',
        message_id: 'msg-1',
        uploaded_by: TECH_JACK_ID,
        file_name: 'Screenshot 2025-10-30 202209.png',
        file_size_bytes: 26624,
        mime_type: 'image/png',
        storage_path: 'tickets/tkt-1/170000-shot.png',
        created_at: '2026-12-04T02:20:43Z',
      },
    ],
    profiles: [END_USER_PROFILE, TECH_JACK],
  });

  const res = await fetchTicketFullAuditTrail('tkt-1', 'super_admin', client);
  assert.ok(res.lastItSupportActivity, 'Should detect Jack Jack IT Support activity');
  assert.equal(res.lastItSupportActivity.actionLabel, 'Attachment Uploaded');
  assert.equal(res.lastItSupportActivity.actorName, 'Jack Jack');
  assert.equal(res.lastItSupportActivity.actorRole, 'it_support');
  assert.equal(res.lastItSupportActivity.actorRoleLabel, 'IT Support');
  assert.equal(res.lastActivity.key, res.lastItSupportActivity.key);
});

test('4, 5, 6 & 7. Excludes Admin/End User from Last IT Support Activity and picks newest across multiple technicians', async () => {
  const client = createAuditMockClient({
    ticket_activity: [
      {
        id: 'act-tech-1',
        ticket_id: 'tkt-1',
        actor_id: TECH_JACK_ID,
        actor_name: 'Jack Jack',
        activity_type: 'status_change',
        description: 'Accepted assignment and moved to In Progress.',
        created_at: '2026-12-04T01:00:00Z',
      },
      {
        id: 'act-tech-2',
        ticket_id: 'tkt-1',
        actor_id: TECH_ALEX_ID,
        actor_name: 'Alex Reyes',
        activity_type: 'status_change',
        description: 'Submitted resolution for confirmation.',
        created_at: '2026-12-04T02:00:00Z',
      },
      {
        id: 'act-admin',
        ticket_id: 'tkt-1',
        actor_id: ADMIN_1_ID,
        actor_name: 'IT Admin',
        activity_type: 'priority_updated',
        description: 'Updated priority to High.',
        created_at: '2026-12-04T03:00:00Z',
      },
    ],
    profiles: [TECH_JACK, TECH_ALEX, ADMIN_PROFILE],
  });

  const res = await fetchTicketFullAuditTrail('tkt-1', 'super_admin', client);

  // Last Activity overall is the Admin action at 03:00
  assert.equal(res.lastActivity.actorName, 'IT Admin');
  assert.equal(res.lastActivity.actorRole, 'admin');

  // Last IT Support Activity is Alex Reyes at 02:00 (excludes Admin at 03:00, newer than Jack at 01:00)
  assert.equal(res.lastItSupportActivity.actorName, 'Alex Reyes');
  assert.equal(res.lastItSupportActivity.actorRole, 'it_support');
  assert.equal(res.lastItSupportActivity.createdAt, '2026-12-04T02:00:00Z');
});
