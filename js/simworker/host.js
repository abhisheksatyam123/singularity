/**
 * Worker side of the sim worker (Battle Lab and campaign): owns the authoritative Game and fixed-step clock.
 * Follows the same speed, catch-up, and per-batch budget rules as js/ui/core/loop.js.
 *
 * Page -> worker messages: init, speed, cmd, save, resync, turn (LAN orders + sealed limit), ack (buffer recycle), step.
 * Worker -> page messages: snapshots (delta-packed via snapshot.js + tileDiff.js), turn (LAN tick + checksum), saved.
 * Large battles spawn helper threads through crowdPool.js. In LAN mode ticks never pass `lan.limit`.
 */
import { Game } from '../simulation/core/game.js';
import { serializeState } from '../simulation/core/save/save.js';
import { BASE_TPS, MAX_STEPS_PER_FRAME, MAX_SIM_DT } from '../ui/core/loop.js';
import { createSnapshotPacker } from './snapshot.js';
import { COMMAND_META } from '../simulation/core/commandBus.js';
import { campaignExtraKeys, EXTRA_KEYS, OTHER_MUTATORS, SNAPSHOT_WINDOW, WORKER_COMMANDS } from './mirrorProtocol.js';
import { createTileDiff } from './tileDiff.js';
import { startCrowdPool } from './crowdPool.js';

/** As main.js passes to startLoop. */
const MAX_SIM_MS = 30;
const EXTRAS_EVERY_MS = 500;
/** The campaign keeps more of its world in extras and tiles (felled trees, roads, stock), so they follow sooner. */
const CAMPAIGN_EXTRAS_EVERY_MS = 100;
/** When the simulation cannot keep up, snapshots (a third of a tick's cost each) leave this far apart; the page glides units between them. */
const BUSY_SNAPSHOT_MS = 120;

/** Every other command of the game; the world generator of a multiplayer match and stepping stay out. */
const CAMPAIGN_COMMANDS = new Set([...Object.keys(COMMAND_META), ...OTHER_MUTATORS.filter((n) => n !== 'step' && n !== 'stepDays')]);

/**
 * @param {{post:(msg:any, transfer?:ArrayBuffer[])=>void, now?:()=>number, setTimer?:Function, clearTimer?:Function}} io
 * @returns {{handle:(msg:any)=>void}}
 */
export function createSimHost(io) {
  const post = io.post;
  const now = io.now || (() => performance.now());
  const setTimer = io.setTimer || ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = io.clearTimer || ((t) => clearTimeout(t));

  let game = null;
  /** Helper threads for large battles, from the first game on. */
  let crowdPool = null;
  let packer = null;
  let epoch = 0;
  let manual = false;
  let minSnapMs = 0;
  let speed = 0;
  let timer = null;
  let acc = 0;
  let last = 0;
  let dirty = false;
  let lastSent = 0;
  let lastAck = 0;
  let stepErrored = false;
  let events = [];
  let mirrored = false;
  let packedAt = 0;
  const extras = new Map();
  let extrasAt = 0;
  let tiles = null; // tile change detector; campaign only
  /** LAN match: orders by tick and the first tick that must not run yet (net/turnGate.js, fed by the page). */
  let lan = null;

  let statT = 0, ticks = 0, simMsTotal = 0, capped = 0, dropped = 0;
  const stats = {
    tps: 0, targetTps: 0, behind: false, behindPct: 100, simMsAvg: 0, lastSimMs: 0,
    ticksPerFrame: 0, simBudgetCapped: false, droppedTicks: 0, packMs: 0, snapshots: 0, helpers: 0,
  };

  const fail = (err, fatal) => post({ type: 'error', message: String(err?.message || err), stack: String(err?.stack || ''), fatal });

  function diffExtras() {
    const values = [];
    for (const k of tiles ? campaignExtraKeys(game.state) : EXTRA_KEYS) {
      const json = JSON.stringify(game.state[k]);
      if (json === undefined || extras.get(k) === json) continue;
      extras.set(k, json);
      values.push(k, json);
    }
    return values;
  }

  /** Changed non-civ state, then the events that may read it. */
  function flushSide(t) {
    if (events.length || t - extrasAt >= (tiles ? CAMPAIGN_EXTRAS_EVERY_MS : EXTRAS_EVERY_MS)) {
      extrasAt = t;
      const changed = tiles?.changes(game.state.map) || [];
      if (changed.length) post({ type: 'tiles', values: changed });
      const values = diffExtras();
      if (values.length) post({ type: 'extras', values });
    }
    if (!events.length) return;
    for (const [name, payload] of events) {
      try { post({ type: 'event', name, payload }); } catch { /* payload not cloneable: skip */ }
    }
    events = [];
  }

  /** A running simulation that is behind spends its time on ticks first. */
  function snapshotDue() {
    if (!(speed > 0) || manual) return true;
    const pace = stats.behind ? Math.max(BUSY_SNAPSHOT_MS, minSnapMs) : minSnapMs;
    return !pace || now() - packedAt >= pace;
  }

  /** Pack and post if something changed and the main thread has room. */
  function flush(extra = 0) {
    if (!dirty || !packer || lastSent - lastAck >= SNAPSHOT_WINDOW + extra) return;
    const t0 = now();
    packedAt = t0;
    const { message, transfer } = packer.pack();
    stats.packMs = +(now() - t0).toFixed(2);
    stats.snapshots++;
    lastSent = message.seq;
    dirty = false;
    post({ type: 'snap', epoch, msg: message, stats }, transfer);
  }

  /** LAN match, right before a tick: report it, then run its orders. Every browser does this at the same tick. */
  function lanTurn() {
    const { tick } = game.state;
    post({ type: 'turn', tick, checksum: tick % lan.checkEvery === 0 ? game.stateChecksum() : null });
    let n = 0;
    while (n < lan.orders.length && lan.orders[n].execTick <= tick) n++;
    if (!n) return;
    const results = lan.orders.splice(0, n).map((o) => {
      let res;
      try {
        res = game.executeCommand(o.cmd, o.args, { companyId: o.companyId ?? null, peerId: o.peerId ?? null, factionId: o.factionId });
      } catch (err) { // fails the same way on every browser; the orders after it must still run
        res = { ok: false, error: String(err?.message || err), threw: true };
      }
      const failed = Boolean(res && res.ok === false);
      return { seq: o.seq, cmd: o.cmd, peerId: o.peerId ?? null, ok: !failed, error: failed ? String(res.error || res.reason || '') : '', threw: Boolean(res?.threw) };
    });
    post({ type: 'orders', results });
  }

  function runSteps(steps, maxMs) {
    const start = now();
    let executed = 0;
    let budgetCapped = false;
    try {
      while (executed < steps) {
        if (lan) {
          if (game.state.tick >= lan.limit) { acc = 0; lan.waiting = true; break; }
          lanTurn();
        }
        game.step();
        executed++;
        if (executed < steps && now() - start >= maxMs) { budgetCapped = true; break; }
      }
    } catch (err) {
      if (!stepErrored) fail(err, false);
      stepErrored = true;
    }
    const ms = now() - start;
    ticks += executed;
    simMsTotal += ms;
    stats.lastSimMs = +ms.toFixed(2);
    stats.ticksPerFrame = executed;
    if (executed) dirty = true;
    return { executed, budgetCapped };
  }

  function statsWindow(t) {
    stats.droppedTicks = dropped;
    const el = t - statT;
    if (el < 1000) return;
    stats.helpers = crowdPool?.helpers() || 0;
    stats.tps = Math.round((ticks * 1000) / el);
    stats.targetTps = speed > 0 ? Math.round(BASE_TPS * speed) : 0;
    stats.simMsAvg = ticks > 0 ? +(simMsTotal / ticks).toFixed(1) : 0;
    stats.simBudgetCapped = capped > 0;
    stats.behind = stats.targetTps > 0 && (capped > 0 || stats.tps < stats.targetTps * 0.85);
    stats.behindPct = stats.targetTps > 0 ? Math.min(100, Math.round((stats.tps / stats.targetTps) * 100)) : 100;
    post({ type: 'stats', stats });
    ticks = 0; simMsTotal = 0; capped = 0; dropped = 0; statT = t;
  }

  function loop() {
    timer = null;
    if (!(speed > 0)) return;
    const t = now();
    const dt = Math.min(MAX_SIM_DT, Math.max(0, (t - last) / 1000));
    last = t;
    acc += dt * BASE_TPS * speed;
    let steps = Math.floor(acc);
    if (steps > MAX_STEPS_PER_FRAME) {
      dropped += steps - MAX_STEPS_PER_FRAME;
      steps = MAX_STEPS_PER_FRAME;
      acc = 0;
    } else {
      acc -= steps;
    }
    if (steps) {
      const r = runSteps(steps, MAX_SIM_MS);
      if (r.budgetCapped) {
        capped++;
        dropped += steps - r.executed;
        acc = Math.min(acc, 1);
        stats.simBudgetCapped = true;
        stats.behind = true;
      }
      flushSide(t);
      const ended = game?.state?.civRts?.battleLab?.endTick != null;
      if (ended || snapshotDue()) flush();
    }
    statsWindow(now());
    // Sleep until the next tick is due (0 when behind: queued commands still run first).
    const wait = ((1 - acc) / (BASE_TPS * speed)) * 1000 - (now() - t);
    timer = setTimer(loop, Math.max(0, wait));
  }

  function setSpeed(s) {
    const next = Number.isFinite(s) && s > 0 ? s : 0;
    if (next === speed) return;
    const resume = !(speed > 0);
    speed = next;
    stats.targetTps = Math.round(BASE_TPS * speed);
    if (!speed) {
      if (timer !== null) clearTimer(timer);
      timer = null;
      acc = 0;
      Object.assign(stats, { lastSimMs: 0, ticksPerFrame: 0, behind: false, behindPct: 100, simBudgetCapped: false, tps: 0 });
      post({ type: 'stats', stats });
      return;
    }
    if (!game || manual) return;
    if (resume) {
      last = statT = now();
      ticks = 0; simMsTotal = 0; capped = 0; dropped = 0;
    }
    if (timer !== null) clearTimer(timer);
    timer = setTimer(loop, 0);
  }

  function init(msg) {
    if (msg.save) {
      game = Game.deserialize(msg.save);
      tiles = createTileDiff(game.state.map);
      if (msg.lan) lan = { orders: [], limit: game.state.tick, checkEvery: msg.lan.checkEvery, waiting: false };
    } else {
      const opts = { scenario: msg.scenario, seed: msg.seed };
      if (msg.rivals !== undefined) opts.rivals = msg.rivals;
      game = Game.create(opts);
      const res = game.civSpawnBattleLab({ id: msg.battle, blueLeft: !msg.swap, blueFirst: !msg.swap, manual: !!msg.humanOnly });
      if (!res?.ok) throw new Error('battle setup failed: ' + (res?.reason || msg.battle));
    }
    const emit = game.events.emit.bind(game.events);
    game.events.emit = (name, payload) => { if (!mirrored) events.push([name, payload]); return emit(name, payload); };
    crowdPool ||= startCrowdPool({ helpers: msg.helpers });
    epoch = msg.epoch || 0;
    manual = !!msg.manual;
    minSnapMs = Number.isFinite(msg.minSnapMs) && msg.minSnapMs > 0 ? msg.minSnapMs : 0;
    packer = createSnapshotPacker(game.state);
    if (!tiles) diffExtras(); // baseline: the mirror was built the same way. A loaded save may have been migrated: send all.
    post({ type: 'ready', tick: game.state.tick, units: game.state.civUnits.length, nextCivId: game.state.nextCivId });
    const s = speed;
    speed = 0;
    setSpeed(s);
  }

  /** `both`: the main thread ran it on the mirror too, and has already announced what it caused. */
  function command({ id, name, args, resync, both, epoch: e }) {
    let result, error;
    mirrored = !!both;
    try {
      if (!WORKER_COMMANDS.has(name) && !(tiles && CAMPAIGN_COMMANDS.has(name))) throw new Error('not a worker command: ' + name);
      result = game[name](...args);
    } catch (err) {
      error = String(err?.message || err);
    }
    mirrored = false;
    if (resync) {
      epoch = e;
      packer = createSnapshotPacker(game.state);
      lastSent = lastAck = 0;
    }
    try { post({ type: 'result', id, name, result, error }); } catch { post({ type: 'result', id, name, error: 'result not cloneable' }); }
    dirty = true;
    flushSide(now());
    flush(1); // the player is waiting: allow one snapshot over the window
  }

  function resendAll() {
    extras.clear();
    tiles?.forget();
    extrasAt = 0;
    dirty = true;
    flushSide(now());
    flush(1);
  }

  /** The save is made here: only the worker has the whole state at one tick. */
  function save({ id }) {
    try {
      post({ type: 'saved', id, data: serializeState(game.state) });
    } catch (err) {
      post({ type: 'saved', id, error: String(err?.message || err) });
    }
  }

  function handle(msg) {
    try {
      switch (msg?.type) {
        case 'init': init(msg); break;
        case 'speed': setSpeed(msg.speed); break;
        case 'cmd': command(msg); break;
        case 'save': save(msg); break;
        case 'resync': resendAll(); break;
        case 'turn':
          if (!lan) break;
          lan.orders.push(...msg.orders);
          lan.limit = msg.limit;
          if (lan.waiting && timer !== null && game.state.tick < lan.limit) { // do not sleep through the seal it waited for
            lan.waiting = false;
            clearTimer(timer);
            timer = setTimer(loop, 0);
          }
          break;
        case 'ack':
          if (msg.epoch === epoch) lastAck = msg.seq;
          packer?.recycle(msg.buffers);
          if (snapshotDue()) flush();
          break;
        case 'step':
          runSteps(msg.n, Infinity);
          flushSide(now());
          flush();
          post({ type: 'stepped', tick: game.state.tick });
          break;
        case 'dump': post({ type: 'dump', state: dumpState(game.state) }); break;
        default: break;
      }
    } catch (err) {
      fail(err, true);
    }
  }

  return { handle };
}

/** The sim state a test compares exactly (civSfxQueue is left out: the packer drains it). */
export function dumpState(state) {
  const out = {};
  for (const k of ['tick', 'date', 'dayCounter', 'nextCivId', 'civUnits', 'civBuildings', 'civProjectiles', 'civFactions',
    'civResources', 'civGame', 'civRts', 'civFloatingEvents', 'civSelectedUnitIds', 'civVictory', 'civDiplomacy',
    'civStats', 'civChronicle', 'civTerritory']) out[k] = state[k];
  return out;
}
