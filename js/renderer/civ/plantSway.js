/**
 * Wind sway and "part around movers" for ground plants (render-only, pure, no DOM).
 * Lean frames shift whole pixel rows sideways (no scaling or rotating); the root rows stay put.
 */

/** Plants that bend freely: all four lean frames are used. */
const SUPPLE = [
  'tuft_lush', 'tuft_tall', 'tuft_dry', 'grass_golden', 'dune_grass', 'reeds', 'cattail_tall',
  'fern', 'fern_giant', 'flower_cream', 'flower_wild', 'daisy_patch', 'lupine', 'thistle',
];
/** Woody plants: slight leans only. */
const STIFF = ['shrub_green', 'shrub_berry', 'bush_round', 'bramble_berry', 'sapling_leaf', 'sapling_pine'];

/** kind -> strongest lean level (2 supple, 1 stiff). Anything not listed is rigid. */
export const SWAY_KINDS = Object.freeze(Object.fromEntries([...SUPPLE.map((k) => [k, 2]), ...STIFF.map((k) => [k, 1])]));
export function swayLevel(kind) { return SWAY_KINDS[kind] || 0; }

/** Art-pixel shift of the top row per frame: 1 slight right, 2 strong right, 3 strong left, 4 slight left. */
const SHIFT = [0, 1, 2, -2, -1];
/** Share of the height that never moves. */
const ROOT = 0.25;

/** Number of 8-connected groups of solid pixels. */
export function pieces(rows) {
  const solid = new Set();
  rows.forEach((row, y) => { for (let x = 0; x < row.length; x++) if (row[x] !== '.') solid.add(y * 256 + x); });
  let n = 0;
  for (const start of solid) {
    n++;
    const stack = [start];
    solid.delete(start);
    while (stack.length) {
      const p = stack.pop();
      for (const d of [-257, -256, -255, -1, 1, 255, 256, 257]) if (solid.delete(p + d)) stack.push(p + d);
    }
  }
  return n;
}

/**
 * Shift rows so that the top `breaks[k]` rows move at least k+1 pixels. `pad` blank columns are added on
 * both sides, so the bottom-centre anchor stays where it was.
 */
function shifted(rows, width, breaks, dir) {
  const pad = breaks.length;
  return rows.map((row, y) => {
    let s = 0;
    for (const b of breaks) if (y < b) s++;
    const left = pad + dir * s;
    return '.'.repeat(left) + row.padEnd(width, '.') + '.'.repeat(2 * pad - left);
  });
}

function bend(rows, width, amp, dir) {
  const h = rows.length, movable = h - Math.max(1, Math.round(h * ROOT));
  // Ideal rows where the shift steps up: a curve that bends more towards the tip.
  const ideal = Array.from({ length: amp }, (_, k) => Math.max(1, Math.round(movable * (1 - ((k + 0.5) / amp) ** (1 / 1.5)))));
  // Try step rows nearest the ideal first; take the first that does not break any blade off.
  const options = [];
  const walk = (breaks, max, cost) => {
    if (breaks.length === amp) { options.push({ breaks, cost }); return; }
    for (let b = max; b >= 1; b--) walk([...breaks, b], b - 1, cost + Math.abs(b - ideal[breaks.length]));
  };
  walk([], movable, 0);
  options.sort((a, b) => a.cost - b.cost);
  const limit = pieces(rows);
  for (const { breaks } of options) {
    const out = shifted(rows, width, breaks, dir);
    if (pieces(out) <= limit) return out;
  }
  return null;
}

/**
 * Rows of a leaning frame (1..4) made from the upright rows; other frames return the input.
 * Falls back to a smaller lean when the full one would detach pixels.
 */
export function swayRows(rows, frame) {
  const s = SHIFT[frame] || 0;
  if (!s || !rows?.length) return rows;
  const width = Math.max(...rows.map((r) => r.length)), dir = Math.sign(s);
  for (let amp = Math.abs(s); amp > 0; amp--) {
    const out = bend(rows, width, amp, dir);
    if (out) return out;
  }
  return rows;
}

/* ---- wind: gusts that drift towards screen right, a pure function of tile position and time ---- */

function lattice(ix, iy) {
  let h = (Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise(x, y) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  let fx = x - x0, fy = y - y0;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = lattice(x0, y0), b = lattice(x0 + 1, y0), c = lattice(x0, y0 + 1), d = lattice(x0 + 1, y0 + 1);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

/** Tiles per second the gusts travel. */
const GUST_SPEED = 2.2;
const CALM = 0.56;

/** Gust strength 0..1 at tile (x, y), time in seconds. Mostly 0 (calm). */
export function windAt(x, y, time) {
  const along = (x - y) * 0.7071 - time * GUST_SPEED, across = (x + y) * 0.7071;
  return Math.max(0, noise(along / 5, across / 9) - CALM) / (1 - CALM);
}

/** Lean level from the wind: 0 upright, 1 slight, 2 strong. Each spot has its own slight stubbornness. */
export function windLevel(x, y, time) {
  const w = windAt(x, y, time) - lattice(Math.round(x * 16), Math.round(y * 16)) * 0.12;
  return w > 0.5 ? 2 : w > 0.1 ? 1 : 0;
}

/** Frame for a lean of `level` (0..2) towards screen `side` (+1 right, -1 left), allowing for a mirrored draw. */
export function leanFrame(level, side, flip) {
  if (!level) return 0;
  const right = (side > 0) !== flip;
  if (right) return level > 1 ? 2 : 1;
  return level > 1 ? 3 : 4;
}

/* ---- movers: rebuilt once per frame from walking units and animals near the view ---- */

/** Plants this close (tiles) to a mover lean away; inside NEAR they lean hard. */
export const PART_RADIUS = 0.6;
const NEAR = 0.38;
const PER_CELL = 6;
const UNIT_MOVES = new Set(['walk', 'haul']);
const GAME_MOVES = new Set(['walk', 'run', 'flee', 'stalk', 'chase', 'hunt', 'charge']);

const cells = new Map(); // tile cell -> [x, y, x, y, ...] of movers whose radius touches it

function addMover(x, y) {
  const x1 = Math.floor(x + PART_RADIUS), y1 = Math.floor(y + PART_RADIUS);
  for (let cy = Math.floor(y - PART_RADIUS); cy <= y1; cy++) {
    for (let cx = Math.floor(x - PART_RADIUS); cx <= x1; cx++) {
      const key = cy * 65536 + cx;
      let list = cells.get(key);
      if (!list) cells.set(key, list = []);
      if (list.length < PER_CELL * 2) list.push(x, y);
    }
  }
}

/** Collect movers inside the tile bounds. `hidden(unit)` drops units the player must not see. */
export function collectMovers(state, bounds, hidden = null, drawList = null) {
  cells.clear();
  const minX = bounds.minX - 1, maxX = bounds.maxX + 1, minY = bounds.minY - 1, maxY = bounds.maxY + 1;
  const units = state?.civUnits;
  if (Array.isArray(units)) {
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || !UNIT_MOVES.has(u.action) || !(u.x >= minX && u.x <= maxX && u.y >= minY && u.y <= maxY)) continue;
      if (u.insideBuildingId != null || u.embarkedIn != null || (hidden && hidden(u))) continue;
      addMover(u.x, u.y);
    }
  }
  const game = state?.civGame;
  if (Array.isArray(game)) {
    for (let i = 0; i < game.length; i++) {
      const d = game[i];
      if (!d || !GAME_MOVES.has(d.state) || !(d.x >= minX && d.x <= maxX && d.y >= minY && d.y <= maxY)) continue;
      addMover(d.x, d.y);
    }
  }
  // Decorative animals have no game entity. Use the visible feet, not airborne sprites.
  if (drawList) for (const item of drawList) {
    const a = item.animal;
    if (item.kind !== 'wildlife' || !a || a.id != null || a.alt > 0) continue;
    if (a.speed > 0.05 || a.clip === 'walk' || a.clip === 'run') addMover(a.x, a.y);
  }
  return cells.size > 0;
}

/**
 * How a plant at (x, y) is pushed by the last collected movers: 0 none, else ±1 / ±2 where the sign is the
 * screen side it leans to (away from the closest mover).
 */
export function partAt(x, y) {
  const list = cells.get(Math.floor(y) * 65536 + Math.floor(x));
  if (!list) return 0;
  let best = PART_RADIUS * PART_RADIUS, side = 0;
  for (let i = 0; i < list.length; i += 2) {
    const dx = x - list[i], dy = y - list[i + 1], d2 = dx * dx + dy * dy;
    if (d2 < best) { best = d2; side = dx - dy >= 0 ? 1 : -1; }
  }
  return side * (best < NEAR * NEAR ? 2 : 1);
}
