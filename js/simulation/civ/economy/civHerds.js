/**
 * Deterministic animals of the Civ+RTS layer: where they start, how groups live, and how deer behave.
 *
 * Deer and cats are real simulation entities on `state.civGame` (at most CIV_GAME_MAX): seeded at world start from a
 * tile hash of the map seed, on grass/forest more than 8 tiles from the settlement. Each has its own small PRNG and
 * nothing reads a clock, so host and guest stay identical; the array is part of the save and the checksum.
 * A killed animal becomes a 'food' carcass resource in `state.civResources`.
 *
 * Every group has a leader and the others follow it; tigers live alone. Deer graze, look up, watch a person or a
 * creeping cat from a distance, and bolt when it is close or charging; one frightened deer alarms the herd. They run
 * with swerves, tire, and gather again. Fawns keep beside a grown deer. Cats: civPredators.js. Bodies: civAnimals.js.
 *
 * Pure simulation module: zero DOM, zero renderer/UI imports.
 */

import { initCivState, allocCivId } from '../units/civUnits.js';
import { tickNewAnimal } from './civNewWildlife.js';
import { ATTACK_TICKS, CAT_SPECIES, CAT_TRAITS, GAME_STATES, NEW_WORLD_SPECIES, YOUNG_SPECIES, fillAnimalFields, isHuntable, maxStamina } from '../../../config/civ/wildlife.js';
import {
  DEER_CARCASS_FOOD, DEER_FLEE_SPEED, TAU, animalRand, carcassOf, distance, faceTo, fleeSpeed, gatherFences, gatherPeople, getCivDeer,
  inForest, isAlive, isFenced, isGrazeTile, isPassableLand, killCivDeer, nearestPerson, separateGroundAnimals, setState, settlementCenter, stand, startFlee, steer, stepToLand, tileAt,
} from './civAnimals.js';
import { isBusy, noteCornered, tickFight, tickHunter } from './civPredators.js';
import { planRaids, tickRaider } from './civRaids.js';

export { DEER_CARCASS_FOOD, DEER_FLEE_SPEED, getCivDeer, killCivDeer };
export { noteAnimalStruck } from './civPredators.js';

export const DEER_MAX_COUNT = 20;
export const DEER_DEFAULT_HP = 30;
export const DEER_WALK_SPEED = 0.014; // tiles/tick
export const DEER_FLEE_RADIUS = 2; // tiles
export const DEER_HERD_COUNT = 4;
const PRIDE_HERD_ID = 10;
const ALARM_RADIUS = 4; // tiles a scare travels inside a group
const STRAY_DISTANCE = 3; // tiles from its group at which a follower hurries back
const FAWN_STRAY = 1.7; // the same for a fawn and the grown deer beside it
const SOLITARY_SPACE = 6; // tiles a tiger keeps from other cats
const WATCH_RADIUS = 4.5; // tiles at which a deer looks up at a person
const CREEP_RADIUS = 5.5; // tiles at which it may notice a creeping cat
const CHARGE_RADIUS = 6; // tiles at which it runs from a charging cat
const PREDATOR_FLEE_RADIUS = 3; // a grown cat or wolf this near is fled from, even when only walking
const PREDATOR_ALERT_RADIUS = CHARGE_RADIUS; // farther out, a walking predator only makes the herd look up
/** Huntable campaign cats that get a place of their own; seeded separately so deer RNG/counts are untouched. */
export const PREDATOR_SPECIES = Object.freeze(['lion', 'lioness', 'tiger', 'tigress']);

/** Deterministic 2D integer hash -> [0,1). */
function hash01(x, y, seed) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Nearest dry tile centre to (x,y) within `maxR` tiles, or null. */
export function findNearestDryLand(map, x, y, maxR = 12) {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  let best = null;
  let bestD = Infinity;
  for (let r = 0; r <= maxR; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const px = cx + dx + 0.2;
        const py = cy + dy + 0.2;
        if (!isPassableLand(map, px, py)) continue;
        const d = (px - x) * (px - x) + (py - y) * (py - y);
        if (d < bestD) {
          bestD = d;
          best = { x: px, y: py };
        }
      }
    }
    if (best) return best;
  }
  return null;
}

function mapSeedOf(state) {
  if (Number.isFinite(state?.seed)) return state.seed | 0;
  if (Number.isFinite(state?.rngState)) return state.rngState | 0;
  const w = state?.map?.width | 0;
  const h = state?.map?.height | 0;
  return (Math.imul(w, 2654435761) ^ Math.imul(h, 40503)) | 0;
}

/**
 * Seed the deer herds once (idempotent). Called at world start (bootstrap) and
 * lazily on the first civ tick for worlds that pre-date / bypass bootstrap.
 * @param {object} state
 * @returns {object[]} state.civGame
 */
export function seedCivGame(state) {
  if (!state || typeof state !== 'object') return [];
  if (!Array.isArray(state.civGame)) state.civGame = [];
  if (state.civGameSeeded) return state.civGame;
  if (state.civGame.length > 0) {
    state.civGameSeeded = true;
    return state.civGame;
  }
  state.civGameSeeded = true;
  initCivState(state);
  if (!Array.isArray(state.civGame)) state.civGame = [];

  const map = state.map;
  const W = Number.isFinite(map?.width) ? map.width : 96;
  const H = Number.isFinite(map?.height) ? map.height : 96;
  const seed = mapSeedOf(state);
  const center = settlementCenter(state);
  const centers = [];

  const separated = (x, y) => {
    // Herd centres >10 out, so every deer (<=~1.7 tiles of herd scatter)
    // stays >8 tiles from the settlement centre.
    if (Math.hypot(x - center.x, y - center.y) <= 10) return false;
    for (let i = 0; i < centers.length; i++) {
      if (Math.hypot(x - centers[i].x, y - centers[i].y) <= 9) return false;
    }
    return true;
  };

  for (let herdIdx = 0; herdIdx < DEER_HERD_COUNT; herdIdx++) {
    let placed = null;
    for (let attempt = 0; attempt < 160 && !placed; attempt++) {
      const ang = hash01(herdIdx * 101 + attempt, 911, seed ^ 0x51ab) * TAU;
      const rHash = hash01(attempt, herdIdx * 131 + 17, seed ^ 0x62cd);
      // The first herds sit in the near ring so idle villagers can reach them;
      // later herds roam further out.
      const radius = herdIdx < 2 ? 11 + rHash * 8 : 11 + rHash * 26;
      const tx = Math.floor(center.x + Math.cos(ang) * radius);
      const ty = Math.floor(center.y + Math.sin(ang) * radius);
      if (tx < 2 || ty < 2 || tx >= W - 2 || ty >= H - 2) continue;
      if (!isGrazeTile(map, tx, ty)) continue;
      if (!separated(tx + 0.5, ty + 0.5)) continue;
      placed = { x: tx + 0.5, y: ty + 0.5 };
    }
    if (!placed && Array.isArray(map?.tiles) && map.tiles.length > 0) {
      // Fallback: hashed scan of every graze tile.
      let best = null;
      let bestKey = Infinity;
      for (let ty = 2; ty < H - 2; ty++) {
        for (let tx = 2; tx < W - 2; tx++) {
          if (!isGrazeTile(map, tx, ty) || !separated(tx + 0.5, ty + 0.5)) continue;
          const key = hash01(tx, ty, seed ^ (0x7000 + herdIdx * 977));
          if (key < bestKey) {
            bestKey = key;
            best = { x: tx + 0.5, y: ty + 0.5 };
          }
        }
      }
      placed = best;
    }
    if (!placed) continue;
    centers.push(placed);

    const count = Math.min(5, 3 + Math.floor(hash01(placed.x | 0, placed.y | 0, seed ^ 0x3333) * 3));
    for (let j = 0; j < count && state.civGame.length < DEER_MAX_COUNT; j++) {
      const r1 = hash01(placed.x | 0, (placed.y | 0) + j * 17, seed ^ (0x1000 + herdIdx * 100 + j));
      const r2 = hash01((placed.x | 0) + j * 11, placed.y | 0, seed ^ (0x2000 + herdIdx * 100 + j));
      const r3 = hash01((placed.x | 0) + j * 7, (placed.y | 0) + j * 3, seed ^ (0x3000 + herdIdx * 100 + j));
      const ang = r1 * TAU;
      const rad = 0.2 + r2 * 1.5;
      const { x, y } = groupSpot(state, placed, herdIdx, ang, rad);
      const hp = 25 + Math.floor(r3 * 11); // 25..35
      state.civGame.push({
        id: allocCivId(state),
        x,
        y,
        vx: 0,
        vy: 0,
        hp,
        maxHp: hp,
        species: 'deer',
        state: 'graze',
        timer: 60 + Math.floor(r2 * 180),
        homeX: placed.x,
        homeY: placed.y,
        herdId: herdIdx,
        targetX: x,
        targetY: y,
        fleeX: 1,
        fleeY: 0,
        dir: 0,
        screenFace: r3 > 0.5 ? 1 : -1,
        walkDist: 0,
        antlers: r3 > 0.45,
        size: 0.9 + r2 * 0.2,
        seed01: r1,
        rng: ((Math.floor(r3 * 0x7fffffff) ^ Math.imul(j + 1 + herdIdx * 31, 0x9e3779b1)) | 0),
        carcassResourceId: null,
      });
    }
  }
  // Campaign cats: deterministic separate placement (own hash salts, deer loop above untouched).
  // Only on campaign maps with a real tile grid; battle arena sets civGameSeeded (empty) before this runs.
  const hasTiles = Array.isArray(map?.tiles) && map.tiles.length > 0;
  if (hasTiles) {
    const usedCenters = centers.slice();
    for (let pi = 0; pi < PREDATOR_SPECIES.length; pi++) {
      const species = PREDATOR_SPECIES[pi];
      let placed = null;
      for (let attempt = 0; attempt < 200 && !placed; attempt++) {
        const ang = hash01(pi * 271 + attempt, 4711, seed ^ 0x9a11) * TAU;
        const rHash = hash01(attempt, pi * 337 + 23, seed ^ 0x77c3);
        const radius = 14 + rHash * 30;
        const tx = Math.floor(center.x + Math.cos(ang) * radius);
        const ty = Math.floor(center.y + Math.sin(ang) * radius);
        if (tx < 2 || ty < 2 || tx >= W - 2 || ty >= H - 2) continue;
        if (!isGrazeTile(map, tx, ty)) continue;
        if (attempt < 150 && !isOpenGrass(map, tx, ty)) continue;
        const px = tx + 0.5, py = ty + 0.5;
        if (Math.hypot(px - center.x, py - center.y) <= 10) continue;
        let ok = true;
        for (let u = 0; u < usedCenters.length; u++) {
          if (Math.hypot(px - usedCenters[u].x, py - usedCenters[u].y) <= 6) { ok = false; break; }
        }
        if (!ok) continue;
        placed = { x: px, y: py };
      }
      // The lioness lives with the lion (seedGroupMembers), so her own place is only kept free for the seed's layout.
      if (!placed || species === 'lioness') continue;
      usedCenters.push(placed);
      const r1 = hash01(placed.x | 0, placed.y | 0, seed ^ (0x5100 + pi * 101));
      const r2 = hash01((placed.x | 0) + pi * 13, placed.y | 0, seed ^ (0x5200 + pi * 101));
      const r3 = hash01((placed.x | 0) + pi * 7, (placed.y | 0) + pi * 3, seed ^ (0x5300 + pi * 101));
      const hp = 90 + Math.floor(r3 * 61); // 90..150: tougher than deer, still huntable
      state.civGame.push({
        id: allocCivId(state),
        species,
        x: placed.x, y: placed.y, vx: 0, vy: 0,
        hp, maxHp: hp,
        state: 'graze',
        timer: 120 + Math.floor(r2 * 240),
        homeX: placed.x, homeY: placed.y,
        herdId: PRIDE_HERD_ID + pi,
        targetX: placed.x, targetY: placed.y,
        fleeX: 1, fleeY: 0, dir: 0,
        screenFace: r3 > 0.5 ? 1 : -1,
        walkDist: 0, antlers: false,
        size: 1.15 + r2 * 0.15,
        seed01: r1,
        rng: ((Math.floor(r3 * 0x7fffffff) ^ Math.imul(pi + 11, 0x9e3779b1)) | 0),
        carcassResourceId: null,
      });
    }
  }
  if (hasTiles) {
    seedGroupMembers(state, seed);
    seedNewWorldAnimals(state, map, W, H, seed, center);
    state.civNewAnimalsSeeded = true;
  }
  for (const d of state.civGame) fillAnimalFields(d);
  return state.civGame;
}

/** A free spot near a group's centre: turns and widens until nobody is covered. */
function groupSpot(state, centre, herdId, ang, rad) {
  for (let k = 0; k < 16; k++) {
    const r = rad + k * 0.1, x = centre.x + Math.cos(ang + k * 2.4) * r, y = centre.y + Math.sin(ang + k * 2.4) * r;
    if (isGrazeTile(state.map, x, y) && !crowded(state.civGame, { herdId }, x, y)) return { x, y };
  }
  return { x: centre.x, y: centre.y };
}

/** Grass without trees or water on it or right beside it, so a big cat is not hidden when the game starts. */
function isOpenGrass(map, x, y) {
  for (let dy = -1; dy <= 2; dy++) for (let dx = -1; dx <= 2; dx++) {
    const t = tileAt(map, x + dx, y + dy);
    if (!t || t.terrain === 'forest' || t.trees > 0 || !isPassableLand(map, x + dx, y + dy)) return false;
  }
  return true;
}

/** Add the lionesses and cubs of the pride and one fawn per deer herd. Last, so every other animal keeps its place. */
function seedGroupMembers(state, seed) {
  const join = (host, species, n) => {
    const r1 = hash01(host.id, n * 13 + 1, seed ^ 0x6100), r2 = hash01(host.id, n * 17 + 5, seed ^ 0x6200), r3 = hash01(host.id, n * 19 + 9, seed ^ 0x6300);
    const { x, y } = groupSpot(state, { x: host.homeX, y: host.homeY }, host.herdId, n * 2.4 + r1, 1 + r2 * 0.6);
    const hp = species === 'lioness' ? 90 + Math.floor(r3 * 61) : 20;
    state.civGame.push({
      id: allocCivId(state), species, x, y, vx: 0, vy: 0, hp, maxHp: hp,
      state: 'graze', timer: 60 + Math.floor(r2 * 180), homeX: host.homeX, homeY: host.homeY, herdId: host.herdId,
      targetX: x, targetY: y, fleeX: 1, fleeY: 0, dir: 0, screenFace: r3 > 0.5 ? 1 : -1, walkDist: 0, antlers: false,
      size: 1, seed01: r1, rng: (Math.floor(r3 * 0x7fffffff) ^ Math.imul(n + 41, 0x9e3779b1)) | 0, carcassResourceId: null,
    });
  };
  const lion = state.civGame.find((d) => d.species === 'lion');
  if (lion) ['lioness', 'lioness', 'cub', 'cub'].forEach((species, n) => join(lion, species, n));
  for (let herd = 0; herd < DEER_HERD_COUNT; herd++) {
    const deer = state.civGame.find((d) => d.species === 'deer' && d.herdId === herd);
    if (deer) join(deer, 'fawn', 5 + herd);
  }
}

/** Lazily ensure `state.civGame` exists and is seeded (first civ tick). */
export function ensureCivGame(state) {
  if (!state || typeof state !== 'object') return [];
  if (!Array.isArray(state.civGame)) state.civGame = [];
  if (!state.civGameSeeded) seedCivGame(state);
  else if (!state.civNewAnimalsSeeded && state.civGame.length > 0 && Array.isArray(state.map?.tiles) && state.map.tiles.length > 0) {
    state.civNewAnimalsSeeded = true;
    if (!state.civGame.some((d) => d && NEW_WORLD_SPECIES.has(d.species))) {
      const map = state.map;
      const W = Number.isFinite(map.width) ? map.width : 96;
      const H = Number.isFinite(map.height) ? map.height : 96;
      const startLen = state.civGame.length;
      seedNewWorldAnimals(state, map, W, H, mapSeedOf(state), settlementCenter(state));
      for (let i = startLen; i < state.civGame.length; i++) fillAnimalFields(state.civGame[i]);
    }
  }
  return state.civGame;
}

/**
 * Nearest huntable animal to `(x, y)` within `maxDist`. With `excludeTargeted`,
 * deer already chased by a civ unit are skipped (auto-hunt spreading). With `noCats`, cats and wolves are skipped: they fight back,
 * so villagers go after one only when the player says so.
 */
export function findNearestDeer(state, x, y, maxDist = 18, excludeTargeted = false, noCats = false) {
  const list = state?.civGame;
  if (!Array.isArray(list)) return null;
  const targeted = excludeTargeted && Array.isArray(state?.civUnits)
    ? new Set(state.civUnits.filter((u) => u && u.action !== 'dead' && u.targetDeerId != null).map((u) => u.targetDeerId))
    : null;
  let best = null;
  let bestD = Number.isFinite(maxDist) ? maxDist : 18;
  for (let i = 0; i < list.length; i++) {
    const d = list[i];
    if (!isHuntable(d) || (noCats && (CAT_SPECIES.has(d.species) || d.species === 'wolf' || d.raid))) continue;
    if (targeted && targeted.has(d.id)) continue;
    const dist = Math.hypot(d.x - x, d.y - y);
    if (dist <= bestD) {
      bestD = dist;
      best = d;
    }
  }
  return best;
}

/** The animal its group follows: the first living adult, or null when `deer` leads or lives alone. */
function groupLeader(list, deer) {
  let young = null;
  for (const o of list) {
    if (!o || o.herdId !== deer.herdId || !isAlive(o)) continue;
    if (!YOUNG_SPECIES.has(o.species)) return o === deer ? null : o;
    young = young || o;
  }
  return young === deer ? null : young;
}

/** The nearest grown deer of a fawn's herd. */
function guardian(list, fawn) {
  let best = null, bestD = Infinity;
  for (const o of list) {
    if (!o || o.species !== 'deer' || o.herdId !== fawn.herdId || !isAlive(o)) continue;
    const d = distance(o, fawn);
    if (d < bestD) { bestD = d; best = o; }
  }
  return best;
}

/** Cubs stay with a lioness and fawns with a grown deer; everyone else follows the leader. Nobody follows a hunter. */
function followed(list, deer) {
  if (deer.species === 'fawn') return guardian(list, deer);
  if (deer.species === 'cub') {
    for (const o of list) if (o && o.species === 'lioness' && o.herdId === deer.herdId && isAlive(o) && !isBusy(o)) return o;
  }
  const lead = groupLeader(list, deer);
  return lead && isBusy(lead) ? null : lead;
}

/** Would two animals standing here be drawn on top of each other? Compared along the screen axes. */
function overlaps(x, y, ox, oy) {
  const dx = x - ox, dy = y - oy;
  return Math.abs(dx - dy) < 0.95 && Math.abs(dx + dy) < 1.1;
}

function crowded(list, deer, x, y) {
  return list.some((o) => o && o !== deer && o.herdId === deer.herdId && o.state !== 'dead'
    && (overlaps(x, y, o.x, o.y) || (o.state === 'walk' && overlaps(x, y, o.targetX, o.targetY))));
}

function walkTo(d, x, y) {
  d.targetX = x;
  d.targetY = y;
  setState(d, 'walk', 60 + Math.ceil((Math.hypot(x - d.x, y - d.y) / DEER_WALK_SPEED) * 1.5)); // gives up when the way is blocked
}

/** Walk to this animal's own spot beside the one it follows, so a group stays together without stacking up. */
function chooseFollowTarget(state, deer, lead) {
  const cx = lead.state === 'walk' ? lead.targetX : lead.x;
  const cy = lead.state === 'walk' ? lead.targetY : lead.y;
  const near = YOUNG_SPECIES.has(deer.species) ? 0.8 : 1;
  for (let attempt = 0; attempt < 10; attempt++) {
    const ang = deer.id * 2.4 + (animalRand(deer) - 0.5) * (1 + attempt);
    const rad = near * (1 + attempt * 0.08 + animalRand(deer) * 0.8);
    const tx = cx + Math.cos(ang) * rad;
    const ty = cy + Math.sin(ang) * rad;
    if (!isGrazeTile(state.map, tx, ty) || crowded(state.civGame, deer, tx, ty)) continue;
    if (Math.hypot(tx - deer.x, ty - deer.y) < 0.3) continue;
    walkTo(deer, tx, ty);
    return true;
  }
  setState(deer, 'graze', 60 + Math.floor(animalRand(deer) * 120));
  return false;
}

/** When the leader sets off, its resting group soon follows. */
function callGroup(list, leader) {
  for (const o of list) {
    if (o && o !== leader && o.herdId === leader.herdId && o.state === 'graze') o.timer = Math.min(o.timer, 10 + Math.floor(animalRand(o) * 50));
  }
}

function tooCloseToCats(list, deer, x, y) {
  if (deer.species !== 'tiger' && deer.species !== 'tigress') return false;
  return list.some((o) => o && o !== deer && o.state !== 'dead' && CAT_SPECIES.has(o.species)
    && Math.hypot(o.x - x, o.y - y) < SOLITARY_SPACE && Math.hypot(o.x - x, o.y - y) < Math.hypot(o.x - deer.x, o.y - deer.y));
}

function chooseWalkTarget(state, deer) {
  const lead = followed(state.civGame, deer);
  if (lead) return chooseFollowTarget(state, deer, lead);
  const map = state.map;
  const distHome = Math.hypot(deer.x - deer.homeX, deer.y - deer.homeY);
  const cx = distHome > 4 ? deer.homeX : deer.x;
  const cy = distHome > 4 ? deer.homeY : deer.y;
  for (let attempt = 0; attempt < 6; attempt++) {
    const ang = animalRand(deer) * TAU;
    const rad = 0.4 + animalRand(deer) * 2;
    const tx = cx + Math.cos(ang) * rad;
    const ty = cy + Math.sin(ang) * rad;
    if (!isGrazeTile(map, tx, ty)) continue;
    if (Math.hypot(tx - deer.x, ty - deer.y) < 0.3 || tooCloseToCats(state.civGame, deer, tx, ty)) continue;
    walkTo(deer, tx, ty);
    callGroup(state.civGame, deer);
    return true;
  }
  setState(deer, 'graze', 80 + Math.floor(animalRand(deer) * 160));
  return false;
}

/* ---- senses ---- */
const predators = []; // grown cats and wolves alive this tick
let menace = null; // the predator judgePredators found

function gatherPredators(list) {
  predators.length = 0;
  for (const o of list) if (o && (CAT_SPECIES.has(o.species) || o.species === 'wolf') && isAlive(o)) predators.push(o);
}

/**
 * How much a deer minds the predators around it: 0 not, 1 look up, 2 run. `menace` is the predator. A charging cat
 * is noticed at once, a creeping one by chance: sooner when near, when out of the forest, and when the deer is already
 * looking. A grown cat that is only walking is seen at once when close enough to flee and farther away only alerts.
 * Wolves are always judged by distance, whether they walk, stalk or charge.
 */
function judgePredators(map, d) {
  let level = 0, best = Infinity;
  menace = null;
  for (const c of predators) {
    const dist = distance(c, d);
    if (dist > CHARGE_RADIUS) continue;
    let mind = 0;
    if (c.species === 'wolf') {
      if (dist <= PREDATOR_FLEE_RADIUS) mind = 2;
      else if (dist <= PREDATOR_ALERT_RADIUS) mind = 1;
    } else if (c.state === 'chase' || (c.state === 'attack' && c.preyId != null)) mind = 2;
    else if (dist < (c.state === 'stalk' ? 1.2 : 1.8)) mind = 2;
    else if (c.state === 'stalk' && dist < CREEP_RADIUS && d.species === 'deer' && d.stateTicks % 10 === d.id % 10) {
      const chance = 0.07 * (1 - dist / (CREEP_RADIUS + 1)) * (inForest(map, c.x, c.y) ? 0.4 : 1) * (d.state === 'alert' ? 3 : 1);
      if (animalRand(d) < chance) mind = d.state === 'alert' && dist < 3.8 ? 2 : 1;
    } else if (c.state !== 'stalk' && dist <= PREDATOR_FLEE_RADIUS) mind = 2;
    else if (c.state !== 'stalk' && dist <= PREDATOR_ALERT_RADIUS) mind = 1;
    if (mind > level || (mind === level && mind > 0 && dist < best)) { level = mind; best = dist; menace = c; }
  }
  return level;
}

/** Run from (x, y). An animal that was calm until now alarms its group; grown cats stand their ground. */
function bolt(list, d, x, y) {
  const alarmed = d.state !== 'flee';
  let dx = d.x - x, dy = d.y - y, len = Math.hypot(dx, dy);
  if (len < 1e-4) {
    dx = -d.fleeX;
    dy = -d.fleeY;
    len = Math.hypot(dx, dy) || 1;
  }
  startFlee(d, dx / len, dy / len);
  d.timer = Math.max(d.timer, 20);
  if (!alarmed) return;
  for (const o of list) {
    if (o && o !== d && o.herdId === d.herdId && isAlive(o) && !CAT_SPECIES.has(o.species) && o.state !== 'flee' && o.state !== 'attack'
      && distance(o, d) <= ALARM_RADIUS) startFlee(o, d.fleeX, d.fleeY);
  }
}

function lookAt(d, target, ticks) {
  setState(d, 'alert', ticks);
  stand(d);
  faceTo(d, target.x, target.y);
}

/** A cat strikes at the air towards a person who comes close, once, and runs. Harmless; the renderer plays it. */
function warnOff(d, threat) {
  d.defensiveSwipeTicks = 18;
  const dx = threat.x - d.x, dy = threat.y - d.y;
  d.swipeDir = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
  d.swipeFace = Math.abs(dx - dy) > 1e-6 ? (dx - dy >= 0 ? 1 : -1) : d.screenFace;
}

/* ---- states ---- */
function strayed(list, d) {
  const lead = followed(list, d);
  return !!lead && distance(lead, d) > (d.species === 'fawn' ? FAWN_STRAY : STRAY_DISTANCE);
}

/** Grazing is over: rest, look around, or walk on. */
function moveOn(state, d) {
  const lion = d.herdId === PRIDE_HERD_ID, cat = lion || CAT_SPECIES.has(d.species);
  if (!cat) {
    if (d.species === 'deer' && animalRand(d) < 0.15) { setState(d, 'alert', 40 + Math.floor(animalRand(d) * 40)); return; }
  } else if (!strayed(state.civGame, d) && distance(d, { x: d.homeX, y: d.homeY }) < 5 && animalRand(d) < (CAT_TRAITS[d.species]?.restChance ?? 0.5)) {
    setState(d, 'rest', (CAT_SPECIES.has(d.species) ? 700 : 300) + Math.floor(animalRand(d) * 1100));
    return;
  }
  chooseWalkTarget(state, d);
}

function graze(state, d) {
  stand(d);
  d.timer -= 1;
  if (d.timer > 10 && strayed(state.civGame, d)) d.timer = 10;
  if (d.timer <= 0) moveOn(state, d);
}

function rest(state, d) {
  stand(d);
  d.timer -= 1;
  // A tired hunter lies where it stopped; others get up when their group has left.
  if (d.timer > 30 && d.stamina >= maxStamina(d.species) && strayed(state.civGame, d)) d.timer = 30;
  if (d.timer <= 0) setState(d, 'graze', 20 + Math.floor(animalRand(d) * 40));
}

function walk(map, d) {
  const dx = d.targetX - d.x, dy = d.targetY - d.y, dist = Math.hypot(dx, dy);
  const speed = dist > STRAY_DISTANCE || (d.species === 'fawn' && dist > FAWN_STRAY) ? DEER_WALK_SPEED * 1.8 : DEER_WALK_SPEED;
  d.timer -= 1;
  if (dist <= speed || dist < 0.05) {
    if (isPassableLand(map, d.targetX, d.targetY)) { d.x = d.targetX; d.y = d.targetY; }
    setState(d, 'graze', 80 + Math.floor(animalRand(d) * 180));
    stand(d);
  } else if (d.timer <= 0 || !stepToLand(map, d, d.targetX, d.targetY, speed)) {
    setState(d, 'graze', 60 + Math.floor(animalRand(d) * 120));
    stand(d);
  }
}

/** Keep looking at what alarmed it. */
function watch(d, near) {
  stand(d);
  let target = near, best = near ? distance(near, d) : CHARGE_RADIUS + 1;
  if (d.species === 'deer') {
    for (const c of predators) {
      const dist = distance(c, d);
      if (dist < best && (c.state === 'stalk' || c.state === 'chase')) { best = dist; target = c; }
    }
  }
  if (target) faceTo(d, target.x, target.y);
  d.timer -= 1;
  if (d.timer <= 0) setState(d, 'graze', 20 + Math.floor(animalRand(d) * 60));
}

function flee(state, d, threat) {
  const list = state.civGame;
  d.timer -= 1;
  d.stamina = Math.max(0, d.stamina - 0.5);
  if (d.timer <= 0) {
    if (d.species === 'deer') { setState(d, 'alert', 30 + Math.floor(animalRand(d) * 40)); d.wary = Math.max(d.wary, 200); } // looks back
    else setState(d, 'graze', 20 + Math.floor(animalRand(d) * 60));
    stand(d);
    return;
  }
  // Swerve: wide while something is behind it, a slight bend else.
  const wave = Math.sin(d.stateTicks * 0.06 + (Number(d.seed01) || 0) * TAU);
  let ang = Math.atan2(d.fleeY, d.fleeX) + wave * (threat ? 0.5 : 0.015);
  if (d.species === 'fawn') {
    const mother = guardian(list, d), gap = mother ? distance(mother, d) : 0;
    if (gap > 0.9) ang = Math.atan2(Math.sin(ang) * 0.5 + (mother.y - d.y) / gap, Math.cos(ang) * 0.5 + (mother.x - d.x) / gap);
  }
  const close = threat && distance(threat, d) < 1.6 && !(d.foeRest > 0);
  if (steer(state.map, d, ang, fleeSpeed(d), !!close)) {
    // A buck driven against water or rocks turns on the cat behind it.
    if (d.antlers && close && threat === menace && d.stateTicks % 10 === 0 && isDrivenBack(d, threat) && animalRand(d) < 0.3) standAtBay(d, threat);
  } else if (d.antlers && close && threat === menace) standAtBay(d, threat);
  else if (!threat) setState(d, 'graze', 30 + Math.floor(animalRand(d) * 60));
}

const isDrivenBack = (d, cat) => (d.x - cat.x) * d.fleeX + (d.y - cat.y) * d.fleeY < 0;

function standAtBay(d, cat) {
  d.foeId = cat.id;
  setState(d, 'attack', ATTACK_TICKS);
  stand(d);
  faceTo(d, cat.x, cat.y);
}

/** A buck thrusts at a cat: it is not hurt, but its hunt is over. Then the buck runs on. */
function buckAttack(state, d) {
  const cat = getCivDeer(state, d.foeId);
  d.timer -= 1;
  stand(d);
  if (isAlive(cat)) {
    faceTo(d, cat.x, cat.y);
    if (d.stateTicks === 10 && distance(cat, d) <= 1.5 && cat.preyId != null) cat.stamina = 0;
  }
  if (d.timer > 0) return;
  d.foeId = null;
  if (isAlive(cat)) bolt(state.civGame, d, cat.x, cat.y);
  else setState(d, 'graze', 30);
}

/** A canal/water tile carved under a living animal: move it onto dry land. */
/** The nearest open spot for an animal a palisade was just finished on. */
function openGroundBeside(map, d) {
  for (let r = 0.5; r <= 4; r += 0.5) {
    for (let k = 0; k < 16; k++) {
      const x = d.x + Math.cos((k * TAU) / 16) * r, y = d.y + Math.sin((k * TAU) / 16) * r;
      if (isPassableLand(map, x, y)) return { x, y };
    }
  }
  return null;
}

function rescue(map, d) {
  const dry = isFenced(map, d.x, d.y) ? openGroundBeside(map, d) : findNearestDryLand(map, d.x, d.y);
  if (!dry) return;
  d.x = dry.x;
  d.y = dry.y;
  d.preyId = null;
  d.foeId = null;
  setState(d, 'graze', 40);
  stand(d);
}

/** One living animal, one tick. */
function tickAnimal(state, d) {
  const list = state.civGame, map = state.map, cat = CAT_SPECIES.has(d.species);
  d.stateTicks += 1;
  if (d.wary > 0) d.wary -= 1;
  if (d.state !== 'flee' && d.state !== 'chase' && d.stamina < maxStamina(d.species)) d.stamina = Math.min(maxStamina(d.species), d.stamina + 0.25);
  if (cat) {
    if (d.hunger < 1e6) d.hunger += 1;
    if (d.defensiveSwipeTicks > 0) d.defensiveSwipeTicks -= 1;
    if (tickFight(state, d)) return;
  }

  // People: run when one is within 2 tiles; while running, keep away from the nearest within 5.
  const running = d.state === 'flee', deer = d.species === 'deer';
  const near = nearestPerson(d.x, d.y, running ? 5 : deer ? WATCH_RADIUS : DEER_FLEE_RADIUS), gap = near ? distance(near, d) : Infinity;
  let threat = near && (running || gap <= DEER_FLEE_RADIUS) ? near : null;
  if (cat) {
    if (noteCornered(state, d, near, gap)) return;
    if (threat && !running && !(d.defensiveSwipeTicks > 0)) warnOff(d, threat);
  }
  if (threat) bolt(list, d, threat.x, threat.y);
  menace = null;
  if (deer && d.state === 'attack') { buckAttack(state, d); return; }
  if (!cat && d.species !== 'cub' && predators.length) {
    const level = judgePredators(map, d);
    if (level === 2 && !(threat && gap < distance(menace, d))) {
      threat = menace;
      bolt(list, d, menace.x, menace.y);
      d.timer = Math.max(d.timer, 40);
    } else if (level === 1 && d.state !== 'flee') lookAt(d, menace, 50 + Math.floor(animalRand(d) * 40));
  }
  if (deer && near && !threat && d.wary === 0 && (d.state === 'graze' || d.state === 'walk')) {
    d.wary = 500;
    lookAt(d, near, 40 + Math.floor(animalRand(d) * 40));
  }

  if (d.state === 'flee') { flee(state, d, threat); return; }
  if (!deer && d.species !== 'fawn' && tickHunter(state, d)) return;
  if (d.state === 'graze') graze(state, d);
  else if (d.state === 'walk') walk(map, d);
  else if (d.state === 'rest') rest(state, d);
  else if (d.state === 'alert') watch(d, near);
  else setState(d, 'graze', 30); // a state this species does not have
}

/**
 * Advance all animals one simulation tick and retire carcasses whose food is harvested out.
 * @param {object} state
 */
export function tickCivGame(state) {
  const list = ensureCivGame(state);
  if (list.length === 0) return;
  gatherPeople(state);
  gatherFences(state);
  gatherPredators(list);
  planRaids(state);

  for (let i = list.length - 1; i >= 0; i--) {
    const d = list[i];
    if (!d || typeof d !== 'object') {
      list.splice(i, 1);
      continue;
    }
    if (d.stamina === undefined || d.stateTicks === undefined) fillAnimalFields(d);
    if (!GAME_STATES.has(d.state)) setState(d, 'graze');
    if (!isAlive(d)) {
      if (d.state !== 'dead') setState(d, 'dead');
      else d.stateTicks += 1;
      const food = carcassOf(state, d);
      if (!food || !(food.amount > 0.01)) list.splice(i, 1); // <=0.01: float-epsilon remainder
      continue;
    }
    if (d.species !== 'fish' && !isPassableLand(state.map, d.x, d.y)) rescue(state.map, d);
    if (tickRaider(state, d)) continue;
    if (!tickNewAnimal(state, d)) tickAnimal(state, d);
  }
  separateGroundAnimals(state);
}

const GUARANTEED_TAMING_SPECIES = new Set(['wolf', 'horse', 'ox']);
const NEW_ANIMAL_GROUPS = Object.freeze([
  { species: 'dog', count: 1, hp: 60, size: 0.95, minR: 3, maxR: 7, water: false },
  { species: 'sheep', count: 3, hp: 30, size: 0.9, minR: 9, maxR: 22, water: false },
  { species: 'horse', count: 3, hp: 55, size: 1.15, minR: 12, maxR: 28, water: false },
  { species: 'ox', count: 2, hp: 90, size: 1.15, minR: 12, maxR: 28, water: false },
  { species: 'bison', count: 3, hp: 110, size: 1.2, minR: 15, maxR: 34, water: false },
  { species: 'mammoth', count: 2, hp: 260, size: 1.45, minR: 18, maxR: 38, water: false },
  { species: 'wolf', count: 3, hp: 65, size: 1.0, minR: 14, maxR: 32, water: false },
  { species: 'hyena', count: 2, hp: 60, size: 0.98, minR: 15, maxR: 34, water: false },
  { species: 'crocodile', count: 2, hp: 95, size: 1.1, minR: 10, maxR: 32, water: false },
  { species: 'vulture', count: 2, hp: 35, size: 1.0, minR: 12, maxR: 30, water: false },
  { species: 'snake', count: 2, hp: 20, size: 0.85, minR: 10, maxR: 28, water: false },
  { species: 'monkey', count: 2, hp: 30, size: 0.9, minR: 11, maxR: 28, water: false },
  { species: 'fish', count: 3, hp: 15, size: 0.85, minR: 6, maxR: 32, water: true },
]);

function seedNewWorldAnimals(state, map, W, H, seed, center) {
  for (let gi = 0; gi < NEW_ANIMAL_GROUPS.length; gi++) {
    const g = NEW_ANIMAL_GROUPS[gi];
    let placed = null;
    for (let attempt = 0; attempt < 160 && !placed; attempt++) {
      const ang = hash01(gi * 193 + attempt, 8111, seed ^ 0x4b21) * TAU;
      const rHash = hash01(attempt, gi * 257 + 19, seed ^ 0x3c97);
      const radius = g.minR + rHash * (g.maxR - g.minR);
      const tx = Math.floor(center.x + Math.cos(ang) * radius);
      const ty = Math.floor(center.y + Math.sin(ang) * radius);
      if (tx < 2 || ty < 2 || tx >= W - 2 || ty >= H - 2) continue;
      const tile = map.tiles[ty * W + tx];
      const isWater = tile && (tile.terrain === 'water' || tile.terrain === 'deep_water' || tile.water);
      if (g.water ? !isWater : !isGrazeTile(map, tx, ty)) continue;
      placed = { x: tx + 0.5, y: ty + 0.5 };
    }
    if (!placed && GUARANTEED_TAMING_SPECIES.has(g.species)) {
      // Deterministic spiral fallback so an unlucky forest/water layout never blocks domestication.
      for (let rad = g.minR; rad <= Math.max(g.maxR, 44) && !placed; rad += 2) {
        const steps = 16;
        const start = Math.floor(hash01(gi, rad, seed ^ 0x71d3) * steps);
        for (let k = 0; k < steps; k++) {
          const ang = ((start + k) / steps) * TAU;
          const tx = Math.floor(center.x + Math.cos(ang) * rad);
          const ty = Math.floor(center.y + Math.sin(ang) * rad);
          if (tx < 2 || ty < 2 || tx >= W - 2 || ty >= H - 2) continue;
          if (!isPassableLand(map, tx + 0.5, ty + 0.5)) continue;
          placed = { x: tx + 0.5, y: ty + 0.5 };
          break;
        }
      }
      if (!placed) {
        const fb = findNearestDryLand(map, center.x, center.y, 24);
        if (fb) placed = { x: fb.x, y: fb.y };
      }
    }
    if (!placed) continue;
    const herdId = 200 + gi;
    for (let j = 0; j < g.count; j++) {
      const r1 = hash01((placed.x | 0) + j * 11, (placed.y | 0) + gi * 7, seed ^ 0x6101);
      const r2 = hash01((placed.x | 0) + j * 17, (placed.y | 0) + gi * 13, seed ^ 0x6202);
      const r3 = hash01((placed.x | 0) + j * 23, (placed.y | 0) + gi * 19, seed ^ 0x6303);
      const ox = j === 0 ? 0 : (r1 - 0.5) * 2.2;
      const oy = j === 0 ? 0 : (r2 - 0.5) * 2.2;
      const x = Math.max(2, Math.min(W - 2, placed.x + ox));
      const y = Math.max(2, Math.min(H - 2, placed.y + oy));
      state.civGame.push({
        id: allocCivId(state),
        species: g.species,
        x, y, vx: 0, vy: 0,
        hp: g.hp, maxHp: g.hp,
        state: 'graze',
        timer: 60 + Math.floor(r2 * 180),
        homeX: placed.x, homeY: placed.y,
        herdId,
        targetX: x, targetY: y,
        fleeX: 1, fleeY: 0, dir: 0,
        screenFace: r3 > 0.5 ? 1 : -1,
        walkDist: 0, antlers: false,
        size: g.size,
        seed01: r1,
        rng: ((Math.floor(r3 * 0x7fffffff) ^ Math.imul(j + 1 + herdId * 31, 0x9e3779b1)) | 0),
        carcassResourceId: null,
      });
    }
  }
}
