import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  fetchUserNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteNotification,
  normalizeNotification,
} from '../src/services/notificationService.js';
import { subscribeToNotificationChanges } from '../src/services/realtimeService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

/**
 * Creates an in-memory mock Supabase client for testing notification workflows,
 * RLS filtering, read status updates, and realtime channel subscriptions.
 */
function createMockNotificationDatabase({ initialNotifications = [] } = {}) {
  const store = {
    notifications: JSON.parse(JSON.stringify(initialNotifications)),
    channels: [],
  };

  const client = {
    from: (table) => {
      let filters = [];
      let orderBy = null;

      const chain = {
        select(fields = '*') {
          this._selectFields = fields;
          return chain;
        },
        eq(col, val) {
          filters.push((row) => String(row[col]) === String(val));
          return chain;
        },
        order(col, { ascending = true } = {}) {
          orderBy = { col, ascending };
          return chain;
        },
        update: (updates) => {
          let updateFilters = [...filters];
          const updateChain = {
            eq(col, val) {
              updateFilters.push((row) => String(row[col]) === String(val));
              return updateChain;
            },
            then(resolve) {
              const rows = (store[table] || []).filter((r) =>
                updateFilters.every((fn) => fn(r))
              );
              rows.forEach((r) => {
                Object.assign(r, updates);
              });
              return Promise.resolve({ data: rows, error: null }).then(resolve);
            },
          };
          return updateChain;
        },
        delete: () => {
          let deleteFilters = [...filters];
          const deleteChain = {
            eq(col, val) {
              deleteFilters.push((row) => String(row[col]) === String(val));
              return deleteChain;
            },
            then(resolve) {
              const beforeCount = store[table]?.length || 0;
              store[table] = (store[table] || []).filter(
                (r) => !deleteFilters.every((fn) => fn(r))
              );
              return Promise.resolve({
                data: null,
                count: beforeCount - store[table].length,
                error: null,
              }).then(resolve);
            },
          };
          return deleteChain;
        },
        insert: async (records) => {
          const recArray = Array.isArray(records) ? records : [records];
          const inserted = recArray.map((r, i) => ({
            id: r.id || `notif-mock-${Date.now()}-${i}`,
            created_at: r.created_at || new Date().toISOString(),
            is_read: Boolean(r.is_read),
            ...r,
          }));
          if (store[table]) {
            store[table].push(...inserted);
          }
          return { data: inserted, error: null };
        },
        then(resolve) {
          let result = (store[table] || []).filter((r) =>
            filters.every((fn) => fn(r))
          );
          if (orderBy) {
            result.sort((a, b) => {
              const vA = a[orderBy.col];
              const vB = b[orderBy.col];
              return orderBy.ascending ? (vA > vB ? 1 : -1) : (vA < vB ? 1 : -1);
            });
          }
          return Promise.resolve({ data: result, error: null }).then(resolve);
        },
      };

      return chain;
    },
    channel: (channelName) => {
      const channelObj = {
        name: channelName,
        handlers: [],
        on(event, config, callback) {
          channelObj.handlers.push({ event, config, callback });
          return channelObj;
        },
        subscribe() {
          store.channels.push(channelObj);
          return channelObj;
        },
      };
      return channelObj;
    },
    removeChannel: (channel) => {
      const idx = store.channels.indexOf(channel);
      if (idx !== -1) store.channels.splice(idx, 1);
    },
    _getStore: () => store,
  };

  return client;
}

test('1. Indicator Visibility Rules: zero notifications, all read, 1 unread, multiple unread', () => {
  // Helper to compute unread count exactly as HelpdeskContext does
  const computeUnread = (notifs) =>
    notifs.filter((n) => !n.read && !n.is_read).length;

  // Scenario A: Zero notifications
  const emptyList = [];
  assert.equal(computeUnread(emptyList), 0, 'Zero notifications must yield unread count = 0');
  assert.equal(computeUnread(emptyList) > 0, false, 'Red dot must NOT be displayed when count is 0');

  // Scenario B: All notifications read
  const allRead = [
    { id: '1', title: 'Ticket Resolved', is_read: true, read: true },
    { id: '2', title: 'Reply Received', is_read: true, read: true },
  ];
  assert.equal(computeUnread(allRead), 0, 'All read notifications must yield unread count = 0');
  assert.equal(computeUnread(allRead) > 0, false, 'Red dot must NOT be displayed when all are read');

  // Scenario C: One unread notification
  const oneUnread = [
    { id: '1', title: 'Ticket Resolved', is_read: true, read: true },
    { id: '2', title: 'New Reply Received', is_read: false, read: false },
  ];
  assert.equal(computeUnread(oneUnread), 1, 'One unread notification must yield unread count = 1');
  assert.equal(computeUnread(oneUnread) > 0, true, 'Red dot MUST be displayed when count > 0');

  // Scenario D: Multiple unread notifications
  const multipleUnread = [
    { id: '1', title: 'Ticket Created', is_read: false, read: false },
    { id: '2', title: 'Status Changed', is_read: false, read: false },
    { id: '3', title: 'Technician Assigned', is_read: false, read: false },
  ];
  assert.equal(computeUnread(multipleUnread), 3, 'Multiple unread notifications must yield exact count');
  assert.equal(computeUnread(multipleUnread) > 0, true, 'Red dot MUST be displayed for multiple unread notifications');
});

test('2. Reading Final Unread Notification: Recalculates count and immediately hides red dot', async () => {
  const db = createMockNotificationDatabase({
    initialNotifications: [
      { id: 'n1', user_id: 'user-001', title: 'Ticket Alert', is_read: false },
    ],
  });

  // Verify initial unread state
  const initialFetch = await fetchUserNotifications('user-001', db);
  assert.equal(initialFetch.notifications.length, 1);
  assert.equal(initialFetch.notifications[0].is_read, false);

  // End User / Admin marks final unread notification as read
  const markRes = await markNotificationAsRead('n1', true, 'user-001', db);
  assert.equal(markRes.success, true);

  // Recalculate unread notifications from database
  const refreshed = await fetchUserNotifications('user-001', db);
  const unreadCount = refreshed.notifications.filter((n) => !n.is_read).length;

  assert.equal(unreadCount, 0, 'Unread count must immediately drop to 0');
  assert.equal(unreadCount > 0, false, 'Red dot must be hidden once final notification is read');
});

test('3. New Notification Arrival: Displays red dot again', async () => {
  const db = createMockNotificationDatabase({
    initialNotifications: [
      { id: 'n1', user_id: 'user-001', title: 'Ticket Alert', is_read: true },
    ],
  });

  // Currently all read
  let currentFetch = await fetchUserNotifications('user-001', db);
  let unreadCount = currentFetch.notifications.filter((n) => !n.is_read).length;
  assert.equal(unreadCount, 0, 'Initial unread count is 0');
  assert.equal(unreadCount > 0, false, 'Red dot hidden');

  // Database triggers or IT Support inserts a new notification for user-001
  await db.from('notifications').insert({
    id: 'n2',
    user_id: 'user-001',
    title: 'New Reply Received',
    message: 'Technician added a message to your ticket.',
    is_read: false,
  });

  // Fresh fetch reflects the new notification
  currentFetch = await fetchUserNotifications('user-001', db);
  unreadCount = currentFetch.notifications.filter((n) => !n.is_read).length;

  assert.equal(unreadCount, 1, 'Unread count increases to 1 upon receiving new notification');
  assert.equal(unreadCount > 0, true, 'Red dot displays again when a new notification arrives');
});

test('4. Mark All As Read: Updates all user notifications in Supabase and clears red dot', async () => {
  const db = createMockNotificationDatabase({
    initialNotifications: [
      { id: 'n1', user_id: 'user-001', title: 'Alert 1', is_read: false },
      { id: 'n2', user_id: 'user-001', title: 'Alert 2', is_read: false },
      { id: 'n3', user_id: 'user-002', title: 'Other User Alert', is_read: false },
    ],
  });

  const res = await markAllNotificationsAsRead('user-001', db);
  assert.equal(res.success, true);

  // User 1 unread count is now 0
  const user1Notifs = await fetchUserNotifications('user-001', db);
  const user1Unread = user1Notifs.notifications.filter((n) => !n.is_read).length;
  assert.equal(user1Unread, 0, 'User 1 must have 0 unread notifications after markAllAsRead');

  // User 2 unread notification is preserved untouched
  const user2Notifs = await fetchUserNotifications('user-002', db);
  assert.equal(user2Notifs.notifications[0].is_read, false, 'User 2 notifications must not be affected');
});

test('5. Security & Isolation: Only counts notifications belonging to authenticated user', async () => {
  const db = createMockNotificationDatabase({
    initialNotifications: [
      { id: 'n1', user_id: 'admin-001', title: 'Admin Alert', is_read: false },
      { id: 'n2', user_id: 'tech-001', title: 'IT Support Assignment', is_read: false },
      { id: 'n3', user_id: 'enduser-001', title: 'Password Reset', is_read: false },
    ],
  });

  // Fetch as admin-001
  const adminRes = await fetchUserNotifications('admin-001', db);
  assert.equal(adminRes.notifications.length, 1);
  assert.equal(adminRes.notifications[0].id, 'n1');

  // Fetch as tech-001
  const techRes = await fetchUserNotifications('tech-001', db);
  assert.equal(techRes.notifications.length, 1);
  assert.equal(techRes.notifications[0].id, 'n2');

  // Fetch as unauthenticated / null
  const emptyRes = await fetchUserNotifications(null, db);
  assert.equal(emptyRes.notifications.length, 0, 'Unauthenticated user gets 0 notifications');

  // Verify normalizeNotification helper
  const normalized = normalizeNotification({
    id: 'n-raw-1',
    user_id: 'user-001',
    is_read: false,
    ticket_id: 't-123',
    title: 'Test',
  });
  assert.equal(normalized.read, false);
  assert.equal(normalized.is_read, false);
  assert.equal(normalized.ticketId, 't-123');

  // Verify deleteNotification helper
  const delRes = await deleteNotification('n1', 'admin-001', db);
  assert.equal(delRes.success, true);
});

test('6. Realtime Subscription: subscribeToNotificationChanges registers table listener', async () => {
  const db = createMockNotificationDatabase();
  let changeFired = false;

  const unsubscribe = subscribeToNotificationChanges(
    () => {
      changeFired = true;
    },
    { channelPrefix: 'test-notifs', filter: 'user_id=eq.7c9e6679-7425-40de-944b-e07fc1f90ae7', debounceMs: 10 },
    db
  );

  const channels = db._getStore().channels;
  assert.equal(channels.length, 1, 'Must register exactly 1 realtime channel');
  assert.match(channels[0].name, /^test-notifs-/);
  assert.equal(channels[0].handlers[0].config.table, 'notifications');
  assert.equal(channels[0].handlers[0].config.filter, 'user_id=eq.7c9e6679-7425-40de-944b-e07fc1f90ae7');

  // Invoke channel callback
  channels[0].handlers[0].callback({ eventType: 'INSERT' });
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(changeFired, true, 'Callback must fire on realtime table event');

  // Cleanup
  unsubscribe();
  assert.equal(db._getStore().channels.length, 0, 'Unsubscribe must clean up the realtime channel');
});

test('7. Topbar Bell Indicator Across All 4 Roles: Super Admin, Admin, IT Support, End User', () => {
  const topbarPath = path.join(rootDir, 'src/components/layout/Topbar.jsx');
  assert.ok(fs.existsSync(topbarPath), 'Topbar.jsx must exist');
  const content = fs.readFileSync(topbarPath, 'utf8');

  // Role routing
  assert.match(content, /case 'super_admin':\s*return '\/super-admin\/notifications'/, 'Super Admin links to /super-admin/notifications');
  assert.match(content, /case 'admin':\s*return '\/admin\/notifications'/, 'Admin links to /admin/notifications');
  assert.match(content, /case 'it_support':\s*return '\/it-support\/notifications'/, 'IT Support links to /it-support/notifications');
  assert.match(content, /default:\s*return '\/notifications'/, 'End User links to /notifications');

  const dropdownPath = path.join(rootDir, 'src/components/notifications/NotificationDropdown.jsx');
  const dropdownContent = fs.readFileSync(dropdownPath, 'utf8');

  // Indicator condition
  assert.match(content, /unreadCount=\{unreadNotificationCount\}/, 'Topbar passes unreadNotificationCount to NotificationDropdown');
  assert.match(dropdownContent, /unreadCount\s*>\s*0/, 'Red indicator must strictly depend on unreadCount > 0');
  assert.match(dropdownContent, /data-testid="notification-unread-dot"/, 'Must provide accessible unread indicator marker');
  assert.match(dropdownContent, /bg-\[#ed1c24\]/, 'Red indicator must use Linaheim primary red #ed1c24');
  assert.match(dropdownContent, /rounded-full/, 'Red indicator must be circular badge');

  // No automatic mark-as-read on bell click
  assert.doesNotMatch(content, /onClick=.*markAsRead/, 'Must NOT mark notifications read merely by clicking the bell link');
});

test('8. End User and IT Support Views: Mark as read on opening or explicit toggle', () => {
  const endUserNotifsPath = path.join(rootDir, 'src/pages/end-user/Notifications.jsx');
  const itNotifsPath = path.join(rootDir, 'src/pages/it-support/ITSupportNotifications.jsx');

  const endUserContent = fs.readFileSync(endUserNotifsPath, 'utf8');
  const itContent = fs.readFileSync(itNotifsPath, 'utf8');

  const cardPath = path.join(rootDir, 'src/components/notifications/NotificationItemCard.jsx');
  const cardContent = fs.readFileSync(cardPath, 'utf8');

  // Shared NotificationItemCard handles click-to-read and toggle
  assert.match(cardContent, /onMarkRead\(notification\.id\)/, 'Notification card marks notification as read when viewing ticket');
  assert.match(cardContent, /onToggleRead\(notification\.id\)/, 'Notification card allows toggling read status');

  // End User / Admin / Super Admin page
  assert.match(endUserContent, /onMarkRead=\{markAsRead\}/, 'Notifications page wires markAsRead');
  assert.match(endUserContent, /onToggleRead=\{toggleRead\}/, 'Notifications page wires toggleRead');
  assert.match(endUserContent, /markAllAsRead/, 'Notifications page provides markAllAsRead action');

  // IT Support page
  assert.match(itContent, /onMarkRead=\{markAsRead\}/, 'IT Support page wires markAsRead');
  assert.match(itContent, /onToggleRead=\{toggleRead\}/, 'IT Support page wires toggleRead');
  assert.match(itContent, /markAllAsRead/, 'IT Support page provides markAllAsRead action');
  assert.match(itContent, /useHelpdesk/, 'IT Support page integrates with shared HelpdeskContext for bell synchronization');
});

test('9. Browser Refresh Persistence: Context synchronizes Supabase state and scoped storage', () => {
  const contextPath = path.join(rootDir, 'src/context/HelpdeskContext.jsx');
  const content = fs.readFileSync(contextPath, 'utf8');

  // Scoped localStorage cache
  assert.match(content, /getScopedNotifKey/, 'HelpdeskContext must scope notifications cache per user ID');
  assert.match(content, /linaheim_notifications_\$\{.*(id|userId)\}/, 'Must key storage with authenticated user ID');

  // Supabase persistence on read status actions
  assert.match(content, /markNotificationAsRead\(notificationId/, 'markAsRead must persist status change to Supabase');
  assert.match(content, /markAllNotificationsAsRead\(authProfile\.id/, 'markAllAsRead must persist status change to Supabase');

  // Realtime subscription
  assert.match(content, /subscribeToNotificationChanges/, 'HelpdeskContext must subscribe to realtime notifications');
});
