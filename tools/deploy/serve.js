#!/usr/bin/env bun
/**
 * The static server for built web releases (was tools/serve-dist.js). HTTP and/or HTTPS, one process.
 * It has no repository imports, so deploy.js copies it next to the releases and the service runs that copy.
 *
 *   serve.js [--root DIR] [--http PORT[,PORT]] [--https PORT[,PORT]] [--cert-dir DIR] [--host ADDR]
 *            [--telemetry on|write-only|off] [--signaling on|off]
 *
 * It only gives files unless told otherwise: --signaling on adds the relay for short duel links (/signal-ws).
 * --root may be a symlink (the live `current` link); it is followed on every request, so a deploy
 * needs no restart. With no --http/--https it serves PORT (default 5174), over TLS if TT_TLS_DIR is
 * set. Other env: TT_HOST, TT_DIST_DIR, TT_TELEMETRY_WRITE_ONLY, TT_TELEMETRY_DIR.
 */
import { join, normalize, extname, sep, resolve } from 'node:path';
import { statSync, readFileSync, appendFileSync, mkdirSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { parseArgs } from 'node:util';
import { randomInt } from 'node:crypto';

const { values: opt } = parseArgs({
  options: {
    root: { type: 'string' }, http: { type: 'string' }, https: { type: 'string' },
    'cert-dir': { type: 'string' }, host: { type: 'string' }, telemetry: { type: 'string' },
    signaling: { type: 'string', default: 'off' },
  },
});

const ROOT = opt.root ? resolve(opt.root) : resolve(import.meta.dir, '..', '..', process.env.TT_DIST_DIR || 'dist');
const ROOT_PREFIX = ROOT.endsWith(sep) ? ROOT : ROOT + sep;
const HOST = opt.host || process.env.TT_HOST || '0.0.0.0';
const portList = (s) => (s ? s.split(',').map(Number) : []);
let httpPorts = portList(opt.http);
let httpsPorts = portList(opt.https);
if (!httpPorts.length && !httpsPorts.length) {
  (process.env.TT_TLS_DIR ? httpsPorts : httpPorts).push(Number(process.env.PORT) || 5174);
}
const CERT_DIR = opt['cert-dir'] || process.env.TT_TLS_DIR
  || join(process.env.SINGULARITY_HOME || join(homedir(), '.local/share/singularity'), 'certs');
const TELEMETRY = opt.telemetry || (process.env.TT_TELEMETRY_WRITE_ONLY === '1' ? 'write-only' : 'on');

/** Frontend telemetry sink: POST /telemetry appends one JSON record per line to telemetry.ndjson;
 *  GET /telemetry?n=50 returns the last n records as a JSON array. Written by js/telemetry/perf.js. */
const TELE_DIR = process.env.TT_TELEMETRY_DIR || join(import.meta.dir, '..', '..', '.host');
const TELE_FILE = join(TELE_DIR, 'telemetry.ndjson');
const TELE_MAX_BODY = 64 * 1024;

async function telemetry(req) {
  if (req.method === 'POST') {
    const text = await req.text();
    if (text.length > TELE_MAX_BODY) return new Response('Too large', { status: 413 });
    let body;
    try { body = JSON.parse(text); } catch { return new Response('Bad JSON', { status: 400 }); }
    const batch = (Array.isArray(body) ? body : [body]).slice(0, 20);
    const at = new Date().toISOString();
    const ua = (req.headers.get('user-agent') || '').slice(0, 120);
    mkdirSync(TELE_DIR, { recursive: true });
    appendFileSync(TELE_FILE, batch.map((r) => JSON.stringify({ at, ua, ...r })).join('\n') + '\n');
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  }
  if (req.method === 'GET' && TELEMETRY === 'on') {
    const n = Math.min(500, Math.max(1, Number(new URL(req.url).searchParams.get('n')) || 50));
    const lines = existsSync(TELE_FILE) ? readFileSync(TELE_FILE, 'utf8').split('\n').filter(Boolean) : [];
    return Response.json(lines.slice(-n).map((l) => JSON.parse(l)), { headers: { 'Cache-Control': 'no-store' } });
  }
  return new Response('Method not allowed', { status: 405 });
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.map': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.ogg': 'audio/ogg', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
};
const GZIP = /\.(js|mjs|css|json|html|svg|md|txt|map)$/;
const gz = new Map();

/** Hashed bundles are immutable; unhashed images are cached for a minute; everything else revalidates (ETag). */
function cacheControl(p) {
  if (/\/vite-assets\/[^/]+-[A-Za-z0-9_-]{6,}\.[a-z0-9.]+$/i.test(p) || /\/js\/chunk-[A-Za-z0-9_-]+\.js$/.test(p)) {
    return 'public, max-age=31536000, immutable';
  }
  if (/\.(png|jpe?g|webp|svg|ico)$/i.test(p)) return 'public, max-age=60, must-revalidate';
  return 'no-cache';
}

function statFile(path) {
  try {
    const st = statSync(path);
    return st.isFile() ? st : null;
  } catch { return null; }
}


/** Tiny stateless WebRTC pairing relay for short single-link 1v1 duels (zero game logic). */
function createSignalHub() {
  const CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const TTL_MS = 5 * 60_000;
  const rooms = new Map();
  const send = (ws, obj) => { if (ws) ws.send(JSON.stringify(obj)); };
  const cleanup = (now) => {
    for (const [code, room] of rooms) {
      if (now - room.created > TTL_MS) {
        for (const ws of [room.host, room.guest]) {
          if (ws) { ws.data.signalCode = null; try { ws.close(1000, 'expired'); } catch { /* ignore */ } }
        }
        rooms.delete(code);
      }
    }
  };
  return {
    message(ws, msg, now = Date.now()) {
      if (!msg || typeof msg !== 'object') return;
      cleanup(now);
      if (msg.type === 'create') {
        if (rooms.size >= 32) return send(ws, { type: 'error', reason: 'Too many pairing rooms open.' });
        if (typeof msg.offer !== 'string' || !msg.offer) return send(ws, { type: 'error', reason: 'Missing offer.' });
        if (ws.data.signalCode && rooms.get(ws.data.signalCode)?.host === ws) rooms.delete(ws.data.signalCode);
        let code;
        do { code = Array.from({ length: 4 }, () => CODE[randomInt(CODE.length)]).join(''); } while (rooms.has(code));
        rooms.set(code, { code, host: ws, guest: null, offer: msg.offer, created: now });
        ws.data.signalCode = code;
        ws.data.signalRole = 'host';
        send(ws, { type: 'created', code });
      } else if (msg.type === 'join') {
        const code = String(msg.code || '').trim().toUpperCase();
        if (!/^[A-Z0-9]{4,6}$/.test(code)) return send(ws, { type: 'error', reason: 'Invalid room code.' });
        const room = rooms.get(code);
        if (!room) return send(ws, { type: 'error', reason: 'Room not found or expired.' });
        if (room.guest) return send(ws, { type: 'error', reason: 'Room already paired.' });
        room.guest = ws;
        ws.data.signalCode = code;
        ws.data.signalRole = 'guest';
        send(ws, { type: 'offer', code, offer: room.offer });
      } else if (msg.type === 'answer') {
        const room = rooms.get(ws.data.signalCode);
        if (!room || ws.data.signalRole !== 'guest' || typeof msg.answer !== 'string') return;
        send(room.host, { type: 'answer', answer: msg.answer });
        send(ws, { type: 'paired' });
        rooms.delete(room.code);
      }
    },
    close(ws) {
      const code = ws?.data?.signalCode;
      if (!code) return;
      const room = rooms.get(code);
      if (!room) return;
      if (room.host === ws) {
        if (room.guest) send(room.guest, { type: 'error', reason: 'Host closed pairing.' });
        rooms.delete(code);
      } else if (room.guest === ws) {
        room.guest = null;
      }
    },
  };
}
const signalHub = opt.signaling === 'on' ? createSignalHub() : null;

async function handle(req, server) {
  const url = new URL(req.url);
  let p;
  try { p = decodeURIComponent(url.pathname); } catch { return new Response('Bad Request', { status: 400 }); }
  if (p === '/healthz') {
    let build = null;
    try { build = JSON.parse(readFileSync(join(ROOT, 'build.json'), 'utf8')); } catch { /* no stamp */ }
    return Response.json({ ok: true, build, uptimeS: Math.round(process.uptime()), signaling: Boolean(signalHub) }, { headers: { 'Cache-Control': 'no-store' } });
  }
  if (p === '/signal-ws' && signalHub) {
    if (req.headers.get('origin') !== url.origin) return new Response('Forbidden', { status: 403 });
    if (server.upgrade(req, { data: { signalCode: null, signalRole: null, since: Date.now(), count: 0 } })) return;
    return new Response('Bad Request', { status: 400 });
  }
  const shortMatch = p.match(/^\/d\/([A-Za-z0-9]{4,6})\/?$/);
  if (shortMatch) return Response.redirect('/?d=' + shortMatch[1].toUpperCase(), 302);
  if (p === '/telemetry') return TELEMETRY === 'off' ? new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } }) : telemetry(req);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  if (p.endsWith('/')) p += 'index.html';
  let full = normalize(join(ROOT, p));
  if (!full.startsWith(ROOT_PREFIX) || p.includes('\0')) return new Response('Forbidden', { status: 403 });
  let st = statFile(full);
  if (!st && extname(p) === '') { // extensionless route: fall back to the app
    p = '/index.html';
    full = join(ROOT, p);
    st = statFile(full);
  }
  if (!st) return new Response('Not found', { status: 404 });
  const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
  const headers = {
    'Content-Type': MIME[extname(full).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': cacheControl(p), ETag: etag, Vary: 'Accept-Encoding',
    'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', // shared memory, see js/simworker/crowdPool.js
  };
  const inm = req.headers.get('if-none-match');
  if (inm && inm.split(',').some((t) => t.trim() === etag)) return new Response(null, { status: 304, headers });
  const f = Bun.file(full);
  if (GZIP.test(full) && /\bgzip\b/.test(req.headers.get('accept-encoding') || '')) {
    let hit = gz.get(full);
    if (!hit || hit.etag !== etag) {
      hit = { etag, body: Bun.gzipSync(new Uint8Array(await f.arrayBuffer()), { level: 6 }) };
      gz.set(full, hit);
    }
    return new Response(hit.body, { headers: { ...headers, 'Content-Encoding': 'gzip' } });
  }
  return new Response(f, { headers });
}

if (!existsSync(join(ROOT, 'index.html'))) {
  console.error(`serve: no index.html under ${ROOT}`);
  process.exit(1);
}
let tls;
if (httpsPorts.length) {
  const cert = join(CERT_DIR, 'cert.pem');
  const key = join(CERT_DIR, 'key.pem');
  if (!existsSync(cert) || !existsSync(key)) {
    console.error(`serve: HTTPS needs cert.pem and key.pem in ${CERT_DIR}`);
    process.exit(1);
  }
  tls = { cert: Bun.file(cert), key: Bun.file(key) };
}
const signalWs = {
  perMessageDeflate: true,
  maxPayloadLength: 16384,
  backpressureLimit: 128 * 1024,
  closeOnBackpressureLimit: true,
  message(ws, data) {
    const now = Date.now();
    if (now - ws.data.since >= 1000) { ws.data.since = now; ws.data.count = 0; }
    if (++ws.data.count > 25 || typeof data !== 'string') return ws.close(1008);
    let msg;
    try { msg = JSON.parse(data); } catch { return ws.close(1007); }
    signalHub.message(ws, msg, now);
  },
  close(ws) { signalHub.close(ws); },
};
for (const [scheme, ports] of [['http', httpPorts], ['https', httpsPorts]]) {
  for (const port of ports) {
    Bun.serve({ port, hostname: HOST, tls: scheme === 'https' ? tls : undefined, maxRequestBodySize: TELE_MAX_BODY, fetch: handle, websocket: signalWs });
    console.log('serving', ROOT, `on ${scheme}://${HOST}:${port}`);
  }
}
