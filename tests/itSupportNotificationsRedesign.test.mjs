import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  formatRelativeNotificationTime,
  groupNotificationsByDate,
  getNotificationCategoryMeta,
  getNotificationTargetRoute,
} from '../src/services/notificationService.js';

const rootDir = path.resolve('.');

test('1. formatRelativeNotificationTime formats Just now, minutes ago, Yesterday, and older dates', () => {
  const now = new Date('2026-12-02T14:00:00.000+08:00');
  assert.equal(formatRelativeNotificationTime('2026-12-02T13:59:30.000+08:00', now), 'Just now');
  assert.equal(formatRelativeNotificationTime('2026-12-02T13:55:00.000+08:00', now), '5 minutes ago');
  assert.equal(formatRelativeNotificationTime('2026-12-01T10:00:00.000+08:00', now), 'Yesterday');
  assert.equal(formatRelativeNotificationTime('2026-11-12T09:00:00.000+08:00', now), 'Nov 12, 2026');
});

test('2. groupNotificationsByDate groups items into Today, Yesterday, and Earlier', () => {
  const now = new Date('2026-12-02T14:00:00.000+08:00');
  const groups = groupNotificationsByDate(
    [
      { id: '1', created_at: '2026-12-02T10:00:00.000+08:00' },
      { id: '2', created_at: '2026-12-01T15:00:00.000+08:00' },
      { id: '3', created_at: '2026-11-20T09:00:00.000+08:00' },
    ],
    now
  );

  assert.equal(groups.length, 3);
  assert.equal(groups[0].label, 'Today');
  assert.equal(groups[0].items.length, 1);
  assert.equal(groups[1].label, 'Yesterday');
  assert.equal(groups[2].label, 'Earlier');
});

test('3. IT Support notification types and target route resolve cleanly', () => {
  for (const type of [
    'ticket_assigned',
    'ticket_reassigned',
    'new_reply',
    'internal_work_note',
    'priority_changed',
    'status_changed',
    'attachment_uploaded',
    'ticket_pending_resolution',
    'resolution_confirmed',
    'ticket_reopened',
    'ticket_closed',
    'password_reset_request',
  ]) {
    const meta = getNotificationCategoryMeta(type);
    assert.ok(meta.label && meta.tone, `Missing meta for ${type}`);
  }

  assert.equal(
    getNotificationTargetRoute({ ticket_id: 'abc-123' }, 'it_support'),
    '/it-support/tickets/abc-123'
  );
  assert.equal(getNotificationTargetRoute({ ticket_id: null }, 'it_support'), null);
});

test('4. Topbar, NotificationDropdown, and ITSupportNotifications implement required UI & behaviors', () => {
  const topbarSrc = fs.readFileSync(path.join(rootDir, 'src/components/layout/Topbar.jsx'), 'utf8');
  assert.ok(topbarSrc.includes("role === 'it_support'"));
  assert.ok(topbarSrc.includes('NotificationDropdown'));

  const dropdownSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/notifications/NotificationDropdown.jsx'),
    'utf8'
  );
  assert.ok(dropdownSrc.includes('Mark all as read'));
  assert.ok(dropdownSrc.includes('View all notifications'));
  assert.ok(dropdownSrc.includes('No notifications yet'));
  assert.ok(dropdownSrc.includes('Retry'));

  const pageSrc = fs.readFileSync(
    path.join(rootDir, 'src/pages/it-support/ITSupportNotifications.jsx'),
    'utf8'
  );
  assert.ok(pageSrc.includes('groupNotificationsByDate'));
  assert.ok(pageSrc.includes('aria-label="Search notifications"'));
  assert.ok(pageSrc.includes('Show older notifications'));
  assert.ok(pageSrc.includes('Mark all as read'));
});
