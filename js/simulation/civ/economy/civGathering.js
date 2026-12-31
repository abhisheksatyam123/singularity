/**
 * Civ+RTS villager gathering, hauling, construction, and daytime auto-gather loop.
 * Pure deterministic simulation module (no DOM, no renderer or UI imports).
 */
import { depositResources, getStorageRoom } from './civStorage.js';
import { resolveEquippedUnitStats } from '../../../config/civ/civWeapons.js';
/**
 * Pure Civ+RTS villager gathering, hauling, construction, and daytime auto-gather simulation module.
 *
 * Zero DOM, zero renderer/UI imports, zero circular imports.
 */

import { CIV_UNIT_BY_ID, CIV_BUILDING_BY_ID } from '../../../config/civ/civUnits.js';
import { isPalisade } from '../../../config/civ/palisade.js';
import { getFactionTechModifiers } from '../../../config/civ/civRtsEras.js';
import {
  initCivState,
  allocCivId,
  getCivFaction,
  getCivBuilding,
  getFactionTechMultipliers,
  computeFactionPopStats,
  snapLandUnitToLand,
  slideAlongShore,
  getUnitDomain,
} from '../units/civUnits.js';
import { getDayHour, isNightHour } from '../../world/dayCycle.js';
import { getFactionWonderBonuses } from './civWonders.js';
import { findNearestTreeGrove, materializeTreeResource, workTree } from './civTrees.js';
import { invalidateCivPathCache, findCivUnitPath, blockedTileAhead } from '../units/civPathfinder.js';
import { rebuildBuildingIndex } from '../units/civBuildingIndex.js';
import { hasLineOfSight, isLandFootDry } from '../units/civSteering.js';
import { findConstructionJob, isGatedJobOpen, isPlayerVillager, nearestJobReach, canAdvanceCivBuilding, resumeEarlierJob } from './campaignBuilders.js';
import { commitFoundation, multiBuilderRate } from './civFoundations.js';
import { tickCivGame, getCivDeer, findNearestDeer, killCivDeer, noteAnimalStruck } from './civHerds.js';
import { campaignMatch } from '../../progression/campaignMatch.js';
import { getFactionTechGateMods } from '../progression/techGates.js';
import { getPassiveProfile } from '../combat/civSkillEffects.js';
import { livestockHaulBonus } from './civLivestock.js';
import { LIVESTOCK, livestockKindForSpecies } from '../../../config/civ/livestock.js';
import { getFarmYieldMult, tickCivFarmingAndRegrowth } from './civFarming.js';
import { getQuarryRateMult, tickCivMiningAndTrees } from './civMining.js';
import { atan2, cos, hypot, sin } from '../../core/detMath.js';

const NON_GATHERING_CIVILIANS = new Set([
  'trade_cart',
  'bullock_cart',
  'merchant_truck',
  'iron_smith',
  'scholar',
]);

const MAX_FLOATING_EVENTS = 40;
const BUILD_RANGE = 2.0;
const PALISADE_REACH = 1.1;
const DROPOFF_RANGE = 2.2;
const WOOD_CHOP_RATE_MULT = 0.125; // 0.4/tick*0.125 = 0.05/tick -> 10 wood in ~200 ticks (~5s at 40 ticks/s)
const GATHER_RANGE = 0.95; // stand right next to the bush / tree (was 1.8: villagers idled ~2 tiles away)
const HUNT_RANGE = 1.8;
const AUTO_HUNT_RANGE = 18;
const AUTO_HUNT_FOOD_MAX = 200;
const IRON_SMITH_AURA_RADIUS = 6;
const IRON_SMITH_AURA_MULT = 1.25;

/**
 * Push a floating event into `state.civFloatingEvents`, capping length at 40.
 * @param {object} state
 * @param {object} event
 */
function pushFloatingEvent(state, event) {
  if (!Array.isArray(state.civFloatingEvents)) state.civFloatingEvents = [];
  state.civFloatingEvents.push({
    ttl: 60,
    tick: Number.isFinite(state.tick) ? state.tick : 0,
    ...event,
  });
  if (state.civFloatingEvents.length > MAX_FLOATING_EVENTS) {
    state.civFloatingEvents.splice(0, state.civFloatingEvents.length - MAX_FLOATING_EVENTS);
  }
}

/**
 * Compute the center coordinates of a building.
 * @param {object} b
 * @returns {{ cx: number, cy: number }}
 */
function buildingCenter(b) {
  const w = Number.isFinite(b.w) ? b.w : 1;
  const h = Number.isFinite(b.h) ? b.h : 1;
  return { cx: b.x + w * 0.5, cy: b.y + h * 0.5 };
}

/**
 * Advance a unit one simulation step toward `(tx, ty)` without leaving `targetX`/`targetY`
 * set (avoiding double-stepping when `tickCivUnits` also runs in the same tick).
 * @param {object} u
 * @param {number} tx
 * @param {number} ty
 * @param {number} speed
 * @param {string} action
 */
function stepUnitToward(state, u, tx, ty, speed, action, buildings = null) {
  const sea = u.role === 'naval' || u.isNaval || u.role === 'air_ai' || u.isAir;
  if (sea) {
    rawStepToward(u, tx, ty, speed, action);
    return;
  }
  const landOk = (x, y) => isLandFootDry(state, x, y);
  if (!landOk(tx, ty)) {
    tx = Math.floor(tx) + 0.25;
    ty = Math.floor(ty) + 0.25;
  }
  // Already stranded on water: walk out directly.
  if (!landOk(u.x, u.y)) {
    rawStepToward(u, tx, ty, speed, action);
    return;
  }
  let gx = tx;
  let gy = ty;
  const stepOk = (x, y) => {
    const d = hypot(x - u.x, y - u.y);
    if (d < 1e-6) return true;
    const k = Math.min(1, speed / d);
    return landOk(u.x + (x - u.x) * k, u.y + (y - u.y) * k);
  };
  if (!hasLineOfSight(state, u.x, u.y, tx, ty, 'land', buildings) || !stepOk(tx, ty)) {
    const key = Math.floor(tx) + ',' + Math.floor(ty);
    let gp = u.gatherPath;
    const ahead = gp && gp.key === key && gp.wps?.length
      ? blockedTileAhead(state, u, gp.wps[0].x, gp.wps[0].y, tx, ty, 'land', buildings)
      : -1;
    const replan = ahead >= 0 && ahead !== gp.replanTile;
    if (replan || !gp || gp.key !== key || !Array.isArray(gp.wps) || gp.wps.length === 0) {
      const wps = findCivUnitPath(state, u.x, u.y, tx, ty, { domain: 'land', factionId: u.factionId, maxNodes: 2500 });
      if (wps.deferred) {
        u.action = action;
        u.targetX = null;
        u.targetY = null;
        u.vx = 0;
        u.vy = 0;
        return;
      }
      if (!wps.length) {
        u.gatherPath = null;
        u.targetResourceId = u.targetDeerId = u.targetBuildingId = u.targetJobId = null;
        u.playerOrdered = false;
        rawStepToward(u, u.x, u.y, speed, 'idle');
        return;
      }
      gp = { key, wps: wps.slice() };
      if (replan) gp.replanTile = ahead;
      u.gatherPath = gp;
    }
    gx = gp.wps[0].x;
    gy = gp.wps[0].y;
    if (!stepOk(gx, gy)) {
      // The same shore-corner trap as in moveUnit (civUnits.js): the step clips water although the leg is open.
      const d = hypot(gx - u.x, gy - u.y);
      const k = Math.min(1, speed / d);
      if (state.history10k?.techLocks && slideAlongShore(state, u, (gx - u.x) * k, (gy - u.y) * k)) {
        u.action = action;
        u.targetX = u.targetY = null;
        return;
      }
      u.gatherPath = null;
      rawStepToward(u, u.x, u.y, speed, action);
      return;
    }
    if (hypot(gx - u.x, gy - u.y) <= speed && gp.wps.length > 1) gp.wps.shift();
  } else {
    u.gatherPath = null;
  }
  const px = u.x;
  const py = u.y;
  rawStepToward(u, gx, gy, speed, action);
  if (!landOk(u.x, u.y)) {
    u.x = px;
    u.y = py;
    u.vx = 0;
    u.vy = 0;
    u.gatherPath = null;
  }
}

function rawStepToward(u, tx, ty, speed, action) {
  const dx = tx - u.x;
  const dy = ty - u.y;
  const dist = hypot(dx, dy);
  u.action = action;
  u.targetX = null;
  u.targetY = null;

  if (dist <= speed || dist < 0.05) {
    u.x = tx;
    u.y = ty;
    u.vx = 0;
    u.vy = 0;
    return;
  }

  const nx = dx / dist;
  const ny = dy / dist;
  u.vx = nx * speed;
  u.vy = ny * speed;
  u.x += u.vx;
  u.y += u.vy;
  u.dir = ((Math.round(atan2(ny, nx) / (Math.PI / 4)) % 8) + 8) % 8;
}

/**
 * Find a resource node by its ID in `state.civResources`.
 * @param {object} state
 * @param {number|string} resourceId
 * @returns {object|null}
 */
const ECON_GRID_CELL = 16;

/**
 * Lazily attach a non-enumerable economy cache (`_resById`, coarse 16×16 resource grid,
 * per-tick dropoff lists, and reused faction modifier Maps) to `state`.
 */
function ensureEconCache(state) {
  let cache = state._civEconCache;
  if (!cache || typeof cache !== 'object') {
    cache = {
      resRef: null,
      resLen: -1,
      resTick: -1,
      resById: new Map(),
      resGrid: new Map(),
      resGridKeys: [],
      bldRef: null,
      bldLen: -1,
      dropoffTick: -1,
      dropoffsByFaction: new Map(),
      lumberCampsByFaction: new Map(),
      multCache: new Map(),
      techModCache: new Map(),
      wonderCache: new Map(),
      activeBuildersBySite: new Map(),
    };
    Object.defineProperty(state, '_civEconCache', {
      value: cache,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }
  if (!(cache.activeBuildersBySite instanceof Map)) {
    cache.activeBuildersBySite = new Map();
  }
  return cache;
}

function econCellKey(cx, cy) {
  return ((cx + 4096) << 13) | ((cy + 4096) & 0x1fff);
}

/** Rebuild resource ID map and 16×16 spatial cell grid only when list changes or tick rolls. */
function syncResourceIndex(state, cache) {
  const list = state?.civResources;
  if (!Array.isArray(list)) return null;
  const tick = Number(state?.tick) || 0;
  if (cache.resRef === list && cache.resLen === list.length && cache.resTick === tick) {
    return cache;
  }
  cache.resRef = list;
  cache.resLen = list.length;
  cache.resTick = tick;
  const byId = cache.resById;
  byId.clear();
  const grid = cache.resGrid;
  // Clear existing bucket arrays in-place to avoid allocating new arrays per tick.
  for (let i = 0; i < cache.resGridKeys.length; i++) {
    const arr = grid.get(cache.resGridKeys[i]);
    if (arr) arr.length = 0;
  }
  cache.resGridKeys.length = 0;

  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (!r) continue;
    if (r.id != null) byId.set(r.id, r);
    if (!(r.amount > 0)) continue;
    const key = econCellKey(Math.floor(r.x / ECON_GRID_CELL), Math.floor(r.y / ECON_GRID_CELL));
    let bucket = grid.get(key);
    if (!bucket) {
      bucket = [];
      grid.set(key, bucket);
    }
    if (bucket.length === 0) cache.resGridKeys.push(key);
    bucket.push(r);
  }
  return cache;
}

/** Rebuild per-faction completed dropoff and lumber-camp lists at most once per tick. */
function syncDropoffIndex(state, cache) {
  const buildings = state?.civBuildings;
  if (!Array.isArray(buildings)) return null;
  const tick = Number(state?.tick) || 0;
  if (cache.bldRef === buildings && cache.bldLen === buildings.length && cache.dropoffTick === tick) {
    return cache;
  }
  cache.bldRef = buildings;
  cache.bldLen = buildings.length;
  cache.dropoffTick = tick;
  for (const arr of cache.dropoffsByFaction.values()) arr.length = 0;
  for (const arr of cache.lumberCampsByFaction.values()) arr.length = 0;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || !b.completed || b.hp <= 0 || b.factionId == null) continue;
    const def = CIV_BUILDING_BY_ID[b.typeId];
    const dropoffs = def?.dropoffResources;
    if (Array.isArray(dropoffs) && dropoffs.length > 0) {
      let list = cache.dropoffsByFaction.get(b.factionId);
      if (!list) {
        list = [];
        cache.dropoffsByFaction.set(b.factionId, list);
      }
      const { cx, cy } = buildingCenter(b);
      list.push({ b, cx, cy, dropoffs, acceptsAll: dropoffs.includes('all'), acceptsWood: dropoffs.includes('all') || dropoffs.includes('wood') });
    }
    if (b.typeId === 'lumber_camp') {
      let lc = cache.lumberCampsByFaction.get(b.factionId);
      if (!lc) {
        lc = [];
        cache.lumberCampsByFaction.set(b.factionId, lc);
      }
      lc.push({ b, cx: b.x + (b.w || 2) * 0.5, cy: b.y + (b.h || 2) * 0.5 });
    }
  }
  return cache;
}

function getResourceById(state, resourceId) {
  const list = state?.civResources;
  if (!Array.isArray(list) || resourceId == null) return null;
  const cache = ensureEconCache(state);
  syncResourceIndex(state, cache);
  const hit = cache.resById.get(resourceId);
  if (hit && hit.id === resourceId) return hit;
  // Guard against direct test mutation of array contents within the same tick.
  for (let i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === resourceId) {
      cache.resById.set(resourceId, list[i]);
      return list[i];
    }
  }
  return null;
}

/**
 * Find the nearest completed building owned by `factionId` that accepts `resourceType`
 * (or `'all'`) in its building config `dropoffResources`.
 * @param {object} state
 * @param {string|number} factionId
 * @param {number} x
 * @param {number} y
 * @param {string} resourceType
 * @returns {object|null}
 */
export function findNearestDropoff(state, factionId, x, y, resourceType) {
  const buildings = state?.civBuildings;
  if (!Array.isArray(buildings)) return null;
  const cache = ensureEconCache(state);
  syncDropoffIndex(state, cache);
  const list = cache.dropoffsByFaction.get(factionId);
  if (!list || list.length === 0) return null;

  let best = null;
  let bestDistSq = Infinity;

  for (let i = 0; i < list.length; i++) {
    const entry = list[i];
    if (!entry.acceptsAll && (!resourceType || !entry.dropoffs.includes(resourceType))) {
      continue;
    }
    const dx = entry.cx - x;
    const dy = entry.cy - y;
    const distSq = dx * dx + dy * dy;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      best = entry.b;
    }
  }

  return best;
}

/**
 * Return true if `unit` is a friendly villager within 6 tiles of an alive
 * friendly `iron_smith` (dead, sleeping, or embarked smiths do not project the aura).
 * @param {object} state
 * @param {object} unit
 * @returns {boolean}
 */
function hasIronSmithMiningAura(state, unit) {
  const units = state?.civUnits;
  if (!Array.isArray(units) || !unit) return false;
  const rSq = IRON_SMITH_AURA_RADIUS * IRON_SMITH_AURA_RADIUS;
  for (let i = 0; i < units.length; i++) {
    const other = units[i];
    if (!other || other.typeId !== 'iron_smith') continue;
    if (other.factionId !== unit.factionId) continue;
    if (other.action === 'dead' || other.action === 'sleep' || other.action === 'riding') continue;
    if (other.insideBuildingId != null || other.embarkedIn != null) continue;
    if (other.hp !== undefined && other.hp <= 0) continue;
    const dx = other.x - unit.x;
    const dy = other.y - unit.y;
    if (dx * dx + dy * dy <= rSq) return true;
  }
  return false;
}

/**
 * Find the nearest non-depleted resource node (`amount > 0`) in `state.civResources`
 * within `maxDist` tiles, optionally filtered by `resourceType`.
 * Uses a 16×16 spatial cell index and deterministic `(score, id)` tie-breaking.
 * @param {object} state
 * @param {number} x
 * @param {number} y
 * @param {string|null} [resourceType=null]
 * @param {number} [maxDist=30]
 * @returns {object|null}
 */
export function findNearestResource(state, x, y, resourceType = null, maxDist = 30, factionId = null) {
  const resources = state?.civResources;
  if (!Array.isArray(resources)) return null;

  const limit = Number.isFinite(maxDist) ? maxDist : 30;
  const limitSq = limit * limit;
  const cache = ensureEconCache(state);
  syncResourceIndex(state, cache);
  const byHaul = resourceType === 'wood' && factionId != null && campaignMatch(state);
  let woodDropoffs = null;
  let lumberCamps = null;
  if (resourceType === 'wood' && factionId != null && Array.isArray(state?.civBuildings)) {
    syncDropoffIndex(state, cache);
    if (byHaul) {
      const allD = cache.dropoffsByFaction.get(factionId);
      if (allD && allD.length) {
        woodDropoffs = allD.filter((e) => e.acceptsWood);
      }
    }
    if (!woodDropoffs || woodDropoffs.length === 0) {
      lumberCamps = cache.lumberCampsByFaction.get(factionId) || null;
    }
  }
  const hasWoodDropoffs = Boolean(woodDropoffs && woodDropoffs.length > 0);
  const hasLumberCamps = Boolean(lumberCamps && lumberCamps.length > 0);

  const haulScore = (rx, ry, dist) => {
    let homeSq = Infinity;
    for (let d = 0; d < woodDropoffs.length; d++) {
      const e = woodDropoffs[d];
      const hx = e.cx - rx;
      const hy = e.cy - ry;
      const hSq = hx * hx + hy * hy;
      if (hSq < homeSq) homeSq = hSq;
    }
    return Math.sqrt(homeSq) + dist * 0.25;
  };

  let best = null;
  let bestScore = Infinity;

  const consider = (r) => {
    if (!r || !(r.amount > 0)) return;
    if (resourceType && r.type !== resourceType) return;
    if (factionId != null && r.factionId != null && r.factionId !== factionId) return;

    const dx = r.x - x;
    const dy = r.y - y;
    const distSq = dx * dx + dy * dy;
    if (distSq > limitSq) return;

    const dist = Math.sqrt(distSq);
    let score = hasWoodDropoffs ? haulScore(r.x, r.y, dist) : dist;
    // Prefer faster surface deposits over slow endless quarry nodes when both are nearby.
    if (r.kind === 'quarry') score += 10;
    // Prefer wood near a completed lumber camp to shorten haul distance.
    if (hasLumberCamps) {
      let minCampSq = Infinity;
      for (let c = 0; c < lumberCamps.length; c++) {
        const lc = lumberCamps[c];
        const cdx = lc.cx - r.x;
        const cdy = lc.cy - r.y;
        const cSq = cdx * cdx + cdy * cdy;
        if (cSq < minCampSq) minCampSq = cSq;
      }
      if (minCampSq <= 100) score -= 6;
    }

    if (
      score < bestScore - 1e-12 ||
      (Math.abs(score - bestScore) <= 1e-12 && best && (Number(r.id) || 0) < (Number(best.id) || 0))
    ) {
      bestScore = score;
      best = r;
    }
  };

  if (resources.length >= 32) {
    const cx0 = Math.floor((x - limit) / ECON_GRID_CELL);
    const cx1 = Math.floor((x + limit) / ECON_GRID_CELL);
    const cy0 = Math.floor((y - limit) / ECON_GRID_CELL);
    const cy1 = Math.floor((y + limit) / ECON_GRID_CELL);
    const grid = cache.resGrid;
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const bucket = grid.get(econCellKey(cx, cy));
        if (!bucket || bucket.length === 0) continue;
        for (let i = 0; i < bucket.length; i++) consider(bucket[i]);
      }
    }
  } else {
    for (let i = 0; i < resources.length; i++) consider(resources[i]);
  }

  if (hasWoodDropoffs) {
    let grove = null;
    for (let d = 0; d < woodDropoffs.length; d++) {
      const e = woodDropoffs[d];
      const g = findNearestTreeGrove(state, e.cx, e.cy, 24);
      if (!g) continue;
      const dist = hypot(g.tx - x, g.ty - y);
      const score = haulScore(g.tx, g.ty, dist);
      // A started tree wins unless untouched forest is clearly nearer.
      if (dist <= limit && score < bestScore - 1) {
        bestScore = score;
        grove = g;
      }
    }
    if (grove) return materializeTreeResource(state, grove.tx, grove.ty) || best;
  }

  if (!best && resourceType === 'wood') {
    // Search lumber camp neighbourhoods first, then fall back to a wide 48-tile forest search.
    const searchMax = Math.max(48, limit);
    let grove = null;
    if (hasLumberCamps) {
      for (let c = 0; c < lumberCamps.length && !grove; c++) {
        grove = findNearestTreeGrove(state, lumberCamps[c].cx, lumberCamps[c].cy, 16);
      }
    }
    if (!grove) grove = findNearestTreeGrove(state, x, y, searchMax);
    if (grove) return materializeTreeResource(state, grove.tx, grove.ty);
  }
  return best;
}

/** The unfinished site a free builder goes to: near, and with few others on it, so a crew spreads along a wall. */
function findNextSite(state, u, maxDist = 14) {
  let best = null, bestScore = Infinity;
  for (const b of state.civBuildings || []) {
    if (!b || b.factionId !== u.factionId || b.completed || !(b.hp > 0)) continue;
    const dist = hypot(b.x + ((b.w || 1) - 1) * 0.5 + 0.5 - u.x, b.y + ((b.h || 1) - 1) * 0.5 + 0.5 - u.y);
    if (dist > maxDist) continue;
    let crew = 0;
    for (const o of state.civUnits) if (o && o !== u && o.targetBuildingId === b.id && o.action !== 'dead') crew += 1;
    const score = dist + crew * 3;
    if (score < bestScore) { bestScore = score; best = b; }
  }
  return best;
}

/** Done with a site: on to the next one near, else wait here for orders. Earlier jobs are not resumed. */
function moveOnFromSite(state, u) {
  const next = findNextSite(state, u);
  u.targetBuildingId = next ? next.id : null;
  u.targetResourceId = null;
  u.action = next ? 'walk' : 'idle';
  u.playerOrdered = true;
  u.holdSpot = !next;
  return next;
}

/** Palisades are worked on from right beside them, other sites from up to BUILD_RANGE of their middle. */
function inBuildReach(u, b, dist) {
  if (!isPalisade(b)) return dist <= BUILD_RANGE;
  const dx = Math.max(b.x - u.x, 0, u.x - b.x - (b.w || 1)), dy = Math.max(b.y - u.y, 0, u.y - b.y - (b.h || 1));
  return hypot(dx, dy) <= PALISADE_REACH;
}

/** Nobody is left standing in a finished wall: step out on the side of the town. */
function stepOutOf(state, u, b) {
  if (u.x < b.x - 0.15 || u.x > b.x + (b.w || 1) + 0.15 || u.y < b.y - 0.15 || u.y > b.y + (b.h || 1) + 0.15) return;
  const cc = (state.civBuildings || []).find((o) => o && o.typeId === 'civic_center' && o.factionId === b.factionId);
  const cx = b.x + (b.w || 1) * 0.5, cy = b.y + (b.h || 1) * 0.5, tx = cc ? cc.x + 1.5 : cx, ty = cc ? cc.y + 1.5 : cy + 1;
  const spots = [[cx, b.y + (b.h || 1) + 0.45], [cx, b.y - 0.45], [b.x + (b.w || 1) + 0.45, cy], [b.x - 0.45, cy]]
    .filter(([x, y]) => hasLineOfSight(state, x, y, x, y, 'land') && !(state.civBuildings || []).some((o) => o !== b && o.hp > 0 && x >= o.x && x < o.x + (o.w || 1) && y >= o.y && y < o.y + (o.h || 1)))
    .sort((p, q) => hypot(p[0] - tx, p[1] - ty) - hypot(q[0] - tx, q[1] - ty));
  if (spots.length) [u.x, u.y] = spots[0];
}

/**
 * Advance villager construction, hauling/drop-off, resource gathering, and lively
 * daytime auto-gather for one simulation tick.
 * @param {object} state
 */
export function tickCivGathering(state) {
  tickCivFarmingAndRegrowth(state);
  tickCivMiningAndTrees(state);
  tickCivGatheringInner(state);
  // Keep feet/shadows on dry ground behind the bank after gatherers moved this tick.
  const us = state.civUnits || [];
  for (let i = 0; i < us.length; i++) {
    const u = us[i];
    if (u && u.action !== 'dead') snapLandUnitToLand(state, u);
  }
}

/** A land soldier with a Hunt order, free to follow it: enemies come first (civCombat.js). */
function isSoldierOnHunt(u) {
  return u.role !== 'civilian' && u.role !== 'naval' && u.role !== 'air_ai' && u.targetUnitId == null && u.hp > 0
    && u.action !== 'dead' && u.action !== 'riding' && u.insideBuildingId == null && u.embarkedIn == null;
}

/**
 * Chase the animal in targetDeerId and strike it (action 'attack'). A struck cat may fight back (civPredators.js).
 */
function huntAnimal(state, u, uDef, mult, speed, tick) {
  const civilian = u.role === 'civilian', deer = getCivDeer(state, u.targetDeerId);
  if (!deer || deer.state === 'dead' || !(deer.hp > 0)) {
    u.targetDeerId = null;
    const carcass = civilian && deer && deer.carcassResourceId != null ? getResourceById(state, deer.carcassResourceId) : null;
    if (carcass && carcass.amount > 0) {
      u.targetResourceId = carcass.id;
      u.action = 'walk';
    } else if (u.carryAmt > 0) {
      u.action = 'haul';
    } else {
      u.action = 'idle';
      u.playerOrdered = false;
    }
    return;
  }
  if (civilian && u.attackCooldown > 0) u.attackCooldown -= 1; // civCombat.js counts it down for soldiers
  if (hypot(deer.x - u.x, deer.y - u.y) > HUNT_RANGE) {
    stepUnitToward(state, u, deer.x, deer.y, speed, 'walk');
    return;
  }
  u.action = 'attack';
  u.vx = 0;
  u.vy = 0;
  u.targetX = null;
  u.targetY = null;
  u.dir = ((Math.round(atan2(deer.y - u.y, deer.x - u.x) / (Math.PI / 4)) % 8) + 8) % 8;
  if (u.attackCooldown > 0) return;
  const wildMult = campaignMatch(state)
    ? 1 + (getPassiveProfile(getCivFaction(state, u.factionId), u.typeId).bonusVsWildlife || 0)
    : 1;
  deer.hp -= Math.max(1, Math.round((Number(uDef?.attack) || 3) * mult.attackMult * wildMult));
  u.attackCooldown = Math.max(1, Number(uDef?.attackCooldown) || 30);
  noteAnimalStruck(state, deer, u);
  if (deer.hp > 0) return;
  const carcass = killCivDeer(state, deer);
  pushFloatingEvent(state, {
    kind: 'hunt',
    text: (deer.species || 'deer').replace(/^./, (c) => c.toUpperCase()) + ' hunted',
    x: deer.x,
    y: deer.y,
    tick,
  });
  u.targetDeerId = null;
  if (carcass && civilian) {
    u.targetResourceId = carcass.id;
    u.action = 'walk';
  } else {
    u.action = 'idle';
    if (!civilian) u.playerOrdered = false;
  }
}

function followsMoveOrder(u) {
  return u.playerOrdered && (u.holdSpot || u.forceMove || u.attackMove ||
    (u.homeBuildingId != null && u.targetBuildingId === u.homeBuildingId));
}

// Reserve whole stockpile slots for baskets already filling or in transit.
// Rebuild once per tick so death, new orders and save/load need no persistent claims.
function gatheringRoom(state) {
  const byFaction = new Map();
  function roomFor(id) {
    if (!byFaction.has(id)) {
      const free = getStorageRoom(state, id);
      byFaction.set(id, { free, available: { ...free } });
    }
    return byFaction.get(id);
  }
  for (const u of state.civUnits) {
    if (!u || !(u.carryAmt > 0) || u.hp <= 0 || u.role !== 'civilian' || u.insideBuildingId != null ||
        u.targetBuildingId != null || u.targetJobId != null || u.embarkedIn != null || followsMoveOrder(u)) continue;
    const { available } = roomFor(u.factionId);
    const type = u.carryType || 'wood';
    available[type] = (available[type] || 0) - basketSlots(u);
  }
  return roomFor;
}

function basketSlots(u) {
  return Math.ceil((u.carryAmt || 0) - 1e-8);
}

// Storage can shrink mid-trip, or an old save may already have excess cargo.
// Only set it down when changing jobs. It remains a gatherable resource, not
// spendable stock, and is not credited to the workshop or gathering stats.
function setDownBasket(state, u, room) {
  const type = u.carryType || 'wood';
  let bundle = state.civResources.find(r => r?.kind === 'bundle' && r.type === type &&
    hypot(r.x - u.x, r.y - u.y) < GATHER_RANGE);
  if (!bundle) {
    let id = allocCivId(state);
    while (getResourceById(state, id)) id = allocCivId(state);
    bundle = { id, kind: 'bundle', type, x: u.x, y: u.y, amount: 0, maxAmount: 0 };
    state.civResources.push(bundle);
  }
  room[type] += basketSlots(u);
  bundle.amount += u.carryAmt;
  bundle.maxAmount = Math.max(bundle.maxAmount, bundle.amount);
  u.carryAmt = 0;
  u.carryType = null;
}

function pauseGathering(u, type) {
  u.action = 'idle';
  u.vx = u.vy = 0;
  u.targetX = u.targetY = u.gatherPath = u.waypoints = null;
  u.storageBlocked = true;
  u.storageBlockedHint = type + ' storage full';
  if (!u.playerOrdered) {
    u.resumeGatherType ??= type;
    u.targetResourceId = u.targetDeerId = u.supplyWorkshopId = null;
  }
}

/** A tamer gives up an animal it has walked after this long without reaching it (about a minute at normal speed). */
const TAME_GIVE_UP_TICKS = 2400;

/** A tamer walks to its animal the way a gatherer walks to a bush: round water and walls. Taming is civLivestock.js. */
function walkToAnimal(state, u, tick) {
  const animal = (state.civGame || []).find((a) => a && a.id === u.tameAnimalId);
  if (!animal) return;
  const kind = livestockKindForSpecies(animal.species);
  if (hypot(animal.x - u.x, animal.y - u.y) <= (LIVESTOCK[kind]?.tameRange ?? 1.2)) {
    u.tameWalkTicks = 0;
    return;
  }
  u.tameWalkTicks = (u.tameWalkTicks || 0) + 1;
  stepUnitToward(state, u, animal.x, animal.y, Number(CIV_UNIT_BY_ID[u.typeId]?.speed) || 0.033, 'tame');
  // no path at all leaves it idle; a way that never arrives runs out of time
  if (u.action === 'tame' && u.tameWalkTicks <= TAME_GIVE_UP_TICKS) return;
  u.action = 'idle';
  u.tameAnimalId = null;
  u.tameProgress = u.tameWalkTicks = 0;
  u.playerOrdered = false;
  u.vx = u.vy = 0;
  u.gatherPath = null;
  pushFloatingEvent(state, { kind: 'warn', text: 'Cannot reach the ' + animal.species, x: animal.x, y: animal.y, tick });
}

function tickCivGatheringInner(state) {
  const tick = state.tick || 0;
  initCivState(state);
  // Deer AI first, so hunters chase this tick's deer positions.
  tickCivGame(state);

  const hour = getDayHour(state);
  const night = isNightHour(hour);

  const roomFor = gatheringRoom(state);
  const econCache = ensureEconCache(state);
  const multCache = econCache.multCache; multCache.clear();
  const getMults = (factionId) => {
    let m = multCache.get(factionId);
    if (!m) {
      m = getFactionTechMultipliers(state, factionId);
      multCache.set(factionId, m);
    }
    return m;
  };

  const techModCache = econCache.techModCache; techModCache.clear();
  const getTechMods = (factionId) => {
    let tm = techModCache.get(factionId);
    if (!tm) {
      tm = getFactionTechModifiers(getCivFaction(state, factionId));
      techModCache.set(factionId, tm);
    }
    return tm;
  };

  const wonderCache = econCache.wonderCache; wonderCache.clear();
  const getWonderBonuses = (factionId) => {
    let w = wonderCache.get(factionId);
    if (!w) {
      w = getFactionWonderBonuses(state, factionId) || {};
      wonderCache.set(factionId, w);
    }
    return w;
  };

  // Single O(N) pass counting active builders currently in build reach per unfinished site
  // (reused Map in econCache; zero allocation; skipped when all buildings are completed).
  const activeBuildersBySite = econCache.activeBuildersBySite;
  activeBuildersBySite.clear();
  let hasUnfinishedSites = false;
  const bldsForSites = state.civBuildings;
  // Hundreds of haulers walk against the same footprints. Completion and HP are checked live.
  let footprints = null;
  const gatherIndex = () => {
    const list = state.civBuildings;
    if (list.length <= 8) return null;
    if (!footprints || footprints.buildings.length !== list.length) footprints = rebuildBuildingIndex(state);
    return footprints;
  };
  if (Array.isArray(bldsForSites)) {
    for (let bi = 0; bi < bldsForSites.length; bi++) {
      const bb = bldsForSites[bi];
      if (bb && !bb.completed && bb.hp > 0) {
        hasUnfinishedSites = true;
        break;
      }
    }
  }
  if (hasUnfinishedSites) {
    for (let ui = 0; ui < state.civUnits.length; ui++) {
      const bu = state.civUnits[ui];
      if (!bu || bu.targetBuildingId == null || bu.targetJobId != null) continue;
      if (bu.role !== 'civilian' || NON_GATHERING_CIVILIANS.has(bu.typeId)) continue;
      if (
        bu.hp <= 0 ||
        bu.action === 'dead' ||
        bu.action === 'riding' ||
        bu.action === 'wait_transit' ||
        bu.action === 'sleep' ||
        bu.action === 'enlist' ||
        bu.action === 'equip' ||
        bu.action === 'tame' ||
        bu.insideBuildingId != null ||
        bu.embarkedIn != null ||
        bu.targetUnitId != null
      ) continue;
      if (!bu.playerOrdered && bu.homeBuildingId != null && bu.targetBuildingId === bu.homeBuildingId && isNightHour(hour + (bu.wakeOffset || 0))) {
        continue;
      }
      const site = getCivBuilding(state, bu.targetBuildingId);
      if (!site || site.completed || !(site.hp > 0) || !canAdvanceCivBuilding(state, bu, site)) continue;
      const { cx, cy } = buildingCenter(site);
      const d = hypot(cx - bu.x, cy - bu.y);
      if (inBuildReach(bu, site, d)) {
        activeBuildersBySite.set(site.id, (activeBuildersBySite.get(site.id) || 0) + 1);
      }
    }
  }

  for (let i = 0; i < state.civUnits.length; i++) {
    const u = state.civUnits[i];
    if (!u) continue;
    if (u.targetDeerId != null && isSoldierOnHunt(u)) {
      const uDef = CIV_UNIT_BY_ID[u.typeId], mult = getMults(u.factionId);
      huntAnimal(state, u, uDef, mult, (Number(uDef?.speed) || 0.055) * mult.moveSpeedMult, tick);
      continue;
    }
    if (u.role !== 'civilian' || NON_GATHERING_CIVILIANS.has(u.typeId)) continue;
    if (u.action === 'tame' && u.hp > 0 && u.tameAnimalId != null && u.targetUnitId == null) walkToAnimal(state, u, tick);
    if (
      u.hp <= 0 ||
      u.action === 'dead' ||
      u.action === 'riding' ||
      u.action === 'wait_transit' ||
      u.action === 'sleep' ||
      u.action === 'enlist' ||
      u.action === 'equip' ||
      // taming: the load stays in the basket until the animal is ours
      u.action === 'tame' ||
      u.insideBuildingId != null ||
      u.embarkedIn != null ||
      // Fighting (retaliation or a player Attack order; simulation/civ/combat/civCombat.js): the job resumes when the fight ends.
      u.targetUnitId != null
    ) {
      continue;
    }
    // Walking home to sleep (tickCivUnits night routine): leave it alone. Treating the home as a finished
    // construction target cleared it and stepped the villager back to its resource, so every night villagers
    // jittered in place, alternating one step home and one step back.
    if (
      !u.playerOrdered &&
      u.homeBuildingId != null &&
      u.targetBuildingId === u.homeBuildingId &&
      isNightHour(hour + (u.wakeOffset || 0))
    ) {
      continue;
    }

    const uDef = CIV_UNIT_BY_ID[u.typeId];
    const mult = getMults(u.factionId);
    const eqStats = resolveEquippedUnitStats(u, uDef);
    const unitFaction = getCivFaction(state, u.factionId);
    const gateMods = campaignMatch(state) ? getFactionTechGateMods(unitFaction) : null;
    const oxHaul = u.typeId === 'villager' ? livestockHaulBonus(unitFaction) : 0;
    const carryCap = (Number(uDef?.carryCap) || 10) + (eqStats.carryCapBonus || 0) + oxHaul;
    const gatherRate = (Number(uDef?.gatherRate) || 0.4) * (eqStats.gatherMult || 1);
    const speed = (Number(uDef?.speed) || 0.055) * mult.moveSpeedMult;

    // 0. Campaign job (U1a): a player villager walks to the nearest reachable job tile and builds there only
    // while present in range. Stale job ids (cancelled, done, or unreachable) are cleared, never reused.
    if (u.targetJobId != null) {
      const job = findConstructionJob(state, u.targetJobId);
      const near = isGatedJobOpen(job) && isPlayerVillager(u) ? nearestJobReach(state, job, u.x, u.y) : null;
      if (!near) {
        u.targetJobId = null;
        u.targetX = null;
        u.targetY = null;
        if (u.action === 'build' || u.action === 'walk') {
          u.action = 'idle';
          u.playerOrdered = false;
        }
        if (!job) resumeEarlierJob(state, u);
      } else if (near.d <= BUILD_RANGE) {
        u.action = 'build';
        u.vx = 0;
        u.vy = 0;
        u.targetX = null;
        u.targetY = null;
      } else {
        u.action = 'walk';
        stepUnitToward(state, u, near.x, near.y, speed, 'walk', gatherIndex());
      }
      continue;
    }

    // 1. Construction
    if (u.targetBuildingId != null) {
      const b = getCivBuilding(state, u.targetBuildingId);
      if (b && !b.completed && b.hp > 0 && !canAdvanceCivBuilding(state, u, b)) {
        // Wrong faction, or a non-villager on a campaign player site: no progress, release the site.
        u.targetBuildingId = null;
        if (u.action === 'build' || u.action === 'walk') {
          u.action = 'idle';
          u.playerOrdered = false;
        }
        continue;
      }
      if (b && !b.completed && b.hp > 0) {
        const { cx, cy } = buildingCenter(b);
        const dist = hypot(cx - u.x, cy - u.y);
        if (inBuildReach(u, b, dist)) {
          // 0 A.D. Foundation lifecycle: first builder arriving commits the site
          // (switches from uncommitted 100%-refund phase to active blocking foundation).
          if (b.committed === false) {
            commitFoundation(state, b);
          }
          u.action = 'build';
          u.vx = 0;
          u.vy = 0;
          u.targetX = null;
          u.targetY = null;
          u.dir = ((Math.round(atan2(cy - u.y, cx - u.x) / (Math.PI / 4)) % 8) + 8) % 8; // face the work

          const work = Math.max(1, Number(b.buildWork) || 60);
          const builderCount = Math.max(1, activeBuildersBySite.get(b.id) || 1);
          const builderScale = multiBuilderRate(builderCount);
          b.buildProgress = (Number(b.buildProgress) || 0) + 0.45 * builderScale * mult.buildSpeedMult * (gateMods ? gateMods.buildSpeedMult : 1);
          if (b.maxHp > 0) {
            const frac = Math.min(1, b.buildProgress / work);
            b.hp = Math.max(b.hp, Math.round(b.maxHp * (0.15 + 0.85 * frac)));
          }

          if (b.buildProgress >= work) {
            b.buildProgress = work;
            b.completed = true;
            if (b.maxHp > 0) b.hp = b.maxHp;
            state.civTerritoryDirty = true;
            invalidateCivPathCache(state);
            computeFactionPopStats(state, b.factionId);
            for (const other of state.civUnits) {
              if (other.action !== 'dead' && other.insideBuildingId == null && other.embarkedIn == null && getUnitDomain(other) === 'land') {
                stepOutOf(state, other, b);
              }
            }
            const next = moveOnFromSite(state, u);
            if (!(isPalisade(b) && next && isPalisade(next))) { // a wall line is announced once, not post by post
              pushFloatingEvent(state, { kind: 'build', text: 'Built ' + (CIV_BUILDING_BY_ID[b.typeId]?.name || b.typeId), x: b.x, y: b.y, tick });
            }
          }
        } else {
          stepUnitToward(state, u, cx, cy, speed, 'walk', gatherIndex());
        }
        continue;
      }

      if (!b || b.completed || b.hp <= 0) {
        u.targetBuildingId = null;
        // Construction steps clear the movement coordinates. A late builder otherwise
        // stays player-ordered with no destination. Keep explicit walks home intact.
        const walkingHome = b?.completed && b.id === u.homeBuildingId &&
          Number.isFinite(u.targetX) && Number.isFinite(u.targetY);
        if (u.action === 'build' || (u.action === 'walk' && !walkingHome)) {
          u.targetX = null;
          u.targetY = null;
          u.vx = 0;
          u.vy = 0;
          u.gatherPath = null;
          moveOnFromSite(state, u);
        }
      }
    }

    // A full basket must not turn a Move (including holding on arrival) back
    // into Haul after tickCivUnits has taken the first step.
    if (followsMoveOrder(u)) {
      // Older saves can still have the Move destination but a stale Haul action.
      if (u.action === 'haul') {
        u.action = Number.isFinite(u.targetX) && Number.isFinite(u.targetY) ? 'walk' : 'idle';
        u.storageBlocked = false;
        u.storageBlockedHint = null;
      }
      continue;
    }

    const { free, available: room } = roomFor(u.factionId);
    const res = getResourceById(state, u.targetResourceId);
    const wanted = u.targetDeerId != null ? 'food' : res?.type;
    const cargo = u.carryAmt > 0 ? (u.carryType || 'wood') : null;
    const changing = cargo && wanted && wanted !== cargo;
    const reserved = basketSlots(u);
    const reservedForTarget = cargo === wanted ? reserved : 0;
    const limit = Math.min(carryCap, (room[wanted] || 0) + reservedForTarget);
    let hauling = cargo && (changing || u.storageBlocked || u.action === 'haul' || !wanted || u.carryAmt >= limit - 1e-8);
    // A hauler uses actual free space, not reservations: two overbooked
    // baskets must not block each other from unloading the last few units.
    const cannotUnload = hauling && !(free[cargo] > 0);
    if (cannotUnload && changing) {
      setDownBasket(state, u, room);
      hauling = false;
    }
    const blocked = hauling ? cannotUnload : wanted && limit <= 0;
    if (blocked) {
      pauseGathering(u, hauling ? cargo : wanted);
      if (u.playerOrdered) continue;
    } else if (u.storageBlocked && (wanted || hauling)) {
      u.storageBlocked = false;
      u.storageBlockedHint = null;
    }

    // 1b. Hunting: a kill becomes a food carcass to gather/haul below.
    if (u.targetDeerId != null && !hauling) {
      huntAnimal(state, u, uDef, mult, speed, tick);
      continue;
    }

    // 2. Hauling & Drop-off
    if (hauling && !blocked) {
      const resType = cargo;
      let dropoff = null;
      if (u.supplyWorkshopId != null) {
        const ws = getCivBuilding(state, u.supplyWorkshopId);
        if (ws && ws.factionId === u.factionId && ws.completed && ws.hp > 0) dropoff = ws;
        else u.supplyWorkshopId = null;
      }
      if (!dropoff) dropoff = findNearestDropoff(state, u.factionId, u.x, u.y, resType);
      if (dropoff) {
        const { cx, cy } = buildingCenter(dropoff);
        const dist = hypot(cx - u.x, cy - u.y);
        if (dist <= DROPOFF_RANGE) {
          const wonderBonuses = getWonderBonuses(u.factionId);
          const wonderDepositMult =
            resType === 'food'
              ? Number(wonderBonuses.foodGatherMult) || 1
              : resType === 'gold'
                ? Number(wonderBonuses.goldGatherMult) || 1
                : 1;
          const requested = Math.round(u.carryAmt * wonderDepositMult);
          const accepted = depositResources(state, u.factionId, resType, requested);
          if (dropoff.typeId === 'armory_workshop') {
            dropoff.workshopInput ??= { wood: 0, stone: 0, food: 0, iron: 0 };
            dropoff.workshopInput[resType] = (Number(dropoff.workshopInput[resType]) || 0) + accepted;
          }
          if (state.civStats) {
            state.civStats.resourcesGathered = (Number(state.civStats.resourcesGathered) || 0) + accepted;
          }
          u.carryAmt = accepted < requested ? Math.max(0, u.carryAmt - accepted / wonderDepositMult) : 0;
          free[resType] -= accepted;
          room[resType] += reserved - accepted - basketSlots(u);
          u.vx = u.vy = 0;
          u.targetX = u.targetY = null;
          if (u.carryAmt > 0 || (!changing && room[resType] <= 0)) {
            pauseGathering(u, resType);
            continue;
          }
          // Finish this trip before resuming the original job after spending
          // resources or completing a storage building.
          if (!u.playerOrdered && u.resumeGatherType && room[u.resumeGatherType] > 0) {
            const original = findNearestResource(state, u.x, u.y, u.resumeGatherType, 48, u.factionId);
            u.resumeGatherType = null;
            if (original) {
              u.targetResourceId = original.id;
              u.action = 'walk';
              continue;
            }
          }
          if (u.targetDeerId != null) {
            u.action = 'walk';
            continue;
          }
          if (res && res.amount > 0) {
            u.action = 'walk';
          } else {
            const nextRes = findNearestResource(state, u.x, u.y, resType, 48, u.factionId);
            if (nextRes) {
              u.targetResourceId = nextRes.id;
              u.action = 'walk';
            } else {
              u.targetResourceId = null;
              u.action = 'idle';
              u.playerOrdered = false;
            }
          }
        } else {
          stepUnitToward(state, u, cx, cy, speed, 'haul', gatherIndex());
        }
      } else {
        u.vx = 0;
        u.vy = 0;
        u.action = 'idle';
      }
      continue;
    }

    // 3. Gathering
    if (u.targetResourceId != null) {
      if (res && res.amount > 0) {
        const dist = hypot(res.x - u.x, res.y - u.y);
        if (dist <= GATHER_RANGE) {
          u.action = res.kind === 'farm' ? 'farm' : res.type === 'wood' ? 'chop' : res.type === 'food' ? 'forage' : 'mine';
          // Face the tree / bush being worked (8-way dir read by civUnitSprites).
          u.dir = ((Math.round(atan2(res.y - u.y, res.x - u.x) / (Math.PI / 4)) % 8) + 8) % 8;
          u.vx = 0;
          u.vy = 0;
          u.targetX = null;
          u.targetY = null;

          u.carryType = res.type;

          const ironSmithMult =
            (res.type === 'iron' || res.type === 'gold') && hasIronSmithMiningAura(state, u)
              ? IRON_SMITH_AURA_MULT
              : 1;
          const techGatherMult = getTechMods(u.factionId).gatherRateMult;
          const foodTechMult = res.type === 'food' && gateMods ? gateMods.foodYieldMult : 1;
          const farmMult = res.kind === 'farm' ? getFarmYieldMult(unitFaction) : 1;
          const quarryMult = res.kind === 'quarry' ? getQuarryRateMult(res) : 1;
          const stepAmt = gatherRate * (res.type === 'wood' ? WOOD_CHOP_RATE_MULT : 1) * mult.gatherSpeedMult * techGatherMult * ironSmithMult * foodTechMult * farmMult * quarryMult;
          const capacity = Math.min(res.amount, stepAmt, Math.max(0, limit - u.carryAmt));
          if (res.isTreeGrove) {
            u.carryAmt += workTree(state, res, u, stepAmt / (0.4 * WOOD_CHOP_RATE_MULT), capacity);
          } else {
            u.carryAmt += capacity;
            if (!res.infinite) res.amount -= capacity;
            if (res.type === 'food' && !res.kind) res.lastHarvestTick = tick;
          }
          room[res.type] -= basketSlots(u) - reservedForTarget;
          if (res.amount <= 0 || u.carryAmt >= limit - 1e-8) u.action = 'haul';
        } else {
          // Fan gatherers around a resource ring inside GATHER_RANGE instead of converging on the exact centre.
          const slotAngle = ((((Number(u.id) || 0) * 2.399963229728653) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
          const ringR = GATHER_RANGE * 0.72;
          const sx = res.x + cos(slotAngle) * ringR;
          const sy = res.y + sin(slotAngle) * ringR;
          const tx = hasLineOfSight(state, sx, sy, sx, sy, 'land') ? sx : res.x;
          const ty = hasLineOfSight(state, sx, sy, sx, sy, 'land') ? sy : res.y;
          stepUnitToward(state, u, tx, ty, speed, 'walk', gatherIndex());
        }
        continue;
      }

      const prevType = u.carryType || (res ? res.type : null);
      u.targetResourceId = null;
      if (u.carryAmt > 0) {
        u.action = 'haul';
        continue;
      }
      u.carryType = null;
      if (prevType && room[prevType] > 0) {
        const nextRes = findNearestResource(state, u.x, u.y, prevType, 48, u.factionId);
        if (nextRes) {
          u.targetResourceId = nextRes.id;
          u.action = 'walk';
          continue;
        }
      }
      u.action = 'idle';
      u.playerOrdered = false;
    }

    // 4. Lively Daytime Auto-Gather (auto-hunt first while food is low)
    if (
      !night &&
      !u.playerOrdered &&
      u.action === 'idle' &&
      !u.targetBuildingId &&
      !u.targetResourceId &&
      !u.targetDeerId &&
      !u.transit
    ) {
      const faction = getCivFaction(state, u.factionId);
      const foodStock = Number(faction?.stockpile?.food) || 0;
      if (room.food > 0 && foodStock < AUTO_HUNT_FOOD_MAX) {
        const deer = findNearestDeer(state, u.x, u.y, AUTO_HUNT_RANGE, true, true); // no cats: they fight back
        // In campaign, never auto-slaughter the scarce wild livestock species needed for taming.
        const skipForTame = deer && campaignMatch(state) && (deer.species === 'horse' || deer.species === 'ox' || deer.species === 'dog' || deer.species === 'wolf');
        if (deer && !skipForTame) {
          u.targetDeerId = deer.id;
          u.action = 'walk';
        }
      }
      if (!u.targetDeerId) {
        const types = u.id % 2 === 0 ? ['wood', 'food', 'stone'] : ['food', 'wood', 'stone'];
        if (u.resumeGatherType && room[u.resumeGatherType] > 0) types.unshift(u.resumeGatherType);
        for (const type of types) {
          if (!(room[type] > 0)) continue;
          const res = findNearestResource(state, u.x, u.y, type, 48, u.factionId);
          if (!res) continue;
          if (u.resumeGatherType === type) u.resumeGatherType = null;
          u.targetResourceId = res.id;
          u.action = 'walk';
          break;
        }
      }
      if (u.action === 'walk') {
        if (u.carryAmt > 0) setDownBasket(state, u, room);
        u.storageBlocked = false;
        u.storageBlockedHint = null;
      }
    }
  }
}
