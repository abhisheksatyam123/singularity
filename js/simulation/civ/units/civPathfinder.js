/**
 * Bounded 8-way JPS/A* pathfinder for Civ+RTS land, naval, and air units.
 *
 * Upgrades inspired by 0 A.D.:
 * - Chunked connected-component reachability pre-check (`civRegionMap.js`) to reject
 *   unreachable goals in O(1) instead of burning 2,500 expansions.
 * - Online Jump Point Search (JPS) inside `searchSimplified` (zero persistent cache RAM)
 *   to skip symmetric open-space expansions.
 * - Versioned path cache (`passabilityVer`) checked before any building-index or Set work.
 * - Pooled typed-array binary min-heap, reversal buffer, and probe buffer (zero GC per search).
 * - O(1) building-grid lookup via `civBuildingIndex.js` (no linear scans or `new Set()`).
 *
 * Pure simulation module: zero DOM, zero `performance.now`, zero UI/renderer imports.
 */

import { isGatePassage } from '../../../config/civ/palisade.js';
import { isWetTileValue } from './tileWater.js';
import { hasLineOfSight, isLandFootDry, smoothUnitPath } from './civSteering.js';
import { BUILDING_CELL_SIZE, pointInBuilding, rebuildBuildingIndex } from './civBuildingIndex.js';
import {
  areTilesReachable,
  ensureRegionMap,
  findNearestReachableTile,
  invalidateCivRegionMaps,
} from './civRegionMap.js';
import { hasSplineBridgeAt } from '../../transport/spline/splineNet.js';
import { hypot } from '../../core/detMath.js';

const PATH_CACHE_MAX = 256;
const DEFAULT_MAX_NODES = 160;
export const MAX_ASTAR_PATHS_PER_TICK = 48;
const SQRT2 = Math.SQRT2;

const DIRS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2],
];

/**
 * Lazily attach a non-enumerable LRU path cache Map to `state`.
 * @param {object} state
 * @returns {Map<string, { ver: number, simplified: Array<{ x: number, y: number }>, probes?: Int32Array }>}
 */
function ensurePathCache(state) {
  if (!(state._civPathCache instanceof Map)) {
    Object.defineProperty(state, '_civPathCache', {
      value: new Map(),
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }
  return state._civPathCache;
}

/**
 * Read the monotonic non-enumerable passability version stamp on `state`.
 * @param {object} state
 * @returns {number}
 */
export function getCivPassabilityVersion(state) {
  return state && Number.isFinite(state._civPassabilityVer) ? state._civPassabilityVer : 0;
}

/**
 * Increment the passability version stamp on `state` (called whenever buildings, gates,
 * canals, or bridges change passability).
 * @param {object} state
 * @returns {number}
 */
export function bumpCivPassabilityVersion(state) {
  if (!state || typeof state !== 'object') return 0;
  const next = getCivPassabilityVersion(state) + 1;
  if (!Object.prototype.hasOwnProperty.call(state, '_civPassabilityVer')) {
    Object.defineProperty(state, '_civPassabilityVer', {
      value: next,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  } else {
    state._civPassabilityVer = next;
  }
  return next;
}

/**
 * Lazily attach a non-enumerable per-tick A* budget tracker `{ tick, used }` to `state`.
 * @param {object} state
 * @returns {{ tick: number, used: number }}
 */
function ensurePathBudget(state) {
  const curTick = Number.isFinite(state?.tick) ? state.tick : 0;
  if (!state._civPathBudget || typeof state._civPathBudget !== 'object') {
    Object.defineProperty(state, '_civPathBudget', {
      value: { tick: curTick, used: 0 },
      writable: true,
      configurable: true,
      enumerable: false,
    });
  } else if (state._civPathBudget.tick !== curTick) {
    state._civPathBudget.tick = curTick;
    state._civPathBudget.used = 0;
  }
  return state._civPathBudget;
}

/**
 * Campaign and multiplayer: give orders issued between ticks a full search budget. The budget is
 * not saved, so without this a live game and a just-loaded one could defer different orders.
 * @param {object} state
 */
export function releaseCivPathBudget(state) {
  if (state?._civPathBudget && deterministicCivPaths(state)) state._civPathBudget.used = 0;
}

/**
 * Clear the cached Civ+RTS path table and region maps on `state` (call when bridges,
 * canals, gates, or buildings change passability).
 * @param {object} state
 */
export function invalidateCivPathCache(state) {
  if (!state || typeof state !== 'object') return;
  bumpCivPassabilityVersion(state);
  if (state._civPathCache instanceof Map) {
    state._civPathCache.clear();
  }
  invalidateCivRegionMaps(state);
}

/**
 * Return pathfinding cache & per-tick A* budget diagnostics for `state`.
 * @param {object} state
 * @returns {{ cacheSize: number, budgetUsed: number, budgetLimit: number, passabilityVer: number }}
 */
export function getCivPathStats(state) {
  const cacheSize = state?._civPathCache instanceof Map ? state._civPathCache.size : 0;
  const curTick = Number.isFinite(state?.tick) ? state.tick : 0;
  const budget = state?._civPathBudget;
  const budgetUsed =
    budget && typeof budget === 'object' && budget.tick === curTick
      ? Math.max(0, Number(budget.used) || 0)
      : 0;
  return {
    cacheSize,
    budgetUsed,
    budgetLimit: MAX_ASTAR_PATHS_PER_TICK,
    passabilityVer: getCivPassabilityVersion(state),
  };
}

/**
 * Octile distance heuristic for 8-way grid movement.
 */
function octile(ax, ay, bx, by) {
  const dx = Math.abs(ax - bx);
  const dy = Math.abs(ay - by);
  return dx > dy ? dx + (SQRT2 - 1) * dy : dy + (SQRT2 - 1) * dx;
}

// --- Pooled typed-array binary min-heap (zero heap allocations per search) ---
const heap = {
  nodes: new Int32Array(512),
  f: new Float64Array(512),
  len: 0,
};

function heapEnsure(need) {
  if (heap.nodes.length >= need) return;
  let cap = heap.nodes.length;
  while (cap < need) cap <<= 1;
  const nn = new Int32Array(cap);
  nn.set(heap.nodes);
  const nf = new Float64Array(cap);
  nf.set(heap.f);
  heap.nodes = nn;
  heap.f = nf;
}

function heapPush(node, fVal) {
  let i = heap.len;
  if (i >= heap.nodes.length) heapEnsure(i + 1);
  const nodes = heap.nodes;
  const fs = heap.f;
  heap.len = i + 1;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (fs[parent] <= fVal) break;
    nodes[i] = nodes[parent];
    fs[i] = fs[parent];
    i = parent;
  }
  nodes[i] = node;
  fs[i] = fVal;
}

function heapPop() {
  const nodes = heap.nodes;
  const fs = heap.f;
  const top = nodes[0];
  const n = --heap.len;
  if (n > 0) {
    const lastNode = nodes[n];
    const lastF = fs[n];
    let i = 0;
    while (true) {
      const left = (i << 1) + 1;
      const right = left + 1;
      let smallest = i;
      let smallestF = lastF;
      if (left < n && fs[left] < smallestF) {
        smallest = left;
        smallestF = fs[left];
      }
      if (right < n && fs[right] < smallestF) {
        smallest = right;
      }
      if (smallest === i) break;
      nodes[i] = nodes[smallest];
      fs[i] = fs[smallest];
      i = smallest;
    }
    nodes[i] = lastNode;
    fs[i] = lastF;
  }
  return top;
}

// --- Pooled per-tile A*/JPS scratch buffers & probe/path reconstruction buffers ---
const TESTED = 1, PASSABLE = 2, CLOSED = 4;
let scratch = null;
let searchNumber = 0;
let revBuf = new Int32Array(256);
let probeBuf = new Int32Array(512);
let probeLen = 0;

function searchScratch(size) {
  if (!scratch || scratch.seen.length < size) {
    scratch = {
      seen: new Uint32Array(size),
      gScore: new Float64Array(size),
      cameFrom: new Int32Array(size),
      state: new Uint8Array(size),
    };
    searchNumber = 0;
  }
  return scratch;
}

function nextSearch() {
  if (searchNumber === 0xffffffff) {
    scratch.seen.fill(0);
    searchNumber = 0;
  }
  return ++searchNumber;
}

function recordProbe(code) {
  if (probeLen >= probeBuf.length) {
    const next = new Int32Array(probeBuf.length << 1);
    next.set(probeBuf);
    probeBuf = next;
  }
  probeBuf[probeLen++] = code;
}

function ensureRevBuf(need) {
  if (revBuf.length < need) {
    let cap = revBuf.length;
    while (cap < need) cap <<= 1;
    revBuf = new Int32Array(cap);
  }
}

/**
 * Honor optional `b.gateMode` (`'locked'` blocks all, `'open'` allows passage, `'auto'`/default keeps faction rule).
 */
export function shouldAllowGatePassage(b, moverFactionId, x, y) {
  if (!b) return false;
  if (b.gateMode === 'locked') return false;
  if (b.gateMode === 'open') return isGatePassage(b, b.factionId, x, y);
  return isGatePassage(b, moverFactionId, x, y);
}

/**
 * O(1) tile-blocking test against `civBuildingIndex`, excluding uncommitted foundations and
 * buildings that contain `(sx, sy)` or `(gx, gy)` while honoring faction gate passages/modes.
 */
function isTileBlockedByBuildingIndex(index, tx, ty, sx, sy, gx, gy, moverFactionId) {
  if (!index) return false;
  const { buildings, far, items, start, height } = index;
  if (buildings.length === 0) return false;

  const px = tx + 0.5;
  const py = ty + 0.5;
  for (let i = 0; i < far.length; i++) {
    const b = buildings[far[i]];
    if (!b || b.committed === false || (Number(b.hp) || 0) <= 0) continue;
    const bx = Math.floor(Number(b.x) || 0);
    const by = Math.floor(Number(b.y) || 0);
    const bw = Math.max(1, Math.floor(Number(b.w) || 1));
    const bh = Math.max(1, Math.floor(Number(b.h) || 1));
    if (tx < bx || tx >= bx + bw || ty < by || ty >= by + bh) continue;
    if ((gx >= bx && gx < bx + bw && gy >= by && gy < by + bh) || (sx >= bx && sx < bx + bw && sy >= by && sy < by + bh)) {
      continue;
    }
    if (!shouldAllowGatePassage(b, moverFactionId, tx, ty)) return true;
  }

  const cx = Math.floor(px / BUILDING_CELL_SIZE) - index.left;
  const cy = Math.floor(py / BUILDING_CELL_SIZE) - index.top;
  if (!(cx >= 0 && cy >= 0 && cx < index.width && cy < height)) return false;
  const c = cx * height + cy;
  for (let j = start[c], end = start[c + 1]; j < end; j++) {
    const b = buildings[items[j]];
    if (!b || b.committed === false || (Number(b.hp) || 0) <= 0) continue;
    const bx = Math.floor(Number(b.x) || 0);
    const by = Math.floor(Number(b.y) || 0);
    const bw = Math.max(1, Math.floor(Number(b.w) || 1));
    const bh = Math.max(1, Math.floor(Number(b.h) || 1));
    if (tx < bx || tx >= bx + bw || ty < by || ty >= by + bh) continue;
    if ((gx >= bx && gx < bx + bw && gy >= by && gy < by + bh) || (sx >= bx && sx < bx + bw && sy >= by && sy < by + bh)) {
      continue;
    }
    if (!shouldAllowGatePassage(b, moverFactionId, tx, ty)) return true;
  }
  return false;
}

/**
 * Simplify a grid waypoint list by dropping collinear intermediate steps.
 * @param {Array<{ x: number, y: number }>} pts
 * @returns {Array<{ x: number, y: number }>}
 */
function simplifyWaypoints(pts) {
  if (pts.length <= 2) return pts;
  const out = [pts[0]];
  let prevDx = Math.sign(pts[1].x - pts[0].x);
  let prevDy = Math.sign(pts[1].y - pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const dx = Math.sign(pts[i + 1].x - pts[i].x);
    const dy = Math.sign(pts[i + 1].y - pts[i].y);
    if (dx !== prevDx || dy !== prevDy) {
      out.push(pts[i]);
      prevDx = dx;
      prevDy = dy;
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/**
 * Clone cached waypoints and attach the exact fractional destination.
 * @param {Array<{ x: number, y: number }>} cached
 * @param {number} x1
 * @param {number} y1
 * @returns {Array<{ x: number, y: number }>}
 */
function instantiatePath(cached, x1, y1) {
  const out = new Array(cached.length);
  for (let i = 0; i < cached.length; i++) {
    out[i] = { x: cached[i].x, y: cached[i].y };
  }
  if (out.length > 0) {
    out[out.length - 1] = { x: x1, y: y1 };
  } else {
    out.push({ x: x1, y: y1 });
  }
  return out;
}

/**
 * True when the pathfinder must be independent of its transient A* cache history.
 * @param {object} state
 * @returns {boolean}
 */
export function deterministicCivPaths(state) {
  return !!(
    state &&
    state.history10k &&
    state.history10k.enabled &&
    !(state.civRts && state.civRts.battleLab) &&
    !state._simArena
  );
}

/** Node budget of a search. */
function nodeBudget(opts) {
  return Math.max(16, Math.floor(Number(opts.maxNodes) || DEFAULT_MAX_NODES));
}

/** The search's passability test using O(1) `civBuildingIndex` lookup (zero Set allocation). */
function passabilityTest(state, tiles, width, height, sx, sy, gx, gy, domain, moverFactionId) {
  const isNaval = domain === 'naval';
  const hasBuildings = !isNaval && Array.isArray(state.civBuildings) && state.civBuildings.length > 0;
  const bIndex = hasBuildings ? rebuildBuildingIndex(state) : null;
  const goalIdx = gy * width + gx;
  const det = deterministicCivPaths(state);

  return (tx, ty) => {
    if (tx < 0 || ty < 0 || tx >= width || ty >= height) return false;
    const idx = ty * width + tx;
    if (idx === goalIdx && (isNaval || !det)) return true;
    if (idx !== goalIdx && bIndex && isTileBlockedByBuildingIndex(bIndex, tx, ty, sx, sy, gx, gy, moverFactionId)) {
      return false;
    }
    const tile = tiles[idx];
    if (!tile) return false;
    const isWater = isWetTileValue(tile);
    if (isNaval) return isWater;
    if (!isWater) return true;
    return det ? isLandFootDry(state, tx + 0.25, ty + 0.25) : hasSplineBridgeAt(state, tx + 0.5, ty + 0.5, 1.6);
  };
}

/** True when every tile the cached search looked at still gives the same answer. */
function sameProbes(probes, isPassable, width) {
  for (let i = 0; i < probes.length; i++) {
    const code = probes[i];
    const idx = code >> 1;
    if (isPassable(idx % width, (idx / width) | 0) !== ((code & 1) === 1)) return false;
  }
  return true;
}

/**
 * Online Jump Point Search (JPS) with fallback-free corner-cut prevention and deterministic
 * neighbor ordering. Reuses module typed arrays (`seen`, `gScore`, `cameFrom`, `state`, `heap`,
 * `revBuf`, `probeBuf`). When `recordProbes` is true, logs every queried tile so cache hits
 * remain 100% deterministic across save/load and direct tile edits.
 */
function searchSimplifiedJPS(isTilePassable, width, size, sx, sy, gx, gy, maxNodes, recordProbesFlag = false) {
  const startIdx = sy * width + sx;
  const goalIdx = gy * width + gx;
  const { seen, gScore, cameFrom, state: tileState } = searchScratch(size);
  const run = nextSearch();
  const maxJumpDist = Math.max(32, maxNodes);
  probeLen = 0;

  const isPassable = (tx, ty) => {
    if (tx < 0 || ty < 0 || tx >= width) return false;
    const idx = ty * width + tx;
    if (idx < 0 || idx >= size) return false;
    if (seen[idx] !== run) {
      seen[idx] = run;
      tileState[idx] = 0;
      gScore[idx] = Infinity;
      cameFrom[idx] = -1;
    }
    const known = tileState[idx];
    if (known & TESTED) return (known & PASSABLE) !== 0;
    const ok = isTilePassable(tx, ty);
    tileState[idx] = known | TESTED | (ok ? PASSABLE : 0);
    if (recordProbesFlag) recordProbe(idx * 2 + (ok ? 1 : 0));
    return ok;
  };

  // JPS jump step matching our non-corner-cutting 8-way rules:
  // a diagonal move (dx, dy) is allowed only if (x+dx, y) AND (x, y+dy) are passable.
  const jump = (x, y, dx, dy) => {
    let cx = x;
    let cy = y;
    for (let step = 0; step < maxJumpDist; step++) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!isPassable(nx, ny)) return -1;
      if (dx !== 0 && dy !== 0) {
        if (!isPassable(cx + dx, cy) || !isPassable(cx, cy + dy)) return -1;
      }
      if (nx === gx && ny === gy) return ny * width + nx;

      // Forced neighbors under non-corner-cutting rules:
      // Wait: if we step orthogonally (dx, 0) and (nx, y+1) is blocked while (nx+dx, y+1) is open,
      // you CANNOT cut directly diagonally from (nx, y) to (nx+dx, y+1); the forced corner is reached
      // via (nx+dx, y). That means forced neighbors happen when stepping PAST a blocked flank tile:
      // i.e., previous tile flank (cx, y±1) blocked AND current flank (nx, y±1) open!
      if (dx !== 0 && dy === 0) {
        if ((!isPassable(cx, cy + 1) && isPassable(nx, cy + 1)) ||
            (!isPassable(cx, cy - 1) && isPassable(nx, cy - 1))) {
          return ny * width + nx;
        }
      } else if (dx === 0 && dy !== 0) {
        if ((!isPassable(cx + 1, cy) && isPassable(cx + 1, ny)) ||
            (!isPassable(cx - 1, cy) && isPassable(cx - 1, ny))) {
          return ny * width + nx;
        }
      } else {
        // Diagonal step: check cardinal jump points along horizontal and vertical axes.
        if (jump(nx, ny, dx, 0) >= 0 || jump(nx, ny, 0, dy) >= 0) {
          return ny * width + nx;
        }
      }
      cx = nx;
      cy = ny;
    }
    return -1;
  };

  heap.len = 0;
  seen[startIdx] = run;
  tileState[startIdx] = TESTED | PASSABLE;
  cameFrom[startIdx] = -1;
  gScore[startIdx] = 0;
  heapPush(startIdx, octile(sx, sy, gx, gy));

  let expanded = 0;
  let found = false;

  while (heap.len > 0 && expanded < maxNodes) {
    const current = heapPop();
    if (tileState[current] & CLOSED) continue;
    if (current === goalIdx) {
      found = true;
      break;
    }
    tileState[current] |= CLOSED;
    expanded++;

    const cx = current % width;
    const cy = (current - cx) / width;
    const curG = gScore[current];
    const parent = cameFrom[current];

    // Prune directions based on parent -> current travel vector when available.
    if (parent < 0) {
      for (let d = 0; d < 8; d++) {
        const dx = DIRS[d][0];
        const dy = DIRS[d][1];
        const jIdx = jump(cx, cy, dx, dy);
        if (jIdx < 0 || (tileState[jIdx] & CLOSED)) continue;
        const jx = jIdx % width;
        const jy = (jIdx - jx) / width;
        const tg = curG + octile(cx, cy, jx, jy);
        if (tg < gScore[jIdx]) {
          cameFrom[jIdx] = current;
          gScore[jIdx] = tg;
          heapPush(jIdx, tg + octile(jx, jy, gx, gy));
        }
      }
    } else {
      const px = parent % width;
      const py = (parent - px) / width;
      const dx = Math.sign(cx - px);
      const dy = Math.sign(cy - py);

      // Push pruned candidates inline without array allocations.
      const tryDir = (ndX, ndY) => {
        const jIdx = jump(cx, cy, ndX, ndY);
        if (jIdx < 0 || (tileState[jIdx] & CLOSED)) return;
        const jx = jIdx % width;
        const jy = (jIdx - jx) / width;
        const tg = curG + octile(cx, cy, jx, jy);
        if (tg < gScore[jIdx]) {
          cameFrom[jIdx] = current;
          gScore[jIdx] = tg;
          heapPush(jIdx, tg + octile(jx, jy, gx, gy));
        }
      };

      if (dx !== 0 && dy !== 0) {
        tryDir(dx, 0);
        tryDir(0, dy);
        tryDir(dx, dy);
      } else if (dx !== 0) {
        tryDir(dx, 0);
        if (!isPassable(cx - dx, cy + 1) && isPassable(cx, cy + 1)) {
          tryDir(0, 1);
          tryDir(dx, 1);
        }
        if (!isPassable(cx - dx, cy - 1) && isPassable(cx, cy - 1)) {
          tryDir(0, -1);
          tryDir(dx, -1);
        }
      } else {
        tryDir(0, dy);
        if (!isPassable(cx + 1, cy - dy) && isPassable(cx + 1, cy)) {
          tryDir(1, 0);
          tryDir(1, dy);
        }
        if (!isPassable(cx - 1, cy - dy) && isPassable(cx - 1, cy)) {
          tryDir(-1, 0);
          tryDir(-1, dy);
        }
      }
    }
  }

  if (!found) {
    return { found: false, simplified: [{ x: gx + 0.5, y: gy + 0.5 }] };
  }

  // Reconstruct path into pooled Int32Array `revBuf`, expanding jump segments only for corner nodes.
  let revLen = 0;
  let cur = goalIdx;
  while (cur >= 0 && cur !== startIdx) {
    if (revLen >= revBuf.length) ensureRevBuf(revLen + 1);
    revBuf[revLen++] = cur;
    cur = cameFrom[cur];
  }
  const pts = new Array(revLen);
  for (let i = 0; i < revLen; i++) {
    const idx = revBuf[revLen - 1 - i];
    const tx = idx % width;
    const ty = (idx - tx) / width;
    pts[i] = { x: tx + 0.5, y: ty + 0.5 };
  }
  return { found: true, simplified: simplifyWaypoints(pts) };
}

/**
 * Bounded 8-way A* search (fallback for tight mazes / short distances).
 * Reuses module typed arrays (`seen`, `gScore`, `cameFrom`, `state`, `heap`, `revBuf`, `probeBuf`).
 */
function searchSimplified(isTilePassable, width, size, sx, sy, gx, gy, maxNodes, recordProbesFlag = false) {
  // Use online JPS for longer searches where open-space jumping dominates!
  const manhattan = Math.abs(gx - sx) + Math.abs(gy - sy);
  if (manhattan >= 6 && maxNodes >= 64) {
    const jpsRes = searchSimplifiedJPS(isTilePassable, width, size, sx, sy, gx, gy, maxNodes, recordProbesFlag);
    if (jpsRes.found) return jpsRes;
  }

  const startIdx = sy * width + sx;
  const goalIdx = gy * width + gx;
  const { seen, gScore, cameFrom, state: tileState } = searchScratch(size);
  const run = nextSearch();
  probeLen = 0;

  const isPassable = (tx, ty) => {
    if (tx < 0 || ty < 0 || tx >= width) return false;
    const idx = ty * width + tx;
    if (idx < 0 || idx >= size) return false;
    if (seen[idx] !== run) {
      seen[idx] = run;
      tileState[idx] = 0;
      gScore[idx] = Infinity;
      cameFrom[idx] = -1;
    }
    const known = tileState[idx];
    if (known & TESTED) return (known & PASSABLE) !== 0;
    const ok = isTilePassable(tx, ty);
    tileState[idx] = known | TESTED | (ok ? PASSABLE : 0);
    if (recordProbesFlag) recordProbe(idx * 2 + (ok ? 1 : 0));
    return ok;
  };

  heap.len = 0;
  seen[startIdx] = run;
  tileState[startIdx] = 0;
  cameFrom[startIdx] = -1;
  gScore[startIdx] = 0;
  heapPush(startIdx, octile(sx, sy, gx, gy));

  let expanded = 0;
  let found = false;

  while (heap.len > 0 && expanded < maxNodes) {
    const current = heapPop();
    if (tileState[current] & CLOSED) continue;
    if (current === goalIdx) {
      found = true;
      break;
    }
    tileState[current] |= CLOSED;
    expanded++;

    const cx = current % width;
    const cy = (current - cx) / width;
    const curG = gScore[current];

    for (let d = 0; d < 8; d++) {
      const dir = DIRS[d];
      const nx = cx + dir[0];
      const ny = cy + dir[1];
      if (!isPassable(nx, ny)) continue;

      if (dir[0] !== 0 && dir[1] !== 0) {
        if (!isPassable(cx + dir[0], cy) || !isPassable(cx, cy + dir[1])) continue;
      }

      const nIdx = ny * width + nx;
      if (tileState[nIdx] & CLOSED) continue;

      const tentativeG = curG + dir[2];
      if (tentativeG < gScore[nIdx]) {
        cameFrom[nIdx] = current;
        gScore[nIdx] = tentativeG;
        heapPush(nIdx, tentativeG + octile(nx, ny, gx, gy));
      }
    }
  }

  if (!found) return { found: false, simplified: [{ x: gx + 0.5, y: gy + 0.5 }] };

  let revLen = 0;
  let cur = goalIdx;
  while (cur >= 0 && cur !== startIdx) {
    if (revLen >= revBuf.length) ensureRevBuf(revLen + 1);
    revBuf[revLen++] = cur;
    cur = cameFrom[cur];
  }
  const rev = new Array(revLen);
  for (let i = 0; i < revLen; i++) {
    const idx = revBuf[revLen - 1 - i];
    const tx = idx % width;
    const ty = (idx - tx) / width;
    rev[i] = { x: tx + 0.5, y: ty + 0.5 };
  }
  return { found: true, simplified: simplifyWaypoints(rev) };
}

/**
 * True when the search is not needed: the smoother would reduce its result to the straight line to `(endX, endY)`.
 * A clear straight route needs no node expansions and is not limited by maxNodes.
 * `endX, endY` must be the last waypoint handed to `smoothUnitPath`. The line's edge-connected chain of tiles has to
 * be open too: the search also avoids unfinished buildings, which the line of sight ignores, and may then find no way.
 */
function isStraightRoute(state, isPassable, x0, y0, endX, endY, gx, gy, domain) {
  let tx = Math.floor(x0), ty = Math.floor(y0);
  const dx = endX - x0, dy = endY - y0;
  const stepX = Math.sign(dx), stepY = Math.sign(dy);
  const perX = dx ? Math.abs(1 / dx) : Infinity, perY = dy ? Math.abs(1 / dy) : Infinity;
  let nextX = dx ? (dx > 0 ? tx + 1 - x0 : x0 - tx) * perX : Infinity;
  let nextY = dy ? (dy > 0 ? ty + 1 - y0 : y0 - ty) * perY : Infinity;
  for (let left = Math.abs(gx - tx) + Math.abs(gy - ty); left > 0; left--) {
    if (nextX <= nextY) { tx += stepX; nextX += perX; } else { ty += stepY; nextY += perY; }
    if (!isPassable(tx, ty)) return false;
  }
  return tx === gx && ty === gy && hasLineOfSight(state, x0, y0, endX, endY, domain);
}

/**
 * Compute a waypoint list from `(x0, y0)` to `(x1, y1)` for a Civ+RTS unit.
 * Uses chunked connectivity short-circuiting (`civRegionMap.js`), online JPS/A* with
 * pooled typed arrays, and a versioned per-state LRU cache (256 entries).
 *
 * @param {object} state
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {{ domain?: 'land'|'naval'|'air', maxNodes?: number, factionId?: number|string|null, ignoreBudget?: boolean, snapToReachable?: boolean }} [opts={}]
 * @returns {Array<{ x: number, y: number }>}
 */
export function findCivUnitPath(state, x0, y0, x1, y1, opts = {}) {
  let destX = Number.isFinite(x1) ? x1 : (Number.isFinite(x0) ? x0 : 0);
  let destY = Number.isFinite(y1) ? y1 : (Number.isFinite(y0) ? y0 : 0);

  if (!Number.isFinite(x0) || !Number.isFinite(y0)) {
    return [{ x: destX, y: destY }];
  }

  const domain = opts.domain || 'land';
  const det = deterministicCivPaths(state);
  const land = domain === 'land' && det;
  if (domain === 'air' || (!land && hypot(destX - x0, destY - y0) <= 2.5)) {
    return [{ x: destX, y: destY }];
  }

  const map = state?.map;
  const tiles = map?.tiles;
  const width = Number.isInteger(map?.width) ? map.width : 0;
  const height = Number.isInteger(map?.height) ? map.height : 0;
  if (!Array.isArray(tiles) || width <= 0 || height <= 0 || tiles.length < width * height) {
    return [{ x: destX, y: destY }];
  }

  const sx = Math.max(0, Math.min(width - 1, Math.floor(x0)));
  const sy = Math.max(0, Math.min(height - 1, Math.floor(y0)));
  let gx = Math.max(0, Math.min(width - 1, Math.floor(destX)));
  let gy = Math.max(0, Math.min(height - 1, Math.floor(destY)));

  if (land) {
    if (!isLandFootDry(state, destX, destY)) {
      destX = gx + 0.25;
      destY = gy + 0.25;
      if (!isLandFootDry(state, destX, destY)) return [];
    }
    if (hypot(destX - x0, destY - y0) <= 2.5 && hasLineOfSight(state, x0, y0, destX, destY, domain)) {
      return [{ x: destX, y: destY }];
    }
  }
  if (sx === gx && sy === gy) {
    return [{ x: destX, y: destY }];
  }

  const moverFactionId = opts.factionId ?? null;
  const curVer = getCivPassabilityVersion(state);
  const cache = ensurePathCache(state);
  const cacheKey = domain + ':' + moverFactionId + ':' + sx + ',' + sy + '->' + gx + ',' + gy;

  if (!det) {
    // Battle Lab / test arenas: O(1) versioned warm-cache hit before touching any building index.
    const cachedEntry = cache.get(cacheKey);
    if (cachedEntry && cachedEntry.ver === curVer) {
      cache.delete(cacheKey);
      cache.set(cacheKey, cachedEntry);
      return instantiatePath(cachedEntry.simplified, destX, destY);
    }
    const budget = ensurePathBudget(state);
    if (!opts.ignoreBudget && budget.used >= MAX_ASTAR_PATHS_PER_TICK) {
      const deferredPath = [{ x: destX, y: destY }];
      deferredPath.deferred = true;
      return deferredPath;
    }
    if (!opts.ignoreBudget) budget.used++;

    // Fast chunked connectivity short-circuit (and optional nearest-reachable goal snap).
    const rmap = ensureRegionMap(state, domain, curVer);
    if (rmap && !areTilesReachable(rmap, sx, sy, gx, gy)) {
      if (opts.snapToReachable) {
        const snapped = findNearestReachableTile(rmap, sx, sy, gx, gy, 8);
        if (snapped) {
          gx = snapped.x;
          gy = snapped.y;
          destX = gx + 0.5;
          destY = gy + 0.5;
        } else {
          return [{ x: destX, y: destY }];
        }
      } else {
        return [{ x: destX, y: destY }];
      }
    }

    const isPassable = passabilityTest(state, tiles, width, height, sx, sy, gx, gy, domain, moverFactionId);
    const { found, simplified } = isStraightRoute(state, isPassable, x0, y0, gx + 0.5, gy + 0.5, gx, gy, domain)
      ? { found: true, simplified: [{ x: gx + 0.5, y: gy + 0.5 }] }
      : searchSimplified(isPassable, width, width * height, sx, sy, gx, gy, nodeBudget(opts), false);
    let templatePath;
    if (found) {
      const smoothed = smoothUnitPath(state, x0, y0, simplified, domain);
      templatePath = Array.isArray(smoothed) && smoothed.length > 0 ? smoothed : simplified;
      if (cache.size >= PATH_CACHE_MAX) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey !== undefined) cache.delete(oldestKey);
      }
      cache.set(cacheKey, { ver: curVer, simplified: templatePath });
    } else {
      templatePath = simplified;
    }
    return instantiatePath(templatePath, destX, destY);
  }

  // Campaign and multiplayer: deterministic budget consumption & probe-verified cache hits
  // (using O(1) `civBuildingIndex` instead of scanning all buildings into a `new Set()`).
  const budget = ensurePathBudget(state);
  if (!opts.ignoreBudget && budget.used >= MAX_ASTAR_PATHS_PER_TICK) {
    const deferredPath = [{ x: destX, y: destY }];
    deferredPath.deferred = true;
    return deferredPath;
  }
  if (!opts.ignoreBudget) budget.used++;

  const maxNodes = land && opts.maxNodes == null ? 2500 : nodeBudget(opts);
  const fullKey = cacheKey + ':' + maxNodes + (opts.snapToReachable ? ':snap' : '');
  const isPassable = passabilityTest(state, tiles, width, height, sx, sy, gx, gy, domain, moverFactionId);
  let entry = cache.get(fullKey);
  let simplified;
  if (entry && entry.ver === curVer && entry.probes && sameProbes(entry.probes, isPassable, width)) {
    cache.delete(fullKey);
    cache.set(fullKey, entry);
    simplified = entry.simplified;
  } else {
    cache.delete(fullKey);
    let snappedGoal = false;
    // Conservative connectivity short-circuit (always deterministic: never branches on transient curVer > 0).
    // Note: in deterministic mode, passability relies on live tiles; rebuild region map whenever
    // unversioned map state differs by passing curVer only as cache key, skipping if tiles mutated externally.
    const rmap = ensureRegionMap(state, domain, curVer);
    if (rmap && !areTilesReachable(rmap, sx, sy, gx, gy)) {
      if (opts.snapToReachable) {
        const snapped = findNearestReachableTile(rmap, sx, sy, gx, gy, 8);
        if (snapped && (snapped.x !== gx || snapped.y !== gy)) {
          snappedGoal = true;
          gx = snapped.x;
          gy = snapped.y;
          destX = gx + (land ? 0.25 : 0.5);
          destY = gy + (land ? 0.25 : 0.5);
        } else if (land) {
          return [];
        }
      } else if (land) {
        return [];
      }
    }
    // Not cached: the straight line holds for this exact start, a cached search for every start in the tile.
    if (isStraightRoute(state, isPassable, x0, y0, land ? destX : gx + 0.5, land ? destY : gy + 0.5, gx, gy, domain)) {
      return [{ x: destX, y: destY }];
    }
    const res = searchSimplified(isPassable, width, width * height, sx, sy, gx, gy, maxNodes, true);
    if (land && !res.found) return [];
    simplified = res.simplified;
    // A cache hit would restore the requested destination, not the snapped one.
    if (res.found && !snappedGoal) {
      if (cache.size >= PATH_CACHE_MAX) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey !== undefined) cache.delete(oldestKey);
      }
      const probes = probeBuf.slice(0, probeLen);
      cache.set(fullKey, { ver: curVer, simplified, probes });
    }
  }
  if (land) {
    const points = new Array(simplified.length + 2);
    points[0] = { x: sx + 0.25, y: sy + 0.25 };
    for (let i = 0; i < simplified.length; i++) {
      points[i + 1] = { x: simplified[i].x - 0.25, y: simplified[i].y - 0.25 };
    }
    points[simplified.length + 1] = { x: destX, y: destY };
    return smoothUnitPath(state, x0, y0, points, domain);
  }
  const smoothed = smoothUnitPath(state, x0, y0, simplified, domain);
  const templatePath = Array.isArray(smoothed) && smoothed.length > 0 ? smoothed : simplified;
  return instantiatePath(templatePath, destX, destY);
}

/** How far ahead (tiles) a held path is checked, and the sample spacing. */
const AHEAD_DIST = 1.6;
const AHEAD_STEP = 0.4;

/**
 * Campaign and multiplayer: the tile index where the unit's next leg, towards `(wx, wy)`, runs
 * into water or a building that appeared after the path was planned, or -1. Uses `civBuildingIndex`
 * for O(1) cell lookup instead of scanning all `state.civBuildings`.
 *
 * @param {object} state
 * @param {object} unit
 * @param {number} wx
 * @param {number} wy
 * @param {number} destX
 * @param {number} destY
 * @param {'land'|'naval'|'air'} [domain='land']
 * @param {object|null} [buildingIndex=null] Optional prebuilt `civBuildingIndex`.
 * @returns {number}
 */
export function blockedTileAhead(state, unit, wx, wy, destX, destY, domain = 'land', buildingIndex = null) {
  if (domain === 'air' || !deterministicCivPaths(state)) return -1;
  const map = state?.map;
  if (!map || !Number.isFinite(map.width)) return -1;
  const width = map.width;
  const dx = wx - unit.x;
  const dy = wy - unit.y;
  const dist = hypot(dx, dy);
  if (!(dist > AHEAD_STEP)) return -1;
  const reach = Math.min(dist, AHEAD_DIST);
  const destIdx = Math.floor(destY) * width + Math.floor(destX);
  const blds = state.civBuildings;
  const bIndex = buildingIndex || (Array.isArray(blds) && blds.length > 0 ? rebuildBuildingIndex(state) : null);

  for (let d = AHEAD_STEP; d <= reach; d += AHEAD_STEP) {
    const px = unit.x + (dx / dist) * d;
    const py = unit.y + (dy / dist) * d;
    const tx = Math.floor(px);
    const ty = Math.floor(py);
    if (tx < 0 || ty < 0 || tx >= width || ty >= map.height) return -1;
    const idx = ty * width + tx;
    if (domain === 'land' && !isLandFootDry(state, px, py)) return idx;
    if (idx === destIdx) continue;
    const tile = map.tiles[idx];
    if (!tile) continue;
    const isWater = isWetTileValue(tile);
    if (domain === 'naval' ? !isWater : isWater && !hasSplineBridgeAt(state, px, py)) return idx;
    if (bIndex) {
      const { buildings, far, items, start, height } = bIndex;
      for (let i = 0; i < far.length; i++) {
        const b = buildings[far[i]];
        if (!b || b.committed === false || !b.completed || !(b.hp > 0) || !pointInBuilding(px, py, b)) continue;
        if (shouldAllowGatePassage(b, unit.factionId, px, py)) continue;
        if (pointInBuilding(unit.x, unit.y, b) || pointInBuilding(destX, destY, b)) continue;
        return idx;
      }
      const cx = Math.floor(px / BUILDING_CELL_SIZE) - bIndex.left;
      const cy = Math.floor(py / BUILDING_CELL_SIZE) - bIndex.top;
      if (cx >= 0 && cy >= 0 && cx < bIndex.width && cy < height) {
        const c = cx * height + cy;
        for (let j = start[c], end = start[c + 1]; j < end; j++) {
          const b = buildings[items[j]];
          if (!b || b.committed === false || !b.completed || !(b.hp > 0) || !pointInBuilding(px, py, b)) continue;
          if (shouldAllowGatePassage(b, unit.factionId, px, py)) continue;
          if (pointInBuilding(unit.x, unit.y, b) || pointInBuilding(destX, destY, b)) continue;
          return idx;
        }
      }
    }
  }
  return -1;
}
