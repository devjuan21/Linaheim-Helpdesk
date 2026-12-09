import { supabase } from '../utils/supabase.js';

const NOTIFICATION_CATEGORIES = {
  ticket_created: { label: 'New Ticket', tone: 'brand' },
  ticket_assigned: { label: 'Ticket Assigned', tone: 'info' },
  ticket_reassigned: { label: 'Ticket Assigned', tone: 'info' },
  status_changed: { label: 'Ticket Updated', tone: 'neutral' },
  ticket_status_changed: { label: 'Ticket Updated', tone: 'neutral' },
  ticket_updated: { label: 'Ticket Updated', tone: 'neutral' },
  ticket_resolved: { label: 'Resolution Confirmed', tone: 'success' },
  resolution_confirmed: { label: 'Resolution Confirmed', tone: 'success' },
  ticket_closed: { label: 'Resolution Confirmed', tone: 'success' },
  ticket_pending_resolution: { label: 'Resolution Ready for Review', tone: 'warning' },
  pending_resolution: { label: 'Resolution Ready for Review', tone: 'warning' },
  priority_changed: { label: 'Ticket Updated', tone: 'warning' },
  ticket_priority_changed: { label: 'Ticket Updated', tone: 'warning' },
  attachment_uploaded: { label: 'Ticket Updated', tone: 'info' },
  ticket_attachment_added: { label: 'Ticket Updated', tone: 'info' },
  ticket_reopened: { label: 'Resolution Rejected / Reopened', tone: 'warning' },
  reply_received: { label: 'New Reply', tone: 'info' },
  new_reply: { label: 'New Reply', tone: 'info' },
  internal_note: { label: 'Internal Work Note', tone: 'warning' },
  internal_work_note: { label: 'Internal Work Note', tone: 'warning' },
  password_reset_request: { label: 'Password Reset Request', tone: 'warning' },
  password_reset_requested: { label: 'Password Reset Request', tone: 'warning' },
  password_reset_completed: { label: 'Password Reset Completed', tone: 'success' },
  password_reset_processed: { label: 'Password Reset Completed', tone: 'success' },
  password_reset_executed: { label: 'Password Reset Completed', tone: 'success' },
  account_created: { label: 'Account Created', tone: 'success' },
  account_provisioned: { label: 'Account Created', tone: 'success' },
  account_updated: { label: 'Account Updated', tone: 'neutral' },
  role_changed: { label: 'Account Updated', tone: 'neutral' },
  account_status_changed: { label: 'Account Updated', tone: 'neutral' },
  account_deactivated: { label: 'Account Deactivated', tone: 'danger' },
  kb_updated: { label: 'Knowledge Base Updated', tone: 'info' },
  knowledge_base_updated: { label: 'Knowledge Base Updated', tone: 'info' },
  system_announcement: { label: 'System Announcement', tone: 'neutral' },
  info: { label: 'System Notice', tone: 'neutral' },
};

/**
 * Returns the category label and visual tone strictly from the stored notification event type
 * (distinguishing technician pending-resolution requests from confirmed resolutions).
 */
export function getNotificationCategoryMeta(type, title = '') {
  const key = String(type || 'info').toLowerCase().trim();
  const titleLower = String(title || '').toLowerCase();
  if (
    key === 'ticket_resolved' &&
    (titleLower.includes('confirmation needed') ||
      titleLower.includes('confirmation required') ||
      titleLower.includes('ready for review'))
  ) {
    return { label: 'Resolution Ready for Review', tone: 'warning' };
  }
  if (NOTIFICATION_CATEGORIES[key]) {
    return NOTIFICATION_CATEGORIES[key];
  }
  const formatted = key
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
  return { label: formatted || 'System Notice', tone: 'neutral' };
}

/**
 * Resolves the role-appropriate target route for a notification.
 */
export function getNotificationTargetRoute(notification, role) {
  const ticketId = notification?.ticket_id || notification?.ticketId;
  if (ticketId) {
    switch (role) {
      case 'super_admin':
        return `/super-admin/tickets/${ticketId}`;
      case 'admin':
        return `/admin/tickets/${ticketId}`;
      case 'it_support':
        return `/it-support/tickets/${ticketId}`;
      default:
        return `/my-tickets/${ticketId}`;
    }
  }
  return null;
}

/**
 * Maps a notification record to its floating toast style ('brand' | 'success' | 'warning' | 'info').
 */
export function getNotificationToastType(notification) {
  const key = String(notification?.type || 'info').toLowerCase().trim();
  const titleLower = String(notification?.title || '').toLowerCase();
  if (key === 'ticket_created' || key === 'ticket_reopened') {
    return 'brand';
  }
  if (
    key === 'ticket_pending_resolution' ||
    key === 'pending_resolution' ||
    (key === 'ticket_resolved' &&
      (titleLower.includes('confirmation needed') || titleLower.includes('ready')))
  ) {
    return 'warning';
  }
  if (key === 'ticket_resolved' || key === 'resolution_confirmed' || key === 'ticket_closed') {
    return 'success';
  }
  return 'info';
}

/**
 * Resolves the role-appropriate All Tickets list route with ?openTicket=<id>
 * so clicking a notification or toast navigates to All Tickets and opens the ticket side panel.
 */
export function getNotificationTicketsListPath(notification, role) {
  const ticketId = notification?.ticket_id || notification?.ticketId;
  if (!ticketId) return null;
  const encoded = encodeURIComponent(ticketId);

  switch (role) {
    case 'super_admin':
      return `/super-admin/tickets?openTicket=${encoded}`;
    case 'admin':
      return `/admin/tickets?openTicket=${encoded}`;
    case 'it_support':
      return `/it-support/tickets?openTicket=${encoded}`;
    default:
      return `/my-tickets?openTicket=${encoded}`;
  }
}

/**
 * Formats a notification timestamp into a concise relative string
 * (e.g. "Just now", "5 minutes ago", "Yesterday", or "Nov 12, 2026").
 */
export function formatRelativeNotificationTime(timestamp, now = new Date()) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';

  const diffMs = now.getTime() - date.getTime();
  if (diffMs < 60 * 1000) return 'Just now';

  const diffMins = Math.floor(diffMs / (60 * 1000));
  if (diffMins < 60) {
    return `${diffMins} ${diffMins === 1 ? 'minute' : 'minutes'} ago`;
  }

  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24 && date.toDateString() === now.toDateString()) {
    return `${diffHours} ${diffHours === 1 ? 'hour' : 'hours'} ago`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) {
    return 'Yesterday';
  }

  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * Groups notifications into Today, Yesterday, and Earlier buckets.
 */
export function groupNotificationsByDate(notifications = [], now = new Date()) {
  const list = Array.isArray(notifications) ? notifications : [];
  const todayStr = now.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const yesterdayStr = yesterday.toDateString();

  const groups = {
    Today: [],
    Yesterday: [],
    Earlier: [],
  };

  for (const item of list) {
    if (!item) continue;
    const rawTs = item.created_at || item.timestamp;
    const d = rawTs ? new Date(rawTs) : null;
    if (!d || Number.isNaN(d.getTime())) {
      groups.Earlier.push(item);
      continue;
    }
    const itemDateStr = d.toDateString();
    if (itemDateStr === todayStr) {
      groups.Today.push(item);
    } else if (itemDateStr === yesterdayStr) {
      groups.Yesterday.push(item);
    } else {
      groups.Earlier.push(item);
    }
  }

  return [
    { label: 'Today', items: groups.Today },
    { label: 'Yesterday', items: groups.Yesterday },
    { label: 'Earlier', items: groups.Earlier },
  ].filter((g) => g.items.length > 0);
}

/**
 * Normalizes a database notification record to a standard UI model.
 */
export function normalizeNotification(n) {
  if (!n) return null;
  const isRead = Boolean(n.is_read || n.read);
  const ticketId = n.ticket_id || n.ticketId || null;
  const createdAt = n.created_at || n.timestamp || new Date().toISOString();
  const type = n.type || 'info';
  const ticket = n.tickets || n.ticket || null;

  return {
    id: n.id,
    user_id: n.user_id,
    ticket_id: ticketId,
    ticketId,
    title: n.title || 'Notification',
    message: n.message || '',
    type,
    categoryMeta: getNotificationCategoryMeta(type, n.title),
    ticket: ticket
      ? {
          id: ticket.id || ticketId,
          ticket_number: ticket.ticket_number || null,
          subject: ticket.subject || null,
          category: ticket.ticket_categories?.name || ticket.category || null,
          priority: ticket.priority || null,
          status: ticket.status || null,
          requester_id: ticket.requester_id || null,
          requester_name: ticket.requester_name || null,
          created_at: ticket.created_at || null,
        }
      : null,
    is_read: isRead,
    read: isRead,
    created_at: createdAt,
    timestamp: createdAt,
  };
}

/**
 * Fetches all notifications belonging to a specific authenticated user,
 * enriched with related ticket metadata when available.
 */
export async function fetchUserNotifications(userId, client = supabase) {
  if (!userId) return { notifications: [], error: null };

  try {
    let result = await client
      .from('notifications')
      .select(`
        *,
        tickets:ticket_id (
          id,
          ticket_number,
          subject,
          priority,
          status,
          requester_id,
          requester_name,
          created_at,
          ticket_categories(name)
        )
      `)
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (result.error) {
      // Fallback to base table select if relational join is unavailable
      result = await client
        .from('notifications')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });
    }

    if (result.error) {
      return { notifications: [], error: result.error.message };
    }

    const normalized = (result.data || []).map(normalizeNotification).filter(Boolean);
    return { notifications: normalized, error: null };
  } catch (err) {
    return { notifications: [], error: err.message || 'Failed to fetch notifications.' };
  }
}

/**
 * Marks a single notification as read or unread in the database.
 */
export async function markNotificationAsRead(notificationId, isRead = true, userId = null, client = supabase) {
  if (!notificationId) return { success: false, error: 'Notification ID required' };

  try {
    let query = client
      .from('notifications')
      .update({ is_read: Boolean(isRead) })
      .eq('id', notificationId);

    if (userId) {
      query = query.eq('user_id', userId);
    }

    const { error } = await query;
    return { success: !error, error: error?.message || null };
  } catch (err) {
    return { success: false, error: err.message || 'Failed to update notification status.' };
  }
}

/**
 * Marks all notifications for a specific user as read in the database.
 */
export async function markAllNotificationsAsRead(userId, client = supabase) {
  if (!userId) return { success: false, error: 'User ID required' };

  try {
    const { error } = await client
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', userId)
      .eq('is_read', false);

    return { success: !error, error: error?.message || null };
  } catch (err) {
    return { success: false, error: err.message || 'Failed to mark all notifications as read.' };
  }
}

/**
 * Deletes a notification from the database.
 */
export async function deleteNotification(notificationId, userId = null, client = supabase) {
  if (!notificationId) return { success: false, error: 'Notification ID required' };

  try {
    let query = client.from('notifications').delete().eq('id', notificationId);
    if (userId) {
      query = query.eq('user_id', userId);
    }
    const { error } = await query;
    return { success: !error, error: error?.message || null };
  } catch (err) {
    return { success: false, error: err.message || 'Failed to delete notification.' };
  }
}
