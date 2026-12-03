import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  normalizeAuditLogRecord,
  filterAuditLogRecords,
  fetchAuditLogsDetailed,
  fetchAuditTrailContext,
  resolveAuditNavigationTarget,
  computeAuditMetrics,
  buildAuditLogsCsv,
  groupAuditLogsByTicket,
  filterTicketAuditGroups,
  fetchTicketFullAuditTrail,
} from '../src/services/admin/auditLogService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

function createMockAuditClient({ auditRows = [], ticketRow = null, activityRows = [], profileRows = [] } = {}) {
  return {
    from(table) {
      let filters = [];
      let inFilter = null;
      const chain = {
        select() {
          return chain;
        },
        eq(col, val) {
          filters.push({ col, val });
          return chain;
        },
        in(col, vals) {
          inFilter = { col, vals };
          return chain;
        },
        order() {
          return chain;
        },
        range() {
          return chain;
        },
        maybeSingle() {
          if (table === 'tickets') {
            return Promise.resolve({ data: ticketRow, error: null });
          }
          if (table === 'profiles') {
            const idFilter = filters.find((f) => f.col === 'id');
            const match = profileRows.find((p) => p.id === idFilter?.val) || null;
            return Promise.resolve({ data: match, error: null });
          }
          return Promise.resolve({ data: null, error: null });
        },
        then(resolve) {
          if (table === 'audit_logs') {
            let rows = [...auditRows];
            filters.forEach((f) => {
              rows = rows.filter((r) => r[f.col] === f.val);
            });
            return Promise.resolve({ data: rows, error: null }).then(resolve);
          }
          if (table === 'tickets') {
            if (inFilter) {
              const rows = (ticketRow ? [ticketRow] : []).filter((t) => inFilter.vals.includes(t[inFilter.col]));
              return Promise.resolve({ data: rows, error: null }).then(resolve);
            }
            return Promise.resolve({ data: ticketRow ? [ticketRow] : [], error: null }).then(resolve);
          }
          if (table === 'ticket_activity') {
            return Promise.resolve({ data: activityRows, error: null }).then(resolve);
          }
          if (table === 'profiles') {
            let rows = [...profileRows];
            if (inFilter) {
              rows = rows.filter((r) => inFilter.vals.includes(r[inFilter.col]));
            }
            return Promise.resolve({ data: rows, error: null }).then(resolve);
          }
          if (table === 'tickets') {
            if (inFilter) {
              const list = Array.isArray(ticketRow) ? ticketRow : ticketRow ? [ticketRow] : [];
              return Promise.resolve({
                data: list.filter((t) => inFilter.vals.includes(t[inFilter.col])),
                error: null,
              }).then(resolve);
            }
            return Promise.resolve({ data: ticketRow ? [ticketRow] : [], error: null }).then(resolve);
          }
        },
      };
      return chain;
    },
  };
}

test('1. Normalizes genuine audit log rows with actor metadata, description, and comparison', () => {
  const raw = {
    id: 42,
    actor_id: 'user-admin-1',
    action: 'role_changed',
    entity_type: 'profiles',
    entity_id: 'user-emp-9',
    ip_address: '10.0.1.24',
    user_agent: 'Mozilla/5.0',
    details: {
      old_role: 'end_user',
      new_role: 'it_support',
      email: 'alex@linaheim.com',
    },
    created_at: '2026-11-30T10:00:00Z',
    profiles: {
      id: 'user-admin-1',
      first_name: 'Jane',
      last_name: 'Doe',
      email: 'jane@linaheim.com',
      role: 'super_admin',
      employee_id: 'EMP-0001',
    },
  };

  const norm = normalizeAuditLogRecord(raw);
  assert.equal(norm.actor.fullName, 'Jane Doe');
  assert.equal(norm.actor.initials, 'JD');
  assert.equal(norm.actor.roleLabel, 'Super Admin');
  assert.equal(norm.actor.employeeId, 'EMP-0001');
  assert.equal(norm.category, null);
  assert.equal(norm.module, 'User Accounts');
  assert.equal(norm.status, 'success');
  assert.match(norm.description, /End User to IT Support/);
  assert.equal(norm.comparison.diffRows.length, 1);
  assert.equal(norm.comparison.diffRows[0].previousValue, 'End User');
  assert.equal(norm.comparison.diffRows[0].newValue, 'IT Support');
  assert.equal(norm.comparison.diffRows[0].changed, true);
  assert.equal(norm.sourceInfo.ipAddress, '10.0.1.24');
});

test('2. Create and delete operations do not invent missing previous values', () => {
  const created = normalizeAuditLogRecord({
    id: 10,
    actor_id: 'user-1',
    action: 'ticket_created',
    entity_type: 'tickets',
    entity_id: 'tkt-1',
    details: { ticket_number: 'TKT-000015', subject: 'Printer Jam', priority: 'High' },
    created_at: '2026-11-30T08:00:00Z',
    profiles: { first_name: 'Sam', last_name: 'Lee', email: 'sam@linaheim.com', role: 'end_user' },
  });

  assert.equal(created.operationType, 'create');
  assert.equal(created.comparison.diffRows.length, 0);
  assert.ok(created.comparison.snapshotEntries.some((e) => e.value === 'TKT-000015'));
});

test('3. Multi-facet search and filter supports name, email, audit ID, ticket #, employee ID, role, module, status, and date range', () => {
  const logs = [
    normalizeAuditLogRecord({
      id: 101,
      actor_id: 'a1',
      action: 'ticket_created',
      entity_type: 'tickets',
      entity_id: 't1',
      details: { ticket_number: 'TKT-000015', subject: 'VPN Issue' },
      created_at: '2026-11-28T09:00:00Z',
      profiles: { id: 'a1', first_name: 'Maria', last_name: 'Cruz', email: 'maria@linaheim.com', role: 'end_user', employee_id: 'EMP-102' },
    }),
    normalizeAuditLogRecord({
      id: 102,
      actor_id: 'a2',
      action: 'password_reset_failed',
      entity_type: 'tickets',
      entity_id: 't2',
      details: { ticket_number: 'TKT-000016', success: false, error: 'Auth error' },
      created_at: '2026-11-30T09:00:00Z',
      profiles: { id: 'a2', first_name: 'Carlos', last_name: 'Reyes', email: 'carlos@linaheim.com', role: 'admin', employee_id: 'EMP-005' },
    }),
  ];

  assert.equal(filterAuditLogRecords(logs, { search: 'TKT-000015' }).length, 1);
  assert.equal(filterAuditLogRecords(logs, { search: 'EMP-005' }).length, 1);
  assert.equal(filterAuditLogRecords(logs, { search: '101' }).length, 1);
  assert.equal(filterAuditLogRecords(logs, { status: 'failed' }).length, 1);
  assert.equal(filterAuditLogRecords(logs, { role: 'admin' }).length, 1);
  assert.equal(filterAuditLogRecords(logs, { dateFrom: '2026-11-29', dateTo: '2026-12-01' }).length, 1);
});

test('4. Chronological timeline combines genuine audit_logs and ticket_activity without fabricating events', async () => {
  const auditRows = [
    {
      id: 201,
      actor_id: 'u1',
      action: 'ticket_created',
      entity_type: 'tickets',
      entity_id: '11111111-1111-4111-8111-111111111111',
      details: { ticket_number: 'TKT-000020', subject: 'Wi-Fi Drop' },
      created_at: '2026-11-30T08:00:00Z',
      profiles: { first_name: 'End', last_name: 'User', email: 'eu@linaheim.com', role: 'end_user' },
    },
    {
      id: 202,
      actor_id: 'u2',
      action: 'ticket_assigned',
      entity_type: 'tickets',
      entity_id: '11111111-1111-4111-8111-111111111111',
      details: { ticket_number: 'TKT-000020', assigned_to: 'tech-1' },
      created_at: '2026-11-30T08:05:00Z',
      profiles: { first_name: 'Admin', last_name: 'User', email: 'adm@linaheim.com', role: 'admin' },
    },
  ];
  const activityRows = [
    {
      id: 'act-1',
      ticket_id: '11111111-1111-4111-8111-111111111111',
      actor_name: 'Tech One',
      activity_type: 'status_changed',
      description: 'Status changed to In Progress',
      created_at: '2026-11-30T08:10:00Z',
    },
  ];
  const client = createMockAuditClient({
    auditRows,
    ticketRow: { id: '11111111-1111-4111-8111-111111111111', ticket_number: 'TKT-000020', category: 'Network/Internet', subject: 'Wi-Fi Drop' },
    activityRows,
  });

  const fetched = await fetchAuditLogsDetailed({}, client);
  assert.equal(fetched.data.length, 2);
  assert.equal(fetched.data[0].category, 'Network/Internet');

  const ctx = await fetchAuditTrailContext(fetched.data[0], client);
  assert.equal(ctx.entityExists, true);
  assert.equal(ctx.timeline.length, 3);
  assert.equal(ctx.timeline[0].reference, 'Audit #201');
  assert.equal(ctx.timeline[1].reference, 'Audit #202');
  assert.equal(ctx.timeline[2].source, 'ticket_activity');
});

test('5. Role-based Related Record Navigation respects Super Admin vs Admin permissions and missing records', () => {
  const ticketAudit = normalizeAuditLogRecord({ id: 1, action: 'ticket_created', entity_type: 'tickets', entity_id: 't1', details: {} });
  const adminTicketNav = resolveAuditNavigationTarget(ticketAudit, 'admin', { id: 't1', ticket_number: 'TKT-000001' }, true);
  assert.equal(adminTicketNav.available, true);
  assert.equal(adminTicketNav.route, '/admin/tickets/t1');

  const missingTicketNav = resolveAuditNavigationTarget(ticketAudit, 'admin', null, false);
  assert.equal(missingTicketNav.available, false);

  const adminProfileAudit = normalizeAuditLogRecord({ id: 2, action: 'role_changed', entity_type: 'profiles', entity_id: 'sa-1', details: {} });
  const adminBlocked = resolveAuditNavigationTarget(adminProfileAudit, 'admin', { id: 'sa-1', role: 'super_admin' }, true);
  assert.equal(adminBlocked.available, false);

  const superAdminAllowed = resolveAuditNavigationTarget(adminProfileAudit, 'super_admin', { id: 'sa-1', role: 'super_admin' }, true);
  assert.equal(superAdminAllowed.available, true);
  assert.equal(superAdminAllowed.route, '/super-admin/admins');
});

test('6. UI, routing, sidebar, metrics, CSV export, and Migration 26 append-only structural verification', async () => {
  const pageSrc = fs.readFileSync(path.join(projectRoot, 'src/pages/super-admin/SuperAdminAuditLogs.jsx'), 'utf8');
  assert.match(pageSrc, /AuditDetailDrawer/);
  assert.match(pageSrc, /AuditMetricCard/);
  assert.match(pageSrc, /AuditFilterToolbar/);
  assert.match(pageSrc, /AuditLogTable/);
  assert.match(pageSrc, /Refresh/);

  const tableSrc = fs.readFileSync(path.join(projectRoot, 'src/components/audit/AuditLogTable.jsx'), 'utf8');
  assert.match(tableSrc, /onClick=\{\(\) => onSelectTicket\(t\)\}/);
  assert.match(tableSrc, /Ticket #/);
  assert.match(tableSrc, /Ticket Subject/);
  assert.match(tableSrc, /Category/);
  assert.match(tableSrc, /Last Action Date/);
  assert.match(tableSrc, /Last Action By/);
  assert.match(tableSrc, /View Audit Trail/);
  assert.doesNotMatch(tableSrc, /<th[^>]*>[\s\S]*?>Action<[\s\S]*?<\/th>/, 'Raw Action column must be removed from main table');

  const drawerSrc = fs.readFileSync(path.join(projectRoot, 'src/components/audit/AuditDetailDrawer.jsx'), 'utf8');
  assert.match(drawerSrc, /Last IT Support Activity/);
  assert.match(drawerSrc, /No IT Support activity recorded\./);
  assert.match(drawerSrc, /Detailed Audit Trail \(Newest First\)/);

  // Ticket-based grouping & independent Last IT Support Activity test
  const tktId = '11111111-1111-4111-8111-111111111111';
  const normalizedEvents = [
    normalizeAuditLogRecord({
      id: 1,
      actor_id: 'eu-1',
      action: 'ticket_created',
      entity_type: 'tickets',
      entity_id: tktId,
      details: { ticket_number: 'TKT-000011', subject: 'Password Reset' },
      created_at: '2026-12-01T08:00:00Z',
      profiles: { first_name: 'Danica', last_name: 'Lacasa', email: 'danica@example.com', role: 'end_user' },
    }),
    normalizeAuditLogRecord({
      id: 2,
      actor_id: 'tech-1',
      action: 'ticket_resolved',
      entity_type: 'tickets',
      entity_id: tktId,
      details: { ticket_number: 'TKT-000011' },
      created_at: '2026-12-01T09:00:00Z',
      profiles: { first_name: 'John', last_name: 'Tech', email: 'jtech@example.com', role: 'it_support' },
    }),
    normalizeAuditLogRecord({
      id: 3,
      actor_id: 'eu-1',
      action: 'ticket_closed',
      entity_type: 'tickets',
      entity_id: tktId,
      details: { ticket_number: 'TKT-000011' },
      created_at: '2026-12-01T10:00:00Z',
      profiles: { first_name: 'Danica', last_name: 'Lacasa', email: 'danica@example.com', role: 'end_user' },
    }),
  ];

  const grouped = groupAuditLogsByTicket(normalizedEvents, {
    [tktId]: {
      id: tktId,
      ticket_number: 'TKT-000011',
      subject: 'Password Reset',
      category: 'Account/Access',
      department: 'IT',
      status: 'Resolved',
      priority: 'Medium',
      requester_name: 'Danica Lacasa',
      requester_email: 'danica@example.com',
      assigned_to: 'tech-other',
      assignee: { first_name: 'Other', last_name: 'Tech', email: 'other@example.com' },
    },
  });

  assert.equal(grouped.length, 1, 'Multiple events for same ticket must collapse into one row');
  assert.equal(grouped[0].totalActivities, 3);
  assert.equal(grouped[0].category, 'Account/Access');
  assert.equal(grouped[0].lastActivity.actor.fullName, 'Danica Lacasa');
  assert.equal(grouped[0].lastItSupportActivity.actor.fullName, 'John Tech', 'Last IT Support activity must come from audit events, not assigned_to');

  assert.equal(filterTicketAuditGroups(grouped, { search: 'John Tech' }).length, 1);
  assert.equal(filterTicketAuditGroups(grouped, { category: 'Account/Access' }).length, 1);
  assert.equal(filterTicketAuditGroups(grouped, { category: 'Hardware' }).length, 0);

  // Full trail excludes private internal notes for unauthorized roles
  const trailClient = createMockAuditClient({
    auditRows: [],
    activityRows: [],
  });
  trailClient.from = (table) => {
    const chain = {
      select() { return chain; },
      eq() { return chain; },
      in() { return chain; },
      order() { return chain; },
      then(resolve) {
        if (table === 'ticket_messages') {
          return Promise.resolve({
            data: [
              { id: 'm1', author_name: 'John Tech', body: 'Public reply', is_internal: false, created_at: '2026-12-01T09:05:00Z' },
              { id: 'm2', author_name: 'John Tech', body: 'Secret internal note', is_internal: true, created_at: '2026-12-01T09:06:00Z' },
            ],
            error: null,
          }).then(resolve);
        }
        return Promise.resolve({ data: [], error: null }).then(resolve);
      },
    };
    return chain;
  };
  const adminTrail = await fetchTicketFullAuditTrail(tktId, 'admin', trailClient);
  assert.equal(adminTrail.timeline.length, 2);
  const endUserTrail = await fetchTicketFullAuditTrail(tktId, 'end_user', trailClient);
  assert.equal(endUserTrail.timeline.length, 1, 'End User must never see private internal notes');

  const sampleRecords = [
    normalizeAuditLogRecord({ id: 1, actor_id: 'u1', action: 'ticket_created', entity_type: 'tickets', details: {}, created_at: '2026-12-01T00:00:00Z' }),
    normalizeAuditLogRecord({ id: 2, actor_id: 'u2', action: 'password_reset_failed', entity_type: 'tickets', details: { success: false }, created_at: '2026-12-01T00:01:00Z' }),
  ];
  const metrics = computeAuditMetrics(sampleRecords);
  assert.deepEqual(metrics, { total: 2, success: 1, failed: 1, uniqueUsers: 2 });
  const csv = buildAuditLogsCsv(sampleRecords);
  assert.match(csv, /Event ID,Timestamp,Actor Name/);
  assert.match(csv, /ticket_created/);

  const appSrc = fs.readFileSync(path.join(projectRoot, 'src/App.jsx'), 'utf8');
  assert.match(appSrc, /path="audit-logs"\s+element=\{<SuperAdminAuditLogs \/>\}/);

  const adminSidebarSrc = fs.readFileSync(path.join(projectRoot, 'src/layouts/AdminSidebar.jsx'), 'utf8');
  assert.match(adminSidebarSrc, /to="\/admin\/audit-logs"/);

  const mig26Src = fs.readFileSync(path.join(projectRoot, 'database/supabase/26_audit_logs_detail_metadata.sql'), 'utf8');
  assert.match(mig26Src, /REVOKE UPDATE, DELETE ON public\.audit_logs FROM authenticated, anon/i);
});
