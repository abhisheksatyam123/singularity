/**
 * Pure Civ+RTS Line-of-Sight / Fog-of-War Grid.
 *
 * Inspired by 0 A.D. CCmpRangeManager:
 *  - Packs up to 16 factions in a single `Uint32Array(W * H)` (2 bits per faction:
 *    0 = unexplored/hidden, 1 = explored, 2 = visible).
 *  - Tracks `8×8`-tile dirty regions in a compact `Uint8Array` so GPU texture
 *    uploads and worker diffs touch only changed areas.
 *  - Shared allied vision is a single bitwise OR mask (`buildSharedLosMask`).
 *  - Precomputes circular disc `(dx, dy)` offset lists per integer vision radius
 *    so stamping vision uses only integer addition + bit-ops (zero sqrt/hypot).
 *  - Supports temporary `revealFogRadius` pulses (e.g. `skl_clandestine_sabotage`).
 *
 * Zero DOM, zero renderer/UI imports, deterministic.
 */

import { CIV_BUILDING_BY_ID, CIV_UNIT_BY_ID } from '../../../config/civ/civUnits.js';

export const LOS_HIDDEN = 0;
export const LOS_EXPLORED = 1;
export const LOS_VISIBLE = 2;
export const LOS_MASK = 3;
export const LOS_MAX_FACTIONS = 16;
export const LOS_REGION_SIZE = 8;

const DEFAULT_UNIT_VISION = 6;
const DEFAULT_BUILDING_VISION = 8;
const HI_PAIR_MASK = 0xaaaaaaaa >>> 0;
const LO_PAIR_MASK = 0x55555555 >>> 0;

/** Cached flat Int16Array of [dx, dy, dx, dy, ...] pairs per integer radius. @type {Map<number, Int16Array>} */
const DISC_OFFSET_CACHE = new Map();

/** Get cached circular disc offsets for an integer radius (0..32). */
export function getDiscOffsets(radius) {
  const r = Math.max(0, Math.min(32, radius | 0));
  let cached = DISC_OFFSET_CACHE.get(r);
  if (cached) return cached;
  const pairs = [];
  const rSq = r * r;
  for (let dy = -r; dy <= r; dy++) {
    const dySq = dy * dy;
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dySq <= rSq) {
        pairs.push(dx, dy);
      }
    }
  }
  cached = Int16Array.from(pairs);
  DISC_OFFSET_CACHE.set(r, cached);
  return cached;
}

/** Map a factionId (1..16) to a 0-based bit slot (0..15), or -1 if out of range. */
export function factionToLosSlot(factionId) {
  const id = Number(factionId) | 0;
  if (id >= 1 && id <= LOS_MAX_FACTIONS) return id - 1;
  return -1;
}

/** Return the 32-bit LOS mask covering a single faction (both bits set). */
export function calcFactionLosMask(factionId) {
  const slot = factionToLosSlot(factionId);
  return slot >= 0 ? (LOS_MASK << (slot * 2)) >>> 0 : 0;
}

/**
 * Return the bitwise OR mask covering all provided allied faction IDs.
 * @param {Array<number|string>} factionIds
 * @returns {number} unsigned 32-bit mask
 */
export function buildSharedLosMask(factionIds) {
  if (!Array.isArray(factionIds)) return 0;
  let mask = 0;
  for (let i = 0; i < factionIds.length; i++) {
    mask |= calcFactionLosMask(factionIds[i]);
  }
  return mask >>> 0;
}

/**
 * Collect allied faction IDs for `factionId` using `state.civDiplomacy` (inclusive of self).
 * @param {object} state
 * @param {number} factionId
 * @returns {number[]}
 */
export function getAlliedFactionIds(state, factionId) {
  const id = Number(factionId) | 0;
  if (id <= 0) return [];
  const allies = [id];
  const diplo = state?.civDiplomacy;
  if (!diplo || typeof diplo !== 'object') return allies;
  const keys = Object.keys(diplo);
  for (let i = 0; i < keys.length; i++) {
    const rec = diplo[keys[i]];
    if (!rec || (rec.state !== 'alliance' && rec.state !== 'allied')) continue;
    const a = Number(rec.factionA) | 0;
    const b = Number(rec.factionB) | 0;
    if (a === id && b > 0 && !allies.includes(b)) allies.push(b);
    else if (b === id && a > 0 && !allies.includes(a)) allies.push(a);
  }
  return allies;
}

/**
 * Create a new compact LOS grid object.
 * @param {number} width
 * @param {number} height
 */
export function createCivLos(width, height) {
  const w = Math.max(0, width | 0);
  const h = Math.max(0, height | 0);
  const regionsX = w > 0 ? Math.ceil(w / LOS_REGION_SIZE) : 0;
  const regionsY = h > 0 ? Math.ceil(h / LOS_REGION_SIZE) : 0;
  return {
    width: w,
    height: h,
    grid: new Uint32Array(w * h),
    regionsX,
    regionsY,
    dirtyRegions: new Uint8Array(regionsX * regionsY).fill(1),
    dirtyCount: regionsX * regionsY,
    version: 1,
    reveals: [],
    /** Last-seen enemy building snapshots per viewer faction: Map<factionId, Map<buildingId, snap>>. */
    ghostBuildings: new Map(),
    lastStampTick: -1,
  };
}

/**
 * Lazily attach a non-enumerable LOS grid to `state._civLos`.
 * @param {object} state
 */
export function ensureCivLos(state) {
  if (!state || typeof state !== 'object') return null;
  const w = Math.max(0, (Number(state?.map?.width ?? state?.width) || 0) | 0);
  const h = Math.max(0, (Number(state?.map?.height ?? state?.height) || 0) | 0);
  if (w <= 0 || h <= 0) return null;
  let los = state._civLos;
  if (!los || los.width !== w || los.height !== h || !(los.grid instanceof Uint32Array)) {
    los = createCivLos(w, h);
    Object.defineProperty(state, '_civLos', {
      value: los,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }
  return los;
}

/** Mark the 8×8 region covering tile `(tx, ty)` as dirty. */
function markRegionDirty(los, tx, ty) {
  const rx = tx >> 3;
  const ry = ty >> 3;
  const ri = ry * los.regionsX + rx;
  if (!los.dirtyRegions[ri]) {
    los.dirtyRegions[ri] = 1;
    los.dirtyCount++;
  }
}

/** Clear all dirty region flags after GPU upload or sync. */
export function clearLosDirtyRegions(los) {
  if (!los || !los.dirtyRegions) return;
  los.dirtyRegions.fill(0);
  los.dirtyCount = 0;
}

/**
 * Register a temporary fog-reveal pulse (e.g. from `skl_clandestine_sabotage` `revealFogRadius`).
 * @param {object} state
 * @param {number} factionId
 * @param {number} x
 * @param {number} y
 * @param {number} radius
 * @param {number} [durationTicks=180]
 */
export function revealFogRadius(state, factionId, x, y, radius, durationTicks = 180) {
  const los = ensureCivLos(state);
  if (!los) return false;
  const slot = factionToLosSlot(factionId);
  if (slot < 0) return false;
  const r = Math.max(1, Math.min(32, Math.round(Number(radius) || 0)));
  const now = Number(state?.tick) || 0;
  const expiresAt = now + Math.max(1, Math.round(Number(durationTicks) || 180));
  los.reveals.push({
    factionId: Number(factionId) | 0,
    x: Number(x) || 0,
    y: Number(y) || 0,
    radius: r,
    expiresAt,
  });
  return true;
}

/** Stamp visibility for one faction slot onto `los.grid` around `(cx, cy)`. */
function stampCircle(los, cx, cy, radius, visBit, expBit) {
  const w = los.width;
  const h = los.height;
  const offsets = getDiscOffsets(radius);
  const bx = Math.floor(cx);
  const by = Math.floor(cy);
  const grid = los.grid;
  const clearMask = ~(visBit | expBit);
  for (let i = 0; i < offsets.length; i += 2) {
    const tx = bx + offsets[i];
    const ty = by + offsets[i + 1];
    if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
    const idx = ty * w + tx;
    const prev = grid[idx];
    const next = ((prev & clearMask) | visBit) >>> 0;
    if (next !== prev) {
      grid[idx] = next;
      markRegionDirty(los, tx, ty);
    }
  }
}

/**
 * Recompute current tile visibility for all active factions:
 *  1. Demotes previously VISIBLE (2) bits to EXPLORED (1) while preserving HIDDEN (0).
 *  2. Stamps live units, completed buildings, and active `revealFogRadius` pulses as VISIBLE (2).
 * Safe to call every 8–15 ticks or every tick (opt-in via `state.settings?.fogOfWar` or `opts.force`).
 *
 * @param {object} state
 * @param {{ force?: boolean, intervalTicks?: number }} [opts]
 * @returns {object|null} the LOS grid if updated/present
 */
export function updateCivLos(state, opts = undefined) {
  if (!state || typeof state !== 'object') return null;
  if (!state.settings?.fogOfWar && !opts?.force) return state._civLos || null;
  const interval = Math.max(1, Number(opts?.intervalTicks) || 10);
  const now = Number(state.tick) || 0;
  const los = ensureCivLos(state);
  if (!los) return null;
  if (!opts?.force && los.lastStampTick >= 0 && (now - los.lastStampTick) < interval) {
    return los;
  }
  los.lastStampTick = now;

  const grid = los.grid;
  const total = grid.length;
  const w = los.width;

  // Demote VISIBLE (10b) -> EXPLORED (01b) across all 16 factions in one branchless pass per tile.
  for (let i = 0; i < total; i++) {
    const v = grid[i];
    if (v & HI_PAIR_MASK) {
      const next = ((v & LO_PAIR_MASK) | ((v & HI_PAIR_MASK) >>> 1)) >>> 0;
      if (next !== v) {
        grid[i] = next;
        const x = i % w;
        const y = (i - x) / w;
        markRegionDirty(los, x, y);
      }
    }
  }

  // Stamp alive units.
  const units = Array.isArray(state.civUnits) ? state.civUnits : [];
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.action === 'dead' || (u.hp !== undefined && u.hp <= 0)) continue;
    const slot = factionToLosSlot(u.factionId);
    if (slot < 0) continue;
    const def = CIV_UNIT_BY_ID[u.typeId];
    const radius = Number(u.visionRadius ?? u.sight ?? def?.visionRadius ?? def?.sight ?? def?.vision) || DEFAULT_UNIT_VISION;
    const shift = slot * 2;
    stampCircle(los, u.x, u.y, radius, (LOS_VISIBLE << shift) >>> 0, (LOS_EXPLORED << shift) >>> 0);
  }

  // Stamp alive buildings (completed get full radius, foundations get half radius).
  const buildings = Array.isArray(state.civBuildings) ? state.civBuildings : [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || (b.hp !== undefined && b.hp <= 0)) continue;
    const slot = factionToLosSlot(b.factionId);
    if (slot < 0) continue;
    const def = CIV_BUILDING_BY_ID[b.typeId];
    const full = Number(b.visionRadius ?? b.sight ?? def?.visionRadius ?? def?.sight ?? def?.vision) || DEFAULT_BUILDING_VISION;
    const radius = b.completed === false ? Math.max(3, Math.floor(full * 0.5)) : full;
    const bw = Number(b.w ?? def?.footprint?.w) || 1;
    const bh = Number(b.h ?? def?.footprint?.h) || 1;
    const shift = slot * 2;
    stampCircle(
      los,
      (Number(b.x) || 0) + bw * 0.5,
      (Number(b.y) || 0) + bh * 0.5,
      radius,
      (LOS_VISIBLE << shift) >>> 0,
      (LOS_EXPLORED << shift) >>> 0,
    );
  }

  // Stamp and expire temporary revealFogRadius pulses.
  if (los.reveals.length > 0) {
    let write = 0;
    for (let i = 0; i < los.reveals.length; i++) {
      const p = los.reveals[i];
      if (!p || p.expiresAt <= now) continue;
      const slot = factionToLosSlot(p.factionId);
      if (slot >= 0) {
        const shift = slot * 2;
        stampCircle(los, p.x, p.y, p.radius, (LOS_VISIBLE << shift) >>> 0, (LOS_EXPLORED << shift) >>> 0);
      }
      los.reveals[write++] = p;
    }
    los.reveals.length = write;
  }

  if (state.settings?.fogOfWar) {
    recordAndPruneGhostBuildings(state, los, now);
  }

  if (los.dirtyCount > 0) los.version++;
  return los;
}

function footprintVisibility(los, x, y, w, h, viewerMask) {
  const x0 = Math.max(0, Math.floor(Number(x) || 0));
  const y0 = Math.max(0, Math.floor(Number(y) || 0));
  const x1 = Math.min(los.width, x0 + Math.max(1, Math.floor(Number(w) || 1)));
  const y1 = Math.min(los.height, y0 + Math.max(1, Math.floor(Number(h) || 1)));
  let anyExplored = false;
  let anyVisible = false;
  for (let ty = y0; ty < y1; ty++) {
    for (let tx = x0; tx < x1; tx++) {
      const vis = getTileVisibilityByMask(los, tx, ty, viewerMask);
      if (vis === LOS_VISIBLE) {
        anyVisible = true;
        anyExplored = true;
      } else if (vis === LOS_EXPLORED) {
        anyExplored = true;
      }
    }
  }
  return { anyExplored, anyVisible };
}

function collectViewerFactionIds(state) {
  const ids = [];
  const seen = new Set();
  const push = (raw) => {
    const id = Number(raw) | 0;
    if (id >= 1 && id <= LOS_MAX_FACTIONS && !seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  };
  if (Array.isArray(state.civFactions)) {
    for (let i = 0; i < state.civFactions.length; i++) {
      if (state.civFactions[i]) push(state.civFactions[i].id);
    }
  }
  if (ids.length === 0) {
    if (Array.isArray(state.civUnits)) {
      for (let i = 0; i < state.civUnits.length; i++) {
        if (state.civUnits[i]) push(state.civUnits[i].factionId);
      }
    }
    if (Array.isArray(state.civBuildings)) {
      for (let i = 0; i < state.civBuildings.length; i++) {
        if (state.civBuildings[i]) push(state.civBuildings[i].factionId);
      }
    }
  }
  return ids;
}

function recordAndPruneGhostBuildings(state, los, now) {
  if (!(los.ghostBuildings instanceof Map)) {
    los.ghostBuildings = new Map();
  }
  const buildings = Array.isArray(state.civBuildings) ? state.civBuildings : [];
  const liveById = new Map();
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || (b.hp !== undefined && b.hp <= 0)) continue;
    liveById.set(b.id, b);
  }

  const viewers = collectViewerFactionIds(state);
  for (let vi = 0; vi < viewers.length; vi++) {
    const fid = viewers[vi];
    const allies = getAlliedFactionIds(state, fid);
    const allySet = new Set(allies);
    const viewerMask = buildSharedLosMask(allies);
    if (viewerMask === 0) continue;

    let ghostMap = los.ghostBuildings.get(fid);

    // Prune ghosts whose footprint is visible again and building is gone/dead or now allied.
    if (ghostMap && ghostMap.size > 0) {
      for (const [bid, snap] of ghostMap) {
        const { anyVisible } = footprintVisibility(los, snap.x, snap.y, snap.w, snap.h, viewerMask);
        if (!anyVisible) continue;
        const live = liveById.get(bid);
        if (!live || allySet.has(Number(live.factionId) | 0)) {
          ghostMap.delete(bid);
        }
      }
    }

    // Snapshot currently visible enemy buildings.
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || (b.hp !== undefined && b.hp <= 0)) continue;
      if (allySet.has(Number(b.factionId) | 0)) continue;
      const def = CIV_BUILDING_BY_ID[b.typeId];
      const bw = Number(b.w ?? def?.footprint?.w) || 1;
      const bh = Number(b.h ?? def?.footprint?.h) || 1;
      const bx = Number(b.x) || 0;
      const by = Number(b.y) || 0;
      const { anyVisible } = footprintVisibility(los, bx, by, bw, bh, viewerMask);
      if (!anyVisible) continue;
      if (!ghostMap) {
        ghostMap = new Map();
        los.ghostBuildings.set(fid, ghostMap);
      }
      ghostMap.set(b.id, {
        id: b.id,
        typeId: b.typeId,
        factionId: b.factionId,
        x: bx,
        y: by,
        w: bw,
        h: bh,
        hp: Number(b.hp) || 0,
        maxHp: Number(b.maxHp ?? b.hp) || 0,
        completed: b.completed !== false,
        seenTick: now,
      });
    }
  }
}

/**
 * True if `unit` is visible to `viewerFactionId` (respecting allied vision).
 * Always returns `true` when `state.settings?.fogOfWar` is off or LOS grid is uninitialized.
 * @param {object} state
 * @param {number|string} viewerFactionId
 * @param {object} unit
 * @returns {boolean}
 */
export function isUnitVisibleToFaction(state, viewerFactionId, unit) {
  if (!unit) return false;
  if (!state?.settings?.fogOfWar) return true;
  const viewerId = Number(viewerFactionId) | 0;
  const unitFactionId = Number(unit.factionId) | 0;
  if (viewerId > 0 && unitFactionId === viewerId) return true;
  const allies = getAlliedFactionIds(state, viewerId);
  if (allies.includes(unitFactionId)) return true;
  const los = state._civLos;
  if (!los || !los.grid) return true;
  const viewerMask = buildSharedLosMask(allies);
  if (viewerMask === 0) return false;
  const tx = Math.floor(Number(unit.x) || 0);
  const ty = Math.floor(Number(unit.y) || 0);
  return getTileVisibilityByMask(los, tx, ty, viewerMask) === LOS_VISIBLE;
}

/**
 * Guard for combat targeting under Fog of War.
 * Returns `false` only when FoW is active and `targetUnit` is hidden in shroud/unexplored tiles.
 * @param {object} state
 * @param {number|string} attackerFactionId
 * @param {object} targetUnit
 * @returns {boolean}
 */
export function canTargetUnitByLos(state, attackerFactionId, targetUnit) {
  return isUnitVisibleToFaction(state, attackerFactionId, targetUnit);
}

/**
 * Return last-seen enemy building ghost snapshots for `viewerFactionId` whose
 * footprint tiles are explored but not currently visible.
 * Returns `[]` when `state.settings?.fogOfWar` is off.
 * @param {object} state
 * @param {number|string} viewerFactionId
 * @returns {Array<object>}
 */
export function getGhostBuildingsForFaction(state, viewerFactionId) {
  if (!state?.settings?.fogOfWar) return [];
  const los = state._civLos;
  if (!los || !(los.ghostBuildings instanceof Map)) return [];
  const fid = Number(viewerFactionId) | 0;
  const ghostMap = los.ghostBuildings.get(fid);
  if (!ghostMap || ghostMap.size === 0) return [];
  const allies = getAlliedFactionIds(state, fid);
  const viewerMask = buildSharedLosMask(allies);
  if (viewerMask === 0) return [];
  const out = [];
  for (const snap of ghostMap.values()) {
    const { anyExplored, anyVisible } = footprintVisibility(los, snap.x, snap.y, snap.w, snap.h, viewerMask);
    if (anyExplored && !anyVisible) {
      out.push(snap);
    }
  }
  return out;
}

/**
 * Query visibility of tile `(tx, ty)` for a single faction (0=HIDDEN, 1=EXPLORED, 2=VISIBLE).
 * @param {object} los
 * @param {number} tx
 * @param {number} ty
 * @param {number} factionId
 * @returns {number}
 */
export function getTileVisibility(los, tx, ty, factionId) {
  if (!los || !los.grid) return LOS_VISIBLE;
  const x = tx | 0;
  const y = ty | 0;
  if (x < 0 || y < 0 || x >= los.width || y >= los.height) return LOS_HIDDEN;
  const slot = factionToLosSlot(factionId);
  if (slot < 0) return LOS_HIDDEN;
  return (los.grid[y * los.width + x] >>> (slot * 2)) & LOS_MASK;
}

/**
 * Query maximum visibility of tile `(tx, ty)` across all factions in a `viewerMask`
 * (from `calcFactionLosMask` or `buildSharedLosMask`).
 */
export function getTileVisibilityByMask(los, tx, ty, viewerMask) {
  if (!los || !los.grid) return LOS_VISIBLE;
  const x = tx | 0;
  const y = ty | 0;
  if (x < 0 || y < 0 || x >= los.width || y >= los.height) return LOS_HIDDEN;
  const masked = (los.grid[y * los.width + x] & viewerMask) >>> 0;
  if (masked === 0) return LOS_HIDDEN;
  if (masked & HI_PAIR_MASK) return LOS_VISIBLE;
  return LOS_EXPLORED;
}

/**
 * Pack a single viewer (or allied `viewerMask`) LOS state into a flat `Uint8Array(W * H)`
 * suitable for WebGPU `r8unorm` upload:
 *   0   = hidden/unexplored
 *   140 = explored/fogged (~55% brightness)
 *   255 = visible (100% brightness)
 * Reuses `outBytes` when length matches to guarantee zero per-frame allocations.
 *
 * @param {object} los
 * @param {number} viewerMask bitwise OR mask from `calcFactionLosMask` / `buildSharedLosMask`
 * @param {Uint8Array} [outBytes]
 * @returns {Uint8Array}
 */
export function buildLosTextureBytes(los, viewerMask, outBytes) {
  const w = los?.width | 0;
  const h = los?.height | 0;
  const total = w * h;
  const out = outBytes instanceof Uint8Array && outBytes.length === total
    ? outBytes
    : new Uint8Array(total);
  if (!los?.grid || total === 0) {
    out.fill(255);
    return out;
  }
  const mask = viewerMask >>> 0;
  if (mask === 0) {
    out.fill(0);
    return out;
  }
  const grid = los.grid;
  const hiMask = (mask & HI_PAIR_MASK) >>> 0;
  for (let i = 0; i < total; i++) {
    const m = (grid[i] & mask) >>> 0;
    out[i] = m === 0 ? 0 : (m & hiMask) !== 0 ? 255 : 140;
  }
  return out;
}

/**
 * Return list of dirty `[x0, y0, width, height]` tile rectangles for partial GPU uploads.
 * @param {object} los
 * @returns {Array<[number, number, number, number]>}
 */
export function getLosDirtyRects(los) {
  const rects = [];
  if (!los || !los.dirtyRegions || los.dirtyCount === 0) return rects;
  const rxCount = los.regionsX;
  const ryCount = los.regionsY;
  for (let ry = 0; ry < ryCount; ry++) {
    const row = ry * rxCount;
    for (let rx = 0; rx < rxCount; rx++) {
      if (!los.dirtyRegions[row + rx]) continue;
      const x0 = rx * LOS_REGION_SIZE;
      const y0 = ry * LOS_REGION_SIZE;
      const rw = Math.min(LOS_REGION_SIZE, los.width - x0);
      const rh = Math.min(LOS_REGION_SIZE, los.height - y0);
      rects.push([x0, y0, rw, rh]);
    }
  }
  return rects;
}
