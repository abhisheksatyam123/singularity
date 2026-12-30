/**
 * Runtime-agnostic multiplayer RoomHub (works with both Node wsNode and Bun WebSockets).
 * Owns room codes, discovery, connection records, timeouts, heartbeats, and socket delivery;
 * all room ordering, roster, and catch-up rules live in `js/net/roomOrder.js`.
 */
import { randomBytes } from 'node:crypto';
import {
  DEFAULT_SPEED_COOLDOWN_MS,
  MAX_PLAYERS_PER_ROOM,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  VALID_GAME_MODES,
  VALID_PLAY_MODES,
  VALID_VICTORY_MODES,
  canJoinRoom,
  createRoomState,
  handleRoomAction,
  joinRoom,
  leaveRoom,
} from '../js/net/roomOrder.js';

export {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  MAX_PLAYERS_PER_ROOM,
  VALID_PLAY_MODES,
  VALID_GAME_MODES,
  VALID_VICTORY_MODES,
};

const DEFAULT_IDLE_MS = 2 * 60 * 60 * 1000; // 2 hours
export const DEFAULT_MAX_ROOMS = 256;

/** Generate a per-seat opaque reconnect token. */
function generateReconnectToken() {
  return randomBytes(16).toString('hex');
}

/** Generate a 6-character unambiguous room code. */
export function generateRoomCode(existing = null) {
  for (let attempt = 0; attempt < 64; attempt++) {
    const bytes = randomBytes(ROOM_CODE_LENGTH);
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
    }
    if (!existing || !existing.has(code)) return code;
  }
  throw new Error('Failed to allocate unique room code');
}

export class RoomHub {
  /**
   * @param {{ maxIdleMs?: number, maxRooms?: number, speedCooldownMs?: number, now?: () => number }} [opts]
   */
  constructor(opts = {}) {
    this.maxIdleMs = Number.isFinite(opts.maxIdleMs) ? opts.maxIdleMs : DEFAULT_IDLE_MS;
    this.maxRooms = Number.isFinite(opts.maxRooms) ? Math.max(1, Math.trunc(opts.maxRooms)) : DEFAULT_MAX_ROOMS;
    this.speedCooldownMs = Number.isFinite(opts.speedCooldownMs) ? Math.max(0, opts.speedCooldownMs) : DEFAULT_SPEED_COOLDOWN_MS;
    this.now = typeof opts.now === 'function' ? opts.now : () => Date.now();
    /** @type {Map<string, { peer: any, roomCode: string|null, lastSpeedReqAt: number }>} */
    this.peers = new Map();
    /** @type {Map<string, any>} */
    this.rooms = new Map();
    this._cleanupTimer = null;
  }

  /** Start periodic idle room cleanup (unref'd so it won't block shutdown). */
  startCleanupTimer(intervalMs = 5 * 60 * 1000) {
    if (this._cleanupTimer) return;
    this._cleanupTimer = setInterval(() => this.cleanupIdleRooms(), intervalMs);
    if (typeof this._cleanupTimer.unref === 'function') this._cleanupTimer.unref();
  }

  stopCleanupTimer() {
    if (this._cleanupTimer) {
      clearInterval(this._cleanupTimer);
      this._cleanupTimer = null;
    }
  }

  /** Register a connected peer (from wsNode or Bun WebSocket adapter). */
  addPeer(peer) {
    const rec = { peer, roomCode: null, lastSpeedReqAt: -Infinity };
    this.peers.set(peer.id, rec);
    peer.onMessage((raw) => this.handleMessage(peer.id, raw));
    peer.onClose(() => this.removePeer(peer.id));
    this._send(peer, { type: 'welcome', peerId: peer.id, serverTime: this.now() });
  }

  /** Disconnect and clean up a peer. */
  removePeer(peerId) {
    const rec = this.peers.get(peerId);
    if (!rec) return;
    if (rec.roomCode) this._leaveRoom(peerId);
    this.peers.delete(peerId);
  }

  /** Public summary for GET /api/rooms/:code. */
  getRoomSummary(code) {
    const norm = String(code || '').trim().toUpperCase();
    const room = this.rooms.get(norm);
    if (!room) return null;
    return {
      exists: true,
      code: room.code,
      status: room.status,
      hostId: room.hostId,
      playerCount: room.players.size,
      maxPlayers: MAX_PLAYERS_PER_ROOM,
      config: { ...room.config },
      authoritativeTick: room.authoritativeTick,
      speed: room.speed,
    };
  }

  /** Clean up empty or idle rooms. Returns count removed. */
  cleanupIdleRooms(maxIdleMs = this.maxIdleMs) {
    const cutoff = this.now() - maxIdleMs;
    let removed = 0;
    for (const [code, room] of this.rooms.entries()) {
      if (room.players.size === 0 || room.lastActivity < cutoff) {
        for (const pid of room.players.keys()) {
          const rec = this.peers.get(pid);
          if (rec) {
            rec.roomCode = null;
            this._sendError(rec.peer, 'ROOM_CLOSED', 'Room closed due to inactivity');
          }
        }
        this.rooms.delete(code);
        removed++;
      }
    }
    return removed;
  }

  /** Parse and route a wire message from peerId. */
  handleMessage(peerId, raw) {
    const rec = this.peers.get(peerId);
    if (!rec) return;
    let msg;
    try {
      msg = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
      this._sendError(rec.peer, 'BAD_JSON', 'Malformed JSON message');
      return;
    }
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
      this._sendError(rec.peer, 'BAD_MESSAGE', 'Missing message type');
      return;
    }

    switch (msg.type) {
      case 'ping':
        this._send(rec.peer, { type: 'pong', t: msg.t ?? null, serverTime: this.now() });
        return;
      case 'room_create':
        this._onRoomCreate(rec, msg);
        return;
      case 'room_join':
        this._onRoomJoin(rec, msg);
        return;
      case 'room_leave':
        this._leaveRoom(peerId, true);
        return;
      default: {
        const room = this._requireRoom(rec);
        if (!room) return;
        const res = handleRoomAction(room, peerId, msg, {
          now: this.now(),
          speedCooldownMs: this.speedCooldownMs,
          lastSpeedReqAt: rec.lastSpeedReqAt,
          hostConnected: this.peers.has(room.hostId),
        });
        if (res.speedReqAt !== undefined) rec.lastSpeedReqAt = res.speedReqAt;
        this._dispatch(room, res.messages);
      }
    }
  }

  _send(peer, payload) {
    try {
      peer.send(JSON.stringify(payload));
    } catch {}
  }

  _sendError(peer, code, message) {
    this._send(peer, { type: 'error', code, message });
  }

  _broadcast(room, payload, excludePeerId = null) {
    const str = JSON.stringify(payload);
    for (const pid of room.players.keys()) {
      if (excludePeerId && pid === excludePeerId) continue;
      const rec = this.peers.get(pid);
      if (rec) {
        try { rec.peer.send(str); } catch {}
      }
    }
  }

  _dispatch(room, messages) {
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      if (m.to === 'all') {
        this._broadcast(room, m.payload);
      } else if (m.to === 'others') {
        this._broadcast(room, m.payload, m.exclude);
      } else {
        const target = this.peers.get(m.to);
        if (target) this._send(target.peer, m.payload);
      }
    }
  }

  _requireRoom(rec) {
    if (!rec.roomCode) {
      this._sendError(rec.peer, 'NOT_IN_ROOM', 'Join or create a room first');
      return null;
    }
    const room = this.rooms.get(rec.roomCode);
    if (!room) {
      rec.roomCode = null;
      this._sendError(rec.peer, 'ROOM_NOT_FOUND', 'Room no longer exists');
      return null;
    }
    return room;
  }

  _onRoomCreate(rec, msg) {
    const peerId = rec.peer.id;
    if (rec.roomCode) this._leaveRoom(peerId, true);

    if (this.rooms.size >= this.maxRooms) {
      this.cleanupIdleRooms();
      if (this.rooms.size >= this.maxRooms) {
        this._sendError(rec.peer, 'MAX_ROOMS_REACHED', 'Server room limit reached');
        return;
      }
    }

    const code = generateRoomCode(this.rooms);
    const { room, messages } = createRoomState({
      code,
      hostId: peerId,
      name: msg.name,
      colour: msg.colour,
      config: msg.config || msg,
      reconnectToken: generateReconnectToken(),
      now: this.now(),
    });
    this.rooms.set(code, room);
    rec.roomCode = code;
    this._dispatch(room, messages);
  }

  _onRoomJoin(rec, msg) {
    const peerId = rec.peer.id;
    const code = String(msg.code || '').trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      this._sendError(rec.peer, 'ROOM_NOT_FOUND', 'Room ' + (code || '(empty)') + ' not found');
      return;
    }

    if (canJoinRoom(room, peerId, msg.reconnectToken) && rec.roomCode && rec.roomCode !== code) {
      this._leaveRoom(peerId, true);
    }

    const res = joinRoom(room, {
      peerId,
      name: msg.name,
      colour: msg.colour,
      reconnectToken: msg.reconnectToken,
      newToken: generateReconnectToken(),
      now: this.now(),
      hostConnected: this.peers.has(room.hostId),
    });
    if (!res.ok) {
      this._dispatch(room, res.messages);
      return;
    }
    rec.roomCode = code;
    this._dispatch(room, res.messages);
  }

  _leaveRoom(peerId, explicit = false) {
    const rec = this.peers.get(peerId);
    if (!rec || !rec.roomCode) return;
    const code = rec.roomCode;
    rec.roomCode = null;
    const room = this.rooms.get(code);
    if (!room) return;

    const res = leaveRoom(room, peerId, { explicit, now: this.now() });
    if (res.empty) {
      this.rooms.delete(code);
      return;
    }
    this._dispatch(room, res.messages);
  }
}
