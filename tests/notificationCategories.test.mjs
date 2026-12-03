import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  getNotificationCategoryMeta,
  getNotificationTargetRoute,
  normalizeNotification,
  fetchUserNotifications,
} from '../src/services/notificationService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

test('1. Maps stored notification event types to distinct categories without guessing from message', () => {
  assert.equal(getNotificationCategoryMeta('ticket_created').label, 'Ticket Created');
  assert.equal(getNotificationCategoryMeta('ticket_assigned').label, 'Ticket Assigned');
  assert.equal(getNotificationCategoryMeta('ticket_reassigned').label, 'Ticket Reassigned');
  assert.equal(getNotificationCategoryMeta('status_changed').label, 'Ticket Status Updated');
  assert.equal(getNotificationCategoryMeta('ticket_resolved').label, 'Ticket Resolved');
  assert.equal(getNotificationCategoryMeta('resolution_confirmed').label, 'Resolution Confirmed');
  assert.equal(getNotificationCategoryMeta('ticket_reopened').label, 'Ticket Reopened');
  assert.equal(getNotificationCategoryMeta('reply_received').label, 'New Reply');
  assert.equal(getNotificationCategoryMeta('internal_note').label, 'Internal Work Note');
  assert.equal(getNotificationCategoryMeta('password_reset_request').label, 'Password Reset Request');
  assert.equal(getNotificationCategoryMeta('password_reset_processed').label, 'Password Reset Completed');
  assert.equal(getNotificationCategoryMeta('account_provisioned').label, 'Account Created');
  assert.equal(getNotificationCategoryMeta('account_deactivated').label, 'Account Deactivated');
  assert.equal(getNotificationCategoryMeta('kb_updated').label, 'Knowledge Base Updated');
  assert.equal(getNotificationCategoryMeta('system_announcement').label, 'System Announcement');
});

test('2. Resolves role-appropriate target routes for all four roles', () => {
  const notif = { ticket_id: 'tkt-123' };
  assert.equal(getNotificationTargetRoute(notif, 'super_admin'), '/super-admin/tickets/tkt-123');
  assert.equal(getNotificationTargetRoute(notif, 'admin'), '/admin/tickets/tkt-123');
  assert.equal(getNotificationTargetRoute(notif, 'it_support'), '/it-support/tickets/tkt-123');
  assert.equal(getNotificationTargetRoute(notif, 'end_user'), '/my-tickets/tkt-123');
  assert.equal(getNotificationTargetRoute({ ticket_id: null }, 'end_user'), null);
});

test('3. fetchUserNotifications enriches notifications with genuine ticket metadata and falls back safely', async () => {
  const mockClient = {
    from() {
      const chain = {
        select() { return chain; },
        eq() { return chain; },
        order() {
          return Promise.resolve({
            data: [
              {
                id: 'n-1',
                user_id: 'u-1',
                ticket_id: 't-1',
                title: 'New ticket submitted',
                message: 'Danica Mae Lacasa submitted a new password reset request.',
                type: 'ticket_created',
                is_read: false,
                created_at: '2026-12-01T08:00:00Z',
                tickets: {
                  id: 't-1',
                  ticket_number: 'TKT-000011',
                  subject: 'Password Change Request',
                  category: 'Account/Access',
                  priority: 'Medium',
                  status: 'New',
                  requester_name: 'Danica Mae Lacasa',
                },
              },
            ],
            error: null,
          });
        },
      };
      return chain;
    },
  };

  const res = await fetchUserNotifications('u-1', mockClient);
  assert.equal(res.error, null);
  assert.equal(res.notifications.length, 1);
  assert.equal(res.notifications[0].categoryMeta.label, 'Ticket Created');
  assert.equal(res.notifications[0].ticket.ticket_number, 'TKT-000011');
  assert.equal(res.notifications[0].ticket.requester_name, 'Danica Mae Lacasa');
  assert.equal(res.notifications[0].is_read, false);

  const norm = normalizeNotification(res.notifications[0]);
  assert.equal(norm.categoryMeta.label, 'Ticket Created');
});

test('4. Shared NotificationItemCard & role pages render category badges without text truncation', () => {
  const cardSrc = fs.readFileSync(path.join(projectRoot, 'src/components/notifications/NotificationItemCard.jsx'), 'utf8');
  assert.match(cardSrc, /categoryMeta\.label/);
  assert.match(cardSrc, /whitespace-normal break-words/);
  assert.match(cardSrc, /View Ticket/);
  assert.match(cardSrc, /Unread/);

  const userNotifSrc = fs.readFileSync(path.join(projectRoot, 'src/pages/end-user/Notifications.jsx'), 'utf8');
  assert.match(userNotifSrc, /NotificationItemCard/);
  assert.match(userNotifSrc, /All Categories/);

  const techNotifSrc = fs.readFileSync(path.join(projectRoot, 'src/pages/it-support/ITSupportNotifications.jsx'), 'utf8');
  assert.match(techNotifSrc, /NotificationItemCard/);
  assert.match(techNotifSrc, /All Categories/);
});
