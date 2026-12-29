/**
 * Device-to-device WebRTC DataChannel transport for the 1v1 duel.
 * Zero DOM, zero game logic: handles SDP offer/answer compaction, fast LAN ICE gathering,
 * JSON control messages, and chunked binary snapshot streaming.
 */
import { createChunkAssembler, decodeSnapshot, encodeSnapshot, splitChunks } from './snapshotWire.js';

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
 *   iceServers?: RTCIceServer[],
 *   PeerConnection?: typeof RTCPeerConnection,
 * }} [o]
 */
export function createDuelPeer(o = {}) {
  const PC = o.PeerConnection || globalThis.RTCPeerConnection;
  if (typeof PC !== 'function') throw new Error('WebRTC is not supported in this browser');
  const pc = new PC({ iceServers: o.iceServers ?? [] });
  const assembler = createChunkAssembler();
  let dc = null;
  let closed = false;
  let msgId = 0;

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
        try { o.onJson?.(JSON.parse(e.data)); } catch { /* ignore malformed */ }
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

  function sendSnapshot(msg) {
    if (!dc || dc.readyState !== 'open') return false;
    const bytes = encodeSnapshot(msg);
    const chunks = splitChunks(bytes, ++msgId);
    for (let i = 0; i < chunks.length; i++) dc.send(chunks[i]);
    return true;
  }

  function close() {
    closed = true;
    try { dc?.close(); } catch { /* ignore */ }
    try { pc.close(); } catch { /* ignore */ }
  }

  return {
    createOffer,
    acceptOffer,
    acceptAnswer,
    sendJson,
    sendSnapshot,
    close,
    get open() { return !closed && dc?.readyState === 'open'; },
    get bufferedAmount() { return dc ? dc.bufferedAmount : 0; },
    get connectionState() { return pc.connectionState; },
  };
}
