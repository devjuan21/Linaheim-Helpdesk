// Realtime diagnostic: probes WebSocket connection + per-table postgres_changes subscription.
// Uses ONLY the public publishable key from .env (never printed). No data is read or written.
// Usage: node scripts/diagnoseRealtime.mjs [email password]   (optional login to test RLS-authenticated subscriptions)
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const envText = fs.readFileSync(path.resolve(import.meta.dirname, '..', '.env'), 'utf8');
const env = Object.fromEntries(
  envText.split(/\r?\n/).filter((l) => l.includes('=')).map((l) => {
    const i = l.indexOf('=');
    return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
  })
);
const url = env.VITE_SUPABASE_URL;
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
console.log('Project URL:', url);

const supabase = createClient(url, key);
const tables = ['tickets', 'ticket_messages', 'ticket_attachments', 'ticket_activity', 'notifications', 'audit_logs', 'profiles'];

const [, , email, password] = process.argv;
if (email && password) {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  console.log('Auth sign-in:', error ? `FAILED (${error.message})` : 'OK (authenticated probe)');
} else {
  console.log('Auth: anonymous probe (publication check only; RLS-filtered events not testable)');
}

const startedAt = Date.now();
for (const table of tables) {
  const result = await new Promise((resolve) => {
    let done = false;
    let ch = null;
    const finish = (r) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ ...r, ms: Date.now() - startedAt });
    };
    const timer = setTimeout(() => finish({ table, status: 'NO_RESPONSE_15s', error: null }), 15000);
    ch = supabase
      .channel(`diag-${table}-${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table }, () => {})
      .subscribe((status, err) => {
        if (['SUBSCRIBED', 'CHANNEL_ERROR', 'TIMED_OUT'].includes(status)) {
          finish({ table, status, error: err?.message || null });
        }
      });
  });
  console.log(`${table.padEnd(20)} ${result.status}${result.error ? '  -> ' + result.error : ''}`);
  // remove outside the status callback (removeChannel re-enters the callback with CLOSED)
  for (const c of supabase.getChannels()) {
    // eslint-disable-next-line no-await-in-loop
    await supabase.removeChannel(c);
  }
}
console.log('realtime socket connected:', supabase.realtime.isConnected());
process.exit(0);
