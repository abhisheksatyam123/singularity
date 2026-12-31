/**
 * Pure Civ+RTS continuous-space steering module: line-of-sight checks,
 * greedy string-pulling path smoothing, and O(N) grid-based local separation steering.
 *
 * Upgrades inspired by 0 A.D.:
 * - `civBuildingIndex` cell lookup in `hasLineOfSight` (no linear scan or `obstacles = []`).
 * - Lazy reusable `resourceById` Map in `applyLocalSeparationPass` (replaces O(N_work*N_res)).
 * - Zero-alloc scratch reuse (`DRY_OFFS`, `sepOut`, `clampOut`, `losObstacles`).
 * - Per-unit crowding `pressure` decay (CCmpUnitMotion_System.cpp style) to stop crowd jitter.
 *
 * Zero DOM, zero `performance.now`, zero UI/renderer imports, zero circular imports.
 */

import { cellKey } from './civSpatialHash.js';
import { BUILDING_CELL_SIZE, isPointInLiveBuilding, pointInBuilding, rebuildBuildingIndex } from './civBuildingIndex.js';
import { buildSepGrid, createSepGrid, releaseSepGrid, sepCellIndex } from './sepGrid.js';
import { hasSplineBridgeAt } from '../../transport/spline/splineNet.js';
import { clearTileSegment, isWetTileValue, createTileCache, resetTileCache, tileClass, TILE_DRY, TILE_WET } from './tileWater.js';
import { cos, hypot, sin } from '../../core/detMath.js';
import { crowdMemory, LARGE_CROWD, separateCrowd, WORKING } from './crowdKernel.js';

const LOS_SAMPLE_STEP = 0.45;
/** Slack on the segment bounding box, above the rounding of a sample point. */
const LOS_BOUNDS_PAD = 1e-6;
const DEFAULT_SEP_RADIUS = 0.92;
const HARD_MIN_DIST = 0.62;
const HARD_MIN_DIST_SQ_SAFE = HARD_MIN_DIST * HARD_MIN_DIST * (1 + 1e-6);
const GATHER_CLAMP_RANGE = 0.91;
const SEPARATION_CELL_SIZE = Math.max(2.5, DEFAULT_SEP_RADIUS * 2);
const SEPARATION_NUDGE_SCALE = 0.09;
const BELOW_UNIT_SQ = 1 - 1e-6;

// Hoisted module-scoped constants/scratch (zero allocation in hot loops).
const DRY_OFFS = [
  [0, 0],
  [0.25, 0.25],
  [-0.25, 0.25],
  [0.25, -0.25],
  [-0.25, -0.25],
];
const sepOut = { sx: 0, sy: 0, crowd: 0 };
const clampOut = { x: 0, y: 0 };
const losObstacles = [];
const resourceByIdScratch = new Map();

function isInactiveSeparationAction(action) {
  return action === 'dead' || action === 'riding' || action === 'sleep' || action === 'wait_transit';
}

function isWorkAction(action) {
  return action === 'chop' || action === 'forage' || action === 'mine' || action === 'build';
}

function resolveUnitDomain(unit) {
  if (!unit) return 'land';
  if (unit.role === 'air_ai' || unit.isAir) return 'air';
  if (unit.role === 'naval' || unit.isNaval) return 'naval';
  return 'land';
}

function isTerrainPassable(state, x, y, domain) {
  if (domain === 'air') return true;
  const map = state?.map;
  if (!map || !Array.isArray(map.tiles)) return true;

  const width = Number(map.width) || 0;
  const height = Number(map.height) || 0;
  if (width <= 0 || height <= 0) return true;

  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= width || ty >= height) return false;

  const tile = map.tiles[ty * width + tx];
  if (!tile) return false;
  if (domain === 'land') return isLandFootDry(state, x, y);
  const isWater = isWetTileValue(tile);
  if (domain === 'naval') return isWater;
  return !isWater || hasSplineBridgeAt(state, x, y);
}

function wetTileAt(map, tx, ty) {
  const width = Number(map.width) || 0;
  const height = Number(map.height) || 0;
  if (tx < 0 || ty < 0 || tx >= width || ty >= height) return true;
  const t = map.tiles[ty * width + tx];
  if (!t) return true;
  return isWetTileValue(t);
}

/**
 * Check that a land unit's feet and ±0.25 probes sit on dry terrain (or a spline bridge).
 * @returns {boolean}
 */
export function isLandFootDry(state, x, y) {
  const map = state?.map;
  if (!map || !Array.isArray(map.tiles)) return true;
  const fx = Math.floor(x), fy = Math.floor(y);
  const rx = Math.round(x), ry = Math.round(y);
  const wet = wetTileAt(map, fx, fy) || wetTileAt(map, rx, ry);
  if (wet) {
    for (let k = 0; k < 5; k++) {
      const off = DRY_OFFS[k];
      const px = x + off[0], py = y + off[1];
      const onWet =
        (Math.floor(px) === fx && Math.floor(py) === fy) ||
        (Math.floor(px) === rx && Math.floor(py) === ry) ||
        (Math.round(px) === fx && Math.round(py) === fy) ||
        (Math.round(px) === rx && Math.round(py) === ry);
      if (onWet && !hasSplineBridgeAt(state, px, py)) return false;
    }
    return true;
  }
  return true;
}

/**
 * Collect completed live buildings intersecting the segment AABB into `losObstacles`
 * using `civBuildingIndex` (O(cells) instead of scanning all `state.civBuildings`).
 */
function gatherSegmentObstacles(state, x0, y0, x1, y1, minX, maxX, minY, maxY, bIndex) {
  losObstacles.length = 0;
  const buildings = state?.civBuildings;
  if (!Array.isArray(buildings) || buildings.length === 0) return;

  if (!bIndex || buildings.length <= 8) {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.committed === false || !b.completed || (Number(b.hp) || 0) <= 0) continue;
      const bx = Number(b.x) || 0;
      const by = Number(b.y) || 0;
      if (bx > maxX || bx + (Number(b.w) || 1) < minX || by > maxY || by + (Number(b.h) || 1) < minY) continue;
      if (pointInBuilding(x0, y0, b) || pointInBuilding(x1, y1, b)) continue;
      losObstacles.push(b);
    }
    return;
  }

  const { buildings: snap, far, items, start, left, top, width, height } = bIndex;
  for (let i = 0; i < far.length; i++) {
    const b = snap[far[i]];
    if (!b || b.committed === false || !b.completed || (Number(b.hp) || 0) <= 0) continue;
    const bx = Number(b.x) || 0;
    const by = Number(b.y) || 0;
    if (bx > maxX || bx + (Number(b.w) || 1) < minX || by > maxY || by + (Number(b.h) || 1) < minY) continue;
    if (pointInBuilding(x0, y0, b) || pointInBuilding(x1, y1, b)) continue;
    losObstacles.push(b);
  }
  const cx0 = Math.max(0, Math.floor(minX / BUILDING_CELL_SIZE) - left);
  const cx1 = Math.min(width - 1, Math.floor(maxX / BUILDING_CELL_SIZE) - left);
  const cy0 = Math.max(0, Math.floor(minY / BUILDING_CELL_SIZE) - top);
  const cy1 = Math.min(height - 1, Math.floor(maxY / BUILDING_CELL_SIZE) - top);
  for (let cx = cx0; cx <= cx1; cx++) {
    for (let cy = cy0; cy <= cy1; cy++) {
      const c = cx * height + cy;
      for (let j = start[c], end = start[c + 1]; j < end; j++) {
        const b = snap[items[j]];
        if (!b || b.committed === false || !b.completed || (Number(b.hp) || 0) <= 0) continue;
        const bx = Number(b.x) || 0;
        const by = Number(b.y) || 0;
        if (bx > maxX || bx + (Number(b.w) || 1) < minX || by > maxY || by + (Number(b.h) || 1) < minY) continue;
        if (pointInBuilding(x0, y0, b) || pointInBuilding(x1, y1, b)) continue;
        losObstacles.push(b);
      }
    }
  }
}

/**
 * Check whether a straight continuous line segment from `(x0, y0)` to `(x1, y1)` is
 * unobstructed for the given movement `domain` (`'land'`, `'naval'`, or `'air'`).
 *
 * @param {object} state
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {'land'|'naval'|'air'} [domain='land']
 * @param {object|null} [buildingIndex=null]
 * @returns {boolean}
 */
export function hasLineOfSight(state, x0, y0, x1, y1, domain = 'land', buildingIndex = null) {
  if (domain === 'air') return true;
  if (!Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(x1) || !Number.isFinite(y1)) {
    return false;
  }

  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = hypot(dx, dy);

  if (dist < 1e-6) {
    return isTerrainPassable(state, x0, y0, domain);
  }

  if (domain === 'land' && !clearTileSegment(state, x0, y0, x1, y1, isLandFootDry)) return false;

  const minX = Math.min(x0, x1) - LOS_BOUNDS_PAD;
  const maxX = Math.max(x0, x1) + LOS_BOUNDS_PAD;
  const minY = Math.min(y0, y1) - LOS_BOUNDS_PAD;
  const maxY = Math.max(y0, y1) + LOS_BOUNDS_PAD;
  const bIndex = buildingIndex || (Array.isArray(state?.civBuildings) && state.civBuildings.length > 8 ? rebuildBuildingIndex(state) : null);
  gatherSegmentObstacles(state, x0, y0, x1, y1, minX, maxX, minY, maxY, bIndex);

  if (domain === 'land' && losObstacles.length === 0) return true;
  const steps = Math.max(1, Math.ceil(dist / LOS_SAMPLE_STEP));
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const px = x0 + dx * t;
    const py = y0 + dy * t;

    if (domain !== 'land' && !isTerrainPassable(state, px, py, domain)) {
      return false;
    }

    if (s < steps && losObstacles.length > 0) {
      for (let i = 0; i < losObstacles.length; i++) {
        if (pointInBuilding(px, py, losObstacles[i])) {
          return false;
        }
      }
    }
  }

  return true;
}

/**
 * Perform greedy string-pulling (line-of-sight path smoothing) on a sequence of grid waypoints.
 */
export function smoothUnitPath(state, startX, startY, waypoints, domain = 'land') {
  if (!Array.isArray(waypoints) || waypoints.length === 0) return [];
  if (waypoints.length === 1) return [{ x: waypoints[0].x, y: waypoints[0].y }];
  if (domain === 'air') {
    const last = waypoints[waypoints.length - 1];
    return [{ x: last.x, y: last.y }];
  }

  const bIndex = Array.isArray(state?.civBuildings) && state.civBuildings.length > 8
    ? rebuildBuildingIndex(state)
    : null;

  const smoothed = [];
  let anchorX = Number.isFinite(startX) ? startX : waypoints[0].x;
  let anchorY = Number.isFinite(startY) ? startY : waypoints[0].y;
  let cursor = 0;

  while (cursor < waypoints.length) {
    let farthest = cursor;
    for (let j = waypoints.length - 1; j > cursor; j--) {
      const wp = waypoints[j];
      if (!wp || !Number.isFinite(wp.x) || !Number.isFinite(wp.y)) continue;
      if (hasLineOfSight(state, anchorX, anchorY, wp.x, wp.y, domain, bIndex)) {
        farthest = j;
        break;
      }
    }

    const chosen = waypoints[farthest];
    smoothed.push({ x: chosen.x, y: chosen.y });
    anchorX = chosen.x;
    anchorY = chosen.y;
    cursor = farthest + 1;
  }

  return smoothed;
}

/**
 * Compute a smooth inverse-distance local separation (repulsion) vector `(sx, sy)`
 * for `unit` against nearby active units in `spatialHash`, clamped to max magnitude `1.0`.
 */
export function computeSeparationVector(unit, spatialHash, sepRadius = DEFAULT_SEP_RADIUS) {
  if (
    !unit ||
    !Number.isFinite(unit.x) ||
    !Number.isFinite(unit.y) ||
    !spatialHash ||
    !(spatialHash.buckets instanceof Map) ||
    !Number.isFinite(sepRadius) ||
    sepRadius <= 0
  ) {
    return { sx: 0, sy: 0 };
  }

  const cs = Number(spatialHash.cellSize) > 0 ? Number(spatialHash.cellSize) : SEPARATION_CELL_SIZE;
  const r2 = sepRadius * sepRadius;
  const ux = unit.x;
  const uy = unit.y;
  const uid = unit.id;
  const minCx = Math.floor((ux - sepRadius) / cs);
  const maxCx = Math.floor((ux + sepRadius) / cs);
  const minCy = Math.floor((uy - sepRadius) / cs);
  const maxCy = Math.floor((uy + sepRadius) / cs);

  let sx = 0;
  let sy = 0;

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cy = minCy; cy <= maxCy; cy++) {
      const bucket = spatialHash.buckets.get(cellKey(cx, cy));
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const other = bucket[i];
        if (
          !other ||
          other.id === uid ||
          isInactiveSeparationAction(other.action) ||
          other.insideBuildingId != null
        ) {
          continue;
        }
        const dx = ux - other.x;
        const dy = uy - other.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r2) continue;

        if (d2 < 1e-8) {
          const angle = (((Number(uid) || 0) * 1.61803398875) % 1) * Math.PI * 2;
          sx += cos(angle);
          sy += sin(angle);
        } else {
          const dist = Math.sqrt(d2);
          const weight = (sepRadius - dist) / sepRadius;
          sx += (dx / dist) * weight;
          sy += (dy / dist) * weight;
        }
      }
    }
  }

  const mag = hypot(sx, sy);
  if (mag > 1.0) {
    sx /= mag;
    sy /= mag;
  }

  return { sx, sy };
}

/** Water classes of the separation pass in progress (module scratch, reset at the start of every pass). */
const terrain = createTileCache();

function canUnitStandAt(state, buildingIndex, px, py, domain) {
  if (domain === 'air') return true;
  const width = terrain.width;
  if (width === 0) {
    if (!isTerrainPassable(state, px, py, domain)) return false;
  } else {
    const tx = Math.floor(px);
    const ty = Math.floor(py);
    if (tx < 0 || ty < 0 || tx >= width || ty >= terrain.height) return false;
    const c = tileClass(terrain, tx, ty);
    if (domain === 'naval') {
      if (c !== TILE_WET) return false;
    } else {
      // Separation never changes tiles. Two cached dry tiles settle the common case; keep bridge probes otherwise.
      const rx = Math.round(px), ry = Math.round(py);
      const dry = c === TILE_DRY && rx < width && ry < terrain.height && tileClass(terrain, rx, ry) === TILE_DRY;
      if (!dry && !isLandFootDry(state, px, py)) return false;
    }
  }
  return !isPointInLiveBuilding(buildingIndex, px, py);
}

/**
 * Populate `resourceByIdScratch` once per separation pass (lazily, only if a gatherer exists).
 */
function buildResourceMap(state) {
  resourceByIdScratch.clear();
  const list = state?.civResources;
  if (!Array.isArray(list)) return resourceByIdScratch;
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (r && r.id != null && Number.isFinite(r.x) && Number.isFinite(r.y)) {
      resourceByIdScratch.set(r.id, r);
    }
  }
  return resourceByIdScratch;
}

function clampToWorkAnchor(resMap, u, px, py) {
  clampOut.x = px;
  clampOut.y = py;
  if (u.action === 'build' || u.targetResourceId == null || !resMap) return clampOut;
  const res = resMap.get(u.targetResourceId);
  if (!res) return clampOut;
  const dx = px - res.x;
  const dy = py - res.y;
  const d = hypot(dx, dy);
  if (d <= GATHER_CLAMP_RANGE) return clampOut;
  clampOut.x = res.x + (dx / d) * GATHER_CLAMP_RANGE;
  clampOut.y = res.y + (dy / d) * GATHER_CLAMP_RANGE;
  return clampOut;
}

function ensureSepGrid(state) {
  if (!state._civSepGrid) {
    Object.defineProperty(state, '_civSepGrid', {
      value: createSepGrid(SEPARATION_CELL_SIZE),
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }
  return state._civSepGrid;
}


function syncSlot(grid, slot, unit) {
  if (slot < 0) return;
  grid.xs[slot] = unit.x;
  grid.ys[slot] = unit.y;
}

function gridSeparationVector(unit, grid, out) {
  const { start, units, xs, ys, cellSize } = grid;
  const r2 = DEFAULT_SEP_RADIUS * DEFAULT_SEP_RADIUS;
  const ux = unit.x;
  const uy = unit.y;
  const uid = unit.id;
  const minCx = Math.floor((ux - DEFAULT_SEP_RADIUS) / cellSize);
  const maxCx = Math.floor((ux + DEFAULT_SEP_RADIUS) / cellSize);
  const minCy = Math.floor((uy - DEFAULT_SEP_RADIUS) / cellSize);
  const maxCy = Math.floor((uy + DEFAULT_SEP_RADIUS) / cellSize);

  let sx = 0;
  let sy = 0;
  let crowd = 0;

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cy = minCy; cy <= maxCy; cy++) {
      const cell = sepCellIndex(grid, cx, cy);
      if (cell < 0) continue;
      for (let j = start[cell], end = start[cell + 1]; j < end; j++) {
        const dx = ux - xs[j];
        const dy = uy - ys[j];
        const d2 = dx * dx + dy * dy;
        if (d2 >= r2 || units[j].id === uid) continue;
        crowd++;

        if (d2 < 1e-8) {
          const angle = (((Number(uid) || 0) * 1.61803398875) % 1) * Math.PI * 2;
          sx += cos(angle);
          sy += sin(angle);
        } else {
          const dist = Math.sqrt(d2);
          const weight = (DEFAULT_SEP_RADIUS - dist) / DEFAULT_SEP_RADIUS;
          sx += (dx / dist) * weight;
          sy += (dy / dist) * weight;
        }
      }
    }
  }

  if (!(sx * sx + sy * sy < BELOW_UNIT_SQ)) {
    const mag = hypot(sx, sy);
    if (mag > 1.0) {
      sx /= mag;
      sy /= mag;
    }
  }

  out.sx = sx;
  out.sy = sy;
  out.crowd = crowd;
}

/** Units of the crowd kernel's arrays, by index. */
const crowdUnits = [];

/**
 * The separation pass of large battles: everybody moves at once from the same positions (crowdKernel.js), then each step
 * is checked against terrain and buildings here. Returns -1 when the world does not fit the kernel.
 */
function separateLargeCrowd(state) {
  const units = state.civUnits, width = Number(state.map?.width) || 0, height = Number(state.map?.height) || 0;
  const mem = crowdMemory(units.length, width, height);
  if (!mem) return -1;
  const { x, y, ax, ay, id, flags, crowd } = mem;
  let n = 0;
  for (let i = 0; i < units.length; i++) { // the members of buildSepGrid
    const u = units[i];
    if (!u || isInactiveSeparationAction(u.action)) continue;
    if (u.insideBuildingId != null || (Number(u.hp) || 0) <= 0 || u.embarkedIn != null) continue;
    if (!Number.isFinite(u.x) || !Number.isFinite(u.y)) continue;
    const domain = resolveUnitDomain(u);
    x[n] = u.x;
    y[n] = u.y;
    id[n] = Number(u.id) || 0;
    flags[n] = (domain === 'land' ? 0 : domain === 'naval' ? 1 : 2) + (isWorkAction(u.action) ? WORKING : 0);
    crowdUnits[n++] = u;
  }
  separateCrowd(n, width, height);
  const buildings = rebuildBuildingIndex(state);
  resetTileCache(terrain, state.map);
  let resMap = null, nudged = 0;
  for (let k = 0; k < n; k++) {
    if (!crowd[k]) continue;
    const u = crowdUnits[k], domain = resolveUnitDomain(u);
    let nx = ax[k], ny = ay[k];
    if ((flags[k] & WORKING) && u.targetResourceId != null) {
      const clamped = clampToWorkAnchor(resMap || (resMap = buildResourceMap(state)), u, nx, ny);
      nx = clamped.x;
      ny = clamped.y;
    }
    if (nx === u.x && ny === u.y) continue;
    if (canUnitStandAt(state, buildings, nx, ny, domain)) { u.x = nx; u.y = ny; }
    else if (canUnitStandAt(state, buildings, nx, u.y, domain)) u.x = nx;
    else if (canUnitStandAt(state, buildings, u.x, ny, domain)) u.y = ny;
    else continue;
    nudged++;
  }
  crowdUnits.length = 0;
  return nudged;
}

/**
 * Apply lightweight continuous local-separation nudge pass across active units with
 * crowding pressure decay (`CCmpUnitMotion_System.cpp` style) and O(1) resource lookup.
 *
 * @param {object} state
 * @returns {number} Number of units nudged.
 */
export function applyLocalSeparationPass(state) {
  if (!state || !Array.isArray(state.civUnits) || state.civUnits.length === 0) return 0;

  if (state.civUnits.length >= LARGE_CROWD) {
    const moved = separateLargeCrowd(state);
    if (moved >= 0) return moved;
  }

  const grid = ensureSepGrid(state);
  let nudged = 0;
  const units = state.civUnits;
  buildSepGrid(grid, units);
  const buildings = rebuildBuildingIndex(state);
  resetTileCache(terrain, state.map);

  // Lazy O(N_res) resource map (built only if at least one active gatherer needs clamping).
  let resMap = null;
  const getResMap = () => resMap || (resMap = buildResourceMap(state));

  // Pass 1: smooth steering separation damped slightly under high crowding pressure.
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || isInactiveSeparationAction(u.action) || u.insideBuildingId != null) continue;
    if (!Number.isFinite(u.x) || !Number.isFinite(u.y)) continue;

    gridSeparationVector(u, grid, sepOut);
    const sx = sepOut.sx;
    const sy = sepOut.sy;
    if (sx === 0 && sy === 0) continue;

    const isWorking = isWorkAction(u.action);
    // Pure stateless crowding damping (100% deterministic across save/load/snapshot).
    const damp = sepOut.crowd > 2 ? 1 / (1 + Math.min(8, sepOut.crowd - 2) * 0.08) : 1;
    const scale = (isWorking ? SEPARATION_NUDGE_SCALE * 0.5 : SEPARATION_NUDGE_SCALE) * damp;
    const domain = resolveUnitDomain(u);
    let nx = u.x + sx * scale;
    let ny = u.y + sy * scale;
    if (isWorking && u.targetResourceId != null) {
      const clamped = clampToWorkAnchor(getResMap(), u, nx, ny);
      nx = clamped.x;
      ny = clamped.y;
    }

    if (canUnitStandAt(state, buildings, nx, ny, domain)) {
      u.x = nx;
      u.y = ny;
      syncSlot(grid, grid.slotOf[i], u);
      nudged++;
    } else if (canUnitStandAt(state, buildings, nx, u.y, domain)) {
      u.x = nx;
      syncSlot(grid, grid.slotOf[i], u);
      nudged++;
    } else if (canUnitStandAt(state, buildings, u.x, ny, domain)) {
      u.y = ny;
      syncSlot(grid, grid.slotOf[i], u);
      nudged++;
    }
  }

  // Pass 2: symmetric hard minimum-distance resolution with crowding pressure tracking.
  const cs = SEPARATION_CELL_SIZE;
  buildSepGrid(grid, units);
  for (let iter = 0; iter < 2; iter++) {
    const { start, units: slotUnits, xs, ys } = grid;
    let movedAny = 0;
    for (let i = 0; i < units.length; i++) {
      const a = units[i];
      if (!a || isInactiveSeparationAction(a.action) || a.insideBuildingId != null) continue;
      if (!Number.isFinite(a.x) || !Number.isFinite(a.y)) continue;
      const domA = resolveUnitDomain(a);
      const aWork = isWorkAction(a.action);
      let posX = a.x;
      let posY = a.y;
      const minCx = Math.floor((posX - HARD_MIN_DIST) / cs);
      const maxCx = Math.floor((posX + HARD_MIN_DIST) / cs);
      const minCy = Math.floor((posY - HARD_MIN_DIST) / cs);
      const maxCy = Math.floor((posY + HARD_MIN_DIST) / cs);

      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cy = minCy; cy <= maxCy; cy++) {
          const cell = sepCellIndex(grid, cx, cy);
          if (cell < 0) continue;
          for (let j = start[cell], end = start[cell + 1]; j < end; j++) {
            const nearX = xs[j] - posX;
            const nearY = ys[j] - posY;
            if (nearX * nearX + nearY * nearY > HARD_MIN_DIST_SQ_SAFE) continue;
            const b = slotUnits[j];
            if (b.id <= a.id) continue;
            if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) continue;
            let dx = b.x - posX;
            let dy = b.y - posY;
            let dist = hypot(dx, dy);
            if (dist >= HARD_MIN_DIST) continue;
            const domB = resolveUnitDomain(b);
            if (domA !== domB) continue;

            if (dist < 1e-6) {
              const ang = ((((Number(a.id) || 0) * 2.399963229728653) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
              dx = cos(ang);
              dy = sin(ang);
              dist = 1;
            }
            const push = (HARD_MIN_DIST - dist) * 0.5;
            const ux = dx / dist;
            const uy = dy / dist;
            const bWork = isWorkAction(b.action);
            const wA = aWork === bWork ? 0.5 : (aWork ? 0.2 : 0.8);
            const wB = 1 - wA;

            let ax = posX - ux * push * 2 * wA;
            let ay = posY - uy * push * 2 * wA;
            let bx = b.x + ux * push * 2 * wB;
            let by = b.y + uy * push * 2 * wB;
            if (aWork && a.targetResourceId != null) {
              const c = clampToWorkAnchor(getResMap(), a, ax, ay);
              ax = c.x;
              ay = c.y;
            }
            if (bWork && b.targetResourceId != null) {
              const c = clampToWorkAnchor(getResMap(), b, bx, by);
              bx = c.x;
              by = c.y;
            }

            if (canUnitStandAt(state, buildings, ax, ay, domA)) {
              a.x = ax; a.y = ay; posX = ax; posY = ay;
              syncSlot(grid, grid.slotOf[i], a);
              movedAny++; nudged++;
            }
            if (canUnitStandAt(state, buildings, bx, by, domB)) {
              b.x = bx; b.y = by;
              syncSlot(grid, j, b);
              movedAny++; nudged++;
            }
            if (b === a) { posX = a.x; posY = a.y; }
          }
        }
      }
    }
    if (movedAny === 0) break;
    if (iter === 0) buildSepGrid(grid, units);
  }

  releaseSepGrid(grid);
  return nudged;
}
