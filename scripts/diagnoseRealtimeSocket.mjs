// Low-level WebSocket probe for Supabase Realtime. Never prints the key.
import fs from 'node:fs';
import path from 'node:path';

const envText = fs.readFileSync(path.resolve(import.meta.dirname, '..', '.env'), 'utf8');
const env = Object.fromEntries(
  envText.split(/\r?\n/).filter((l) => l.includes('=')).map((l) => {
    const i = l.indexOf('=');
    return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
  })
);
const base = env.VITE_SUPABASE_URL.replace('https://', 'wss://');
const wsUrl = `${base}/realtime/v1/websocket?apikey=${env.VITE_SUPABASE_PUBLISHABLE_KEY}&vsn=1.0.0`;

// 1) HTTP reachability of the project
const health = await fetch(`${env.VITE_SUPABASE_URL}/auth/v1/health`, {
  headers: { apikey: env.VITE_SUPABASE_PUBLISHABLE_KEY },
}).then((r) => `HTTP ${r.status}`).catch((e) => `FAILED ${e.message}`);
console.log('Auth health:', health);

// 2) Raw WebSocket handshake + phoenix join
const t0 = Date.now();
const ws = new WebSocket(wsUrl);
const log = (m) => console.log(`[+${Date.now() - t0}ms] ${m}`);
ws.onopen = () => {
  log('WebSocket OPEN');
  ws.send(JSON.stringify({
    topic: 'realtime:diag-raw',
    event: 'phx_join',
    payload: {
      config: {
        broadcast: { ack: false, self: false },
        presence: { key: '' },
        postgres_changes: [{ event: '*', schema: 'public', table: 'tickets' }],
        private: false,
      },
    },
    ref: '1',
    join_ref: '1',
  }));
};
ws.onmessage = (ev) => log(`message: ${String(ev.data).slice(0, 400)}`);
ws.onerror = (ev) => log(`WebSocket ERROR: ${ev?.message || 'error event'}`);
ws.onclose = (ev) => { log(`WebSocket CLOSE code=${ev.code} reason="${ev.reason}"`); };
setTimeout(() => { log('probe finished'); try { ws.close(); } catch { /* noop */ } process.exit(0); }, 12000);
