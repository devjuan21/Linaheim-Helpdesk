import React, { useEffect, useState } from 'react';
import { RefreshCw, WifiOff, Loader2 } from 'lucide-react';
import { getRealtimeDiagnostics } from '../../services/realtimeService';

const GRACE_MS = { connecting: 2000, reconnecting: 1500, error: 0 };

function describeFailure() {
  const failing = getRealtimeDiagnostics().filter((d) => d.lastFailure && d.status !== 'connected');
  if (failing.length === 0) return '';
  const first = failing[0];
  const reason = {
    config: 'subscription rejected by server (table not published or invalid filter)',
    auth: 'session or permission problem',
    transport: 'network/WebSocket problem',
    timeout: 'server did not respond in time',
    closed: 'connection closed',
    unknown: 'unknown error',
  }[first.lastFailure.kind] || 'unknown error';
  return ` Cause: ${reason} on "${first.table}". Details are in the browser console ([Realtime]).`;
}

/**
 * Accurate live-update indicator. Renders nothing while healthy ('connected') or when there is
 * nothing to connect ('idle'). Short grace periods avoid flicker during normal (re)connects.
 */
export default function RealtimeStatusBadge({ status }) {
  const [visibleStatus, setVisibleStatus] = useState(null);

  useEffect(() => {
    if (!status || status === 'connected' || status === 'idle') {
      setVisibleStatus(null);
      return undefined;
    }
    const delay = GRACE_MS[status] ?? 0;
    if (delay === 0) {
      setVisibleStatus(status);
      return undefined;
    }
    const t = setTimeout(() => setVisibleStatus(status), delay);
    return () => clearTimeout(t);
  }, [status]);

  if (!visibleStatus || visibleStatus !== status) return null;

  const config = {
    connecting: {
      label: 'Connecting…',
      cls: 'bg-blue-50 text-blue-700 border-blue-200',
      title: 'Establishing live updates connection.',
      icon: <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />,
    },
    reconnecting: {
      label: 'Reconnecting…',
      cls: 'bg-amber-50 text-amber-700 border-amber-200',
      title: 'Live updates interrupted. Retrying automatically; data is re-synced on reconnect.',
      icon: <RefreshCw className="w-3 h-3 animate-spin" aria-hidden="true" />,
    },
    error: {
      label: 'Connection error',
      cls: 'bg-red-50 text-red-700 border-red-200',
      title: 'Live updates are failing. Retrying with backoff; data is re-synced periodically meanwhile.',
      icon: <WifiOff className="w-3 h-3" aria-hidden="true" />,
    },
  }[status];

  if (!config) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border ${config.cls}`}
      title={`${config.title}${status === 'connecting' ? '' : describeFailure()}`}
    >
      {config.icon}
      <span>{config.label}</span>
    </div>
  );
}
