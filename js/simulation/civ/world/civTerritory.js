/**
 * Pure Civ+RTS national territory ownership and border segment simulation module.
 *
 * Zero DOM, zero renderer/UI imports, JSON-serializable flat territory array.
 * Inspired by 0 A.D. CCmpTerritoryManager:
 *  - Dirty-gated rebuilds (`ensureCivTerritory`) with monotonic `version` ID.
 *  - Reusable non-enumerable Float32Array scratch buffers & squared-distance checks.
 *  - Precomputed per-faction tile counts, `landTotal`, and FNV-1a content checksum
 *    stored off-JSON on `state._civTerritoryMeta` for O(1) victory/UI/checksum reads.
 *  - Optional BFS connectivity bitmask (`connected`) from civic center roots for
 *    opt-in disconnected outpost decay (`tickTerritoryDecay`).
 */

import { CIV_BUILDING_BY_ID } from '../../../config/civ/civUnits.js';
import { CIV_ERA_BY_ID, getCivEraByIndex } from '../../../config/civ/civRtsEras.js';

const ROOT_TYPES = new Set(['civic_center', 'town_center', 'capital']);

/** Check if a tile array is readable (standard Array or TypedArray view). */
function isReadableTerritory(t) {
  return Array.isArray(t) || ArrayBuffer.isView(t);
}

/** Match civVictory.js water check so precomputed `landTotal` is 100% identical. */
function isWaterTile(tile) {
  if (!tile) return false;
  if (tile.water || tile.isWater || tile.terrain === 'water' || tile.terrain === 'ocean') return true;
  if (Number.isFinite(tile.height) && tile.height <= 0) return true;
  return false;
}

/** Mix a 32-bit integer into an FNV-1a accumulator (matches stateChecksum.js). */
function fnvMixInt(h, v) {
  const x = (v | 0) >>> 0;
  h = Math.imul(h ^ (x & 0xff), 16777619);
  h = Math.imul(h ^ ((x >>> 8) & 0xff), 16777619);
  h = Math.imul(h ^ ((x >>> 16) & 0xff), 16777619);
  h = Math.imul(h ^ ((x >>> 24) & 0xff), 16777619);
  return h >>> 0;
}

/**
 * Safely extract map tile dimensions from the simulation state.
 * @param {object} state
 * @returns {{ width: number, height: number }}
 */
function getMapDims(state) {
  const w = Number(state?.map?.width ?? state?.width) || 0;
  const h = Number(state?.map?.height ?? state?.height) || 0;
  return {
    width: w > 0 ? Math.floor(w) : 0,
    height: h > 0 ? Math.floor(h) : 0,
  };
}

/**
 * Lazily attach a non-enumerable metadata & scratch-buffer container to `state`.
 * @param {object} state
 * @param {number} total
 */
function ensureTerritoryMeta(state, total) {
  let meta = state._civTerritoryMeta;
  if (!meta || typeof meta !== 'object') {
    meta = {
      version: 0,
      width: 0,
      height: 0,
      total: 0,
      territoryRef: null,
      bestInf: new Float32Array(0),
      bestDistSq: new Float32Array(0),
      counts: new Map(),
      landTotal: 0,
      ownedTotal: 0,
      checksum: 0,
      bSig: -1,
      connected: null,
      bfsQueue: null,
    };
    Object.defineProperty(state, '_civTerritoryMeta', {
      value: meta,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }
  if (total > 0 && meta.bestInf.length !== total) {
    meta.bestInf = new Float32Array(total);
    meta.bestDistSq = new Float32Array(total);
  }
  return meta;
}

/**
 * Resolve a faction's era border radius bonus.
 * @param {object} state
 * @param {number|string} factionId
 * @returns {number}
 */
function getFactionBorderBonus(state, factionId, hasColosseumByFaction) {
  const factions = state?.civFactions;
  if (!Array.isArray(factions)) return 0;
  for (let i = 0; i < factions.length; i++) {
    const f = factions[i];
    if (!f || f.id !== factionId) continue;
    const era =
      (Number.isInteger(f.eraIndex) ? getCivEraByIndex(f.eraIndex) : null) ??
      (typeof f.eraId === 'string' ? CIV_ERA_BY_ID[f.eraId] : null) ??
      getCivEraByIndex(0);
    let bonus = Number(era?.borderBonus) || 0;
    if (hasColosseumByFaction.has(factionId)) bonus += 3;
    return bonus;
  }
  return 0;
}

/**
 * Compute BFS connectivity from completed root buildings (civic centers) through
 * same-owner territory tiles. Stored as `Uint8Array` (1 = connected, 0 = isolated).
 */
function computeConnectedMask(meta, territory, width, height, buildings) {
  const total = width * height;
  if (!meta.connected || meta.connected.length !== total) {
    meta.connected = new Uint8Array(total);
  } else {
    meta.connected.fill(0);
  }
  if (!meta.bfsQueue || meta.bfsQueue.length !== total) {
    meta.bfsQueue = new Int32Array(total);
  }
  const connected = meta.connected;
  const q = meta.bfsQueue;
  let head = 0;
  let tail = 0;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || !b.completed || (Number(b.hp) || 0) <= 0 || !b.factionId) continue;
    if (!ROOT_TYPES.has(b.typeId)) continue;
    const def = CIV_BUILDING_BY_ID[b.typeId] ?? null;
    const bw = Number(b.w ?? def?.footprint?.w) || 1;
    const bh = Number(b.h ?? def?.footprint?.h) || 1;
    const tx = Math.max(0, Math.min(width - 1, Math.floor((Number(b.x) || 0) + bw * 0.5)));
    const ty = Math.max(0, Math.min(height - 1, Math.floor((Number(b.y) || 0) + bh * 0.5)));
    const idx = ty * width + tx;
    if (territory[idx] === b.factionId && !connected[idx]) {
      connected[idx] = 1;
      q[tail++] = idx;
    }
  }

  while (head < tail) {
    const idx = q[head++];
    const owner = territory[idx];
    const x = idx % width;
    const y = (idx - x) / width;

    if (x > 0) {
      const n = idx - 1;
      if (!connected[n] && territory[n] === owner) { connected[n] = 1; q[tail++] = n; }
    }
    if (x + 1 < width) {
      const n = idx + 1;
      if (!connected[n] && territory[n] === owner) { connected[n] = 1; q[tail++] = n; }
    }
    if (y > 0) {
      const n = idx - width;
      if (!connected[n] && territory[n] === owner) { connected[n] = 1; q[tail++] = n; }
    }
    if (y + 1 < height) {
      const n = idx + width;
      if (!connected[n] && territory[n] === owner) { connected[n] = 1; q[tail++] = n; }
    }
  }
}

/**
 * Recompute `state.civTerritory` (flat `Array<number>` of length `map.width * map.height`,
 * with `0` for unowned tiles) from all completed buildings that project territory
 * (`territoryRadius > 0`) plus each faction's current era `borderBonus`.
 * Reuses non-enumerable `Float32Array` scratch buffers and compares squared distance
 * (`distSq`) before computing `sqrt` only for winning candidates.
 * Also precomputes `counts`, `landTotal`, `ownedTotal`, and an FNV-1a content `checksum`
 * so victory evaluation, HUD, and `stateChecksum` run in O(1).
 *
 * @param {object} state
 * @param {{ computeConnected?: boolean }} [opts]
 * @returns {number[]}
 */
/**
 * Cheap zero-alloc integer fingerprint of territory-projecting buildings & faction eras
 * so `ensureCivTerritory` catches captures, HP-0 destructions, completions, and era-ups
 * even if a mutator omitted `state.civTerritoryDirty = true`.
 */
function computeTerritoryInputSig(state) {
  let h = 2166136261 >>> 0;
  const buildings = state?.civBuildings;
  if (Array.isArray(buildings)) {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || !b.completed || (Number(b.hp) || 0) <= 0 || !b.factionId) continue;
      const def = CIV_BUILDING_BY_ID[b.typeId] ?? null;
      const baseRadius = Number(b.territoryRadius ?? def?.territoryRadius) || 0;
      if (baseRadius <= 0 && b.typeId !== 'wonder_colosseum') continue;
      h = fnvMixInt(h, Number(b.id) || i);
      h = fnvMixInt(h, Number(b.factionId) || 0);
      h = fnvMixInt(h, baseRadius | 0);
    }
  }
  const factions = state?.civFactions;
  if (Array.isArray(factions)) {
    for (let i = 0; i < factions.length; i++) {
      const f = factions[i];
      if (!f) continue;
      h = fnvMixInt(h, Number(f.id) || 0);
      h = fnvMixInt(h, Number(f.eraIndex) || 0);
    }
  }
  return h >>> 0;
}

export function rebuildCivTerritory(state, opts = undefined) {
  if (!state || typeof state !== 'object') return [];

  const { width, height } = getMapDims(state);
  const total = width * height;
  const meta = ensureTerritoryMeta(state, total);

  // Reuse existing Array when length matches so GC stays near zero; otherwise allocate once.
  let territory = Array.isArray(state.civTerritory) && state.civTerritory.length === total
    ? state.civTerritory
    : new Array(total);
  territory.fill(0);

  meta.counts.clear();
  meta.landTotal = 0;
  meta.ownedTotal = 0;
  meta.width = width;
  meta.height = height;
  meta.total = total;

  if (total === 0) {
    meta.checksum = 2166136261 >>> 0;
    meta.version++;
    meta.territoryRef = territory;
    meta.connected = null;
    state.civTerritory = territory;
    state.civTerritoryDirty = false;
    return territory;
  }

  const bestInf = meta.bestInf;
  const bestDistSq = meta.bestDistSq;
  bestInf.fill(-1);
  bestDistSq.fill(Infinity);

  const buildings = Array.isArray(state.civBuildings) ? state.civBuildings : [];
  const hasColosseumByFaction = new Set();
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (
      b &&
      b.factionId &&
      b.typeId === 'wonder_colosseum' &&
      b.completed &&
      (b.hp === undefined || (Number(b.hp) || 0) > 0)
    ) {
      hasColosseumByFaction.add(b.factionId);
    }
  }

  const bonusCache = new Map();

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || !b.completed || (Number(b.hp) || 0) <= 0 || !b.factionId) continue;

    const def = CIV_BUILDING_BY_ID[b.typeId] ?? null;
    const baseRadius = Number(b.territoryRadius ?? def?.territoryRadius) || 0;
    if (baseRadius <= 0) continue;

    let borderBonus = bonusCache.get(b.factionId);
    if (borderBonus === undefined) {
      borderBonus = getFactionBorderBonus(state, b.factionId, hasColosseumByFaction);
      bonusCache.set(b.factionId, borderBonus);
    }

    const radius = baseRadius + borderBonus;
    const radiusSq = radius * radius;
    const bw = Number(b.w ?? def?.footprint?.w) || 1;
    const bh = Number(b.h ?? def?.footprint?.h) || 1;
    const cx = (Number(b.x) || 0) + bw * 0.5;
    const cy = (Number(b.y) || 0) + bh * 0.5;

    const minX = Math.max(0, Math.floor(cx - radius));
    const maxX = Math.min(width - 1, Math.ceil(cx + radius));
    const minY = Math.max(0, Math.floor(cy - radius));
    const maxY = Math.min(height - 1, Math.ceil(cy + radius));

    for (let ty = minY; ty <= maxY; ty++) {
      const dy = ty + 0.5 - cy;
      const dySq = dy * dy;
      const rowOffset = ty * width;
      for (let tx = minX; tx <= maxX; tx++) {
        const dx = tx + 0.5 - cx;
        const distSq = dx * dx + dySq;
        if (distSq > radiusSq) continue;

        const dist = Math.sqrt(distSq);
        const influence = radius - dist;
        const idx = rowOffset + tx;
        const prevInf = bestInf[idx];

        let wins = false;
        if (influence > prevInf + 1e-6) {
          wins = true;
        } else if (Math.abs(influence - prevInf) <= 1e-6) {
          const prevDistSq = bestDistSq[idx];
          if (distSq < prevDistSq - 1e-5) {
            wins = true;
          } else if (
            Math.abs(distSq - prevDistSq) <= 1e-5 &&
            (territory[idx] === 0 || b.factionId < territory[idx])
          ) {
            wins = true;
          }
        }

        if (wins) {
          territory[idx] = b.factionId;
          bestInf[idx] = influence;
          bestDistSq[idx] = distSq;
        }
      }
    }
  }

  // Single-pass tally of per-faction counts, landTotal, ownedTotal, and deterministic content checksum.
  const tiles = Array.isArray(state?.map?.tiles) ? state.map.tiles : null;
  let landTotal = 0;
  let ownedTotal = 0;
  let h = fnvMixInt(2166136261 >>> 0, total);
  const counts = meta.counts;
  for (let i = 0; i < total; i++) {
    if (tiles && i < tiles.length && !isWaterTile(tiles[i])) landTotal++;
    const owner = territory[i] || 0;
    if (owner) {
      ownedTotal++;
      counts.set(owner, (counts.get(owner) || 0) + 1);
      h = fnvMixInt(h, i);
      h = fnvMixInt(h, owner);
    }
  }
  meta.landTotal = landTotal;
  meta.ownedTotal = ownedTotal;
  meta.checksum = h >>> 0;
  meta.bSig = computeTerritoryInputSig(state);
  meta.version++;
  meta.territoryRef = territory;

  if (opts?.computeConnected || state.settings?.territoryDecay) {
    computeConnectedMask(meta, territory, width, height, buildings);
  } else {
    meta.connected = null;
  }

  state.civTerritory = territory;
  state.civTerritoryDirty = false;
  return territory;
}

/**
 * Dirty-only entry point: rebuilds territory strictly when missing, wrong length,
 * or `state.civTerritoryDirty` is truthy. Zero work on clean ticks.
 * @param {object} state
 * @param {{ computeConnected?: boolean }} [opts]
 * @returns {number[]|ArrayLike<number>}
 */
export function ensureCivTerritory(state, opts = undefined) {
  if (!state || typeof state !== 'object') return [];
  const { width, height } = getMapDims(state);
  const expected = width * height;
  const cur = state.civTerritory;
  const meta = state._civTerritoryMeta;
  if (
    !state.civTerritoryDirty &&
    isReadableTerritory(cur) &&
    cur.length === expected &&
    meta &&
    meta.territoryRef === cur &&
    meta.bSig === computeTerritoryInputSig(state)
  ) {
    return cur;
  }
  return rebuildCivTerritory(state, opts);
}

/**
 * Return the non-enumerable territory metadata cache if valid for the current territory array.
 * @param {object} state
 */
export function getTerritoryMeta(state) {
  if (!state || typeof state !== 'object') return null;
  const meta = state._civTerritoryMeta;
  if (!meta || meta.territoryRef !== state.civTerritory) return null;
  return meta;
}

/**
 * O(1) territory stats for victory evaluation and HUD when built via `rebuildCivTerritory`.
 * Returns `null` if metadata is absent/stale (caller may fall back to a scan).
 * @param {object} state
 * @returns {{ countsByFaction: Map<number|string, number>, totalClaimable: number, ownedTotal: number, version: number, checksum: number } | null}
 */
export function getTerritoryStats(state) {
  const meta = getTerritoryMeta(state);
  if (!meta) return null;
  const totalClaimable = meta.landTotal > 0 ? meta.landTotal : meta.ownedTotal;
  return {
    countsByFaction: meta.counts,
    totalClaimable,
    ownedTotal: meta.ownedTotal,
    version: meta.version,
    checksum: meta.checksum,
  };
}

/**
 * Return true if tile `(tx, ty)` is connected to its owner's civic center root.
 * When connectivity mask has not been computed (decay disabled), returns true for owned tiles.
 */
export function isTileConnected(state, tx, ty) {
  if (!state || !isReadableTerritory(state.civTerritory)) return false;
  const { width, height } = getMapDims(state);
  if (width <= 0 || height <= 0) return false;
  const x = Math.floor(tx);
  const y = Math.floor(ty);
  if (x < 0 || y < 0 || x >= width || y >= height) return false;
  const idx = y * width + x;
  if (!state.civTerritory[idx]) return false;
  const meta = getTerritoryMeta(state);
  if (!meta?.connected || meta.connected.length !== width * height) return true;
  return meta.connected[idx] === 1;
}

/**
 * Opt-in 0 A.D. TerritoryDecay helper: applies gentle HP decay to completed non-root
 * buildings isolated from their owner's civic center network.
 * No-op unless `state.settings?.territoryDecay` or `opts.force` is enabled.
 * @param {object} state
 * @param {{ intervalTicks?: number, decayPerPulse?: number, force?: boolean }} [opts]
 * @returns {number} number of buildings decayed this tick
 */
export function tickTerritoryDecay(state, opts = undefined) {
  if (!state || (!state.settings?.territoryDecay && !opts?.force)) return 0;
  const interval = Math.max(1, Number(opts?.intervalTicks) || 60);
  if (!opts?.force && (Number(state.tick) || 0) % interval !== 0) return 0;
  const { width, height } = getMapDims(state);
  if (width <= 0 || height <= 0) return 0;
  const territory = ensureCivTerritory(state, { computeConnected: true });
  const meta = getTerritoryMeta(state);
  if (!meta) return 0;
  if (!meta.connected || meta.connected.length !== width * height) {
    computeConnectedMask(meta, territory, width, height, Array.isArray(state.civBuildings) ? state.civBuildings : []);
  }
  const decay = Math.max(1, Number(opts?.decayPerPulse) || 2);
  const buildings = Array.isArray(state.civBuildings) ? state.civBuildings : [];
  let decayed = 0;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || !b.completed || (Number(b.hp) || 0) <= 0 || !b.factionId) continue;
    if (ROOT_TYPES.has(b.typeId)) continue;
    const def = CIV_BUILDING_BY_ID[b.typeId] ?? null;
    const bw = Number(b.w ?? def?.footprint?.w) || 1;
    const bh = Number(b.h ?? def?.footprint?.h) || 1;
    const tx = Math.max(0, Math.min(width - 1, Math.floor((Number(b.x) || 0) + bw * 0.5)));
    const ty = Math.max(0, Math.min(height - 1, Math.floor((Number(b.y) || 0) + bh * 0.5)));
    const idx = ty * width + tx;
    if (territory[idx] === b.factionId && meta.connected[idx] === 1) continue;
    b.hp = Math.max(1, (Number(b.hp) || 1) - decay);
    decayed++;
  }
  return decayed;
}

/**
 * Return the owning faction ID for tile `(tx, ty)`, or `0` if unowned or out of bounds.
 * Supports both plain `Array<number>` and TypedArray views (`Int32Array`).
 *
 * @param {object} state
 * @param {number} tx
 * @param {number} ty
 * @returns {number}
 */
export function getTileOwner(state, tx, ty) {
  if (!state || !isReadableTerritory(state.civTerritory)) return 0;
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) return 0;

  const { width, height } = getMapDims(state);
  if (width <= 0 || height <= 0) return 0;

  const x = Math.floor(tx);
  const y = Math.floor(ty);
  if (x < 0 || y < 0 || x >= width || y >= height) return 0;

  return state.civTerritory[y * width + x] || 0;
}

/**
 * Return true if tile `(tx, ty)` is owned by `factionId`.
 *
 * @param {object} state
 * @param {number} tx
 * @param {number} ty
 * @param {number} factionId
 * @returns {boolean}
 */
export function isTileOwnedBy(state, tx, ty, factionId) {
  if (factionId == null || factionId === 0) return false;
  return getTileOwner(state, tx, ty) === factionId;
}

/**
 * Compute border edge segments for every owned tile bordering a different owner or
 * unowned/out-of-bounds tile, used by the renderer to draw crisp national borders.
 *
 * @param {object} state
 * @returns {Array<{ x: number, y: number, edge: 'N'|'E'|'S'|'W', factionId: number }>}
 */
export function getTerritoryBorderSegments(state) {
  const segments = [];
  if (!state || !isReadableTerritory(state.civTerritory)) return segments;

  const { width, height } = getMapDims(state);
  if (width <= 0 || height <= 0) return segments;

  const territory = state.civTerritory;
  if (territory.length < width * height) return segments;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      const owner = territory[rowOffset + x] || 0;
      if (!owner) continue;

      if (y === 0 || (territory[(y - 1) * width + x] || 0) !== owner) {
        segments.push({ x, y, edge: 'N', factionId: owner });
      }
      if (x === width - 1 || (territory[rowOffset + x + 1] || 0) !== owner) {
        segments.push({ x, y, edge: 'E', factionId: owner });
      }
      if (y === height - 1 || (territory[(y + 1) * width + x] || 0) !== owner) {
        segments.push({ x, y, edge: 'S', factionId: owner });
      }
      if (x === 0 || (territory[rowOffset + x - 1] || 0) !== owner) {
        segments.push({ x, y, edge: 'W', factionId: owner });
      }
    }
  }

  return segments;
}
