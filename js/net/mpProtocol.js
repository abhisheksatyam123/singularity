/**
 * Shared multiplayer wire protocol constants, client state reducer, and URL helpers.
 * Safe for both browser and server (zero DOM or Node-only dependencies).
 */

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;
export const MAX_PLAYERS = 8;
export const LAN_UNITS_PER_SEAT = Object.freeze([500, 800]);

export const PLAY_MODES = Object.freeze({
  COOP: 'coop',
  COMPETITIVE: 'competitive',
});

export const GAME_MODES = Object.freeze({
  CLASSIC: 'classic',
  CITY: 'city',
  REPUBLIC: 'republic',
  REALISTIC_REPUBLIC: 'realistic_republic',
  LAN_RTS: 'lan_rts',
});

export const CLIENT_MSG = Object.freeze({
  ROOM_CREATE: 'room_create',
  ROOM_JOIN: 'room_join',
  ROOM_LEAVE: 'room_leave',
  PLAYER_UPDATE: 'player_update',
  ROOM_CONFIG: 'room_config',
  GAME_START_SNAPSHOT: 'game_start_snapshot',
  READY: 'ready',
  SEAL: 'seal',
  CMD_SUBMIT: 'cmd_submit',
  SPEED_REQ: 'speed_req',
  TICK_SYNC: 'tick_sync',
  SNAPSHOT_REQ: 'snapshot_req',
  SNAPSHOT_PUSH: 'snapshot_push',
  CHAT_SEND: 'chat_send',
  MAP_PING: 'map_ping',
  PING: 'ping',
});

export const SERVER_MSG = Object.freeze({
  WELCOME: 'welcome',
  ROOM_JOINED: 'room_joined',
  LOBBY_STATE: 'lobby_state',
  GAME_STARTED: 'game_started',
  TURN_SEALED: 'turn_sealed',
  CMD_EXEC: 'cmd_exec',
  SPEED_SET: 'speed_set',
  TICK_SYNC: 'tick_sync',
  SNAPSHOT_REQ: 'snapshot_req',
  STATE_SNAPSHOT: 'state_snapshot',
  CHAT_MSG: 'chat_msg',
  MAP_PING: 'map_ping',
  ERROR: 'error',
  PONG: 'pong',
});

/** Create a fresh public room client state record (no private resume credentials). */
export function createClientState() {
  return {
    connected: false,
    status: 'disconnected',
    peerId: null,
    roomCode: null,
    isHost: false,
    hostId: null,
    room: null,
    config: null,
    players: [],
    companyId: null,
    factionId: null,
    seats: null,
    speed: 1,
    rttMs: null,
    lastSeq: 0,
    authoritativeTick: 0,
    epoch: 0,
    lastSealedTick: -1,
    started: false,
  };
}

/** Return a shallow-copied snapshot of public room client state. */
export function snapshotClientState(state) {
  return {
    ...state,
    players: state.players.map((p) => ({ ...p })),
    config: state.config ? { ...state.config } : null,
    seats: state.seats ? { ...state.seats } : null,
  };
}

/** Reset room-scoped fields on disconnect or leaveRoom. */
export function resetClientRoomState(state) {
  state.roomCode = null;
  state.room = null;
  state.isHost = false;
  state.hostId = null;
  state.players = [];
  state.companyId = null;
  state.factionId = null;
  state.seats = null;
  state.lastSeq = 0;
  state.authoritativeTick = 0;
  state.epoch = 0;
  state.lastSealedTick = -1;
  state.started = false;
}

/** Apply a serialized room descriptor onto client state. */
export function applyRoomToState(state, room) {
  if (!room || typeof room !== 'object') return;
  state.room = room;
  state.roomCode = room.code || state.roomCode;
  state.hostId = room.hostId || null;
  state.isHost = !!state.peerId && room.hostId === state.peerId;
  state.config = room.config ? { ...room.config } : state.config;
  state.players = Array.isArray(room.players) ? room.players : [];
  if (Number.isFinite(room.speed)) state.speed = room.speed;
  if (Number.isFinite(room.authoritativeTick)) state.authoritativeTick = room.authoritativeTick;
  if (room.seats && typeof room.seats === 'object') {
    state.seats = { ...room.seats };
    if (state.peerId && Object.prototype.hasOwnProperty.call(room.seats, state.peerId)) {
      state.factionId = room.seats[state.peerId] ?? null;
    }
  }
  const me = state.players.find((p) => p.peerId === state.peerId);
  if (me) state.companyId = me.companyId ?? null;
}

/**
 * Reduce one decoded server/host message into client state (shared by NetClient and rtcRoomClient).
 * Returns `{ seqGap }` when a sequence gap is observed on an ordered message.
 */
export function reduceServerMessage(state, msg, nowMs = Date.now()) {
  let seqGap = null;
  const trackSeq = (seq, cmd) => {
    if (!Number.isFinite(seq)) return;
    const expectedSeq = state.lastSeq + 1;
    if (seq > expectedSeq) {
      seqGap = {
        expectedSeq,
        receivedSeq: seq,
        lastSeq: state.lastSeq,
        missingCount: seq - expectedSeq,
        cmd,
      };
    }
    if (seq > state.lastSeq) state.lastSeq = seq;
  };

  switch (msg.type) {
    case SERVER_MSG.WELCOME:
      state.peerId = msg.peerId;
      break;
    case SERVER_MSG.ROOM_JOINED:
      state.roomCode = msg.code;
      state.isHost = !!msg.isHost;
      applyRoomToState(state, msg.room);
      break;
    case SERVER_MSG.LOBBY_STATE:
      applyRoomToState(state, msg.room);
      break;
    case SERVER_MSG.GAME_STARTED:
      if (msg.config) state.config = { ...msg.config };
      if (Array.isArray(msg.players)) state.players = msg.players;
      if (Number.isFinite(msg.tick)) state.authoritativeTick = msg.tick;
      if (Number.isFinite(msg.seq)) state.lastSeq = msg.seq;
      if (Number.isFinite(msg.speed)) state.speed = msg.speed;
      if (Number.isFinite(msg.epoch)) state.epoch = msg.epoch;
      state.lastSealedTick = Number.isFinite(msg.tick) ? msg.tick - 1 : -1;
      state.started = state.config?.gameMode !== GAME_MODES.LAN_RTS;
      if (msg.assignments && state.peerId && Object.prototype.hasOwnProperty.call(msg.assignments, state.peerId)) {
        state.companyId = msg.assignments[state.peerId];
      }
      if (msg.seats && typeof msg.seats === 'object') {
        state.seats = { ...msg.seats };
        state.factionId = state.peerId && Object.prototype.hasOwnProperty.call(msg.seats, state.peerId)
          ? (msg.seats[state.peerId] ?? null)
          : null;
      } else {
        state.seats = null;
        state.factionId = null;
      }
      if (state.room) state.room = { ...state.room, status: 'playing' };
      break;
    case SERVER_MSG.TURN_SEALED:
      if (Number.isFinite(msg.epoch) && state.epoch && msg.epoch !== state.epoch) break;
      if (Number.isFinite(msg.throughTick) && msg.throughTick > state.lastSealedTick) {
        state.lastSealedTick = msg.throughTick;
      }
      state.started = true;
      break;
    case SERVER_MSG.CMD_EXEC:
      if (Number.isFinite(msg.epoch) && state.epoch && msg.epoch !== state.epoch) break;
      trackSeq(msg.seq, msg.cmd);
      break;
    case SERVER_MSG.SPEED_SET:
      if (Number.isFinite(msg.speed)) state.speed = msg.speed;
      break;
    case SERVER_MSG.TICK_SYNC:
      if (msg.isHost && Number.isFinite(msg.tick) && msg.tick > state.authoritativeTick) {
        state.authoritativeTick = msg.tick;
      }
      if (msg.isHost && state.config?.gameMode !== GAME_MODES.LAN_RTS && Number.isFinite(msg.speed)) {
        state.speed = msg.speed;
      }
      break;
    case SERVER_MSG.STATE_SNAPSHOT:
      if (Number.isFinite(msg.tick)) state.authoritativeTick = msg.tick;
      if (Number.isFinite(msg.seq)) state.lastSeq = msg.seq;
      if (Array.isArray(msg.cmdLog)) {
        for (const entry of msg.cmdLog) {
          if (entry && Number.isFinite(entry.seq) && entry.seq > state.lastSeq) {
            state.lastSeq = entry.seq;
          }
        }
      }
      if (Number.isFinite(msg.speed)) state.speed = msg.speed;
      if (msg.assignments && state.peerId && Object.prototype.hasOwnProperty.call(msg.assignments, state.peerId)) {
        state.companyId = msg.assignments[state.peerId];
      }
      if (msg.seats && typeof msg.seats === 'object') {
        state.seats = { ...msg.seats };
        if (state.peerId && Object.prototype.hasOwnProperty.call(msg.seats, state.peerId)) {
          state.factionId = msg.seats[state.peerId] ?? null;
        }
      }
      break;
    case SERVER_MSG.PONG:
      if (Number.isFinite(msg.t)) {
        state.rttMs = Math.max(0, nowMs - msg.t);
      }
      break;
    default:
      break;
  }

  return { seqGap };
}

/**
 * Normalize and validate a 6-character room code.
 * @param {string} code
 * @returns {string|null}
 */
export function normalizeRoomCode(code) {
  if (typeof code !== 'string') return null;
  const cleaned = code.trim().toUpperCase();
  if (cleaned.length !== ROOM_CODE_LENGTH) return null;
  for (let i = 0; i < cleaned.length; i++) {
    if (!ROOM_CODE_ALPHABET.includes(cleaned[i])) return null;
  }
  return cleaned;
}

/**
 * Extract `?room=XXXXXX` from a URL, search string, or current browser location.
 * @param {string} [hrefOrSearch]
 * @returns {string|null}
 */
export function getRoomCodeFromUrl(hrefOrSearch) {
  let search = '';
  if (typeof hrefOrSearch === 'string') {
    if (hrefOrSearch.startsWith('?')) {
      search = hrefOrSearch;
    } else {
      try {
        search = new URL(hrefOrSearch, 'http://localhost').search;
      } catch {
        const q = hrefOrSearch.indexOf('?');
        search = q >= 0 ? hrefOrSearch.slice(q) : '';
      }
    }
  } else if (typeof globalThis !== 'undefined' && globalThis.location && typeof globalThis.location.search === 'string') {
    search = globalThis.location.search;
  }
  if (!search) return null;
  const params = new URLSearchParams(search);
  return normalizeRoomCode(params.get('room') || '');
}

/**
 * Build a shareable invite URL containing `?room=CODE`.
 * @param {string} code
 * @param {string} [baseHref]
 * @returns {string}
 */
export function buildInviteUrl(code, baseHref) {
  const norm = normalizeRoomCode(code) || String(code || '').trim().toUpperCase();
  const href = typeof baseHref === 'string' && baseHref
    ? baseHref
    : (typeof globalThis !== 'undefined' && globalThis.location && globalThis.location.href) || 'http://localhost:5173/';
  const url = new URL(href);
  url.searchParams.set('room', norm);
  return url.toString();
}

/**
 * Derive the WebSocket endpoint URL (`/ws`) from a page URL or current browser location.
 * @param {string} [baseHref]
 * @returns {string}
 */
export function buildWsUrl(baseHref) {
  const href = typeof baseHref === 'string' && baseHref
    ? baseHref
    : (typeof globalThis !== 'undefined' && globalThis.location && globalThis.location.href) || 'http://localhost:5173/';
  const url = new URL(href);
  const proto = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return proto + '//' + url.host + '/ws';
}
