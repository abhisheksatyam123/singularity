/**
 * Tiny stateless WebRTC signaling hub for 1-tap 4-character LAN room links.
 * Runs zero game logic: only hands the WebRTC Offer from Host to Guest and Answer back,
 * then deletes the room the moment pairing finishes.
 */
import { randomInt } from 'node:crypto';

const CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LEN = 4;
const TTL_MS = 5 * 60_000;
const MAX_ROOMS = 32;

export function createSignalHub() {
  const rooms = new Map();

  function cleanup(now) {
    for (const [code, room] of rooms) {
      if (now - room.created > TTL_MS) {
        for (const ws of [room.host, room.guest]) {
          if (ws) {
            ws.data.signalCode = null;
            try { ws.close(1000, 'expired'); } catch { /* ignore */ }
          }
        }
        rooms.delete(code);
      }
    }
  }

  function send(ws, obj) {
    if (ws) ws.send(JSON.stringify(obj));
  }

  function message(ws, msg, now = Date.now()) {
    if (!msg || typeof msg !== 'object') return;
    cleanup(now);
    if (msg.type === 'create') {
      if (rooms.size >= MAX_ROOMS) return send(ws, { type: 'error', reason: 'Too many pairing rooms open.' });
      if (typeof msg.offer !== 'string' || !msg.offer) return send(ws, { type: 'error', reason: 'Missing offer.' });
      // Drop any previous unfinished room created on this socket.
      if (ws.data.signalCode && rooms.get(ws.data.signalCode)?.host === ws) {
        rooms.delete(ws.data.signalCode);
      }
      let code;
      do { code = Array.from({ length: CODE_LEN }, () => CODE[randomInt(CODE.length)]).join(''); } while (rooms.has(code));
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
  }

  function close(ws) {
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
  }

  return { message, close, get size() { return rooms.size; } };
}
