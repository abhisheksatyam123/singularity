/**
 * 0 A.D.-inspired foundation, gate-mode, and loot/treasure helpers.
 *
 * Pure simulation module: zero DOM, zero clock, zero Math.random, zero circular imports
 * (does not import `civ/units/civUnits.js`).
 */
import { CIV_BUILDING_BY_ID } from '../../../config/civ/civUnits.js';
import { isGateOpening, isGatePassage } from '../../../config/civ/palisade.js';
import { invalidateCivPathCache } from '../units/civPathfinder.js';
import { pow } from '../../core/detMath.js';

export const DEFAULT_BUILD_TIME_MODIFIER = 0.7;
export const GATE_MODES = Object.freeze(['auto', 'open', 'locked']);
const GATE_MODE_SET = new Set(GATE_MODES);
const TOWN_GATE_IDS = new Set(['wall_gate', 'gatehouse']);

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function findFaction(state, factionId) {
  const list = state?.civFactions;
  if (!Array.isArray(list)) return null;
  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    if (f && f.id === factionId) return f;
  }
  return null;
}

function recomputePopCap(state, factionId) {
  const faction = findFaction(state, factionId);
  if (!faction) return;
  const buildings = state?.civBuildings;
  let cap = 0;
  if (Array.isArray(buildings)) {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.factionId !== factionId || !b.completed || (Number(b.hp) || 0) <= 0) continue;
      const def = CIV_BUILDING_BY_ID[b.typeId];
      const bonus = Number(b.maxResidents ?? def?.maxResidents ?? def?.housing ?? def?.popCap ?? def?.popBonus) || 0;
      if (bonus > 0) cap += bonus;
    }
  }
  faction.popCap = Math.max(0, Math.floor(cap));
}

function creditResources(stockpile, resources) {
  if (!stockpile || typeof stockpile !== 'object' || !resources || typeof resources !== 'object') {
    return {};
  }
  const credited = {};
  const keys = Object.keys(resources);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const amt = Math.floor(Number(resources[k]) || 0);
    if (amt > 0) {
      stockpile[k] = (Number(stockpile[k]) || 0) + amt;
      credited[k] = amt;
    }
  }
  return credited;
}

/**
 * 0 A.D. `Foundation.js` diminishing-returns per-builder work multiplier.
 * For `n` builders working together, each contributes `n < 2 ? 1 : n^modifier / n`,
 * so combined output is `n^modifier` (e.g. 10 builders @ 0.7 -> ~5.01x total, ~0.501x each).
 *
 * Works cleanly for both building construction and repairing.
 *
 * @param {number} n Number of active builders/repairers
 * @param {number} [modifier=0.7] Exponent in `(0, 1]`
 * @returns {number}
 */
export function multiBuilderRate(n, modifier = DEFAULT_BUILD_TIME_MODIFIER) {
  const count = Number(n);
  if (!Number.isFinite(count) || count <= 0) return 0;
  if (count < 2) return 1;
  const exp = Number.isFinite(modifier) && modifier > 0 ? clamp(modifier, 0.1, 1) : DEFAULT_BUILD_TIME_MODIFIER;
  return pow(count, exp) / count;
}

/**
 * Combined total work multiplier for `n` builders (`n <= 0 ? 0 : n * multiBuilderRate(n)`).
 * @param {number} n
 * @param {number} [modifier=0.7]
 * @returns {number}
 */
export function combinedBuilderRate(n, modifier = DEFAULT_BUILD_TIME_MODIFIER) {
  const count = Number(n);
  if (!Number.isFinite(count) || count <= 0) return 0;
  return count * multiBuilderRate(count, modifier);
}

/**
 * Shallow-copy a positive finite resource cost map so mid-construction tech/aura changes
 * cannot skew cancellation refunds (mirrors 0 A.D. `Foundation.InitialiseConstruction`).
 *
 * @param {Record<string, number>|null|undefined} cost
 * @returns {Record<string, number>}
 */
export function snapshotBuildCost(cost) {
  const out = {};
  if (!cost || typeof cost !== 'object') return out;
  const keys = Object.keys(cost);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = Number(cost[k]);
    if (Number.isFinite(v) && v > 0) out[k] = v;
  }
  return out;
}

/**
 * Mark a newly placed foundation as uncommitted (does not block movement until a builder
 * arrives and calls `commitFoundation`) and snapshot its paid resource cost.
 *
 * @param {object} building
 * @param {Record<string, number>|null} [cost]
 * @returns {object|null}
 */
export function markFoundationUncommitted(building, cost = null) {
  if (!building || typeof building !== 'object') return null;
  building.committed = false;
  if (cost && typeof cost === 'object') {
    building.buildCost = snapshotBuildCost(cost);
  } else if (!building.buildCost) {
    const def = CIV_BUILDING_BY_ID[building.typeId];
    building.buildCost = snapshotBuildCost(def?.cost);
  }
  return building;
}

/**
 * Return true if a building is committed (legacy buildings without `committed` count as committed).
 * @param {object|null|undefined} building
 * @returns {boolean}
 */
export function isFoundationCommitted(building) {
  return !!building && building.committed !== false;
}

/**
 * Commit an uncommitted foundation once its footprint is clear of blocking units.
 *
 * @param {object} state
 * @param {object} building
 * @param {{ checkUnits?: boolean }} [opts]
 * @returns {{ ok: boolean, committed: boolean, reason?: string, blockingUnitIds?: any[] }}
 */
export function commitFoundation(state, building, opts = {}) {
  if (!building || typeof building !== 'object') {
    return { ok: false, committed: false, reason: 'missing_building' };
  }
  if ((Number(building.hp) || 0) <= 0) {
    return { ok: false, committed: false, reason: 'destroyed' };
  }
  if (building.committed !== false) {
    return { ok: true, committed: true };
  }

  if (opts.checkUnits && Array.isArray(state?.civUnits)) {
    const x0 = Number(building.x) || 0;
    const y0 = Number(building.y) || 0;
    const x1 = x0 + Math.max(1, Number(building.w) || 1);
    const y1 = y0 + Math.max(1, Number(building.h) || 1);
    const blockingUnitIds = [];
    for (let i = 0; i < state.civUnits.length; i++) {
      const u = state.civUnits[i];
      if (!u || u.action === 'dead' || (Number(u.hp) || 0) <= 0) continue;
      if (u.insideBuildingId != null || u.embarkedIn != null) continue;
      if (u.x >= x0 && u.x <= x1 && u.y >= y0 && u.y <= y1) {
        blockingUnitIds.push(u.id);
      }
    }
    if (blockingUnitIds.length > 0) {
      return { ok: false, committed: false, reason: 'blocked_by_units', blockingUnitIds };
    }
  }

  building.committed = true;
  if (state && typeof state === 'object') {
    state.civTerritoryDirty = true;
    invalidateCivPathCache(state);
  }
  return { ok: true, committed: true };
}

/**
 * Cancel an uncompleted building foundation, refunding 100% if uncommitted or
 * `(1 - progress)` of its snapshotted `buildCost` when construction is underway.
 * Clears builder orders targeting the cancelled site and marks territory/path caches dirty.
 *
 * @param {object} state
 * @param {number|string} buildingId
 * @param {{ maxProgressRefundCap?: number, factionId?: number|string|null }} [opts]
 * @returns {{ ok: boolean, reason?: string, refunded?: Record<string, number>, buildingId?: number|string, uncommitted?: boolean }}
 */
export function cancelCivBuilding(state, buildingId, opts = {}) {
  if (!state || typeof state !== 'object' || !Array.isArray(state.civBuildings)) {
    return { ok: false, reason: 'invalid_state' };
  }
  let idx = -1;
  let building = null;
  for (let i = 0; i < state.civBuildings.length; i++) {
    const b = state.civBuildings[i];
    if (b && b.id === buildingId) {
      idx = i;
      building = b;
      break;
    }
  }
  if (!building || idx < 0) {
    return { ok: false, reason: 'not_found' };
  }
  if (opts.factionId != null && building.factionId !== opts.factionId) {
    return { ok: false, reason: 'not_owner' };
  }
  if (building.cancelled) {
    return { ok: false, reason: 'already_cancelled' };
  }
  if (building.completed) {
    return { ok: false, reason: 'already_completed' };
  }
  if ((Number(building.hp) || 0) <= 0) {
    return { ok: false, reason: 'destroyed' };
  }

  // Never refund free/scenario-placed foundations (`paid === false`).
  // Only fall back to catalog cost when `building.paid !== false`.
  const baseCost = building.paid === false
    ? {}
    : (building.buildCost && typeof building.buildCost === 'object'
      ? building.buildCost
      : snapshotBuildCost(CIV_BUILDING_BY_ID[building.typeId]?.cost));

  const isUncommitted = building.committed === false;
  const maxFrac = Number.isFinite(opts.maxProgressRefundCap) ? clamp(opts.maxProgressRefundCap, 0, 1) : 0.9;
  const work = Math.max(1, Number(building.buildWork) || 60);
  const progress = clamp((Number(building.buildProgress) || 0) / work, 0, maxFrac);
  const refundFrac = isUncommitted ? 1 : (1 - progress);

  const refundMap = {};
  const keys = Object.keys(baseCost);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const amt = Math.floor((Number(baseCost[k]) || 0) * refundFrac);
    if (amt > 0) refundMap[k] = amt;
  }

  // Mark cancelled before crediting or splicing so stale refs / re-entry can never double-refund.
  building.cancelled = true;
  const faction = findFaction(state, building.factionId);
  const refunded = faction ? creditResources(faction.stockpile, refundMap) : {};

  // Release any builders currently heading to or working on this site.
  const units = state.civUnits;
  if (Array.isArray(units)) {
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.targetBuildingId !== buildingId) continue;
      u.targetBuildingId = null;
      if (u.action === 'build' || u.action === 'walk') {
        u.action = 'idle';
        u.targetX = null;
        u.targetY = null;
        u.gatherPath = null;
        u.waypoints = null;
      }
    }
  }

  state.civBuildings.splice(idx, 1);
  state.civTerritoryDirty = true;
  invalidateCivPathCache(state);
  recomputePopCap(state, building.factionId);

  return { ok: true, buildingId, refunded, uncommitted: isUncommitted };
}

/* -------------------------------------------------------------------------- */
/* 0 A.D. Gate Mode Helpers ('auto' | 'open' | 'locked')                      */
/* -------------------------------------------------------------------------- */

/** @param {object|null|undefined} b @returns {'auto'|'open'|'locked'} */
export function getGateMode(b) {
  const mode = b?.gateMode;
  return typeof mode === 'string' && GATE_MODE_SET.has(mode) ? mode : 'auto';
}

/**
 * Set a gate's operational mode ('auto' | 'open' | 'locked').
 * Mirrors 0 A.D. `Gate.js`: refuses closing a gate while units stand inside its opening.
 *
 * @param {object} b
 * @param {'auto'|'open'|'locked'} mode
 * @param {{ blockingUnits?: boolean }} [opts]
 * @returns {{ ok: boolean, mode?: string, reason?: string }}
 */
export function setGateMode(b, mode, opts = {}) {
  if (!b || typeof b !== 'object') return { ok: false, reason: 'invalid_gate' };
  if (!GATE_MODE_SET.has(mode)) return { ok: false, reason: 'invalid_mode' };
  if (mode !== 'open' && opts.blockingUnits) {
    return { ok: false, reason: 'blocked', mode: getGateMode(b) };
  }
  b.gateMode = mode;
  return { ok: true, mode };
}

/**
 * O(1) gate passage query respecting `gateMode` ('auto' | 'open' | 'locked').
 * - `'locked'`: blocks everyone (lets a player seal a breach during a siege).
 * - `'open'`: lets non-hostile units through (or everyone if `hostileFn` is omitted).
 * - `'auto'`: matches existing `isGatePassage` (owner passes) plus optional allied `hostileFn`.
 *
 * @param {object} b
 * @param {any} factionId
 * @param {number} [x]
 * @param {number} [y]
 * @param {((a: any, b: any) => boolean)|null} [hostileFn]
 * @returns {boolean}
 */
export function shouldAllowGatePassage(b, factionId, x = b?.x, y = b?.y, hostileFn = null) {
  if (!b || !b.completed || (Number(b.hp) || 0) <= 0) return false;
  const isTownGate = TOWN_GATE_IDS.has(b.typeId);
  const isPalisadeGate = b.typeId === 'palisade_gate';
  if (!isTownGate && !isPalisadeGate) return false;
  if (isPalisadeGate && !isGateOpening(b, x, y)) return false;

  const mode = getGateMode(b);
  if (mode === 'locked') return false;
  if (mode === 'open') {
    if (factionId == null) return false;
    if (b.factionId === factionId) return true;
    return typeof hostileFn === 'function' ? !hostileFn(b.factionId, factionId) : true;
  }
  if (isGatePassage(b, factionId, x, y)) return true;
  if (factionId != null && typeof hostileFn === 'function' && !hostileFn(b.factionId, factionId)) {
    return true;
  }
  return false;
}

/**
 * Command-level helper to switch a gate building's mode (`'auto' | 'open' | 'locked'`)
 * by id and immediately invalidate the pathfinder cache on success.
 *
 * @param {object} state
 * @param {number|string} buildingId
 * @param {'auto'|'open'|'locked'} mode
 * @param {{ factionId?: number|string|null, blockingUnits?: boolean }} [opts]
 * @returns {{ ok: boolean, buildingId?: any, mode?: string, reason?: string }}
 */
export function setBuildingGateMode(state, buildingId, mode, opts = {}) {
  if (!state || typeof state !== 'object' || !Array.isArray(state.civBuildings)) {
    return { ok: false, reason: 'invalid_state' };
  }
  let building = null;
  for (let i = 0; i < state.civBuildings.length; i++) {
    const b = state.civBuildings[i];
    if (b && b.id === buildingId) {
      building = b;
      break;
    }
  }
  if (!building) return { ok: false, reason: 'not_found' };
  if (opts.factionId != null && building.factionId !== opts.factionId) {
    return { ok: false, reason: 'not_owner' };
  }
  if (building.typeId !== 'palisade_gate' && !TOWN_GATE_IDS.has(building.typeId)) {
    return { ok: false, reason: 'not_a_gate' };
  }
  const res = setGateMode(building, mode, opts);
  if (!res.ok) return res;
  invalidateCivPathCache(state);
  return { ok: true, buildingId, mode: res.mode };
}

/** Alias kept for compatibility with callers looking for `isGatePassableForUnit`. */
export const isGatePassableForUnit = shouldAllowGatePassage;

/* -------------------------------------------------------------------------- */
/* 0 A.D. Treasure / Loot Pickup Helpers                                      */
/* -------------------------------------------------------------------------- */

/**
 * Spawn a one-shot discoverable treasure pickup on `state.civTreasures` (allocated lazily).
 *
 * @param {object} state
 * @param {{ x: number, y: number, resources: Record<string, number>, label?: string, collectRadius?: number, id?: number|string }} spec
 * @returns {object|null}
 */
export function spawnTreasure(state, spec) {
  if (!state || typeof state !== 'object' || !spec || typeof spec !== 'object') return null;
  if (!Array.isArray(state.civTreasures)) state.civTreasures = [];
  const nextId = spec.id != null
    ? spec.id
    : (Number.isInteger(state._nextCivId) ? state._nextCivId++ : state.civTreasures.length + 1);
  const treasure = {
    id: nextId,
    x: Number(spec.x) || 0,
    y: Number(spec.y) || 0,
    resources: snapshotBuildCost(spec.resources),
    label: typeof spec.label === 'string' ? spec.label : 'treasure',
    collectRadius: Number.isFinite(spec.collectRadius) && spec.collectRadius > 0 ? spec.collectRadius : 1.75,
    taken: false,
  };
  state.civTreasures.push(treasure);
  return treasure;
}

/**
 * Collect a specific treasure pickup for a unit, guarding against double-collection.
 * @param {object} state
 * @param {object} unit
 * @param {object} treasure
 * @returns {{ ok: boolean, reason?: string, awarded?: Record<string, number>, treasureId?: any }}
 */
export function collectTreasurePickup(state, unit, treasure) {
  if (!state || !unit || !treasure) return { ok: false, reason: 'invalid_args' };
  if (treasure.taken) return { ok: false, reason: 'already_taken' };
  if (unit.action === 'dead' || (Number(unit.hp) || 0) <= 0) return { ok: false, reason: 'unit_dead' };
  const radius = Number.isFinite(treasure.collectRadius) && treasure.collectRadius > 0 ? treasure.collectRadius : 1.75;
  const dx = (Number(unit.x) || 0) - (Number(treasure.x) || 0);
  const dy = (Number(unit.y) || 0) - (Number(treasure.y) || 0);
  if (dx * dx + dy * dy > radius * radius) return { ok: false, reason: 'out_of_range' };

  const faction = findFaction(state, unit.factionId);
  if (!faction) return { ok: false, reason: 'unknown_faction' };

  treasure.taken = true;
  const awarded = creditResources(faction.stockpile, treasure.resources);
  return { ok: true, treasureId: treasure.id, awarded };
}

/**
 * Collect all uncollected treasures within `overrideRadius` (or each treasure's own `collectRadius`).
 * Early-exits with zero allocations when `state.civTreasures` is missing or empty.
 *
 * @param {object} state
 * @param {object} unit
 * @param {number|null} [overrideRadius=null]
 * @returns {{ count: number, awarded: Record<string, number> }}
 */
export function collectNearbyLoot(state, unit, overrideRadius = null) {
  const list = state?.civTreasures;
  if (!Array.isArray(list) || list.length === 0 || !unit) {
    return { count: 0, awarded: {} };
  }
  const faction = findFaction(state, unit.factionId);
  if (!faction || unit.action === 'dead' || (Number(unit.hp) || 0) <= 0) {
    return { count: 0, awarded: {} };
  }
  let count = 0;
  const awarded = {};
  const ux = Number(unit.x) || 0;
  const uy = Number(unit.y) || 0;
  for (let i = 0; i < list.length; i++) {
    const tr = list[i];
    if (!tr || tr.taken) continue;
    const r = Number.isFinite(overrideRadius) && overrideRadius > 0
      ? overrideRadius
      : (Number.isFinite(tr.collectRadius) && tr.collectRadius > 0 ? tr.collectRadius : 1.75);
    const dx = ux - (Number(tr.x) || 0);
    const dy = uy - (Number(tr.y) || 0);
    if (dx * dx + dy * dy > r * r) continue;
    tr.taken = true;
    count++;
    const got = creditResources(faction.stockpile, tr.resources);
    const keys = Object.keys(got);
    for (let k = 0; k < keys.length; k++) {
      const key = keys[k];
      awarded[key] = (awarded[key] || 0) + got[key];
    }
  }
  return { count, awarded };
}

/**
 * Award a zero-state data-driven kill bounty (0 A.D. `Loot.js` pattern) to a faction stockpile.
 * @param {object} state
 * @param {any} killerFactionId
 * @param {Record<string, number>|null|undefined} loot
 * @returns {Record<string, number>}
 */
export function awardKillLoot(state, killerFactionId, loot) {
  if (!loot || typeof loot !== 'object') return {};
  const faction = findFaction(state, killerFactionId);
  if (!faction) return {};
  return creditResources(faction.stockpile, loot);
}
