/**
 * Device-to-device WebRTC DataChannel transport for the 1v1 duel.
 * Zero DOM, zero game logic: handles SDP offer/answer compaction, fast LAN ICE gathering,
 * JSON control messages, and chunked binary snapshot streaming.
 */
import { createChunkAssembler, decodeSnapshot, encodeSnapshot, splitChunks } from './snapshotWire.js';

export const MAX_CHECKSUM_RING = 64;

function mixInt(h, v) {
  const x = (v | 0) >>> 0;
  h = Math.imul(h ^ (x & 0xff), 16777619);
  h = Math.imul(h ^ ((x >>> 8) & 0xff), 16777619);
  h = Math.imul(h ^ ((x >>> 16) & 0xff), 16777619);
  h = Math.imul(h ^ ((x >>> 24) & 0xff), 16777619);
  return h >>> 0;
}

function mixStr(h, s) {
  if (!s) return mixInt(h, 0);
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ (s.charCodeAt(i) & 0xff), 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministic 32-bit FNV-1a checksum scoped strictly to the fields synchronized by
 * `js/simworker/snapshot.js` for WebRTC duels.
 *
 * Unlike full `stateChecksum()`, this avoids false-positive desyncs between an
 * authoritative main-thread host and a snapshot-driven guest mirror when non-synced
 * keys (`civWarStats`, `civBarterPrices`, `civTreasures`, `rngState`, `vehicles`, etc.) mutate.
 * @param {any} state
 * @returns {number} unsigned 32-bit integer
 */
export function duelSyncChecksum(state) {
  let h = 2166136261 >>> 0;
  if (!state || typeof state !== 'object') return h;
  h = mixInt(h, state.tick | 0);
  h = mixInt(h, state.nextCivId | 0);

  const units = state.civUnits;
  if (Array.isArray(units)) {
    h = mixInt(h, units.length);
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u) { h = mixInt(h, -1); continue; }
      h = mixInt(h, u.id | 0);
      h = mixInt(h, u.factionId | 0);
      h = mixStr(h, u.typeId || '');
      h = mixStr(h, u.action || '');
      h = mixInt(h, Math.round((Number(u.x) || 0) * 100));
      h = mixInt(h, Math.round((Number(u.y) || 0) * 100));
      h = mixInt(h, Math.round((Number(u.hp) || 0) * 10));
      h = mixInt(h, Number(u.kills) | 0);
      h = mixInt(h, Math.round((Number(u.attackCooldown) || 0) * 10));
      h = mixInt(h, u.targetUnitId == null ? -1 : (u.targetUnitId | 0));
      h = mixInt(h, u.targetBuildingId == null ? -1 : (u.targetBuildingId | 0));
    }
  }

  const projs = state.civProjectiles;
  if (Array.isArray(projs)) {
    h = mixInt(h, projs.length);
    for (let i = 0; i < projs.length; i++) {
      const p = projs[i];
      if (!p) { h = mixInt(h, -1); continue; }
      h = mixInt(h, p.id | 0);
      h = mixInt(h, p.factionId | 0);
      h = mixInt(h, Math.round((Number(p.x) || 0) * 100));
      h = mixInt(h, Math.round((Number(p.y) || 0) * 100));
    }
  }

  const blds = state.civBuildings;
  if (Array.isArray(blds)) {
    h = mixInt(h, blds.length);
    for (let i = 0; i < blds.length; i++) {
      const b = blds[i];
      if (!b) { h = mixInt(h, -1); continue; }
      h = mixInt(h, b.id | 0);
      h = mixInt(h, b.factionId | 0);
      h = mixStr(h, b.typeId || '');
      h = mixInt(h, Math.round((Number(b.hp) || 0) * 10));
      h = mixInt(h, b.completed ? 1 : 0);
    }
  }

  const lab = state.civRts?.battleLab;
  if (lab && typeof lab === 'object') {
    h = mixInt(h, 0x4c4142);
    h = mixInt(h, lab.alive ? (lab.alive[1] | 0) : -1);
    h = mixInt(h, lab.alive ? (lab.alive[2] | 0) : -1);
    h = mixInt(h, lab.winner == null ? -1 : (lab.winner | 0));
    h = mixInt(h, lab.endTick == null ? -1 : (lab.endTick | 0));
  }

  return h >>> 0;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function toB64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64Url(str) {
  const pad = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deflateRaw(bytes) {
  if (typeof CompressionStream !== 'function') return null;
  const cs = new CompressionStream('deflate-raw');
  const w = cs.writable.getWriter();
  w.write(bytes);
  w.close();
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream !== 'function') throw new Error('Compressed invite codes need a modern browser');
  const ds = new DecompressionStream('deflate-raw');
  const w = ds.writable.getWriter();
  w.write(bytes);
  w.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}

/**
 * Pack an SDP offer or answer into a compact shareable string (`S1O-...` / `S1A-...`).
 * @param {'offer'|'answer'} type
 * @param {string} sdp
 * @returns {Promise<string>}
 */
export async function packSignal(type, sdp) {
  const kind = type === 'offer' ? 'O' : 'A';
  const raw = enc.encode(sdp);
  try {
    const zipped = await deflateRaw(raw);
    if (zipped && zipped.byteLength < raw.byteLength) return 'S1' + kind + '-' + toB64Url(zipped);
  } catch { /* fall back to uncompressed */ }
  return 'S0' + kind + '-' + toB64Url(raw);
}

/**
 * Extract and decode a packed Invite/Reply code (accepts raw codes or full invite URLs).
 * @param {string} input
 * @returns {Promise<{ type: 'offer'|'answer', sdp: string }>}
 */
export async function unpackSignal(input) {
  const text = String(input || '').trim();
  const match = text.match(/S([01])([OA])-([A-Za-z0-9_-]+)/);
  if (!match) throw new Error('Invalid invite or reply code');
  const [, ver, kind, payload] = match;
  const raw = fromB64Url(payload);
  const bytes = ver === '1' ? await inflateRaw(raw) : raw;
  const sdp = dec.decode(bytes);
  if (!sdp.includes('v=0')) throw new Error('Corrupted invite or reply code');
  return { type: kind === 'O' ? 'offer' : 'answer', sdp };
}

/**
 * Wait until ICE gathering finishes, or briefly after the first candidate arrives on LAN.
 * @param {RTCPeerConnection} pc
 * @param {number} [maxWaitMs]
 */
export function waitForIce(pc, maxWaitMs = 1800) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    let softTimer = null;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(hardTimer);
      clearTimeout(softTimer);
      pc.removeEventListener('icegatheringstatechange', onState);
      pc.removeEventListener('icecandidate', onCand);
      resolve();
    };
    const onState = () => { if (pc.iceGatheringState === 'complete') finish(); };
    const onCand = (e) => {
      if (!e.candidate) finish();
      else if (!softTimer) softTimer = setTimeout(finish, 450);
    };
    const hardTimer = setTimeout(finish, maxWaitMs);
    pc.addEventListener('icegatheringstatechange', onState);
    pc.addEventListener('icecandidate', onCand);
  });
}

/**
 * Create a WebRTC peer for a 1v1 duel.
 * Host calls `createOffer()`, then `acceptAnswer(code)`.
 * Guest calls `acceptOffer(code)` and sends the returned reply code to the Host.
 *
 * @param {{
 *   onOpen?: () => void,
 *   onClose?: (reason: string) => void,
 *   onConnectionState?: (state: string) => void,
 *   onJson?: (msg: any) => void,
 *   onSnapshot?: (msg: any) => void,
 *   onDesync?: (info: { tick: number, localChecksum: number|string, remoteChecksum: number|string }) => void,
 *   getLocalChecksum?: (tick: number) => number|string|null|undefined,
 *   iceServers?: RTCIceServer[],
 *   PeerConnection?: typeof RTCPeerConnection,
 * }} [o]
 */
export function createDuelPeer(o = {}) {
  const PC = o.PeerConnection || globalThis.RTCPeerConnection;
  if (typeof PC !== 'function') throw new Error('WebRTC is not supported in this browser');
  const pc = new PC({ iceServers: o.iceServers ?? [] });
  const assembler = createChunkAssembler();
  /** Ring buffer of recent local (tick -> checksum) milestones for desync detection (matches mpSession.js). */
  const checksumRing = new Map();
  let desynced = false;
  let lastDesync = null;
  let checksumMatches = 0;
  let checksumMismatches = 0;
  let lastVerifiedTick = null;
  let dc = null;
  let closed = false;
  let msgId = 0;

  function normChecksum(value) {
    return typeof value === 'number' && Number.isFinite(value) ? (value >>> 0) : value;
  }

  function isValidTick(tick) {
    return Number.isInteger(tick) && tick >= 0;
  }

  function recordChecksum(tick, checksum) {
    if (!isValidTick(tick) || checksum === undefined || checksum === null) return false;
    if (typeof checksum === 'number' && !Number.isFinite(checksum)) return false;
    checksumRing.set(tick, normChecksum(checksum));
    while (checksumRing.size > MAX_CHECKSUM_RING) {
      const oldest = checksumRing.keys().next().value;
      checksumRing.delete(oldest);
    }
    return true;
  }

  function checkRemoteChecksum(msg) {
    if (!isValidTick(msg.tick) || msg.checksum === undefined || msg.checksum === null) return null;
    if (typeof msg.checksum === 'number' && !Number.isFinite(msg.checksum)) return null;
    const t = msg.tick;
    const remoteChecksum = normChecksum(msg.checksum);
    let localChecksum = checksumRing.has(t) ? checksumRing.get(t) : null;
    if (localChecksum === null && typeof o.getLocalChecksum === 'function') {
      const computed = o.getLocalChecksum(t);
      if (computed !== undefined && computed !== null) {
        localChecksum = normChecksum(computed);
        recordChecksum(t, localChecksum);
      }
    }
    if (localChecksum === null) return null;
    if (localChecksum !== remoteChecksum) {
      desynced = true;
      checksumMismatches++;
      lastDesync = { tick: t, localChecksum, remoteChecksum };
      o.onDesync?.(lastDesync);
      return false;
    }
    checksumMatches++;
    lastVerifiedTick = t;
    return true;
  }

  const emitClose = (reason) => {
    if (closed) return;
    closed = true;
    o.onClose?.(reason);
  };

  function attachChannel(channel) {
    dc = channel;
    dc.binaryType = 'arraybuffer';
    dc.onopen = () => { if (!closed) o.onOpen?.(); };
    dc.onclose = () => emitClose('Connection closed');
    dc.onerror = () => emitClose('Connection error');
    dc.onmessage = (e) => {
      if (closed) return;
      if (typeof e.data === 'string') {
        try {
          const msg = JSON.parse(e.data);
          if (msg && msg.type === 'checksum') checkRemoteChecksum(msg);
          o.onJson?.(msg);
        } catch { /* ignore malformed */ }
        return;
      }
      const handleBuf = (buf) => {
        const joined = assembler.push(buf);
        if (!joined) return;
        try { o.onSnapshot?.(decodeSnapshot(joined)); } catch (err) { console.error('[webrtcDuel] bad snapshot', err); }
      };
      if (e.data instanceof ArrayBuffer) handleBuf(e.data);
      else if (ArrayBuffer.isView(e.data)) handleBuf(new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength));
      else if (typeof Blob !== 'undefined' && e.data instanceof Blob) e.data.arrayBuffer().then(handleBuf);
    };
  }

  pc.ondatachannel = (e) => attachChannel(e.channel);
  pc.onconnectionstatechange = () => {
    if (closed) return;
    const st = pc.connectionState;
    o.onConnectionState?.(st);
    if (st === 'failed' || st === 'closed') emitClose('Peer connection lost');
  };

  async function createOffer() {
    attachChannel(pc.createDataChannel('duel', { ordered: true }));
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForIce(pc);
    const sdp = pc.localDescription?.sdp || offer.sdp;
    return { sdp, code: await packSignal('offer', sdp) };
  }

  async function acceptOffer(offerInput) {
    const desc = typeof offerInput === 'string' && !offerInput.includes('v=0')
      ? await unpackSignal(offerInput)
      : { type: 'offer', sdp: offerInput };
    if (desc.type !== 'offer') throw new Error('Expected an Invite code, not a Reply code');
    await pc.setRemoteDescription(desc);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await waitForIce(pc);
    const sdp = pc.localDescription?.sdp || answer.sdp;
    return { sdp, code: await packSignal('answer', sdp) };
  }

  async function acceptAnswer(answerInput) {
    const desc = typeof answerInput === 'string' && !answerInput.includes('v=0')
      ? await unpackSignal(answerInput)
      : { type: 'answer', sdp: answerInput };
    if (desc.type !== 'answer') throw new Error('Expected a Reply code, not an Invite code');
    await pc.setRemoteDescription(desc);
  }

  function sendJson(msg) {
    if (!dc || dc.readyState !== 'open') return false;
    dc.send(JSON.stringify(msg));
    return true;
  }

  function sendChecksum(tick, checksum) {
    if (!recordChecksum(tick, checksum)) return false;
    return sendJson({ type: 'checksum', tick: tick | 0, checksum: normChecksum(checksum) });
  }

  function sendSnapshot(msg) {
    if (!dc || dc.readyState !== 'open') return false;
    const bytes = encodeSnapshot(msg);
    const chunks = splitChunks(bytes, ++msgId);
    for (let i = 0; i < chunks.length; i++) dc.send(chunks[i]);
    return true;
  }

  function close() {
    closed = true;
    checksumRing.clear();
    try { dc?.close(); } catch { /* ignore */ }
    try { pc.close(); } catch { /* ignore */ }
  }

  return {
    createOffer,
    acceptOffer,
    acceptAnswer,
    sendJson,
    sendSnapshot,
    recordChecksum,
    sendChecksum,
    close,
    get desynced() { return desynced; },
    get lastDesync() { return lastDesync; },
    get lastVerifiedTick() { return lastVerifiedTick; },
    get checksumMatches() { return checksumMatches; },
    get checksumMismatches() { return checksumMismatches; },
    get checksumRingSize() { return checksumRing.size; },
    get open() { return !closed && dc?.readyState === 'open'; },
    get bufferedAmount() { return dc ? dc.bufferedAmount : 0; },
    get connectionState() { return pc.connectionState; },
  };
}
