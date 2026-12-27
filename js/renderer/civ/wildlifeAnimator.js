/**
 * Clip playback for every campaign animal: which clip a state shows, which frame of it, and which way it faces.
 * Walk, run and stalk frames follow the distance covered on screen, so feet do not slide; other clips follow time.
 * Pure data in, renderer-local records out: no DOM, no clock, no game state.
 */
import { WILDLIFE_CLIPS, DEAD_KINDS } from './wildlifeClips.js';
import { PIXEL_UNITS, pixelRows } from './pixelSprites.js';

/** Art pixels covered on screen by one full cycle of [walk, run, stalk]: frames times the distance a planted foot moves back per frame. */
const STRIDE = {
  lion: [16, 36, 9], lioness: [16, 40, 9], tiger: [16, 38, 9], tigress: [16, 40, 9], cub: [8, 23, 8],
  deer: [12, 28, 12], fawn: [8, 20, 8], gazelle: [12, 32, 12], boar: [12, 28, 12], piglet: [10, 20, 10],
  fox: [8, 28, 9], bear: [12, 28, 12], rabbit: [10, 24, 10], heron: [12, 14, 12], duck: [11, 14, 11],
  bird: [10, 18, 10], wolf: [12, 28, 9], dog: [10, 24, 9], sheep: [10, 22, 10], horse: [14, 34, 12],
  ox: [14, 28, 12], mammoth: [18, 34, 14], bison: [14, 30, 12], fish: [10, 18, 10],
  crocodile: [12, 24, 9], vulture: [10, 20, 10], hyena: [12, 26, 9], snake: [10, 18, 10], monkey: [10, 22, 9],
};
const GAIT = { walk: 0, run: 1, stalk: 2 };
/** Time-driven clips: frames per second, and extra seconds the first frame is held in every cycle. */
const TIMING = {
  idle: [5, 1.5], graze: [4, 0.6], eat: [6, 0], alert: [3, 0.9], sit: [2, 2.2], sleep: [1, 0.6], play: [8, 0],
  pet: [5, 0], fly: [11, 0], attack: [10, 0], death: [8, 0],
};
const ONCE = new Set(['attack', 'death']);
/** Clips that start at once; the others wait until the current clip has been seen for a moment. */
const URGENT = new Set(['attack', 'eat', 'death', 'dead', 'run', 'alert', 'fly']);
const MIN_HOLD = 0.25; // seconds
const TURN_WAIT = 0.1, TURN_GAP = 0.4; // seconds a new direction must last, and the least time between two turns
const MAX_CYCLE_STEP = 0.19; // at high game speed legs run at most 1.5 frames per picture, else they seem to go backwards

/** What to show when a clip or frame is not drawn: the nearest pose first, always ending at `idle`. */
const FALLBACK = {
  run: ['walk'], stalk: ['walk'], play: ['sit'], eat: ['graze'], sleep: ['sit'], fly: ['walk'], death: ['dead'], dead: ['death'],
};
/** Species that must never show a grazing pose or fall back to grazing (predators, scavengers, non-grazers). */
export const NO_GRAZE_KINDS = Object.freeze(new Set([
  'fox', 'bear', 'lion', 'lioness', 'tiger', 'tigress', 'cub',
  'wolf', 'hyena', 'crocodile', 'vulture', 'snake', 'dog', 'fish', 'monkey', 'bird',
]));

export function hasClip(kind, clip) { return !!WILDLIFE_CLIPS[kind]?.[clip] || (clip === 'dead' && DEAD_KINDS.includes(kind)); }
export function canGraze(kind) { return !NO_GRAZE_KINDS.has(kind) && hasClip(kind, 'graze'); }
export function clipFrames(kind, clip) { return WILDLIFE_CLIPS[kind]?.[clip] || 1; }
export function isGait(clip) { return clip in GAIT; }
/** Seconds a clip takes to play once. */
export function clipSeconds(kind, clip) { return clipFrames(kind, clip) / TIMING[clip][0]; }
export function strideOf(kind, clip) { return STRIDE[kind]?.[GAIT[clip]] || 14; }

/** Art pixels between two tile positions as seen on screen (64 x 32 isometric tiles). */
export function screenPixels(dx, dy) { return Math.hypot((dx - dy) * 32, (dx + dy) * 16) / PIXEL_UNITS; }

/* ---- sprite keys ---- */
const resolved = new Map();

/** Names to try for a frame, best first. */
function candidates(kind, clip, frame) {
  const noGraze = NO_GRAZE_KINDS.has(kind);
  const start = noGraze && clip === 'graze' ? 'idle' : clip;
  const order = [start], out = [];
  for (const c of order) for (const next of FALLBACK[c] || []) {
    if (noGraze && next === 'graze') continue;
    if (!order.includes(next)) order.push(next);
  }
  for (const c of [...order, 'idle', 'walk', 'fly']) {
    if (noGraze && c === 'graze') continue;
    if (c === 'dead') { out.push('dead'); continue; }
    const n = clipFrames(kind, c), f = clip === 'dead' ? n - 1 : Math.max(0, frame) % n;
    out.push(c + f);
    if (n > 4) out.push(c + (f % 4)); // art with a four-step cycle
    out.push(c, c + 0); // art with a single picture
  }
  return out;
}

/** Key of the frame, or of the nearest one that is drawn. Checked once per frame name; nothing goes to the atlas here. */
export function spriteKey(kind, clip, frame = 0, antlers = false) {
  const tail = kind === 'deer' ? (antlers ? ':1' : ':0') : '';
  const want = kind + ':' + (clip === 'dead' ? clip : clip + frame) + tail;
  let key = resolved.get(want);
  if (key) return key;
  key = want;
  for (const pose of candidates(kind, clip, frame)) {
    if (!pixelRows(kind + ':' + pose + tail)) continue;
    key = kind + ':' + pose + tail;
    break;
  }
  resolved.set(want, key);
  return key;
}

/* ---- playback ---- */
/** @param {number} seed 0..1, shifts timing so a group does not move in step */
export function createAnim(kind, seed = 0, face = 1) {
  return { kind, seed, clip: 'idle', frame: 0, t: seed * 7, age: 9, phase: seed, done: false, face: face < 0 ? -1 : 1, turnWait: 0, turnAge: 9, drift: 0, still: 0 };
}

function loopFrame(kind, clip, t, seed) {
  const n = clipFrames(kind, clip), [fps, hold] = TIMING[clip] || TIMING.idle;
  const cycle = n / fps + hold * (0.7 + seed * 0.6);
  const u = ((t % cycle) + cycle) % cycle;
  return Math.max(0, n - 1 - Math.floor((cycle - u) * fps - 1e-9)); // the hold falls on frame 0
}

function canSwitch(an, want) {
  if (an.clip === 'dead') return false;
  if (an.clip === 'death' && !an.done) return false;
  if (URGENT.has(want)) return true;
  if (ONCE.has(an.clip)) return an.done;
  return an.age >= MIN_HOLD;
}

/**
 * Advance one animal.
 * @param {object} an record from createAnim
 * @param {string} want clip the animal should show
 * @param {number} dt seconds of game time; 0 (paused) leaves everything as it is
 * @param {number} px art pixels moved on screen since the last call
 * @param {number} face -1 left, 1 right, 0 keep
 * @param {number} progress 0..1 position inside a one-shot clip when the caller knows it, else -1
 */
export function stepAnim(an, want, dt, px = 0, face = 0, progress = -1) {
  if (!(dt > 0)) return an;
  if (want === 'graze' && NO_GRAZE_KINDS.has(an.kind)) want = 'idle';
  an.age += dt;
  if (want !== an.clip && canSwitch(an, want)) {
    if (!(isGait(want) && isGait(an.clip))) an.t = ONCE.has(want) ? -dt : an.seed * 7; // gaits share one leg phase
    an.clip = want;
    an.age = 0;
    an.done = false;
  }
  const { kind, clip } = an, n = clipFrames(kind, clip);
  if (isGait(clip)) {
    an.phase = (an.phase + Math.min(MAX_CYCLE_STEP, px / strideOf(kind, clip))) % 1;
    an.frame = Math.min(n - 1, Math.floor(an.phase * n + 1e-9));
  } else if (ONCE.has(clip)) {
    const len = clipSeconds(kind, clip);
    an.t = progress >= 0 && clip === want ? Math.min(1, progress) * len : an.t + dt;
    an.frame = Math.min(n - 1, Math.floor((an.t / len) * n + 1e-9));
    if (an.t >= len) an.done = true;
  } else {
    an.t += dt * (0.9 + an.seed * 0.2);
    an.frame = clip === 'dead' ? 0 : loopFrame(kind, clip, an.t, an.seed);
  }
  if (clip !== 'death' && clip !== 'dead') turnTo(an, face, dt, clip === 'attack');
  return an;
}

function turnTo(an, face, dt, now) {
  an.turnAge += dt;
  if (!face || face === an.face) { an.turnWait = 0; return; }
  an.turnWait += dt;
  if (!now && (an.turnWait < TURN_WAIT || an.turnAge < TURN_GAP)) return;
  an.face = face;
  an.turnWait = an.turnAge = 0;
}

/** Facing from movement: the smoothed sideways screen speed, 0 while it is too small to tell. */
export function driftFace(an, dx, dy, dt) {
  if (dt > 0) an.drift += (((dx - dy) * 32) / PIXEL_UNITS / dt - an.drift) * Math.min(1, dt * 12);
  return Math.abs(an.drift) < 2.5 ? 0 : an.drift > 0 ? 1 : -1;
}

/* ---- simulated animals ---- */
export const ATTACK_TICKS = 24, SWIPE_TICKS = 18;
const REST_TICKS = 240; // one step of the lists below; an animal sits down first, tired, and lies down later
const RESTING = ['sit', 'sleep', 'sleep', 'sleep'], CUB_RESTING = ['sit', 'play', 'sleep', 'play'], CAT_CALM = ['idle', 'sit', 'idle', 'idle'];

/** Clip for the state of a simulated animal. `beat` counts slow steps of a few seconds, for variety while it rests. */
export function clipForState(kind, d, beat = 0) {
  const cat = hasClip(kind, 'sit'), pick = (list) => list[beat & 3];
  if (d.state === 'rest' && Number.isFinite(d.stateTicks)) beat = Math.floor(d.stateTicks / REST_TICKS);
  if (d.dead || d.state === 'dead') return 'dead';
  if (d.defensiveSwipeTicks > 0 && hasClip(kind, 'attack')) return 'attack';
  if (kind === 'fish') {
    if (d.state === 'flee' || d.state === 'chase' || d.state === 'attack') return 'jump';
    return d.state === 'walk' || beat % 3 !== 0 ? 'swim' : 'idle';
  }
  if (kind === 'snake') {
    if (d.state === 'attack') return 'attack';
    return d.state === 'walk' || d.state === 'flee' || d.state === 'chase' ? 'slither' : 'idle';
  }
  if (kind === 'vulture') {
    if (d.state === 'eat') return 'eat';
    if (d.state === 'flee' || d.state === 'chase' || d.state === 'walk') return 'fly';
    return beat % 3 === 0 ? 'idle' : 'fly';
  }
  if (kind === 'monkey') {
    if (d.state === 'eat') return 'steal';
    if (d.state === 'rest') return beat % 2 === 0 ? 'climb' : 'idle';
  }
  if (kind === 'dog') {
    if (d.state === 'rest' || d.state === 'graze') return beat % 3 === 0 ? 'play' : beat % 2 === 0 ? 'sit' : 'idle';
    if (d.state === 'attack') return 'play';
  }
  switch (d.state) {
    case 'flee': case 'chase': return hasClip(kind, 'run') ? 'run' : 'walk';
    case 'walk': return hasClip(kind, 'walk') ? 'walk' : 'idle';
    case 'stalk': return hasClip(kind, 'stalk') ? 'stalk' : 'walk';
    case 'attack': return hasClip(kind, 'attack') ? 'attack' : hasClip(kind, 'play') ? 'play' : 'idle';
    case 'eat': return hasClip(kind, 'eat') ? 'eat' : canGraze(kind) ? 'graze' : 'idle';
    case 'alert': return hasClip(kind, 'alert') ? 'alert' : 'idle';
    case 'rest': return kind === 'cub' ? pick(CUB_RESTING) : cat ? pick(RESTING) : 'idle';
    case 'graze': return cat ? pick(CAT_CALM) : canGraze(kind) ? (beat % 3 === 0 ? 'idle' : 'graze') : 'idle';
    default: return 'idle';
  }
}

/** Where a one-shot clip stands according to the simulation, or -1 when it does not say. */
export function attackProgress(d) {
  if (d.defensiveSwipeTicks > 0) return 1 - Math.min(SWIPE_TICKS, d.defensiveSwipeTicks) / SWIPE_TICKS;
  return d.state === 'attack' && Number.isFinite(d.stateTicks) ? Math.min(1, d.stateTicks / ATTACK_TICKS) : -1;
}

/**
 * Advance a simulated animal that moved by (dx, dy) tiles on screen since the last call.
 * @param {number} clock game seconds
 * @param {number} aim -1 / 1 when it faces a target, else 0
 */
export function stepSimAnim(an, d, dt, dx, dy, clock, aim = 0) {
  if (!(dt > 0)) return an;
  const px = screenPixels(dx, dy), speed = px / dt;
  let want = clipForState(an.kind, d, Math.floor(clock / 9 + an.seed * 11));
  if (want === 'dead' && an.clip !== 'dead' && hasClip(an.kind, 'death') && !(an.clip === 'death' && an.done)) want = 'death';
  an.still = speed < 1 ? an.still + dt : 0;
  if (isGait(want)) { if (an.still > 0.25 && want !== 'stalk') want = 'idle'; } // blocked: no walking on the spot; a stalking cat stays crouched
  else if (!URGENT.has(want) && isGait(an.clip) && speed > 5) want = an.clip; // still rolling to a stop
  const moving = driftFace(an, dx, dy, dt);
  return stepAnim(an, want, dt, px, aim || (isGait(want) ? moving : 0) || (d.screenFace < 0 ? -1 : 1), want === 'attack' ? attackProgress(d) : -1);
}
