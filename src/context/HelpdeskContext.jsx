import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { HelpdeskContext } from './HelpdeskContextInstance';
import { useAuth } from './useAuth';
import { useToast } from './useToast';
import { supabase } from '../utils/supabase';
import {
  subscribeToTicketChanges,
  subscribeToTicketMessages,
  subscribeToTicketActivity,
  subscribeToNotificationChanges,
  subscribeToRealtimeStatus,
  getRealtimeStatus,
  resetRealtimeHub,
} from '../services/realtimeService';
import {
  fetchUserNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteNotification,
  normalizeNotification,
  getNotificationTicketsListPath,
  getNotificationToastType,
} from '../services/notificationService';

const LEGACY_SEED_IDS = new Set(['HD-1001', 'HD-1002', 'HD-1003', 'HD-1004']);
const TEST_DEMO_EMAILS = new Set([
  'maria.santos@linaheim.com',
  'juan.delacruz@linaheim.com',
  'john@example.com',
  'test@linaheim.com',
  'enduser@linaheim.com',
  'employee.one@linaheim.com',
  'employee@linaheim.com',
  'user1@linaheim.com',
  'jane.requester@linaheim.com',
]);

export function normalizeDatabaseTicket(row) {
  if (!row) return null;
  const ticketNumber = row.ticket_number || row.ticketId || row.id;
  const publicMessages = Array.isArray(row.ticket_messages)
    ? row.ticket_messages.filter((m) => !m.is_internal)
    : [];
  const latestResolutionMsg = [...publicMessages]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .find((m) => String(m.body || '').trim().startsWith('Resolution Summary:'));
  const extractedResolutionSummary = latestResolutionMsg
    ? String(latestResolutionMsg.body).replace(/^Resolution Summary:\s*/i, '').trim()
    : row.resolutionSummary || null;
  const assigneeName = row.assignee
    ? `${row.assignee.first_name || ''} ${row.assignee.last_name || ''}`.trim()
    : null;

  return {
    id: ticketNumber,
    uuid: row.id,
    ticketId: ticketNumber,
    ticket_number: row.ticket_number || ticketNumber,
    subject: row.subject || '',
    description: row.description || '',
    category: row.ticket_categories?.name || row.category || 'General',
    subcategory: row.ticket_subcategories?.name || row.subcategory || '',
    priority: row.priority || 'Medium',
    status: row.status || 'New',
    assigned_to: row.assigned_to || null,
    previous_assigned_to: row.previous_assigned_to || null,
    return_reason: row.return_reason || null,
    returned_at: row.returned_at || null,
    return_count: Number(row.return_count || 0),
    technicianName: assigneeName || latestResolutionMsg?.author_name || row.technicianName || 'IT Support Technician',
    resolutionSummary: extractedResolutionSummary,
    resolvedAt: row.resolved_at || row.resolvedAt || latestResolutionMsg?.created_at || null,
    confirmed_at: row.confirmed_at || null,
    confirmed_by: row.confirmed_by || null,
    createdAt: row.created_at || row.createdAt || new Date().toISOString(),
    updatedAt: row.updated_at || row.updatedAt || row.created_at || new Date().toISOString(),
    requester: {
      name: row.requester_name || row.requester?.name || 'Employee',
      email: row.requester_email || row.requester?.email || '',
      department: row.departments?.name || row.requester?.department || 'General',
      company: row.requester?.company || 'Linaheim Corporate',
    },
    conversation: Array.isArray(row.ticket_messages)
      ? row.ticket_messages
          .filter((m) => !m.is_internal)
          .map((m) => ({
            id: m.id,
            author: m.author_name || 'Support',
            text: m.body,
            timestamp: m.created_at,
            isStaff: m.author_role !== 'End User',
          }))
      : row.conversation || [],
    timeline: Array.isArray(row.ticket_activity)
      ? row.ticket_activity.map((a) => ({
          id: String(a.id),
          title: a.activity_type?.replace(/_/g, ' ') || 'Update',
          description: a.description,
          timestamp: a.created_at,
        }))
      : row.timeline || [],
  };
}

export function HelpdeskProvider({ children }) {
  const [tickets, setTickets] = useState(() => {
    try {
      const saved = localStorage.getItem('linaheim_tickets');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          // Purge any legacy hardcoded seed tickets (HD-1001..HD-1004) or demo data
          const cleaned = parsed.filter((t) => {
            if (!t) return false;
            if (LEGACY_SEED_IDS.has(t.id) || LEGACY_SEED_IDS.has(t.ticketId)) return false;
            const reqName = (t.requester?.name || t.requester_name || '').toLowerCase();
            const reqEmail = (t.requester?.email || t.requester_email || '').toLowerCase().trim();
            if (reqName.includes('maria santos') || reqEmail.includes('maria.santos')) return false;
            if (TEST_DEMO_EMAILS.has(reqEmail) || reqEmail.endsWith('@example.com')) return false;
            return true;
          });
          if (cleaned.length !== parsed.length) {
            localStorage.setItem('linaheim_tickets', JSON.stringify(cleaned));
          }
          return cleaned;
        }
      }
      return [];
    } catch {
      return [];
    }
  });

  const { profile: authProfile, role: authRole, logout: authLogout } = useAuth();
  const [realtimeStatus, setRealtimeStatus] = useState(() => getRealtimeStatus());

  useEffect(() => subscribeToRealtimeStatus(setRealtimeStatus), []);
  const { toast } = useToast();
  const [activeDrawerTicketId, setActiveDrawerTicketId] = useState(null);
  const navigatorRef = useRef(null);
  const shownToastIdsRef = useRef(new Set());
  const hasCompletedInitialNotifLoadRef = useRef(false);

  const registerNavigator = useCallback((navFn) => {
    navigatorRef.current = typeof navFn === 'function' ? navFn : null;
  }, []);

  const openTicketDrawer = useCallback(
    (ticketId, notification = null) => {
      if (!ticketId) return;
      const targetPath = getNotificationTicketsListPath(
        notification || { ticket_id: ticketId },
        authRole
      );
      if (targetPath && typeof navigatorRef.current === 'function') {
        navigatorRef.current(targetPath);
        return;
      }
      setActiveDrawerTicketId(ticketId);
    },
    [authRole]
  );

  const closeTicketDrawer = useCallback(() => {
    setActiveDrawerTicketId(null);
  }, []);
  const [overrideProfile, setOverrideProfile] = useState(null);
  const userProfile = overrideProfile || authProfile || null;
  const setUserProfile = setOverrideProfile;

  // Helper to scope notifications cache by authenticated user ID
  const getScopedNotifKey = useCallback(
    (userId) => (userId ? `linaheim_notifications_${userId}` : 'linaheim_notifications'),
    []
  );

  const [notifications, setNotifications] = useState(() => {
    try {
      const saved = localStorage.getItem('linaheim_notifications');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed
            .filter((n) => !n?.ticketId || !LEGACY_SEED_IDS.has(n.ticketId))
            .map(normalizeNotification)
            .filter(Boolean);
        }
      }
      return [];
    } catch {
      return [];
    }
  });

  // Load seen-toast IDs from sessionStorage when user changes so refresh/reconnect never replays toasts
  useEffect(() => {
    hasCompletedInitialNotifLoadRef.current = false;
    if (!authProfile?.id) {
      shownToastIdsRef.current = new Set();
      return;
    }
    try {
      const raw = sessionStorage.getItem(`linaheim_seen_toast_ids_${authProfile.id}`);
      const parsed = raw ? JSON.parse(raw) : [];
      shownToastIdsRef.current = new Set(Array.isArray(parsed) ? parsed : []);
    } catch {
      shownToastIdsRef.current = new Set();
    }
  }, [authProfile?.id]);

  const persistSeenToastIds = useCallback((userId) => {
    if (!userId) return;
    try {
      const recent = Array.from(shownToastIdsRef.current).slice(-200);
      sessionStorage.setItem(`linaheim_seen_toast_ids_${userId}`, JSON.stringify(recent));
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const markAsRead = useCallback(async (notificationId) => {
    if (!notificationId) return;
    setNotifications((prev) =>
      prev.map((n) => (n.id === notificationId ? { ...n, read: true, is_read: true } : n))
    );
    if (authProfile?.id && !String(notificationId).startsWith('notif-')) {
      try {
        await markNotificationAsRead(notificationId, true, authProfile.id, supabase);
      } catch (err) {
        console.warn('Failed to update notification read status in database:', err);
      }
    }
  }, [authProfile?.id]);

  // Dedicated notifications refresh function
  const refreshNotifications = useCallback(async ({ triggerToasts = false } = {}) => {
    if (!authProfile?.id) {
      setNotifications([]);
      return;
    }
    try {
      const { notifications: data, error } = await fetchUserNotifications(authProfile.id, supabase);
      if (!error && Array.isArray(data)) {
        setNotifications(data);

        if (!hasCompletedInitialNotifLoadRef.current || !triggerToasts) {
          data.forEach((n) => {
            if (n?.id) shownToastIdsRef.current.add(n.id);
          });
          persistSeenToastIds(authProfile.id);
          hasCompletedInitialNotifLoadRef.current = true;
          return;
        }

        const unseenUnread = data.filter(
          (n) => n?.id && !(n.is_read || n.read) && !shownToastIdsRef.current.has(n.id)
        );
        if (unseenUnread.length > 0) {
          unseenUnread.forEach((n) => {
            shownToastIdsRef.current.add(n.id);
            const toastType = getNotificationToastType(n);
            const actionLabel = 'View Ticket';
            toast({
              title: n.title || 'New Notification',
              message: n.message,
              type: toastType,
              duration: 6000,
              dedupeKey: `notif-${n.id}`,
              actionLabel: n.ticket_id ? actionLabel : undefined,
              onAction: n.ticket_id
                ? () => {
                    markAsRead(n.id);
                    openTicketDrawer(n.ticket_id, n);
                  }
                : undefined,
            });
          });
          persistSeenToastIds(authProfile.id);
        }
      }
    } catch {
      // Keep current state if offline
    }
  }, [authProfile?.id, markAsRead, openTicketDrawer, persistSeenToastIds, toast]);

  const refreshUserTickets = useCallback(async () => {
    if (!authProfile?.id) return;
    try {
      const [ticketRes, notifRes] = await Promise.all([
        supabase
          .from('tickets')
          .select(`
            id,
            ticket_number,
            ticket_type,
            support_level,
            subject,
            description,
            priority,
            status,
            requester_id,
            requester_name,
            requester_email,
            assigned_to,
            resolved_at,
            confirmed_at,
            confirmed_by,
            created_at,
            updated_at,
            ticket_categories(name),
            ticket_subcategories(name),
            departments(name),
            assignee:profiles!assigned_to(id, first_name, last_name),
            ticket_messages(id, author_name, author_role, body, is_internal, created_at),
            ticket_activity(id, activity_type, description, created_at)
          `)
          .eq('requester_id', authProfile.id)
          .order('created_at', { ascending: false }),
        fetchUserNotifications(authProfile.id, supabase),
      ]);

      if (!ticketRes.error && Array.isArray(ticketRes.data)) {
        const normalized = ticketRes.data.map(normalizeDatabaseTicket).filter(Boolean);
        setTickets(normalized);
      }

      if (!notifRes.error && Array.isArray(notifRes.notifications)) {
        const mappedNotifs = notifRes.notifications;
        setNotifications(mappedNotifs);
        mappedNotifs.forEach((n) => {
          if (n?.id) shownToastIdsRef.current.add(n.id);
        });
        persistSeenToastIds(authProfile.id);
        hasCompletedInitialNotifLoadRef.current = true;
      }
    } catch {
      // Keep current state if offline
    }
  }, [authProfile?.id]);

  // Load scoped cache whenever authProfile changes
  useEffect(() => {
    if (!authProfile?.id) {
      setNotifications([]);
      resetRealtimeHub();
      return;
    }
    try {
      const scoped = localStorage.getItem(getScopedNotifKey(authProfile.id));
      if (scoped) {
        const parsed = JSON.parse(scoped);
        if (Array.isArray(parsed)) {
          setNotifications(parsed.map(normalizeNotification).filter(Boolean));
        }
      }
    } catch {
      // ignore
    }
  }, [authProfile?.id, getScopedNotifKey]);

  // Always-current callbacks for long-lived Realtime handlers (avoids stale closures AND channel churn)
  const refreshUserTicketsRef = useRef(refreshUserTickets);
  const refreshNotificationsRef = useRef(refreshNotifications);
  useEffect(() => {
    refreshUserTicketsRef.current = refreshUserTickets;
    refreshNotificationsRef.current = refreshNotifications;
  }, [refreshUserTickets, refreshNotifications]);

  useEffect(() => {
    if (!authProfile?.id) {
      setNotifications([]);
      resetRealtimeHub();
      return;
    }

    refreshUserTickets();

    // Callbacks are read through refs so the Realtime channels are created once per user/role and are
    // NOT torn down and rebuilt whenever callback identities change during React renders.
    const unsubscribeTickets = subscribeToTicketChanges(
      () => {
        refreshUserTicketsRef.current();
      },
      { channelPrefix: 'helpdesk-context', filter: `requester_id=eq.${authProfile.id}` }
    );

    // Only End Users need message/activity feeds here (their ticket cards embed them). Staff roles load
    // those through their own ticket-scoped streams, so they skip these broad subscriptions.
    const isEndUserRole = authRole === 'end_user';
    const unsubscribeMessages = isEndUserRole
      ? subscribeToTicketMessages(
          () => {
            refreshUserTicketsRef.current();
          },
          { channelPrefix: 'helpdesk-context-messages', debounceMs: 300 }
        )
      : () => {};

    const unsubscribeActivity = isEndUserRole
      ? subscribeToTicketActivity(
          () => {
            refreshUserTicketsRef.current();
          },
          { channelPrefix: 'helpdesk-context-activity', debounceMs: 300 }
        )
      : () => {};

    const unsubscribeNotifications = subscribeToNotificationChanges(
      (payload) => {
        const isInsert = payload?.eventType === 'INSERT';
        refreshNotificationsRef.current({ triggerToasts: isInsert });
      },
      { channelPrefix: 'helpdesk-notifs', filter: `user_id=eq.${authProfile.id}` }
    );

    return () => {
      unsubscribeTickets();
      unsubscribeMessages();
      unsubscribeActivity();
      unsubscribeNotifications();
    };
  }, [authProfile?.id, authRole]);

  // Sync state to local storage for persistent sessions
  useEffect(() => {
    try {
      localStorage.setItem('linaheim_tickets', JSON.stringify(tickets));
    } catch {
      // ignore storage errors
    }
  }, [tickets]);

  useEffect(() => {
    try {
      if (authProfile?.id) {
        const key = getScopedNotifKey(authProfile.id);
        localStorage.setItem(key, JSON.stringify(notifications));
      }
      localStorage.setItem('linaheim_notifications', JSON.stringify(notifications));
    } catch {
      // ignore storage errors
    }
  }, [notifications, authProfile?.id, getScopedNotifKey]);

  const clearAllLocalTickets = useCallback(() => {
    setTickets([]);
    setNotifications([]);
    try {
      localStorage.removeItem('linaheim_tickets');
      localStorage.removeItem('linaheim_notifications');
      if (authProfile?.id) {
        localStorage.removeItem(getScopedNotifKey(authProfile.id));
      }
    } catch {
      // ignore
    }
  }, [authProfile?.id, getScopedNotifKey]);

  const logout = async () => {
    const currentId = authProfile?.id;
    resetRealtimeHub();
    setUserProfile(null);
    setTickets([]);
    setNotifications([]);
    try {
      localStorage.removeItem('linaheim_user_profile');
      localStorage.removeItem('linaheim_tickets');
      localStorage.removeItem('linaheim_notifications');
      if (currentId) {
        localStorage.removeItem(getScopedNotifKey(currentId));
      }
      sessionStorage.removeItem('linaheim_user_profile');
    } catch {
      // ignore
    }
    if (authLogout) {
      await authLogout();
    }
  };

  // Dynamically computed metrics
  const metrics = useMemo(() => {
    const total = tickets.length;
    const newCount = tickets.filter((t) => t.status === 'New').length;
    const inProgress = tickets.filter((t) => t.status === 'In Progress').length;
    const pendingResolution = tickets.filter((t) => t.status === 'Pending Resolution').length;
    const unresolved = tickets.filter((t) => t.status !== 'Resolved' && t.status !== 'Closed').length;
    const resolved = tickets.filter((t) => t.status === 'Resolved' || t.status === 'Closed').length;

    return {
      total,
      new: newCount,
      inProgress,
      pendingResolution,
      unresolved,
      resolved,
      closed: 0,
    };
  }, [tickets]);

  // Unread notifications count
  const unreadNotificationCount = useMemo(() => {
    return notifications.filter((n) => !n.read && !n.is_read).length;
  }, [notifications]);

  // Ticket creation handler (deduplicates by id and uuid)
  const addTicket = (ticketData) => {
    const normalized = normalizeDatabaseTicket(ticketData) || ticketData;
    if (!normalized) return;
    setTickets((prev) => {
      const filtered = prev.filter(
        (t) =>
          t.id !== normalized.id &&
          (!normalized.uuid || t.uuid !== normalized.uuid)
      );
      return [normalized, ...filtered];
    });

    const newNotif = {
      id: `notif-${Date.now()}`,
      ticketId: normalized.id,
      title: 'Ticket Submitted',
      message: `Your ticket ${normalized.id} ("${normalized.subject}") was created successfully.`,
      type: 'info',
      read: false,
      timestamp: new Date().toISOString(),
    };
    setNotifications((prev) => [newNotif, ...prev]);
  };

  // Ticket status and conversation updates
  const updateTicket = (ticketId, updater) => {
    setTickets((prev) =>
      prev.map((t) => {
        if (t.id === ticketId || t.uuid === ticketId) {
          return typeof updater === 'function' ? updater(t) : { ...t, ...updater };
        }
        return t;
      })
    );
  };

  // Add a reply message to a ticket conversation
  const addTicketReply = (ticketId, messageText, authorName) => {
    const newReply = {
      id: `msg-${Date.now()}`,
      author: authorName || userProfile?.name || 'Requester',
      text: messageText,
      timestamp: new Date().toISOString(),
      isStaff: false,
    };

    updateTicket(ticketId, (current) => ({
      ...current,
      updatedAt: new Date().toISOString(),
      conversation: [...(current.conversation || []), newReply],
      timeline: [
        ...(current.timeline || []),
        {
          id: `evt-${Date.now()}`,
          title: 'Reply Added',
          description: `Message sent by ${newReply.author}`,
          timestamp: new Date().toISOString(),
        },
      ],
    }));
  };

  // Confirm ticket resolution (End-User confirmation finalizes as Resolved)
  const resolveTicket = (ticketId) => {
    const nowIso = new Date().toISOString();
    updateTicket(ticketId, (current) => ({
      ...current,
      status: 'Resolved',
      confirmed_at: nowIso,
      updatedAt: nowIso,
      timeline: [
        ...(current.timeline || []),
        {
          id: `evt-${Date.now()}`,
          title: 'Resolution Confirmed',
          description: 'Requester confirmed ticket resolution',
          timestamp: nowIso,
        },
      ],
    }));

    setNotifications((prev) => [
      {
        id: `notif-${Date.now()}`,
        ticketId,
        title: 'Ticket Resolved',
        message: `Ticket ${ticketId} has been confirmed as resolved.`,
        type: 'success',
        read: false,
        timestamp: nowIso,
      },
      ...prev,
    ]);
  };

  // Reopen ticket and return to Admin / Super Admin for review & reassignment
  const returnTicketForReview = (ticketId, reason) => {
    const nowIso = new Date().toISOString();
    updateTicket(ticketId, (current) => ({
      ...current,
      status: 'Reopened',
      assigned_to: null,
      return_reason: reason,
      returned_at: nowIso,
      confirmed_at: null,
      updatedAt: nowIso,
      conversation: [
        ...(current.conversation || []),
        {
          id: `msg-${Date.now()}`,
          author: userProfile?.name || 'Requester',
          text: `Resolution Rejected & Ticket Reopened: ${reason}`,
          timestamp: nowIso,
          isStaff: false,
        },
      ],
      timeline: [
        ...(current.timeline || []),
        {
          id: `evt-${Date.now()}`,
          title: 'Ticket Reopened',
          description: `End User rejected resolution: ${reason}`,
          timestamp: nowIso,
        },
      ],
    }));
  };

  // Reopen ticket
  const reopenTicket = (ticketId, reason) => {
    updateTicket(ticketId, (current) => ({
      ...current,
      status: 'In Progress',
      updatedAt: new Date().toISOString(),
      conversation: [
        ...(current.conversation || []),
        {
          id: `msg-${Date.now()}`,
          author: userProfile?.name || 'Requester',
          text: `[Reopened Ticket] Reason: ${reason}`,
          timestamp: new Date().toISOString(),
          isStaff: false,
        },
      ],
      timeline: [
        ...(current.timeline || []),
        {
          id: `evt-${Date.now()}`,
          title: 'Ticket Reopened',
          description: `Reason: ${reason}`,
          timestamp: new Date().toISOString(),
        },
      ],
    }));

    setNotifications((prev) => [
      {
        id: `notif-${Date.now()}`,
        ticketId,
        title: 'Ticket Reopened',
        message: `Ticket ${ticketId} was reopened and returned to active support queue.`,
        type: 'warning',
        read: false,
        timestamp: new Date().toISOString(),
      },
      ...prev,
    ]);
  };

  // Notification action handlers (optimistic UI update + Supabase persistence)
  const toggleRead = async (notificationId) => {
    if (!notificationId) return;
    const target = notifications.find((n) => n.id === notificationId);
    const newRead = target ? !(target.read || target.is_read) : true;
    setNotifications((prev) =>
      prev.map((n) => (n.id === notificationId ? { ...n, read: newRead, is_read: newRead } : n))
    );
    if (authProfile?.id && !String(notificationId).startsWith('notif-')) {
      try {
        await markNotificationAsRead(notificationId, newRead, authProfile.id, supabase);
      } catch (err) {
        console.warn('Failed to toggle notification read status in database:', err);
      }
    }
  };

  const markAllAsRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true, is_read: true })));
    if (authProfile?.id) {
      try {
        await markAllNotificationsAsRead(authProfile.id, supabase);
      } catch (err) {
        console.warn('Failed to mark all notifications read in database:', err);
      }
    }
  };

  const removeNotification = async (notificationId) => {
    if (!notificationId) return;
    setNotifications((prev) => prev.filter((n) => n.id !== notificationId));
    if (authProfile?.id && !String(notificationId).startsWith('notif-')) {
      try {
        await deleteNotification(notificationId, authProfile.id, supabase);
      } catch (err) {
        console.warn('Failed to delete notification in database:', err);
      }
    }
  };

  const value = {
    tickets,
    setTickets,
    addTicket,
    updateTicket,
    addTicketReply,
    resolveTicket,
    reopenTicket,
    returnTicketForReview,
    refreshUserTickets,
    refreshNotifications,
    clearAllLocalTickets,
    notifications,
    setNotifications,
    markAsRead,
    toggleRead,
    markAllAsRead,
    removeNotification,
    userProfile,
    setUserProfile,
    logout,
    metrics,
    unreadNotificationCount,
    activeDrawerTicketId,
    openTicketDrawer,
    closeTicketDrawer,
    registerNavigator,
    realtimeStatus,
  };

  return (
    <HelpdeskContext.Provider value={value}>
      {children}
    </HelpdeskContext.Provider>
  );
}
