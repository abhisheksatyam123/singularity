/**
 * Pure deterministic multiplayer room ordering, roster, and snapshot catch-up rules.
 * Shared by `server/rooms.js` (WebSocket relay) and browser-hosted star lockstep (`rtcRoomClient.js`).
 *
 * No sockets, timers, Date.now, randomness, DOM, Node, Bun, Game, or server/ imports.
 * Every function accepts explicit `room`, `peerId`, `msg`, and `now` inputs and returns
 * addressed message descriptors (`{ to: peerId | 'all' | 'others', exclude?, payload }`).
 */
import { LAN_UNITS_PER_SEAT } from '../config/civ/lan.js';
import { COMMAND_ALLOWLIST, HOST_ONLY_COMMANDS } from '../simulation/core/commandBus.js';
import {
  CLIENT_MSG,
  GAME_MODES,
  MAX_PLAYERS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  SERVER_MSG,
} from './mpProtocol.js';
import { TURN_LEAD_TICKS } from './turnGate.js';

export { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH };

export const MAX_PLAYERS_PER_ROOM = MAX_PLAYERS;
export const BASE_TICKS_PER_SEC = 40;
export const MAX_TICK_EXTRAPOLATION_MS = 2000;
export const MAX_SNAPSHOT_LAG_TICKS = 200;
export const DEFAULT_SPEED_COOLDOWN_MS = 300;
export const MAX_CMD_LOG = 5000;

export const VALID_PLAY_MODES = new Set(['coop', 'competitive']);
export const VALID_GAME_MODES = new Set(['singularity', 'classic', 'city', 'republic', 'realistic_republic', 'nation', GAME_MODES.LAN_RTS]);
export const VALID_VICTORY_MODES = new Set(['sandbox', 'age5', 'age6', 'net_worth']);
export const PLAYER_COLOURS = ['#2b7fd9', '#d9482b', '#3aa35a', '#d99b2b', '#8c4cd9', '#2ba8a8', '#d94c8c', '#6c7a89'];

const toPeer = (peerId, payload) => ({ to: peerId, payload });
const toAll = (payload) => ({ to: 'all', payload });
const toOthers = (exclude, payload) => ({ to: 'others', exclude, payload });
const errMsg = (peerId, code, message) => toPeer(peerId, { type: SERVER_MSG.ERROR, code, message });
const isLanRts = (room) => room?.config?.gameMode === GAME_MODES.LAN_RTS;

export function sanitizeName(name, fallback = 'Player') {
  const s = typeof name === 'string' ? name.trim().slice(0, 32) : '';
  return s || fallback;
}

export function sanitizeColour(colour, index = 0) {
  if (typeof colour === 'string' && /^#[0-9a-fA-F]{6}$/.test(colour.trim())) return colour.trim();
  return PLAYER_COLOURS[index % PLAYER_COLOURS.length];
}

export function sanitizeConfig(src = {}, base = null) {
  const cur = base || {
    playMode: 'coop',
    gameMode: 'singularity',
    techDrivenAges: true,
    hostOnlySpeed: false,
    victoryMode: 'sandbox',
    victoryTarget: 5_000_000,
    seed: 1,
    mapSize: 112,
    startYear: 1950,
  };
  const next = { ...cur };
  const prevPlayMode = next.playMode;
  if (src && typeof src === 'object') {
    const requestedPlayMode = src.playMode ?? src.teamMode;
    if (VALID_PLAY_MODES.has(requestedPlayMode)) next.playMode = requestedPlayMode;
    if (VALID_GAME_MODES.has(src.gameMode)) next.gameMode = src.gameMode;
    if (typeof src.techDrivenAges === 'boolean') next.techDrivenAges = src.techDrivenAges;
    if (typeof src.hostOnlySpeed === 'boolean') {
      next.hostOnlySpeed = src.hostOnlySpeed;
    } else if (!base || next.playMode !== prevPlayMode || typeof next.hostOnlySpeed !== 'boolean') {
      next.hostOnlySpeed = next.playMode === 'competitive';
    }
    if (VALID_VICTORY_MODES.has(src.victoryMode)) next.victoryMode = src.victoryMode;
    if (Number.isFinite(src.victoryTarget)) {
      next.victoryTarget = Math.max(100_000, Math.min(1_000_000_000, Math.trunc(src.victoryTarget)));
    }
    if (Number.isFinite(src.seed)) next.seed = Math.trunc(src.seed);
    if (Number.isFinite(src.mapSize) && src.mapSize >= 32 && src.mapSize <= 512) next.mapSize = Math.trunc(src.mapSize);
    if (Number.isFinite(src.startYear) && src.startYear >= 1800 && src.startYear <= 2200) next.startYear = Math.trunc(src.startYear);
    if (src.unitsPerSeat !== undefined && LAN_UNITS_PER_SEAT.includes(Number(src.unitsPerSeat))) {
      next.unitsPerSeat = Number(src.unitsPerSeat);
    }
  } else if (typeof next.hostOnlySpeed !== 'boolean') {
    next.hostOnlySpeed = next.playMode === 'competitive';
  }
  if (next.gameMode === GAME_MODES.LAN_RTS && !LAN_UNITS_PER_SEAT.includes(next.unitsPerSeat)) {
    next.unitsPerSeat = LAN_UNITS_PER_SEAT[0];
  }
  if (!VALID_VICTORY_MODES.has(next.victoryMode)) next.victoryMode = 'sandbox';
  if (!Number.isFinite(next.victoryTarget)) next.victoryTarget = 5_000_000;
  return next;
}

export function serializePlayers(room) {
  const out = [];
  for (const p of room.players.values()) {
    out.push({
      peerId: p.peerId,
      name: p.name,
      colour: p.colour,
      ready: !!p.ready,
      companyId: p.companyId ?? null,
      isHost: p.peerId === room.hostId,
      connected: p.connected !== false,
    });
  }
  return out;
}

export function getAssignments(room) {
  const out = {};
  for (const [pid, p] of room.players.entries()) {
    out[pid] = p.companyId ?? null;
  }
  return out;
}

export function needsFreshSnapshot(room) {
  if (room.lastSnapshot == null) return true;
  if ((room.authoritativeTick - room.snapshotTick) > MAX_SNAPSHOT_LAG_TICKS) return true;
  if (room.nextSeq > room.snapshotSeq) {
    const oldestSeq = room.cmdLog.length > 0 ? room.cmdLog[0].seq : null;
    if (oldestSeq === null || oldestSeq > room.snapshotSeq + 1) return true;
  }
  return false;
}

export function serializeRoom(room) {
  const out = {
    code: room.code,
    status: room.status,
    hostId: room.hostId,
    playMode: room.config.playMode,
    victoryMode: room.config.victoryMode,
    victoryTarget: room.config.victoryTarget,
    config: { ...room.config },
    players: serializePlayers(room),
    speed: room.speed,
    authoritativeTick: room.authoritativeTick,
    nextSeq: room.nextSeq,
  };
  if (isLanRts(room) && room.seats) out.seats = { ...room.seats };
  return out;
}

function lobbyStateMsg(room) {
  return toAll({ type: SERVER_MSG.LOBBY_STATE, room: serializeRoom(room) });
}

function snapshotPayload(room) {
  const payload = {
    type: SERVER_MSG.STATE_SNAPSHOT,
    snapshot: room.lastSnapshot,
    seq: room.snapshotSeq,
    tick: room.snapshotTick,
    speed: room.speed,
    assignments: getAssignments(room),
    cmdLog: room.cmdLog.filter((c) => c.seq > room.snapshotSeq),
  };
  if (isLanRts(room) && room.seats) {
    payload.epoch = room.epoch;
    payload.seats = { ...room.seats };
  }
  return payload;
}

function appendCmdLog(room, entry) {
  room.cmdLog.push(entry);
  if (room.cmdLog.length > MAX_CMD_LOG) {
    room.cmdLog.splice(0, room.cmdLog.length - MAX_CMD_LOG);
  }
}

/** Validate `{ [peerId]: factionId }` for `lan_rts`: unique integer factionId 1..8 on present peers. */
function validateLanSeats(room, rawSeats) {
  if (!rawSeats || typeof rawSeats !== 'object' || Array.isArray(rawSeats)) {
    return { error: 'lan_rts requires a seats map { [peerId]: factionId }' };
  }
  const seats = {};
  const seenFactions = new Set();
  for (const [pid, rawFid] of Object.entries(rawSeats)) {
    if (!room.players.has(pid)) {
      return { error: 'Seat references unknown peer: ' + pid };
    }
    const fid = Number(rawFid);
    if (!Number.isInteger(fid) || fid < 1 || fid > MAX_PLAYERS_PER_ROOM) {
      return { error: 'Invalid factionId for peer ' + pid + ': ' + String(rawFid) };
    }
    if (seenFactions.has(fid)) {
      return { error: 'Duplicate factionId in seats: ' + fid };
    }
    seenFactions.add(fid);
    seats[pid] = fid;
  }
  if (seenFactions.size === 0) return { error: 'lan_rts requires at least one seated peer' };
  return { seats };
}

/** Compute the next strictly non-decreasing execTick for `lan_rts` without wall-clock extrapolation. */
function nextLanExecTick(room) {
  const hostTick = Math.max(room.authoritativeTick, room.snapshotTick);
  const execTick = Math.max(room.lastExecTick, room.lastSealedTick + 1, hostTick + TURN_LEAD_TICKS);
  room.lastExecTick = execTick;
  return execTick;
}

/** Find a seated player matching `reconnectToken`. */
export function findReconnectSeat(room, reconnectToken) {
  if (typeof reconnectToken !== 'string') return null;
  const tok = reconnectToken.trim();
  if (!tok) return null;
  for (const [oldPeerId, player] of room.players.entries()) {
    if (player.reconnectToken === tok) return { oldPeerId, player };
  }
  return null;
}

/** True if `peerId` (with optional `reconnectToken`) can enter `room` without exceeding capacity. */
export function canJoinRoom(room, peerId, reconnectToken) {
  if (room.players.get(peerId)) return true;
  if (findReconnectSeat(room, reconnectToken)) return true;
  return room.players.size < MAX_PLAYERS_PER_ROOM;
}

/** Create initial room state and emitted messages for `room_create`. */
export function createRoomState(opts) {
  const { code, hostId, now } = opts;
  const config = sanitizeConfig(opts.config);
  const player = {
    peerId: hostId,
    name: sanitizeName(opts.name, 'Host'),
    colour: sanitizeColour(opts.colour, 0),
    ready: true,
    companyId: null,
    connected: true,
    reconnectToken: opts.reconnectToken ?? null,
    connectedAt: now,
  };
  const room = {
    code,
    createdAt: now,
    lastActivity: now,
    status: 'lobby',
    hostId,
    config,
    players: new Map([[hostId, player]]),
    speed: 1,
    nextSeq: 0,
    authoritativeTick: 0,
    lastTickSyncAt: now,
    cmdLog: [],
    lastSnapshot: null,
    snapshotSeq: 0,
    snapshotTick: 0,
  };
  const messages = [
    toPeer(hostId, {
      type: SERVER_MSG.ROOM_JOINED,
      code,
      peerId: hostId,
      isHost: true,
      reconnectToken: player.reconnectToken,
      room: serializeRoom(room),
    }),
    lobbyStateMsg(room),
  ];
  return { room, messages };
}

/** Add or reconnect a peer in `room` and return addressed messages (including late-join catch-up). */
export function joinRoom(room, opts) {
  const { peerId, now } = opts;
  let reclaimedKey = null;
  let existing = room.players.get(peerId) || null;
  if (!existing) {
    const reclaimed = findReconnectSeat(room, opts.reconnectToken);
    if (reclaimed) {
      reclaimedKey = reclaimed.oldPeerId;
      existing = reclaimed.player;
    }
  }

  if (room.players.size >= MAX_PLAYERS_PER_ROOM && !existing) {
    return { ok: false, room, messages: [errMsg(peerId, 'ROOM_FULL', 'Room is full')] };
  }

  room.lastActivity = now;
  const idx = room.players.size;
  let player;
  if (existing) {
    if (reclaimedKey !== null && reclaimedKey !== peerId) {
      room.players.delete(reclaimedKey);
      if (room.hostId === reclaimedKey) room.hostId = peerId;
    }
    player = existing;
    player.peerId = peerId;
    player.connected = true;
    player.connectedAt = now;
    if (opts.name) player.name = sanitizeName(opts.name, player.name);
    if (opts.colour) player.colour = sanitizeColour(opts.colour, idx);
  } else {
    player = {
      peerId,
      name: sanitizeName(opts.name, 'Player ' + (idx + 1)),
      colour: sanitizeColour(opts.colour, idx),
      ready: false,
      companyId: null,
      connected: true,
      reconnectToken: opts.newToken ?? null,
      connectedAt: now,
    };
  }
  room.players.set(peerId, player);

  const messages = [
    toPeer(peerId, {
      type: SERVER_MSG.ROOM_JOINED,
      code: room.code,
      peerId,
      isHost: room.hostId === peerId,
      reconnectToken: player.reconnectToken,
      room: serializeRoom(room),
    }),
    lobbyStateMsg(room),
  ];

  if (room.status === 'playing' && !isLanRts(room)) {
    const fresh = needsFreshSnapshot(room);
    if (!fresh && room.lastSnapshot != null) {
      messages.push(toPeer(peerId, snapshotPayload(room)));
    } else {
      const hostConnected = opts.hostConnected ?? room.players.get(room.hostId)?.connected !== false;
      if (hostConnected && room.hostId !== peerId) {
        messages.push(toPeer(room.hostId, { type: SERVER_MSG.SNAPSHOT_REQ, targetPeerId: peerId }));
      } else if (room.lastSnapshot != null) {
        messages.push(toPeer(peerId, snapshotPayload(room)));
      }
    }
  }

  return { ok: true, room, messages };
}

/** Arguments of one order in a local match: room for 800 units, and far below the 64 KiB of one message. */
const MAX_LAN_ARGS_CHARS = 16 * 1024;

/** A number from a message; objects are none (converting them can throw). */
const toNumber = (v) => (typeof v === 'object' ? NaN : Number(v));

/** Local match: the players of these seats are gone, so the room gives up for them. Every browser runs it like any order. */
function resignSeats(room, peerIds) {
  return peerIds.map((peerId) => {
    const entry = { type: SERVER_MSG.CMD_EXEC, epoch: room.epoch, factionId: room.seats[peerId], seq: ++room.nextSeq, execTick: nextLanExecTick(room), peerId, companyId: null, cmd: 'civResign', args: [] };
    appendCmdLog(room, entry);
    return toAll(entry);
  });
}

/** Check if all remaining seated peers in `lan_rts` are ready; if so, emit the initial seal. */
function maybeStartLanMatch(room) {
  if (!isLanRts(room) || room.started || !room.seats || room.readyFailed) return [];
  const seated = Object.keys(room.seats).filter((pid) => room.players.has(pid));
  if (seated.length === 0) return [];
  for (let i = 0; i < seated.length; i++) {
    if (!room.readyByPeer[seated[i]]) return [];
  }
  room.started = true;
  room.lastSealedTick = room.snapshotTick + TURN_LEAD_TICKS - 1;
  room.lastExecTick = room.lastSealedTick;
  return [toAll({
    type: SERVER_MSG.TURN_SEALED,
    epoch: room.epoch,
    throughTick: room.lastSealedTick,
    seq: room.nextSeq,
    start: true,
  }), ...resignSeats(room, Object.keys(room.seats).filter((pid) => !room.players.has(pid)))];
}

/**
 * Remove or disconnect a peer from `room`.
 * In `lan_rts`, a guest who leaves gives up and the others play on (his units stay); host loss freezes without migration.
 */
export function leaveRoom(room, peerId, opts) {
  const { now, explicit = false } = opts;
  const player = room.players.get(peerId);
  const preserveSeat = (
    !explicit &&
    !isLanRts(room) &&
    room.status === 'playing' &&
    room.config.playMode === 'competitive' &&
    player &&
    player.companyId != null
  );
  if (preserveSeat) {
    player.connected = false;
  } else {
    room.players.delete(peerId);
  }
  room.lastActivity = now;

  if (room.players.size === 0) {
    return { room, empty: true, messages: [] };
  }

  if (isLanRts(room) && room.status === 'playing') {
    if (room.hostId === peerId) {
      room.hostLost = true;
      return {
        room,
        empty: false,
        messages: [
          lobbyStateMsg(room),
          toAll({ type: SERVER_MSG.ERROR, code: 'HOST_LOST', message: 'Host disconnected — match frozen' }),
        ],
      };
    }
    const messages = [lobbyStateMsg(room)];
    if (!room.started) messages.push(...maybeStartLanMatch(room));
    else if (player && Object.hasOwn(room.seats, peerId)) messages.push(...resignSeats(room, [peerId]));
    return { room, empty: false, messages };
  }

  if (room.hostId === peerId) {
    let nextHost = null;
    for (const [pid, p] of room.players.entries()) {
      if (p.connected !== false) {
        nextHost = pid;
        break;
      }
    }
    if (nextHost) room.hostId = nextHost;
  }

  return { room, empty: false, messages: [lobbyStateMsg(room)] };
}

function handlePlayerUpdate(room, peerId, msg, now) {
  const p = room.players.get(peerId);
  if (!p) return [];
  if (typeof msg.name === 'string') p.name = sanitizeName(msg.name, p.name);
  if (typeof msg.colour === 'string') p.colour = sanitizeColour(msg.colour, 0);
  if (typeof msg.ready === 'boolean') p.ready = msg.ready;
  room.lastActivity = now;
  return [lobbyStateMsg(room)];
}

function handleRoomConfig(room, peerId, msg, now) {
  if (room.hostId !== peerId) {
    return [errMsg(peerId, 'NOT_HOST', 'Only the host can change room configuration')];
  }
  room.config = sanitizeConfig(msg.config || msg, room.config);
  room.lastActivity = now;
  return [lobbyStateMsg(room)];
}

function handleGameStartSnapshot(room, peerId, msg, now) {
  if (room.hostId !== peerId) {
    return [errMsg(peerId, 'NOT_HOST', 'Only the host can start the game')];
  }
  if (msg.snapshot === undefined || msg.snapshot === null) {
    return [errMsg(peerId, 'MISSING_SNAPSHOT', 'game_start_snapshot requires snapshot')];
  }

  const lan = isLanRts(room);
  let seats = null;
  if (lan) {
    const check = validateLanSeats(room, msg.seats);
    if (check.error) return [errMsg(peerId, 'INVALID_SEATS', check.error)];
    seats = check.seats;
  }

  room.status = 'playing';
  room.lastSnapshot = msg.snapshot;
  room.snapshotSeq = 0;
  room.snapshotTick = Number.isFinite(msg.tick) ? Math.max(0, Math.trunc(msg.tick)) : 0;
  room.authoritativeTick = room.snapshotTick;
  room.lastTickSyncAt = now;
  room.nextSeq = 0;
  room.cmdLog = [];
  room.lastActivity = now;

  if (msg.assignments && typeof msg.assignments === 'object') {
    for (const [pid, cid] of Object.entries(msg.assignments)) {
      const p = room.players.get(pid);
      if (p) p.companyId = cid ?? null;
    }
  }

  const payload = {
    type: SERVER_MSG.GAME_STARTED,
    code: room.code,
    config: { ...room.config },
    tick: room.snapshotTick,
    seq: 0,
    speed: room.speed,
    snapshot: room.lastSnapshot,
    assignments: getAssignments(room),
    players: serializePlayers(room),
  };

  if (lan) {
    room.epoch = (room.epoch || 0) + 1;
    room.seats = seats;
    room.readyByPeer = {};
    room.readyChecksums = {};
    room.readyFailed = false;
    room.started = false;
    room.hostLost = false;
    room.lastExecTick = room.snapshotTick;
    room.lastSealedTick = room.snapshotTick - 1;
    payload.epoch = room.epoch;
    payload.seats = { ...seats };
  }

  return [toAll(payload)];
}

function handleReady(room, peerId, msg, now) {
  if (!isLanRts(room) || room.status !== 'playing') {
    return [errMsg(peerId, 'INVALID_READY', 'ready is only valid during lan_rts start')];
  }
  if (!room.seats || !Object.prototype.hasOwnProperty.call(room.seats, peerId)) {
    return [errMsg(peerId, 'NO_SEAT', 'Peer does not hold a seat in this match')];
  }
  if (msg.epoch !== room.epoch) {
    return [errMsg(peerId, 'EPOCH_MISMATCH', 'Stale match epoch in ready message')];
  }
  if (!Number.isFinite(msg.checksum)) {
    return [errMsg(peerId, 'INVALID_CHECKSUM', 'ready requires a numeric start checksum')];
  }
  const checksum = msg.checksum >>> 0;
  const existingKeys = Object.keys(room.readyChecksums);
  if (existingKeys.length > 0) {
    const want = room.readyChecksums[existingKeys[0]];
    if (want !== checksum) {
      room.readyFailed = true;
      return [toAll({
        type: SERVER_MSG.ERROR,
        code: 'START_CHECKSUM_MISMATCH',
        message: 'Start checksum mismatch at tick ' + room.snapshotTick + ' (peer ' + peerId + ': ' + checksum + ' != ' + want + ')',
      })];
    }
  }
  room.readyByPeer[peerId] = true;
  room.readyChecksums[peerId] = checksum;
  room.lastActivity = now;
  return maybeStartLanMatch(room);
}

function handleSeal(room, peerId, msg, now) {
  if (!isLanRts(room) || room.status !== 'playing') return [];
  if (peerId !== room.hostId) {
    return [errMsg(peerId, 'NOT_HOST', 'Only the host can seal turns')];
  }
  if (!room.started || room.hostLost) return [];
  if (msg.epoch !== room.epoch) return [];
  const throughTick = Math.trunc(Number(msg.throughTick));
  if (!Number.isFinite(throughTick) || throughTick <= room.lastSealedTick) return [];
  room.lastSealedTick = throughTick;
  if (throughTick > room.lastExecTick) room.lastExecTick = throughTick;
  room.lastActivity = now;
  return [toAll({
    type: SERVER_MSG.TURN_SEALED,
    epoch: room.epoch,
    throughTick,
    seq: room.nextSeq,
  })];
}

/** The host found that the match cannot go on: tell the others why, they would wait for him forever. */
function handleMatchStop(room, peerId, msg) {
  if (!isLanRts(room) || room.hostId !== peerId || msg.epoch !== room.epoch) return [];
  return [toOthers(peerId, { type: SERVER_MSG.ERROR, code: 'MATCH_STOPPED', epoch: room.epoch, message: String(msg.reason || 'The host stopped the match.').slice(0, 200) })];
}

function handleCmdSubmit(room, peerId, msg, now) {
  if (room.status !== 'playing') {
    return [errMsg(peerId, 'GAME_NOT_STARTED', 'Game has not started yet')];
  }
  if (room.hostLost) {
    return [errMsg(peerId, 'HOST_LOST', 'Host disconnected — match frozen')];
  }
  const lan = isLanRts(room);
  if (lan && !room.started) {
    return [errMsg(peerId, 'MATCH_NOT_READY', 'Waiting for all seated players to report ready')];
  }
  const cmd = typeof msg.cmd === 'string' ? msg.cmd.trim() : '';
  if (!cmd) {
    return [errMsg(peerId, 'INVALID_CMD', 'Missing command name')];
  }
  if (!COMMAND_ALLOWLIST.has(cmd)) {
    return [errMsg(peerId, 'UNKNOWN_CMD', 'Disallowed or unknown command: ' + cmd)];
  }

  if (lan && JSON.stringify(msg.args ?? []).length > MAX_LAN_ARGS_CHARS) { // refused before it gets a number: a missing number stops the match
    return [errMsg(peerId, 'CMD_TOO_LARGE', 'This order is too large to send')];
  }

  const player = room.players.get(peerId);
  if (!player) return [];

  if (HOST_ONLY_COMMANDS.has(cmd) && peerId !== room.hostId) {
    return [errMsg(peerId, 'HOST_ONLY_CMD', 'Host-only command: ' + cmd)];
  }

  let factionId = null;
  let companyId = null;
  if (lan) {
    if (!room.seats || !Object.prototype.hasOwnProperty.call(room.seats, peerId)) {
      return [errMsg(peerId, 'NO_SEAT', 'Unseated peers cannot submit commands')];
    }
    // Always stamp factionId from the room's frozen seat map; never trust client input.
    factionId = room.seats[peerId];
    companyId = player.companyId ?? null;
  } else if (room.config.playMode === 'competitive') {
    const assigned = player.companyId ?? null;
    if (assigned === null && peerId !== room.hostId) {
      return [errMsg(peerId, 'SPECTATOR_CANNOT_ACT', 'Spectators cannot submit commands in competitive mode')];
    }
    if (msg.companyId !== undefined && msg.companyId !== assigned) {
      return [errMsg(peerId, 'UNAUTHORIZED_COMPANY', 'Cannot submit commands for another company')];
    }
    companyId = assigned;
  } else {
    if (msg.companyId !== undefined && msg.companyId !== null && msg.companyId !== (player.companyId ?? null)) {
      return [errMsg(peerId, 'UNAUTHORIZED_COMPANY', 'Cannot submit commands for another company')];
    }
    companyId = player.companyId ?? null;
  }

  const seq = ++room.nextSeq;
  let execTick;
  if (lan) {
    execTick = nextLanExecTick(room);
  } else {
    const speed = Number.isFinite(room.speed) ? Math.max(0, room.speed) : 1;
    const elapsedMs = Number.isFinite(room.lastTickSyncAt)
      ? Math.min(Math.max(0, now - room.lastTickSyncAt), MAX_TICK_EXTRAPOLATION_MS)
      : 0;
    const projectedElapsedTicks = speed > 0 ? Math.floor((elapsedMs / 1000) * BASE_TICKS_PER_SEC * speed) : 0;
    const projectedHostTick = room.authoritativeTick + projectedElapsedTicks;
    const effSpeed = speed || 1;
    const leadTicks = Math.max(4, Math.ceil(effSpeed * (effSpeed > 4 ? 20 : 16)));
    execTick = Math.max(projectedHostTick + leadTicks, 1);
  }

  const entry = {
    type: SERVER_MSG.CMD_EXEC,
    ...(lan ? { epoch: room.epoch, factionId } : {}),
    seq,
    execTick,
    peerId,
    companyId,
    cmd,
    args: Array.isArray(msg.args) ? msg.args : [],
  };
  appendCmdLog(room, entry);
  room.lastActivity = now;
  return [toAll(entry)];
}

function handleSpeedReq(room, peerId, msg, ctx) {
  const { now, speedCooldownMs = DEFAULT_SPEED_COOLDOWN_MS, lastSpeedReqAt = -Infinity } = ctx;
  if (room.config.hostOnlySpeed && room.hostId !== peerId) {
    return { messages: [errMsg(peerId, 'HOST_ONLY_SPEED', 'Only the host can change game speed in this room')] };
  }
  const spd = toNumber(msg.speed);
  if (!Number.isFinite(spd) || spd < 0 || spd > 16) {
    return { messages: [errMsg(peerId, 'INVALID_SPEED', 'Invalid speed value')] };
  }
  if (now - lastSpeedReqAt < speedCooldownMs) {
    return { messages: [errMsg(peerId, 'SPEED_COOLDOWN', 'Speed changes are rate-limited; try again shortly')] };
  }
  room.speed = spd;
  room.lastActivity = now;

  return {
    speedReqAt: now,
    messages: [toAll({ type: SERVER_MSG.SPEED_SET, speed: room.speed, byPeerId: peerId })],
  };
}

function handleTickSync(room, peerId, msg, now) {
  if (isLanRts(room) && msg.epoch !== room.epoch) return []; // still from the match before
  const isHost = peerId === room.hostId;
  const tick = Number.isFinite(msg.tick) ? Math.max(0, Math.trunc(msg.tick)) : room.authoritativeTick;
  if (isHost) {
    if (tick > room.authoritativeTick) room.authoritativeTick = tick;
    room.lastTickSyncAt = now;
    if (!isLanRts(room) && Number.isFinite(msg.speed) && msg.speed >= 0 && msg.speed <= 16) {
      room.speed = msg.speed;
    }
  }
  room.lastActivity = now;
  const payload = {
    type: SERVER_MSG.TICK_SYNC,
    tick,
    checksum: msg.checksum ?? null,
    seq: Number.isFinite(msg.seq) ? msg.seq : room.nextSeq,
    fromPeerId: peerId,
    isHost,
  };
  if (isLanRts(room)) payload.epoch = room.epoch;
  if (isHost) payload.speed = room.speed;
  return [toOthers(peerId, payload)];
}

function handleSnapshotReq(room, peerId, msg, ctx) {
  room.lastActivity = ctx.now;
  const forceFresh = !!(msg && msg.forceFresh) || needsFreshSnapshot(room);
  if (!forceFresh && room.lastSnapshot != null) {
    return [toPeer(peerId, snapshotPayload(room))];
  }
  const hostConnected = ctx.hostConnected ?? room.players.get(room.hostId)?.connected !== false;
  if (hostConnected) {
    return [toPeer(room.hostId, { type: SERVER_MSG.SNAPSHOT_REQ, targetPeerId: peerId })];
  }
  return [];
}

function handleSnapshotPush(room, peerId, msg, now) {
  if (room.hostId !== peerId) {
    return [errMsg(peerId, 'NOT_HOST', 'Only the host can push snapshots')];
  }
  if (msg.snapshot === undefined || msg.snapshot === null) {
    return [errMsg(peerId, 'MISSING_SNAPSHOT', 'snapshot_push requires snapshot')];
  }
  room.lastSnapshot = msg.snapshot;
  room.snapshotSeq = Number.isFinite(msg.seq) ? Math.trunc(msg.seq) : room.nextSeq;
  room.snapshotTick = Number.isFinite(msg.tick) ? Math.max(0, Math.trunc(msg.tick)) : room.authoritativeTick;
  if (room.snapshotTick > room.authoritativeTick) room.authoritativeTick = room.snapshotTick;
  room.lastTickSyncAt = now;
  room.lastActivity = now;

  const payload = snapshotPayload(room);
  if (msg.targetPeerId && room.players.has(msg.targetPeerId)) {
    return [toPeer(msg.targetPeerId, payload)];
  }
  return [toOthers(peerId, payload)];
}

function handleChatSend(room, peerId, msg, now) {
  const p = room.players.get(peerId);
  if (!p) return [];
  const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 500) : '';
  if (!text) return [];
  room.lastActivity = now;
  return [toAll({
    type: SERVER_MSG.CHAT_MSG,
    peerId: p.peerId,
    name: p.name,
    colour: p.colour,
    text,
    at: now,
  })];
}

function handleMapPing(room, peerId, msg, now) {
  const p = room.players.get(peerId);
  if (!p) return [];
  const x = toNumber(msg.x);
  const y = toNumber(msg.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return [errMsg(peerId, 'INVALID_MAP_PING', 'map_ping requires finite x and y coordinates')];
  }
  const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 120) : '';
  room.lastActivity = now;
  return [toAll({
    type: SERVER_MSG.MAP_PING,
    peerId: p.peerId,
    playerName: p.name,
    colour: p.colour,
    x,
    y,
    text,
  })];
}

/**
 * Process one decoded in-room client request against `room`.
 * @param {object} room
 * @param {string} peerId
 * @param {object} msg
 * @param {{ now: number, speedCooldownMs?: number, lastSpeedReqAt?: number, hostConnected?: boolean }} ctx
 */
export function handleRoomAction(room, peerId, msg, ctx) {
  const now = ctx.now;
  switch (msg.type) {
    case CLIENT_MSG.PLAYER_UPDATE:
      return { room, messages: handlePlayerUpdate(room, peerId, msg, now) };
    case CLIENT_MSG.ROOM_CONFIG:
      return { room, messages: handleRoomConfig(room, peerId, msg, now) };
    case CLIENT_MSG.GAME_START_SNAPSHOT:
      return { room, messages: handleGameStartSnapshot(room, peerId, msg, now) };
    case CLIENT_MSG.READY:
      return { room, messages: handleReady(room, peerId, msg, now) };
    case CLIENT_MSG.SEAL:
      return { room, messages: handleSeal(room, peerId, msg, now) };
    case CLIENT_MSG.MATCH_STOP:
      return { room, messages: handleMatchStop(room, peerId, msg) };
    case CLIENT_MSG.CMD_SUBMIT:
      return { room, messages: handleCmdSubmit(room, peerId, msg, now) };
    case CLIENT_MSG.SPEED_REQ: {
      const res = handleSpeedReq(room, peerId, msg, ctx);
      return { room, messages: res.messages, ...(res.speedReqAt !== undefined ? { speedReqAt: res.speedReqAt } : {}) };
    }
    case CLIENT_MSG.TICK_SYNC:
      return { room, messages: handleTickSync(room, peerId, msg, now) };
    case CLIENT_MSG.SNAPSHOT_REQ:
      return { room, messages: handleSnapshotReq(room, peerId, msg, ctx) };
    case CLIENT_MSG.SNAPSHOT_PUSH:
      return { room, messages: handleSnapshotPush(room, peerId, msg, now) };
    case CLIENT_MSG.CHAT_SEND:
      return { room, messages: handleChatSend(room, peerId, msg, now) };
    case CLIENT_MSG.MAP_PING:
      return { room, messages: handleMapPing(room, peerId, msg, now) };
    default:
      return { room, messages: [errMsg(peerId, 'UNKNOWN_TYPE', 'Unknown message type: ' + msg.type)] };
  }
}
