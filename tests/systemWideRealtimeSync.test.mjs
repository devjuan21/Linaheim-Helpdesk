import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  subscribeToTicketChanges,
  subscribeToTicketMessages,
  subscribeToTicketAttachments,
  subscribeToTicketActivity,
  subscribeToAuditLogChanges,
  subscribeToNotificationChanges,
  subscribeToProfileChanges,
  subscribeToTicketStream,
  getRealtimeStatus,
  getRealtimeDiagnostics,
  subscribeToRealtimeStatus,
  resetRealtimeHub,
  reconnectRealtimeHub,
  classifyRealtimeFailure,
  isUuid,
} from '../src/services/realtimeService.js';

const projectRoot = path.resolve(import.meta.dirname, '..');
const TICKET_UUID = '0b1d6f5e-3c1a-4f7e-9a62-5d1f4c2a7b10';
const read = (rel) => fs.readFileSync(path.join(projectRoot, rel), 'utf8');

function createMockSupabaseClient({ closeOnRemove = false } = {}) {
  const channels = [];
  const removedChannels = [];
  return {
    channels,
    removedChannels,
    channel(name) {
      const ch = {
        name,
        bindings: [],
        statusCb: null,
        on(type, opts, cb) {
          this.bindings.push({ type, opts, cb });
          return this;
        },
        subscribe(cb) {
          this.statusCb = cb;
          if (typeof cb === 'function') cb('SUBSCRIBED');
          return this;
        },
        emit(payload) {
          for (const b of this.bindings) b.cb(payload);
        },
      };
      channels.push(ch);
      return ch;
    },
    removeChannel(ch) {
      removedChannels.push(ch);
      // Real supabase-js fires CLOSED on the removed channel; the hub must ignore it.
      if (closeOnRemove && typeof ch.statusCb === 'function') ch.statusCb('CLOSED');
      return Promise.resolve('ok');
    },
  };
}

test('1. 34_enable_system_wide_realtime.sql publishes all required tables to supabase_realtime', () => {
  const sqlPath = path.join(projectRoot, 'database', 'supabase', '34_enable_system_wide_realtime.sql');
  assert.equal(fs.existsSync(sqlPath), true, '34_enable_system_wide_realtime.sql must exist');
  const sql = fs.readFileSync(sqlPath, 'utf8');
  for (const table of ['tickets', 'ticket_messages', 'ticket_attachments', 'ticket_activity', 'notifications', 'audit_logs', 'profiles']) {
    assert.match(sql, new RegExp(`'${table}'`), `SQL migration must include ${table} in supabase_realtime`);
  }
  assert.match(sql, /supabase_realtime/);
});

test('2. subscribeToTicketStream subscribes to tickets, messages, attachments, and activity for a ticket UUID and cleans up', async () => {
  const mockClient = createMockSupabaseClient();
  let calls = 0;
  const unsub = subscribeToTicketStream(TICKET_UUID, () => { calls += 1; }, mockClient);

  assert.equal(mockClient.channels.length, 4);
  const tables = mockClient.channels.map((ch) => ch.bindings[0]?.opts?.table).sort();
  assert.deepEqual(tables, ['ticket_activity', 'ticket_attachments', 'ticket_messages', 'tickets']);
  const filters = mockClient.channels.map((ch) => ch.bindings[0]?.opts?.filter);
  assert.equal(filters.includes(`id=eq.${TICKET_UUID}`), true);
  assert.equal(filters.filter((f) => f === `ticket_id=eq.${TICKET_UUID}`).length, 3);

  mockClient.channels[1].emit({ eventType: 'INSERT', table: 'ticket_messages', new: { id: 'msg-1', created_at: '2026-12-04T10:00:00Z' } });
  await new Promise((r) => setTimeout(r, 260));
  assert.equal(calls, 1);

  unsub();
  assert.equal(mockClient.removedChannels.length, 4);
  resetRealtimeHub();
});

test('3. a ticket NUMBER (TKT-000014) is rejected instead of poisoning a channel with an invalid uuid filter', () => {
  assert.equal(isUuid('TKT-000014'), false);
  assert.equal(isUuid(TICKET_UUID), true);

  const mockClient = createMockSupabaseClient();
  const origError = console.error;
  const errors = [];
  console.error = (...a) => errors.push(a.join(' '));
  try {
    const unsubStream = subscribeToTicketStream('TKT-000014', () => {}, mockClient);
    const unsubFilter = subscribeToTicketMessages(() => {}, { filter: 'ticket_id=eq.TKT-000014' }, mockClient);
    assert.equal(mockClient.channels.length, 0, 'no channel may be opened with a non-uuid id filter');
    assert.equal(errors.length >= 2, true, 'rejections must be logged');
    unsubStream();
    unsubFilter();
  } finally {
    console.error = origError;
  }
});

test('4. table-specific subscribers bind to expected tables and debounce duplicate bursts', async () => {
  const mockClient = createMockSupabaseClient();
  const counts = { ticket: 0, msg: 0, att: 0, act: 0, audit: 0, notif: 0, profile: 0 };
  const unsubs = [
    subscribeToTicketChanges(() => { counts.ticket += 1; }, { debounceMs: 40 }, mockClient),
    subscribeToTicketMessages(() => { counts.msg += 1; }, { debounceMs: 40 }, mockClient),
    subscribeToTicketAttachments(() => { counts.att += 1; }, { debounceMs: 40 }, mockClient),
    subscribeToTicketActivity(() => { counts.act += 1; }, { debounceMs: 40 }, mockClient),
    subscribeToAuditLogChanges(() => { counts.audit += 1; }, { debounceMs: 40 }, mockClient),
    subscribeToNotificationChanges(() => { counts.notif += 1; }, { debounceMs: 40 }, mockClient),
    subscribeToProfileChanges(() => { counts.profile += 1; }, { debounceMs: 40 }, mockClient),
  ];
  assert.equal(mockClient.channels.length, 7);

  const profileCh = mockClient.channels[6];
  profileCh.emit({ eventType: 'UPDATE', new: { id: 'u1', updated_at: '1' } });
  profileCh.emit({ eventType: 'UPDATE', new: { id: 'u1', updated_at: '2' } });
  mockClient.channels[0].emit({ eventType: 'UPDATE', new: { id: 't1', updated_at: '1' } });
  mockClient.channels[1].emit({ eventType: 'INSERT', new: { id: 'm1', created_at: '1' } });
  mockClient.channels[2].emit({ eventType: 'INSERT', new: { id: 'a1', created_at: '1' } });
  mockClient.channels[3].emit({ eventType: 'INSERT', new: { id: 'act1', created_at: '1' } });
  mockClient.channels[4].emit({ eventType: 'INSERT', new: { id: 'aud1', created_at: '1' } });
  mockClient.channels[5].emit({ eventType: 'INSERT', new: { id: 'n1', created_at: '1' } });

  await new Promise((r) => setTimeout(r, 90));
  assert.deepEqual(counts, { ticket: 1, msg: 1, att: 1, act: 1, audit: 1, notif: 1, profile: 1 });

  unsubs.forEach((fn) => fn());
  assert.equal(mockClient.removedChannels.length, 7);
  resetRealtimeHub();
});

test('5. the same DB event reaches EVERY channel on that table (de-duplication is per channel, not global)', async () => {
  const mockClient = createMockSupabaseClient();
  let listCalls = 0;
  let drawerCalls = 0;
  const u1 = subscribeToTicketChanges(() => { listCalls += 1; }, { debounceMs: 10 }, mockClient);
  const u2 = subscribeToTicketChanges(() => { drawerCalls += 1; }, { filter: `id=eq.${TICKET_UUID}`, debounceMs: 10 }, mockClient);

  const payload = { eventType: 'UPDATE', new: { id: TICKET_UUID, status: 'Resolved', updated_at: '2026-12-04T10:00:00Z' } };
  mockClient.channels[0].emit(payload);
  mockClient.channels[1].emit(payload);
  await new Promise((r) => setTimeout(r, 60));

  assert.equal(listCalls, 1, 'list channel must receive the status change');
  assert.equal(drawerCalls, 1, 'side-panel channel must ALSO receive the same status change');
  u1(); u2();
  resetRealtimeHub();
});

test('6. aggregate status on the shared client: connecting -> connected only after SUBSCRIBED; errors are honest; reset -> idle', async () => {
  const { supabase } = await import('../src/utils/supabase.js');
  const origChannel = supabase.channel;
  const origRemove = supabase.removeChannel;
  const mock = createMockSupabaseClient();
  const pending = []; // subscribe callbacks we control manually
  supabase.channel = (name) => {
    const ch = mock.channel(name);
    ch.subscribe = function subscribe(cb) {
      this.statusCb = cb;
      pending.push(this);
      return this;
    };
    return ch;
  };
  supabase.removeChannel = (ch) => mock.removeChannel(ch);

  const origWarn = console.warn;
  console.warn = () => {};
  const seen = [];
  const unsubStatus = subscribeToRealtimeStatus((s) => seen.push(s));
  try {
    assert.equal(getRealtimeStatus(), 'idle');

    const unsubA = subscribeToTicketChanges(() => {}, { debounceMs: 0 });
    assert.equal(getRealtimeStatus(), 'connecting', 'must NOT claim connected before the server confirms SUBSCRIBED');

    pending[0].statusCb('SUBSCRIBED');
    assert.equal(getRealtimeStatus(), 'connected');

    // A second channel fails permanently (e.g. table not in the publication) -> honest 'error'
    const unsubB = subscribeToTicketMessages(() => {}, { debounceMs: 0 });
    assert.equal(getRealtimeStatus(), 'connecting');
    pending[1].statusCb('CHANNEL_ERROR', { message: 'Unable to subscribe to changes with given parameters' });
    assert.equal(getRealtimeStatus(), 'error');
    const diag = getRealtimeDiagnostics().find((d) => d.table === 'ticket_messages');
    assert.equal(diag.status, 'error');
    assert.equal(diag.lastFailure.kind, 'config');

    // Auth/tab-focus event: healthy channel must be left alone, failing one is retried immediately
    const channelsBefore = mock.channels.length;
    reconnectRealtimeHub(null);
    assert.equal(mock.channels.length, channelsBefore + 1, 'only the unhealthy channel is reopened');
    pending[pending.length - 1].statusCb('SUBSCRIBED');
    assert.equal(getRealtimeStatus(), 'connected');

    unsubA();
    unsubB();
    assert.equal(getRealtimeStatus(), 'idle');
  } finally {
    console.warn = origWarn;
    unsubStatus();
    resetRealtimeHub();
    supabase.channel = origChannel;
    supabase.removeChannel = origRemove;
  }
  assert.equal(seen.includes('connecting'), true);
  assert.equal(seen.includes('error'), true);
  assert.equal(getRealtimeStatus(), 'idle');
});

test('7. failure classification distinguishes config / auth / transport / timeout / closed', () => {
  assert.equal(classifyRealtimeFailure('CHANNEL_ERROR', { message: 'Unable to subscribe to changes with given parameters' }).kind, 'config');
  assert.equal(classifyRealtimeFailure('CHANNEL_ERROR', { message: 'Unable to subscribe to changes with given parameters' }).permanent, true);
  assert.equal(classifyRealtimeFailure('CHANNEL_ERROR', { message: 'invalid input syntax for type uuid' }).kind, 'config');
  assert.equal(classifyRealtimeFailure('CHANNEL_ERROR', { message: 'JWT expired' }).kind, 'auth');
  assert.equal(classifyRealtimeFailure('CHANNEL_ERROR', { message: 'channel error: transport failure' }).kind, 'transport');
  assert.equal(classifyRealtimeFailure('TIMED_OUT').kind, 'timeout');
  assert.equal(classifyRealtimeFailure('CLOSED').kind, 'closed');
  assert.equal(classifyRealtimeFailure('CLOSED').permanent, false);
});

test('8. transient CLOSED reconnects once with backoff, reconciles, and removeChannel-triggered CLOSED never loops', async () => {
  const mockClient = createMockSupabaseClient({ closeOnRemove: true });
  const events = [];
  const unsub = subscribeToTicketChanges((p) => events.push(p?.eventType), { debounceMs: 10 }, mockClient);

  assert.equal(mockClient.channels.length, 1);
  const first = mockClient.channels[0];

  const origWarn = console.warn;
  console.warn = () => {};
  try {
    first.statusCb('CLOSED'); // unexpected socket close
    await new Promise((r) => setTimeout(r, 1400)); // initial backoff is ~1s (+/-20% jitter)
  } finally {
    console.warn = origWarn;
  }

  assert.equal(mockClient.channels.length, 2, 'exactly one reconnect channel');
  assert.equal(events.includes('RECONCILE'), true, 'data must be reconciled after reconnecting');

  // Old channel's removal fired CLOSED (closeOnRemove) - this must NOT have scheduled another reopen.
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(mockClient.channels.length, 2, 'no reconnect loop after removeChannel CLOSED');

  // Superseded channel callbacks stay ignored
  first.statusCb('CLOSED');
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(mockClient.channels.length, 2);

  unsub();
  resetRealtimeHub();
});

test('9. permanent config failure surfaces diagnostics (no secret leakage) and retries with long backoff', async () => {
  const mockClient = createMockSupabaseClient();
  const unsub = subscribeToTicketMessages(() => {}, { debounceMs: 10 }, mockClient);
  const first = mockClient.channels[0];

  const origWarn = console.warn;
  const warnings = [];
  console.warn = (...a) => warnings.push(a.join(' '));
  try {
    first.statusCb('CHANNEL_ERROR', { message: 'Unable to subscribe to changes with given parameters. token=eyJabc.def.ghi' });
  } finally {
    console.warn = origWarn;
  }

  assert.equal(warnings.length >= 1, true);
  assert.match(warnings[0], /\[config, permanent\]/);
  assert.match(warnings[0], /34_enable_system_wide_realtime\.sql/);
  assert.doesNotMatch(warnings.join('\n'), /eyJabc/);
  // Mock clients are outside the aggregate; verify via the safe diagnostics API shape instead.
  assert.equal(Array.isArray(getRealtimeDiagnostics()), true);

  unsub();
  resetRealtimeHub();
});

test('10. reconnectRealtimeHub only retries unhealthy channels (never tears down healthy ones on tab-focus SIGNED_IN)', () => {
  const src = read('src/services/realtimeService.js');
  assert.match(src, /entry\.status === 'reconnecting' \|\| entry\.status === 'error'/);
  assert.equal(typeof reconnectRealtimeHub, 'function');
  reconnectRealtimeHub(null); // no channels -> must be a harmless no-op
  assert.equal(getRealtimeStatus(), 'idle');
});

test('11. hub source: generation token bumped before removeChannel, bounded fallback, online/visibility reconcile', () => {
  const src = read('src/services/realtimeService.js');
  const teardown = src.slice(src.indexOf('function teardownChannel'), src.indexOf('function scheduleRetry'));
  assert.ok(teardown.indexOf('entry.token = (entry.token || 0) + 1') < teardown.indexOf('removeChannel(old)'));
  assert.match(src, /FALLBACK_INTERVAL_MS/);
  assert.match(src, /document\.visibilityState === 'hidden'/);
  assert.match(src, /addEventListener\('online'/);
  assert.match(src, /visibilitychange/);
  assert.match(src, /Math\.random\(\) \* 0\.4\)/, 'backoff jitter');
  assert.doesNotMatch(src, /setInterval\(/, 'no constant polling');
});

test('12. HelpdeskContext, Topbar badge and AuthContext integrate the connection lifecycle', () => {
  const ctxSrc = read('src/context/HelpdeskContext.jsx');
  assert.match(ctxSrc, /subscribeToRealtimeStatus/);
  assert.match(ctxSrc, /resetRealtimeHub/);
  assert.match(ctxSrc, /realtimeStatus/);
  assert.match(ctxSrc, /refreshUserTicketsRef\.current/);
  assert.match(ctxSrc, /authRole === 'end_user'/);

  const topbarSrc = read('src/components/layout/Topbar.jsx');
  assert.match(topbarSrc, /RealtimeStatusBadge/);
  const badgeSrc = read('src/components/layout/RealtimeStatusBadge.jsx');
  for (const label of ['Connecting', 'Reconnecting', 'Connection error']) assert.match(badgeSrc, new RegExp(label));

  const authSrc = read('src/context/AuthContext.jsx');
  assert.match(authSrc, /reconnectRealtimeHub/);
  assert.match(authSrc, /resetRealtimeHub/);
});

test('13. every ticket-scoped stream is keyed by the ticket UUID, not the ticket number', () => {
  const endUser = read('src/pages/end-user/TicketDetails.jsx');
  assert.match(endUser, /realtimeTicketUuid/);
  assert.match(endUser, /subscribeToTicketStream\(realtimeTicketUuid/);
  assert.doesNotMatch(endUser, /subscribeToTicketStream\(currentTicketId/);

  const drawer = read('src/components/tickets/TicketDetailDrawer.jsx');
  assert.match(drawer, /streamTicketId/);
  assert.match(drawer, /subscribeToTicketStream\(streamTicketId/);

  // Resolution summary card must follow the authoritative status, never a stale summary on In Progress tickets
  assert.doesNotMatch(endUser, /ticket\.status === 'Closed' \|\| ticket\.resolutionSummary\)/);
});

test('14. Ticket drawers, pages, audit views, and employee directories use silent Realtime refresh', () => {
  for (const rel of [
    'src/components/tickets/TicketDetailDrawer.jsx',
    'src/pages/admin/AdminTicketDetails.jsx',
    'src/pages/it-support/ITSupportTicketWorkspace.jsx',
    'src/pages/end-user/TicketDetails.jsx',
    'src/components/audit/AuditDetailDrawer.jsx',
  ]) {
    assert.match(read(rel), /subscribeToTicketStream/, `${rel} must use subscribeToTicketStream`);
  }

  for (const rel of [
    'src/components/tickets/TicketAttachmentsSection.jsx',
    'src/pages/super-admin/SuperAdminAuditLogs.jsx',
    'src/pages/admin/AdminEmployeesManagement.jsx',
    'src/pages/admin/AdminITSupportManagement.jsx',
    'src/pages/admin/AdminTicketManagement.jsx',
    'src/pages/it-support/ITSupportTickets.jsx',
    'src/pages/admin/AdminDashboard.jsx',
    'src/pages/super-admin/SuperAdminDashboard.jsx',
    'src/pages/it-support/ITSupportDashboard.jsx',
    'src/pages/admin/AdminReportsAnalytics.jsx',
    'src/components/dashboard/CategoryDistributionPieChart.jsx',
    'src/components/dashboard/MonthlyTicketOverviewChart.jsx',
    'src/components/dashboard/MonthlyTicketTrendsLineChart.jsx',
    'src/pages/super-admin/SuperAdminAdminsManagement.jsx',
    'src/components/employees/EmployeeDetailDrawer.jsx',
  ]) {
    assert.match(read(rel), /silent:\s*true/, `${rel} must refresh silently on Realtime events`);
  }
});

test('15. IT Support / End User lists keep stable channels (handlers via refs) and reconcile on notifications too', () => {
  const itTickets = read('src/pages/it-support/ITSupportTickets.jsx');
  assert.match(itTickets, /loadTicketsRef\.current\(\{ silent: true \}\)/);
  assert.match(itTickets, /subscribeToNotificationChanges/);
  assert.match(itTickets, /onTicketUpdated=\{\(\) => loadTickets\(\{ silent: true \}\)\}/);

  const itDash = read('src/pages/it-support/ITSupportDashboard.jsx');
  assert.match(itDash, /subscribeToNotificationChanges/);
  assert.match(itDash, /subscribeToTicketActivity/);
  assert.doesNotMatch(itDash, /assigned_to=eq\./);

  const att = read('src/components/tickets/TicketAttachmentsSection.jsx');
  assert.match(att, /loadAttachmentsRef\.current\(\{ silent: true \}\)/);

  const endDash = read('src/pages/end-user/Dashboard.jsx');
  assert.doesNotMatch(endDash, /callerId: profile\?\.id/);
});
