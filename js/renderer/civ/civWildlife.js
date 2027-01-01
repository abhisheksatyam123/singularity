/**
 * Wildlife of the campaign world (render-only).
 *
 * Deer, lions and tigers are REAL simulation entities (`state.civGame`, js/simulation/civ/economy/civHerds.js): this
 * module draws them at their simulated positions, smoothed between ticks, with the clip that fits their state.
 * All other animals and the circling birds are decorative: placed from tile coordinates (ambientPlacement.js), moved by
 * ambientWildlife.js and kept per map in renderer-local memory. Nothing here ever writes to game state.
 *
 * Everything follows a clock taken from the simulation tick, so animals stop when the game is paused.
 */

import { drawPixelSprite } from './pixelSprites.js';
import { wildlifePetElapsed } from '../../input/wildlifePet.js';
import { appendGarden } from './gardenWildlife.js';
import { BLOCK, blockKind, buildRects, buildingNear, clamp, createHerd, findBlockAnchor, findShoreAnchor, hash01, isGrazeTile } from './ambientPlacement.js';
import { collectThreats, createEnv, updateHerd } from './ambientWildlife.js';
import { clipFrames, clipForState, createAnim, hasClip, spriteKey, stepSimAnim } from './wildlifeAnimator.js';

const TAU = Math.PI * 2;
// The app owns audio; the renderer only reports transitions in the primary view.
let soundSink = null;
export function setWildlifeSoundSink(sink) { soundSink = sink; }

const TICKS_PER_SECOND = 40; // BASE_TPS in js/ui/core/loop.js, game speed 1
const CLOCK_JUMP = 1.5; // game seconds; a longer gap (load, long pause of drawing) starts all playback afresh
const KEEP_TILES = 14; // groups are forgotten this far outside the picture
// Decorative-herd LOD (render-only scheduling; game state is never touched).
// Distances are Chebyshev tiles from the visible tileBounds rectangle to the
// herd anchor. show() already draws animals up to SHOW_TILES outside the view,
// so HOT covers that plus a safety margin; WARM is a wider offscreen margin
// updated at low frequency; beyond that herds sleep until approached again.
export const SHOW_TILES = 3;
export const HOT_TILES = 5; // fully live: within SHOW_TILES + 2 tiles of view
export const WARM_TILES = 10; // low-frequency offscreen updates up to here
export const WARM_INTERVAL = 0.25; // game seconds between warm updates (~4 Hz)
export const WARM_MAX_STEP = 0.25; // seconds simulated per warm update: no catch-up bursts
const LOD_HYSTERESIS = 2; // tiles; a tier is kept until this far past its boundary


/** Tile distance from a point to the view rectangle (0 when inside). */
export function viewDistanceTiles(x, y, tb) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !tb) return Infinity;
  const dx = Math.max(tb.minTx - x, 0, x - tb.maxTx), dy = Math.max(tb.minTy - y, 0, y - tb.maxTy);
  return Math.max(dx, dy);
}
export function herdViewDistance(herd, tb) {
  let dist = viewDistanceTiles(herd?.anchorX, herd?.anchorY, tb);
  // A fleeing member may have crossed the viewport boundary ahead of its anchor.
  if (dist > SHOW_TILES && herd) for (const a of herd.animals) dist = Math.min(dist, viewDistanceTiles(a.x, a.y, tb));
  return dist;
}

/**
 * Tier for a distance, with hysteresis around the tier the herd already has so
 * a camera resting on a boundary does not flap between update rates.
 * Pure: `current` is only read.
 */
export function lodTierForDistance(dist, current) {
  if (!Number.isFinite(dist)) return 'asleep';
  if (current === 'hot') return dist <= HOT_TILES + LOD_HYSTERESIS ? 'hot' : dist <= WARM_TILES + LOD_HYSTERESIS ? 'warm' : 'asleep';
  if (current === 'warm') return dist <= HOT_TILES - LOD_HYSTERESIS ? 'hot' : dist <= WARM_TILES + LOD_HYSTERESIS ? 'warm' : 'asleep';
  return dist <= HOT_TILES - LOD_HYSTERESIS ? 'hot' : dist <= WARM_TILES - LOD_HYSTERESIS ? 'warm' : 'asleep';
}

/** Deterministic stagger in [0, interval) for a herd key, so warm herds do not all update on the same frame. */
export function lodPhase(key, interval = WARM_INTERVAL) {
  const h = Math.imul((key | 0) ^ 0x9e3779b9, 2654435761) >>> 0;
  return (h / 4294967296) * interval;
}

/**
 * Advance one herd's LOD schedule by `dt` game seconds.
 * Returns the seconds to simulate this frame (0 = stay asleep / not due).
 * Entering a tier clears any accumulated time and hot/warm steps are capped,
 * so waking never produces a catch-up jump; leaving the view likewise drops
 * stale time instead of banking it. State lives on the render-local herd.
 */
export function advanceHerdLod(herd, dt, tb) {
  if (!herd || !(dt > 0)) return 0;
  const tier = lodTierForDistance(herdViewDistance(herd, tb), herd._lodTier);
  if (tier !== herd._lodTier) {
    herd._lodTier = tier;
    herd._lodAcc = tier === 'warm' ? -lodPhase(herd.key) : 0; // fresh/staggered start, no catch-up
  }
  if (tier === 'asleep') { herd._lodAcc = 0; return 0; }
  if (tier === 'hot') { herd._lodAcc = 0; return dt; }
  herd._lodAcc = (herd._lodAcc || 0) + dt;
  if (herd._lodAcc < WARM_INTERVAL) return 0;
  const step = Math.min(herd._lodAcc, WARM_MAX_STEP);
  herd._lodAcc = 0; // excess time is dropped, never replayed as a burst
  return step;
}
const HIGH_FLIGHT = 8; // world units above ground from which a bird is drawn over the trees

/** @type {WeakMap<object, object>} */
const WORLD_CACHE = new WeakMap();

function ensureWorld(map) {
  let world = WORLD_CACHE.get(map);
  if (!world) {
    const herds = new Map();
    world = {
      herds, flocks: new Map(), sim: new Map(), blocks: new Map(), env: createEnv(map, herds), wall: -1, clock: -1, frame: 0,
      seed: (Math.imul(map.width | 0, 2654435761) ^ Math.imul(map.height | 0, 40503)) | 0,
    };
    WORLD_CACHE.set(map, world);
  }
  return world;
}

/** Decorative groups now alive on a map, for tests and debugging. */
export function ambientHerds(map) { return [...(WORLD_CACHE.get(map)?.herds.values() || [])]; }

/** Advance the smooth game clock towards the current tick and return the seconds that passed; 0 while paused. */
function tickClock(world, tick, wall) {
  const gone = world.wall < 0 ? 0 : clamp(wall - world.wall, 0, 0.25);
  world.wall = wall;
  const now = Number.isFinite(tick) ? tick / TICKS_PER_SECOND : wall, gap = now - world.clock;
  if (world.clock < 0 || gap < 0 || gap > CLOCK_JUMP) {
    world.clock = now;
    world.sim.clear();
    return 0;
  }
  const dt = gap < 0.002 ? gap : gap * (1 - Math.exp(-gone * 12));
  world.clock += dt;
  return dt;
}

/* ---- sprite keys ---- */
/** Pure: pixel sprite key of any ground animal (see pixelSprites.js). `clip` and `frame` come from playback; without them the plain fields decide. */
export function wildlifePixelKey(a) {
  const kind = a.species || a.kind || 'deer', antlers = !!a.antlers;
  if (kind === 'peacock' || kind === 'squirrel') return kind + ':' + (a.clip || 'idle') + (a.frame || 0);
  if (a.clip) return spriteKey(kind, a.clip, a.frame || 0, antlers);
  if (Number.isFinite(a.petElapsed) && !a.dead && hasClip(kind, 'pet')) return spriteKey(kind, 'pet', Math.floor(a.petElapsed * 5) % clipFrames(kind, 'pet'), antlers);
  const state = a.state || (a.flee ? 'flee' : a.moveBlend > 0.5 ? 'walk' : a.grazeAmt > 0.5 ? 'graze' : 'idle');
  const clip = clipForState(kind, a.state ? a : { ...a, state }, Math.floor((Number(a.timeSec) || 0) / 4 + (Number(a.seed) || 0) * 13));
  const cycle = (Number(a.gait) || 0) / TAU;
  return spriteKey(kind, clip, Math.floor((cycle - Math.floor(cycle)) * clipFrames(kind, clip)) % clipFrames(kind, clip), antlers);
}

/** Draw one ground animal from the depth-sorted drawList, on the pixel-scaled GPU layer when `gi` is given. */
export function drawCivWildlife(gi, sx, sy, zoom, a) {
  if (!gi || !a || !(zoom > 0)) return;
  drawPixelSprite(gi, wildlifePixelKey(a), sx, sy + (3 - (a.alt || 0)) * zoom, zoom, { flip: a.face < 0, shadow: !(a.alt > 0) });
}

/* ---- simulated animals ---- */
/** Side on which the target of a fight or a meal lies: -1, 1, or 0 when there is none. */
function aimOf(d, game) {
  if (d.defensiveSwipeTicks > 0) return d.swipeFace < 0 ? -1 : d.swipeFace > 0 ? 1 : 0;
  if (d.preyId == null || (d.state !== 'attack' && d.state !== 'eat')) return 0;
  for (const p of game) {
    if (!p || p.id !== d.preyId) continue;
    const side = p.x - d.x - (p.y - d.y);
    return Math.abs(side) < 0.05 ? 0 : side > 0 ? 1 : -1;
  }
  return 0;
}

/** Bring the records of all simulated animals up to date: smoothed position, clip, frame, facing. */
function updateSimAnimals(world, game, dt, wall) {
  world.frame++;
  const ease = 1 - Math.exp(-dt * 10);
  for (const d of game) {
    if (!d || !Number.isFinite(d.x) || !Number.isFinite(d.y)) continue;
    const dead = d.state === 'dead' || !(d.hp > 0);
    let r = world.sim.get(d.id);
    if (!r) {
      const kind = d.species || 'deer', seed = Number.isFinite(d.seed01) ? d.seed01 : hash01(d.id, 7, world.seed);
      r = { id: d.id, kind, x: d.x, y: d.y, antlers: d.antlers === true, anim: createAnim(kind, seed, d.screenFace), clip: 'idle', frame: 0, face: 1, seen: 0 };
      if (dead) r.anim.clip = 'dead'; // already dead when first seen: no death scene
      else stepSimAnim(r.anim, d, 1e-3, 0, 0, world.clock);
      world.sim.set(d.id, r);
    }
    r.seen = world.frame;
    r.state = d.state;
    let dx = (d.x - r.x) * ease, dy = (d.y - r.y) * ease;
    if (Math.hypot(d.x - r.x, d.y - r.y) > 3) { r.x = d.x; r.y = d.y; dx = dy = 0; }
    r.x += dx; r.y += dy;
    stepSimAnim(r.anim, d, dt, dx, dy, world.clock, dead ? 0 : aimOf(d, game));
    const { clip } = r.anim, pet = dead || clip === 'run' || clip === 'attack' ? null : wildlifePetElapsed(d, wall);
    r.clip = pet === null ? clip : 'pet';
    r.frame = pet === null ? r.anim.frame : Math.floor(pet * 5) % clipFrames(r.kind, 'pet');
    r.face = r.anim.face;
  }
  for (const [id, r] of world.sim) if (r.seen !== world.frame) world.sim.delete(id);
}

/* ---- circling birds ---- */
const BIRD_BLOCK = 8;
const BIRD_BLOCK_CHANCE = 0.5;
const FLAP_FPS = 11, FLAP_TIME = 18 / FLAP_FPS; // three wing beats, then a glide
const GLIDE_FRAME = 2; // wings level; a beat starts and ends there
const ARRIVE_TIME = 7, ARRIVE_TILES = 26;

function ensureFlock(world, key, bx, by, x, y) {
  let flock = world.flocks.get(key);
  if (flock) return flock;
  const seed = world.seed, h1 = hash01(bx, by, seed ^ 0x5151), h2 = hash01(bx, by, seed ^ 0x6262), h3 = hash01(bx, by, seed ^ 0x7373);
  const birds = [];
  for (let i = 0; i < 1 + Math.floor(h2 * 3); i++) {
    const r1 = hash01(x + i * 7, y + i * 3, seed ^ 0x8181), r2 = hash01(x + i * 5, y + i * 11, seed ^ 0x9191);
    birds.push({ phase: r1 * TAU, radius: 1.3 + r2 * 2.1, spin: (r1 > 0.5 ? 1 : -1) * (0.28 + r2 * 0.22), alt: 23 + r1 * 15, beat: r2 * 7, glide: 1 + r1 * 1.8 });
  }
  flock = { cx: x, cy: y, birds, period: 32 + h1 * 16, stay: 18 + h3 * 7, offset: h2 * 40, from: h1 * TAU };
  world.flocks.set(key, flock);
  return flock;
}

/** Sideways and downward tile position of a bird: it arrives from afar, circles, and leaves the same way. */
function birdAt(flock, b, t, local, out) {
  const far = Math.max(0, 1 - Math.min(local, flock.stay - local) / ARRIVE_TIME) ** 1.5 * ARRIVE_TILES, ang = b.phase + t * b.spin;
  const side = local < flock.stay / 2 ? 0 : 2.2; // leaves in another direction
  out.x = flock.cx + Math.cos(ang) * b.radius + Math.cos(flock.from + side) * far;
  out.y = flock.cy + Math.sin(ang) * b.radius * 0.8 + Math.sin(flock.from + side) * far;
}

/** Frame of the flight clip: a few full wing beats, then a glide on spread wings. */
export function birdFrame(b, t) {
  const u = (t + b.beat) % (FLAP_TIME + b.glide);
  return u < FLAP_TIME ? (Math.floor(u * FLAP_FPS + 1e-9) + GLIDE_FRAME + 1) % 6 : GLIDE_FRAME;
}

const here = { x: 0, y: 0 }, next = { x: 0, y: 0 };
function appendFlocks(world, out, view) {
  const { map, rects } = world.env, { tileBounds: tb, project, zoom, viewW, viewH } = view, seed = world.seed, t = world.clock;
  for (let by = Math.floor(tb.minTy / BIRD_BLOCK); by <= Math.floor(tb.maxTy / BIRD_BLOCK); by++) {
    for (let bx = Math.floor(tb.minTx / BIRD_BLOCK); bx <= Math.floor(tb.maxTx / BIRD_BLOCK); bx++) {
      if (hash01(bx, by, seed ^ 0x4848) >= BIRD_BLOCK_CHANCE) continue;
      const x = bx * BIRD_BLOCK + Math.floor(hash01(bx, by, seed ^ 0x5959) * BIRD_BLOCK), y = by * BIRD_BLOCK + Math.floor(hash01(bx, by, seed ^ 0x6a6a) * BIRD_BLOCK);
      if (x < 1 || y < 1 || x >= map.width - 1 || y >= map.height - 1 || !isGrazeTile(map, x, y) || buildingNear(rects, x, y, 36)) continue;
      const c = project(x, y);
      if (!c || c.x < -246 * zoom || c.x > viewW + 246 * zoom || c.y < -250 * zoom || c.y > viewH + 210 * zoom) continue;
      const flock = ensureFlock(world, by * 4096 + bx, bx, by, x, y), local = (t + flock.offset) % flock.period;
      if (local > flock.stay) continue;
      for (const b of flock.birds) {
        birdAt(flock, b, t, local, here);
        birdAt(flock, b, t + 0.05, local + 0.05, next);
        const sp = project(here.x, here.y);
        if (!sp || !Number.isFinite(sp.x) || !Number.isFinite(sp.y)) continue;
        const sy = sp.y - (b.alt + Math.sin(t * 1.3 + b.beat) * 1.6) * zoom;
        if (sp.x < -20 * zoom || sp.x > viewW + 20 * zoom || sy < -20 * zoom || sy > viewH + 20 * zoom) continue;
        out.push({ key: spriteKey('bird', 'fly', birdFrame(b, t)), sx: sp.x, sy, pivotY: 0.5, flip: next.x - here.x < next.y - here.y });
      }
    }
  }
}

/* ---- decorative groups ---- */
/** Create the groups of the blocks in view that have none yet. */
function settleBlocks(world, game, view) {
  const { map, rects } = world.env, { tileBounds: tb, project, zoom, viewW, viewH } = view, { seed, blocks, herds } = world;
  for (let by = Math.floor(tb.minTy / BLOCK); by <= Math.floor(tb.maxTy / BLOCK); by++) {
    for (let bx = Math.floor(tb.minTx / BLOCK); bx <= Math.floor(tb.maxTx / BLOCK); bx++) {
      const key = by * 4096 + bx;
      if (herds.has(key)) continue;
      let kinds = blocks.get(key);
      if (kinds === undefined) {
        const shore = blockKind(bx, by, seed, true), land = blockKind(bx, by, seed, false);
        blocks.set(key, kinds = shore || land ? { shore, land } : null);
      }
      if (!kinds) continue;
      // Shore animals first; a block without a shore may hold land animals.
      let kind = kinds.shore, spot = kind && findShoreAnchor(map, bx, by, rects);
      if (!spot) { kind = kinds.land; spot = kind && findBlockAnchor(map, bx, by, seed, rects); }
      if (!spot) continue;
      const p = project(spot.x, spot.y);
      if (!p || p.x < -216 * zoom || p.x > viewW + 216 * zoom || p.y < -220 * zoom || p.y > viewH + 140 * zoom) continue;
      if (game.some((d) => d && Math.hypot(d.homeX - spot.x, d.homeY - spot.y) < 6)) continue; // the grounds of deer and cats
      herds.set(key, createHerd(key, kind, spot.x, spot.y, seed, map, rects));
    }
  }
}

function forgetFar(list, tb, xOf, yOf) {
  for (const [key, it] of list) {
    const x = it[xOf], y = it[yOf];
    if (x < tb.minTx - KEEP_TILES || x > tb.maxTx + KEEP_TILES || y < tb.minTy - KEEP_TILES || y > tb.maxTy + KEEP_TILES) list.delete(key);
  }
}

/* Reused between pictures. */
const pool = [], shown = [];
function show(a, view) {
  const { tileBounds: tb, project, zoom, viewW, viewH } = view;
  if (a.x < tb.minTx - SHOW_TILES || a.x > tb.maxTx + SHOW_TILES || a.y < tb.minTy - SHOW_TILES || a.y > tb.maxTy + SHOW_TILES) return;
  const p = project(a.x, a.y);
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
  if (p.x < -56 * zoom || p.x > viewW + 56 * zoom || p.y < -80 * zoom || p.y > viewH + 40 * zoom) return;
  const it = pool[shown.length] || (pool[shown.length] = { a: null, sx: 0, sy: 0 });
  it.a = a; it.sx = p.x; it.sy = p.y;
  shown.push(it);
}

/**
 * Append visible animals to `drawList` and return those in the air, to be drawn above the depth-sorted layer.
 *
 * @param {object} state
 * @param {Array} drawList
 * @param {object} opts camera, tileBounds, viewW, viewH, zoom, timeSec (real seconds), units, buildings, project(tx, ty)
 * @returns {Array}
 */
export function appendCivWildlife(state, drawList, opts) {
  const map = state?.map;
  if (state?.history10k?.enabled !== true || !map?.tiles) return [];
  const { camera, tileBounds, project } = opts || {};
  if (!camera || !tileBounds || typeof project !== 'function') return [];
  const view = { tileBounds, project, zoom: opts.zoom || camera.zoom || 1, viewW: opts.viewW || 1280, viewH: opts.viewH || 720 };
  const timeSec = Number.isFinite(opts.timeSec) ? opts.timeSec : 0;
  const game = Array.isArray(state.civGame) ? state.civGame : [];

  const world = ensureWorld(map), { env, herds } = world;
  const dt = tickClock(world, state.tick, timeSec);
  const playing = soundSink && dt > 0 && world.lastTick !== state.tick;
  world.lastTick = state.tick;
  env.rects = buildRects(opts.buildings);
  env.onScreen = (x, y) => { const p = project(x, y); return !!p && p.x > -40 && p.x < view.viewW + 40 && p.y > -40 && p.y < view.viewH + 40; };
  forgetFar(herds, tileBounds, 'anchorX', 'anchorY');
  forgetFar(world.flocks, tileBounds, 'cx', 'cy');
  // Among thousands of units, who is near and which grounds are free is looked up every few pictures.
  const crowd = (opts.units?.length || 0) > 1000, look = !crowd || (world.looks = (world.looks || 0) + 1) % 4 === 1;
  if (look) settleBlocks(world, game, view);

  shown.length = 0;
  let collected = !look && env.threatLen > 0;
  for (const herd of herds.values()) {
    const step = advanceHerdLod(herd, dt, tileBounds);
    if (step > 0) {
      if (!collected) { collectThreats(env, opts.units, game); collected = true; }
      updateHerd(herd, env, step);
    }
    for (const a of herd.animals) if (a.state !== 'gone' && (a.alt > 0 || !buildingNear(env.rects, a.x, a.y))) show(a, view);
  }
  updateSimAnimals(world, game, dt, timeSec);
  for (const r of world.sim.values()) show(r, view);

  const air = [];
  appendGarden(world, view, opts.buildings, air, show, opts.nightAlpha || 0);
  for (const { a, sx, sy } of shown) {
    if (sx >= 0 && sx <= view.viewW && sy >= 0 && sy <= view.viewH) {
      const raw = String(a.clip || (a.state === 'pounce' ? 'attack' : a.state) || 'idle').toLowerCase().replace(/\d+$/, '');
      const activity = raw === 'pounce' || raw === 'chase' ? 'attack' : raw === 'rest' ? 'sleep' : raw === 'look' ? 'alert' : raw;
      const seenPrev = a.soundFrame === world.frame - 1;
      const changed = seenPrev && a.soundActivity !== activity;
      const frameNow = Number.isFinite(a.frame) ? a.frame : -1;
      const loopHit = seenPrev && frameNow !== a.soundClipFrame && (
        (activity === 'walk' || activity === 'run' || activity === 'fly' || activity === 'swim' || activity === 'slither' || activity === 'climb') && (frameNow === 0 || frameNow === 4) ||
        (activity === 'graze' || activity === 'eat' || activity === 'stalk' || activity === 'play' || activity === 'pet' || activity === 'dance' || activity === 'sleep') && frameNow === 0
      );
      if (playing && (changed || loopHit) && activity !== 'gone' && activity !== 'hidden' && !(activity === 'dead' && !seenPrev)) {
        const mapped = activity === 'dead' ? 'death' : activity;
        soundSink({ species: a.kind, activity: mapped, clip: a.clip, id: a.id ?? a.kind, x: a.x, y: a.y });
      }
      a.soundFrame = world.frame;
      a.soundActivity = activity;
      a.soundClipFrame = frameNow;
    }
    if (a.alt > HIGH_FLIGHT) air.push({ key: wildlifePixelKey(a), sx, sy: sy + (3 - a.alt) * view.zoom, pivotY: 1, flip: a.face < 0 });
    else drawList.push({ kind: 'wildlife', depth: a.x + a.y, depthX: a.x, depthY: a.y, sx, sy, animal: a, timeSec });
  }
  appendFlocks(world, air, view);
  if (playing && world.clock >= (world.nextCall ?? 4)) {
    const flier = air.find(b => b.sx >= 0 && b.sx <= view.viewW && b.sy >= 0 && b.sy <= view.viewH && (
      b.key.startsWith('parrot:') || b.key.startsWith('bird:') || b.key.startsWith('vulture:') ||
      b.key.startsWith('duck:') || b.key.startsWith('heron:') || b.key.startsWith('butterfly:') || b.key.startsWith('firefly:')
    ));
    if (flier) {
      const sp = flier.key.split(':')[0];
      const act = (sp === 'butterfly' || sp === 'firefly') ? 'fly' : (hash01(world.frame, 5, world.seed) < 0.3 ? 'fly' : 'call');
      soundSink({ species: sp, activity: act, id: sp + ':air' });
    }
    world.nextCall = world.clock + (flier ? 9 + hash01(world.frame, 3, world.seed) * 12 : 2);
  }
  return air;
}

/** Draw the animals in the air above the depth-sorted world layer. */
export function drawCivWildlifeBirds(gi, birds, zoom) {
  if (!gi || !Array.isArray(birds) || !(zoom > 0)) return;
  for (const b of birds) drawPixelSprite(gi, b.key, b.sx, b.sy, zoom, { shadow: false, alpha: b.alpha ?? 1, pivotY: b.pivotY, flip: b.flip });
}
