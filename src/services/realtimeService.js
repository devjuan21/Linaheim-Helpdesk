import { supabase } from '../utils/supabase.js';

/**
 * Centralized, multiplexed Supabase Realtime hub.
 *
 * Connection states (aggregate):
 *   'idle'         – no subscriptions registered (nothing to connect)
 *   'connecting'   – first subscription attempt in flight
 *   'connected'    – every registered channel confirmed SUBSCRIBED by the server
 *   'reconnecting' – a channel failed transiently and a retry is scheduled
 *   'error'        – a channel keeps failing (or failed permanently, e.g. bad filter / table not published)
 *
 * Design rules (each one fixes a real defect found during the audit):
 *  - A channel generation token is bumped BEFORE a channel is removed, so the CLOSED callback that
 *    removeChannel() itself triggers can never schedule another reconnect (no self-inflicted loops).
 *  - De-duplication is scoped per hub entry; the same DB event legitimately reaches several channels
 *    (e.g. a list channel and a ticket-drawer channel) and each must be delivered.
 *  - Filters on uuid columns are validated; a malformed value (e.g. a ticket NUMBER like TKT-000014)
 *    never reaches the server where it would poison the channel with CHANNEL_ERROR.
 *  - Failures are classified (config / auth / transport / timeout) and logged with the real reason.
 *    Tokens, keys and passwords are never logged.
 *  - Transient failures retry with exponential backoff + jitter; permanent ones stop rapid retrying.
 *  - While a channel is unhealthy a lightweight, bounded fallback reconcile runs (only while the tab
 *    is visible) and stops as soon as the channel is SUBSCRIBED again.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (value) => typeof value === 'string' && UUID_RE.test(value);

const BACKOFF_BASE_MS = 1000;
const BACKOFF_MAX_MS = 30000;
const PERMANENT_BACKOFF_MAX_MS = 120000;
const ERROR_AFTER_ATTEMPTS = 3;
const FALLBACK_INTERVAL_MS = 20000;
const FALLBACK_MAX_INTERVAL_MS = 60000;
const RECONCILE_THROTTLE_MS = 2000;
const DEDUPE_WINDOW_MS = 500;

const activeChannels = new Map(); // key -> entry
const statusListeners = new Set();
const recentEventCache = new Map(); // `${entryKey}:${table}:${event}:${id}:${version}` -> ts
let globalRealtimeStatus = 'idle';
let globalListenersAttached = false;
let lastReconcileAt = 0;
let fallbackTimer = null;
let fallbackRuns = 0;
const loggedFailures = new Map(); // dedupe identical console diagnostics

/* ------------------------------------------------------------------ */
/* Diagnostics                                                         */
/* ------------------------------------------------------------------ */

function sanitizeMessage(message) {
  // Defensive: strip anything that looks like a JWT or long opaque secret before logging.
  return String(message || '')
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[redacted-jwt]')
    .replace(/(apikey|token|password|secret)=([^&\s]+)/gi, '$1=[redacted]')
    .slice(0, 300);
}

/**
 * Classifies a Realtime failure so different causes are never treated as the same thing.
 * @returns {{ kind: 'config'|'auth'|'transport'|'timeout'|'closed'|'unknown', permanent: boolean }}
 */
export function classifyRealtimeFailure(status, err) {
  const msg = String(err?.message || err || '').toLowerCase();
  if (/unable to subscribe|publication|does not exist|invalid input syntax|error parsing|invalid filter|malformed|no such table|unknown table/.test(msg)) {
    return { kind: 'config', permanent: true };
  }
  if (/jwt|token|unauthori|not authori|permission|expired|forbidden|rls|policy/.test(msg)) {
    return { kind: 'auth', permanent: false };
  }
  if (/transport|websocket|network|socket|econn|failed to fetch/.test(msg)) {
    return { kind: 'transport', permanent: false };
  }
  if (status === 'TIMED_OUT') return { kind: 'timeout', permanent: false };
  if (status === 'CLOSED') return { kind: 'closed', permanent: false };
  return { kind: 'unknown', permanent: false };
}

function logFailure(entry, status, err, classification) {
  const reason = sanitizeMessage(err?.message || err || '(no error detail provided by server)');
  const signature = `${entry.key}|${status}|${classification.kind}|${reason}`;
  const now = Date.now();
  const last = loggedFailures.get(signature);
  if (last && now - last < 30000) return; // avoid console floods during backoff
  loggedFailures.set(signature, now);
  if (loggedFailures.size > 100) {
    for (const [k, ts] of loggedFailures) if (now - ts > 60000) loggedFailures.delete(k);
  }
  // eslint-disable-next-line no-console
  console.warn(
    `[Realtime] ${entry.table}${entry.filter ? ` (${entry.filter})` : ''} ${status} ` +
      `[${classification.kind}${classification.permanent ? ', permanent' : ''}] attempt ${entry.retryAttempt}: ${reason}` +
      (classification.kind === 'config'
        ? ' — check that the table is in the supabase_realtime publication (run database/supabase/34_enable_system_wide_realtime.sql) and that the filter value is valid.'
        : classification.kind === 'auth'
          ? ' — session/JWT or RLS SELECT policy problem for this subscriber.'
          : '')
  );
}

/** Safe snapshot for the console / UI tooltips. Contains no secrets. */
export function getRealtimeDiagnostics() {
  return Array.from(activeChannels.values()).map((e) => ({
    table: e.table,
    filter: e.filter || null,
    status: e.status,
    listeners: e.refCount,
    attempts: e.retryAttempt,
    lastFailure: e.lastFailure
      ? { status: e.lastFailure.status, kind: e.lastFailure.kind, message: e.lastFailure.message, at: e.lastFailure.at }
      : null,
  }));
}

export function logRealtimeDiagnostics() {
  const rows = getRealtimeDiagnostics();
  // eslint-disable-next-line no-console
  console.info(`[Realtime] aggregate status: ${globalRealtimeStatus}`);
  // eslint-disable-next-line no-console
  if (typeof console.table === 'function') console.table(rows);
  return rows;
}

if (typeof window !== 'undefined') {
  window.__linaRealtime = { diagnostics: getRealtimeDiagnostics, log: logRealtimeDiagnostics };
}

/* ------------------------------------------------------------------ */
/* Aggregate status                                                    */
/* ------------------------------------------------------------------ */

function computeAggregateStatus() {
  if (activeChannels.size === 0) return 'idle';
  const statuses = Array.from(activeChannels.values()).map((c) => c.status);
  if (statuses.includes('error')) return 'error';
  if (statuses.includes('reconnecting')) return 'reconnecting';
  if (statuses.includes('connecting')) return 'connecting';
  return 'connected';
}

function updateGlobalStatus() {
  const next = computeAggregateStatus();
  if (next !== globalRealtimeStatus) {
    globalRealtimeStatus = next;
    statusListeners.forEach((cb) => {
      try {
        cb(globalRealtimeStatus);
      } catch {
        // ignore listener errors
      }
    });
  }
  syncFallbackTimer();
}

export function getRealtimeStatus() {
  return globalRealtimeStatus;
}

export function subscribeToRealtimeStatus(listener) {
  if (typeof listener !== 'function') return () => {};
  statusListeners.add(listener);
  try {
    listener(globalRealtimeStatus);
  } catch {
    // ignore
  }
  return () => {
    statusListeners.delete(listener);
  };
}

/* ------------------------------------------------------------------ */
/* Bounded fallback reconcile (only while a channel is unhealthy)       */
/* ------------------------------------------------------------------ */

function runFallbackReconcile() {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  fallbackRuns += 1;
  activeChannels.forEach((entry) => {
    if (entry.status === 'connected') return;
    entry.listeners.forEach((listener) => {
      listener.invokeImmediate({ eventType: 'RECONCILE', table: entry.table, schema: 'public', fallback: true });
    });
  });
}

function scheduleFallbackTick() {
  const interval = Math.min(FALLBACK_MAX_INTERVAL_MS, FALLBACK_INTERVAL_MS * Math.pow(1.5, Math.min(fallbackRuns, 4)));
  fallbackTimer = setTimeout(() => {
    fallbackTimer = null;
    const unhealthy = Array.from(activeChannels.values()).some((e) => e.status !== 'connected');
    if (!unhealthy) {
      fallbackRuns = 0;
      return;
    }
    runFallbackReconcile();
    scheduleFallbackTick();
  }, interval);
}

function syncFallbackTimer() {
  const unhealthy = Array.from(activeChannels.values()).some(
    (e) => e.status === 'reconnecting' || e.status === 'error'
  );
  if (unhealthy && !fallbackTimer) {
    scheduleFallbackTick();
  } else if (!unhealthy && fallbackTimer) {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
    fallbackRuns = 0;
  }
}

/* ------------------------------------------------------------------ */
/* Browser lifecycle: visibility + connectivity                         */
/* ------------------------------------------------------------------ */

function kickUnhealthyChannels() {
  activeChannels.forEach((entry) => {
    if (entry.refCount > 0 && entry.status !== 'connected' && !entry.permanentFailure) {
      if (entry.retryTimer) {
        clearTimeout(entry.retryTimer);
        entry.retryTimer = null;
      }
      openMultiplexedChannel(entry);
    }
  });
}

function triggerGlobalReconciliation({ kick = true } = {}) {
  const now = Date.now();
  if (now - lastReconcileAt < RECONCILE_THROTTLE_MS) return;
  lastReconcileAt = now;

  if (kick) kickUnhealthyChannels();

  activeChannels.forEach((entry) => {
    entry.listeners.forEach((listener) => {
      listener.invokeImmediate({ eventType: 'RECONCILE', table: entry.table, schema: 'public' });
    });
  });
}

function ensureBrowserLifecycleListeners() {
  if (globalListenersAttached || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  globalListenersAttached = true;

  window.addEventListener('online', () => triggerGlobalReconciliation());
  window.addEventListener('offline', () => {
    activeChannels.forEach((entry) => {
      if (entry.status === 'connected') {
        entry.status = 'reconnecting';
        entry.lastFailure = { status: 'OFFLINE', kind: 'transport', message: 'Browser reported offline', at: Date.now() };
      }
    });
    updateGlobalStatus();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') triggerGlobalReconciliation();
  });
}

/* ------------------------------------------------------------------ */
/* Event de-duplication (per hub entry)                                 */
/* ------------------------------------------------------------------ */

function isDuplicateEvent(entry, payload) {
  if (!payload || payload.eventType === 'RECONCILE') return false;
  const recordId = payload.new?.id || payload.old?.id;
  if (!recordId) return false;
  const version = payload.new?.updated_at || payload.new?.created_at || payload.commit_timestamp || '';
  const key = `${entry.key}:${entry.table}:${payload.eventType}:${recordId}:${version}`;
  const now = Date.now();
  const prev = recentEventCache.get(key);
  if (prev && now - prev < DEDUPE_WINDOW_MS) return true;
  recentEventCache.set(key, now);
  if (recentEventCache.size > 300) {
    for (const [k, ts] of recentEventCache.entries()) {
      if (now - ts > 5000) recentEventCache.delete(k);
    }
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Channel lifecycle                                                    */
/* ------------------------------------------------------------------ */

function teardownChannel(entry) {
  // Bump the generation FIRST so callbacks fired by removeChannel() (CLOSED) are ignored.
  entry.token = (entry.token || 0) + 1;
  const old = entry.channel;
  entry.channel = null;
  if (old && typeof entry.client?.removeChannel === 'function') {
    try {
      const maybePromise = entry.client.removeChannel(old);
      if (maybePromise && typeof maybePromise.catch === 'function') maybePromise.catch(() => {});
    } catch {
      // ignore removal errors
    }
  }
}

function scheduleRetry(entry, classification) {
  if (entry.retryTimer || entry.refCount <= 0) return;
  const max = classification.permanent ? PERMANENT_BACKOFF_MAX_MS : BACKOFF_MAX_MS;
  const exp = Math.min(max, BACKOFF_BASE_MS * Math.pow(2, entry.retryAttempt));
  const delay = Math.round(exp * (0.8 + Math.random() * 0.4)); // jitter avoids thundering herd
  entry.retryAttempt += 1;
  entry.retryTimer = setTimeout(() => {
    entry.retryTimer = null;
    if (entry.refCount > 0) openMultiplexedChannel(entry);
  }, delay);
}

function handleChannelFailure(entry, status, err) {
  if (entry.refCount <= 0) return;
  const classification = classifyRealtimeFailure(status, err);
  entry.lastFailure = {
    status,
    kind: classification.kind,
    message: sanitizeMessage(err?.message || err || ''),
    at: Date.now(),
  };
  entry.permanentFailure = classification.permanent && entry.retryAttempt >= 1;
  // First failures are transient "reconnecting"; repeated or permanent ones are an honest "error".
  entry.status =
    classification.permanent || entry.retryAttempt + 1 >= ERROR_AFTER_ATTEMPTS ? 'error' : 'reconnecting';
  logFailure(entry, status, err, classification);
  updateGlobalStatus();
  scheduleRetry(entry, classification);
}

function openMultiplexedChannel(entry) {
  const { client, table, filter } = entry;
  if (!client || typeof client.channel !== 'function') return;

  teardownChannel(entry);

  entry.status = entry.retryAttempt > 0 || entry.hadFailure ? 'reconnecting' : 'connecting';
  updateGlobalStatus();

  const prefix = entry.channelPrefix || `hub-${table}`;
  const channelName = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const channelConfig = { event: '*', schema: 'public', table };
  if (filter) channelConfig.filter = filter;

  const token = entry.token;
  const channel = client
    .channel(channelName)
    .on('postgres_changes', channelConfig, (payload) => {
      if (entry.token !== token) return;
      if (isDuplicateEvent(entry, payload)) return;
      entry.listeners.forEach((listener) => listener.schedule(payload));
    })
    .subscribe((status, err) => {
      if (entry.token !== token) return; // superseded or torn-down channel
      if (status === 'SUBSCRIBED') {
        const needsReconcile = entry.retryAttempt > 0 || entry.hadFailure;
        entry.retryAttempt = 0;
        entry.permanentFailure = false;
        entry.hadFailure = false;
        entry.status = 'connected';
        updateGlobalStatus();
        if (needsReconcile) {
          // Anything that changed while we were not subscribed is re-fetched from the database.
          entry.listeners.forEach((listener) => {
            listener.invokeImmediate({ eventType: 'RECONCILE', table, schema: 'public' });
          });
        }
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        entry.hadFailure = true;
        handleChannelFailure(entry, status, err);
      }
    });

  entry.channel = channel;
}

function subscribeToTable(
  table,
  onChange,
  { channelPrefix = null, filter = null, debounceMs = 200 } = {},
  client = supabase
) {
  if (!client || typeof client.channel !== 'function') {
    return () => {};
  }

  // Guard: a malformed uuid filter value makes the server reject the channel (CHANNEL_ERROR) forever.
  if (filter) {
    const m = /^([a-z_]+)=eq\.(.*)$/i.exec(filter);
    if (m && (m[1] === 'id' || m[1].endsWith('_id')) && !isUuid(m[2])) {
      // eslint-disable-next-line no-console
      console.error(
        `[Realtime] Refusing to subscribe to ${table} with invalid ${m[1]} filter value "${sanitizeMessage(m[2])}". ` +
          'Pass the ticket/user UUID (not the ticket number).'
      );
      return () => {};
    }
  }

  ensureBrowserLifecycleListeners();

  // Only multiplex on the shared app client; isolated (test) clients get their own direct channels.
  const isDefaultClient = client === supabase;
  const hubKey = isDefaultClient
    ? `${table}::${filter || '*'}`
    : `${table}::${filter || '*'}::${Math.random().toString(36).slice(2, 9)}`;

  let entry = activeChannels.get(hubKey);
  if (!entry) {
    entry = {
      key: hubKey,
      client,
      table,
      filter,
      channelPrefix: isDefaultClient ? null : channelPrefix,
      channel: null,
      token: 0,
      listeners: new Set(),
      refCount: 0,
      retryTimer: null,
      retryAttempt: 0,
      hadFailure: false,
      permanentFailure: false,
      lastFailure: null,
      status: 'connecting',
    };
    activeChannels.set(hubKey, entry);
  }

  let debounceTimer = null;
  const listenerObj = {
    schedule(payload) {
      if (debounceMs <= 0) {
        this.invokeImmediate(payload);
        return;
      }
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        this.invokeImmediate(payload);
      }, debounceMs);
    },
    invokeImmediate(payload) {
      try {
        onChange?.(payload);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn(`[Realtime] ${table} handler error:`, err);
      }
    },
  };

  entry.listeners.add(listenerObj);
  entry.refCount += 1;

  if (!entry.channel && !entry.retryTimer) {
    openMultiplexedChannel(entry);
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (debounceTimer) clearTimeout(debounceTimer);
    entry.listeners.delete(listenerObj);
    entry.refCount -= 1;
    if (entry.refCount <= 0) {
      if (entry.retryTimer) {
        clearTimeout(entry.retryTimer);
        entry.retryTimer = null;
      }
      teardownChannel(entry);
      if (activeChannels.get(hubKey) === entry) activeChannels.delete(hubKey);
      updateGlobalStatus();
    }
  };
}

/**
 * Tears down all active Realtime channels (e.g. on user logout).
 */
export function resetRealtimeHub() {
  for (const [, entry] of activeChannels.entries()) {
    if (entry.retryTimer) clearTimeout(entry.retryTimer);
    entry.retryTimer = null;
    entry.refCount = 0;
    teardownChannel(entry);
  }
  activeChannels.clear();
  recentEventCache.clear();
  loggedFailures.clear();
  if (fallbackTimer) {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }
  fallbackRuns = 0;
  globalRealtimeStatus = 'idle';
  statusListeners.forEach((cb) => {
    try {
      cb(globalRealtimeStatus);
    } catch {
      // ignore
    }
  });
}

/**
 * Called by the auth layer after a session event.
 * - Keeps the Realtime socket's JWT in sync (supabase-js also does this; this is a safe no-op duplicate).
 * - Does NOT tear down healthy channels (auth events fire on tab focus and hourly token refresh).
 * - Immediately retries channels that are not connected (resets their backoff).
 * @param {string|null} accessToken
 * @param {{ force?: boolean }} [options] force=true re-subscribes every channel (e.g. user switched account).
 */
export function reconnectRealtimeHub(accessToken = null, { force = false } = {}) {
  try {
    if (accessToken && typeof supabase?.realtime?.setAuth === 'function') {
      supabase.realtime.setAuth(accessToken);
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[Realtime] setAuth failed:', sanitizeMessage(err?.message));
  }

  activeChannels.forEach((entry) => {
    if (entry.refCount <= 0 || entry.client !== supabase) return;
    if (force || entry.status === 'reconnecting' || entry.status === 'error') {
      if (entry.retryTimer) {
        clearTimeout(entry.retryTimer);
        entry.retryTimer = null;
      }
      entry.retryAttempt = 0;
      entry.permanentFailure = false;
      entry.hadFailure = true; // guarantees a RECONCILE once SUBSCRIBED
      openMultiplexedChannel(entry);
    }
  });
}

/* ------------------------------------------------------------------ */
/* Typed subscribers                                                    */
/* ------------------------------------------------------------------ */

export function subscribeToTicketChanges(
  onChange,
  { channelPrefix = null, filter = null, debounceMs = 200 } = {},
  client = supabase
) {
  return subscribeToTable('tickets', onChange, { channelPrefix, filter, debounceMs }, client);
}

export function subscribeToTicketMessages(
  onChange,
  { channelPrefix = null, filter = null, debounceMs = 120 } = {},
  client = supabase
) {
  return subscribeToTable('ticket_messages', onChange, { channelPrefix, filter, debounceMs }, client);
}

export function subscribeToTicketAttachments(
  onChange,
  { channelPrefix = null, filter = null, debounceMs = 150 } = {},
  client = supabase
) {
  return subscribeToTable('ticket_attachments', onChange, { channelPrefix, filter, debounceMs }, client);
}

export function subscribeToTicketActivity(
  onChange,
  { channelPrefix = null, filter = null, debounceMs = 150 } = {},
  client = supabase
) {
  return subscribeToTable('ticket_activity', onChange, { channelPrefix, filter, debounceMs }, client);
}

export function subscribeToAuditLogChanges(
  onChange,
  { channelPrefix = null, filter = null, debounceMs = 200 } = {},
  client = supabase
) {
  return subscribeToTable('audit_logs', onChange, { channelPrefix, filter, debounceMs }, client);
}

export function subscribeToNotificationChanges(
  onChange,
  { channelPrefix = null, filter = null, debounceMs = 100 } = {},
  client = supabase
) {
  return subscribeToTable('notifications', onChange, { channelPrefix, filter, debounceMs }, client);
}

export function subscribeToProfileChanges(
  onChange,
  { channelPrefix = null, filter = null, debounceMs = 250 } = {},
  client = supabase
) {
  return subscribeToTable('profiles', onChange, { channelPrefix, filter, debounceMs }, client);
}

/**
 * Subscribes to all real-time updates for ONE ticket: the ticket row, messages (replies/notes),
 * attachments and the activity timeline.
 * `ticketId` MUST be the ticket primary key (UUID). A ticket number such as "TKT-000014" is rejected
 * (returns a no-op) because it is not a valid filter value for the uuid columns.
 */
export function subscribeToTicketStream(ticketId, onChange, client = supabase) {
  if (!ticketId) return () => {};
  if (!isUuid(ticketId)) {
    // eslint-disable-next-line no-console
    console.error(
      `[Realtime] subscribeToTicketStream needs the ticket UUID; received "${sanitizeMessage(ticketId)}". ` +
        'Resolve the UUID from the loaded ticket record before subscribing.'
    );
    return () => {};
  }
  const unsubs = [
    subscribeToTicketChanges(onChange, { filter: `id=eq.${ticketId}`, debounceMs: 150 }, client),
    subscribeToTicketMessages(onChange, { filter: `ticket_id=eq.${ticketId}`, debounceMs: 100 }, client),
    subscribeToTicketAttachments(onChange, { filter: `ticket_id=eq.${ticketId}`, debounceMs: 150 }, client),
    subscribeToTicketActivity(onChange, { filter: `ticket_id=eq.${ticketId}`, debounceMs: 150 }, client),
  ];
  return () => {
    unsubs.forEach((u) => {
      try {
        u();
      } catch {
        // ignore
      }
    });
  };
}
