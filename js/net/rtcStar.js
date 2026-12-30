/**
 * Direct WebRTC star transport for one host browser and up to seven guests.
 * Zero DOM, zero WebSocket, zero signalling endpoints, zero ICE servers by default, zero game rules.
 * SDP signal encoding and ICE gathering live in `js/net/rtcSignal.js`.
 */
import { RTC_STAR_PROTOCOL_VERSION, packStarSignal, unpackStarSignal, waitForIce } from './rtcSignal.js';
import { DEFAULT_CHUNK_PAYLOAD, createChunkAssembler, splitChunks } from './snapshotWire.js';

export const MAX_RTC_GUESTS = 7;
export const HOST_PEER_ID = 'host';
export const CHANNEL_CONTROL = 'control';
export const CHANNEL_BULK = 'bulk';

const CHUNK_HEADER_BYTES = 8;
const MAX_PRE_OPEN_FRAMES = 16;
const MAX_MALFORMED_MESSAGES = 8;
const FORBIDDEN_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const LIMITS = Object.freeze({
  maxControlBytes: 64 * 1024,
  maxControlBufferedBytes: 1 * 1024 * 1024,
  maxBulkBytes: 16 * 1024 * 1024,
  maxBulkBufferedBytes: 8 * 1024 * 1024,
  maxQueuedBulkBytes: 32 * 1024 * 1024,
  bulkHighWaterMark: 256 * 1024,
  bulkLowWaterMark: 64 * 1024,
  bulkStallTimeoutMs: 15_000,
  bulkPollIntervalMs: 50,
  chunkPayloadBytes: DEFAULT_CHUNK_PAYLOAD,
  inviteTimeoutMs: 5 * 60 * 1000,
  iceTimeoutMs: 1800,
  iceSoftWaitMs: 450,
});

const enc = new TextEncoder();
const safeJsonReviver = (key, value) => (FORBIDDEN_JSON_KEYS.has(key) ? undefined : value);

let _localIdSeq = 0;
function makePendingId() {
  _localIdSeq += 1;
  const buf = new Uint8Array(6);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(buf);
  } else {
    let x = ((Date.now() & 0xffffffff) ^ Math.imul(_localIdSeq, 0x9e3779b1)) >>> 0;
    for (let i = 0; i < buf.length; i++) {
      x = (Math.imul(x ^ (x >>> 16), 0x45d9f3b) + i) >>> 0;
      buf[i] = x & 0xff;
    }
  }
  let hex = '';
  for (let i = 0; i < buf.length; i++) hex += buf[i].toString(16).padStart(2, '0');
  return hex;
}

function createEmitter() {
  const listeners = new Map();
  const on = (event, fn) => {
    if (typeof fn !== 'function') return () => {};
    let set = listeners.get(event);
    if (!set) { set = new Set(); listeners.set(event, set); }
    set.add(fn);
    return () => set.delete(fn);
  };
  const off = (event, fn) => { listeners.get(event)?.delete(fn); };
  const emit = (event, payload) => {
    const set = listeners.get(event);
    if (!set || set.size === 0) return;
    for (const fn of Array.from(set)) {
      try { fn(payload); } catch { /* listener errors must not break transport */ }
    }
  };
  return { on, off, emit, clear: () => listeners.clear() };
}

function resolveLimits(raw = {}) {
  const out = { ...LIMITS };
  for (const k of Object.keys(LIMITS)) {
    const v = raw[k];
    if (Number.isFinite(v) && v >= 0) out[k] = v;
  }
  if (out.chunkPayloadBytes < 64) out.chunkPayloadBytes = 64;
  return out;
}

function resolveTransportOpts(opts) {
  const PC = opts.PeerConnection || globalThis.RTCPeerConnection;
  if (typeof PC !== 'function') throw new Error('WebRTC is not supported in this browser');
  return {
    PC,
    protocolVersion: Number.isInteger(opts.protocolVersion) && opts.protocolVersion > 0
      ? opts.protocolVersion
      : RTC_STAR_PROTOCOL_VERSION,
    iceServers: Array.isArray(opts.iceServers) ? opts.iceServers : [],
    limits: resolveLimits(opts.limits),
    now: typeof opts.now === 'function' ? opts.now : () => Date.now(),
  };
}

function toUint8(data) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (typeof data === 'string') return enc.encode(data);
  throw new TypeError('Bulk payload must be Uint8Array, ArrayBuffer, typed view, or string');
}

function makePeerLink({ peerId, seat, pc, limits, emit, onClosed }) {
  const assembler = createChunkAssembler();
  const maxBulkChunks = Math.max(1, Math.ceil(limits.maxBulkBytes / limits.chunkPayloadBytes)) + 16;
  const preOpenFrames = [];
  const bulkQueue = [];

  let controlCh = null;
  let bulkCh = null;
  let closed = false;
  let openedEmitted = false;
  let nextTransferId = 0;
  let malformedCount = 0;

  let rxTransferId = -1;
  let rxExpectedCount = 0;
  let rxSeenIdx = null;
  let rxBytes = 0;

  let queuedBulkBytes = 0;
  let drainPollTimer = null;
  let stallTimer = null;
  let lastProgressBuffered = Infinity;
  let waitingLow = false;

  const reportError = (code, message) => emit('error', { peerId, seat, code, message });
  const isOpen = () => !closed && controlCh?.readyState === 'open' && bulkCh?.readyState === 'open';

  function resetRx() {
    assembler.reset();
    rxTransferId = -1;
    rxExpectedCount = 0;
    rxSeenIdx = null;
    rxBytes = 0;
  }

  function clearBulkTimers() {
    if (drainPollTimer !== null) { clearTimeout(drainPollTimer); drainPollTimer = null; }
    if (stallTimer !== null) { clearTimeout(stallTimer); stallTimer = null; }
    waitingLow = false;
  }

  function detachChannel(ch) {
    if (!ch) return;
    try {
      ch.onbufferedamountlow = null;
      ch.onopen = null;
      ch.onclose = null;
      ch.onerror = null;
      ch.onmessage = null;
      ch.close();
    } catch { /* ignore */ }
  }

  function close(reason = 'closed') {
    if (closed) return false;
    closed = true;
    bulkQueue.length = 0;
    queuedBulkBytes = 0;
    lastProgressBuffered = Infinity;
    clearBulkTimers();
    preOpenFrames.length = 0;
    resetRx();
    detachChannel(bulkCh);
    detachChannel(controlCh);
    try {
      pc.ondatachannel = null;
      pc.onconnectionstatechange = null;
      pc.close();
    } catch { /* ignore */ }
    onClosed?.(peerId, seat, reason);
    if (openedEmitted) emit('close', { peerId, seat, reason });
    return true;
  }

  function failAndClose(code, message) {
    if (closed) return;
    reportError(code, message);
    close(code);
  }

  function noteMalformed(code, message) {
    malformedCount += 1;
    if (malformedCount >= MAX_MALFORMED_MESSAGES) {
      failAndClose('malformed_flood', 'Too many malformed messages (' + code + ')');
      return;
    }
    reportError(code, message);
  }

  function maybeEmitOpen() {
    if (openedEmitted || !isOpen()) return;
    openedEmitted = true;
    emit('open', { peerId, seat });
    while (preOpenFrames.length > 0 && !closed) {
      const next = preOpenFrames.shift();
      if (next.channel === CHANNEL_CONTROL) handleControlMessage(next.raw);
      else handleBulkFrame(next.raw);
    }
  }

  function deferUntilOpen(channel, raw) {
    maybeEmitOpen();
    if (openedEmitted) return false;
    if (preOpenFrames.length >= MAX_PRE_OPEN_FRAMES) {
      failAndClose('pre_open_flood', 'Too many frames received before connection opened');
      return true;
    }
    preOpenFrames.push({ channel, raw });
    return true;
  }

  function handleControlMessage(raw) {
    if (closed) return;
    if (!openedEmitted && deferUntilOpen(CHANNEL_CONTROL, raw)) return;
    if (typeof raw !== 'string') {
      failAndClose('control_type', 'Control channel expects JSON strings');
      return;
    }
    // Check char length before allocating a UTF-8 buffer.
    if (raw.length > limits.maxControlBytes || enc.encode(raw).byteLength > limits.maxControlBytes) {
      failAndClose('control_size', 'Control message exceeds limit (' + limits.maxControlBytes + ' bytes)');
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(raw, safeJsonReviver);
    } catch {
      noteMalformed('control_json', 'Malformed JSON on control channel');
      return;
    }
    // Peer identity always comes from the connection, never from payload fields.
    emit('message', { peerId, channel: CHANNEL_CONTROL, data: parsed });
  }

  function handleBulkFrame(raw) {
    if (closed) return;
    if (!openedEmitted && deferUntilOpen(CHANNEL_BULK, raw)) return;
    let bytes;
    if (raw instanceof ArrayBuffer) bytes = new Uint8Array(raw);
    else if (ArrayBuffer.isView(raw)) bytes = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
    else if (typeof Blob !== 'undefined' && raw instanceof Blob) {
      raw.arrayBuffer().then((buf) => handleBulkFrame(buf)).catch(() => {
        if (!closed) noteMalformed('bulk_read', 'Failed reading incoming bulk frame');
      });
      return;
    } else {
      failAndClose('bulk_type', 'Bulk channel expects binary frames');
      return;
    }
    if (bytes.byteLength < CHUNK_HEADER_BYTES) {
      noteMalformed('bulk_frame', 'Truncated bulk chunk header');
      return;
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const id = view.getUint32(0, true);
    const idx = view.getUint16(4, true);
    const count = view.getUint16(6, true);
    const payloadLen = bytes.byteLength - CHUNK_HEADER_BYTES;
    if (count < 1 || idx >= count || count > maxBulkChunks || (count > 1 && payloadLen === 0)) {
      resetRx();
      failAndClose('bulk_frame', 'Invalid bulk chunk header');
      return;
    }
    if (payloadLen > limits.chunkPayloadBytes + 1024) {
      resetRx();
      failAndClose('bulk_size', 'Incoming bulk chunk exceeds limit (' + payloadLen + ' bytes)');
      return;
    }
    if (id !== rxTransferId) {
      rxTransferId = id;
      rxExpectedCount = count;
      rxSeenIdx = count > 1 ? new Set() : null;
      rxBytes = 0;
    } else if (count !== rxExpectedCount || rxSeenIdx?.has(idx)) {
      resetRx();
      failAndClose('bulk_frame', 'Inconsistent or duplicate bulk chunk');
      return;
    }
    rxSeenIdx?.add(idx);
    rxBytes += payloadLen;
    if (rxBytes > limits.maxBulkBytes) {
      resetRx();
      failAndClose('bulk_size', 'Incoming bulk transfer exceeds limit (' + limits.maxBulkBytes + ' bytes)');
      return;
    }
    const joined = assembler.push(bytes);
    if (!joined) return;
    resetRx();
    emit('message', { peerId, channel: CHANNEL_BULK, data: joined.slice(), transferId: id });
  }

  function scheduleDrainWait() {
    if (closed || !bulkCh || bulkQueue.length === 0) {
      clearBulkTimers();
      return;
    }
    waitingLow = true;
    const curBuf = Number(bulkCh.bufferedAmount) || 0;
    if (curBuf < lastProgressBuffered) {
      lastProgressBuffered = curBuf;
      if (stallTimer !== null) { clearTimeout(stallTimer); stallTimer = null; }
    }
    if (stallTimer === null && limits.bulkStallTimeoutMs > 0) {
      stallTimer = setTimeout(() => {
        stallTimer = null;
        if (!closed && bulkQueue.length > 0) failAndClose('bulk_stall', 'Peer bulk channel stalled and stopped draining');
      }, limits.bulkStallTimeoutMs);
    }
    if (drainPollTimer === null && limits.bulkPollIntervalMs > 0) {
      drainPollTimer = setTimeout(() => {
        drainPollTimer = null;
        if (waitingLow) pumpBulk();
      }, limits.bulkPollIntervalMs);
    }
  }

  function pumpBulk() {
    if (closed || !bulkCh || bulkCh.readyState !== 'open') return;
    if (bulkQueue.length === 0) { clearBulkTimers(); return; }
    let curBuf = Number(bulkCh.bufferedAmount) || 0;
    if (curBuf > limits.maxBulkBufferedBytes) {
      failAndClose('bulk_backpressure', 'Bulk bufferedAmount exceeded (' + curBuf + ' > ' + limits.maxBulkBufferedBytes + ')');
      return;
    }
    while (bulkQueue.length > 0 && !closed) {
      if (curBuf > limits.bulkHighWaterMark) { scheduleDrainWait(); return; }
      const item = bulkQueue[0];
      const frame = item.chunks[item.idx++];
      try { bulkCh.send(frame); } catch (err) {
        failAndClose('bulk_send', err?.message || 'Bulk channel send failed');
        return;
      }
      queuedBulkBytes = Math.max(0, queuedBulkBytes - Math.max(0, frame.byteLength - CHUNK_HEADER_BYTES));
      lastProgressBuffered = Infinity;
      if (stallTimer !== null) { clearTimeout(stallTimer); stallTimer = null; }
      if (item.idx >= item.chunks.length) bulkQueue.shift();
      curBuf = Number(bulkCh.bufferedAmount) || 0;
      if (curBuf > limits.maxBulkBufferedBytes) {
        failAndClose('bulk_backpressure', 'Bulk bufferedAmount exceeded (' + curBuf + ' > ' + limits.maxBulkBufferedBytes + ')');
        return;
      }
    }
    clearBulkTimers();
  }

  function attachChannel(channel) {
    if (closed || !channel) return;
    const label = channel.label;
    if (label !== CHANNEL_CONTROL && label !== CHANNEL_BULK) {
      try { channel.close(); } catch { /* ignore unexpected channels */ }
      return;
    }
    try { channel.binaryType = 'arraybuffer'; } catch { /* ignore */ }
    channel.onclose = () => close(label + '_closed');
    channel.onerror = () => failAndClose(label + '_error', label + ' channel error');
    if (label === CHANNEL_CONTROL) {
      controlCh = channel;
      controlCh.onopen = maybeEmitOpen;
      controlCh.onmessage = (e) => handleControlMessage(e.data);
    } else {
      bulkCh = channel;
      try { bulkCh.bufferedAmountLowThreshold = limits.bulkLowWaterMark; } catch { /* ignore */ }
      bulkCh.onbufferedamountlow = () => { if (waitingLow) pumpBulk(); };
      bulkCh.onopen = () => { maybeEmitOpen(); pumpBulk(); };
      bulkCh.onmessage = (e) => handleBulkFrame(e.data);
    }
    maybeEmitOpen();
  }

  pc.ondatachannel = (e) => attachChannel(e.channel);
  pc.onconnectionstatechange = () => {
    if (closed) return;
    const st = pc.connectionState;
    if (st === 'failed' || st === 'closed') close('pc_' + st);
  };

  function sendBulk(data, opts = {}) {
    if (!isOpen()) return false;
    let bytes;
    try { bytes = toUint8(data); } catch (err) {
      reportError('bulk_type', err?.message || 'Invalid bulk payload');
      return false;
    }
    if (bytes.byteLength > limits.maxBulkBytes) {
      reportError('bulk_size', 'Bulk payload exceeds limit (' + bytes.byteLength + ' > ' + limits.maxBulkBytes + ' bytes)');
      return false;
    }
    if (queuedBulkBytes + bytes.byteLength > limits.maxQueuedBulkBytes) {
      failAndClose('bulk_backpressure', 'Bulk queue exceeds limit (' + limits.maxQueuedBulkBytes + ' bytes)');
      return false;
    }
    const curBuf = Number(bulkCh.bufferedAmount) || 0;
    if (curBuf > limits.maxBulkBufferedBytes) {
      failAndClose('bulk_backpressure', 'Bulk bufferedAmount exceeded (' + curBuf + ' > ' + limits.maxBulkBufferedBytes + ')');
      return false;
    }
    const id = Number.isInteger(opts.transferId) && opts.transferId >= 0 ? opts.transferId : ++nextTransferId;
    bulkQueue.push({ id, chunks: splitChunks(bytes, id, limits.chunkPayloadBytes), idx: 0 });
    queuedBulkBytes += bytes.byteLength;
    pumpBulk();
    return !closed;
  }

  function send(payload, opts = {}) {
    if (opts.channel === CHANNEL_BULK) return sendBulk(payload, opts);
    if (!isOpen()) return false;
    let encoded;
    try { encoded = JSON.stringify(payload); } catch {
      reportError('control_json', 'Control payload is not JSON-serializable');
      return false;
    }
    if (encoded.length > limits.maxControlBytes || enc.encode(encoded).byteLength > limits.maxControlBytes) {
      reportError('control_size', 'Control message exceeds limit (' + limits.maxControlBytes + ' bytes)');
      return false;
    }
    const buffered = Number(controlCh.bufferedAmount) || 0;
    if (buffered + encoded.length > limits.maxControlBufferedBytes) {
      failAndClose('control_backpressure', 'Control bufferedAmount exceeded (' + limits.maxControlBufferedBytes + ' bytes)');
      return false;
    }
    try {
      controlCh.send(encoded);
      return true;
    } catch (err) {
      failAndClose('control_send', err?.message || 'Control channel send failed');
      return false;
    }
  }

  return {
    peerId,
    seat,
    attachChannel,
    send,
    sendBulk,
    close,
    info: () => ({
      peerId,
      seat,
      open: isOpen(),
      controlBuffered: controlCh ? (Number(controlCh.bufferedAmount) || 0) : 0,
      bulkBuffered: bulkCh ? (Number(bulkCh.bufferedAmount) || 0) : 0,
      bulkSending: bulkQueue.length > 0,
    }),
    get closed() { return closed; },
  };
}

/** Create a WebRTC star host accepting up to `MAX_RTC_GUESTS` guests via manual Invite/Reply pairing. */
export function createRtcHost(opts = {}) {
  const { PC, protocolVersion, iceServers, limits, now } = resolveTransportOpts(opts);
  const maxGuests = Math.max(1, Math.min(MAX_RTC_GUESTS, Math.floor(Number(opts.maxGuests) || MAX_RTC_GUESTS)));
  const emitter = createEmitter();
  const usedSeats = new Set();
  const invites = new Map();
  const peers = new Map();
  let destroyed = false;

  function allocateSeat() {
    for (let s = 1; s <= maxGuests; s++) {
      if (!usedSeats.has(s)) { usedSeats.add(s); return s; }
    }
    return null;
  }

  function clearInviteTimers(inv) {
    if (inv.expiryTimer !== null) { clearTimeout(inv.expiryTimer); inv.expiryTimer = null; }
    try { inv.abortController?.abort(); } catch { /* ignore */ }
  }

  function releaseInvite(inviteId, reason = 'cancelled') {
    const inv = invites.get(inviteId);
    if (!inv) return false;
    invites.delete(inviteId);
    clearInviteTimers(inv);
    try { inv.link.close(reason); } catch { /* ignore */ }
    usedSeats.delete(inv.seat);
    return true;
  }

  function expireInvite(inviteId, inv) {
    if (invites.get(inviteId) !== inv) return;
    releaseInvite(inviteId, 'invite_expired');
    emitter.emit('error', {
      peerId: inv.peerId,
      inviteId,
      code: 'invite_expired',
      message: 'Invite code has expired',
    });
  }

  function sweepExpired() {
    const cur = now();
    for (const [id, inv] of Array.from(invites.entries())) {
      if (cur >= inv.expiresAt) expireInvite(id, inv);
    }
  }

  async function createInvite(inviteOpts = {}) {
    if (destroyed) throw new Error('Host transport is closed');
    sweepExpired();
    const seat = allocateSeat();
    if (seat === null) throw new Error('All ' + maxGuests + ' guest seats are full or pending');
    const inviteId = makePendingId();
    const peerId = 'seat-' + seat;
    const ttlMs = Number.isFinite(inviteOpts.timeoutMs) && inviteOpts.timeoutMs > 0
      ? inviteOpts.timeoutMs
      : limits.inviteTimeoutMs;
    const expiresAt = now() + ttlMs;
    const abortController = typeof AbortController === 'function' ? new AbortController() : null;
    const pc = new PC({ iceServers });
    let inv = null;
    const link = makePeerLink({
      peerId,
      seat,
      pc,
      limits,
      emit: emitter.emit,
      onClosed(closedId, closedSeat) {
        let owned = false;
        if (peers.get(closedId) === link) { peers.delete(closedId); owned = true; }
        if (inv && invites.get(inviteId) === inv) {
          invites.delete(inviteId);
          clearInviteTimers(inv);
          owned = true;
        }
        if (owned) usedSeats.delete(closedSeat);
      },
    });
    inv = { inviteId, peerId, seat, pc, link, expiresAt, abortController, expiryTimer: null };
    invites.set(inviteId, inv);
    if (ttlMs > 0) inv.expiryTimer = setTimeout(() => expireInvite(inviteId, inv), ttlMs);

    try {
      link.attachChannel(pc.createDataChannel(CHANNEL_CONTROL, { ordered: true }));
      link.attachChannel(pc.createDataChannel(CHANNEL_BULK, { ordered: true }));
      const offer = await pc.createOffer();
      if (destroyed || invites.get(inviteId) !== inv) throw new Error('Invite cancelled');
      await pc.setLocalDescription(offer);
      await waitForIce(pc, limits.iceTimeoutMs, {
        softWaitMs: limits.iceSoftWaitMs,
        signal: abortController?.signal,
      });
      if (destroyed || invites.get(inviteId) !== inv) throw new Error('Invite cancelled');
      const sdp = pc.localDescription?.sdp || offer.sdp;
      const code = await packStarSignal('offer', sdp, { id: inviteId, expiresAt, protocolVersion });
      return { inviteId, seat, peerId, code, expiresAt };
    } catch (err) {
      releaseInvite(inviteId, 'invite_failed');
      throw err;
    }
  }

  async function acceptReply(replyCode, expectedInviteId) {
    if (destroyed) throw new Error('Host transport is closed');
    sweepExpired();
    const desc = await unpackStarSignal(replyCode, { expectedProtocolVersion: protocolVersion, now: now() });
    if (desc.type !== 'answer') throw new Error('Expected a Reply code, not an Invite code');
    if (expectedInviteId != null && desc.id !== expectedInviteId) throw new Error('Reply code belongs to a different invite');
    const inv = invites.get(desc.id);
    if (!inv) throw new Error('Unknown, used, or expired invite id');
    if (now() >= inv.expiresAt) {
      releaseInvite(desc.id, 'invite_expired');
      throw new Error('Invite code has expired');
    }
    // Remove from `invites` synchronously before awaiting so concurrent replies cannot race.
    invites.delete(desc.id);
    clearInviteTimers(inv);
    peers.set(inv.peerId, inv.link);

    try {
      await inv.pc.setRemoteDescription({ type: 'answer', sdp: desc.sdp });
      if (destroyed || inv.link.closed) throw new Error('Invite cancelled');
      return { peerId: inv.peerId, seat: inv.seat, inviteId: inv.inviteId };
    } catch (err) {
      inv.link.close('accept_failed');
      if (peers.get(inv.peerId) === inv.link) {
        peers.delete(inv.peerId);
        usedSeats.delete(inv.seat);
      }
      throw err;
    }
  }

  function sendToAll(payload, sendOpts) {
    const exclude = sendOpts?.exclude;
    let sent = 0;
    for (const [peerId, link] of Array.from(peers.entries())) {
      if (exclude && peerId === exclude) continue;
      if (link.send(payload, sendOpts)) sent++;
    }
    return sent;
  }

  function closeAll(reason = 'closed') {
    destroyed = true;
    for (const id of Array.from(invites.keys())) releaseInvite(id, reason);
    for (const link of Array.from(peers.values())) link.close(reason);
    peers.clear();
    usedSeats.clear();
    emitter.clear();
  }

  return {
    role: 'host',
    maxGuests,
    protocolVersion,
    createInvite,
    acceptReply,
    cancelInvite: (inviteId) => releaseInvite(inviteId, 'cancelled'),
    listInvites() {
      sweepExpired();
      return Array.from(invites.values()).map(({ inviteId, peerId, seat, expiresAt }) => ({
        inviteId, peerId, seat, expiresAt,
      }));
    },
    freeSeats() {
      sweepExpired();
      return Math.max(0, maxGuests - usedSeats.size);
    },
    send: (peerId, payload, sendOpts) => peers.get(peerId)?.send(payload, sendOpts) ?? false,
    sendBulk: (peerId, data, sendOpts) => peers.get(peerId)?.sendBulk(data, sendOpts) ?? false,
    sendToAll,
    peers: () => Array.from(peers.values()).map((link) => link.info()),
    closePeer: (peerId, reason = 'closed') => peers.get(peerId)?.close(reason) ?? false,
    closeAll,
    on: emitter.on,
    off: emitter.off,
  };
}

/** Create a WebRTC star guest that accepts a host Invite code and produces a Reply code. */
export function createRtcGuest(opts = {}) {
  const { PC, protocolVersion, iceServers, limits, now } = resolveTransportOpts(opts);
  const emitter = createEmitter();
  let pc = null;
  let link = null;
  let abortController = null;
  let paired = false;
  let destroyed = false;

  async function acceptInvite(inviteCode) {
    if (destroyed) throw new Error('Guest transport is closed');
    if (paired) throw new Error('Guest already accepted an invite');
    paired = true; // before the first wait: a second call must not open a second connection
    let desc;
    try {
      // Host enforces invite expiry against its own clock so skewed guest clocks are not locked out.
      desc = await unpackStarSignal(inviteCode, { expectedProtocolVersion: protocolVersion, now: now(), ignoreExpiry: true });
      if (desc.type !== 'offer') throw new Error('Expected an Invite code, not a Reply code');
      if (destroyed) throw new Error('Guest transport is closed');
    } catch (err) {
      paired = false; // a wrong code may be corrected
      throw err;
    }
    abortController = typeof AbortController === 'function' ? new AbortController() : null;
    pc = new PC({ iceServers });
    link = makePeerLink({
      peerId: HOST_PEER_ID,
      seat: 0,
      pc,
      limits,
      emit: emitter.emit,
      onClosed: () => abortController?.abort(),
    });
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: desc.sdp });
      if (destroyed) throw new Error('Guest transport is closed');
      const answer = await pc.createAnswer();
      if (destroyed) throw new Error('Guest transport is closed');
      await pc.setLocalDescription(answer);
      await waitForIce(pc, limits.iceTimeoutMs, {
        softWaitMs: limits.iceSoftWaitMs,
        signal: abortController?.signal,
      });
      if (destroyed) throw new Error('Guest transport is closed');
      const sdp = pc.localDescription?.sdp || answer.sdp;
      const replyCode = await packStarSignal('answer', sdp, {
        id: desc.id,
        expiresAt: desc.expiresAt,
        protocolVersion,
      });
      return { replyCode, inviteId: desc.id, expiresAt: desc.expiresAt };
    } catch (err) {
      closeAll('pair_failed');
      throw err;
    }
  }

  function closeAll(reason = 'closed') {
    destroyed = true;
    try { abortController?.abort(); } catch { /* ignore */ }
    abortController = null;
    if (link) { link.close(reason); link = null; }
    else if (pc) { try { pc.close(); } catch { /* ignore */ } }
    pc = null;
    emitter.clear();
  }

  return {
    role: 'guest',
    protocolVersion,
    acceptInvite,
    send: (peerId, payload, sendOpts) => (link && peerId === HOST_PEER_ID ? link.send(payload, sendOpts) : false),
    sendBulk: (peerId, data, sendOpts) => (link && peerId === HOST_PEER_ID ? link.sendBulk(data, sendOpts) : false),
    sendToAll: (payload, sendOpts) => (link && sendOpts?.exclude !== HOST_PEER_ID && link.send(payload, sendOpts) ? 1 : 0),
    peers: () => (link && !link.closed ? [link.info()] : []),
    closePeer: (peerId, reason = 'closed') => (link && peerId === HOST_PEER_ID ? link.close(reason) : false),
    closeAll,
    on: emitter.on,
    off: emitter.off,
  };
}
