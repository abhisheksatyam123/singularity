/**
 * A unit's pixel picture is drawn the first time the unit shows that pose. When a battle starts, dozens of new poses
 * are asked for at once, so they are spread over several screen frames: until its new picture is ready a unit keeps
 * the pose it last showed. Render-only. Without requestAnimationFrame (headless, tests) nothing is ever held back.
 */
import { acceptFrame, hasFrame, onFramesDropped, personFrameKey, personKindFor, preparePerson } from './pixelPeople.js';
import { createPictureWorkers } from './pictureWorkers.js';

/** New drawing per screen frame; at least one picture is always drawn. */
export const FRAME_BUDGET_MS = 4;
/** A unit is at most this many screen frames behind: a death, a turn or a new pose never stays stale longer. */
export const MAX_DEATH_LAG = 3;
export const MAX_LAG_FRAMES = MAX_DEATH_LAG;
/** With worker threads a unit waits a little longer for its picture, because drawing it here would stall everyone. */
export const MAX_THREAD_LAG = 20;
/** Screen frames after which a unit that was not drawn (removed, or off screen) is forgotten. */
const FORGET_AFTER = 120;

const ready = new Set(); // keys already drawn and not forgotten since
const broken = new Set(); // keys that cannot be drawn: waiting for them would not help
onFramesDropped((keys) => { for (const key of keys) ready.delete(key); });
const isReady = (key) => (ready.has(key) && hasFrame(key)) || broken.has(key);
const queue = new Set(), urgent = new Set(); // keys waiting, oldest first; death pictures go first
const units = new Map(); // unit id -> { sig, shown, pending, late, seen }
let frame = 0, spent = 0, scheduled = false, generation = 0;
// Painting a new picture comes on top of generating its rows: a running mean of what the draw path reports.
let paint = 1;
const browser = () => (typeof requestAnimationFrame === 'function'
  ? { now: () => performance.now(), schedule: (fn) => requestAnimationFrame(fn) } : null);
let env = browser();
let threads = null, threadsTried = false;
/** Worker threads for new pictures, started with the first battle or town that needs one; null without them. */
function pictures() {
  if (!threadsTried) {
    threadsTried = true;
    if (typeof Worker === 'function' && typeof document !== 'undefined') {
      threads = createPictureWorkers({
        onPicture: (key, frame) => { acceptFrame(key, frame); ready.add(key); },
        onFail: () => { threads = null; },
      });
      if (!threads.active) threads = null;
    }
  }
  return threads;
}
/** Tests hand in their own workers (or null for none). */
export function setPictureWorkers(pool) { threads = pool; threadsTried = true; }

/** Tests give their own clock and screen frames: { now(), schedule(fn) }; no argument restores the default. */
export function setFrameClock(clock) {
  env = clock === undefined ? browser() : clock;
  generation++;
  ready.clear();
  broken.clear();
  paint = 1;
  clearHeldPoses();
}
/** Forget everything held. A screen frame scheduled before this call does nothing when it fires. */
export function clearHeldPoses() {
  generation++;
  units.clear(); queue.clear(); urgent.clear();
  spent = 0; scheduled = false;
}
export function forgetHeldPose(id) {
  const entry = units.get(id);
  if (!entry) return;
  if (entry.pending) { queue.delete(entry.pending.key); urgent.delete(entry.pending.key); }
  units.delete(id);
}
/** The draw path reports how long a picture took to reach the GPU; cached ones cost next to nothing and are ignored. */
export function notePaintTime(ms) { if (ms > 0.3) paint += (Math.min(ms, 12) - paint) * 0.2; }
export function heldPoseStats() { return { units: units.size, waiting: queue.size + urgent.size }; }

function dropPending(entry) {
  if (!entry.pending) return;
  queue.delete(entry.pending.key);
  urgent.delete(entry.pending.key);
  entry.pending = null;
}

function draw(key) {
  queue.delete(key);
  urgent.delete(key);
  if (isReady(key)) return;
  const start = env.now();
  try { preparePerson(key); ready.add(key); } catch { broken.add(key); /* the draw call meets the same error and reports it */ }
  spent += env.now() - start + paint;
}

function schedule() {
  if (scheduled || !env) return;
  scheduled = true;
  const mine = generation;
  env.schedule(() => { if (mine === generation) nextScreenFrame(); });
}

function nextScreenFrame() {
  scheduled = false;
  frame++;
  spent = 0;
  for (const list of [urgent, queue]) {
    for (const key of list) {
      if (spent >= FRAME_BUDGET_MS) break;
      draw(key);
    }
  }
  for (const [id, unit] of units) {
    if (frame - unit.seen > FORGET_AFTER) { dropPending(unit); units.delete(id); }
  }
  threads?.feed();
  if (units.size > 0 || queue.size > 0 || urgent.size > 0) schedule();
}

const snapshot = (sel) => ({ pose: sel.pose, frame: sel.frame, phase: sel.phase, dir8: sel.dir8, srcDir: sel.srcDir, mirror: sel.mirror, carry: sel.carry, light: sel.light });
/** Steps of 45 degrees between two facings. */
const turn = (a, b) => Math.min((a - b) & 7, (b - a) & 7);

/**
 * The pose to draw for `unit` in this screen frame: `sel` itself, or, while its picture waits for its turn, the
 * pose the unit showed before (with its own facing). Never a picture of another kind, age or team colour, and never
 * older than MAX_LAG_FRAMES: after that the new picture is drawn at once.
 */
export function heldPose(unit, sel, era, team) {
  if (!env || !sel || unit?.id === undefined || unit.id === null) return sel;
  const kind = personKindFor(unit.typeId, unit.id, era);
  const key = kind && personFrameKey(kind, sel, unit, era);
  if (!key) return sel;
  schedule();
  const sig = kind + '|' + era + '|' + team;
  let entry = units.get(unit.id);
  if (entry?.sig !== sig) {
    if (entry) dropPending(entry);
    units.set(unit.id, entry = { sig, shown: null, pending: null, late: null, seen: frame });
  }
  entry.seen = frame;

  // Ready, nothing to hold, a clear turn, or budget left: draw it now.
  const cleared = turn(entry.shown?.dir8 ?? sel.dir8, sel.dir8) > 1;
  const drawn = isReady(key), pool = drawn ? null : pictures();
  let now = drawn || !entry.shown || (!pool && (cleared || spent < FRAME_BUDGET_MS));
  if (!now) {
    if (entry.late === null) entry.late = frame;
    now = pool ? frame - entry.late >= MAX_THREAD_LAG && spent < FRAME_BUDGET_MS : frame - entry.late >= MAX_LAG_FRAMES;
  }
  if (!now) {
    if (entry.pending && isReady(entry.pending.key)) { entry.shown = entry.pending.sel; entry.pending = null; }
    // One picture per unit waits at a time, so every unit gets its turn; a new clip replaces the old wish.
    if (!entry.pending || entry.pending.sel.pose !== sel.pose) {
      dropPending(entry);
      entry.pending = { key, sel: snapshot(sel) };
    }
    if (!pool?.request(entry.pending.key, sel.pose === 'death')) (sel.pose === 'death' ? urgent : queue).add(entry.pending.key);
    const held = personFrameKey(kind, entry.shown, unit, era);
    if (held && isReady(held)) return { ...sel, ...entry.shown };
  }
  dropPending(entry);
  draw(key);
  entry.shown = snapshot(sel);
  entry.late = null;
  return sel;
}
