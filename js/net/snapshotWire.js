/**
 * Binary wire codec and safe chunking for `js/simworker/snapshot.js` delta messages over WebRTC DataChannels.
 * Preserves `undefined` and `NaN` inside delta arrays/objects and slices aligned ArrayBuffers for TypedArrays.
 */

const SNAP_MAGIC = 0x50414e53; // 'SNAP' little-endian
const SNAP_HEADER = 20;
const CHUNK_HEADER = 8;
export const DEFAULT_CHUNK_PAYLOAD = 14000; // safe below 16 KiB cross-browser SCTP limit

const enc = new TextEncoder();
const dec = new TextDecoder();

const UNDEF_TAG = '__ttU__';
const NAN_TAG = '__ttN__';

function encodeMeta(meta) {
  return enc.encode(JSON.stringify(meta, (_k, v) => {
    if (v === undefined) return UNDEF_TAG;
    if (typeof v === 'number' && Number.isNaN(v)) return NAN_TAG;
    return v;
  }));
}

function restoreSpecial(v) {
  if (v === UNDEF_TAG) return undefined;
  if (v === NAN_TAG) return NaN;
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) v[i] = restoreSpecial(v[i]);
    return v;
  }
  if (v && typeof v === 'object') {
    for (const k in v) v[k] = restoreSpecial(v[k]);
  }
  return v;
}

function decodeMeta(bytes) {
  return restoreSpecial(JSON.parse(dec.decode(bytes)));
}

/**
 * Encode a `createSnapshotPacker().pack()` message into a flat binary packet.
 * @param {any} msg
 * @returns {Uint8Array}
 */
export function encodeSnapshot(msg) {
  const uBuf = msg.frame?.units?.buffer;
  const pBuf = msg.frame?.projectiles?.buffer;
  const tBuf = msg.reliable?.territory;
  const uBytes = uBuf ? new Uint8Array(uBuf) : new Uint8Array(0);
  const pBytes = pBuf ? new Uint8Array(pBuf) : new Uint8Array(0);
  const tBytes = tBuf ? new Uint8Array(tBuf) : new Uint8Array(0);

  const meta = {
    seq: msg.seq,
    tick: msg.tick,
    strings: msg.strings,
    reliable: { ...msg.reliable, territory: tBytes.byteLength ? 1 : null },
    frame: {
      units: { n: msg.frame.units.n, cap: msg.frame.units.cap, odd: msg.frame.units.odd },
      projectiles: { n: msg.frame.projectiles.n, cap: msg.frame.projectiles.cap, odd: msg.frame.projectiles.odd },
    },
  };
  const metaBytes = encodeMeta(meta);
  const total = SNAP_HEADER + metaBytes.byteLength + uBytes.byteLength + pBytes.byteLength + tBytes.byteLength;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, SNAP_MAGIC, true);
  view.setUint32(4, metaBytes.byteLength, true);
  view.setUint32(8, uBytes.byteLength, true);
  view.setUint32(12, pBytes.byteLength, true);
  view.setUint32(16, tBytes.byteLength, true);

  let off = SNAP_HEADER;
  out.set(metaBytes, off); off += metaBytes.byteLength;
  out.set(uBytes, off); off += uBytes.byteLength;
  out.set(pBytes, off); off += pBytes.byteLength;
  if (tBytes.byteLength) out.set(tBytes, off);
  return out;
}

/**
 * Decode a binary packet back into a snapshot message for `createSnapshotApplier().receive()`.
 * Each binary payload is copied into its own aligned ArrayBuffer (offset 0).
 * @param {Uint8Array | ArrayBuffer} raw
 */
export function decodeSnapshot(raw) {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  if (bytes.byteLength < SNAP_HEADER) throw new Error('snapshotWire: truncated header');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== SNAP_MAGIC) throw new Error('snapshotWire: bad magic');
  const metaLen = view.getUint32(4, true);
  const uLen = view.getUint32(8, true);
  const pLen = view.getUint32(12, true);
  const tLen = view.getUint32(16, true);
  if (SNAP_HEADER + metaLen + uLen + pLen + tLen !== bytes.byteLength) {
    throw new Error('snapshotWire: length mismatch');
  }

  let off = SNAP_HEADER;
  const meta = decodeMeta(bytes.subarray(off, off + metaLen)); off += metaLen;
  const uBuf = bytes.slice(off, off + uLen).buffer; off += uLen;
  const pBuf = bytes.slice(off, off + pLen).buffer; off += pLen;
  const tBuf = tLen ? bytes.slice(off, off + tLen).buffer : null;

  meta.reliable.territory = tBuf;
  meta.frame.units.buffer = uBuf;
  meta.frame.projectiles.buffer = pBuf;
  return meta;
}

/**
 * Split a binary packet into safe-sized WebRTC DataChannel frames.
 * Header: [msgId: u32, idx: u16, total: u16].
 * @param {Uint8Array} bytes
 * @param {number} msgId
 * @param {number} [maxPayload]
 * @returns {Uint8Array[]}
 */
export function splitChunks(bytes, msgId, maxPayload = DEFAULT_CHUNK_PAYLOAD) {
  const total = Math.max(1, Math.ceil(bytes.byteLength / maxPayload));
  const out = [];
  for (let i = 0; i < total; i++) {
    const slice = bytes.subarray(i * maxPayload, (i + 1) * maxPayload);
    const frame = new Uint8Array(CHUNK_HEADER + slice.byteLength);
    const view = new DataView(frame.buffer);
    view.setUint32(0, msgId >>> 0, true);
    view.setUint16(4, i, true);
    view.setUint16(6, total, true);
    frame.set(slice, CHUNK_HEADER);
    out.push(frame);
  }
  return out;
}

/**
 * Reassemble chunked binary messages from an ordered DataChannel.
 */
export function createChunkAssembler() {
  let curId = -1;
  let total = 0;
  let received = 0;
  /** @type {Uint8Array[]} */
  let parts = [];

  function reset() {
    curId = -1;
    total = 0;
    received = 0;
    parts = [];
  }

  function push(raw) {
    const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
    if (bytes.byteLength < CHUNK_HEADER) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const id = view.getUint32(0, true);
    const idx = view.getUint16(4, true);
    const count = view.getUint16(6, true);
    if (count < 1 || idx >= count) return null;
    const payload = bytes.subarray(CHUNK_HEADER);
    if (count === 1) {
      reset();
      return payload;
    }
    if (id !== curId || count !== total) {
      curId = id;
      total = count;
      received = 0;
      parts = new Array(count);
    }
    if (!parts[idx]) {
      parts[idx] = payload.slice();
      received++;
    }
    if (received < total) return null;
    let len = 0;
    for (let i = 0; i < total; i++) len += parts[i].byteLength;
    const joined = new Uint8Array(len);
    let off = 0;
    for (let i = 0; i < total; i++) {
      joined.set(parts[i], off);
      off += parts[i].byteLength;
    }
    reset();
    return joined;
  }

  return { push, reset };
}
