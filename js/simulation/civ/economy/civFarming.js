/**
 * Campaign farmland resource bridge and slow food regrowth.
 *
 * Pure simulation module: zero DOM, zero renderer imports, strictly deterministic.
 * Reuses the existing `tile.farmland` system in `js/simulation/world/wildernessMap.js`:
 *  - Every `tile.farmland` tile maps to one linked `civResources` food node (`kind: 'farm'`).
 *  - Villagers walk to the tile, farm (`action = 'farm'`), carry food to storage,
 *    and deposit under the normal storage caps.
 *  - Oxen (`livestockFarmMult`), `irrigation_canals`, and `crop_rotation` boost output.
 *  - Non-farming societies still survive via slow berry bush regrowth and wild deer replenishment.
 */

import { hashSeed, makeRng } from '../../core/rng.js';
import { hasRenewableResources } from '../../progression/campaignMatch.js';
import { convertClearedToFarm } from '../../world/wildernessMap.js';
import { allocCivId, getCivFaction } from '../units/civUnits.js';
import { CIV_GAME_MAX } from '../../../config/civ/wildlife.js';
import { livestockFarmMult } from './civLivestock.js';
import { hypot } from '../../core/detMath.js';

export const FARM_CROP_MAX = 60;
export const FARM_INITIAL_CROP = 36;
export const FARM_REGROW_INTERVAL_TICKS = 96; // 1 game day
export const FARM_BASE_REGROW_PER_DAY = 12;

export const BERRY_REGROW_INTERVAL_TICKS = 96; // 1 game day
export const BERRY_BASE_REGROW_PER_DAY = 4;
export const BERRY_REGROW_REST_TICKS = 240;

export const DEER_REGROW_INTERVAL_TICKS = 960; // 10 game days
export const DEER_REGROW_MIN_COUNT = 10;
export const DEER_REGROW_TARGET = 12;

const WATER_TERRAINS = new Set(['water', 'deep_water', 'river', 'ocean', 'sea']);

/** Farm output multiplier from owned oxen and farming technologies. */
export function getFarmYieldMult(faction) {
  let mult = livestockFarmMult(faction);
  const known = Array.isArray(faction?.unlockedTechs) ? faction.unlockedTechs : [];
  if (known.includes('irrigation_canals')) mult *= 1.25;
  if (known.includes('crop_rotation')) mult *= 1.25;
  return mult;
}

/** Check whether a map tile is dry land (not water, not mountain). */
function isFarmableTerrain(tile) {
  if (!tile) return false;
  if (WATER_TERRAINS.has(tile.terrain) || tile.water || tile.isWater) return false;
  if (tile.terrain === 'mountain' || tile.terrain === 'rock') return false;
  return true;
}

function tileOccupiedByBuilding(state, tx, ty) {
  const list = state.civBuildings || [];
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (!b || (Number(b.hp) || 0) <= 0) continue;
    const bx = Math.floor(Number(b.x) || 0);
    const by = Math.floor(Number(b.y) || 0);
    const bw = Math.max(1, Number(b.w) || 2);
    const bh = Math.max(1, Number(b.h) || 2);
    if (tx >= bx && tx < bx + bw && ty >= by && ty < by + bh) return true;
  }
  return false;
}

function tileOccupiedByResource(state, tx, ty) {
  const list = state.civResources || [];
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (!r) continue;
    if (Math.floor(r.x) === tx && Math.floor(r.y) === ty) return true;
  }
  return false;
}

/** Return (or lazily create) the `civResources` food node linked to `tile.farmland` at `(tx, ty)`. */
export function ensureFarmlandResource(state, tx, ty) {
  const map = state?.map;
  if (!map || !map.tiles || tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return null;
  const tile = map.tiles[ty * map.width + tx];
  const f = tile?.farmland;
  if (!f) return null;
  if (!Array.isArray(state.civResources)) state.civResources = [];

  for (let i = 0; i < state.civResources.length; i++) {
    const r = state.civResources[i];
    if (r && r.kind === 'farm' && r.tileX === tx && r.tileY === ty) {
      return r;
    }
  }

  const ownerId = Number.isFinite(f.factionId) ? f.factionId : 1;
  const node = {
    id: allocCivId(state),
    type: 'food',
    kind: 'farm',
    factionId: ownerId,
    tileX: tx,
    tileY: ty,
    x: tx + 0.5,
    y: ty + 0.5,
    amount: FARM_INITIAL_CROP,
    maxAmount: FARM_CROP_MAX,
  };
  state.civResources.push(node);
  return node;
}

/** Find a cleared land tile near `(cx, cy)` suitable for cultivating new farmland. */
export function findNearbyFarmSpot(state, factionId, cx, cy, maxRadius = 10) {
  const map = state?.map;
  if (!map || !map.tiles) return null;
  const w = map.width;
  const h = map.height;
  const ox = Math.round(cx);
  const oy = Math.round(cy);

  for (let r = 2; r <= maxRadius; r++) {
    let best = null;
    let bestScore = -Infinity;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const tx = ox + dx;
        const ty = oy + dy;
        if (tx < 2 || ty < 2 || tx >= w - 2 || ty >= h - 2) continue;
        const tile = map.tiles[ty * w + tx];
        if (!isFarmableTerrain(tile)) continue;
        if (tile.terrain === 'forest' || tile.wilderness || (tile.trees | 0) > 0) continue;
        if (tile.farmland || tile.road || tile.building) continue;
        if (tileOccupiedByBuilding(state, tx, ty)) continue;
        if (tileOccupiedByResource(state, tx, ty)) continue;
        const fert = Number.isFinite(tile.fertility) ? tile.fertility : 70;
        const score = fert - hypot(dx, dy) * 2;
        if (score > bestScore) {
          bestScore = score;
          best = { x: tx, y: ty };
        }
      }
    }
    if (best) return best;
  }
  return null;
}

/**
 * Convert a cleared tile into cultivated farmland for `factionId` using `wildernessMap.convertClearedToFarm`
 * and link its villager-harvestable `civResources` food node.
 */
export function cultivateFarmland(state, factionId, tx, ty) {
  const res = convertClearedToFarm(state, tx, ty, factionId);
  if (!res.ok) return res;
  const node = ensureFarmlandResource(state, tx, ty);
  return { ok: true, farmland: res.farmland, resource: node };
}

/** Find a cleared land tile near `(cx, cy)` and convert it into farmland for `factionId`. */
export function establishFarmNear(state, factionId, cx, cy, maxRadius = 10) {
  const spot = findNearbyFarmSpot(state, factionId, cx, cy, maxRadius);
  if (!spot) return { ok: false, reason: 'no_cleared_land' };
  return cultivateFarmland(state, factionId, spot.x, spot.y);
}

/** Count `tile.farmland` plots belonging to `factionId`. */
export function countFactionFarms(state, factionId) {
  const map = state?.map;
  if (!map || !map.tiles) return 0;
  let n = 0;
  for (let i = 0; i < map.tiles.length; i++) {
    const f = map.tiles[i]?.farmland;
    if (!f) continue;
    const ownerId = Number.isFinite(f.factionId) ? f.factionId : 1;
    if (ownerId === factionId) n++;
  }
  return n;
}

/**
 * Per-tick campaign maintenance for farmland crop regrowth, slow berry regrowth,
 * and slow wild deer replenishment. Zero RNG for farms & berries; seeded RNG for deer respawn.
 */
export function tickCivFarmingAndRegrowth(state) {
  if (!state || !hasRenewableResources(state)) return;
  const tick = Number(state.tick) || 0;
  const map = state.map;

  // 1. Ensure every existing `tile.farmland` has a linked food resource node and regrow crops daily.
  if (map && Array.isArray(map.tiles) && tick > 0 && tick % FARM_REGROW_INTERVAL_TICKS === 0) {
    const w = map.width;
    const farmNodesByKey = new Map();
    const resources = Array.isArray(state.civResources) ? state.civResources : [];
    for (let i = 0; i < resources.length; i++) {
      const r = resources[i];
      if (r && r.kind === 'farm') farmNodesByKey.set(r.tileX + ',' + r.tileY, r);
    }
    for (let i = 0; i < map.tiles.length; i++) {
      const f = map.tiles[i]?.farmland;
      if (!f) continue;
      const tx = i % w;
      const ty = Math.floor(i / w);
      const node = farmNodesByKey.get(tx + ',' + ty) || ensureFarmlandResource(state, tx, ty);
      if (!node) continue;
      const ownerId = Number.isFinite(f.factionId) ? f.factionId : 1;
      const faction = getCivFaction(state, ownerId);
      const fert = Number.isFinite(f.fertility) ? f.fertility : 70;
      const gain = Math.max(1, Math.round(FARM_BASE_REGROW_PER_DAY * (fert / 70) * getFarmYieldMult(faction)));
      const maxAmt = Number(node.maxAmount) || FARM_CROP_MAX;
      node.amount = Math.min(maxAmt, (Number(node.amount) || 0) + gain);
    }
  }

  // 2. Slow regrowth for natural berry bushes so non-farming societies survive at lower pop.
  if (tick > 0 && tick % BERRY_REGROW_INTERVAL_TICKS === 0 && Array.isArray(state.civResources)) {
    for (let i = 0; i < state.civResources.length; i++) {
      const r = state.civResources[i];
      if (!r || r.type !== 'food' || r.kind) continue;
      const maxAmt = Number(r.maxAmount) || 0;
      if (maxAmt <= 0 || r.amount >= maxAmt) continue;
      const lastHarvest = Number(r.lastHarvestTick) || 0;
      if (lastHarvest > 0 && tick - lastHarvest < BERRY_REGROW_REST_TICKS) continue;
      r.amount = Math.min(maxAmt, r.amount + BERRY_BASE_REGROW_PER_DAY);
    }
  }

  // 3. Slow wild deer replenishment when herd drops low. Local matches have no wildlife.
  if (!state.civLan && tick > 0 && tick % DEER_REGROW_INTERVAL_TICKS === 0 && Array.isArray(state.civGame) && map && map.tiles) {
    let aliveDeer = 0;
    let maxId = 0;
    for (let i = 0; i < state.civGame.length; i++) {
      const a = state.civGame[i];
      if (!a) continue;
      if (a.id > maxId) maxId = a.id;
      if (a.species === 'deer' && a.state !== 'dead' && a.hp > 0) aliveDeer++;
    }
    if (aliveDeer < DEER_REGROW_MIN_COUNT) {
      const toSpawn = Math.min(2, DEER_REGROW_TARGET - aliveDeer);
      const capitals = (state.civBuildings || []).filter((b) => b && b.typeId === 'civic_center' && b.hp > 0);
      const rng = makeRng(hashSeed(String(state.seed ?? 0) + ':deer_regrow:' + tick));
      for (let s = 0; s < toSpawn && state.civGame.length < CIV_GAME_MAX; s++) {
        for (let attempt = 0; attempt < 24; attempt++) {
          const tx = 4 + Math.floor(rng.next() * Math.max(1, map.width - 8));
          const ty = 4 + Math.floor(rng.next() * Math.max(1, map.height - 8));
          const tile = map.tiles[ty * map.width + tx];
          if (!isFarmableTerrain(tile) || tile.terrain === 'forest') continue;
          const tooClose = capitals.some((b) => hypot(b.x + 1.5 - tx, b.y + 1.5 - ty) < 12);
          if (tooClose) continue;
          state.civGame.push({
            id: allocCivId(state),
            species: 'deer',
            herdId: 0,
            x: tx + 0.5,
            y: ty + 0.5,
            vx: 0,
            vy: 0,
            hp: 30,
            maxHp: 30,
            state: 'graze',
            stateTimer: 120,
            dir: rng.int(0, 7),
          });
          break;
        }
      }
    }
  }
}
