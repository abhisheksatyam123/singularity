/**
 * Lazy virtual interactive tree grove store.
 *
 * Every forest tile (`tile.terrain === 'forest'` or `tile.trees > 0`) is a virtual grove derived on demand.
 * Only tiles that were harvested, cleared, or materialized carry a sparse record in `state.civTrees`
 * (plain JSON object keyed "tx,ty" -> { amount, maxAmount, stage, trees, materializedId }).
 * stage: 3 lush, 2 thinned, 1 sparse, 0 stump, -1 cleared override (no grove).
 * Zero DOM / renderer imports.
 */
import { markTileDirty } from '../../world/map.js';
import { buildingTileSet } from '../units/civBuildingIndex.js';
import { allocId } from '../../core/state.js';
import { groveTrunkCount } from './groveTrunks.js';
import { hypot } from '../../core/detMath.js';

const SPECIES = ['oak', 'pine', 'birch', 'mixed'];

// Per-map lazy Uint8Array species cache (0=uncomputed, 1..4 = SPECIES[v-1]). Auto-GC'd when map changes.
const speciesCache = new WeakMap();

export function treeKey(tx, ty) { return tx + ',' + ty; }

export function parseTreeKey(key) {
  const i = String(key).indexOf(',');
  return { tx: Number(String(key).slice(0, i)), ty: Number(String(key).slice(i + 1)) };
}

function mapSeed(state) {
  const m = state && state.map;
  const s = (m && (m.seed ?? m.mapSeed)) ?? (state && state.seed) ?? 0;
  return (Number(s) || 0) >>> 0;
}

/** Deterministic uint32 hash of (tx, ty, mapSeed). */
export function treeSeed(state, tx, ty) {
  let h = (Math.imul(tx | 0, 0x27d4eb2d) ^ Math.imul(ty | 0, 0x165667b1) ^ Math.imul(mapSeed(state), 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** Ticks of chop work (at base wood-step rate, speed-scaled) to fell one trunk. */
export const CHOP_TICKS_PER_TRUNK = 40;
/** Ticks a felled trunk spends falling before its logs can be collected. */
export const FALL_TICKS = 72;

function isWetTile(t) { return !!t && t.terrain === 'water'; }

/** Shore = any of the 8 neighbouring tiles is water (mirrors renderer waterMaskAt in civWorldLayer.js). */
export function groveIsShore(state, tx, ty) {
  const m = state && state.map;
  if (!m || !m.tiles) return false;
  const w = m.width, h = m.height;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const x = tx + dx, y = ty + dy;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      if (isWetTile(m.tiles[y * w + x])) return true;
    }
  }
  return false;
}

// Legacy saves have only an amount. A partially used share is still one trunk.
function freshCut(total, amount, maxAmount) {
  const remaining = amount > 0 ? Math.max(1, Math.min(total, Math.ceil(total * amount / maxAmount))) : 0;
  return { remaining, hits: 0, fallTick: null, dir: 1, logs: 0 };
}

function initCut(state, res) {
  const { treeTileX: tx, treeTileY: ty } = res;
  res.trunkTotal ??= groveTrunkCount(res.species, res.seed, groveIsShore(state, tx, ty));
  res.cut ??= treeRecordAt(state, tx, ty)?.cut || freshCut(res.trunkTotal, res.amount, res.maxAmount);
  return res.cut;
}

// Each standing trunk owns a share of the original amount. Stop at its lower
// boundary, even with several cutters, so no work spills into a standing tree.
export function workTree(state, res, unit, work, capacity) {
  const cut = initCut(state, res);
  const tick = state.tick || 0;
  res.lastHarvestTick = tick;
  if (cut.fallTick == null) {
    cut.dir = res.x - res.y < unit.x - unit.y ? -1 : 1;
    cut.hits = Math.min(1, cut.hits + work / CHOP_TICKS_PER_TRUNK);
    if (cut.hits === 1) {
      cut.fallTick = tick;
      // Drop the forest-floor tint once, not on every subsequent hauling tick.
      if (cut.remaining === 1) markTileDirty(state.map, res.treeTileX, res.treeTileY);
    }
    syncHarvestedTree(state, res);
    return 0;
  }
  if (tick < cut.fallTick + FALL_TICKS) return 0;
  const share = res.maxAmount / res.trunkTotal;
  const floor = (cut.remaining - 1) * share;
  const harvested = Math.min(capacity, Math.max(0, res.amount - floor));
  res.amount -= harvested;
  if (res.amount <= floor + 1e-9) {
    res.amount = floor;
    cut.remaining--;
    cut.hits = 0; cut.fallTick = null; cut.logs = 0;
  } else {
    cut.logs = Math.min(3, Math.ceil(3 * (res.amount - floor) / share));
  }
  syncHarvestedTree(state, res);
  return harvested;
}

function hash2D(ix, iy, ms) {
  let h = (Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(ms | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothNoise2D(x, y, ms) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  let fx = x - x0, fy = y - y0;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = hash2D(x0, y0, ms), b = hash2D(x0 + 1, y0, ms);
  const c = hash2D(x0, y0 + 1, ms), d = hash2D(x0 + 1, y0 + 1, ms);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

function nearWater(state, tx, ty) {
  const m = state && state.map;
  if (!m || !m.tiles) return false;
  const W = m.width, H = m.height;
  for (let dy = -2; dy <= 2; dy++) {
    const ny = ty + dy;
    if (ny < 0 || ny >= H) continue;
    for (let dx = -2; dx <= 2; dx++) {
      const nx = tx + dx;
      if (nx < 0 || nx >= W) continue;
      const t = m.tiles[ny * W + nx];
      if (t && (t.terrain === 'water' || t.terrain === 'river' || t.terrain === 'canal')) return true;
    }
  }
  return false;
}

/**
 * Coherent macro-biome species selector: produces contiguous oak, pine, and birch groves
 * (~10-18 tiles across) with sparse natural transition edges instead of per-tile white noise.
 */
function speciesFor(state, tile, tx, ty, seed) {
  const ms = mapSeed(state);
  const h = Number(tile && tile.height) || 0;
  // Two-octave domain-warped biome field (low frequency -> large natural woodland stands)
  const wx = tx + (smoothNoise2D(tx * 0.08 + 11.3, ty * 0.08 + 3.7, ms + 17) - 0.5) * 4.5;
  const wy = ty + (smoothNoise2D(tx * 0.08 + 27.1, ty * 0.08 + 19.4, ms + 31) - 0.5) * 4.5;
  const temp = smoothNoise2D(wx * 0.065, wy * 0.065, ms + 101);
  const moist = smoothNoise2D(wx * 0.075 + 41.2, wy * 0.075 + 13.9, ms + 211);
  const edge = (seed >>> 12) % 100;

  // Highlands & cool zones -> cohesive conifer stands
  if (h >= 6 || temp < 0.34) {
    if (temp > 0.30 && temp < 0.34 && edge < 28) return 'mixed';
    return 'pine';
  }
  // Damp low ground near water -> cohesive birch stands (or rare coastal palm/fern pocket)
  if (nearWater(state, tx, ty) && h <= 2) {
    if (moist > 0.68 && temp > 0.60) return 'mixed';
    return 'birch';
  }
  if (h <= 1 && moist > 0.58) {
    if (moist > 0.74 && temp > 0.62) return 'mixed';
    return 'birch';
  }
  // Sunlit open-biome borders -> warm golden birch stands
  if (temp > 0.68 && moist > 0.44) {
    return (edge < 14 && temp < 0.72) ? 'mixed' : 'birch';
  }
  // Dry warm pocket -> cohesive oak-edge mixed pocket (acacia/baobab sub-family only in renderer)
  if (temp > 0.66 && moist < 0.34) {
    return 'mixed';
  }
  // Broad temperate plains -> lush contiguous oak woodlands
  if (temp < 0.38 && edge < 24) return 'mixed';
  return 'oak';
}

export function stageForAmount(amount, maxAmount) {
  if (!(amount > 0)) return 0;
  const r = amount / (maxAmount || 1);
  return r > 0.66 ? 3 : r >= 0.34 ? 2 : 1;
}

function treesForStage(stage, base) {
  if (stage <= 0) return 0;
  return Math.max(1, Math.min(4, stage === 3 ? base : stage === 2 ? Math.ceil(base * 0.6) : 1));
}

function tileAt(state, tx, ty) {
  const m = state && state.map;
  if (!m || !m.tiles || tx < 0 || ty < 0 || tx >= m.width || ty >= m.height) return null;
  return m.tiles[ty * m.width + tx] || null;
}

function baseTrees(tile) {
  const t = tile.trees | 0;
  return t > 0 ? Math.min(4, t) : 3;
}

/**
 * Numeric-index view of the sparse `state.civTrees` records, cached per `civTrees` object
 * (WeakMap, never saved). Every write below keeps it in step; a loaded or replaced
 * `state.civTrees` rebuilds lazily on first lookup.
 */
const treeRecordIndex = new WeakMap();

function treeRecords(state) {
  const store = state && state.civTrees;
  if (!store || typeof store !== 'object') return null;
  const width = state.map ? state.map.width : 0;
  let entry = treeRecordIndex.get(store);
  if (!entry || entry.width !== width) {
    const map = new Map();
    const keys = Object.keys(store);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const c = k.indexOf(',');
      if (c <= 0) continue;
      const tx = Number(k.slice(0, c));
      const ty = Number(k.slice(c + 1));
      if (Number.isFinite(tx) && Number.isFinite(ty)) map.set(ty * width + tx, store[k]);
    }
    entry = { width, map };
    treeRecordIndex.set(store, entry);
  }
  return entry;
}

function treeRecordAt(state, tx, ty) {
  const recs = treeRecords(state);
  return recs ? recs.map.get(ty * recs.width + tx) : undefined;
}

function setTreeRecord(state, tx, ty, rec) {
  const store = ensureStore(state);
  store[tx + ',' + ty] = rec;
  const recs = treeRecords(state);
  if (recs) recs.map.set(ty * recs.width + tx, rec);
}

function deleteTreeRecord(state, tx, ty) {
  const store = state && state.civTrees;
  if (!store) return;
  delete store[tx + ',' + ty];
  const recs = treeRecords(state);
  if (recs) recs.map.delete(ty * recs.width + tx);
}

export function isTreeGroveTile(state, tx, ty) {
  const m = state && state.map;
  if (!m || !m.tiles || tx < 0 || ty < 0 || tx >= m.width || ty >= m.height) return false;
  const tile = m.tiles[ty * m.width + tx];
  if (
    !tile || tile.terrain === 'water' || tile.terrain === 'river' || tile.terrain === 'canal'
    || tile.rail || tile.road || tile.building || tile.industry || tile.industryId != null
    || tile.house || tile.station || tile.depot || tile.townId != null
  ) return false;
  const rec = treeRecordAt(state, tx, ty);
  if (rec) return rec.stage !== -1;
  return tile.terrain === 'forest' || (tile.trees | 0) > 0;
}

/** The resource node of the grove on (tx, ty); an id alone is not enough, old saves can hold it twice. */
function groveNode(state, id, tx, ty) {
  if (id == null || !Array.isArray(state.civResources)) return null;
  for (let i = 0; i < state.civResources.length; i++) {
    const r = state.civResources[i];
    if (r && r.id === id && r.isTreeGrove && r.treeTileX === tx && r.treeTileY === ty) return r;
  }
  return null;
}

function aliveMaterializedId(state, id, tx, ty) {
  const r = groveNode(state, id, tx, ty);
  return r && r.amount > 0 ? id : null;
}

/**
 * A free resource id. Civ games number every civResources node from state.nextCivId (allocCivId,
 * civUnits.js, which imports this module); other games keep state.nextId.
 */
function allocResourceId(state) {
  const civ = Number.isFinite(state.nextCivId) && state.nextCivId >= 1;
  let id;
  do {
    id = civ ? state.nextCivId++ : allocId(state);
  } while (state.civResources.some((r) => r && r.id === id));
  return id;
}

/**
 * Old saves: tree nodes were numbered from state.nextId and could repeat another node's id, so orders
 * reached whichever came first. Renumber the tree and send over the villagers that clearly meant it
 * (they carry its kind of load, or walk to its spot).
 * @returns {number} nodes renumbered
 */
export function repairCivResourceIds(state) {
  const list = state?.civResources;
  if (!Array.isArray(list)) return 0;
  const first = new Map();
  let repaired = 0;
  // Non-tree nodes keep their number (it came from the right counter), so trees are looked at last.
  for (const r of [...list.filter((n) => n && !n.isTreeGrove), ...list.filter((n) => n?.isTreeGrove)]) {
    const kept = first.get(r.id);
    if (!kept) { first.set(r.id, r); continue; }
    const old = r.id;
    r.id = allocResourceId(state);
    first.set(r.id, r);
    repaired++;
    const at = (u, n) => Number.isFinite(u.targetX) && Number.isFinite(u.targetY) && hypot(u.targetX - n.x, u.targetY - n.y) < 1;
    for (const u of state.civUnits || []) {
      if (!u || u.targetResourceId !== old) continue;
      const load = u.carryType && kept.type !== r.type ? u.carryType : null;
      if (at(u, r) ? !at(u, kept) : load === r.type && !at(u, kept)) u.targetResourceId = r.id;
    }
    if (r.isTreeGrove) {
      const rec = treeRecordAt(state, r.treeTileX, r.treeTileY);
      if (rec && rec.materializedId === old) rec.materializedId = r.id;
    }
  }
  return repaired;
}

/** @returns {null|{tx:number,ty:number,key:string,species:string,stage:number,amount:number,maxAmount:number,trees:number,seed:number,materializedId:number|null}} */
export function getTreeGrove(state, tx, ty) {
  if (!isTreeGroveTile(state, tx, ty)) return null;
  return buildTreeGrove(state, tx, ty, tileAt(state, tx, ty));
}

/** Build the grove record for a tile already known to be a grove. */
function buildTreeGrove(state, tx, ty, tile) {
  const key = tx + ',' + ty;
  const seed = treeSeed(state, tx, ty);
  const rec = treeRecordAt(state, tx, ty);
  const base = baseTrees(tile);
  const maxAmount = rec && rec.maxAmount > 0 ? rec.maxAmount : 120 + (base - 1) * 20;
  const amount = rec ? Math.max(0, Math.min(maxAmount, Number(rec.amount) || 0)) : maxAmount;
  const stage = stageForAmount(amount, maxAmount);
  const trees = rec && Number.isFinite(rec.trees) ? rec.trees : treesForStage(stage, base);
  const m = state.map;
  let species;
  if (m && m.tiles) {
    let recCache = speciesCache.get(m.tiles);
    const ms = mapSeed(state);
    if (!recCache || recCache.w !== m.width || recCache.h !== m.height || recCache.seed !== ms) {
      recCache = { w: m.width, h: m.height, seed: ms, data: new Uint8Array(m.width * m.height) };
      speciesCache.set(m.tiles, recCache);
    }
    const idx = ty * m.width + tx;
    const code = recCache.data[idx];
    if (code > 0) {
      species = SPECIES[code - 1];
    } else {
      species = speciesFor(state, tile, tx, ty, seed);
      recCache.data[idx] = SPECIES.indexOf(species) + 1;
    }
  } else {
    species = speciesFor(state, tile, tx, ty, seed);
  }
  const grove = {
    tx, ty, key, species, stage, amount, maxAmount, trees, seed,
    materializedId: rec ? aliveMaterializedId(state, rec.materializedId, tx, ty) : null,
  };
  // Sequential felling state: only materialized/touched groves carry `cut`
  // (untouched virtual groves omit it entirely so iteration stays cheap).
  if (rec) {
    const shore = groveIsShore(state, tx, ty);
    const trunkTotal = groveTrunkCount(species, seed, shore);
    grove.trunkTotal = trunkTotal;
    grove.cut = rec.cut || freshCut(trunkTotal, amount, maxAmount);
  }
  return grove;
}

/**
 * Iterate groves in bounds {minX,maxX,minY,maxY} (inclusive, clamped). cb(tx, ty, grove).
 * The grove object passed is a fresh object per visited grove tile only (none for non-forest tiles).
 * opts.occupied: prebuilt Set of tile indices (ty*width+tx) covered by buildings (else buildingTileSet(state)).
 * opts.skipMaterialized: when true, groves whose materialized civResources entry is alive are NOT visited,
 *   so a renderer that also draws civResources never double-draws them. Default false.
 */
export function forEachVisibleTreeGrove(state, bounds, cb, opts) {
  const m = state && state.map;
  if (!m || !m.tiles) return;
  const o = opts || {};
  const occ = o.occupied || buildingTileSet(state);
  const x0 = Math.max(0, Math.floor(bounds.minX)), x1 = Math.min(m.width - 1, Math.ceil(bounds.maxX));
  const y0 = Math.max(0, Math.floor(bounds.minY)), y1 = Math.min(m.height - 1, Math.ceil(bounds.maxY));
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const idx = ty * m.width + tx;
      const t = m.tiles[idx];
      if (!t) continue;
      if (!treeRecordAt(state, tx, ty)) {
        if (t.terrain !== 'forest' && !((t.trees | 0) > 0)) continue; // cheap reject, no allocation
      }
      if (occ.size && occ.has(idx)) continue;
      const g = getTreeGrove(state, tx, ty);
      if (!g) continue;
      if (o.skipMaterialized && g.materializedId != null) continue;
      cb(tx, ty, g);
    }
  }
}

function ensureStore(state) {
  if (!state.civTrees || typeof state.civTrees !== 'object') state.civTrees = {};
  return state.civTrees;
}

export function materializeTreeResource(state, tx, ty) {
  const g = getTreeGrove(state, tx, ty);
  if (!g || !(g.amount > 0)) return null;
  if (g.materializedId != null) {
    const ex = groveNode(state, g.materializedId, tx, ty);
    if (ex) { initCut(state, ex); return ex; }
  }
  if (!Array.isArray(state.civResources)) state.civResources = [];
  const prev = treeRecordAt(state, tx, ty);
  const res = {
    id: allocResourceId(state), type: 'wood', x: tx, y: ty, amount: g.amount, maxAmount: g.maxAmount,
    isTreeGrove: true, treeTileX: tx, treeTileY: ty, species: g.species, seed: g.seed,
  };
  if (prev && Number(prev.lastHarvestTick) > 0) res.lastHarvestTick = Number(prev.lastHarvestTick);
  initCut(state, res);
  state.civResources.push(res);
  const rec = { amount: g.amount, maxAmount: g.maxAmount, stage: g.stage, trees: g.trees, materializedId: res.id, cut: res.cut };
  if (res.lastHarvestTick > 0) rec.lastHarvestTick = res.lastHarvestTick;
  setTreeRecord(state, tx, ty, rec);
  return res;
}

export function syncHarvestedTree(state, res) {
  if (!res || !res.isTreeGrove) return;
  const tx = res.treeTileX, ty = res.treeTileY;
  const tile = tileAt(state, tx, ty);
  const prev = treeRecordAt(state, tx, ty) || {};
  const maxAmount = res.maxAmount > 0 ? res.maxAmount : prev.maxAmount || 120;
  const amount = Math.max(0, Math.min(maxAmount, Number(res.amount) || 0));
  const stage = stageForAmount(amount, maxAmount);
  const base = tile ? baseTrees(tile) : 3;
  const baseStored = prev.baseTrees || base;
  const rec = { amount, maxAmount, stage, trees: treesForStage(stage, baseStored), baseTrees: baseStored, materializedId: amount > 0 ? res.id : null };
  const lastHarvestTick = Number(res.lastHarvestTick ?? prev.lastHarvestTick) || 0;
  if (lastHarvestTick > 0) rec.lastHarvestTick = lastHarvestTick;
  rec.cut = initCut(state, res);
  if (!amount) rec.cut.remaining = 0;
  setTreeRecord(state, tx, ty, rec);
  if (tile) tile.trees = rec.trees;
}

/** Clear groves/stumps (and materialized resources) in the footprint; marks stage -1 overrides. Returns count cleared. */
export function clearTreesInFootprint(state, x, y, w, h) {
  const m = state && state.map;
  if (!m || !m.tiles) return 0;
  let n = 0;
  for (let ty = y; ty < y + h; ty++) {
    for (let tx = x; tx < x + w; tx++) {
      const tile = tileAt(state, tx, ty);
      if (!tile) continue;
      const had = treeRecordAt(state, tx, ty) || tile.terrain === 'forest' || (tile.trees | 0) > 0;
      if (!had) continue;
      if (Array.isArray(state.civResources)) {
        for (let i = state.civResources.length - 1; i >= 0; i--) {
          const r = state.civResources[i];
          if (r && r.isTreeGrove && r.treeTileX === tx && r.treeTileY === ty) {
            r.amount = 0;
            state.civResources.splice(i, 1);
          }
        }
      }
      if (tile.terrain === 'forest') tile.terrain = 'grass';
      tile.trees = 0;
      markTileDirty(state.map, tx, ty);
      setTreeRecord(state, tx, ty, { amount: 0, maxAmount: 0, stage: -1, trees: 0, materializedId: null });
      n++;
    }
  }
  return n;
}

/** Remove any override at a tile (used when trees are planted again). */
export function plantTreeAt(state, tx, ty) {
  if (treeRecordAt(state, tx, ty)) markTileDirty(state.map, tx, ty);
  deleteTreeRecord(state, tx, ty);
}

export function findNearestTreeGrove(state, x, y, maxRadius = 18) {
  const cx = Math.floor(x), cy = Math.floor(y);
  const occ = buildingTileSet(state);
  const w = state.map ? state.map.width : 0;
  let best = null, bestD = Infinity;
  for (let r = 0; r <= maxRadius; r++) {
    if (best && r > bestD + 1) break;
    for (let dy = -r; dy <= r; dy++) {
      const edge = Math.abs(dy) === r;
      const step = edge ? 1 : 2 * r || 1;
      for (let dx = -r; dx <= r; dx += step) {
        const tx = cx + dx, ty = cy + dy;
        if (occ.size && occ.has(ty * w + tx)) continue;
        if (!isTreeGroveTile(state, tx, ty)) continue;
        const g = buildTreeGrove(state, tx, ty, tileAt(state, tx, ty));
        if (!g || !(g.amount > 0)) continue;
        const d = hypot(tx + 0.5 - x, ty + 0.5 - y);
        if (d < bestD) { bestD = d; best = g; }
      }
    }
  }
  return best;
}
