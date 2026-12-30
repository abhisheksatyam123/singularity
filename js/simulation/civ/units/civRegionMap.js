/**
 * Chunked connected-component reachability map (0 A.D. HierarchicalPathfinder-inspired).
 *
 * Divides the tile grid into fixed CHUNK_SIZE x CHUNK_SIZE chunks, labels connected passable
 * regions inside each chunk with union-find, stitches adjacent chunk borders, and assigns a
 * single GlobalRegionID per connected component. Allows O(1) unreachable-goal short-circuits
 * and fast nearest-reachable tile snapping before running A* / JPS.
 *
 * Pure simulation module: zero DOM, zero `performance.now`, zero renderer/UI imports.
 * Never serialized: rebuilt lazily as a deterministic function of `map.tiles`, live
 * non-gate `civBuildings`, and bridges.
 */

import { isWetTileValue } from './tileWater.js';
import { hasSplineBridgeAt } from '../../transport/spline/splineNet.js';

export const REGION_CHUNK_SIZE = 16;

// Module-scoped scratch arrays for union-find so rebuilds avoid GC churn.
let ufParent = new Int32Array(256);

function ufEnsure(size) {
  if (ufParent.length < size) {
    let cap = ufParent.length;
    while (cap < size) cap <<= 1;
    ufParent = new Int32Array(cap);
  }
}

function ufReset(count) {
  ufEnsure(count);
  for (let i = 0; i < count; i++) ufParent[i] = i;
}

function ufFind(a) {
  let root = a;
  while (ufParent[root] !== root) root = ufParent[root];
  while (a !== root) {
    const next = ufParent[a];
    ufParent[a] = root;
    a = next;
  }
  return root;
}

function ufUnion(a, b) {
  const ra = ufFind(a);
  const rb = ufFind(b);
  if (ra === rb) return ra;
  if (ra < rb) {
    ufParent[rb] = ra;
    return ra;
  }
  ufParent[ra] = rb;
  return rb;
}

/**
 * True if a building type acts as a gate (conservatively treated as passable in the shared
 * connectivity graph so faction-owned gates never cause false unreachable rejections).
 * @param {object} b
 * @returns {boolean}
 */
function isGateBuilding(b) {
  const t = b?.typeId;
  return t === 'gate' || t === 'palisade_gate' || t === 'wall_gate' || t === 'gatehouse' || t === 'city_gate';
}

/**
 * Create an empty domain region map.
 * @param {'land'|'naval'} domain
 */
export function createRegionMap(domain) {
  return {
    domain,
    width: 0,
    height: 0,
    chunksW: 0,
    chunksH: 0,
    version: -1,
    /** Global connected-component ID per tile (0 = impassable). */
    globalRegion: new Int32Array(0),
    /** Local region ID per tile inside its chunk (0 = impassable). */
    localRegion: new Uint16Array(0),
    /** Temporary solid-building mask (1 = blocked by permanent non-gate building). */
    blocked: new Uint8Array(0),
    /** Terrain walkability mask (1 = passable terrain ignoring buildings, 0 = water/unwalkable). */
    terrainWalkable: new Uint8Array(0),
    /** Number of global connected components built. */
    componentCount: 0,
  };
}

/**
 * Rebuild a region map in place from the current world state.
 * Passability is strictly conservative (gates treated as open) so `areTilesReachable() === false`
 * guarantees no valid path exists for any faction.
 *
 * @param {ReturnType<typeof createRegionMap>} rmap
 * @param {object} state
 * @param {number} version Current passability version stamp.
 */
export function rebuildRegionMap(rmap, state, version = 0) {
  const map = state?.map;
  const tiles = map?.tiles;
  const width = Number.isInteger(map?.width) ? map.width : 0;
  const height = Number.isInteger(map?.height) ? map.height : 0;
  const size = width * height;

  rmap.width = width;
  rmap.height = height;
  rmap.version = version;
  rmap.chunksW = width > 0 ? Math.ceil(width / REGION_CHUNK_SIZE) : 0;
  rmap.chunksH = height > 0 ? Math.ceil(height / REGION_CHUNK_SIZE) : 0;
  rmap.componentCount = 0;

  if (!Array.isArray(tiles) || size <= 0 || tiles.length < size) {
    return rmap;
  }

  if (rmap.globalRegion.length < size) {
    rmap.globalRegion = new Int32Array(size);
    rmap.localRegion = new Uint16Array(size);
    rmap.blocked = new Uint8Array(size);
    rmap.terrainWalkable = new Uint8Array(size);
  }
  const { globalRegion, localRegion, blocked, terrainWalkable } = rmap;
  globalRegion.fill(0, 0, size);
  localRegion.fill(0, 0, size);
  blocked.fill(0, 0, size);
  terrainWalkable.fill(0, 0, size);

  const isNaval = rmap.domain === 'naval';
  if (!isNaval && Array.isArray(state.civBuildings)) {
    const buildings = state.civBuildings;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.committed === false || (Number(b.hp) || 0) <= 0) continue;
      if (isGateBuilding(b)) continue;
      const bx = Math.max(0, Math.floor(Number(b.x) || 0));
      const by = Math.max(0, Math.floor(Number(b.y) || 0));
      const bw = Math.max(1, Math.floor(Number(b.w) || 1));
      const bh = Math.max(1, Math.floor(Number(b.h) || 1));
      const ex = Math.min(width, bx + bw);
      const ey = Math.min(height, by + bh);
      for (let ty = by; ty < ey; ty++) {
        const row = ty * width;
        for (let tx = bx; tx < ex; tx++) blocked[row + tx] = 1;
      }
    }
  }

  // Pass 1: 4-way connected passable local regions per chunk (conservative: matches 8-way without corner cutting).
  // Note: 8-way non-corner-cutting moves can NEVER jump diagonally across two blocked orthogonal tiles,
  // so 4-way connectivity is identical to non-corner-cutting 8-way connectivity!
  const chunksW = rmap.chunksW;
  const chunksH = rmap.chunksH;
  let nextGlobalNode = 1; // 0 reserved for impassable

  for (let cy = 0; cy < chunksH; cy++) {
    const y0 = cy * REGION_CHUNK_SIZE;
    const y1 = Math.min(height, y0 + REGION_CHUNK_SIZE);
    for (let cx = 0; cx < chunksW; cx++) {
      const x0 = cx * REGION_CHUNK_SIZE;
      const x1 = Math.min(width, x0 + REGION_CHUNK_SIZE);

      // Local union-find ids start at 1 inside the chunk.
      const maxLocal = (x1 - x0) * (y1 - y0) + 1;
      ufReset(maxLocal);
      let nextLocal = 1;

      for (let ty = y0; ty < y1; ty++) {
        const row = ty * width;
        for (let tx = x0; tx < x1; tx++) {
          const idx = row + tx;
          const tile = tiles[idx];
          if (!tile) continue;
          const wet = isWetTileValue(tile);
          const terrainOk = isNaval ? wet : (!wet || hasSplineBridgeAt(state, tx + 0.5, ty + 0.5, 1.6));
          if (!terrainOk) continue;
          terrainWalkable[idx] = 1;
          if (blocked[idx]) continue;

          const left = tx > x0 ? localRegion[idx - 1] : 0;
          const up = ty > y0 ? localRegion[idx - width] : 0;
          if (left && up) {
            localRegion[idx] = ufUnion(left, up);
          } else if (left) {
            localRegion[idx] = left;
          } else if (up) {
            localRegion[idx] = up;
          } else {
            localRegion[idx] = nextLocal++;
          }
        }
      }

      // Compact local region roots into contiguous IDs and allocate global node IDs.
      const localMap = new Uint16Array(nextLocal);
      let chunkLocalCount = 0;
      for (let l = 1; l < nextLocal; l++) {
        const r = ufFind(l);
        if (localMap[r] === 0) {
          localMap[r] = ++chunkLocalCount;
        }
        localMap[l] = localMap[r];
      }
      for (let ty = y0; ty < y1; ty++) {
        const row = ty * width;
        for (let tx = x0; tx < x1; tx++) {
          const idx = row + tx;
          const lr = localRegion[idx];
          if (lr > 0) {
            const compact = localMap[lr];
            localRegion[idx] = compact;
            globalRegion[idx] = nextGlobalNode + compact - 1;
          }
        }
      }
      nextGlobalNode += chunkLocalCount;
    }
  }

  // Pass 2: stitch adjacent chunk borders in the global union-find.
  ufReset(nextGlobalNode);
  for (let cy = 0; cy < chunksH; cy++) {
    const y0 = cy * REGION_CHUNK_SIZE;
    const y1 = Math.min(height, y0 + REGION_CHUNK_SIZE);
    for (let cx = 0; cx < chunksW; cx++) {
      const x0 = cx * REGION_CHUNK_SIZE;
      const x1 = Math.min(width, x0 + REGION_CHUNK_SIZE);

      // Right border (x1 - 1) vs (x1)
      if (x1 < width) {
        const tx = x1 - 1;
        for (let ty = y0; ty < y1; ty++) {
          const a = globalRegion[ty * width + tx];
          const b = globalRegion[ty * width + x1];
          if (a && b) ufUnion(a, b);
        }
      }
      // Bottom border (y1 - 1) vs (y1)
      if (y1 < height) {
        const rowA = (y1 - 1) * width;
        const rowB = y1 * width;
        for (let tx = x0; tx < x1; tx++) {
          const a = globalRegion[rowA + tx];
          const b = globalRegion[rowB + tx];
          if (a && b) ufUnion(a, b);
        }
      }
    }
  }

  // Pass 3: flatten global region IDs to compact 1..K component IDs.
  const globalMap = new Int32Array(nextGlobalNode);
  let compCount = 0;
  for (let g = 1; g < nextGlobalNode; g++) {
    const r = ufFind(g);
    if (globalMap[r] === 0) globalMap[r] = ++compCount;
    globalMap[g] = globalMap[r];
  }
  for (let i = 0; i < size; i++) {
    const g = globalRegion[i];
    if (g > 0) globalRegion[i] = globalMap[g];
  }
  rmap.componentCount = compCount;
  return rmap;
}

/**
 * Retrieve (and lazily attach/rebuild) the non-enumerable region map for `domain` on `state`.
 * @param {object} state
 * @param {'land'|'naval'} domain
 * @param {number} version Current passability version.
 * @returns {ReturnType<typeof createRegionMap>|null}
 */
export function ensureRegionMap(state, domain, version = 0) {
  if (domain !== 'land' && domain !== 'naval') return null;
  const map = state?.map;
  if (!map || !Number.isInteger(map.width) || !Number.isInteger(map.height)) return null;
  let store = state._civRegionMaps;
  if (!store || typeof store !== 'object') {
    store = { land: null, naval: null };
    Object.defineProperty(state, '_civRegionMaps', {
      value: store,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }
  let rmap = store[domain];
  if (!rmap) {
    rmap = createRegionMap(domain);
    store[domain] = rmap;
  }
  if (rmap.version !== version || rmap.width !== map.width || rmap.height !== map.height) {
    rebuildRegionMap(rmap, state, version);
  }
  return rmap;
}

/**
 * Mark cached region maps stale so the next lookup rebuilds them.
 * @param {object} state
 */
export function invalidateCivRegionMaps(state) {
  const store = state?._civRegionMaps;
  if (!store) return;
  if (store.land) store.land.version = -1;
  if (store.naval) store.naval.version = -1;
}

/**
 * Return the global connected-component ID at tile `(tx, ty)`, or 0 if impassable/out of bounds.
 * @param {ReturnType<typeof createRegionMap>|null} rmap
 * @param {number} tx
 * @param {number} ty
 * @returns {number}
 */
export function getGlobalRegion(rmap, tx, ty) {
  if (!rmap || tx < 0 || ty < 0 || tx >= rmap.width || ty >= rmap.height) return 0;
  return rmap.globalRegion[ty * rmap.width + tx] || 0;
}

/**
 * O(1) conservative connectivity test between tile `(sx, sy)` and `(gx, gy)`.
 * Returns `true` when unknown or when both tiles belong to the same connected region.
 * Returns `false` only when guaranteed disconnected (different non-zero components).
 *
 * @param {ReturnType<typeof createRegionMap>|null} rmap
 * @param {number} sx
 * @param {number} sy
 * @param {number} gx
 * @param {number} gy
 * @returns {boolean}
 */
export function areTilesReachable(rmap, sx, sy, gx, gy) {
  if (!rmap || rmap.componentCount === 0) return true;
  const w = rmap.width;
  const h = rmap.height;
  if (sx < 0 || sy < 0 || sx >= w || sy >= h || gx < 0 || gy < 0 || gx >= w || gy >= h) return false;
  const rs = rmap.globalRegion[sy * w + sx] || 0;
  const rg = rmap.globalRegion[gy * w + gx] || 0;
  // Distinguish unwalkable terrain (water for land, land for naval -> immediate reject)
  // from tiles occupied by buildings/gates (terrainWalkable === 1 -> allow A* to handle).
  if (rg === 0) {
    return rmap.terrainWalkable[gy * w + gx] === 1;
  }
  if (rs === 0) {
    return rmap.terrainWalkable[sy * w + sx] === 1;
  }
  return rs === rg;
}

/**
 * Find the nearest tile to `(gx, gy)` that shares the connected component of `(sx, sy)`,
 * scanning outward in deterministic concentric square rings up to `maxRing` tiles.
 * Returns `{ x, y }` tile coordinates or `null` if none is found inside `maxRing`.
 *
 * @param {ReturnType<typeof createRegionMap>|null} rmap
 * @param {number} sx
 * @param {number} sy
 * @param {number} gx
 * @param {number} gy
 * @param {number} [maxRing=8]
 * @returns {{ x: number, y: number }|null}
 */
export function findNearestReachableTile(rmap, sx, sy, gx, gy, maxRing = 8) {
  if (!rmap || rmap.componentCount === 0) return null;
  const targetRegion = getGlobalRegion(rmap, sx, sy);
  if (targetRegion === 0) return null;
  const w = rmap.width;
  const h = rmap.height;
  const gr = rmap.globalRegion;
  if (gx >= 0 && gy >= 0 && gx < w && gy < h && gr[gy * w + gx] === targetRegion) {
    return { x: gx, y: gy };
  }

  let bestX = -1;
  let bestY = -1;
  let bestD2 = Infinity;
  for (let r = 1; r <= maxRing; r++) {
    const x0 = Math.max(0, gx - r);
    const x1 = Math.min(w - 1, gx + r);
    const y0 = Math.max(0, gy - r);
    const y1 = Math.min(h - 1, gy + r);
    for (let ty = y0; ty <= y1; ty++) {
      const onEdgeY = ty === y0 || ty === y1;
      const row = ty * w;
      if (onEdgeY) {
        for (let tx = x0; tx <= x1; tx++) {
          if (gr[row + tx] === targetRegion) {
            const dx = tx - gx;
            const dy = ty - gy;
            const d2 = dx * dx + dy * dy;
            if (d2 < bestD2) { bestD2 = d2; bestX = tx; bestY = ty; }
          }
        }
      } else {
        if (gr[row + x0] === targetRegion) {
          const dx = x0 - gx;
          const dy = ty - gy;
          const d2 = dx * dx + dy * dy;
          if (d2 < bestD2) { bestD2 = d2; bestX = x0; bestY = ty; }
        }
        if (x1 !== x0 && gr[row + x1] === targetRegion) {
          const dx = x1 - gx;
          const dy = ty - gy;
          const d2 = dx * dx + dy * dy;
          if (d2 < bestD2) { bestD2 = d2; bestX = x1; bestY = ty; }
        }
      }
    }
    if (bestX >= 0 && bestD2 <= r * r) break;
  }
  return bestX >= 0 ? { x: bestX, y: bestY } : null;
}
