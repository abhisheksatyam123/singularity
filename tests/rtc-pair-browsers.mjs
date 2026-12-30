#!/usr/bin/env bun
/**
 * Real multi-browser WebRTC star transport test (NOT part of `bun test`).
 * Run: bun tests/rtc-pair-browsers.mjs
 *
 * Tests:
 *  1. Chromium host + 7 Chromium guests (separate BrowserContexts)
 *  2. Zero WebSocket connections & zero non-static-GET requests after page load
 *  3. Invite/reply code lengths (for copy/paste & QR feasibility)
 *  4. sendToAll, guest->host identity-bound control messages
 *  5. 5 MB bulk transfer while control messages keep flowing (measures delay)
 *  6. Closing 1 guest leaves the other 6 healthy & frees the seat
 *  7. Cross-browser: Chromium host + Firefox guest, Chromium host + WebKit guest
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWED_FILES = new Map([
  ['/js/net/rtcStar.js', { file: path.join(ROOT, 'js/net/rtcStar.js'), type: 'text/javascript; charset=utf-8' }],
  ['/js/net/rtcSignal.js', { file: path.join(ROOT, 'js/net/rtcSignal.js'), type: 'text/javascript; charset=utf-8' }],
  ['/js/net/snapshotWire.js', { file: path.join(ROOT, 'js/net/snapshotWire.js'), type: 'text/javascript; charset=utf-8' }],
]);

const HARNESS_HTML = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>rtcStar test</title></head>
<body>
<script type="module">
import { createRtcHost, createRtcGuest } from '/js/net/rtcStar.js';

function fnv1a(bytes) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    h = Math.imul(h ^ bytes[i], 16777619) >>> 0;
  }
  return h >>> 0;
}

const events = [];
let node = null;
const wsAttempts = [];
const OrigWS = globalThis.WebSocket;
if (OrigWS) {
  globalThis.WebSocket = function (...args) {
    wsAttempts.push(String(args[0] || ''));
    throw new Error('WebSocket forbidden in static P2P test');
  };
}

globalThis.__rtc = {
  events,
  wsAttempts,
  fnv1a,
  initHost(opts = {}) {
    node = createRtcHost(opts);
    node.on('open', (e) => events.push({ kind: 'open', ...e, at: performance.now() }));
    node.on('close', (e) => events.push({ kind: 'close', ...e, at: performance.now() }));
    node.on('error', (e) => events.push({ kind: 'error', ...e, at: performance.now() }));
    node.on('message', (e) => {
      if (e.channel === 'bulk') {
        events.push({ kind: 'message', peerId: e.peerId, channel: 'bulk', size: e.data.byteLength, hash: fnv1a(e.data), transferId: e.transferId, at: performance.now() });
      } else {
        events.push({ kind: 'message', peerId: e.peerId, channel: 'control', data: e.data, at: performance.now() });
      }
    });
    return { role: node.role, maxGuests: node.maxGuests, protocolVersion: node.protocolVersion };
  },
  initGuest(opts = {}) {
    node = createRtcGuest(opts);
    node.on('open', (e) => events.push({ kind: 'open', ...e, at: performance.now() }));
    node.on('close', (e) => events.push({ kind: 'close', ...e, at: performance.now() }));
    node.on('error', (e) => events.push({ kind: 'error', ...e, at: performance.now() }));
    node.on('message', (e) => {
      if (e.channel === 'bulk') {
        events.push({ kind: 'message', peerId: e.peerId, channel: 'bulk', size: e.data.byteLength, hash: fnv1a(e.data), transferId: e.transferId, at: performance.now() });
      } else {
        events.push({ kind: 'message', peerId: e.peerId, channel: 'control', data: e.data, at: performance.now() });
      }
    });
    return { role: node.role, protocolVersion: node.protocolVersion };
  },
  createInvite: (opts) => node.createInvite(opts),
  acceptInvite: (code) => node.acceptInvite(code),
  acceptReply: (code, id) => node.acceptReply(code, id),
  send: (peerId, msg) => node.send(peerId, msg),
  sendToAll: (msg) => node.sendToAll(msg),
  sendBulkTest(peerId, byteLen) {
    const buf = new Uint8Array(byteLen);
    let x = 0x12345678;
    for (let i = 0; i < byteLen; i++) {
      x = (Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) + i) >>> 0;
      buf[i] = x & 0xff;
    }
    const hash = fnv1a(buf);
    const t0 = performance.now();
    const ok = node.sendBulk(peerId, buf);
    return { ok, size: byteLen, hash, t0 };
  },
  peers: () => node.peers(),
  freeSeats: () => node.freeSeats(),
  closePeer: (peerId, reason) => node.closePeer(peerId, reason),
  closeAll: (reason) => node?.closeAll(reason),
  now: () => performance.now(),
};
</script>
</body>
</html>`;

function startStaticServer() {
  const requests = [];
  const wsUpgrades = [];
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    requests.push({ method: req.method, path: urlPath });
    if (req.method !== 'GET') {
      res.writeHead(405, { 'content-type': 'text/plain' });
      res.end('Method Not Allowed');
      return;
    }
    if (urlPath === '/rtc-test.html' || urlPath === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(HARNESS_HTML);
      return;
    }
    const entry = ALLOWED_FILES.get(urlPath);
    if (!entry) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('Not Found');
      return;
    }
    const body = fs.readFileSync(entry.file);
    res.writeHead(200, { 'content-type': entry.type, 'cache-control': 'no-store' });
    res.end(body);
  });
  server.on('upgrade', (req, socket) => {
    wsUpgrades.push(req.url || '');
    socket.destroy();
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        url: 'http://127.0.0.1:' + addr.port + '/rtc-test.html',
        port: addr.port,
        requests,
        wsUpgrades,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

async function openHarnessPage(browser, url, tracker) {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on('websocket', (ws) => tracker.wsSeen.push(ws.url()));
  await page.route('**/*', (route) => {
    const req = route.request();
    const isLocalStatic = req.url().startsWith(new URL(url).origin) && req.method() === 'GET';
    if (!isLocalStatic) {
      tracker.blocked.push(req.method() + ' ' + req.url());
      return route.abort();
    }
    return route.continue();
  });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => Boolean(globalThis.__rtc), { timeout: 10_000 });
  return { context, page };
}

async function waitFor(fn, label, timeoutMs = 15_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = await fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error('Timed out waiting for: ' + label);
}

function stats(arr) {
  if (!arr.length) return { count: 0, min: 0, avg: 0, max: 0 };
  const sorted = [...arr].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  return {
    count: sorted.length,
    min: +sorted[0].toFixed(2),
    avg: +(sum / sorted.length).toFixed(2),
    max: +sorted.at(-1).toFixed(2),
  };
}

const server = await startStaticServer();
const tracker = { wsSeen: [], blocked: [] };
let crBrowser = null;
let ffBrowser = null;
let wkBrowser = null;

try {
  console.log('Static server listening at ' + server.url);
  crBrowser = await chromium.launch({ headless: true });

  // 1. Chromium host + 7 Chromium guests (separate BrowserContexts)
  const hostWrap = await openHarnessPage(crBrowser, server.url, tracker);
  await hostWrap.page.evaluate(() => globalThis.__rtc.initHost());

  const guestWraps = [];
  const inviteLens = [];
  const replyLens = [];
  const pairStart = Date.now();

  for (let i = 0; i < 7; i++) {
    const gw = await openHarnessPage(crBrowser, server.url, tracker);
    await gw.page.evaluate(() => globalThis.__rtc.initGuest());
    guestWraps.push(gw);
  }

  const reqsAfterLoad = server.requests.length;

  const peerIds = [];
  for (let i = 0; i < 7; i++) {
    const inv = await hostWrap.page.evaluate(() => globalThis.__rtc.createInvite());
    inviteLens.push(inv.code.length);
    const rep = await guestWraps[i].page.evaluate((code) => globalThis.__rtc.acceptInvite(code), inv.code);
    replyLens.push(rep.replyCode.length);
    const acc = await hostWrap.page.evaluate(([rc, id]) => globalThis.__rtc.acceptReply(rc, id), [rep.replyCode, inv.inviteId]);
    peerIds.push(acc.peerId);
  }

  await waitFor(
    () => hostWrap.page.evaluate(() => globalThis.__rtc.peers().filter((p) => p.open).length === 7),
    'all 7 Chromium guests open on host',
  );
  for (let i = 0; i < 7; i++) {
    await waitFor(
      () => guestWraps[i].page.evaluate(() => globalThis.__rtc.peers().some((p) => p.open)),
      'guest ' + (i + 1) + ' open',
    );
  }
  const pairMs = Date.now() - pairStart;
  console.log('PASS: Chromium host + 7 Chromium guests paired in ' + pairMs + ' ms');
  console.log('  invite code length:', stats(inviteLens));
  console.log('  reply  code length:', stats(replyLens));

  // Verify sendToAll reaches all 7 guests
  await hostWrap.page.evaluate(() => globalThis.__rtc.sendToAll({ type: 'broadcast', seq: 1 }));
  for (let i = 0; i < 7; i++) {
    await waitFor(
      () => guestWraps[i].page.evaluate(() => globalThis.__rtc.events.some((e) => e.kind === 'message' && e.data?.type === 'broadcast')),
      'guest ' + (i + 1) + ' received broadcast',
    );
  }
  console.log('PASS: sendToAll delivered to all 7 guests');

  // Each guest sends a control message with spoofed peerId -> verify real seat peerId
  for (let i = 0; i < 7; i++) {
    await guestWraps[i].page.evaluate((idx) => globalThis.__rtc.send('host', { type: 'hello', from: idx, peerId: 'host' }), i);
  }
  await waitFor(
    () => hostWrap.page.evaluate(() => globalThis.__rtc.events.filter((e) => e.kind === 'message' && e.data?.type === 'hello').length === 7),
    'host received all 7 guest hellos',
  );
  const helloPeerIds = await hostWrap.page.evaluate(() =>
    globalThis.__rtc.events.filter((e) => e.kind === 'message' && e.data?.type === 'hello').map((e) => e.peerId).sort(),
  );
  if (JSON.stringify(helloPeerIds) !== JSON.stringify([...peerIds].sort())) {
    throw new Error('Identity mismatch: ' + JSON.stringify(helloPeerIds) + ' vs ' + JSON.stringify(peerIds));
  }
  console.log('PASS: all 7 guest->host messages bound to true connection peerIds (spoof ignored)');

  // 5 MB bulk transfer to seat-1 while control pings keep arriving on seat-1 and seat-2
  const targetPeer = peerIds[0];
  const controlPeer = peerIds[1];
  const bulkSize = 5 * 1024 * 1024;
  const bulkStartWall = Date.now();
  const bulkMeta = await hostWrap.page.evaluate(([pid, sz]) => globalThis.__rtc.sendBulkTest(pid, sz), [targetPeer, bulkSize]);

  let pingSeq = 0;
  let bulkArrived = null;
  const pingTimer = setInterval(async () => {
    const seq = ++pingSeq;
    try {
      await hostWrap.page.evaluate(([p1, p2, s]) => {
        const sentAt = performance.now();
        globalThis.__rtc.send(p1, { type: 'ping', seq: s, sentAt });
        globalThis.__rtc.send(p2, { type: 'ping', seq: s, sentAt });
      }, [targetPeer, controlPeer, seq]);
    } catch { /* ignore on exit */ }
  }, 50);

  try {
    bulkArrived = await waitFor(
      () => guestWraps[0].page.evaluate((h) => globalThis.__rtc.events.find((e) => e.kind === 'message' && e.channel === 'bulk' && e.hash === h) || null, bulkMeta.hash),
      '5 MB bulk arrival at guest 1',
      30_000,
    );
  } finally {
    clearInterval(pingTimer);
  }
  const bulkMs = Date.now() - bulkStartWall;
  const mbps = (5 / (bulkMs / 1000)).toFixed(2);

  // Measure host->guest control message RTTs using echoed pong timestamps for apples-to-apples single-clock delta
  const g1Pings = await guestWraps[0].page.evaluate(() => globalThis.__rtc.events.filter((e) => e.kind === 'message' && e.data?.type === 'ping').map((e) => e.data));
  const g2Pings = await guestWraps[1].page.evaluate(() => globalThis.__rtc.events.filter((e) => e.kind === 'message' && e.data?.type === 'ping').map((e) => e.data));
  for (const p of g1Pings) {
    await guestWraps[0].page.evaluate((d) => globalThis.__rtc.send('host', { type: 'pong', tag: 'g1', seq: d.seq, sentAt: d.sentAt }), p);
  }
  for (const p of g2Pings) {
    await guestWraps[1].page.evaluate((d) => globalThis.__rtc.send('host', { type: 'pong', tag: 'g2', seq: d.seq, sentAt: d.sentAt }), p);
  }
  await waitFor(
    () => hostWrap.page.evaluate((want) => globalThis.__rtc.events.filter((e) => e.kind === 'message' && e.data?.type === 'pong').length >= want, g1Pings.length + g2Pings.length),
    'control pong measurements',
  );
  // Also measure live one-shot RTT while idle for comparison
  const idleRtt = await hostWrap.page.evaluate(async (pid) => {
    const t0 = performance.now();
    globalThis.__rtc.send(pid, { type: 'idle_ping', t0 });
    return t0;
  }, targetPeer);
  await waitFor(
    () => guestWraps[0].page.evaluate((t0) => {
      const hit = globalThis.__rtc.events.find((e) => e.kind === 'message' && e.data?.type === 'idle_ping' && e.data.t0 === t0);
      if (hit) { globalThis.__rtc.send('host', { type: 'idle_pong', t0 }); return true; }
      return false;
    }, idleRtt),
    'idle ping on guest 1',
  );
  const idlePong = await waitFor(
    () => hostWrap.page.evaluate((t0) => globalThis.__rtc.events.find((e) => e.kind === 'message' && e.data?.type === 'idle_pong' && e.data.t0 === t0) || null, idleRtt),
    'idle pong on host',
  );
  // Measure receive spacing AND how many pings arrived BEFORE the 5 MB bulk message finished (same clock on g1!).
  const g1Timing = await guestWraps[0].page.evaluate((h) => {
    const evs = globalThis.__rtc.events.filter((e) => e.kind === 'message' && e.data?.type === 'ping');
    const bulkEv = globalThis.__rtc.events.find((e) => e.kind === 'message' && e.channel === 'bulk' && e.hash === h);
    const beforeBulk = bulkEv ? evs.filter((e) => e.at < bulkEv.at).length : 0;
    const gaps = evs.slice(1).map((e, i) => e.at - evs[i].at);
    return { beforeBulk, total: evs.length, spanMs: evs.length > 1 ? +(evs.at(-1).at - evs[0].at).toFixed(1) : 0, bulkAfterFirstPingMs: bulkEv && evs.length ? +(bulkEv.at - evs[0].at).toFixed(1) : 0, gaps };
  }, bulkMeta.hash);
  console.log('  g1 timing vs bulk arrival:', { beforeBulk: g1Timing.beforeBulk, total: g1Timing.total, spanMs: g1Timing.spanMs, bulkAfterFirstPingMs: g1Timing.bulkAfterFirstPingMs });
  const g1GapArr = g1Timing.gaps;
  const g2GapArr = await guestWraps[1].page.evaluate(() => {
    const evs = globalThis.__rtc.events.filter((e) => e.kind === 'message' && e.data?.type === 'ping');
    return evs.slice(1).map((e, i) => e.at - evs[i].at);
  });
  console.log('PASS: 5 MB bulk transfer verified (size=' + bulkArrived.size + ', hash=' + bulkArrived.hash + ') in ' + bulkMs + ' ms (' + mbps + ' MB/s)');
  console.log('  control ping arrivals during bulk (g1 target):', g1Pings.length, 'inter-arrival ms:', stats(g1GapArr));
  console.log('  control ping arrivals during bulk (g2 other): ', g2Pings.length, 'inter-arrival ms:', stats(g2GapArr));
  console.log('  idle control RTT (g1): ' + (idlePong.at - idleRtt).toFixed(2) + ' ms');

  // Close guest 1 without affecting the other 6
  const closedPeerId = peerIds[0];
  await hostWrap.page.evaluate((pid) => globalThis.__rtc.closePeer(pid, 'test_close'), closedPeerId);
  await waitFor(
    () => hostWrap.page.evaluate(() => globalThis.__rtc.freeSeats() === 1 && globalThis.__rtc.peers().length === 6),
    'seat freed after closing 1 guest',
  );
  await hostWrap.page.evaluate(() => globalThis.__rtc.sendToAll({ type: 'after_close', ok: true }));
  for (let i = 1; i < 7; i++) {
    await waitFor(
      () => guestWraps[i].page.evaluate(() => globalThis.__rtc.events.some((e) => e.kind === 'message' && e.data?.type === 'after_close')),
      'remaining guest ' + (i + 1) + ' received post-close broadcast',
    );
  }
  console.log('PASS: closing 1 guest freed its seat and left all 6 remaining guests healthy');

  // Verify ZERO extra HTTP requests & ZERO WebSockets after loading
  const postLoadReqs = server.requests.slice(reqsAfterLoad);
  const wsEvents = {
    serverUpgrades: server.wsUpgrades.length,
    pwWebsockets: tracker.wsSeen.length,
    blockedRequests: tracker.blocked.length,
    postLoadHttp: postLoadReqs.length,
  };
  if (wsEvents.serverUpgrades || wsEvents.pwWebsockets || wsEvents.blockedRequests || wsEvents.postLoadHttp) {
    throw new Error('Unexpected network activity after load: ' + JSON.stringify(wsEvents));
  }
  console.log('PASS: zero WebSockets, zero non-GET/external requests, zero post-load HTTP requests:', wsEvents);

  // Close 7-guest Chromium contexts cleanly before cross-browser checks
  for (const gw of guestWraps) await gw.context.close();
  await hostWrap.context.close();

  // 2. Cross-browser: Chromium host + Firefox guest
  try {
    ffBrowser = await firefox.launch({ headless: true });
    const h = await openHarnessPage(crBrowser, server.url, tracker);
    const f = await openHarnessPage(ffBrowser, server.url, tracker);
    await h.page.evaluate(() => globalThis.__rtc.initHost());
    await f.page.evaluate(() => globalThis.__rtc.initGuest());
    const t0 = Date.now();
    const inv = await h.page.evaluate(() => globalThis.__rtc.createInvite());
    const rep = await f.page.evaluate((c) => globalThis.__rtc.acceptInvite(c), inv.code);
    const acc = await h.page.evaluate(([r, id]) => globalThis.__rtc.acceptReply(r, id), [rep.replyCode, inv.inviteId]);
    await waitFor(() => h.page.evaluate(() => globalThis.__rtc.peers().some((p) => p.open)), 'Firefox guest open on Chromium host');
    await waitFor(() => f.page.evaluate(() => globalThis.__rtc.peers().some((p) => p.open)), 'Chromium host open on Firefox guest');
    await h.page.evaluate((pid) => globalThis.__rtc.send(pid, { type: 'cross', browser: 'firefox' }), acc.peerId);
    await waitFor(() => f.page.evaluate(() => globalThis.__rtc.events.some((e) => e.data?.browser === 'firefox')), 'Firefox received control');
    await f.page.evaluate(() => globalThis.__rtc.send('host', { type: 'cross_reply', ok: true }));
    await waitFor(() => h.page.evaluate(() => globalThis.__rtc.events.some((e) => e.data?.type === 'cross_reply')), 'Chromium received Firefox reply');
    console.log('PASS: Chromium host <-> Firefox guest in ' + (Date.now() - t0) + ' ms (invite=' + inv.code.length + ', reply=' + rep.replyCode.length + ')');
    await h.context.close();
    await f.context.close();
  } catch (err) {
    console.log('FAIL/SKIP Firefox guest:', err.message);
  }

  // 3. Cross-browser: Chromium host + WebKit guest
  try {
    wkBrowser = await webkit.launch({ headless: true });
    const h = await openHarnessPage(crBrowser, server.url, tracker);
    const w = await openHarnessPage(wkBrowser, server.url, tracker);
    const hasRtc = await w.page.evaluate(() => typeof globalThis.RTCPeerConnection === 'function');
    if (!hasRtc) {
      console.log('SKIP: WebKit build has no RTCPeerConnection');
    } else {
      await h.page.evaluate(() => globalThis.__rtc.initHost());
      await w.page.evaluate(() => globalThis.__rtc.initGuest());
      const t0 = Date.now();
      const inv = await h.page.evaluate(() => globalThis.__rtc.createInvite());
      const rep = await w.page.evaluate((c) => globalThis.__rtc.acceptInvite(c), inv.code);
      const acc = await h.page.evaluate(([r, id]) => globalThis.__rtc.acceptReply(r, id), [rep.replyCode, inv.inviteId]);
      await waitFor(() => h.page.evaluate(() => globalThis.__rtc.peers().some((p) => p.open)), 'WebKit guest open on Chromium host', 10_000);
      await waitFor(() => w.page.evaluate(() => globalThis.__rtc.peers().some((p) => p.open)), 'Chromium host open on WebKit guest', 10_000);
      await h.page.evaluate((pid) => globalThis.__rtc.send(pid, { type: 'cross', browser: 'webkit' }), acc.peerId);
      await waitFor(() => w.page.evaluate(() => globalThis.__rtc.events.some((e) => e.data?.browser === 'webkit')), 'WebKit received control');
      await w.page.evaluate(() => globalThis.__rtc.send('host', { type: 'cross_reply', ok: true }));
      await waitFor(() => h.page.evaluate(() => globalThis.__rtc.events.some((e) => e.data?.type === 'cross_reply')), 'Chromium received WebKit reply');
      console.log('PASS: Chromium host <-> WebKit guest in ' + (Date.now() - t0) + ' ms (invite=' + inv.code.length + ', reply=' + rep.replyCode.length + ')');
    }
    await h.context.close();
    await w.context.close();
  } catch (err) {
    console.log('FAIL/SKIP WebKit guest:', err.message);
  }
} finally {
  if (wkBrowser) await wkBrowser.close().catch(() => {});
  if (ffBrowser) await ffBrowser.close().catch(() => {});
  if (crBrowser) await crBrowser.close().catch(() => {});
  await server.close().catch(() => {});
}
