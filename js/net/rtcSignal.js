/**
 * Shared WebRTC SDP signal codecs and LAN ICE gathering helper.
 * Supports both the legacy duel format (`S0`/`S1`) and the versioned CRC32 star format (`R<v><z|r><O|A>`).
 * Zero DOM, zero WebSocket, zero game rules.
 */

export const RTC_STAR_PROTOCOL_VERSION = 1;

const MAX_COMPRESSED_SIGNAL_BYTES = 16 * 1024;
const MAX_SIGNAL_SDP_BYTES = 64 * 1024;
const MAX_STAR_SIGNAL_CHARS = Math.ceil(MAX_COMPRESSED_SIGNAL_BYTES * 4 / 3) + 64;
const MAX_LEGACY_SIGNAL_CHARS = Math.ceil(MAX_SIGNAL_SDP_BYTES * 4 / 3) + 16;

const enc = new TextEncoder();
const dec = new TextDecoder();

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c >>> 0;
}

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function toB64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64Url(str) {
  if (!str || !/^[A-Za-z0-9_-]+$/.test(str) || str.length % 4 === 1) {
    throw new Error('Invalid base64url encoding');
  }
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
  w.write(bytes).catch(() => {});
  w.close().catch(() => {});
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}

async function inflateRaw(bytes, maxBytes = MAX_SIGNAL_SDP_BYTES) {
  if (typeof DecompressionStream !== 'function') throw new Error('Compressed invite codes need a modern browser');
  const ds = new DecompressionStream('deflate-raw');
  const w = ds.writable.getWriter();
  w.write(bytes).catch(() => {});
  w.close().catch(() => {});
  const reader = ds.readable.getReader();
  const parts = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error('Signal code expands beyond safe size limit');
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (let i = 0; i < parts.length; i++) {
    out.set(parts[i], off);
    off += parts[i].byteLength;
  }
  return out;
}

/** Pack a legacy duel SDP offer or answer (`S1O-...` / `S0A-...`). */
export async function packSignal(type, sdp) {
  const kind = type === 'offer' ? 'O' : 'A';
  const raw = enc.encode(sdp);
  try {
    const zipped = await deflateRaw(raw);
    if (zipped && zipped.byteLength < raw.byteLength) return 'S1' + kind + '-' + toB64Url(zipped);
  } catch { /* fall back to uncompressed */ }
  return 'S0' + kind + '-' + toB64Url(raw);
}

/** Decode a legacy duel Invite/Reply code (raw code or URL containing one). */
export async function unpackSignal(input) {
  const text = String(input || '').trim();
  if (text.length > MAX_LEGACY_SIGNAL_CHARS + 2048) throw new Error('Invite or reply code exceeds safe size limit');
  const match = text.match(/S([01])([OA])-([A-Za-z0-9_-]+)/);
  if (!match) throw new Error('Invalid invite or reply code');
  const [, ver, kind, payload] = match;
  if (payload.length > MAX_LEGACY_SIGNAL_CHARS) throw new Error('Invite or reply code exceeds safe size limit');
  const raw = fromB64Url(payload);
  if (raw.byteLength > MAX_SIGNAL_SDP_BYTES) throw new Error('Invite or reply code exceeds safe size limit');
  const bytes = ver === '1' ? await inflateRaw(raw) : raw;
  const sdp = dec.decode(bytes);
  if (!sdp.includes('v=0')) throw new Error('Corrupted invite or reply code');
  return { type: kind === 'O' ? 'offer' : 'answer', sdp };
}

/**
 * Pack a versioned, CRC32-checked star pairing code.
 * Format: `R<proto><z|r><O|A>-<b64url([crc32_le:4][payload])>`
 */
export async function packStarSignal(type, sdp, meta) {
  if (type !== 'offer' && type !== 'answer') throw new Error('Invalid signal type');
  if (typeof sdp !== 'string' || !sdp.includes('v=0')) throw new Error('Invalid SDP payload');
  const id = String(meta?.id || '').trim();
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(id)) throw new Error('Invalid invite id');
  const proto = Number.isInteger(meta?.protocolVersion) && meta.protocolVersion > 0
    ? meta.protocolVersion
    : RTC_STAR_PROTOCOL_VERSION;
  const expMs = Number.isFinite(meta?.expiresAt) && meta.expiresAt > 0 ? Math.floor(meta.expiresAt) : 0;
  const raw = enc.encode(proto + '|' + id + '|' + expMs.toString(36) + '\n' + sdp);
  let body = raw;
  let comp = 'r';
  try {
    const zipped = await deflateRaw(raw);
    if (zipped && zipped.byteLength < raw.byteLength) {
      body = zipped;
      comp = 'z';
    }
  } catch { /* fall back to uncompressed */ }
  const framed = new Uint8Array(4 + body.byteLength);
  new DataView(framed.buffer).setUint32(0, crc32(body), true);
  framed.set(body, 4);
  return 'R' + proto + comp + (type === 'offer' ? 'O' : 'A') + '-' + toB64Url(framed);
}

/**
 * Decode and validate a versioned star pairing code.
 * Enforces size limit, protocol version, CRC32, header/prefix agreement, SDP marker, and optional expiry.
 */
export async function unpackStarSignal(input, opts = {}) {
  const expectedProto = Number.isInteger(opts.expectedProtocolVersion) && opts.expectedProtocolVersion > 0
    ? opts.expectedProtocolVersion
    : RTC_STAR_PROTOCOL_VERSION;
  const text = String(input || '').trim();
  if (text.length > MAX_STAR_SIGNAL_CHARS) throw new Error('Invite or reply code exceeds safe size limit');
  const match = text.match(/^R(\d+)([zr])([OA])-([A-Za-z0-9_-]+)$/);
  if (!match) {
    if (/^S[01][OA]-/.test(text)) {
      throw new Error('Incompatible protocol version: legacy duel code cannot be used with multi-player pairing');
    }
    throw new Error('Invalid or damaged invite/reply code');
  }
  const [, protoStr, comp, kind, b64] = match;
  const prefixProto = Number(protoStr);
  if (!Number.isInteger(prefixProto) || prefixProto <= 0) throw new Error('Invalid protocol version in invite/reply code');
  if (prefixProto !== expectedProto) {
    throw new Error('Incompatible protocol version: code is v' + prefixProto + ', this build expects v' + expectedProto);
  }
  let framed;
  try { framed = fromB64Url(b64); } catch { throw new Error('Damaged invite/reply code'); }
  if (framed.byteLength < 6 || framed.byteLength > MAX_COMPRESSED_SIGNAL_BYTES) throw new Error('Damaged invite/reply code');
  const wantCrc = new DataView(framed.buffer, framed.byteOffset, 4).getUint32(0, true);
  const body = framed.subarray(4);
  if (crc32(body) !== wantCrc) throw new Error('Damaged invite/reply code (checksum mismatch)');

  let plain;
  try { plain = comp === 'z' ? await inflateRaw(body, MAX_SIGNAL_SDP_BYTES) : body; } catch {
    throw new Error('Damaged invite/reply code');
  }
  const decoded = dec.decode(plain);
  const nl = decoded.indexOf('\n');
  if (nl < 0) throw new Error('Damaged invite/reply code');
  const parts = decoded.slice(0, nl).split('|');
  const sdp = decoded.slice(nl + 1);
  if (parts.length !== 3) throw new Error('Damaged invite/reply code');
  const headerProto = Number(parts[0]);
  const id = parts[1];
  const expStr = parts[2];
  if (headerProto !== expectedProto) {
    throw new Error('Incompatible protocol version: code is v' + headerProto + ', this build expects v' + expectedProto);
  }
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(id) || !/^[0-9a-z]+$/.test(expStr)) throw new Error('Damaged invite/reply code');
  const expiresAt = parseInt(expStr, 36);
  if (!Number.isSafeInteger(expiresAt) || expiresAt < 0 || !sdp.includes('v=0')) throw new Error('Damaged invite/reply code');
  const nowMs = Number.isFinite(opts.now) ? opts.now : Date.now();
  if (!opts.ignoreExpiry && expiresAt > 0 && nowMs >= expiresAt) throw new Error('Invite code has expired');
  return { type: kind === 'O' ? 'offer' : 'answer', sdp, id, protocolVersion: headerProto, expiresAt };
}

/**
 * Wait until ICE gathering completes, or `softWaitMs` after the first candidate on LAN.
 * Pass `opts.signal` to cancel waiting and clear all timers.
 */
export function waitForIce(pc, maxWaitMs = 1800, opts = {}) {
  if (!pc || pc.iceGatheringState === 'complete' || opts.signal?.aborted) return Promise.resolve();
  const softWaitMs = Number.isFinite(opts.softWaitMs) ? Math.max(0, opts.softWaitMs) : 450;
  return new Promise((resolve) => {
    let done = false;
    let softTimer = null;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(hardTimer);
      if (softTimer !== null) clearTimeout(softTimer);
      pc.removeEventListener?.('icegatheringstatechange', onState);
      pc.removeEventListener?.('icecandidate', onCand);
      opts.signal?.removeEventListener?.('abort', finish);
      resolve();
    };
    const onState = () => { if (pc.iceGatheringState === 'complete') finish(); };
    const onCand = (e) => {
      if (!e || !e.candidate) finish();
      else if (softTimer === null) softTimer = setTimeout(finish, softWaitMs);
    };
    const hardTimer = setTimeout(finish, maxWaitMs);
    pc.addEventListener?.('icegatheringstatechange', onState);
    pc.addEventListener?.('icecandidate', onCand);
    opts.signal?.addEventListener?.('abort', finish, { once: true });
  });
}
