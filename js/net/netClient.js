/**
 * Browser WebSocket room client implementing the shared room-client contract.
 */
import {
  CLIENT_MSG,
  SERVER_MSG,
  buildWsUrl,
  createClientState,
  normalizeRoomCode,
  reduceServerMessage,
  resetClientRoomState,
  snapshotClientState,
} from './mpProtocol.js';

const PING_INTERVAL_MS = 5_000;
const MAX_RECONNECT_ATTEMPTS = 5;
const BASE_RECONNECT_MS = 1_000;
const MAX_RECONNECT_MS = 10_000;

export class NetClient {
  /**
   * @param {{ WebSocketImpl?: any, pingIntervalMs?: number, maxReconnectAttempts?: number, now?: () => number }} [opts]
   */
  constructor(opts = {}) {
    this._WebSocketImpl = opts.WebSocketImpl || (typeof globalThis !== 'undefined' ? globalThis.WebSocket : null);
    this._pingIntervalMs = Number.isFinite(opts.pingIntervalMs) ? opts.pingIntervalMs : PING_INTERVAL_MS;
    this._maxReconnectAttempts = Number.isFinite(opts.maxReconnectAttempts) ? opts.maxReconnectAttempts : MAX_RECONNECT_ATTEMPTS;
    this._now = typeof opts.now === 'function' ? opts.now : () => Date.now();

    this._ws = null;
    this._wsUrl = null;
    this._manualClose = false;
    this._reconnectAttempts = 0;
    this._reconnectTimer = null;
    this._pingTimer = null;
    this._reconnectToken = null;
    this._reconnectTokenRoom = null;
    this._lastPlayerProfile = { name: 'Player', colour: null };
    /** @type {Map<string, Set<Function>>} */
    this._listeners = new Map();
    this._state = createClientState();
  }

  on(event, fn) {
    if (!this._listeners.has(event)) this._listeners.set(event, new Set());
    this._listeners.get(event).add(fn);
    return () => this.off(event, fn);
  }

  off(event, fn) {
    this._listeners.get(event)?.delete(fn);
  }

  _emit(event, payload) {
    const set = this._listeners.get(event);
    if (!set) return;
    for (const fn of Array.from(set)) {
      try { fn(payload); } catch {}
    }
  }

  /** Public room client state copy (private reconnect token excluded). */
  getState() {
    return snapshotClientState(this._state);
  }

  /** Connect to the WebSocket server and resolve with `{ peerId, serverTime }`. */
  connect(wsUrl) {
    const url = wsUrl || this._wsUrl || buildWsUrl();
    this._wsUrl = url;
    this._manualClose = false;
    this._clearTimers();

    if (this._ws) {
      try { this._ws.close(); } catch {}
      this._ws = null;
    }

    const WS = this._WebSocketImpl;
    if (typeof WS !== 'function') {
      return Promise.reject(new Error('WebSocket implementation is not available'));
    }

    this._state.status = this._reconnectAttempts > 0 ? 'reconnecting' : 'connecting';
    this._emit('status', this.getState());

    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WS(url);
      this._ws = ws;

      const onOpen = () => {
        this._state.connected = true;
        this._state.status = 'connected';
        this._reconnectAttempts = 0;
        this._startPingTimer();
        this._emit('open', this.getState());
        this._emit('status', this.getState());
      };

      const onMessage = (ev) => {
        const raw = typeof ev === 'string' ? ev : ev && ev.data;
        let msg;
        try { msg = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return; }
        if (!msg || typeof msg !== 'object') return;
        this._handleServerMessage(msg);
        if (!settled && msg.type === SERVER_MSG.WELCOME) {
          settled = true;
          resolve(msg);
        }
      };

      const onError = (err) => {
        this._emit('socket_error', err);
        if (!settled) {
          settled = true;
          reject(err instanceof Error ? err : new Error('WebSocket connection error'));
        }
      };

      const onClose = (ev) => {
        const wasConnected = this._state.connected;
        this._state.connected = false;
        this._stopPingTimer();
        if (this._ws === ws) this._ws = null;

        if (!settled) {
          settled = true;
          reject(new Error('WebSocket closed before welcome'));
        }

        if (this._manualClose) {
          this._state.status = 'disconnected';
          this._emit('close', { code: ev?.code ?? 1000, reason: ev?.reason ?? '', manual: true });
          this._emit('status', this.getState());
          return;
        }

        this._emit('close', { code: ev?.code ?? 1006, reason: ev?.reason ?? '', manual: false });
        if (wasConnected || this._state.roomCode) {
          this._scheduleReconnect();
        } else {
          this._state.status = 'disconnected';
          this._emit('status', this.getState());
        }
      };

      if (typeof ws.addEventListener === 'function') {
        ws.addEventListener('open', onOpen);
        ws.addEventListener('message', onMessage);
        ws.addEventListener('error', onError);
        ws.addEventListener('close', onClose);
      } else {
        ws.onopen = onOpen;
        ws.onmessage = onMessage;
        ws.onerror = onError;
        ws.onclose = onClose;
      }
    });
  }

  /** Cleanly close the WebSocket connection and stop reconnect attempts. */
  disconnect() {
    this._manualClose = true;
    this._clearTimers();
    if (this._ws) {
      try { this._ws.close(1000, 'Client disconnect'); } catch {}
      this._ws = null;
    }
    this._state.connected = false;
    this._state.status = 'disconnected';
    resetClientRoomState(this._state);
    this._reconnectToken = null;
    this._reconnectTokenRoom = null;
    this._emit('status', this.getState());
  }

  _send(payload) {
    if (!this._ws || this._ws.readyState !== 1) return false;
    try {
      this._ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  createRoom(opts = {}) {
    if (opts.name) this._lastPlayerProfile.name = opts.name;
    if (opts.colour) this._lastPlayerProfile.colour = opts.colour;
    return this._send({
      type: CLIENT_MSG.ROOM_CREATE,
      name: opts.name,
      colour: opts.colour,
      config: opts.config || opts,
    });
  }

  joinRoom(code, opts = {}) {
    const norm = normalizeRoomCode(code) || String(code || '').trim().toUpperCase();
    if (opts.name) this._lastPlayerProfile.name = opts.name;
    if (opts.colour) this._lastPlayerProfile.colour = opts.colour;
    const token = typeof opts.reconnectToken === 'string' && opts.reconnectToken
      ? opts.reconnectToken
      : (this._reconnectToken && this._reconnectTokenRoom === norm ? this._reconnectToken : undefined);
    const payload = {
      type: CLIENT_MSG.ROOM_JOIN,
      code: norm,
      name: opts.name || this._lastPlayerProfile.name,
      colour: opts.colour || this._lastPlayerProfile.colour,
    };
    if (token) payload.reconnectToken = token;
    return this._send(payload);
  }

  leaveRoom() {
    const ok = this._send({ type: CLIENT_MSG.ROOM_LEAVE });
    resetClientRoomState(this._state);
    this._reconnectToken = null;
    this._reconnectTokenRoom = null;
    this._emit('status', this.getState());
    return ok;
  }

  updatePlayer(patch = {}) {
    if (patch.name) this._lastPlayerProfile.name = patch.name;
    if (patch.colour) this._lastPlayerProfile.colour = patch.colour;
    return this._send({ type: CLIENT_MSG.PLAYER_UPDATE, ...patch });
  }

  updateConfig(patch = {}) {
    return this._send({ type: CLIENT_MSG.ROOM_CONFIG, config: patch });
  }

  startGame(snapshot, assignments = {}, tickOrOpts = 0) {
    const isObj = tickOrOpts && typeof tickOrOpts === 'object';
    const tick = isObj ? (tickOrOpts.tick ?? 0) : tickOrOpts;
    const msg = { type: CLIENT_MSG.GAME_START_SNAPSHOT, snapshot, assignments, tick };
    if (isObj && tickOrOpts.seats) msg.seats = tickOrOpts.seats;
    return this._send(msg);
  }

  sendReady(payload = {}) {
    return this._send({
      type: CLIENT_MSG.READY,
      epoch: payload.epoch ?? this._state.epoch,
      tick: payload.tick ?? 0,
      checksum: payload.checksum ?? 0,
    });
  }

  sendSeal(payload = {}) {
    return this._send({
      type: CLIENT_MSG.SEAL,
      epoch: payload.epoch ?? this._state.epoch,
      throughTick: payload.throughTick,
      seq: payload.seq ?? this._state.lastSeq,
    });
  }

  sendMatchStop({ epoch, reason }) {
    return this._send({ type: CLIENT_MSG.MATCH_STOP, epoch, reason });
  }

  submitCommand(cmd, args = [], companyId = undefined) {
    const payload = { type: CLIENT_MSG.CMD_SUBMIT, cmd, args: Array.isArray(args) ? args : [] };
    if (companyId !== undefined) payload.companyId = companyId;
    return this._send(payload);
  }

  requestSpeed(speed) {
    return this._send({ type: CLIENT_MSG.SPEED_REQ, speed });
  }

  sendTickSync(payload = {}) {
    const msg = {
      type: CLIENT_MSG.TICK_SYNC,
      tick: payload.tick,
      checksum: payload.checksum ?? null,
      seq: payload.seq ?? this._state.lastSeq,
    };
    if (Number.isFinite(payload.speed)) msg.speed = payload.speed;
    if (Number.isFinite(payload.epoch)) msg.epoch = payload.epoch;
    return this._send(msg);
  }

  requestSnapshot(opts = {}) {
    return this._send({ type: CLIENT_MSG.SNAPSHOT_REQ, forceFresh: !!opts.forceFresh });
  }

  pushSnapshot(targetPeerId, snapshot, seq, tick) {
    return this._send({
      type: CLIENT_MSG.SNAPSHOT_PUSH,
      targetPeerId: targetPeerId || null,
      snapshot,
      seq,
      tick,
    });
  }

  sendChat(text) {
    return this._send({ type: CLIENT_MSG.CHAT_SEND, text: String(text || '') });
  }

  sendMapPing(x, y, text = '') {
    return this._send({
      type: CLIENT_MSG.MAP_PING,
      x: Number(x),
      y: Number(y),
      text: typeof text === 'string' ? text : String(text ?? ''),
    });
  }

  _handleServerMessage(msg) {
    if (msg.type === SERVER_MSG.ROOM_JOINED && typeof msg.reconnectToken === 'string' && msg.reconnectToken) {
      this._reconnectToken = msg.reconnectToken;
      this._reconnectTokenRoom = msg.code;
    }
    const { seqGap } = reduceServerMessage(this._state, msg, this._now());
    if (seqGap) this._emit('seq_gap', seqGap);
    this._emit(msg.type, msg);
    this._emit('message', msg);
  }

  _startPingTimer() {
    this._stopPingTimer();
    if (this._pingIntervalMs <= 0) return;
    this._pingTimer = setInterval(() => {
      this._send({ type: CLIENT_MSG.PING, t: this._now() });
    }, this._pingIntervalMs);
    if (typeof this._pingTimer.unref === 'function') this._pingTimer.unref();
  }

  _stopPingTimer() {
    if (this._pingTimer) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
  }

  _clearTimers() {
    this._stopPingTimer();
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
  }

  _scheduleReconnect() {
    if (this._manualClose || !this._wsUrl) return;
    if (this._reconnectAttempts >= this._maxReconnectAttempts) {
      this._state.status = 'disconnected';
      this._emit('reconnect_failed', this.getState());
      this._emit('status', this.getState());
      return;
    }
    const attempt = ++this._reconnectAttempts;
    const delay = Math.min(MAX_RECONNECT_MS, BASE_RECONNECT_MS * (2 ** (attempt - 1)));
    this._state.status = 'reconnecting';
    this._emit('reconnecting', { attempt, delayMs: delay });
    this._emit('status', this.getState());

    const prevRoomCode = this._state.roomCode;
    this._reconnectTimer = setTimeout(async () => {
      this._reconnectTimer = null;
      if (this._manualClose) return;
      try {
        await this.connect(this._wsUrl);
        if (prevRoomCode) {
          this.joinRoom(prevRoomCode, this._lastPlayerProfile);
        }
        this._emit('reconnected', this.getState());
      } catch {
        this._scheduleReconnect();
      }
    }, delay);
    if (typeof this._reconnectTimer.unref === 'function') this._reconnectTimer.unref();
  }
}
