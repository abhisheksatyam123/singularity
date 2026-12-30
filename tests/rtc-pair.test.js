import { describe, expect, test } from 'bun:test';
import {
  RTC_STAR_PROTOCOL_VERSION,
  packSignal,
  packStarSignal,
  unpackSignal,
  unpackStarSignal,
  waitForIce,
} from '../js/net/rtcSignal.js';
import {
  CHANNEL_BULK,
  CHANNEL_CONTROL,
  HOST_PEER_ID,
  MAX_RTC_GUESTS,
  createRtcGuest,
  createRtcHost,
} from '../js/net/rtcStar.js';
import {
  packSignal as duelPackSignal,
  unpackSignal as duelUnpackSignal,
  waitForIce as duelWaitForIce,
} from '../js/net/webrtcDuel.js';

function createFakeRtcWorld(opts = {}) {
  const created = [];
  const byLocalSdp = new Map();
  let seq = 0;

  class FakeChannel {
    constructor(label, options = {}) {
      this.label = label;
      this.ordered = options.ordered !== false;
      this.binaryType = 'arraybuffer';
      this.readyState = 'connecting';
      this.bufferedAmount = 0;
      this.bufferedAmountLowThreshold = 0;
      this.peer = null;
      this.onopen = null;
      this.onclose = null;
      this.onerror = null;
      this.onmessage = null;
      this.onbufferedamountlow = null;
      this.sent = [];
      this.closed = false;
      this.stall = false;
    }
    send(data) {
      if (this.readyState !== 'open') throw new Error('channel not open');
      this.sent.push(data);
      if (this.stall) {
        const size = typeof data === 'string' ? data.length : (data.byteLength || 0);
        this.bufferedAmount += size;
        return;
      }
      const peer = this.peer;
      if (peer && peer.readyState === 'open' && typeof peer.onmessage === 'function') {
        peer.onmessage({ data });
      }
    }
    drain(to = 0) {
      this.bufferedAmount = Math.min(this.bufferedAmount, to);
      if (this.bufferedAmount <= this.bufferedAmountLowThreshold) {
        this.onbufferedamountlow?.();
      }
    }
    close() {
      if (this.closed) return;
      this.closed = true;
      this.readyState = 'closed';
      this.onclose?.();
      const peer = this.peer;
      if (peer && !peer.closed) {
        peer.closed = true;
        peer.readyState = 'closed';
        peer.onclose?.();
      }
    }
  }

  class FakePC {
    constructor(config = {}) {
      this.id = ++seq;
      this.config = config;
      this.iceGatheringState = 'complete';
      this.connectionState = 'new';
      this.localDescription = null;
      this.remoteDescription = null;
      this.ondatachannel = null;
      this.onconnectionstatechange = null;
      this.channels = new Map();
      this.closed = false;
      this._listeners = new Map();
      this._remotePc = null;
      created.push(this);
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    createDataChannel(label, options) {
      const ch = new FakeChannel(label, options);
      this.channels.set(label, ch);
      return ch;
    }
    async createOffer() {
      return { type: 'offer', sdp: 'v=0\r\no=- ' + this.id + ' 1 IN IP4 127.0.0.1\r\ns=host-' + this.id + '\r\nt=0 0\r\n' };
    }
    async createAnswer() {
      return { type: 'answer', sdp: 'v=0\r\no=- ' + this.id + ' 2 IN IP4 127.0.0.1\r\ns=guest-' + this.id + '\r\nt=0 0\r\n' };
    }
    async setLocalDescription(desc) {
      this.localDescription = desc;
      byLocalSdp.set(desc.sdp, this);
    }
    async setRemoteDescription(desc) {
      if (opts.failSetRemoteDescription?.(this, desc)) {
        throw new Error('simulated setRemoteDescription failure');
      }
      this.remoteDescription = desc;
      const other = byLocalSdp.get(desc.sdp);
      if (desc.type === 'offer' && other) {
        this._remotePc = other;
        other._remotePc = this;
      }
      if (desc.type === 'answer' && other && other._remotePc === this) {
        // Connect data channels symmetrically like a real WebRTC handshake.
        for (const [label, hostCh] of this.channels.entries()) {
          const guestCh = new FakeChannel(label, { ordered: hostCh.ordered });
          hostCh.peer = guestCh;
          guestCh.peer = hostCh;
          other.channels.set(label, guestCh);
          other.ondatachannel?.({ channel: guestCh });
        }
        this.connectionState = 'connected';
        other.connectionState = 'connected';
        this.onconnectionstatechange?.();
        other.onconnectionstatechange?.();
        for (const hostCh of this.channels.values()) {
          const guestCh = hostCh.peer;
          hostCh.readyState = 'open';
          guestCh.readyState = 'open';
          hostCh.onopen?.();
          guestCh.onopen?.();
        }
      }
    }
    close() {
      if (this.closed) return;
      this.closed = true;
      this.connectionState = 'closed';
      for (const ch of this.channels.values()) {
        if (!ch.closed) {
          ch.closed = true;
          ch.readyState = 'closed';
        }
      }
    }
  }

  return { FakePC, FakeChannel, created, byLocalSdp };
}

function assertNoRtcObjects(val, seen = new Set()) {
  if (!val || typeof val !== 'object') return;
  if (seen.has(val)) return;
  seen.add(val);
  const ctorName = val.constructor?.name || '';
  expect(ctorName).not.toBe('FakePC');
  expect(ctorName).not.toBe('FakeChannel');
  expect(ctorName).not.toBe('RTCPeerConnection');
  expect(ctorName).not.toBe('RTCDataChannel');
  if (val instanceof Uint8Array || val instanceof ArrayBuffer) return;
  for (const k of Object.keys(val)) assertNoRtcObjects(val[k], seen);
}

describe('rtcStar: shared signal codec & ICE helper', () => {
  test('webrtcDuel re-exports the exact same shared helpers from rtcSignal', () => {
    expect(duelPackSignal).toBe(packSignal);
    expect(duelUnpackSignal).toBe(unpackSignal);
    expect(duelWaitForIce).toBe(waitForIce);
  });

  test('versioned star signal codes round-trip, reject wrong version, legacy, damaged, and expired codes', async () => {
    const sdp = 'v=0\r\no=- 123 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\na=candidate:1 1 udp 2122260223 192.168.1.2 50000 typ host\r\n';
    const nowMs = 1_700_000_000_000;
    const code = await packStarSignal('offer', sdp, { id: 'inv_1234', expiresAt: nowMs + 60_000 });
    expect(code.startsWith('R' + RTC_STAR_PROTOCOL_VERSION)).toBe(true);
    expect(code.length).toBeLessThan(600);

    const parsed = await unpackStarSignal(code, { now: nowMs });
    expect(parsed.type).toBe('offer');
    expect(parsed.id).toBe('inv_1234');
    expect(parsed.protocolVersion).toBe(RTC_STAR_PROTOCOL_VERSION);
    expect(parsed.sdp).toBe(sdp);

    // Wrong protocol version rejected with clear reason
    const v2Code = await packStarSignal('offer', sdp, { id: 'inv_v2', expiresAt: nowMs + 60_000, protocolVersion: 2 });
    await expect(unpackStarSignal(v2Code, { now: nowMs })).rejects.toThrow(/protocol version/i);
    await expect(unpackStarSignal(code, { expectedProtocolVersion: 9, now: nowMs })).rejects.toThrow(/protocol version/i);

    // Legacy duel code rejected with clear reason
    const legacy = await packSignal('offer', sdp);
    await expect(unpackStarSignal(legacy, { now: nowMs })).rejects.toThrow(/legacy duel/i);

    // Flipped character rejected by CRC32
    const last = code.at(-1);
    const flipped = code.slice(0, -1) + (last === 'A' ? 'B' : 'A');
    await expect(unpackStarSignal(flipped, { now: nowMs })).rejects.toThrow(/damaged|checksum/i);

    // Truncated / garbage rejected
    await expect(unpackStarSignal(code.slice(0, 20), { now: nowMs })).rejects.toThrow();
    await expect(unpackStarSignal('not-a-valid-code', { now: nowMs })).rejects.toThrow();

    // Expired code rejected
    await expect(unpackStarSignal(code, { now: nowMs + 60_001 })).rejects.toThrow(/expired/i);

    // Prefix version tamper caught
    const tampered = 'R2' + code.slice(2);
    await expect(unpackStarSignal(tampered, { now: nowMs })).rejects.toThrow(/protocol version/i);
  });

  test('waitForIce clears timers and resolves immediately on AbortSignal', async () => {
    const fakePc = {
      iceGatheringState: 'gathering',
      addEventListener() {},
      removeEventListener() {},
    };
    const ac = new AbortController();
    const p = waitForIce(fakePc, 60_000, { signal: ac.signal });
    ac.abort();
    await p;
  });
});

describe('rtcStar: pairing, seat limits, single-use & failure recovery', () => {
  test('host pairs up to 7 guests, each with unique inviteId, seat, and empty default iceServers', async () => {
    const world = createFakeRtcWorld();
    const hostEvents = [];
    const host = createRtcHost({ PeerConnection: world.FakePC });
    host.on('open', (e) => { assertNoRtcObjects(e); hostEvents.push(['open', e]); });
    host.on('close', (e) => { assertNoRtcObjects(e); hostEvents.push(['close', e]); });
    host.on('error', (e) => { assertNoRtcObjects(e); hostEvents.push(['error', e]); });

    expect(host.freeSeats()).toBe(MAX_RTC_GUESTS);
    const invites = [];
    const guests = [];
    const ids = new Set();

    for (let i = 0; i < MAX_RTC_GUESTS; i++) {
      const inv = await host.createInvite();
      assertNoRtcObjects(inv);
      expect(ids.has(inv.inviteId)).toBe(false);
      ids.add(inv.inviteId);
      invites.push(inv);
    }

    // All 7 seats taken -> 8th invite rejected
    expect(host.freeSeats()).toBe(0);
    await expect(host.createInvite()).rejects.toThrow(/full|pending/i);

    // Every host PC defaulted to zero ICE servers (LAN-only, no STUN/TURN)
    expect(world.created.length).toBe(MAX_RTC_GUESTS);
    for (const pc of world.created) {
      expect(pc.config.iceServers).toEqual([]);
      expect(pc.channels.has(CHANNEL_CONTROL)).toBe(true);
      expect(pc.channels.has(CHANNEL_BULK)).toBe(true);
    }

    // Reject reply for wrong invite without consuming either invite
    const guest0 = createRtcGuest({ PeerConnection: world.FakePC });
    const g0Reply = await guest0.acceptInvite(invites[0].code);
    assertNoRtcObjects(g0Reply);
    await expect(host.acceptReply(g0Reply.replyCode, invites[1].inviteId)).rejects.toThrow(/different invite/i);

    // Accept matching reply exactly once
    const accepted0 = await host.acceptReply(g0Reply.replyCode, invites[0].inviteId);
    assertNoRtcObjects(accepted0);
    expect(accepted0.seat).toBe(invites[0].seat);
    guests.push(guest0);

    // Second use of the same reply rejected
    await expect(host.acceptReply(g0Reply.replyCode)).rejects.toThrow(/unknown|used|expired/i);
    await expect(host.acceptReply(g0Reply.replyCode, invites[0].inviteId)).rejects.toThrow(/different invite|unknown|used|expired/i);

    // Guest cannot accept a second invite or a reply code
    await expect(guest0.acceptInvite(invites[1].code)).rejects.toThrow(/already accepted/i);
    const badGuest = createRtcGuest({ PeerConnection: world.FakePC });
    await expect(badGuest.acceptInvite(g0Reply.replyCode)).rejects.toThrow(/expected an invite/i);
    badGuest.closeAll();

    // Pair remaining 6 guests
    for (let i = 1; i < MAX_RTC_GUESTS; i++) {
      const g = createRtcGuest({ PeerConnection: world.FakePC });
      const { replyCode } = await g.acceptInvite(invites[i].code);
      await host.acceptReply(replyCode, invites[i].inviteId);
      guests.push(g);
    }

    expect(host.peers().length).toBe(MAX_RTC_GUESTS);
    expect(host.peers().every((p) => p.open)).toBe(true);
    assertNoRtcObjects(host.peers());
    expect(hostEvents.filter((e) => e[0] === 'open').length).toBe(MAX_RTC_GUESTS);

    // Closing one guest frees its seat immediately without affecting the other 6
    expect(host.closePeer(accepted0.peerId, 'kick')).toBe(true);
    expect(host.freeSeats()).toBe(1);
    expect(host.peers().length).toBe(MAX_RTC_GUESTS - 1);

    const replacement = await host.createInvite();
    expect(replacement.seat).toBe(accepted0.seat);
    expect(host.cancelInvite(replacement.inviteId)).toBe(true);
    expect(host.freeSeats()).toBe(1);

    for (const g of guests) g.closeAll();
    host.closeAll();
  });

  test('concurrent duplicate acceptReply succeeds exactly once', async () => {
    const world = createFakeRtcWorld();
    const host = createRtcHost({ PeerConnection: world.FakePC });
    const guest = createRtcGuest({ PeerConnection: world.FakePC });
    const inv = await host.createInvite();
    const { replyCode } = await guest.acceptInvite(inv.code);

    const results = await Promise.allSettled([
      host.acceptReply(replyCode),
      host.acceptReply(replyCode),
    ]);
    const okCount = results.filter((r) => r.status === 'fulfilled').length;
    expect(okCount).toBe(1);

    guest.closeAll();
    host.closeAll();
  });

  test('seat is freed on acceptReply failure and on invite expiry', async () => {
    let clock = 1_000_000;
    const world = createFakeRtcWorld({
      failSetRemoteDescription: (_pc, desc) => desc.type === 'answer',
    });
    const errors = [];
    const host = createRtcHost({
      PeerConnection: world.FakePC,
      now: () => clock,
      limits: { inviteTimeoutMs: 5000 },
    });
    host.on('error', (e) => errors.push(e));

    // Failure in setRemoteDescription frees the seat
    const inv1 = await host.createInvite();
    const guest1 = createRtcGuest({ PeerConnection: world.FakePC, now: () => clock });
    const { replyCode } = await guest1.acceptInvite(inv1.code);
    await expect(host.acceptReply(replyCode)).rejects.toThrow(/simulated/i);
    expect(host.freeSeats()).toBe(MAX_RTC_GUESTS);
    expect(host.peers().length).toBe(0);
    guest1.closeAll();

    // Expired invite is rejected and frees the seat
    const inv2 = await host.createInvite({ timeoutMs: 200 });
    expect(host.freeSeats()).toBe(MAX_RTC_GUESTS - 1);
    clock += 250;
    await expect(host.acceptReply(replyCode)).rejects.toThrow(/expired/i);
    expect(host.freeSeats()).toBe(MAX_RTC_GUESTS);
    expect(inv2.seat).toBe(1);

    // Real timer expiry also frees seat automatically
    const inv3 = await host.createInvite({ timeoutMs: 25 });
    expect(host.listInvites().length).toBe(1);
    await new Promise((r) => setTimeout(r, 60));
    expect(host.listInvites().length).toBe(0);
    expect(host.freeSeats()).toBe(MAX_RTC_GUESTS);
    expect(errors.some((e) => e.inviteId === inv3.inviteId && e.code === 'invite_expired')).toBe(true);

    host.closeAll();
  });
});

describe('rtcStar: channels, identity binding, limits & cleanup', () => {
  test('control JSON, peer identity bound to connection, and large chunked bulk transfer', async () => {
    const world = createFakeRtcWorld();
    const host = createRtcHost({ PeerConnection: world.FakePC });
    const g1 = createRtcGuest({ PeerConnection: world.FakePC });
    const g2 = createRtcGuest({ PeerConnection: world.FakePC });

    const hostMsgs = [];
    const g1Msgs = [];
    const g2Msgs = [];
    host.on('message', (m) => { assertNoRtcObjects(m); hostMsgs.push(m); });
    g1.on('message', (m) => g1Msgs.push(m));
    g2.on('message', (m) => g2Msgs.push(m));

    const i1 = await host.createInvite();
    const r1 = await g1.acceptInvite(i1.code);
    const p1 = await host.acceptReply(r1.replyCode);

    const i2 = await host.createInvite();
    const r2 = await g2.acceptInvite(i2.code);
    const p2 = await host.acceptReply(r2.replyCode);

    // Guest attempts to spoof peerId in payload -> event peerId still comes strictly from connection
    expect(g1.send(HOST_PEER_ID, { type: 'ping', peerId: 'host', fake: p2.peerId })).toBe(true);
    expect(hostMsgs[0].peerId).toBe(p1.peerId);
    expect(hostMsgs[0].channel).toBe(CHANNEL_CONTROL);
    expect(hostMsgs[0].data.peerId).toBe('host'); // payload untouched, identity separate

    // Guest cannot send to an arbitrary peerId
    expect(g1.send(p2.peerId, { type: 'nope' })).toBe(false);

    // Host sendToAll reaches both guests
    expect(host.sendToAll({ type: 'hello', n: 42 })).toBe(2);
    expect(g1Msgs[0]).toEqual({ peerId: HOST_PEER_ID, channel: CHANNEL_CONTROL, data: { type: 'hello', n: 42 } });
    expect(g2Msgs[0]).toEqual({ peerId: HOST_PEER_ID, channel: CHANNEL_CONTROL, data: { type: 'hello', n: 42 } });

    // 250 KiB bulk transfer chunked cleanly via snapshotWire
    const big = new Uint8Array(250 * 1024);
    for (let i = 0; i < big.length; i++) big[i] = (i * 31) & 0xff;
    expect(host.sendBulk(p1.peerId, big)).toBe(true);
    const bulkEv = g1Msgs.find((m) => m.channel === CHANNEL_BULK);
    expect(bulkEv).toBeDefined();
    expect(bulkEv.data.byteLength).toBe(big.byteLength);
    expect(bulkEv.data[0]).toBe(big[0]);
    expect(bulkEv.data[big.length - 1]).toBe(big[big.length - 1]);
    expect(g2Msgs.filter((m) => m.channel === CHANNEL_BULK).length).toBe(0);

    // Unsubscribe works
    const gotAfterOff = [];
    const unsub = g2.on('message', (m) => gotAfterOff.push(m));
    unsub();
    host.send(p2.peerId, { type: 'after_off' });
    expect(gotAfterOff.length).toBe(0);

    g1.closeAll();
    g2.closeAll();
    host.closeAll();
  });

  test('control size limit and slow-peer bulk backpressure close only the offending guest', async () => {
    const world = createFakeRtcWorld();
    const errors = [];
    const closed = [];
    const host = createRtcHost({
      PeerConnection: world.FakePC,
      limits: {
        maxControlBytes: 1024,
        maxBulkBytes: 128 * 1024,
        maxBulkBufferedBytes: 32 * 1024,
        bulkHighWaterMark: 16 * 1024,
        bulkLowWaterMark: 4 * 1024,
        bulkStallTimeoutMs: 500,
      },
    });
    host.on('error', (e) => errors.push(e));
    host.on('close', (e) => closed.push(e));

    const gSlow = createRtcGuest({ PeerConnection: world.FakePC });
    const gGood = createRtcGuest({ PeerConnection: world.FakePC });
    const goodMsgs = [];
    gGood.on('message', (m) => goodMsgs.push(m));

    const iSlow = await host.createInvite();
    const rSlow = await gSlow.acceptInvite(iSlow.code);
    const pSlow = await host.acceptReply(rSlow.replyCode);
    const slowPc = world.created[0];

    const iGood = await host.createInvite();
    const rGood = await gGood.acceptInvite(iGood.code);
    const pGood = await host.acceptReply(rGood.replyCode);

    // Outbound oversized control message refused without closing peer
    expect(host.send(pGood.peerId, { blob: 'x'.repeat(2048) })).toBe(false);
    expect(errors.some((e) => e.peerId === pGood.peerId && e.code === 'control_size')).toBe(true);
    expect(host.peers().find((p) => p.peerId === pGood.peerId)?.open).toBe(true);

    // Simulate slow guest whose bulk channel refuses to drain above maxBulkBufferedBytes
    const slowBulk = slowPc.channels.get(CHANNEL_BULK);
    slowBulk.stall = true;
    slowBulk.bufferedAmount = 40 * 1024;
    expect(host.sendBulk(pSlow.peerId, new Uint8Array(20 * 1024))).toBe(false);
    expect(errors.some((e) => e.peerId === pSlow.peerId && e.code === 'bulk_backpressure')).toBe(true);
    expect(closed.some((e) => e.peerId === pSlow.peerId)).toBe(true);

    // Healthy peer is completely unaffected
    expect(host.send(pGood.peerId, { type: 'still_alive' })).toBe(true);
    expect(goodMsgs.some((m) => m.data?.type === 'still_alive')).toBe(true);
    expect(host.peers().length).toBe(1);
    expect(host.peers()[0].peerId).toBe(pGood.peerId);

    gSlow.closeAll();
    gGood.closeAll();
    host.closeAll();
  });

  test('no timers leak after closeAll()', async () => {
    const active = new Set();
    const origSet = globalThis.setTimeout;
    const origClear = globalThis.clearTimeout;
    globalThis.setTimeout = (...args) => {
      const id = origSet(...args);
      active.add(id);
      return id;
    };
    globalThis.clearTimeout = (id) => {
      active.delete(id);
      return origClear(id);
    };
    try {
      const world = createFakeRtcWorld();
      const host = createRtcHost({
        PeerConnection: world.FakePC,
        limits: { inviteTimeoutMs: 60_000, bulkPollIntervalMs: 25, bulkStallTimeoutMs: 5000 },
      });
      const g = createRtcGuest({ PeerConnection: world.FakePC });
      const inv1 = await host.createInvite();
      await host.createInvite(); // leave one pending with active expiry timer
      const r1 = await g.acceptInvite(inv1.code);
      const p1 = await host.acceptReply(r1.replyCode);
      // Stall bulk briefly so poll & stall timers are armed
      const bulk = world.created[0].channels.get(CHANNEL_BULK);
      bulk.stall = true;
      bulk.bufferedAmount = 300 * 1024;
      host.sendBulk(p1.peerId, new Uint8Array(64 * 1024));
      expect(active.size).toBeGreaterThan(0);

      g.closeAll();
      host.closeAll();
      expect(active.size).toBe(0);
    } finally {
      globalThis.setTimeout = origSet;
      globalThis.clearTimeout = origClear;
    }
  });
});

describe('rtcStar: T6 adversarial & edge-case hardening', () => {
  test('guest with clock ahead of host can still accept a fresh invite (host enforces expiry)', async () => {
    const world = createFakeRtcWorld();
    const hostClock = 1_700_000_000_000;
    const guestClock = hostClock + 10 * 60 * 1000; // guest 10 minutes ahead
    const host = createRtcHost({ PeerConnection: world.FakePC, now: () => hostClock, limits: { inviteTimeoutMs: 60_000 } });
    const guest = createRtcGuest({ PeerConnection: world.FakePC, now: () => guestClock });

    const inv = await host.createInvite();
    const rep = await guest.acceptInvite(inv.code);
    const acc = await host.acceptReply(rep.replyCode, inv.inviteId);
    expect(acc.seat).toBe(inv.seat);
    expect(host.peers()[0].open).toBe(true);

    guest.closeAll();
    host.closeAll();
  });

  test('unpackStarSignal and unpackSignal reject oversized strings and corrupt deflate cleanly', async () => {
    const huge = 'R1zO-' + 'A'.repeat(100_000);
    await expect(unpackStarSignal(huge)).rejects.toThrow(/size|damaged|invalid/i);
    const hugeLegacy = 'S0O-' + 'A'.repeat(120_000);
    await expect(unpackSignal(hugeLegacy)).rejects.toThrow(/size|limit|invalid/i);

    // Build a real deflate bomb (1 MB of zeros compresses to ~1 KB)
    const zeros = new Uint8Array(1024 * 1024);
    const cs = new CompressionStream('deflate-raw');
    const w = cs.writable.getWriter();
    w.write(zeros);
    w.close();
    const zipped = new Uint8Array(await new Response(cs.readable).arrayBuffer());
    let bin = '';
    for (let i = 0; i < zipped.length; i++) bin += String.fromCharCode(zipped[i]);
    const b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    await expect(unpackSignal('S1O-' + b64)).rejects.toThrow(/limit|expand/i);
  });

  test('strips __proto__/constructor/prototype keys from inbound control JSON', async () => {
    const world = createFakeRtcWorld();
    const host = createRtcHost({ PeerConnection: world.FakePC });
    const guest = createRtcGuest({ PeerConnection: world.FakePC });
    const msgs = [];
    host.on('message', (m) => msgs.push(m));

    const inv = await host.createInvite();
    const rep = await guest.acceptInvite(inv.code);
    await host.acceptReply(rep.replyCode, inv.inviteId);

    const hostCtrl = world.created[0].channels.get(CHANNEL_CONTROL);
    hostCtrl.onmessage({ data: '{"type":"evil","__proto__":{"polluted":true},"constructor":{"x":1},"prototype":{"y":2},"ok":true}' });
    expect(msgs.length).toBe(1);
    expect(Object.prototype.hasOwnProperty.call(msgs[0].data, '__proto__')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(msgs[0].data, 'constructor')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(msgs[0].data, 'prototype')).toBe(false);
    expect(msgs[0].data.ok).toBe(true);
    expect(({}).polluted).toBeUndefined();

    guest.closeAll();
    host.closeAll();
  });

  test('rejects hostile bulk chunk headers (huge count, count flip, duplicate idx, zero-byte multi-chunk)', async () => {
    function makeFrame(id, idx, count, payloadLen) {
      const f = new Uint8Array(8 + payloadLen);
      const v = new DataView(f.buffer);
      v.setUint32(0, id, true);
      v.setUint16(4, idx, true);
      v.setUint16(6, count, true);
      return f;
    }

    for (const [label, frames] of [
      ['huge count 65535', [makeFrame(1, 0, 65535, 1)]],
      ['zero-byte multi-chunk', [makeFrame(2, 0, 2, 0)]],
      ['count flip mid-transfer', [makeFrame(3, 0, 2, 64), makeFrame(3, 1, 3, 64)]],
      ['duplicate chunk idx', [makeFrame(4, 0, 2, 64), makeFrame(4, 0, 2, 64)]],
    ]) {
      const world = createFakeRtcWorld();
      const host = createRtcHost({ PeerConnection: world.FakePC, limits: { maxBulkBytes: 64 * 1024 } });
      const guest = createRtcGuest({ PeerConnection: world.FakePC, limits: { maxBulkBytes: 64 * 1024 } });
      const errors = [];
      const closes = [];
      host.on('error', (e) => errors.push(e));
      host.on('close', (e) => closes.push(e));

      const inv = await host.createInvite();
      const rep = await guest.acceptInvite(inv.code);
      await host.acceptReply(rep.replyCode, inv.inviteId);

      const hostBulk = world.created[0].channels.get(CHANNEL_BULK);
      for (const f of frames) hostBulk.onmessage({ data: f });
      expect(closes.length, label + ' should close peer').toBe(1);
      expect(errors.some((e) => e.code === 'bulk_frame' || e.code === 'bulk_size'), label + ' should emit error').toBe(true);

      guest.closeAll();
      host.closeAll();
    }
  });

  test('open event always precedes message even if control receives before bulk opens', async () => {
    const world = createFakeRtcWorld();
    const host = createRtcHost({ PeerConnection: world.FakePC });
    const order = [];
    host.on('open', () => order.push('open'));
    host.on('message', (m) => order.push('msg:' + m.data.n));

    await host.createInvite();
    const pc = world.created[0];
    const ctrl = pc.channels.get(CHANNEL_CONTROL);
    const bulk = pc.channels.get(CHANNEL_BULK);

    // Only control opens first and receives a frame before bulk opens.
    ctrl.readyState = 'open';
    ctrl.onopen?.();
    ctrl.onmessage?.({ data: JSON.stringify({ n: 1 }) });
    expect(order).toEqual([]);

    // Once bulk opens, open fires BEFORE the buffered message.
    bulk.readyState = 'open';
    bulk.onopen?.();
    expect(order).toEqual(['open', 'msg:1']);

    host.closeAll();
  });

  test('pending invite failing before accept clears invite & expiry timer without clobbering a later seat occupant', async () => {
    const world = createFakeRtcWorld();
    const host = createRtcHost({ PeerConnection: world.FakePC, limits: { inviteTimeoutMs: 30 } });
    const inv1 = await host.createInvite();
    const pc1 = world.created[0];

    // Simulate PC failure before reply arrives
    pc1.connectionState = 'failed';
    pc1.onconnectionstatechange?.();
    expect(host.listInvites().length).toBe(0);
    expect(host.freeSeats()).toBe(MAX_RTC_GUESTS);

    // Allocate seat-1 again with a longer timeout
    const inv2 = await host.createInvite({ timeoutMs: 5000 });
    expect(inv2.seat).toBe(inv1.seat);
    await new Promise((r) => setTimeout(r, 50));
    expect(host.listInvites().length).toBe(1);
    expect(host.freeSeats()).toBe(MAX_RTC_GUESTS - 1);

    host.closeAll();
  });

  test('closeAll during ICE gathering rejects createInvite cleanly and frees all timers', async () => {
    const active = new Set();
    const origSet = globalThis.setTimeout;
    const origClear = globalThis.clearTimeout;
    globalThis.setTimeout = (...args) => { const id = origSet(...args); active.add(id); return id; };
    globalThis.clearTimeout = (id) => { active.delete(id); return origClear(id); };
    try {
      const world = createFakeRtcWorld();
      const origCreate = world.FakePC;
      class GatheringPC extends origCreate {
        constructor(cfg) { super(cfg); this.iceGatheringState = 'gathering'; }
      }
      const host = createRtcHost({ PeerConnection: GatheringPC, limits: { iceTimeoutMs: 60_000, inviteTimeoutMs: 60_000 } });
      const pending = host.createInvite();
      await new Promise((r) => origSet(r, 10));
      host.closeAll();
      await expect(pending).rejects.toThrow(/cancel|closed/i);
      expect(host.listInvites().length).toBe(0);
      expect(active.size).toBe(0);
    } finally {
      globalThis.setTimeout = origSet;
      globalThis.clearTimeout = origClear;
    }
  });

  test('oversized inbound control string closes peer before UTF-8 encode; pre-open flood closes peer', async () => {
    const world = createFakeRtcWorld();
    const errors = [];
    const closes = [];
    const host = createRtcHost({ PeerConnection: world.FakePC, limits: { maxControlBytes: 1024 } });
    host.on('error', (e) => errors.push(e));
    host.on('close', (e) => closes.push(e));

    const guest = createRtcGuest({ PeerConnection: world.FakePC });
    const inv = await host.createInvite();
    const rep = await guest.acceptInvite(inv.code);
    await host.acceptReply(rep.replyCode, inv.inviteId);

    const ctrl = world.created[0].channels.get(CHANNEL_CONTROL);
    ctrl.onmessage({ data: 'x'.repeat(2048) });
    expect(errors.some((e) => e.code === 'control_size')).toBe(true);
    expect(closes.length).toBe(1);

    // Pre-open flood (> 16 frames while bulk still connecting) closes pending invite cleanly
    const inv2 = await host.createInvite();
    const pc2 = world.created[2];
    const c2 = pc2.channels.get(CHANNEL_CONTROL);
    c2.readyState = 'open';
    c2.onopen?.();
    for (let i = 0; i < 20; i++) c2.onmessage?.({ data: '{"n":' + i + '}' });
    expect(errors.some((e) => e.code === 'pre_open_flood')).toBe(true);
    expect(host.listInvites().some((x) => x.inviteId === inv2.inviteId)).toBe(false);

    guest.closeAll();
    host.closeAll();
  });

  test('ICE state disconnected keeps peer alive and recovers; failed closes exactly once', async () => {
    const world = createFakeRtcWorld();
    const host = createRtcHost({ PeerConnection: world.FakePC });
    const guest = createRtcGuest({ PeerConnection: world.FakePC });
    const closes = [];
    host.on('close', (e) => closes.push(e));

    const inv = await host.createInvite();
    const rep = await guest.acceptInvite(inv.code);
    const acc = await host.acceptReply(rep.replyCode, inv.inviteId);
    const pc = world.created[0];

    pc.connectionState = 'disconnected';
    pc.onconnectionstatechange?.();
    expect(host.peers().length).toBe(1);
    expect(closes.length).toBe(0);

    pc.connectionState = 'connected';
    pc.onconnectionstatechange?.();
    expect(host.send(acc.peerId, { type: 'recovered' })).toBe(true);

    pc.connectionState = 'failed';
    pc.onconnectionstatechange?.();
    pc.connectionState = 'closed';
    pc.onconnectionstatechange?.();
    expect(closes.length).toBe(1);
    expect(host.peers().length).toBe(0);

    guest.closeAll();
    host.closeAll();
  });

  test('sendToAll respects { exclude } on host and guest', async () => {
    const world = createFakeRtcWorld();
    const host = createRtcHost({ PeerConnection: world.FakePC });
    const g1 = createRtcGuest({ PeerConnection: world.FakePC });
    const g2 = createRtcGuest({ PeerConnection: world.FakePC });
    const g3 = createRtcGuest({ PeerConnection: world.FakePC });
    const hMsgs = [], m1 = [], m2 = [], m3 = [];
    host.on('message', (m) => hMsgs.push(m.data));
    g1.on('message', (m) => m1.push(m.data));
    g2.on('message', (m) => m2.push(m.data));
    g3.on('message', (m) => m3.push(m.data));

    const p1 = await host.acceptReply((await g1.acceptInvite((await host.createInvite()).code)).replyCode);
    const p2 = await host.acceptReply((await g2.acceptInvite((await host.createInvite()).code)).replyCode);
    await host.acceptReply((await g3.acceptInvite((await host.createInvite()).code)).replyCode);

    expect(host.sendToAll({ type: 'tick_sync', tick: 10 }, { exclude: p2.peerId })).toBe(2);
    expect(m1).toEqual([{ type: 'tick_sync', tick: 10 }]);
    expect(m2).toEqual([]);
    expect(m3).toEqual([{ type: 'tick_sync', tick: 10 }]);

    expect(g1.sendToAll({ type: 'noop' }, { exclude: HOST_PEER_ID })).toBe(0);
    expect(hMsgs).toEqual([]);
    expect(g1.sendToAll({ type: 'hi' }, { exclude: p1.peerId })).toBe(1);
    expect(hMsgs).toEqual([{ type: 'hi' }]);

    g1.closeAll();
    g2.closeAll();
    g3.closeAll();
    host.closeAll();
  });

  test('repeated malformed control JSON closes only the offending peer', async () => {
    const world = createFakeRtcWorld();
    const errors = [];
    const closes = [];
    const host = createRtcHost({ PeerConnection: world.FakePC });
    host.on('error', (e) => errors.push(e));
    host.on('close', (e) => closes.push(e));

    const gBad = createRtcGuest({ PeerConnection: world.FakePC });
    const gGood = createRtcGuest({ PeerConnection: world.FakePC });
    const goodMsgs = [];
    gGood.on('message', (m) => goodMsgs.push(m.data));

    const pBad = await host.acceptReply((await gBad.acceptInvite((await host.createInvite()).code)).replyCode);
    const badCtrl = world.created[0].channels.get(CHANNEL_CONTROL);
    const pGood = await host.acceptReply((await gGood.acceptInvite((await host.createInvite()).code)).replyCode);

    // Interleaving valid JSON must not reset the malformed cap.
    for (let i = 0; i < 8; i++) {
      badCtrl.onmessage({ data: '{bad-json' });
      if (i === 3) badCtrl.onmessage({ data: '{"ok":true}' });
    }
    expect(closes.length).toBe(1);
    expect(closes[0].peerId).toBe(pBad.peerId);
    expect(errors.some((e) => e.peerId === pBad.peerId && e.code === 'malformed_flood')).toBe(true);
    expect(host.peers().map((p) => p.peerId)).toEqual([pGood.peerId]);
    expect(host.send(pGood.peerId, { type: 'still_ok' })).toBe(true);
    expect(goodMsgs).toEqual([{ type: 'still_ok' }]);

    gBad.closeAll();
    gGood.closeAll();
    host.closeAll();
  });
});
