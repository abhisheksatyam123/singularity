/**
 * Campaign lasting mineral extraction (`quarry_camp`) and slow forest regrowth.
 *
 * Pure simulation module: zero DOM, zero renderer imports, strictly deterministic.
 * Rules:
 *  - Surface stone/iron/gold nodes stay faster (0.4/tick base) and finite.
 *  - Any completed `quarry_camp` provides slow, endless `stone` mining right at the camp.
 *  - It also provides slow, endless `iron` and `gold` when placed near a matching deposit
 *    (preferring `wildernessMap` `tile.deposit`) OR once the faction unlocks the enabling
 *    technology (`iron_smelting` for iron, `coinage_markets` for gold, `oil_refining` for oil: without it
 *    the two starting oil wells run dry and the last ages cannot be finished).
 *  - Harvested forest groves (NOT `stage === -1` cleared overrides) slowly regrow away
 *    from buildings, roads, and farmland.
 */

import { CIV_BUILDING_BY_ID } from '../../../config/civ/civUnits.js';
import { hasRenewableResources } from '../../progression/campaignMatch.js';
import { allocCivId, getCivFaction } from '../units/civUnits.js';
import { parseTreeKey, syncHarvestedTree, getTreeGrove } from './civTrees.js';
import { hypot } from '../../core/detMath.js';

export const QUARRY_SYNC_INTERVAL_TICKS = 48;
export const QUARRY_NODE_AMOUNT = 999;
export const QUARRY_DEFAULT_RADIUS = 6;
export const QUARRY_DEFAULT_RATES = Object.freeze({
  stone: 0.16,
  iron: 0.09,
  gold: 0.08,
  oil: 0.06,
});
export const QUARRY_TECH_UNLOCKS = Object.freeze({
  iron: 'iron_smelting',
  gold: 'coinage_markets',
  oil: 'oil_refining',
});

export const TREE_REGROW_INTERVAL_TICKS = 480; // 5 game days
export const TREE_REGROW_AMOUNT = 18;
// Skip regrowth for 5 game days after the last chop/collect tick so active felling & hauls never regrow mid-tree.
export const TREE_REGROW_REST_TICKS = 480;
export const TREE_REGROW_BUILDING_BUFFER = 2;

const BASE_GATHER_RATE = 0.4;
const QUARRY_OFFSETS = Object.freeze({
  stone: Object.freeze({ dx: 0, dy: 0.25 }),
  iron: Object.freeze({ dx: -0.65, dy: 0.25 }),
  gold: Object.freeze({ dx: 0.65, dy: 0.25 }),
  oil: Object.freeze({ dx: 0, dy: 0.7 }),
});

/** Check whether a map tile is dry and free of buildings/roads/farmland for forest regrowth. */
function isTileClearForRegrowth(state, tx, ty, buildings) {
  const map = state?.map;
  if (!map || !map.tiles || tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false;
  const tile = map.tiles[ty * map.width + tx];
  if (!tile) return false;
  if (
    tile.terrain === 'water' || tile.terrain === 'deep_water' || tile.terrain === 'river' || tile.terrain === 'canal' ||
    tile.rail || tile.road || tile.building || tile.farmland || tile.industry || tile.industryId != null ||
    tile.house || tile.station || tile.depot || tile.townId != null
  ) {
    return false;
  }
  const pad = TREE_REGROW_BUILDING_BUFFER;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || (Number(b.hp) || 0) <= 0) continue;
    const bx = Math.floor(Number(b.x) || 0);
    const by = Math.floor(Number(b.y) || 0);
    const bw = Math.max(1, Number(b.w) || 2);
    const bh = Math.max(1, Number(b.h) || 2);
    if (tx >= bx - pad && tx < bx + bw + pad && ty >= by - pad && ty < by + bh + pad) {
      return false;
    }
  }
  return true;
}

/**
 * Find the nearest mineral deposit tile placed by `wildernessMap` (`tile.deposit.type === type`),
 * falling back to finite `state.civResources` nodes of that type if no map deposit is in range.
 */
export function findNearestMineralDeposit(state, x, y, type, maxDist = 48) {
  const map = state?.map;
  let best = null;
  let bestScore = Infinity;

  if (map && Array.isArray(map.tiles)) {
    const w = map.width;
    const h = map.height;
    const x0 = Math.max(0, Math.floor(x - maxDist));
    const x1 = Math.min(w - 1, Math.ceil(x + maxDist));
    const y0 = Math.max(0, Math.floor(y - maxDist));
    const y1 = Math.min(h - 1, Math.ceil(y + maxDist));
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const dep = map.tiles[ty * w + tx]?.deposit;
        if (!dep || dep.type !== type) continue;
        const dist = hypot(tx + 0.5 - x, ty + 0.5 - y);
        if (dist > maxDist) continue;
        const richness = Number(dep.richness) || 50;
        const score = dist - richness * 0.03;
        if (score < bestScore) {
          bestScore = score;
          best = { x: tx, y: ty, kind: 'tile_deposit', richness, dist };
        }
      }
    }
  }

  if (best) return best;

  const list = Array.isArray(state?.civResources) ? state.civResources : [];
  let bestDist = maxDist;
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (!r || r.type !== type || r.kind || !(r.amount > 0)) continue;
    const dist = hypot(r.x - x, r.y - y);
    if (dist <= bestDist) {
      bestDist = dist;
      best = { x: Math.floor(r.x), y: Math.floor(r.y), kind: 'surface_node', dist };
    }
  }
  return best;
}

/** True when a `quarry_camp` building sits within `radius` tiles of a matching mineral deposit. */
export function isQuarryNearDeposit(state, building, type, radius = QUARRY_DEFAULT_RADIUS) {
  const cx = (Number(building.x) || 0) + (Number(building.w) || 2) * 0.5;
  const cy = (Number(building.y) || 0) + (Number(building.h) || 2) * 0.5;
  const map = state?.map;
  if (map && Array.isArray(map.tiles)) {
    const w = map.width;
    const h = map.height;
    const x0 = Math.max(0, Math.floor(cx - radius));
    const x1 = Math.min(w - 1, Math.ceil(cx + radius));
    const y0 = Math.max(0, Math.floor(cy - radius));
    const y1 = Math.min(h - 1, Math.ceil(cy + radius));
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (map.tiles[ty * w + tx]?.deposit?.type === type) {
          if (hypot(tx + 0.5 - cx, ty + 0.5 - cy) <= radius) return true;
        }
      }
    }
  }
  const list = Array.isArray(state?.civResources) ? state.civResources : [];
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (!r || r.type !== type || r.kind) continue;
    if (hypot(r.x - cx, r.y - cy) <= radius) return true;
  }
  return false;
}

/** A loose deposit of `type` still lies within a villager's reach of `building`. */
function hasSurfaceNode(state, building, type) {
  return (state.civResources || []).some((r) => r && r.type === type && !r.kind && r.amount > 0
    && hypot(r.x - building.x, r.y - building.y) <= 48);
}

/** Return which mineral resources (`stone`, `iron`, `gold`, `oil`) a completed `quarry_camp` can endlessly extract. */
export function getQuarryMinerals(state, building) {
  if (!building || building.typeId !== 'quarry_camp' || !building.completed || !(building.hp > 0)) return [];
  const def = CIV_BUILDING_BY_ID.quarry_camp;
  const radius = Number(def?.miningDepositRadius) || QUARRY_DEFAULT_RADIUS;
  const faction = getCivFaction(state, building.factionId);
  const known = Array.isArray(faction?.unlockedTechs) ? faction.unlockedTechs : [];
  const out = ['stone'];
  for (const type of ['iron', 'gold', 'oil']) {
    if (known.includes(QUARRY_TECH_UNLOCKS[type]) || isQuarryNearDeposit(state, building, type, radius)
      // With technology locks a country that has none of it left still gets a trickle, so the technology that
      // opens the endless source can always be paid for.
      || (state.history10k?.techLocks && !hasSurfaceNode(state, building, type))) {
      out.push(type);
    }
  }
  return out;
}

/** Gather-rate multiplier for a `kind: 'quarry'` resource node relative to surface mining (0.4/tick). */
export function getQuarryRateMult(res) {
  if (!res || res.kind !== 'quarry') return 1;
  const rates = CIV_BUILDING_BY_ID.quarry_camp?.miningRates || QUARRY_DEFAULT_RATES;
  const rate = Number(rates[res.type]) || 0.12;
  return rate / BASE_GATHER_RATE;
}

/** Ensure every completed `quarry_camp` has linked endless `civResources` nodes for its unlocked minerals. */
export function ensureQuarryResources(state) {
  if (!state || !Array.isArray(state.civBuildings)) return;
  if (!Array.isArray(state.civResources)) state.civResources = [];

  const existing = new Map();
  const validBuildingIds = new Set();
  for (let i = 0; i < state.civBuildings.length; i++) {
    const b = state.civBuildings[i];
    if (b && b.typeId === 'quarry_camp' && b.completed && b.hp > 0) {
      validBuildingIds.add(b.id);
    }
  }
  for (let i = state.civResources.length - 1; i >= 0; i--) {
    const r = state.civResources[i];
    if (!r || r.kind !== 'quarry') continue;
    if (!validBuildingIds.has(r.buildingId)) {
      state.civResources.splice(i, 1);
      continue;
    }
    existing.set(r.buildingId + ':' + r.type, r);
  }

  for (let i = 0; i < state.civBuildings.length; i++) {
    const b = state.civBuildings[i];
    if (!b || b.typeId !== 'quarry_camp' || !b.completed || !(b.hp > 0)) continue;
    const minerals = getQuarryMinerals(state, b);
    const w = Number(b.w) || 2;
    const h = Number(b.h) || 2;
    const baseX = (Number(b.x) || 0) + w * 0.5;
    const baseY = (Number(b.y) || 0) + h + 0.15;
    for (const type of minerals) {
      const key = b.id + ':' + type;
      const prev = existing.get(key);
      if (prev) {
        prev.amount = QUARRY_NODE_AMOUNT;
        prev.maxAmount = QUARRY_NODE_AMOUNT;
        prev.infinite = true;
        continue;
      }
      const off = QUARRY_OFFSETS[type] || { dx: 0, dy: 0.25 };
      const node = {
        id: allocCivId(state),
        type,
        kind: 'quarry',
        infinite: true,
        buildingId: b.id,
        factionId: b.factionId,
        x: baseX + off.dx,
        y: baseY + off.dy,
        amount: QUARRY_NODE_AMOUNT,
        maxAmount: QUARRY_NODE_AMOUNT,
      };
      state.civResources.push(node);
      existing.set(key, node);
    }
  }
}

/** Find a completed `quarry_camp`'s endless node for `type` belonging to `factionId`. */
export function findQuarryResource(state, factionId, type) {
  const list = Array.isArray(state?.civResources) ? state.civResources : [];
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (r && r.kind === 'quarry' && r.factionId === factionId && r.type === type && r.amount > 0) {
      return r;
    }
  }
  return null;
}

/**
 * Slow forest regrowth for harvested groves (NOT `stage === -1` cleared overrides)
 * away from buildings, roads, and farmland. Uses `syncHarvestedTree` so `civTrees`
 * index caches and tile visuals stay in step.
 */
export function tickCivTreeRegrowth(state) {
  const store = state?.civTrees;
  if (!store || typeof store !== 'object') return;
  const buildings = Array.isArray(state.civBuildings) ? state.civBuildings : [];
  const resById = new Map();
  const resources = Array.isArray(state.civResources) ? state.civResources : [];
  for (let i = 0; i < resources.length; i++) {
    const r = resources[i];
    if (r && r.isTreeGrove) resById.set(r.id, r);
  }

  const tick = Number(state.tick) || 0;
  for (const key of Object.keys(store)) {
    const rec = store[key];
    if (!rec || rec.stage === -1) continue; // never regrow explicitly cleared land (farms, buildings)
    const maxAmount = Number(rec.maxAmount) || 0;
    const curAmount = Number(rec.amount) || 0;
    if (maxAmount <= 0 || curAmount >= maxAmount) continue;
    const existingRes = rec.materializedId != null ? resById.get(rec.materializedId) : null;
    const lastHarvest = Number(existingRes?.lastHarvestTick ?? rec.lastHarvestTick) || 0;
    if (lastHarvest > 0 && tick - lastHarvest < TREE_REGROW_REST_TICKS) continue;
    const parsed = parseTreeKey(key);
    if (!parsed) continue;
    if (!isTileClearForRegrowth(state, parsed.tx, parsed.ty, buildings)) continue;

    const nextAmount = Math.min(maxAmount, curAmount + TREE_REGROW_AMOUNT);
    // A felled tree that grows back stands again: drop the "no trunks left" cutting state.
    if (rec.cut && !(rec.cut.remaining > 0)) {
      rec.cut = null;
      if (existingRes) existingRes.cut = null;
    }
    if (existingRes) {
      existingRes.amount = nextAmount;
      syncHarvestedTree(state, existingRes);
    } else {
      // Stump or unmaterialized thinned grove: regrow through syncHarvestedTree via a lightweight descriptor.
      const grove = getTreeGrove(state, parsed.tx, parsed.ty); // species and seed give the trunk count
      const dummy = {
        species: grove?.species,
        seed: grove?.seed,
        id: rec.materializedId ?? allocCivId(state),
        isTreeGrove: true,
        treeTileX: parsed.tx,
        treeTileY: parsed.ty,
        type: 'wood',
        x: parsed.tx + 0.5,
        y: parsed.ty + 0.5,
        amount: nextAmount,
        maxAmount,
        baseTrees: rec.baseTrees || 3,
      };
      syncHarvestedTree(state, dummy);
    }
  }
}

/** Combined campaign tick for endless `quarry_camp` nodes and slow forest regrowth. */
export function tickCivMiningAndTrees(state) {
  if (!state || !hasRenewableResources(state)) return;
  const tick = Number(state.tick) || 0;
  if (tick === 1 || (tick > 0 && tick % QUARRY_SYNC_INTERVAL_TICKS === 0)) {
    ensureQuarryResources(state);
  }
  if (tick > 0 && tick % TREE_REGROW_INTERVAL_TICKS === 0) {
    tickCivTreeRegrowth(state);
  }
}
