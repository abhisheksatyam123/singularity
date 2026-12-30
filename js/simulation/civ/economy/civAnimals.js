/**
 * What every simulated animal (`state.civGame`) can do: random numbers of its own, reading the ground, changing state,
 * moving without entering water, fleeing and dying. Behaviour is in civHerds.js (deer, groups) and civPredators.js (cats).
 *
 * Pure simulation module: no DOM, no clock, no Math.random. Module-level arrays are scratch, refilled every tick.
 */
import { clearTileSegment } from '../units/tileWater.js';
import { allocCivId } from '../units/civUnits.js';
import { isPalisade } from '../../../config/civ/palisade.js';
import { CAT_SPECIES, CAT_TRAITS, YOUNG_SPECIES } from '../../../config/civ/wildlife.js';

export const DEER_CARCASS_FOOD = 150;
export const DEER_FLEE_SPEED = 0.044; // tiles/tick; the most any animal runs from people
const TIRED_FLEE_SPEED = 0.029; // a villager (0.033) overtakes a tired animal
export const TAU = Math.PI * 2;
const WATER_TERRAINS = new Set(['water', 'deep_water', 'river', 'ocean', 'sea', 'lake', 'canal']);

/** Per-animal deterministic PRNG step (mutates only d.rng). */
export function animalRand(d) {
  let s = (d.rng + 0x6d2b79f5) | 0;
  d.rng = s;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/* ---- ground ---- */
export function tileAt(map, x, y) {
  if (!map || !Array.isArray(map.tiles)) return null;
  const W = map.width | 0;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= W || iy >= (map.height | 0)) return null;
  return map.tiles[iy * W + ix] || null;
}

const hasTiles = (map) => !!map && Array.isArray(map.tiles) && map.tiles.length > 0;

const fence = { map: null, tiles: new Set() };

/** Once per tick: the tiles finished palisade walls and gates close to animals. Gates open for people only. */
export function gatherFences(state) {
  fence.map = state?.map || null;
  fence.tiles.clear();
  const W = fence.map?.width | 0;
  for (const b of state?.civBuildings || []) {
    if (!isPalisade(b) || !b.completed || !(b.hp > 0)) continue;
    for (let y = Math.floor(b.y), y1 = y + ((b.h | 0) || 1); y < y1; y++) {
      for (let x = Math.floor(b.x), x1 = x + ((b.w | 0) || 1); x < x1; x++) fence.tiles.add(y * W + x);
    }
  }
}

/** Is there a palisade here? Checked at the simulation tile and at the drawn one, like water. */
export function isFenced(map, x, y) {
  if (!fence.tiles.size || map !== fence.map) return false;
  const W = map.width | 0;
  return fence.tiles.has(Math.floor(y) * W + Math.floor(x)) || fence.tiles.has(Math.round(y) * W + Math.round(x));
}

export function isPassableLand(map, x, y) {
  if (!hasTiles(map)) return true;
  if (isFenced(map, x, y)) return false;
  const t = tileAt(map, x, y);
  if (!t) return false;
  if (t.isWater || t.water || t.canal) return false;
  const terr = t.terrain;
  if (typeof terr === 'string' && WATER_TERRAINS.has(terr)) return false;
  if (terr === 'rock') return false;
  // Simulation tiles start at integers; rendered diamonds are centred there.
  const foot = tileAt(map, Math.round(x), Math.round(y));
  return !!foot && !foot.isWater && !foot.water && !foot.canal && !WATER_TERRAINS.has(foot.terrain);
}

export function isGrazeTile(map, x, y) {
  if (!hasTiles(map)) return true;
  const t = tileAt(map, x, y);
  if (!t) return false;
  return (t.terrain === 'grass' || t.terrain === 'forest') && isPassableLand(map, x, y);
}

export function inForest(map, x, y) { return tileAt(map, x, y)?.terrain === 'forest'; }

/** Dry ground all along a straight line. */
export function clearLine(map, x0, y0, x1, y1) {
  return clearTileSegment(map, x0, y0, x1, y1, isPassableLand);
}

/** Middle of the town: its civic centre, else the capital, else the map centre. */
export function settlementCenter(state) {
  const buildings = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
  const cc =
    buildings.find((b) => b && b.typeId === 'civic_center' && b.completed && (Number(b.hp) || 0) > 0) ||
    buildings.find((b) => b && b.typeId === 'civic_center');
  if (cc) return { x: (Number(cc.x) || 0) + (Number(cc.w) || 3) * 0.5, y: (Number(cc.y) || 0) + (Number(cc.h) || 3) * 0.5 };
  const factions = Array.isArray(state?.civFactions) ? state.civFactions : [];
  const f = factions.find((x) => x && x.isPlayer) || factions[0];
  if (f && Number.isFinite(f.capitalX) && Number.isFinite(f.capitalY)) return { x: f.capitalX, y: f.capitalY };
  const town = Array.isArray(state?.towns) ? state.towns[0] : null;
  if (town && Number.isFinite(town.x) && Number.isFinite(town.y)) return { x: town.x + 1.5, y: town.y + 1.5 };
  const w = Number.isFinite(state?.map?.width) ? state.map.width : 96;
  const h = Number.isFinite(state?.map?.height) ? state.map.height : 96;
  return { x: w * 0.5, y: h * 0.5 };
}

/* ---- state and movement ---- */
export const isAlive = (d) => !!d && d.state !== 'dead' && d.hp > 0;
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function setState(d, state, timer = 0) {
  if (d.state !== state) {
    d.state = state;
    d.stateTicks = 0;
  }
  d.timer = timer;
}

export function stand(d) {
  d.vx = 0;
  d.vy = 0;
}

/** Look towards (x, y), on the ground and on screen. */
export function faceTo(d, x, y) {
  const dx = x - d.x, dy = y - d.y;
  if (Math.abs(dx) + Math.abs(dy) < 1e-6) return;
  d.dir = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
  if (Math.abs(dx - dy) > 1e-6) d.screenFace = dx - dy >= 0 ? 1 : -1;
}

export function moveAnimal(d, nx, ny) {
  const dx = nx - d.x;
  const dy = ny - d.y;
  const step = Math.hypot(dx, dy);
  if (!(step > 0)) return false;
  faceTo(d, nx, ny);
  d.x = nx;
  d.y = ny;
  d.vx = dx;
  d.vy = dy;
  d.walkDist = (Number(d.walkDist) || 0) + step;
  return true;
}

// Short, cardinal detours around coves. Cache the route on the animal so saves
// resume the same path. A failed search is retried only after a short delay.
function bankRoute(map, d, tx, ty) {
  const x = Math.floor(d.x), y = Math.floor(d.y), w = map.width;
  const start = y * w + x, goal = Math.floor(ty) * w + Math.floor(tx);
  const parent = new Map([[start, -1]]), queue = [start];
  for (let i = 0; i < queue.length && i < 512; i++) {
    const cell = queue[i], u = cell % w, v = Math.floor(cell / w);
    if (cell === goal) {
      const path = [];
      for (let k = cell; k !== -1; k = parent.get(k)) path.push(k);
      return path;
    }
    for (const [a, b] of [[u + 1, v], [u - 1, v], [u, v + 1], [u, v - 1]]) {
      const next = b * w + a;
      if (parent.has(next) || !isPassableLand(map, a + 0.2, b + 0.2)) continue;
      parent.set(next, cell);
      queue.push(next);
    }
  }
  return [];
}

/* ---- ground spacing ---- */
const SPACING_RADIUS = 0.28; // body radius per unit of size; a pair keeps the sum of its radii apart
const SPACING_CELLS = 4096;
const SPACING_OFFSET = 1024;

function spacingRadius(d) {
  const size = Number.isFinite(d.size) && d.size > 0 ? Math.min(1.45, d.size) : 1;
  return SPACING_RADIUS * size;
}

function isGroundAnimal(d) {
  return isAlive(d) && d.species !== 'fish' && Number.isFinite(d.x) && Number.isFinite(d.y);
}

function cellKey(x, y) {
  return (Math.floor(y) + SPACING_OFFSET) * SPACING_CELLS + Math.floor(x) + SPACING_OFFSET;
}

/** A push is allowed only if its full destination and the whole segment stay on dry ground. */
function canPush(map, d, nx, ny) {
  return isPassableLand(map, nx, ny) && clearLine(map, d.x, d.y, nx, ny);
}

/** Separate one overlapping pair, keeping both on passable land when possible. */
function separatePair(map, a, b) {
  let dx = b.x - a.x, dy = b.y - a.y;
  const min = spacingRadius(a) + spacingRadius(b);
  let dist = Math.hypot(dx, dy);
  if (dist >= min) return false;
  if (dist < 1e-6) {
    // Deterministic separation direction for two animals standing on the same spot.
    const h = (Math.imul((a.id | 0) + 1, 2654435761) ^ Math.imul((b.id | 0) + 7, 2246822519)) >>> 0;
    const ang = (h / 4294967296) * TAU;
    dx = Math.cos(ang); dy = Math.sin(ang); dist = 0;
  } else {
    dx /= dist; dy /= dist;
  }
  const overlap = min - dist, half = overlap * 0.5;
  // Head-on movers sidestep to opposite sides so they pass one another instead of deadlocking.
  // Pick the tangent matching the closing velocity so the sidestep cannot cancel the step into a fixed point.
  const rvx = a.vx - b.vx, rvy = a.vy - b.vy;
  const closing = rvx * dx + rvy * dy > 1e-6;
  const pref = (rvx * (-dy) + rvy * dx) < 0 ? -1 : 1;
  const signs = closing ? [pref, -pref] : [0];
  for (let k = 0; k < signs.length; k++) {
    const side = signs[k] * overlap * 0.3;
    const px = -dy * side, py = dx * side;
    const ax = a.x - dx * half + px, ay = a.y - dy * half + py;
    const bx = b.x + dx * half - px, by = b.y + dy * half - py;
    if (canPush(map, a, ax, ay) && canPush(map, b, bx, by)) { a.x = ax; a.y = ay; b.x = bx; b.y = by; return true; }
    // Full-overlap fallback if one side is blocked: check its full destination and segment.
    const afx = a.x - dx * overlap + px * 2, afy = a.y - dy * overlap + py * 2;
    if (canPush(map, a, afx, afy)) { a.x = afx; a.y = afy; return true; }
    const bfx = b.x + dx * overlap - px * 2, bfy = b.y + dy * overlap - py * 2;
    if (canPush(map, b, bfx, bfy)) { b.x = bfx; b.y = bfy; return true; }
  }
  return false;
}

/**
 * Push living ground animals apart so they cannot walk through one another. Deterministic, O(n) expected with a hash
 * grid; fish are left alone and a push never leaves dry land. Runs once at the end of the wildlife tick.
 */
export function separateGroundAnimals(state) {
  const list = state?.civGame, map = state?.map;
  if (!Array.isArray(list) || list.length < 2 || !map) return;
  const ids = [];
  for (let i = 0; i < list.length; i++) if (isGroundAnimal(list[i])) ids.push(i);
  if (ids.length < 2) return;
  for (let pass = 0; pass < 2; pass++) {
    const cells = new Map();
    for (let k = 0; k < ids.length; k++) {
      const i = ids[k], d = list[i];
      const key = cellKey(d.x, d.y);
      let bucket = cells.get(key);
      if (!bucket) { bucket = []; cells.set(key, bucket); }
      bucket.push(i);
    }
    let moved = false;
    for (let k = 0; k < ids.length; k++) {
      const i = ids[k], a = list[i];
      const cx = Math.floor(a.x), cy = Math.floor(a.y);
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const bucket = cells.get((cy + oy + SPACING_OFFSET) * SPACING_CELLS + cx + ox + SPACING_OFFSET);
          if (!bucket) continue;
          for (let b = 0; b < bucket.length; b++) {
            const j = bucket[b];
            if (j <= i) continue;
            if (separatePair(map, a, list[j])) moved = true;
          }
        }
      }
    }
    if (!moved) break;
  }
}

export function stepToLand(map, d, tx, ty, speed) {
  const dist = Math.hypot(tx - d.x, ty - d.y);
  if (!hasTiles(map) || dist > 16 || !isPassableLand(map, tx, ty)) return steer(map, d, Math.atan2(ty - d.y, tx - d.x), speed);
  if (clearLine(map, d.x, d.y, tx, ty)) d.bank = null;
  else {
    const goal = Math.floor(ty) * map.width + Math.floor(tx);
    const route = d.bank, next = route?.path.at(-1);
    const stale = next != null && Math.hypot(next % map.width + 0.2 - d.x, Math.floor(next / map.width) + 0.2 - d.y) > 1.3;
    if (!route || stale || route.goal !== goal || (!route.path.length && --route.ttl <= 0)) {
      d.bank = { goal, path: bankRoute(map, d, tx, ty), ttl: 80 };
    }
    const path = d.bank.path;
    while (path.length) {
      const k = path[path.length - 1];
      tx = k % map.width + 0.2;
      ty = Math.floor(k / map.width) + 0.2;
      if (Math.hypot(tx - d.x, ty - d.y) > 0.05) break;
      path.pop();
    }
    if (!path.length) { stand(d); return false; }
  }
  const scale = Math.min(1, speed / Math.max(1e-8, Math.hypot(tx - d.x, ty - d.y)));
  const nx = d.x + (tx - d.x) * scale, ny = d.y + (ty - d.y) * scale;
  if (!isPassableLand(map, nx, ny)) { d.bank = null; stand(d); return false; }
  return moveAnimal(d, nx, ny);
}

const TURNS = [0, 0.45, 0.9, 1.35, 1.9, 2.5, Math.PI];
/**
 * One step along `ang`, turning no more than needed to keep off water, rocks and the map edge: first a way that is open
 * for more than a tile, else any open step. The heading is kept in fleeX/fleeY, and of two equal turns the one nearer
 * to it wins, so an animal follows a shore instead of trembling at it. With `cornered` it turns
 * at most 110 degrees, not into the arms of whoever it flees from, and stands still rather than tremble in a dead end.
 */
export function steer(map, d, ang, speed, cornered = false) {
  const turns = cornered ? 5 : TURNS.length;
  const side = Math.cos(ang) * d.fleeY - Math.sin(ang) * d.fleeX >= 0 ? 1 : -1;
  for (let far = 1; far >= (cornered ? 1 : 0); far--) {
    for (let k = 0; k < turns * 2 - 1; k++) {
      const a = ang + TURNS[(k + 1) >> 1] * (k & 1 ? side : -side);
      const cx = Math.cos(a), cy = Math.sin(a), nx = d.x + cx * speed, ny = d.y + cy * speed;
      if (!isPassableLand(map, nx, ny)) continue;
      if (far && !(isPassableLand(map, d.x + cx * 0.6, d.y + cy * 0.6) && isPassableLand(map, d.x + cx * 1.3, d.y + cy * 1.3))) continue;
      d.fleeX = cx;
      d.fleeY = cy;
      return moveAnimal(d, nx, ny);
    }
  }
  stand(d);
  return false;
}

/** Start running along (dx, dy); a hunt or a meal is given up. */
export function startFlee(d, dx, dy) {
  d.fleeX = dx;
  d.fleeY = dy;
  d.foeId = null;
  if (d.preyId != null) {
    d.preyId = null;
    if (d.hunger > 0) d.hunger = Math.min(d.hunger, CAT_TRAITS[d.species].hungry - 1500);
  }
  if (d.state === 'flee') return;
  setState(d, 'flee', 30 + Math.floor(animalRand(d) * 30));
  stand(d);
}

export function fleeSpeed(d) { return d.stamina > 0 ? DEER_FLEE_SPEED : TIRED_FLEE_SPEED; }

/* ---- people near the animals ---- */
const people = [];
let px = new Float64Array(256), py = new Float64Array(256);

/** Once per tick: every unit an animal can notice. */
export function gatherPeople(state) {
  const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
  if (px.length < units.length) { px = new Float64Array(units.length * 2); py = new Float64Array(units.length * 2); }
  let n = 0;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.action === 'dead' || u.action === 'sleep' || u.insideBuildingId != null || u.embarkedIn != null) continue;
    if (!(u.hp > 0) || !Number.isFinite(u.x) || !Number.isFinite(u.y)) continue;
    px[n] = u.x;
    py[n] = u.y;
    people[n++] = u;
  }
  people.length = n;
}

/** Nearest person within `radius` of (x, y), or null. */
export function nearestPerson(x, y, radius) {
  let best = -1, bestD2 = radius * radius;
  for (let i = 0, n = people.length; i < n; i++) {
    const dx = x - px[i], dy = y - py[i], d2 = dx * dx + dy * dy;
    if (d2 <= bestD2) { bestD2 = d2; best = i; }
  }
  return best < 0 ? null : people[best];
}

/* ---- lookups and death ---- */
/** Find an animal by id in `state.civGame`. */
export function getCivDeer(state, deerId) {
  const list = state?.civGame;
  if (!Array.isArray(list) || deerId == null) return null;
  for (let i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === deerId) return list[i];
  }
  return null;
}

/** The food left of a dead animal, or null. */
export function carcassOf(state, d) {
  const list = state.civResources;
  if (d.carcassResourceId == null || !Array.isArray(list)) return null;
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (r && r.id === d.carcassResourceId && r.type === 'food' && r.kind === 'carcass' && r.deerId === d.id) return r;
  }
  return null;
}

/**
 * Kill an animal: mark it dead and spawn its food carcass resource node.
 * @param {boolean} [byPeople] false when a cat killed it, which is no hunt of the player's
 * @returns {object|null} the carcass resource
 */
const SPECIES_CARCASS_FOOD = Object.freeze({ mammoth: 320, bison: 140, ox: 120, horse: 95, crocodile: 85, sheep: 65, wolf: 60, hyena: 55, fish: 40, monkey: 35, vulture: 30, snake: 20 });

/** Food a carcass of this species yields; the same value killCivDeer puts on the carcass node. */
export function carcassFoodFor(species) {
  return SPECIES_CARCASS_FOOD[species] || DEER_CARCASS_FOOD;
}

export function killCivDeer(state, deer, byPeople = true) {
  if (!deer || deer.state === 'dead' || YOUNG_SPECIES.has(deer.species)) return null;
  deer.hp = 0;
  setState(deer, 'dead');
  stand(deer);
  deer.preyId = null;
  deer.foeId = null;
  if (CAT_SPECIES.has(deer.species)) deer.foeTicks = 0;
  if (!Array.isArray(state.civResources)) state.civResources = [];
  const existing = carcassOf(state, deer);
  if (existing) return existing;
  let id = allocCivId(state);
  while (state.civResources.some((r) => r && r.id === id)) id = allocCivId(state);
  const res = {
    id,
    type: 'food',
    x: deer.x,
    y: deer.y,
    amount: carcassFoodFor(deer.species),
    maxAmount: carcassFoodFor(deer.species),
    kind: 'carcass',
    deerId: deer.id,
  };
  state.civResources.push(res);
  deer.carcassResourceId = res.id;
  if (byPeople && state.civStats && typeof state.civStats === 'object') {
    state.civStats.deerHunted = (Number(state.civStats.deerHunted) || 0) + 1;
  }
  return res;
}
