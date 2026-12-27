/**
 * Where the decorative animals of the campaign live: species table, ground checks and deterministic groups per map block.
 * Placement depends only on the map, so the same world always holds the same animals. Reads game state, never writes it.
 */
import { createAnim } from './wildlifeAnimator.js';

const TAU = Math.PI * 2;
const BUILDING_CLEARANCE_SQ = 6.05 ** 2;
export const BLOCK = 4;
/**
 * chance per 4x4-tile block, group size, speeds in tiles/s, accel and brake in tiles/s², turn in rad/s,
 * `see`: tiles at which a person is noticed, `run`: tiles at which it is too close. `alone` keeps its own kind away.
 */
export const AMBIENT = {
  duck: { chance: 0.2, group: [2, 4], walk: 0.3, flee: 3.1, accel: 2.4, brake: 3, turn: 5, see: 2.9, run: 2.2, shore: true, wings: 20 },
  heron: { chance: 0.14, group: [1, 1], walk: 0.25, flee: 2.5, accel: 1.5, brake: 2, turn: 3.5, see: 3.5, run: 2.6, shore: true, alone: true, wings: 30 },
  boar: { chance: 0.09, group: [1, 1], young: 'piglet', walk: 0.46, flee: 2.15, accel: 3.5, brake: 5, turn: 4, see: 3.6, run: 2.5 },
  gazelle: { chance: 0.05, group: [3, 5], walk: 0.62, flee: 3.1, accel: 5, brake: 4, turn: 6, see: 4.6, run: 3 },
  rabbit: { chance: 0.1, group: [1, 2], walk: 0.7, flee: 2.9, accel: 14, brake: 9, turn: 14, see: 3.2, run: 1.9 },
  fox: { chance: 0.05, group: [1, 1], walk: 0.62, flee: 2.6, accel: 5, brake: 6, turn: 6, see: 3.6, run: 2.6, alone: true },
  bear: { chance: 0.025, group: [1, 1], walk: 0.4, flee: 1.8, accel: 1.1, brake: 2, turn: 2.6, see: 3.6, run: 1.7, alone: true },
};
AMBIENT.piglet = { ...AMBIENT.boar, chance: 0, flee: 2.4, accel: 6, turn: 8, see: 3 };
const AMBIENT_KINDS = Object.keys(AMBIENT);

export function clamp(v, min, max) { return v < min ? min : v > max ? max : v; }

/** Deterministic 2D integer hash -> [0,1). */
export function hash01(x, y, seed) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Deterministic per-animal PRNG (mutates only the renderer-local rng slot). */
export function nextRand(holder) {
  const s = (holder.rng + 0x6d2b79f5) | 0;
  holder.rng = s;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/* ---- ground ---- */
export function tileAt(map, x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= map.width || iy >= map.height) return null;
  return map.tiles[iy * map.width + ix] || null;
}

const WATER_TERRAIN = new Set(['water', 'ocean', 'lake', 'river', 'deep_water', 'sea', 'canal']);
const wet = (t) => !!(t.isWater || t.water || t.canal);

export function isGrazeTile(map, x, y) {
  const t = tileAt(map, x, y);
  return !!t && (t.terrain === 'grass' || t.terrain === 'forest') && !wet(t);
}

export function isWalkableTile(map, x, y) {
  const t = tileAt(map, x, y);
  const foot = tileAt(map, Math.round(x), Math.round(y));
  return !!foot && !wet(foot) && !WATER_TERRAIN.has(foot.terrain) && !!t && !wet(t) && !WATER_TERRAIN.has(t.terrain) && t.terrain !== 'rock' && t.terrain !== 'snow';
}

/** Screen side of the water beside a spot: 1 right, -1 left, 0 none. */
export function waterSide(map, x, y) {
  for (let k = 0; k < 4; k++) {
    const t = tileAt(map, x + (k === 0 ? 1 : k === 1 ? -1 : 0), y + (k === 2 ? 1 : k === 3 ? -1 : 0));
    if (t && (t.isWater || t.water || WATER_TERRAIN.has(t.terrain))) return k === 0 || k === 3 ? 1 : -1;
  }
  return 0;
}

export function habitable(map, kind, x, y) {
  return AMBIENT[kind].shore ? isWalkableTile(map, x, y) && waterSide(map, x, y) !== 0 : isGrazeTile(map, x, y);
}

/* ---- buildings ---- */
export function buildRects(buildings) {
  const out = [];
  if (!Array.isArray(buildings)) return out;
  for (const b of buildings) {
    if (!b || (Number.isFinite(b.hp) && b.hp <= 0) || !Number.isFinite(b.x) || !Number.isFinite(b.y)) continue;
    out.push({ x0: b.x, y0: b.y, x1: b.x + (b.w > 0 ? b.w : 1) - 1, y1: b.y + (b.h > 0 ? b.h : 1) - 1 });
  }
  return out;
}

/** The building whose grounds include this spot, or null. */
export function buildingNear(rects, x, y, sq = BUILDING_CLEARANCE_SQ) {
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    const dx = x < r.x0 ? r.x0 - x : x > r.x1 ? x - r.x1 : 0, dy = y < r.y0 ? r.y0 - y : y > r.y1 ? y - r.y1 : 0;
    if (dx * dx + dy * dy <= sq) return r;
  }
  return null;
}

/* ---- which animals live in a block ---- */
/** The kind a block rolls, before solitary kinds make room for each other. */
function rolledKind(bx, by, seed, shore) {
  let roll = hash01(bx, by, seed ^ (shore ? 0x2b67 : 0x1357));
  for (const kind of AMBIENT_KINDS) {
    const d = AMBIENT[kind];
    if (!!d.shore !== shore || !d.chance) continue;
    if (roll < d.chance) return kind;
    roll -= d.chance;
  }
  return null;
}

/** The kind living in a block, or null. Of two loners of one kind within 3 blocks, only one stays. */
export function blockKind(bx, by, seed, shore) {
  const kind = rolledKind(bx, by, seed, shore);
  if (!kind || !AMBIENT[kind].alone) return kind;
  const claim = (x, y) => hash01(x, y, seed ^ 0x3c91), mine = claim(bx, by);
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    if ((dx || dy) && claim(bx + dx, by + dy) < mine && rolledKind(bx + dx, by + dy, seed, shore) === kind) return null;
  }
  return kind;
}

/** First free shore tile of a block, or null. */
export function findShoreAnchor(map, bx, by, rects) {
  for (let i = 0; i < 16; i++) {
    const x = bx * BLOCK + (i & 3) + 0.5, y = by * BLOCK + (i >> 2) + 0.5;
    if (habitable(map, 'duck', x, y) && !buildingNear(rects, x, y)) return { x, y };
  }
  return null;
}

/** A deterministic grazing spot inside a block: grass first, then the edge of a forest. */
export function findBlockAnchor(map, bx, by, seed, rects) {
  const start = Math.floor(hash01(bx, by, seed ^ 0x2468) * 16), grass = (x, y) => tileAt(map, x, y)?.terrain === 'grass';
  let edge = null;
  for (let i = 0; i < 16; i++) {
    const idx = (start + i * 5) & 15, x = bx * BLOCK + (idx & 3), y = by * BLOCK + (idx >> 2);
    if (x < 1 || y < 1 || x >= map.width - 1 || y >= map.height - 1 || !isGrazeTile(map, x, y) || buildingNear(rects, x, y)) continue;
    if (grass(x, y)) return { x, y };
    if (!edge && (grass(x + 1, y) || grass(x - 1, y) || grass(x, y + 1) || grass(x, y - 1))) edge = { x, y };
  }
  return edge;
}

/* ---- groups ---- */
/** Would two animals standing here be drawn on top of each other? */
export function overlaps(x, y, ox, oy) {
  const dx = x - ox, dy = y - oy;
  return Math.abs(dx - dy) < 0.95 && Math.abs(dx + dy) < 1;
}

function createAnimal(kind, hx, hy, index, seed, map, rects, group) {
  const r1 = hash01(hx * 3 + index * 17 + 1, hy * 5 + index * 13 + 7, seed);
  const r2 = hash01(hx * 7 + index * 11 + 3, hy * 3 + index * 19 + 5, seed);
  const r3 = hash01(hx * 11 + index * 7 + 9, hy * 7 + index * 3 + 2, seed);
  let x = hx, y = hy;
  for (let k = 0; index > 0; k++) {
    if (k === 14) return null; // no free ground here: a smaller group
    const ang = (index + k) * 2.4 + r1, rad = 1 + r2 * 0.4 + index * 0.12 + k * 0.12;
    x = hx + Math.cos(ang) * rad;
    y = hy + Math.sin(ang) * rad;
    if (habitable(map, kind, x, y) && !buildingNear(rects, x, y) && !group.some((o) => overlaps(x, y, o.x, o.y))) break;
  }
  const hdx = Math.cos(r3 * TAU), hdy = Math.sin(r3 * TAU);
  return {
    kind, x, y, homeX: hx, homeY: hy, lead: null,
    hx: hdx, hy: hdy, speed: 0, alt: 0, // heading (unit vector), tiles/s, world units above ground
    state: 'graze', timer: 3 + r2 * 5, wait: 0, wary: 0, cool: 0, hunger: 4 + r2 * 20,
    tx: x, ty: y, fx: hdx, fy: hdy, zig: 1, prey: null, caught: false, hurry: 1,
    seed: r1, rng: (Math.floor(r3 * 0x7fffffff) ^ Math.imul(index + 1, 0x9e3779b1)) | 0,
    anim: createAnim(kind, r1, hdx - hdy < 0 ? -1 : 1), clip: 'idle', frame: 0, face: 1,
  };
}

export function createHerd(key, kind, x, y, seed, map, rects) {
  const [lo, hi] = AMBIENT[kind].group, roll = hash01(x, y, seed ^ 0x3333), animals = [];
  const add = (k, i) => { const a = createAnimal(k, x, y, i, seed, map, rects, animals); if (a) animals.push(a); };
  const count = lo + Math.floor(roll * (hi - lo + 1));
  for (let i = 0; i < count; i++) add(kind, i);
  const { young } = AMBIENT[kind];
  if (young && roll < 0.55) for (let i = 1; i <= 2 + Math.floor(roll * 4); i++) add(young, i);
  for (let i = 1; i < animals.length; i++) animals[i].lead = animals[0];
  return { key, kind, anchorX: x, anchorY: y, animals, zigTime: 0, zigSide: 1 };
}
