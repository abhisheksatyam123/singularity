/** LAN-only HTTPS static client + WebRTC signaling relay (and legacy /duel-ws fallback). */
import { join, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { DUEL_PORT, DUEL_TPS } from '../js/net/duelProtocol.js';
import { createDuelHub } from './duel.js';
import { createSignalHub } from './signal.js';

const root = resolve(process.env.TT_DIST_DIR || 'dist');
const certs = process.env.TT_TLS_DIR || join(homedir(), '.local/share/singularity/certs');
if (!await Bun.file(join(root, 'index.html')).exists()) throw new Error('Build the duel client first');
const hub = createDuelHub();
const signal = createSignalHub();
Bun.serve({
  hostname: process.env.TT_HOST || '127.0.0.1', port: Number(process.env.PORT || DUEL_PORT),
  tls: { cert: Bun.file(join(certs, 'cert.pem')), key: Bun.file(join(certs, 'key.pem')) },
  async fetch(req, server) {
    const url = new URL(req.url);
    if (url.pathname === '/telemetry') return new Response(null, { status: 204 });
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405 });
    if (url.pathname === '/signal-ws' || url.pathname === '/duel-ws') {
      if (req.headers.get('origin') !== url.origin) return new Response(null, { status: 403 });
      const kind = url.pathname === '/signal-ws' ? 'signal' : 'duel';
      if (server.upgrade(req, { data: { kind, player: null, signalCode: null, signalRole: null, since: Date.now(), count: 0 } })) return;
      return new Response(null, { status: 400 });
    }
    const shortMatch = url.pathname.match(/^\/d\/([A-Za-z0-9]{4,6})\/?$/);
    if (shortMatch) return Response.redirect('/?d=' + shortMatch[1].toUpperCase(), 302);
    if (url.pathname === '/' && !url.searchParams.has('duel') && !url.searchParams.has('d') && !url.searchParams.has('offer')) {
      return Response.redirect('/?duel', 302);
    }
    if (url.pathname === '/healthz') return Response.json({ ok: true, mode: 'duel-webrtc', signaling: true });
    const path = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
    if (!path.startsWith(root + sep)) return new Response(null, { status: 403 });
    const file = Bun.file(path);
    if (!await file.exists()) return new Response(null, { status: 404 });
    return new Response(file, { headers: { 'Cache-Control': url.pathname.startsWith('/vite-assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' } });
  },
  websocket: {
    perMessageDeflate: true, maxPayloadLength: 16384, backpressureLimit: 512 * 1024, closeOnBackpressureLimit: true,
    message(ws, data) {
      const now = Date.now();
      if (now - ws.data.since >= 1000) { ws.data.since = now; ws.data.count = 0; }
      if (++ws.data.count > 40 || typeof data !== 'string') return ws.close(1008);
      if (ws.data.kind !== 'signal' && data.length > 2048) return ws.close(1009);
      let msg;
      try { msg = JSON.parse(data); } catch { return ws.close(1007); }
      if (ws.data.kind === 'signal') signal.message(ws, msg, now);
      else hub.message(ws, msg, now);
    },
    close(ws) {
      if (ws.data.kind === 'signal') signal.close(ws);
      else hub.close(ws);
    },
  },
});
setInterval(() => hub.tick(), 1000 / DUEL_TPS);
