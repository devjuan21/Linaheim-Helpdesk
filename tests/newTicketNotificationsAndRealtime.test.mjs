import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  getNotificationCategoryMeta,
  getNotificationTicketsListPath,
  normalizeNotification,
  fetchUserNotifications,
} from '../src/services/notificationService.js';

const projectRoot = path.resolve(import.meta.dirname, '..');

test('1. notificationService classifies New Ticket, Ticket Assigned, Updated, and Resolution categories', () => {
  assert.equal(getNotificationCategoryMeta('ticket_created').label, 'New Ticket');
  assert.equal(getNotificationCategoryMeta('ticket_assigned').label, 'Ticket Assigned');
  assert.equal(getNotificationCategoryMeta('ticket_updated').label, 'Ticket Updated');
  assert.equal(
    getNotificationCategoryMeta('ticket_resolved', 'Ticket #TKT-000012 Resolved - Confirmation Needed').label,
    'Resolution Ready for Review'
  );
  assert.equal(
    getNotificationCategoryMeta('ticket_resolved', 'Ticket Confirmed & Resolved').label,
    'Resolution Confirmed'
  );
  assert.equal(
    getNotificationCategoryMeta('ticket_reopened').label,
    'Resolution Rejected / Reopened'
  );
});

test('2. fetchUserNotifications enriches ticket_number, subject, requester_name, and category via ticket_categories', async () => {
  const mockClient = {
    from: () => {
      const builder = {
        select: () => builder,
        eq: () => builder,
        order: async () => ({
          data: [
            {
              id: 'notif-1',
              user_id: 'admin-1',
              ticket_id: 'tkt-1',
              title: 'New Support Ticket Submitted',
              message: 'A new support ticket TKT-000015 has been submitted by John Vee Perez.',
              type: 'ticket_created',
              is_read: false,
              created_at: '2026-12-04T05:30:00Z',
              tickets: {
                id: 'tkt-1',
                ticket_number: 'TKT-000015',
                subject: 'Printer offline',
                priority: 'High',
                status: 'New',
                requester_id: 'user-1',
                requester_name: 'John Vee Perez',
                created_at: '2026-12-04T05:30:00Z',
                ticket_categories: { name: 'Printer' },
              },
            },
          ],
          error: null,
        }),
      };
      return builder;
    },
  };

  const res = await fetchUserNotifications('admin-1', mockClient);
  assert.equal(res.error, null);
  assert.equal(res.notifications.length, 1);
  assert.equal(res.notifications[0].categoryMeta.label, 'New Ticket');
  assert.equal(res.notifications[0].ticket.ticket_number, 'TKT-000015');
  assert.equal(res.notifications[0].ticket.category, 'Printer');
  assert.equal(res.notifications[0].is_read, false);
});

test('3. normalizeNotification defaults null/false is_read to unread', () => {
  const n = normalizeNotification({
    id: 'n-1',
    user_id: 'u-1',
    ticket_id: 't-1',
    title: 'New Support Ticket Submitted',
    message: 'Test',
    type: 'ticket_created',
    is_read: false,
  });
  assert.equal(n.is_read, false);
  assert.equal(n.read, false);
});

test('4. Database migration 33 creates idempotency unique index, notifies Admin & Super Admin, and excludes IT Support', () => {
  const sql = fs.readFileSync(
    path.join(projectRoot, 'database/supabase/33_new_ticket_notifications_and_idempotency.sql'),
    'utf8'
  );
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS ux_notifications_user_ticket_created/);
  assert.match(sql, /ON CONFLICT \(user_id, ticket_id, type\)/);
  assert.match(sql, /r\.slug = 'super_admin'/);
  assert.match(sql, /r\.slug = 'admin'/);
  assert.ok(!sql.includes("r.slug = 'it_support'"), 'IT Support must not be notified on unassigned ticket creation');
  assert.match(sql, /New Support Ticket Submitted/);
  assert.match(sql, /supabase_realtime/);
});

test('5. HelpdeskContext, ToastContext, Topbar, NotificationDropdown, and Notifications pages implement real-time toasts, unread badge, and side panel', () => {
  const ctxSrc = fs.readFileSync(path.join(projectRoot, 'src/context/HelpdeskContext.jsx'), 'utf8');
  const toastSrc = fs.readFileSync(path.join(projectRoot, 'src/context/ToastContext.jsx'), 'utf8');
  const topbarSrc = fs.readFileSync(path.join(projectRoot, 'src/components/layout/Topbar.jsx'), 'utf8');
  const dropSrc = fs.readFileSync(path.join(projectRoot, 'src/components/notifications/NotificationDropdown.jsx'), 'utf8');
  const layoutSrc = fs.readFileSync(path.join(projectRoot, 'src/components/layout/EndUserLayout.jsx'), 'utf8');

  assert.match(ctxSrc, /shownToastIdsRef/);
  assert.match(ctxSrc, /triggerToasts/);
  assert.match(ctxSrc, /openTicketDrawer/);
  assert.match(toastSrc, /actionLabel/);
  assert.match(toastSrc, /dedupeKey/);
  assert.match(topbarSrc, /NotificationDropdown/);
  assert.match(topbarSrc, /onOpenTicket=\{openTicketDrawer\}/);
  assert.match(dropSrc, /unreadCount > 99 \? '99\+' : unreadCount/);
  assert.match(layoutSrc, /getNotificationTicketsListPath/);
});

test('6. Clicking a notification routes to the role All Tickets page with ?openTicket=<id> and auto-opens TicketDetailDrawer after load', () => {
  assert.equal(
    getNotificationTicketsListPath({ ticket_id: 'tkt-abc' }, 'super_admin'),
    '/super-admin/tickets?openTicket=tkt-abc'
  );
  assert.equal(
    getNotificationTicketsListPath({ ticket_id: 'tkt-abc' }, 'admin'),
    '/admin/tickets?openTicket=tkt-abc'
  );
  assert.equal(
    getNotificationTicketsListPath({ ticket_id: 'tkt-abc' }, 'it_support'),
    '/it-support/tickets?openTicket=tkt-abc'
  );
  assert.equal(
    getNotificationTicketsListPath({ ticket_id: 'tkt-abc' }, 'end_user'),
    '/my-tickets?openTicket=tkt-abc'
  );

  for (const page of [
    'src/pages/admin/AdminTicketManagement.jsx',
    'src/pages/it-support/ITSupportTickets.jsx',
    'src/pages/end-user/MyTickets.jsx',
  ]) {
    const src = fs.readFileSync(path.join(projectRoot, page), 'utf8');
    assert.match(src, /searchParams\.get\('openTicket'\)/, `${page} should read ?openTicket=`);
    assert.match(src, /nextParams\.delete\('openTicket'\)/, `${page} should clean up ?openTicket= after opening`);
    assert.match(src, /setSelectedTicketId\(openTicketId\)/, `${page} should open TicketDetailDrawer with exact ticket ID`);
  }
});
