import { supabase } from '../utils/supabase.js';

/**
 * Subscribes to real-time changes on the 'tickets' table.
 * Debounces callbacks to prevent burst reload loops and handles safe cleanup.
 *
 * @param {Function} onChange - Callback function invoked on ticket changes
 * @param {Object} [options]
 * @param {string} [options.channelPrefix] - Unique identifier prefix for the channel
 * @param {string} [options.filter] - Optional filter expression, e.g. 'id=eq.xxx'
 * @param {number} [options.debounceMs] - Debounce interval in milliseconds (default 200)
 * @param {Object} [client] - Optional Supabase client instance (defaults to app client)
 * @returns {Function} Unsubscribe cleanup function
 */
export function subscribeToTicketChanges(
  onChange,
  { channelPrefix = 'tickets', filter = null, debounceMs = 200 } = {},
  client = supabase
) {
  if (!client || typeof client.channel !== 'function') {
    return () => {};
  }

  let debounceTimer = null;
  const channelName = `${channelPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const debouncedHandler = (payload) => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      try {
        onChange?.(payload);
      } catch (err) {
        console.warn('Realtime change handler error:', err);
      }
    }, debounceMs);
  };

  const channelConfig = {
    event: '*',
    schema: 'public',
    table: 'tickets',
  };

  if (filter) {
    channelConfig.filter = filter;
  }

  const channel = client
    .channel(channelName)
    .on('postgres_changes', channelConfig, debouncedHandler)
    .subscribe();

  return () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    try {
      if (typeof client.removeChannel === 'function') {
        client.removeChannel(channel);
      }
    } catch {
      // Ignore channel removal errors during unmount
    }
  };
}

/**
 * Subscribes to real-time additions to the 'audit_logs' table.
 *
 * @param {Function} onChange - Callback function invoked on audit log insert
 * @param {Object} [options]
 * @param {string} [options.channelPrefix] - Unique identifier prefix for the channel
 * @param {number} [options.debounceMs] - Debounce interval in milliseconds (default 200)
 * @param {Object} [client] - Optional Supabase client instance (defaults to app client)
 * @returns {Function} Unsubscribe cleanup function
 */
export function subscribeToAuditLogChanges(
  onChange,
  { channelPrefix = 'audit-logs', debounceMs = 200 } = {},
  client = supabase
) {
  if (!client || typeof client.channel !== 'function') {
    return () => {};
  }

  let debounceTimer = null;
  const channelName = `${channelPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const debouncedHandler = (payload) => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      try {
        onChange?.(payload);
      } catch (err) {
        console.warn('Realtime audit change handler error:', err);
      }
    }, debounceMs);
  };

  const channel = client
    .channel(channelName)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'audit_logs' }, debouncedHandler)
    .subscribe();

  return () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    try {
      if (typeof client.removeChannel === 'function') {
        client.removeChannel(channel);
      }
    } catch {
      // Ignore
    }
  };
}

/**
 * Subscribes to real-time additions, updates, or deletes on the 'notifications' table.
 *
 * @param {Function} onChange - Callback function invoked on notification change
 * @param {Object} [options]
 * @param {string} [options.channelPrefix] - Unique identifier prefix for the channel
 * @param {string} [options.filter] - Optional filter expression, e.g. 'user_id=eq.xxx'
 * @param {number} [options.debounceMs] - Debounce interval in milliseconds (default 100)
 * @param {Object} [client] - Optional Supabase client instance (defaults to app client)
 * @returns {Function} Unsubscribe cleanup function
 */
export function subscribeToNotificationChanges(
  onChange,
  { channelPrefix = 'notifications', filter = null, debounceMs = 100 } = {},
  client = supabase
) {
  if (!client || typeof client.channel !== 'function') {
    return () => {};
  }

  let debounceTimer = null;
  const channelName = `${channelPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const debouncedHandler = (payload) => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      try {
        onChange?.(payload);
      } catch (err) {
        console.warn('Realtime notification change handler error:', err);
      }
    }, debounceMs);
  };

  const channelConfig = {
    event: '*',
    schema: 'public',
    table: 'notifications',
  };

  if (filter) {
    channelConfig.filter = filter;
  }

  const channel = client
    .channel(channelName)
    .on('postgres_changes', channelConfig, debouncedHandler)
    .subscribe();

  return () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    try {
      if (typeof client.removeChannel === 'function') {
        client.removeChannel(channel);
      }
    } catch {
      // Ignore
    }
  };
}


