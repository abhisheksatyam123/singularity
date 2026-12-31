/**
 * Headless Multiplayer Session & Lockstep State Machine.
 * Pure simulation/network coordinator: zero DOM imports.
 *
 * - `installMultiplayerInterceptor(app)` wraps serializable mutating methods on `app.game`
 *   so committed local calls validate via dry-run (when supported) and submit over the network.
 * - `createMultiplayerSession(app, opts)` manages the NetClient lifecycle, deterministic
 *   command queue (`pendingCmds`, `onBeforeStep`), `checksumRing` drift & late-command
 *   (`execTick < localTick`) / `seq_gap` desync detection + resync requests, host tick pacing
 *   (`getMaxTick`), 250ms host `tick_sync` broadcast, snapshot push/load, and chat/activity log.
 */
import { NetClient } from './netClient.js';
import { buildWsUrl, SERVER_MSG } from './mpProtocol.js';
import { createTurnGate, TURN_LEAD_TICKS } from './turnGate.js';
import { authorizeLanCommand } from '../simulation/core/lanOwnership.js';
import { parseState, serializeState } from '../simulation/core/save/save.js';
import { flushMultiCoreWorkers } from '../simulation/core/tick.js';
import { saveHeld } from '../simulation/core/save/saveHold.js';
import { DEFAULT_PLAYER_COLOUR } from '../simulation/company/companyColour.js';
import {
  COMMAND_ALLOWLIST,
  COMMAND_OPTS_INDEX,
  DRY_RUN_SUPPORTED_COMMANDS,
  withCompanyContext,
} from '../simulation/core/commandBus.js';
import { TECH_BY_ID } from '../config/progression/techTree.js';

const TICK_SYNC_MS = 250;
const RESYNC_COOLDOWN_MS = 5000;
const MAX_CHAT_LOG = 200;
const GUEST_MAX_LAG_TICKS = 160;
const MAX_CHECKSUM_RING = 64;
/** LAN match: every browser reports its tick and checksum this often (1 s at normal speed). */
const LAN_CHECK_TICKS = 40;

/** Serializable mutating methods on `Game` intercepted during active multiplayer sessions (derived from COMMAND_ALLOWLIST). */
export const MP_INTERCEPT_COMMANDS = Object.freeze(Array.from(COMMAND_ALLOWLIST));

/** Default WebSocket URL (respects `?ws=` query override, else same-origin `/ws`). */
export function defaultWsUrl() {
  if (typeof location !== 'undefined') {
    const override = new URLSearchParams(location.search).get('ws');
    if (override) return override;
  }
  return typeof buildWsUrl === 'function' ? buildWsUrl() : 'ws://localhost:5173/ws';
}

/** Check whether a value is a plain object (suitable as an `opts` bag). */
function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
}

/** Safely clone command arguments into JSON-serializable values. */
function cloneArgs(args) {
  try {
    return JSON.parse(JSON.stringify(args));
  } catch {
    return args.slice();
  }
}

/** Check if any argument carries `dryRun: true`. */
function isDryRunCall(args) {
  if (!args.length) return false;
  const last = args[args.length - 1];
  return !!(last && typeof last === 'object' && last.dryRun === true);
}

/** Build a dry-run argument list using COMMAND_OPTS_INDEX[name] with dryRun and optional owner injection. */
function buildDryRunArgs(name, fn, args, localId) {
  const out = args.slice();
  const ownerPatch = localId != null ? { owner: localId } : {};
  const optsIdx = COMMAND_OPTS_INDEX[name];
  if (typeof optsIdx === 'number' && optsIdx >= 0) {
    while (out.length <= optsIdx) out.push(undefined);
    const existing = out[optsIdx];
    out[optsIdx] = { ...(isPlainObject(existing) ? existing : {}), dryRun: true, ...ownerPatch };
    return out;
  }
  const lastIdx = out.length - 1;
  if (lastIdx >= 0 && isPlainObject(out[lastIdx])) {
    out[lastIdx] = { ...out[lastIdx], dryRun: true, ...ownerPatch };
    return out;
  }
  const arity = typeof fn.length === 'number' && fn.length > 0 ? fn.length : out.length + 1;
  const fallbackIdx = Math.max(out.length, arity - 1);
  while (out.length < fallbackIdx) out.push(undefined);
  out[fallbackIdx] = { dryRun: true, ...ownerPatch };
  return out;
}

/**
 * Wrap serializable mutating methods on `app.game` so committed calls during an active
 * multiplayer session validate locally via dry-run and submit through `netClient`.
 * @param {any} app
 */
export function installMultiplayerInterceptor(app) {
  const game = app && app.game;
  if (!game) return;
  if (!game.__mpOriginals) game.__mpOriginals = Object.create(null);

  for (const name of MP_INTERCEPT_COMMANDS) {
    const fn = game[name];
    if (typeof fn !== 'function' || fn.__mpWrapped) continue;
    game.__mpOriginals[name] = fn;

    const wrapped = function (...args) {
      const mp = app.mp;
      // Outside an active multiplayer game, or while applying authoritative remote commands,
      // or during dry-run previews: execute directly against local game state.
      const local = !mp || !mp.isActiveGame() || mp._applyingRemote;
      if (local || isDryRunCall(args)) {
        // A preview in a LAN match counts for the player's own faction, not for faction 1.
        if (!local && this.state?.civLan && name === 'civBuild') args[3] = { ...args[3], factionId: app.localFactionId };
        return fn.apply(this, args);
      }
      if (this.state?.civLan) {
        const stopped = mp.getStopReason();
        if (stopped) return { ok: false, reason: stopped, error: stopped };
        if (!mp.getState().started) return { ok: false, reason: 'not_started', error: 'The match starts when all players are ready.' };
        // The same check runs again on every browser when the order is due.
        const own = authorizeLanCommand(this.state, name, args, app.localFactionId);
        if (!own.ok) return own;
        args = own.args;
      }

      // Local dry-run validation for instant error feedback before submitting to server.
      let dryCost = 0;
      if (DRY_RUN_SUPPORTED_COMMANDS.has(name)) {
        const st = this.state;
        const localId = app.localCompanyId ?? null;
        let dryRes = null;
        try {
          const dryArgs = buildDryRunArgs(name, fn, args, localId);
          dryRes = st
            ? withCompanyContext(st, localId, () => fn.apply(this, dryArgs))
            : fn.apply(this, dryArgs);
        } catch (err) {
          dryRes = { ok: false, error: err && err.message ? err.message : String(err) };
        }
        if (dryRes && dryRes.ok === false) return dryRes;
        if (dryRes && typeof dryRes.cost === 'number') dryCost = dryRes.cost;
      }

      const submitted = cloneArgs(args);
      // Selection is local UI state; peers must receive the sender's exact targets.
      if (name === 'civSetStance' || name === 'civSetFormation') {
        const first = submitted[0];
        if (first == null) submitted[0] = [...(this.state?.civSelectedUnitIds ?? [])];
        else if (isPlainObject(first) && first.unitIds == null) {
          submitted[0] = { ...first, unitIds: [...(this.state?.civSelectedUnitIds ?? [])] };
        }
      }
      mp.submitCommand(name, submitted, app.localCompanyId ?? null);
      return { ok: true, pending: true, cost: dryCost };
    };

    wrapped.__mpWrapped = true;
    wrapped.__mpOriginal = fn;
    game[name] = wrapped;
  }
}

/** Default fallback money formatter for headless contexts. */
function defaultFormatMoney(n) {
  return `$${Math.round(Number(n) || 0).toLocaleString('en-US')}`;
}

/**
 * Create the headless Multiplayer Session Controller for `app`.
 * @param {any} app
 * @param {{ netClient?: NetClient, now?: () => number, playSfx?: (name: string) => void, formatMoney?: (n: number) => string }} [opts]
 */
export function createMultiplayerSession(app, opts = {}) {
  const netClient = opts.netClient || new NetClient();
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const playSfx = typeof opts.playSfx === 'function' ? opts.playSfx : () => {};
  const fmtMoney = typeof opts.formatMoney === 'function' ? opts.formatMoney : defaultFormatMoney;

  /** @type {Map<number, Array<{seq:number, cmd:string, args:any[], companyId:number|null, peerId?:string}>>} */
  const pendingCmds = new Map();
  /** @type {Array<{id:number, kind:'chat'|'system'|'map_ping', sender?:string, colour?:string, text:string, x?:number, y?:number, ts:number}>} */
  const chatLog = [];
  /** @type {Set<()=>void>} */
  const listeners = new Set();

  let chatSeq = 1;
  let unreadChat = 0;
  let inGame = false;
  let hostTick = null;
  let lastSeq = 0;
  /** Set during a LAN match (gameMode 'lan_rts'). @type {ReturnType<typeof createTurnGate>|null} */
  let turns = null;
  /** Runs the LAN match in a worker, when there is one. @type {any} */
  let lanSim = null;
  let stopReason = '';
  let matchLoads = 0; // counts matches begun or ended, see endLanMatch
  /** LAN match: last reported tick of every other player, and checksums waiting for their counterpart. */
  const peerTicks = new Map();
  const lanChecks = new Map();
  let resyncPending = false;
  let lastResyncAt = -Infinity;
  let lateCommandCount = 0;
  let tickSyncTimer = null;
  let lastError = '';
  let connecting = false;
  let connectPromise = null;
  let unsubVictory = null;
  let lastVictoryKey = null;
  let victoryBannerDismissed = false;

  const toast = (msg, kind) => {
    if (app && typeof app.toast === 'function') app.toast(msg, kind);
  };

  const unbindVictoryListener = () => {
    if (typeof unsubVictory === 'function') {
      try { unsubVictory(); } catch { /* ignore */ }
      unsubVictory = null;
    }
  };

  const handleMpVictory = (winner) => {
    if (!winner) return;
    const key = `${winner.companyId ?? 'host'}:${winner.tick ?? ''}:${winner.mode ?? ''}`;
    if (key === lastVictoryKey) return;
    lastVictoryKey = key;
    const wName = winner.name || 'Player';
    const reason = winner.reason ? ` — ${winner.reason}` : '';
    playSfx('click');
    pushSystem(`🏆 ${wName} won the match!${reason}`);
    toast(`🏆 ${wName} wins!${reason}`, 'good');
    if (!victoryBannerDismissed) app.mpHud?.showVictoryBanner?.(winner);
    app.open?.('mpScoreboard');
    notify();
  };

  const bindVictoryListener = () => {
    unbindVictoryListener();
    if (app.game && typeof app.game.on === 'function') {
      unsubVictory = app.game.on('mpVictory', handleMpVictory);
    }
  };

  const notify = () => {
    for (const fn of listeners) {
      try { fn(); } catch { /* ignore subscriber errors */ }
    }
    if (app.mpHud && typeof app.mpHud.update === 'function') app.mpHud.update();
  };

  const pushChat = (entry) => {
    chatLog.push({ id: chatSeq++, ts: now(), ...entry });
    if (chatLog.length > MAX_CHAT_LOG) chatLog.splice(0, chatLog.length - MAX_CHAT_LOG);
    const chatOpen = !!(app.wm && app.wm.windows && app.wm.windows.has('mpChat'));
    if (!chatOpen && (entry.kind === 'chat' || entry.kind === 'map_ping')) unreadChat++;
    notify();
  };

  const pushSystem = (text) => pushChat({ kind: 'system', text });

  const getNetState = () => {
    try {
      return (typeof netClient.getState === 'function' ? netClient.getState() : null) || {};
    } catch {
      return {};
    }
  };

  const getRoomCode = () => {
    const s = getNetState();
    return s.roomCode || s.code || null;
  };

  const isHost = () => {
    const s = getNetState();
    if (typeof s.isHost === 'boolean') return s.isHost;
    return !!(s.hostId && s.peerId && s.hostId === s.peerId);
  };

  const isConnectedToRoom = () => !!getRoomCode();

  const isActiveGame = () => !!(inGame && isConnectedToRoom());

  const isGuest = () => !!(isConnectedToRoom() && !isHost());

  const requestResync = (reason, toastMsg = 'Resyncing with host…') => {
    const t = now();
    if (resyncPending || (t - lastResyncAt) <= RESYNC_COOLDOWN_MS) return false;
    resyncPending = true;
    lastResyncAt = t;
    if (reason) pushSystem(reason);
    if (toastMsg) toast(toastMsg, 'info');
    netClient.requestSnapshot({ forceFresh: true });
    return true;
  };

  const stopTickSync = () => {
    if (tickSyncTimer != null) {
      clearInterval(tickSyncTimer);
      tickSyncTimer = null;
    }
  };

  const startTickSync = () => {
    stopTickSync();
    if (!isHost()) return;
    tickSyncTimer = setInterval(() => {
      if (!inGame || !isHost() || !app.game) return;
      const st = app.game.state;
      const checksum = typeof app.game.stateChecksum === 'function' ? app.game.stateChecksum() : 0;
      netClient.sendTickSync({
        tick: st.tick,
        checksum,
        seq: lastSeq,
        speed: app.speed,
      });
    }, TICK_SYNC_MS);
  };

  const applyRemoteSpeed = (speed) => {
    const s = Number.isFinite(speed) ? Math.max(0, speed) : 0;
    if (typeof app.setSpeed === 'function') app.setSpeed(s, { fromNetwork: true });
    else app.speed = s;
  };

  const resolveLocalCompanyId = (assignments) => {
    const s = getNetState();
    const myId = s.peerId || s.clientId || s.id;
    if (!assignments || !myId) return null;
    if (Array.isArray(assignments)) {
      const hit = assignments.find((a) => a && (a.peerId === myId || a.id === myId));
      return hit ? (hit.companyId ?? null) : null;
    }
    if (typeof assignments === 'object' && Object.prototype.hasOwnProperty.call(assignments, myId)) {
      return assignments[myId] ?? null;
    }
    return null;
  };

  const loadGameFromSnapshot = async (snapshot, loadOpts = {}) => {
    const raw = typeof snapshot === 'string' ? snapshot : JSON.stringify(snapshot);
    let game;
    if (typeof app.loadSnapshot === 'function') {
      game = await app.loadSnapshot(raw, loadOpts);
    } else {
      const state = parseState(raw);
      game = new app.GameClass(state);
      app.setGame(game);
    }
    installMultiplayerInterceptor(app);
    bindVictoryListener();
    return game;
  };

  const playerNameById = (peerId) => {
    if (!peerId) return 'Someone';
    const players = getNetState().players || [];
    const p = players.find((x) => x && (x.peerId === peerId || x.id === peerId));
    return (p && (p.playerName || p.name)) || 'Player';
  };

  const playerColourById = (peerId) => {
    if (!peerId) return DEFAULT_PLAYER_COLOUR;
    const players = getNetState().players || [];
    const p = players.find((x) => x && (x.peerId === peerId || x.id === peerId));
    return (p && p.colour) || DEFAULT_PLAYER_COLOUR;
  };

  /** Ring buffer of recent local (tick -> checksum) milestones for reliable tick_sync comparison. */
  const checksumRing = new Map();
  const recordChecksumMilestone = (tick) => {
    if (!app.game || typeof app.game.stateChecksum !== 'function') return;
    if (!Number.isFinite(tick)) return;
    checksumRing.set(tick, app.game.stateChecksum());
    while (checksumRing.size > MAX_CHECKSUM_RING) {
      const oldest = checksumRing.keys().next().value;
      checksumRing.delete(oldest);
    }
  };

  /** @type {Map<string, string>} track known room players for join/leave activity log */
  let knownPlayers = new Map();

  const syncKnownPlayers = (players, announceDiff) => {
    const next = new Map();
    for (const p of (Array.isArray(players) ? players : [])) {
      if (!p || !p.peerId) continue;
      next.set(p.peerId, p.name || p.playerName || 'Player');
    }
    if (announceDiff) {
      const myId = getNetState().peerId;
      for (const [pid, name] of next.entries()) {
        if (!knownPlayers.has(pid) && pid !== myId) {
          pushSystem(`${name} joined the room.`);
          if (inGame) toast(`${name} joined`, 'info');
        }
      }
      for (const [pid, name] of knownPlayers.entries()) {
        if (!next.has(pid) && pid !== myId) {
          pushSystem(`${name} left the room.`);
          if (inGame) toast(`${name} left`, 'info');
        }
      }
    }
    knownPlayers = next;
  };

  /** Run ordered commands on the game, without sending them again. */
  const applyOrders = (batch) => {
    const game = app.game;
    controller._applyingRemote = true;
    let anyOk = false;
    try {
      for (const item of batch) {
        let res;
        try {
          res = game.executeCommand(item.cmd, item.args, { companyId: item.companyId ?? null, peerId: item.peerId ?? null, factionId: item.factionId });
        } catch (err) { // fails the same way on every browser; the orders after it must still run
          console.error('Order ' + item.cmd + ' failed', err);
          res = { ok: false, error: String(err?.message || err) };
        }
        if (item.seq > lastSeq) lastSeq = item.seq;
        if (res && res.ok !== false) {
          anyOk = true;
          if (res.area && app.renderer?.heights) {
            app.renderer.heights.refreshArea(res.area.x0, res.area.y0, res.area.x1, res.area.y1);
          }
          if (app.renderer) app.renderer.invalidateGround(res.area || null);
          const ns = getNetState();
          const myPeerId = ns.peerId;
          if (
            item.cmd === 'buyVehicle' &&
            res.vehicle &&
            res.vehicle.id != null &&
            item.peerId &&
            item.peerId === myPeerId
          ) {
            const buyWin = app.wm?.windows?.get?.(`buy:${item.args?.[0]}`);
            if (!buyWin?.keepOpen) app.open?.('orders', res.vehicle.id);
          }
          const cfg = ns.config || {};
          const playMode = cfg.playMode ?? cfg.teamMode ?? ns.playMode ?? 'coop';
          if (playMode === 'coop' && item.peerId && item.peerId !== myPeerId) {
            const who = playerNameById(item.peerId);
            if (item.cmd === 'selectResearch') {
              const tid = item.args[0];
              const tName = (tid && TECH_BY_ID[tid] && TECH_BY_ID[tid].name) || tid;
              pushSystem(tName ? `${who} started researching ${tName}` : `${who} cleared active research`);
            } else if (item.cmd === 'unlockTech') {
              const tid = item.args[0];
              const tName = (tid && TECH_BY_ID[tid] && TECH_BY_ID[tid].name) || tid || 'a technology';
              pushSystem(`${who} unlocked ${tName}`);
            } else if (item.cmd === 'borrow') {
              const amt = Number(item.args[0]);
              pushSystem(Number.isFinite(amt) && amt > 0 ? `${who} borrowed ${fmtMoney(amt)}` : `${who} borrowed from the bank`);
            } else if (item.cmd === 'repay') {
              const amt = Number(item.args[0]);
              pushSystem(Number.isFinite(amt) && amt > 0 ? `${who} repaid ${fmtMoney(amt)}` : `${who} repaid loan`);
            } else if (item.cmd === 'demolish') {
              const dx = Number(item.args[0]);
              const dy = Number(item.args[1]);
              pushSystem(Number.isFinite(dx) && Number.isFinite(dy) ? `${who} demolished at (${Math.round(dx)}, ${Math.round(dy)})` : `${who} demolished a tile`);
            }
          }
        } else if (res && res.ok === false && item.peerId && item.peerId === getNetState().peerId) {
          toast(res.error || `Command ${item.cmd} failed`, 'error');
        }
      }
    } finally {
      controller._applyingRemote = false;
    }

    if (anyOk && app.minimap) app.minimap.lastBase = -Infinity;
  };

  // --- LAN match: every browser runs the same orders on the same tick (turnGate.js) ---

  const endLanMatch = () => {
    matchLoads++; // a match that is still loading is no longer wanted
    inGame = false;
    turns = null;
    lanSim = null;
    stopReason = '';
    peerTicks.clear();
    lanChecks.clear();
    app.localFactionId = null;
  };

  /** Stop for good: going on would let the games drift apart. The host tells the others. */
  const stopMatch = (reason) => {
    if (stopReason) return;
    stopReason = reason;
    if (isHost()) netClient.sendMatchStop({ epoch: turns.epoch, reason });
    feedLanSim();
    lastError = reason;
    pushSystem(reason);
    toast(reason, 'error');
    notify();
  };

  const startLanMatch = (msg) => {
    const { tick } = app.game.state;
    turns = createTurnGate({ epoch: msg.epoch, tick });
    netClient.sendReady({ epoch: msg.epoch, tick, checksum: app.game.stateChecksum() });
  };

  /** Compare the checksums of one tick as soon as both sides are known. */
  const compareLan = (tick, checksum, peerId) => {
    const mine = lanChecks.get(tick);
    if (typeof mine !== 'number') { // this browser is not there yet
      lanChecks.set(tick, [...(mine || []), { peerId, checksum }]);
      return;
    }
    if (mine !== checksum) stopMatch('The games differ at tick ' + tick + ' (' + playerNameById(peerId) + '). The match cannot go on.');
  };

  /** Give the simulation worker the orders and seals that have arrived. Until it is ready they stay in the gate. */
  const feedLanSim = () => {
    if (turns && lanSim?.status === 'ready') lanSim.turn(turns.take(Infinity), stopReason ? 0 : turns.limit());
  };

  /** Right before `tick` runs, here or in the worker. `checksum`: every LAN_CHECK_TICKS, else null. */
  const reportLanTick = (tick, checksum) => {
    if (!turns) return;
    if (checksum !== null) {
      const early = lanChecks.get(tick);
      lanChecks.set(tick, checksum);
      for (const e of early || []) compareLan(tick, e.checksum, e.peerId);
      for (const t of lanChecks.keys()) if (t < tick - 40 * LAN_CHECK_TICKS) lanChecks.delete(t);
      netClient.sendTickSync({ epoch: turns.epoch, tick, checksum });
    }
    if (isHost() && !stopReason) netClient.sendSeal({ epoch: turns.epoch, throughTick: tick + TURN_LEAD_TICKS - 1 });
  };

  const beforeLanStep = (tick) => {
    const due = turns.take(tick);
    reportLanTick(tick, tick % LAN_CHECK_TICKS === 0 ? app.game.stateChecksum() : null);
    if (due.length) applyOrders(due);
  };

  /** LAN match, host: how far the slowest connected player is behind, and who it is. */
  const slowestPlayer = () => {
    const tick = app.game?.state?.tick ?? 0, here = new Set((getNetState().players || []).map((p) => p.peerId));
    let peerId = null, behind = 0;
    for (const [id, t] of peerTicks) if (here.has(id) && tick - t > behind) { behind = tick - t; peerId = id; }
    return { peerId, behind };
  };

  // --- Wire NetClient events ---
  const onOpen = () => {
    connecting = false;
    lastError = '';
    notify();
  };
  netClient.on('open', onOpen);

  const onClose = (info) => {
    connecting = false;
    if (info && info.manual) {
      stopTickSync();
      inGame = false;
      hostTick = null;
      pendingCmds.clear();
      checksumRing.clear();
      knownPlayers.clear();
      app.localCompanyId = null;
      endLanMatch();
    } else if (turns) {
      stopMatch('The connection to the host is lost.');
    } else if (inGame) {
      pushSystem('Connection interrupted — attempting to reconnect…');
    }
    if (info && info.reason) lastError = String(info.reason);
    notify();
  };
  netClient.on('close', onClose);

  netClient.on('reconnect_failed', () => {
    stopTickSync();
    if (inGame) {
      pushSystem('Disconnected from multiplayer server.');
      toast('Disconnected from multiplayer server', 'error');
    }
    inGame = false;
    hostTick = null;
    pendingCmds.clear();
    checksumRing.clear();
    knownPlayers.clear();
    app.localCompanyId = null;
    endLanMatch();
    notify();
  });

  netClient.on('reconnected', () => {
    lastError = '';
    if (inGame) {
      pushSystem('Reconnected to multiplayer server.');
      toast('Reconnected to multiplayer server', 'good');
      if (!isHost()) netClient.requestSnapshot({ forceFresh: true });
    }
    notify();
  });

  netClient.on('seq_gap', (gap) => {
    if (!inGame || isHost()) return;
    const exp = gap?.expectedSeq ?? '?';
    const got = gap?.receivedSeq ?? '?';
    requestResync(`Command sequence gap (expected ${exp}, got ${got}) — resyncing with host…`);
    notify();
  });

  netClient.on(SERVER_MSG.ERROR || 'error', (err) => {
    const msg = (err && (err.message || err.error || err.reason)) || (typeof err === 'string' ? err : 'Connection error');
    lastError = String(msg);
    toast(`Multiplayer: ${lastError}`, 'error');
    notify();
  });

  netClient.on(SERVER_MSG.ROOM_JOINED || 'room_joined', (msg) => {
    lastError = '';
    syncKnownPlayers(msg?.room?.players || getNetState().players, false);
    notify();
  });

  netClient.on(SERVER_MSG.LOBBY_STATE || 'lobby_state', (msg) => {
    lastError = '';
    syncKnownPlayers(msg?.room?.players || getNetState().players, knownPlayers.size > 0);
    if (inGame && !turns && isHost() && !tickSyncTimer) {
      startTickSync();
      pushSystem('You are now the host. Tick sync resumed.');
      toast('Host migrated — you are now the host', 'info');
    }
    notify();
  });

  netClient.on('status', () => notify());
  netClient.on(SERVER_MSG.PONG || 'pong', () => notify());

  const onChat = (msg) => {
    if (!msg) return;
    const text = String(msg.text || msg.message || '').trim();
    if (!text) return;
    const sender = msg.name || msg.playerName || msg.sender || playerNameById(msg.peerId || msg.fromPeerId);
    const colour = msg.colour || playerColourById(msg.peerId || msg.fromPeerId);
    pushChat({ kind: 'chat', sender, colour, text });
  };
  netClient.on(SERVER_MSG.CHAT_MSG || 'chat_msg', onChat);
  netClient.on('chat', onChat);

  const onMapPing = (msg) => {
    if (!msg) return;
    const x = Math.round(Number(msg.x));
    const y = Math.round(Number(msg.y));
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const peerId = msg.peerId || msg.fromPeerId;
    const sender = msg.name || msg.playerName || msg.sender || playerNameById(peerId);
    const colour = msg.colour || playerColourById(peerId);
    const text = String(msg.text || msg.label || 'Look here!').trim() || 'Look here!';
    const ts = now();
    if (app.renderer && app.renderer.overlay) {
      if (!Array.isArray(app.renderer.overlay.mapPings)) app.renderer.overlay.mapPings = [];
      app.renderer.overlay.mapPings.push({
        x,
        y,
        colour,
        sender,
        text,
        createdAt: ts,
        expiresAt: ts + 6000,
      });
    }
    pushChat({ kind: 'map_ping', sender, colour, text, x, y });
    if (!peerId || peerId !== getNetState().peerId) {
      playSfx('click');
      toast(`${sender} pinged (${x}, ${y}): ${text}`, 'info');
    }
  };
  netClient.on(SERVER_MSG.MAP_PING || 'map_ping', onMapPing);

  netClient.on('error', (msg) => {
    if (!turns || (msg.epoch != null && msg.epoch !== turns.epoch)) return;
    if (msg.code === 'HOST_LOST' || msg.code === 'START_CHECKSUM_MISMATCH' || msg.code === 'MATCH_STOPPED') stopMatch(msg.message);
  });

  netClient.on('turn_sealed', (msg) => {
    const broken = turns?.seal(msg);
    if (broken) stopMatch('The order stream is broken: ' + broken + '.');
    feedLanSim();
    if (msg.start) { pushSystem('Everybody is ready.'); notify(); }
  });

  netClient.on('cmd_exec', (msg) => {
    if (!msg || !msg.cmd) return;
    if (turns) {
      const broken = turns.order(msg);
      if (broken) stopMatch('The order stream is broken: ' + broken + '.');
      feedLanSim();
      return;
    }
    const currentTick = app.game?.state?.tick ?? 0;
    const hasExecTick = Number.isFinite(msg.execTick);
    const execTick = hasExecTick ? msg.execTick : currentTick;

    // Late-command desync detection: command scheduled for a tick already simulated locally.
    if (inGame && hasExecTick && execTick < currentTick) {
      lateCommandCount++;
      if (!isHost()) {
        requestResync(
          `Late command ${msg.cmd} (execTick ${execTick} < localTick ${currentTick}) — resyncing with host…`,
        );
      }
    }

    let bucket = pendingCmds.get(execTick);
    if (!bucket) {
      bucket = [];
      pendingCmds.set(execTick, bucket);
    }
    bucket.push({
      seq: Number.isFinite(msg.seq) ? msg.seq : 0,
      cmd: msg.cmd,
      args: Array.isArray(msg.args) ? msg.args : [],
      companyId: msg.companyId ?? null,
      peerId: msg.peerId || msg.fromPeerId,
    });
  });

  netClient.on('speed_set', (msg) => {
    if (!msg || typeof msg.speed !== 'number') return;
    applyRemoteSpeed(msg.speed);
    const who = msg.playerName || msg.byName || playerNameById(msg.byPeerId ?? msg.by ?? msg.peerId);
    pushSystem(msg.speed === 0 ? `${who} paused the game.` : `${who} set speed to ${msg.speed}×.`);
    notify();
  });

  netClient.on('game_started', async (msg) => {
    if (!msg || !msg.snapshot) return;
    try {
      lastVictoryKey = null;
      victoryBannerDismissed = false;
      app.mpHud?.hideVictoryBanner?.();
      app.localCompanyId = resolveLocalCompanyId(msg.assignments);
      endLanMatch();
      app.localFactionId = msg.seats?.[getNetState().peerId] ?? null; // before the game is shown
      const load = matchLoads;
      await loadGameFromSnapshot(msg.snapshot);
      if (load !== matchLoads) return; // he left meanwhile
      inGame = true;
      resyncPending = false;
      lateCommandCount = 0;
      pendingCmds.clear();
      checksumRing.clear();
      lastSeq = Number.isFinite(msg.seq) ? msg.seq : 0;
      hostTick = app.game?.state?.tick ?? 0;
      applyRemoteSpeed(typeof msg.speed === 'number' ? msg.speed : 1);
      if (app.wm && app.wm.windows && app.wm.windows.has('mpLobby')) {
        app.wm.close('mpLobby');
      }
      stopTickSync();
      if (msg.seats) startLanMatch(msg);
      else if (isHost()) startTickSync();
      if (turns && !getNetState().connected) { stopMatch('The connection to the host is lost.'); return; }
      pushSystem('Multiplayer game started!');
      toast('Multiplayer game started!', 'good');
      notify();
    } catch (err) {
      const em = err && err.message ? err.message : String(err);
      if (msg.seats) controller.leaveRoom(); // the others would wait for him forever
      lastError = `Failed to load game snapshot: ${em}`;
      toast(lastError, 'error');
      notify();
    }
  });

  netClient.on('tick_sync', (msg) => {
    if (turns) {
      if (msg.epoch !== turns.epoch) return;
      peerTicks.set(msg.fromPeerId, msg.tick);
      if (msg.isHost || isHost()) compareLan(msg.tick, msg.checksum, msg.fromPeerId);
      return;
    }
    if (!msg || !msg.isHost || !inGame || isHost()) return;
    if (typeof msg.tick === 'number') hostTick = msg.tick;
    if (typeof msg.speed === 'number' && msg.speed !== app.speed) {
      applyRemoteSpeed(msg.speed);
    }
    const localTick = app.game?.state?.tick ?? 0;
    let localChecksum = null;
    if (typeof msg.tick === 'number') {
      if (checksumRing.has(msg.tick)) {
        localChecksum = checksumRing.get(msg.tick);
      } else if (localTick === msg.tick && typeof app.game?.stateChecksum === 'function') {
        localChecksum = app.game.stateChecksum();
      }
    }
    const checksumMismatch = (
      typeof msg.tick === 'number' &&
      typeof msg.checksum === 'number' &&
      localChecksum !== null &&
      localChecksum !== msg.checksum
    );
    const farBehind = typeof msg.tick === 'number' && (msg.tick - localTick) > GUEST_MAX_LAG_TICKS;
    if (checksumMismatch || farBehind) {
      requestResync(
        checksumMismatch
          ? 'Checksum drift detected — resyncing with host…'
          : 'Fell behind host — requesting snapshot…',
      );
    }
    notify();
  });

  netClient.on('snapshot_req', (msg) => {
    if (!inGame || !isHost() || !app.game) return;
    const targetPeerId = msg && (msg.targetPeerId ?? msg.fromPeerId ?? msg.peerId ?? msg.requesterId);
    if (!targetPeerId) return;
    try {
      const pool = app.simWorkerPool || app.game?.state?._simWorkerPool;
      if (pool) flushMultiCoreWorkers(app.game.state, pool);
      const snapshot = serializeState(app.game.state, { pack: true });
      netClient.pushSnapshot(targetPeerId, snapshot, lastSeq, app.game.state.tick);
      pushSystem(`Sent resync snapshot to ${playerNameById(targetPeerId)}.`);
    } catch {
      toast('Failed to pack snapshot for guest', 'error');
    }
  });

  netClient.on('state_snapshot', async (msg) => {
    if (!msg || !msg.snapshot || isHost()) return;
    resyncPending = false;
    const wasInGame = inGame;
    try {
      if (msg.assignments) {
        app.localCompanyId = resolveLocalCompanyId(msg.assignments);
      } else if (app.localCompanyId == null) {
        const ns = getNetState();
        if (ns.companyId != null) app.localCompanyId = ns.companyId;
      }
      await loadGameFromSnapshot(msg.snapshot, { silent: wasInGame });
      inGame = true;
      const loadedTick = app.game?.state?.tick ?? 0;
      hostTick = Number.isFinite(msg.tick) ? msg.tick : loadedTick;
      if (Number.isFinite(msg.seq)) lastSeq = msg.seq;
      if (typeof msg.speed === 'number') {
        applyRemoteSpeed(msg.speed);
      }
      // Drop commands already baked into the snapshot
      for (const [k, list] of pendingCmds.entries()) {
        const keep = list.filter((c) => k > loadedTick && c.seq > lastSeq);
        if (keep.length) pendingCmds.set(k, keep);
        else pendingCmds.delete(k);
      }
      // Enqueue post-snapshot commands for mid-game late joiners / catch-up
      if (Array.isArray(msg.cmdLog)) {
        for (const entry of msg.cmdLog) {
          if (!entry || !entry.cmd) continue;
          const seq = Number.isFinite(entry.seq) ? entry.seq : 0;
          if (seq > 0 && seq <= lastSeq) continue;
          const execTick = Number.isFinite(entry.execTick) ? entry.execTick : loadedTick;
          let bucket = pendingCmds.get(execTick);
          if (!bucket) {
            bucket = [];
            pendingCmds.set(execTick, bucket);
          }
          bucket.push({
            seq,
            cmd: entry.cmd,
            args: Array.isArray(entry.args) ? entry.args : [],
            companyId: entry.companyId ?? null,
            peerId: entry.peerId || entry.fromPeerId,
          });
        }
      }
      if (app.wm && app.wm.windows && app.wm.windows.has('mpLobby')) {
        app.wm.close('mpLobby');
      }
      pushSystem(wasInGame ? `Resynced to host tick ${loadedTick}.` : `Joined game in progress at tick ${loadedTick}.`);
      toast(wasInGame ? 'Resynced with host' : 'Joined multiplayer game', 'good');
      notify();
    } catch (err) {
      const em = err && err.message ? err.message : String(err);
      toast(`Resync failed: ${em}`, 'error');
    }
  });

  const controller = {
    netClient,
    _applyingRemote: false,

    getState: getNetState,
    getRoomCode,
    isHost,
    isGuest,
    isConnectedToRoom,
    isActiveGame,
    isResyncPending: () => resyncPending,
    getLateCommandCount: () => lateCommandCount,
    getLastError: () => lastError,
    isConnecting: () => connecting,
    isVictoryBannerDismissed: () => victoryBannerDismissed,
    dismissVictoryBanner() { victoryBannerDismissed = true; },
    getChatLog: () => chatLog,
    getUnreadChat: () => unreadChat,
    clearUnreadChat() {
      if (unreadChat !== 0) {
        unreadChat = 0;
        notify();
      }
    },

    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    async ensureConnected(wsUrl) {
      const st = getNetState();
      if (st.connected) return true;
      if (connectPromise) return connectPromise;
      connecting = true;
      lastError = '';
      notify();
      connectPromise = Promise.resolve(netClient.connect(wsUrl || defaultWsUrl()))
        .then(() => {
          connecting = false;
          connectPromise = null;
          notify();
          return true;
        })
        .catch((err) => {
          connecting = false;
          connectPromise = null;
          lastError = (err && err.message) || 'Could not connect to multiplayer server';
          notify();
          throw err;
        });
      return connectPromise;
    },

    async createRoom(roomOpts = {}) {
      await this.ensureConnected();
      lastError = '';
      return netClient.createRoom({ ...roomOpts, name: roomOpts.name || roomOpts.playerName || 'Player' });
    },

    async joinRoom(code, roomOpts = {}) {
      await this.ensureConnected();
      lastError = '';
      return netClient.joinRoom(String(code || '').trim().toUpperCase(), { ...roomOpts, name: roomOpts.name || roomOpts.playerName || 'Player' });
    },

    leaveRoom() {
      stopTickSync();
      unbindVictoryListener();
      lastVictoryKey = null;
      victoryBannerDismissed = false;
      app.mpHud?.hideVictoryBanner?.();
      const wasInGame = inGame;
      inGame = false;
      hostTick = null;
      lastSeq = 0;
      resyncPending = false;
      lateCommandCount = 0;
      pendingCmds.clear();
      checksumRing.clear();
      app.localCompanyId = null;
      endLanMatch();
      try { netClient.leaveRoom(); } catch { /* ignore */ }
      if (wasInGame) {
        pushSystem('You left the multiplayer room.');
        toast('Left multiplayer room', 'info');
      }
      if (app.wm && app.wm.windows && app.wm.windows.has('mpChat')) {
        app.wm.close('mpChat');
      }
      if (app.wm && app.wm.windows && app.wm.windows.has('mpScoreboard')) {
        app.wm.close('mpScoreboard');
      }
      notify();
    },

    updatePlayer(patch) {
      return netClient.updatePlayer(patch);
    },

    updateConfig(patch) {
      return netClient.updateConfig(patch);
    },

    startGame(snapshot, assignments, opts) {
      return netClient.startGame(snapshot, assignments, opts);
    },

    submitCommand(cmd, args, companyId) {
      return netClient.submitCommand(cmd, args, companyId);
    },

    requestSpeed(speed) {
      return netClient.requestSpeed(speed);
    },

    sendChat(text) {
      const clean = String(text || '').trim();
      if (!clean) return;
      netClient.sendChat(clean);
    },

    sendMapPing(x, y, text = '') {
      const tx = Math.round(Number(x) || 0);
      const ty = Math.round(Number(y) || 0);
      const clean = String(text || '').trim().slice(0, 120);
      return netClient.sendMapPing(tx, ty, clean);
    },

    onGameReplaced() {
      if (inGame) {
        installMultiplayerInterceptor(app);
        bindVictoryListener();
      }
    },

    /**
     * Called by `startLoop` right before `game.step()` for `tick`.
     * Applies queued authoritative `cmd_exec` commands in `(execTick, seq)` order without re-intercepting.
     * @param {number} tick
     */
    onBeforeStep(tick) {
      if (!inGame || !app.game || saveHeld()) return;
      if (turns) { beforeLanStep(tick); return; }
      if (!isHost()) recordChecksumMilestone(tick);
      if (pendingCmds.size === 0) return;
      const dueTicks = [];
      for (const t of pendingCmds.keys()) {
        if (t <= tick) dueTicks.push(t);
      }
      if (!dueTicks.length) return;
      dueTicks.sort((a, b) => a - b);

      const batch = [];
      for (const t of dueTicks) {
        const list = pendingCmds.get(t);
        pendingCmds.delete(t);
        if (list) batch.push(...list);
      }
      batch.sort((a, b) => a.seq - b.seq);
      applyOrders(batch);
    },

    /** A LAN match is on and its simulation may be started in a worker (js/simworker). */
    isLanMatch: () => Boolean(inGame && turns && !stopReason),
    LAN_CHECK_TICKS,
    /** The worker client that runs this LAN match; call again once it is ready. */
    attachLanSim(client) { lanSim = client; feedLanSim(); },
    onLanSimTurn({ tick, checksum }) { reportLanTick(tick, checksum); },
    onLanSimOrders(results) {
      const own = getNetState().peerId;
      for (const r of results) {
        if (r.seq > lastSeq) lastSeq = r.seq;
        if (r.threw) console.error('Order ' + r.cmd + ' failed', r.error);
        if (!r.ok && r.peerId && r.peerId === own) toast(r.error || 'Command ' + r.cmd + ' failed', 'error');
      }
      if (app.minimap && results.some((r) => r.ok)) app.minimap.lastBase = -Infinity;
    },
    onLanSimCrash() { if (turns) stopMatch('The simulation of this browser stopped. The match cannot go on.'); },

    /** Why the LAN match was stopped, or ''. */
    getStopReason: () => stopReason,

    /** Factor on the game speed in a LAN match: a guest behind the host catches up, the host waits for slow guests. */
    getPace() {
      if (!turns || stopReason) return 1;
      if (isHost()) {
        const { behind } = slowestPlayer();
        return behind > 6 * LAN_CHECK_TICKS ? 0 : behind > 3 * LAN_CHECK_TICKS ? 0.5 : 1;
      }
      const backlog = turns.limit() - app.game.state.tick;
      return backlog > LAN_CHECK_TICKS ? 3 : backlog > 2 * TURN_LEAD_TICKS ? 1.25 : 1;
    },

    /** Name of the player the match waits for, or null. */
    getWaitingFor() {
      if (!turns || stopReason) return null;
      if (!getNetState().started) return 'all players';
      if (!isHost()) return app.speed > 0 && turns.limit() <= app.game.state.tick ? playerNameById(getNetState().hostId) : null;
      const { peerId, behind } = slowestPlayer();
      return behind > 3 * LAN_CHECK_TICKS ? playerNameById(peerId) : null;
    },

    /**
     * Called by `startLoop` to cap guest simulation ticks smoothly to the host's `tick_sync`.
     * Host and single-player return `Infinity`.
     */
    getMaxTick() {
      if (turns) return stopReason ? 0 : turns.limit();
      if (!inGame || isHost()) return Infinity;
      if (hostTick == null) return app.game?.state?.tick ?? 0;
      const spd = Math.max(1, app.speed || 1);
      // 250ms tick_sync cadence = 10 ticks @ 1x, 20 @ 2x, 40 @ 4x; add small buffer for smooth pacing
      return hostTick + Math.ceil(12 * spd);
    },

    destroy() {
      stopTickSync();
      unbindVictoryListener();
      app.mpHud?.hideVictoryBanner?.();
      listeners.clear();
      try { netClient.disconnect(); } catch { /* ignore */ }
    },
  };

  return controller;
}
