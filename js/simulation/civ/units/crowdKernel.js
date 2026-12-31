/**
 * Runs the two heaviest large-battle loops over flat typed arrays: pushing crowded units apart
 * and finding each unit's nearest enemy.
 *
 * Every unit reads shared input and writes only its own output slot, so any number of helper
 * threads produces bit-identical results (including zero threads). LAN lockstep depends on this.
 *
 * Separation switches here from LARGE_CROWD (2,000) units up to MAX_CROWD (32,768) on maps up
 * to 512 tiles per edge; larger worlds or radii beyond NEAREST_CAP (12) use the older loops.
 * Pure simulation module: js/simworker/crowdPool.js installs the helper-thread runner.
 */
import { cos, sin } from '../../core/detMath.js';

/** Separation switches to this kernel from this many units on. Part of the game rules: the same in every browser. */
export const LARGE_CROWD = 2000;
/** Units and map edge the shared memory is made for; larger worlds use the older loops. */
export const MAX_CROWD = 32768;
const MAX_EDGE = 512;
/** Farthest enemy that findNearestAll reports. A search with a larger radius needs the full search. */
export const NEAREST_CAP = 12;

const SEP_CELL = 1, NEAR_CELL = 2;
const RADIUS = 0.92, HARD = 0.62, NUDGE = 0.09;
/** Share of an overlap resolved per round; all neighbours push at once, so a full correction would overshoot. */
const RELAX = 0.55, MAX_PUSH = 0.25;
/** Pairs of rounds. */
const ROUNDS = 3;
const CHUNK = 256;

/** flags for separation: domain in bits 0-1, working in bit 2. */
export const DOMAIN_MASK = 3, WORKING = 4;
const SOFT = 0, HARD_A = 1, HARD_B = 2, NEAREST = 3;

/** Views on a buffer, or only its size when null. ctl: generation, next unit, helpers done, units, job, helpers. */
function layout(buffer) {
  let at = 0;
  const take = (Type, n) => {
    const view = buffer ? new Type(buffer, at, n) : null;
    at += Math.ceil((Type.BYTES_PER_ELEMENT * n) / 8) * 8;
    return view;
  };
  const n = MAX_CROWD, cells = MAX_EDGE * MAX_EDGE + 1;
  const mem = {
    ctl: take(Int32Array, 8),
    grid: take(Int32Array, 4), // cells wide, cells high
    hostile: take(Int32Array, 32), // per faction slot: bit set of hostile slots
    x: take(Float64Array, n), y: take(Float64Array, n),
    ax: take(Float64Array, n), ay: take(Float64Array, n),
    bx: take(Float64Array, n), by: take(Float64Array, n),
    id: take(Int32Array, n), flags: take(Int32Array, n), crowd: take(Int32Array, n),
    order: take(Int32Array, n), best: take(Int32Array, n),
    item: take(Int32Array, n), start: take(Int32Array, cells), mask: take(Int32Array, cells),
    tieCell: take(Float64Array, 1),
    bytes: 0,
  };
  mem.bytes = at;
  return mem;
}

export const crowdBytes = () => layout(null).bytes;
export const viewCrowdMemory = (buffer) => layout(buffer);

const cell = (v, edge, cells) => { const c = Math.floor(v / edge); return c < 0 ? 0 : c >= cells ? cells - 1 : c; };

/** Sort units 0..n-1 into cells, each cell in unit order. With marks, mask says which factions a cell holds. */
function buildGrid(mem, n, edge, width, height, marks) {
  const w = Math.ceil(width / edge), h = Math.ceil(height / edge), cells = w * h;
  const { x, y, start, item, mask, grid, flags, best } = mem;
  grid[0] = w; grid[1] = h;
  start.fill(0, 0, cells + 1);
  if (marks) mask.fill(0, 0, cells);
  for (let i = 0; i < n; i++) {
    const c = cell(x[i], edge, w) * h + cell(y[i], edge, h);
    best[i] = c; // scratch
    start[c]++;
    if (marks) mask[c] |= 1 << flags[i];
  }
  let end = 0;
  for (let c = 0; c < cells; c++) start[c] = end += start[c];
  start[cells] = n;
  for (let i = n - 1; i >= 0; i--) item[--start[best[i]]] = i;
}

/** Gentle push away from everybody within RADIUS: x,y -> ax,ay. */
function soft(mem, from, to) {
  const { x, y, ax, ay, id, flags, crowd: crowded, start, item, grid } = mem;
  const w = grid[0], h = grid[1];
  for (let i = from; i < to; i++) {
    const ux = x[i], uy = y[i];
    const x0 = cell(ux - RADIUS, SEP_CELL, w), x1 = cell(ux + RADIUS, SEP_CELL, w);
    const y0 = cell(uy - RADIUS, SEP_CELL, h), y1 = cell(uy + RADIUS, SEP_CELL, h);
    let sx = 0, sy = 0, crowd = 0;
    for (let cx = x0; cx <= x1; cx++) {
      for (let k = start[cx * h + y0], end = start[cx * h + y1 + 1]; k < end; k++) {
        const j = item[k];
        const dx = ux - x[j], dy = uy - y[j], d2 = dx * dx + dy * dy;
        if (d2 >= RADIUS * RADIUS || j === i) continue;
        crowd++;
        if (d2 < 1e-8) {
          const angle = ((id[i] * 1.61803398875) % 1) * Math.PI * 2;
          sx += cos(angle); sy += sin(angle);
        } else {
          const d = Math.sqrt(d2), weight = (RADIUS - d) / RADIUS / d;
          sx += dx * weight; sy += dy * weight;
        }
      }
    }
    crowded[i] = crowd;
    const m2 = sx * sx + sy * sy;
    if (m2 > 1) { const m = Math.sqrt(m2); sx /= m; sy /= m; }
    const damp = crowd > 2 ? 1 / (1 + Math.min(8, crowd - 2) * 0.08) : 1;
    const scale = (flags[i] & WORKING ? NUDGE * 0.5 : NUDGE) * damp;
    ax[i] = ux + sx * scale;
    ay[i] = uy + sy * scale;
  }
}

/** One round against real overlaps (same domain, closer than HARD): px,py -> qx,qy. Cells are those of x,y. */
function hard(mem, from, to, px, py, qx, qy) {
  const { x, y, id, flags, crowd, start, item, grid } = mem;
  const w = grid[0], h = grid[1];
  for (let i = from; i < to; i++) {
    const ux = px[i], uy = py[i];
    let mx = 0, my = 0;
    if (crowd[i]) {
      const flag = flags[i], domain = flag & DOMAIN_MASK, cx = cell(x[i], SEP_CELL, w), cy = cell(y[i], SEP_CELL, h);
      const y0 = cy ? cy - 1 : 0, y1 = cy < h - 1 ? cy + 1 : cy;
      for (let c = cx ? cx - 1 : 0, last = cx < w - 1 ? cx + 1 : cx; c <= last; c++) {
        for (let k = start[c * h + y0], end = start[c * h + y1 + 1]; k < end; k++) {
          const j = item[k];
          let dx = ux - px[j], dy = uy - py[j];
          const d2 = dx * dx + dy * dy;
          if (d2 >= HARD * HARD || j === i || (flags[j] & DOMAIN_MASK) !== domain) continue;
          let d = Math.sqrt(d2), overlap = HARD - d;
          if (d < 1e-6) { // same spot: the pair agrees on a direction, each takes its own side
            const low = id[i] < id[j], angle = ((low ? id[i] : id[j]) * 2.399963229728653) % (Math.PI * 2);
            dx = low ? -cos(angle) : cos(angle); dy = low ? -sin(angle) : sin(angle);
            d = 1; overlap = HARD;
          }
          const mine = flag & WORKING, theirs = flags[j] & WORKING;
          const share = mine === theirs ? 0.5 : mine ? 0.2 : 0.8; // workers hold their place
          const push = (overlap * share * 2 * RELAX) / d;
          mx += dx * push; my += dy * push;
        }
      }
      const m2 = mx * mx + my * my;
      if (m2 > MAX_PUSH * MAX_PUSH) { const s = MAX_PUSH / Math.sqrt(m2); mx *= s; my *= s; }
    }
    qx[i] = ux + mx; qy[i] = uy + my;
  }
}

/** Nearest hostile unit within NEAREST_CAP -> best (-1: none). Ties as in civCombat.js: larger tie cell x, y, unit order. */
function nearest(mem, from, to) {
  const { x, y, flags, order, best, start, item, mask, grid, hostile } = mem;
  const w = grid[0], h = grid[1], tie = mem.tieCell[0], reach = Math.ceil(NEAREST_CAP / NEAR_CELL);
  for (let i = from; i < to; i++) {
    const ux = x[i], uy = y[i], foes = hostile[flags[i]];
    let found = -1, far = NEAREST_CAP * NEAREST_CAP;
    if (foes) {
      const cx = cell(ux, NEAR_CELL, w), cy = cell(uy, NEAR_CELL, h);
      for (let r = 0; r <= reach; r++) {
        if (r > 1 && (r - 1) * NEAR_CELL * (r - 1) * NEAR_CELL > far) break;
        const x0 = cx - r, x1 = cx + r, y1 = cy + r;
        for (let gx = x0 < 0 ? 0 : x0, last = x1 < w ? x1 : w - 1; gx <= last; gx++) {
          const step = gx === x0 || gx === x1 ? 1 : r * 2; // the ring only
          for (let gy = cy - r; gy <= y1; gy += step) {
            if (gy < 0 || gy >= h) continue;
            const c = gx * h + gy;
            if (!(mask[c] & foes)) continue;
            for (let k = start[c], end = start[c + 1]; k < end; k++) {
              const j = item[k];
              if (!((foes >>> flags[j]) & 1)) continue;
              const dx = x[j] - ux, dy = y[j] - uy, d2 = dx * dx + dy * dy;
              if (d2 > far) continue;
              if (d2 === far && found >= 0) {
                const a = Math.floor(x[j] / tie) - Math.floor(x[found] / tie), b = Math.floor(y[j] / tie) - Math.floor(y[found] / tie);
                if (a < 0 || (a === 0 && (b < 0 || (b === 0 && order[j] <= order[found])))) continue;
              }
              found = j; far = d2;
            }
          }
        }
      }
    }
    best[i] = found;
  }
}

function runRange(mem, job, from, to) {
  if (job === SOFT) soft(mem, from, to);
  else if (job === HARD_A) hard(mem, from, to, mem.ax, mem.ay, mem.bx, mem.by);
  else if (job === HARD_B) hard(mem, from, to, mem.bx, mem.by, mem.ax, mem.ay);
  else nearest(mem, from, to);
}

/** Take pieces of the current job until none is left. Every thread runs this. */
export function shareWork(mem) {
  const { ctl } = mem, n = ctl[3], job = ctl[4];
  for (;;) {
    const from = Atomics.add(ctl, 1, CHUNK);
    if (from >= n) return;
    runRange(mem, job, from, Math.min(n, from + CHUNK));
  }
}

let mem = null;
/** @type {((job:number, n:number)=>void)|null} */
let pool = null;

/** Use shared memory and helper threads (null: back to this thread alone). Only between ticks. */
export function installCrowdPool(shared, run) {
  mem = shared;
  pool = shared ? run : null;
}

/** Input and output arrays, or null when this world does not fit. */
export function crowdMemory(units, width, height) {
  if (units > MAX_CROWD || !(width > 0 && width <= MAX_EDGE && height > 0 && height <= MAX_EDGE)) return null;
  if (!mem) mem = viewCrowdMemory(new ArrayBuffer(crowdBytes()));
  return mem;
}

function run(job, n) {
  if (pool) pool(job, n);
  else runRange(mem, job, 0, n);
}

/** Filled by the caller: x, y, id, flags of units 0..n-1. New positions end up in ax, ay; crowd counts the neighbours. */
export function separateCrowd(n, width, height) {
  buildGrid(mem, n, SEP_CELL, width, height, false);
  run(SOFT, n);
  for (let r = 0; r < ROUNDS; r++) { run(HARD_A, n); run(HARD_B, n); }
}

/** Filled by the caller: x, y, order, flags (faction slot 0-30) of units 0..n-1, hostile, tieCell. Result in best. */
export function findNearestAll(n, width, height) {
  buildGrid(mem, n, NEAR_CELL, width, height, true);
  run(NEAREST, n);
}
