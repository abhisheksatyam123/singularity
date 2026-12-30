/**
 * WebRTC star room client implementing the exact same contract as `NetClient`,
 * plus a `pairing` handle for manual Invite/Reply exchange.
 *
 * Host runs `roomOrder.js` locally; its own requests take the same path as guests via loopback.
 * Guest identity is always bound to the DataChannel connection's `peerId`.
 * Large snapshots (`game_started`, `state_snapshot`) travel over the `bulk` channel; everything else over `control`.
 */
import {
  CLIENT_MSG,
  GAME_MODES,
  SERVER_MSG,
  createClientState,
  reduceServerMessage,
  resetClientRoomState,
  snapshotClientState,
} from './mpProtocol.js';
import {
  DEFAULT_SPEED_COOLDOWN_MS,
  createRoomState,
  handleRoomAction,
  joinRoom,
  leaveRoom,
} from './roomOrder.js';
import { CHANNEL_BULK, HOST_PEER_ID, createRtcGuest, createRtcHost } from './rtcStar.js';

const BULK_MSG_TYPES = new Set([SERVER_MSG.GAME_STARTED, SERVER_MSG.STATE_SNAPSHOT]);
const enc = new TextEncoder();
const dec = new TextDecoder();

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
    if (!set) return;
    for (const fn of Array.from(set)) {
      try { fn(payload); } catch {}
    }
  };
  return { on, off, emit, clear: () => listeners.clear() };
}

/**
 * Create a WebRTC room client (`role: 'host' | 'guest'`).
 * @param {{
 *   role: 'host' | 'guest',
 *   PeerConnection?: typeof RTCPeerConnection,
 *   iceServers?: RTCIceServer[],
 *   limits?: object,
 *   now?: () => number,
 *   speedCooldownMs?: number,
 *   roomCode?: string,
 *   hostId?: string,
 * }} opts
 */
export function createRtcRoomClient(opts) {
  const role = opts?.role === 'host' ? 'host' : opts?.role === 'guest' ? 'guest' : null;
  if (!role) throw new Error("createRtcRoomClient requires role: 'host' or 'guest'");
  const isHostRole = role === 'host';
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const speedCooldownMs = Number.isFinite(opts.speedCooldownMs) ? Math.max(0, opts.speedCooldownMs) : DEFAULT_SPEED_COOLDOWN_MS;
  const hostPeerId = opts.hostId || HOST_PEER_ID;
  const defaultRoomCode = String(opts.roomCode || 'LANRTC').trim().toUpperCase();

  const emitter = createEmitter();
  const state = createClientState();
  const transportOpts = {
    ...(opts.PeerConnection ? { PeerConnection: opts.PeerConnection } : {}),
    ...(opts.iceServers ? { iceServers: opts.iceServers } : {}),
    ...(opts.limits ? { limits: opts.limits } : {}),
    now,
  };

  let rtc = null;
  let room = null;
  let manualClose = false;
  let localPeerId = isHostRole ? hostPeerId : null;
  const lastSpeedReqAt = new Map();

  function receiveLocal(msg) {
    if (!msg || typeof msg !== 'object') return;
    const { seqGap } = reduceServerMessage(state, msg, now());
    if (seqGap) emitter.emit('seq_gap', seqGap);
    emitter.emit(msg.type, msg);
    emitter.emit('message', msg);
  }

  function sendToPeer(peerId, payload) {
    if (peerId === localPeerId) {
      receiveLocal(payload);
      return true;
    }
    if (!rtc) return false;
    if (BULK_MSG_TYPES.has(payload?.type)) {
      return rtc.sendBulk(peerId, enc.encode(JSON.stringify(payload)));
    }
    return rtc.send(peerId, payload);
  }

  function deliver(messages) {
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      if (m.to === 'all') {
        receiveLocal(m.payload);
        if (rtc) {
          if (BULK_MSG_TYPES.has(m.payload?.type)) {
            const bytes = enc.encode(JSON.stringify(m.payload));
            for (const p of rtc.peers()) {
              if (p.open) rtc.sendBulk(p.peerId, bytes);
            }
          } else {
            rtc.sendToAll(m.payload);
          }
        }
      } else if (m.to === 'others') {
        if (m.exclude !== localPeerId) receiveLocal(m.payload);
        if (rtc) {
          if (BULK_MSG_TYPES.has(m.payload?.type)) {
            const bytes = enc.encode(JSON.stringify(m.payload));
            for (const p of rtc.peers()) {
              if (p.open && p.peerId !== m.exclude) rtc.sendBulk(p.peerId, bytes);
            }
          } else {
            rtc.sendToAll(m.payload, { exclude: m.exclude });
          }
        }
      } else {
        sendToPeer(m.to, m.payload);
      }
    }
  }

  function processHostRequest(peerId, msg) {
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return false;
    if (msg.type === CLIENT_MSG.PING) {
      sendToPeer(peerId, { type: SERVER_MSG.PONG, t: msg.t ?? null, serverTime: now() });
      return true;
    }
    if (msg.type === CLIENT_MSG.ROOM_CREATE) {
      if (peerId !== hostPeerId) {
        sendToPeer(peerId, { type: SERVER_MSG.ERROR, code: 'NOT_HOST', message: 'Only the host can create the room' });
        return false;
      }
      const created = createRoomState({
        code: String(msg.code || defaultRoomCode).trim().toUpperCase(),
        hostId: hostPeerId,
        name: msg.name,
        colour: msg.colour,
        config: msg.config || { gameMode: GAME_MODES.LAN_RTS },
        reconnectToken: null,
        now: now(),
      });
      room = created.room;
      deliver(created.messages);
      return true;
    }
    if (msg.type === CLIENT_MSG.ROOM_JOIN) {
      if (!room) {
        sendToPeer(peerId, { type: SERVER_MSG.ERROR, code: 'ROOM_NOT_FOUND', message: 'Host has not created a room yet' });
        return false;
      }
      const res = joinRoom(room, {
        peerId,
        name: msg.name,
        colour: msg.colour,
        reconnectToken: msg.reconnectToken,
        newToken: null,
        now: now(),
        hostConnected: state.connected,
      });
      deliver(res.messages);
      return res.ok;
    }
    if (msg.type === CLIENT_MSG.ROOM_LEAVE) {
      if (!room) return false;
      const res = leaveRoom(room, peerId, { explicit: true, now: now() });
      if (res.empty) room = null;
      else deliver(res.messages);
      if (peerId === hostPeerId) {
        resetClientRoomState(state);
        emitter.emit('status', snapshotClientState(state));
      } else {
        rtc?.closePeer(peerId, 'left');
      }
      return true;
    }
    if (!room) {
      sendToPeer(peerId, { type: SERVER_MSG.ERROR, code: 'NOT_IN_ROOM', message: 'Join or create a room first' });
      return false;
    }
    const res = handleRoomAction(room, peerId, msg, {
      now: now(),
      speedCooldownMs,
      lastSpeedReqAt: lastSpeedReqAt.get(peerId) ?? -Infinity,
      hostConnected: state.connected,
    });
    if (res.speedReqAt !== undefined) lastSpeedReqAt.set(peerId, res.speedReqAt);
    deliver(res.messages);
    return true;
  }

  function sendRequest(msg) {
    if (!state.connected) return false;
    if (isHostRole) return processHostRequest(hostPeerId, msg);
    if (!rtc) return false;
    return rtc.send(HOST_PEER_ID, msg);
  }

  function ensureRtc() {
    if (rtc) return rtc;
    rtc = isHostRole ? createRtcHost(transportOpts) : createRtcGuest(transportOpts);

    rtc.on('open', (ev) => {
      if (isHostRole) {
        // Send welcome to the newly connected guest; room entry happens on its room_join request.
        rtc.send(ev.peerId, { type: SERVER_MSG.WELCOME, peerId: ev.peerId, serverTime: now() });
      }
    });

    rtc.on('message', (ev) => {
      let msg = ev.data;
      if (ev.channel === CHANNEL_BULK) {
        try { msg = JSON.parse(dec.decode(ev.data)); } catch { return; }
      }
      if (!msg || typeof msg !== 'object') return;
      if (isHostRole) {
        // Identity is strictly bound to `ev.peerId` from the DataChannel connection.
        processHostRequest(ev.peerId, msg);
      } else {
        if (msg.type === SERVER_MSG.WELCOME) {
          localPeerId = msg.peerId;
          state.peerId = msg.peerId;
        }
        receiveLocal(msg);
      }
    });

    rtc.on('close', (ev) => {
      if (isHostRole) {
        lastSpeedReqAt.delete(ev.peerId);
        if (room && room.players.has(ev.peerId)) {
          const res = leaveRoom(room, ev.peerId, { explicit: false, now: now() });
          if (res.empty) room = null;
          else deliver(res.messages);
        }
      } else {
        state.connected = false;
        state.status = 'disconnected';
        emitter.emit('close', { code: 1006, reason: ev?.reason || 'Host disconnected', manual: manualClose });
        emitter.emit('status', snapshotClientState(state));
      }
    });

    rtc.on('error', (ev) => {
      if (ev?.code === 'invite_expired') return;
      emitter.emit('socket_error', ev);
    });

    return rtc;
  }

  function connect() {
    manualClose = false;
    ensureRtc();
    state.connected = true;
    state.status = 'connected';
    if (isHostRole) {
      localPeerId = hostPeerId;
      state.peerId = hostPeerId;
      const welcome = { type: SERVER_MSG.WELCOME, peerId: hostPeerId, serverTime: now() };
      receiveLocal(welcome);
      emitter.emit('open', snapshotClientState(state));
      emitter.emit('status', snapshotClientState(state));
      return Promise.resolve(welcome);
    }
    return new Promise((resolve) => {
      const unsub = emitter.on(SERVER_MSG.WELCOME, (welcome) => {
        unsub();
        emitter.emit('open', snapshotClientState(state));
        emitter.emit('status', snapshotClientState(state));
        resolve(welcome);
      });
    });
  }

  function disconnect() {
    manualClose = true;
    const wasConnected = state.connected;
    if (isHostRole && room) {
      const res = leaveRoom(room, hostPeerId, { explicit: true, now: now() });
      if (!res.empty) deliver(res.messages);
      room = null;
    }
    if (rtc) {
      try { rtc.closeAll('disconnect'); } catch {}
      rtc = null;
    }
    lastSpeedReqAt.clear();
    state.connected = false;
    state.status = 'disconnected';
    resetClientRoomState(state);
    if (wasConnected) emitter.emit('close', { code: 1000, reason: 'Client disconnect', manual: true });
    emitter.emit('status', snapshotClientState(state));
  }

  const pairing = isHostRole
    ? {
      createInvite: (invOpts) => ensureRtc().createInvite(invOpts).then(({ inviteId, code, expiresAt }) => ({ inviteId, code, expiresAt })),
      acceptReply: (code, inviteId) => ensureRtc().acceptReply(code, inviteId),
      cancelInvite: (inviteId) => ensureRtc().cancelInvite(inviteId),
      listInvites: () => ensureRtc().listInvites(),
    }
    : {
      acceptInvite: (code) => ensureRtc().acceptInvite(code).then(({ replyCode, inviteId, expiresAt }) => ({ replyCode, inviteId, expiresAt })),
    };

  return {
    role,
    pairing,
    on: emitter.on,
    off: emitter.off,
    getState: () => snapshotClientState(state),
    connect,
    disconnect,
    createRoom(roomOpts = {}) {
      return sendRequest({
        type: CLIENT_MSG.ROOM_CREATE,
        code: roomOpts.code || defaultRoomCode,
        name: roomOpts.name,
        colour: roomOpts.colour,
        config: roomOpts.config || roomOpts,
      });
    },
    joinRoom(roomKey, joinOpts = {}) {
      return sendRequest({
        type: CLIENT_MSG.ROOM_JOIN,
        code: String(roomKey || defaultRoomCode).trim().toUpperCase(),
        name: joinOpts.name || 'Player',
        colour: joinOpts.colour ?? null,
      });
    },
    /** Leaving ends the connection too: a pairing cannot be used twice. */
    leaveRoom() {
      const ok = sendRequest({ type: CLIENT_MSG.ROOM_LEAVE });
      disconnect();
      return ok;
    },
    updatePlayer: (patch = {}) => sendRequest({ type: CLIENT_MSG.PLAYER_UPDATE, ...patch }),
    updateConfig: (patch = {}) => sendRequest({ type: CLIENT_MSG.ROOM_CONFIG, config: patch }),
    startGame(snapshot, assignments = {}, tickOrOpts = 0) {
      const isObj = tickOrOpts && typeof tickOrOpts === 'object';
      const msg = {
        type: CLIENT_MSG.GAME_START_SNAPSHOT,
        snapshot,
        assignments,
        tick: isObj ? (tickOrOpts.tick ?? 0) : tickOrOpts,
      };
      if (isObj && tickOrOpts.seats) msg.seats = tickOrOpts.seats;
      return sendRequest(msg);
    },
    sendReady(payload = {}) {
      return sendRequest({
        type: CLIENT_MSG.READY,
        epoch: payload.epoch ?? state.epoch,
        tick: payload.tick ?? 0,
        checksum: payload.checksum ?? 0,
      });
    },
    sendSeal(payload = {}) {
      if (!isHostRole) return false;
      return sendRequest({
        type: CLIENT_MSG.SEAL,
        epoch: payload.epoch ?? state.epoch,
        throughTick: payload.throughTick,
        seq: payload.seq ?? state.lastSeq,
      });
    },
    submitCommand(cmd, args = [], companyId = undefined) {
      const payload = { type: CLIENT_MSG.CMD_SUBMIT, cmd, args: Array.isArray(args) ? args : [] };
      if (companyId !== undefined) payload.companyId = companyId;
      return sendRequest(payload);
    },
    requestSpeed: (speed) => sendRequest({ type: CLIENT_MSG.SPEED_REQ, speed }),
    sendTickSync(payload = {}) {
      const msg = {
        type: CLIENT_MSG.TICK_SYNC,
        tick: payload.tick,
        checksum: payload.checksum ?? null,
        seq: payload.seq ?? state.lastSeq,
      };
      if (Number.isFinite(payload.speed)) msg.speed = payload.speed;
      return sendRequest(msg);
    },
    requestSnapshot: (snapOpts = {}) => sendRequest({ type: CLIENT_MSG.SNAPSHOT_REQ, forceFresh: !!snapOpts.forceFresh }),
    pushSnapshot: (targetPeerId, snapshot, seq, tick) => sendRequest({
      type: CLIENT_MSG.SNAPSHOT_PUSH,
      targetPeerId: targetPeerId || null,
      snapshot,
      seq,
      tick,
    }),
    sendChat: (text) => sendRequest({ type: CLIENT_MSG.CHAT_SEND, text: String(text || '') }),
    sendMapPing: (x, y, text = '') => sendRequest({
      type: CLIENT_MSG.MAP_PING,
      x: Number(x),
      y: Number(y),
      text: typeof text === 'string' ? text : String(text ?? ''),
    }),
  };
}
