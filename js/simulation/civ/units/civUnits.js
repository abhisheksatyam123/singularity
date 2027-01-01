/**
 * Pure Civ+RTS unit, building, housing, training, order, and research simulation module.
 *
 * Zero DOM, zero renderer/UI imports, defensive against missing config lookups.
 */

import { gateFootprint } from '../../../config/civ/palisade.js';
import { campaignResearchStatus, campaignTechById } from '../../../config/civ/campaignResearch.js';
import { campaignMatch } from '../../progression/campaignMatch.js';
import { hasAgeCap, lastEraIndex } from '../../progression/ageCap.js';
import { getFactionTechGateMods, grantFactionTech } from '../progression/techGates.js';
import { getUnitByIdFast, getBuildingByIdFast, noteUnitSpawn, invalidateCivRegistry } from './civRegistry.js';
import { getUnitSkillSpeedMult, unitIgnoresTerrain } from '../combat/civSkillEffects.js';
import { livestockNeed } from '../../../config/civ/livestock.js';
import { ensureFactionLivestock, livestockCount, refundLivestock } from '../economy/civLivestock.js';
import { TICKS_PER_DAY } from '../../core/constants.js';
import { isHuntable } from '../../../config/civ/wildlife.js';
import { materializeTreeResource } from '../economy/civTrees.js';
import { CIV_UNIT_BY_ID, CIV_BUILDING_BY_ID, trainableUnitIds } from '../../../config/civ/civUnits.js';
import {
  CIV_ERAS,
  CIV_ERA_BY_ID,
  CIV_TECH_BY_ID,
  getCivEraByIndex,
  getFactionTechModifiers,
} from '../../../config/civ/civRtsEras.js';
import { getDayHour, isNightHour } from '../../world/dayCycle.js';
import { findCivUnitPath, invalidateCivPathCache, deterministicCivPaths, blockedTileAhead } from './civPathfinder.js';
import { rebuildBuildingIndex } from './civBuildingIndex.js';
import { findConstructionJob, isGatedJobOpen, nearestJobReach, canAdvanceCivBuilding } from '../economy/campaignBuilders.js';
import { getSplineRoadSpeedMultiplier, getGatehouseTransitEffect, hasSplineBridgeAt } from '../../transport/spline/splineNet.js';
import { isLandFootDry } from './civSteering.js';
import { isDryFooting, isWetTileValue } from './tileWater.js';
import { atan2, cos, hypot, sin } from '../../core/detMath.js';
import { MAX_SIM_CITIZENS, BATTLE_LAB_MAX_SIM_CITIZENS, simUnitCap, factionUnitCap, countUnitsAndQueued, hasUnitRoom } from './unitCaps.js';
export { getGatehouseTransitEffect };

export { MAX_SIM_CITIZENS, BATTLE_LAB_MAX_SIM_CITIZENS, simUnitCap, factionUnitCap, countUnitsAndQueued };

export const UNIT_STANCES = Object.freeze(['aggressive', 'defensive', 'stand_ground', 'passive', 'violent']);

/**
 * Declarative stance rules matrix inspired by 0 A.D. `g_Stances` (UnitAI.js:80-170).
 * Separates targeting policy from movement response cleanly with zero branching overhead.
 */
export const STANCE_RULES = Object.freeze({
  violent: Object.freeze({
    targetVisibleEnemies: true,
    targetAttackersAlways: true,
    retaliate: true,
    fleeOnHit: false,
    chase: true,
    chaseBeyondLeash: true,
    holdGround: false,
    standGround: false,
  }),
  aggressive: Object.freeze({
    targetVisibleEnemies: true,
    targetAttackersAlways: false,
    retaliate: true,
    fleeOnHit: false,
    chase: true,
    chaseBeyondLeash: false,
    holdGround: false,
    standGround: false,
  }),
  defensive: Object.freeze({
    targetVisibleEnemies: true,
    targetAttackersAlways: false,
    retaliate: true,
    fleeOnHit: false,
    chase: false,
    chaseBeyondLeash: false,
    holdGround: true,
    standGround: false,
  }),
  passive: Object.freeze({
    targetVisibleEnemies: false,
    targetAttackersAlways: false,
    retaliate: false,
    fleeOnHit: true,
    chase: false,
    chaseBeyondLeash: false,
    holdGround: false,
    standGround: false,
  }),
  stand_ground: Object.freeze({
    targetVisibleEnemies: true,
    targetAttackersAlways: false,
    retaliate: true,
    fleeOnHit: false,
    chase: false,
    chaseBeyondLeash: false,
    holdGround: false,
    standGround: true,
  }),
});

export const GARRISON_DEFAULT_CAPACITY = 8;
export const GARRISON_EJECT_HP_RATIO = 0.2;
export const GARRISON_HEAL_PER_SECOND = 4;

/** Increment a faction's monotonic `techVersion` whenever `unlockedTechs` changes. */
export function bumpFactionTechVersion(faction) {
  if (!faction || typeof faction !== 'object') return 0;
  const next = ((faction.techVersion | 0) + 1);
  faction.techVersion = next;
  return next;
}

/** Return the declarative stance rule object (defaults to `aggressive`). */
export function getStanceRules(stance) {
  return STANCE_RULES[stance] || STANCE_RULES.aggressive;
}

/** Return true if `building` can accept `unit` as a garrisoned unit (0 A.D. GarrisonHolder eject-HP gate). */
export function canGarrisonInBuilding(state, unit, building) {
  if (!unit || !building || unit.action === 'dead' || (Number(unit.hp) || 0) <= 0) return false;
  if (!building.completed || (Number(building.hp) || 0) <= 0) return false;
  if (unit.factionId !== building.factionId) return false;
  if (unit.insideBuildingId != null || unit.embarkedIn != null || unit.action === 'riding') return false;
  const maxHp = Number(building.maxHp) || 1;
  if ((Number(building.hp) || 0) <= maxHp * GARRISON_EJECT_HP_RATIO) return false;
  const bDef = CIV_BUILDING_BY_ID[building.typeId];
  const cap = Number.isFinite(building.garrisonCapacity)
    ? building.garrisonCapacity
    : (Number.isFinite(bDef?.garrisonCapacity) ? bDef.garrisonCapacity : GARRISON_DEFAULT_CAPACITY);
  const count = Array.isArray(building.garrisonIds) ? building.garrisonIds.length : 0;
  return cap > 0 && count < cap;
}

/** Garrison a unit inside a friendly building (capacity + low-HP gate checked). */
export function garrisonUnit(state, unit, building) {
  if (!canGarrisonInBuilding(state, unit, building)) return false;
  if (!Array.isArray(building.garrisonIds)) building.garrisonIds = [];
  if (!building.garrisonIds.includes(unit.id)) building.garrisonIds.push(unit.id);
  unit.insideBuildingId = building.id;
  unit.action = 'idle';
  unit.vx = 0;
  unit.vy = 0;
  unit.targetX = null;
  unit.targetY = null;
  unit.waypoints = null;
  unit.waypointIdx = 0;
  unit.x = (Number(building.x) || 0) + (Number(building.w) || 1) * 0.5;
  unit.y = (Number(building.y) || 0) + (Number(building.h) || 1) * 0.5;
  return true;
}

/** Eject all garrisoned units from `building` around its perimeter. */
export function ungarrisonBuilding(state, building) {
  if (!building || !Array.isArray(building.garrisonIds) || building.garrisonIds.length === 0) return 0;
  const bx = (Number(building.x) || 0) + (Number(building.w) || 1) * 0.5;
  const by = (Number(building.y) || 0) + (Number(building.h) || 1) * 0.5;
  const outR = Math.max(Number(building.w) || 1, Number(building.h) || 1) * 0.5 + 0.75;
  const ids = building.garrisonIds;
  let ejected = 0;
  for (let i = 0; i < ids.length; i++) {
    const u = getCivUnit(state, ids[i]);
    if (!u || u.action === 'dead') continue;
    const ang = (i / Math.max(1, ids.length)) * Math.PI * 2;
    u.insideBuildingId = null;
    u.x = bx + cos(ang) * outR;
    u.y = by + sin(ang) * outR;
    u.action = 'idle';
    snapLandUnitToLand(state, u);
    ejected++;
  }
  ids.length = 0;
  return ejected;
}

export const UNIT_FORMATIONS = Object.freeze(['line', 'wedge', 'box', 'scattered']);

const MAX_FLOATING_EVENTS = 40;
const DEAD_UNIT_TTL_TICKS = 60;
const DEFAULT_BASE_POP_CAP = 5;
const CIVILIAN_ROLES = new Set(['civilian', 'villager', 'worker', 'builder', 'gatherer']);
const TRADE_SHUTTLE_UNIT_TYPES = new Set(['trade_cart', 'bullock_cart', 'merchant_truck']);
const SCHOLAR_CAMPUS_RADIUS = 6;
const SCHOLAR_CAMPUS_MULT = 1.5;
const SCHOLAR_CAMPUS_BUILDINGS = new Set(['monastery', 'research_hall', 'wonder_supercollider']);

/**
 * Safely look up an entry by id from either a Map or a plain object.
 * @param {Map|object|null|undefined} collection
 * @param {string|number} id
 * @returns {object|null}
 */
function lookupById(collection, id) {
  if (!collection || id == null) return null;
  if (typeof collection.get === 'function') {
    return collection.get(id) ?? null;
  }
  return Object.prototype.hasOwnProperty.call(collection, id) ? collection[id] : null;
}

/**
 * Safely retrieve an era definition by index.
 * @param {number} index
 * @returns {object|null}
 */
function getEraSafe(index) {
  if (!Number.isFinite(index) || index < 0) return null;
  if (typeof getCivEraByIndex === 'function') {
    try {
      const era = getCivEraByIndex(index);
      if (era) return era;
    } catch {
      // Fall through to CIV_ERAS array lookup.
    }
  }
  return Array.isArray(CIV_ERAS) ? (CIV_ERAS[index] ?? null) : null;
}

/**
 * Return true if the unit role is a civilian/villager role.
 * @param {string} role
 * @returns {boolean}
 */
function isCivilianRole(role) {
  return CIVILIAN_ROLES.has(role);
}

/**
 * Deterministic per-unit wake offset in [-0.75, +0.75] hours so villagers do not
 * all enter/exit huts on the exact same tick.
 * @param {number} unitId
 * @returns {number}
 */
function computeWakeOffset(unitId) {
  const hash = (Math.imul(unitId | 0, 2654435761) >>> 0) / 4294967296;
  return (hash - 0.5) * 1.5;
}

/**
 * Push a floating UI event for the renderer, keeping the queue capped at 40 entries.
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
 * Recompute and store a faction's population cap from its completed buildings.
 * @param {object} state
 * @param {string|number} factionId
 * @returns {number}
 */
function recomputeFactionPopCap(state, factionId) {
  const faction = getCivFaction(state, factionId);
  let cap = 0;
  const buildings = state?.civBuildings;
  if (Array.isArray(buildings)) {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.factionId !== factionId || !b.completed || b.hp <= 0) continue;
      const def = lookupById(CIV_BUILDING_BY_ID, b.typeId);
      const bonus = Number(def?.popCap ?? def?.popBonus ?? b.maxResidents) || 0;
      cap += Math.max(0, bonus);
    }
  }
  let finalCap = Math.max(cap, faction ? DEFAULT_BASE_POP_CAP : 0);
  if (faction && campaignMatch(state)) {
    const popCapMult = getFactionTechGateMods(faction).popCapMult;
    if (popCapMult > 1) finalCap = Math.round(finalCap * popCapMult);
  }
  if (faction) {
    faction.popCap = finalCap;
  }
  return finalCap;
}

/**
 * Remove a unit ID from its home building's resident list, if present.
 * @param {object} state
 * @param {object} unit
 */
function detachUnitFromHome(state, unit) {
  if (!unit || unit.homeBuildingId == null) return;
  const home = getCivBuilding(state, unit.homeBuildingId);
  if (home && Array.isArray(home.residentIds)) {
    const idx = home.residentIds.indexOf(unit.id);
    if (idx !== -1) home.residentIds.splice(idx, 1);
  }
  unit.homeBuildingId = null;
}

/**
 * Resolve the gather animation action for a resource type.
 * @param {string|null|undefined} resType
 * @returns {'chop'|'mine'|'forage'}
 */
export function gatherActionForResource(resType) {
  if (resType === 'wood' || resType === 'timber' || resType === 'forest' || resType === 'tree') {
    return 'chop';
  }
  if (resType === 'stone' || resType === 'gold' || resType === 'iron' || resType === 'ore' || resType === 'coal') {
    return 'mine';
  }
  return 'forage';
}

/**
 * Apply a single order object to a unit immediately.
 * @param {object} state
 * @param {object} unit
 * @param {object} order
 */
export function getUnitDomain(unit) {
  const def = lookupById(CIV_UNIT_BY_ID, unit?.typeId);
  const role = unit?.role || def?.role;
  if (role === 'naval') return 'naval';
  if (role === 'air_ai' || def?.animProfile === 'aircraft' || def?.animProfile === 'bomber' || def?.animProfile === 'drone') {
    return 'air';
  }
  return 'land';
}

function isWaterTileAt(map, tx, ty) {
  const t = map.tiles[ty * map.width + tx];
  return !t || isWetTileValue(t);
}

/**
 * Land-unit water guard: if a non-naval/non-air unit's tile (floor convention) is water
 * (and not bridged), relocate it to the centre of the nearest dry tile. Returns true if moved.
 * @param {object} state
 * @param {object} u
 * @returns {boolean}
 */
export function snapLandUnitToLand(state, u) {
  const map = state && state.map;
  if (!u || !map || !Array.isArray(map.tiles) || map.tiles.length === 0) return false;
  // Almost every unit every tick: both tiles under its feet are dry, so nothing below would move it.
  if (isDryFooting(map, u.x, u.y)) return false;
  if (u.insideBuildingId != null || u.isNaval || u.isAir) return false;
  if (getUnitDomain(u) !== 'land') return false;
  const w = Number(map.width) || 0;
  const h = Number(map.height) || 0;
  if (w <= 0 || h <= 0 || !Number.isFinite(u.x) || !Number.isFinite(u.y)) return false;
  const tx = Math.floor(u.x);
  const ty = Math.floor(u.y);
  const inMap = tx >= 0 && ty >= 0 && tx < w && ty < h;
  const floorDry = inMap && !isWaterTileAt(map, tx, ty);
  if (floorDry && isLandFootDry(state, u.x, u.y)) return false;
  if (floorDry) {
    // Keep the unit on its own tile instead of probing a ring of nearby tiles.
    u.x = Math.min(u.x, tx + 0.25);
    u.y = Math.min(u.y, ty + 0.25);
    return true;
  }
  if (inMap && hasSplineBridgeAt(state, u.x, u.y)) return false;
  const cx = Math.min(w - 1, Math.max(0, tx));
  const cy = Math.min(h - 1, Math.max(0, ty));
  for (let r = 1; r <= 40; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || isWaterTileAt(map, nx, ny)) continue;
        if (!isLandFootDry(state, nx + 0.25, ny + 0.25)) continue;
        u.x = nx + 0.25;
        u.y = ny + 0.25;
        u.vx = 0;
        u.vy = 0;
        u.waypoints = [];
        u.waypointIdx = 0;
        if (u.action === 'walk') u.action = 'idle';
        return true;
      }
    }
  }
  return false;
}

function applyOrderToUnit(state, unit, order, skipPath = false) {
  if (!unit || !order || typeof order.type !== 'string') return;

  if (unit.insideBuildingId != null && order.type !== 'return_home') {
    const inside = getCivBuilding(state, unit.insideBuildingId);
    if (inside) {
      unit.x = inside.x + inside.w * 0.5;
      unit.y = inside.y + inside.h + 0.5;
    }
    unit.insideBuildingId = null;
  }

  // U1a: a campaign job assignment is the only order that keeps targetJobId; any other order releases the job.
  if (!(order.type === 'build' && order.jobId != null)) unit.targetJobId = null;

  if (unit.resumeGatherType) unit.resumeGatherType = null;
  if (unit.supplyWorkshopId != null) unit.supplyWorkshopId = null;
  if (unit.storageBlocked) {
    unit.storageBlocked = false;
    unit.storageBlockedHint = null;
  }
  if (order.type !== 'tame') {
    unit.tameAnimalId = null;
    unit.tameProgress = 0;
  }
  unit.holdSpot = order.type === 'move';
  unit.attackMove = false;
  unit.forceMove = false; // only a 'move' order sets it (civCombat: no auto-targeting while walking it)
  unit.retaliating = false;
  const ordX = Number.isFinite(order.x) ? order.x : order.targetX;
  const ordY = Number.isFinite(order.y) ? order.y : order.targetY;

  switch (order.type) {
    case 'move': {
      unit.targetUnitId = null;
      unit.targetBuildingId = null;
      unit.targetResourceId = null;
      unit.targetDeerId = null;
      unit.targetX = Number.isFinite(ordX) ? ordX : unit.x;
      unit.targetY = Number.isFinite(ordY) ? ordY : unit.y;
      unit.postX = unit.targetX;
      unit.postY = unit.targetY;
      unit.action = 'walk';
      unit.playerOrdered = true;
      unit.forceMove = true;
      break;
    }
    case 'gather': {
      const res =
        order.resourceId != null && Array.isArray(state.civResources)
          ? state.civResources.find((r) => r && r.id === order.resourceId) ?? null
          : null;
      let resolved = res;
      if (!resolved && order.treeTileX != null && order.treeTileY != null) {
        resolved = materializeTreeResource(state, order.treeTileX | 0, order.treeTileY | 0);
        if (resolved) order = { ...order, resourceId: resolved.id };
      }
      unit.targetUnitId = null;
      unit.targetBuildingId = null;
      unit.targetDeerId = null;
      unit.targetResourceId = order.resourceId ?? null;
      unit.targetX = Number.isFinite(order.x) ? order.x : (resolved ? resolved.x : unit.x);
      unit.targetY = Number.isFinite(order.y) ? order.y : (resolved ? resolved.y : unit.y);
      unit.action = 'walk';
      unit.playerOrdered = true;
      break;
    }
    case 'build': {
      if (order.jobId != null) {
        unit.targetBuildingId = null;
        unit.targetUnitId = null;
        unit.targetResourceId = null;
        unit.targetDeerId = null;
        const job = findConstructionJob(state, order.jobId);
        if (!isGatedJobOpen(job)) {
          unit.targetJobId = null;
          unit.action = 'idle';
          unit.playerOrdered = false;
          break;
        }
        const near = nearestJobReach(state, job, unit.x, unit.y);
        unit.targetJobId = job.id;
        unit.targetX = near ? near.x : unit.x;
        unit.targetY = near ? near.y : unit.y;
        unit.action = 'walk';
        unit.playerOrdered = true;
        break;
      }
      const b = order.buildingId != null ? getCivBuilding(state, order.buildingId) : null;
      if (b && !canAdvanceCivBuilding(state, unit, b)) {
        unit.targetBuildingId = null;
        unit.action = 'idle';
        unit.playerOrdered = false;
        break;
      }
      unit.targetUnitId = null;
      unit.targetResourceId = null;
      unit.targetDeerId = null;
      unit.targetBuildingId = order.buildingId ?? null;
      unit.targetX = Number.isFinite(order.x) ? order.x : (b ? b.x + b.w * 0.5 : unit.x);
      unit.targetY = Number.isFinite(order.y) ? order.y : (b ? b.y + b.h * 0.5 : unit.y);
      unit.action = 'walk';
      unit.playerOrdered = true;
      break;
    }
    case 'attack': {
      const targetUnit = order.unitId != null ? getCivUnit(state, order.unitId) : null;
      const targetBldg = order.buildingId != null ? getCivBuilding(state, order.buildingId) : null;
      unit.targetResourceId = null;
      unit.targetDeerId = null;
      unit.targetUnitId = order.unitId ?? null;
      unit.targetBuildingId = order.buildingId ?? null;
      unit.targetX = Number.isFinite(order.x)
        ? order.x
        : targetUnit
          ? targetUnit.x
          : targetBldg
            ? targetBldg.x + targetBldg.w * 0.5
            : unit.x;
      unit.targetY = Number.isFinite(order.y)
        ? order.y
        : targetUnit
          ? targetUnit.y
          : targetBldg
            ? targetBldg.y + targetBldg.h * 0.5
            : unit.y;
      unit.action = 'walk';
      unit.playerOrdered = true;
      break;
    }
    case 'hunt': {
      // Chase a deer (order.deerId) or the nearest living deer; the hunt
      // itself (striking, carcass) runs in tickCivGathering.
      const deerList = Array.isArray(state.civGame) ? state.civGame : [];
      let deer = order.deerId != null ? deerList.find((d) => d && d.id === order.deerId) ?? null : null;
      if (!isHuntable(deer)) {
        deer = null;
        let bestD = Infinity;
        for (let i = 0; i < deerList.length; i++) {
          const d = deerList[i];
          if (!isHuntable(d) || d.species !== 'deer') continue; // tame stock and dangerous animals: only when named
          const dist = hypot(d.x - unit.x, d.y - unit.y);
          if (dist < bestD) {
            bestD = dist;
            deer = d;
          }
        }
      }
      unit.targetUnitId = null;
      unit.targetBuildingId = null;
      unit.targetResourceId = null;
      if (deer) {
        unit.targetDeerId = deer.id;
        unit.targetX = deer.x;
        unit.targetY = deer.y;
        unit.action = 'walk';
        unit.playerOrdered = true;
      } else {
        unit.targetDeerId = null;
        unit.action = 'idle';
        unit.playerOrdered = false;
      }
      break;
    }
    case 'attack_move': {
      unit.targetUnitId = null;
      unit.targetBuildingId = null;
      unit.targetResourceId = null;
      unit.targetDeerId = null;
      unit.targetX = Number.isFinite(ordX) ? ordX : unit.x;
      unit.targetY = Number.isFinite(ordY) ? ordY : unit.y;
      unit.postX = unit.targetX;
      unit.postY = unit.targetY;
      unit.attackMove = true;
      unit.action = 'walk';
      unit.playerOrdered = true;
      break;
    }
    case 'return_home': {
      const home = unit.homeBuildingId != null ? getCivBuilding(state, unit.homeBuildingId) : null;
      unit.targetUnitId = null;
      unit.targetResourceId = null;
      unit.targetDeerId = null;
      unit.targetBuildingId = home ? home.id : null;
      unit.targetX = home ? home.x + home.w * 0.5 : (Number.isFinite(order.x) ? order.x : unit.x);
      unit.targetY = home ? home.y + home.h * 0.5 : (Number.isFinite(order.y) ? order.y : unit.y);
      unit.action = 'walk';
      unit.playerOrdered = true;
      break;
    }
    case 'garrison': {
      const b = order.buildingId != null ? getCivBuilding(state, order.buildingId) : null;
      unit.targetUnitId = null;
      unit.targetResourceId = null;
      unit.targetDeerId = null;
      if (!b || !b.completed || (Number(b.hp) || 0) <= 0 || b.factionId !== unit.factionId) {
        unit.targetBuildingId = null;
        unit.garrisonTargetId = null;
        unit.action = 'idle';
        unit.playerOrdered = false;
        break;
      }
      const cx = (Number(b.x) || 0) + (Number(b.w) || 1) * 0.5;
      const cy = (Number(b.y) || 0) + (Number(b.h) || 1) * 0.5;
      const nearRange = Math.max(Number(b.w) || 1, Number(b.h) || 1) * 0.5 + 2.2;
      if (hypot(unit.x - cx, unit.y - cy) <= nearRange && canGarrisonInBuilding(state, unit, b)) {
        garrisonUnit(state, unit, b);
        unit.garrisonTargetId = null;
        unit.targetBuildingId = null;
        unit.playerOrdered = true;
      } else {
        unit.targetBuildingId = b.id;
        unit.garrisonTargetId = b.id;
        unit.targetX = cx;
        unit.targetY = cy;
        unit.action = 'walk';
        unit.playerOrdered = true;
      }
      break;
    }
    case 'stop':
    default: {
      unit.action = 'idle';
      unit.vx = 0;
      unit.vy = 0;
      unit.targetX = null;
      unit.targetY = null;
      unit.waypoints = null;
      unit.waypointIdx = 0;
      unit.targetUnitId = null;
      unit.targetBuildingId = null;
      unit.targetResourceId = null;
      unit.targetDeerId = null;
      unit.playerOrdered = false;
      break;
    }
  }

  delete unit.pathPending;
  delete unit.replanTile;
  if (!skipPath && unit.action === 'walk' && Number.isFinite(unit.targetX) && Number.isFinite(unit.targetY)) {
    planPath(state, unit);
  }
}

/**
 * Plan the walk to the unit's target. In the campaign and multiplayer a search deferred by the
 * per-tick budget is remembered on the unit (saved state) and retried on later ticks.
 */
function planPath(state, u) {
  const path = findCivUnitPath(state, u.x, u.y, u.targetX, u.targetY, {
    domain: getUnitDomain(u),
    factionId: u.factionId,
  });
  if (!path.length) {
    applyOrderToUnit(state, u, { type: 'stop' });
    return;
  }
  // Battle Lab issues its opening orders before `civRts.battleLab` exists, so its armies are
  // known by the faction flag: they keep the old straight-line behaviour (digest goldens).
  if (path.deferred && deterministicCivPaths(state) && !state.civFactions.some((f) => f.battleLab)) {
    u.pathPending = true;
    u.waypoints = null;
    u.waypointIdx = 0;
  } else {
    delete u.pathPending;
    u.waypoints = path;
    u.waypointIdx = 0;
    if (deterministicCivPaths(state) && !path.deferred) {
      const last = path[path.length - 1];
      if (last && Number.isFinite(last.x) && Number.isFinite(last.y)) {
        u.targetX = last.x;
        u.targetY = last.y;
      }
    }
  }
}

/**
 * Idempotently initialize Civ+RTS state containers on the game state object.
 * @param {object} state
 * @returns {object}
 */
export function initCivState(state) {
  if (!state || typeof state !== 'object') return state;
  if (!Array.isArray(state.civFactions)) state.civFactions = [];
  if (!Array.isArray(state.civBuildings)) state.civBuildings = [];
  if (!Array.isArray(state.civUnits)) state.civUnits = [];
  if (!Array.isArray(state.civResources)) state.civResources = [];
  if (!Array.isArray(state.civGame)) state.civGame = [];
  if (!Array.isArray(state.civProjectiles)) state.civProjectiles = [];
  if (!Array.isArray(state.civFloatingEvents)) state.civFloatingEvents = [];
  if (!Array.isArray(state.civSelectedUnitIds)) state.civSelectedUnitIds = [];
  if (!Number.isFinite(state.nextCivId) || state.nextCivId < 1) {
    state.nextCivId = 1;
  }
  return state;
}

/**
 * Allocate the next monotonic Civ+RTS entity identifier.
 * @param {object} state
 * @returns {number}
 */
export function allocCivId(state) {
  initCivState(state);
  const id = state.nextCivId;
  state.nextCivId = id + 1;
  return id;
}

/**
 * Find a Civ+RTS faction by ID.
 * @param {object} state
 * @param {string|number} factionId
 * @returns {object|null}
 */
export function getCivFaction(state, factionId) {
  const list = state?.civFactions;
  if (!Array.isArray(list)) return null;
  for (let i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === factionId) return list[i];
  }
  return null;
}

/**
 * Find a Civ+RTS unit by ID.
 * @param {object} state
 * @param {number} unitId
 * @returns {object|null}
 */
export function getCivUnit(state, unitId) {
  if (!Array.isArray(state?.civUnits)) return null;
  return getUnitByIdFast(state, unitId);
}

/** getCivUnit for a command naming `count` units: delegates to the persistent O(1) civRegistry. */
function unitFinder(state, _count) {
  if (!Array.isArray(state?.civUnits)) return () => null;
  return (id) => getUnitByIdFast(state, id);
}

/**
 * Find a Civ+RTS building by ID.
 * @param {object} state
 * @param {number} buildingId
 * @returns {object|null}
 */
export function getCivBuilding(state, buildingId) {
  if (!Array.isArray(state?.civBuildings)) return null;
  return getBuildingByIdFast(state, buildingId);
}

/**
 * Compute population, housing, role, and era-scale statistics for a faction.
 * @param {object} state
 * @param {string|number} factionId
 * @returns {{ population: number, popCap: number, housed: number, homeless: number, civilianCount: number, militaryCount: number, idleVillagers: number, popScale: number }}
 */
export function computeFactionPopStats(state, factionId) {
  const faction = getCivFaction(state, factionId);
  const units = Array.isArray(state?.civUnits) ? state.civUnits : [];

  let population = 0;
  let housed = 0;
  let homeless = 0;
  let civilianCount = 0;
  let militaryCount = 0;
  let idleVillagers = 0;

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.factionId !== factionId || u.action === 'dead') continue;
    population++;
    const isCiv = isCivilianRole(u.role);
    if (isCiv) {
      civilianCount++;
      if (u.homeBuildingId != null) {
        housed++;
      } else {
        homeless++;
      }
      if (u.action === 'idle' && !u.insideBuildingId) {
        idleVillagers++;
      }
    } else {
      militaryCount++;
      if (u.homeBuildingId != null) {
        housed++;
      }
    }
  }

  const popCap = recomputeFactionPopCap(state, factionId);
  const era = faction ? getEraSafe(faction.eraIndex || 0) : null;
  const popScale = Number(era?.popScale) > 0 ? Number(era.popScale) : 1;

  return {
    population,
    popCap,
    housed,
    homeless,
    civilianCount,
    militaryCount,
    idleVillagers,
    popScale,
  };
}

/**
 * Find a completed residential building belonging to `factionId` with open resident slots.
 * @param {object} state
 * @param {string|number} factionId
 * @returns {object|null}
 */
export function findAvailableHousing(state, factionId) {
  const buildings = state?.civBuildings;
  if (!Array.isArray(buildings)) return null;

  let best = null;
  let bestCount = Infinity;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.factionId !== factionId || !b.completed || b.hp <= 0) continue;
    const maxRes = Number(b.maxResidents) || 0;
    if (maxRes <= 0) continue;
    const count = Array.isArray(b.residentIds) ? b.residentIds.length : 0;
    if (count < maxRes && count < bestCount) {
      best = b;
      bestCount = count;
    }
  }
  return best;
}

/**
 * Assign a unit as a resident of a residential building (hut/house).
 * @param {object} state
 * @param {object} unit
 * @param {object} building
 * @returns {boolean}
 */
export function assignResidentToHut(state, unit, building) {
  if (!unit || !building) return false;
  const maxRes = Number(building.maxResidents) || 0;
  if (maxRes <= 0) return false;
  if (!Array.isArray(building.residentIds)) building.residentIds = [];

  if (unit.homeBuildingId === building.id) {
    if (!building.residentIds.includes(unit.id)) {
      if (building.residentIds.length >= maxRes) return false;
      building.residentIds.push(unit.id);
    }
    return true;
  }

  if (building.residentIds.length >= maxRes) return false;
  if (unit.homeBuildingId != null) {
    detachUnitFromHome(state, unit);
  }
  building.residentIds.push(unit.id);
  unit.homeBuildingId = building.id;
  return true;
}

/** A captured building starts empty: what its old owner had ordered must not cost the new one anything. */
export function clearProduction(building) {
  delete building.rallyPoint;
  if (Array.isArray(building.trainQueue)) building.trainQueue.length = 0;
  if (Array.isArray(building.craftQueue)) building.craftQueue.length = 0;
  if (building.craftJob) building.craftJob = null;
  if (building.autoQueueTypeId) building.autoQueueTypeId = null;
}

/**
 * Spawn a new Civ+RTS unit, assigning housing automatically if civilian.
 * @param {object} state
 * @param {{ factionId: string|number, typeId: string, x: number, y: number, homeBuildingId?: number|null, producer?: object }} spec
 * @returns {object|null}
 */
export function spawnCivUnit(state, { factionId, typeId, x, y, homeBuildingId = null, producer = null, unarmed = false, withEquipment = false }) {
  initCivState(state);
  if (state.civLan && getCivFaction(state, factionId)?.defeatedTick != null) return null; // out is out: its queues and wonders bring nobody back

  let aliveCount = 0;
  let factionAlive = 0;
  for (let i = 0; i < state.civUnits.length; i++) {
    const u = state.civUnits[i];
    if (u && u.action !== 'dead') {
      aliveCount++;
      if (u.factionId === factionId) factionAlive++;
    }
  }
  if (aliveCount >= simUnitCap(state)) return null;
  if (state.civLan && factionAlive >= factionUnitCap(state, factionId)) return null;

  const def = lookupById(CIV_UNIT_BY_ID, typeId);
  const role =
    def?.role ??
    (typeId === 'villager' || typeId === 'worker' || typeId === 'citizen'
      ? 'civilian'
      : 'military');
  const maxHp = Number(def?.hp ?? def?.maxHp) || 50;
  const id = allocCivId(state);

  const unit = {
    id,
    factionId,
    typeId,
    role,
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
    vx: 0,
    vy: 0,
    hp: maxHp,
    maxHp,
    action: 'idle',
    dir: 0,
    animTick: 0,
    animPhase: 0,
    targetX: null,
    targetY: null,
    targetUnitId: null,
    targetBuildingId: null,
    targetResourceId: null,
    targetDeerId: null,
    homeBuildingId: null,
    workBuildingId: null,
    insideBuildingId: null,
    vehicleId: null,
    transit: null,
    carryType: null,
    carryAmt: 0,
    attackCooldown: 0,
    forceMove: false,
    retaliating: false,
    lastHitTick: -1,
    lastAttackerId: null,
    wakeOffset: computeWakeOffset(id),
    selected: false,
    deadTicks: 0,
    stance: 'aggressive',
    postX: Number.isFinite(x) ? x : 0,
    postY: Number.isFinite(y) ? y : 0,
    supplied: true,
    orderQueue: [],
    waypointIdx: 0,
    playerOrdered: false,
    equipment: (unarmed || withEquipment) ? { weapon: null, clothes: null, armor: null, tool: null, basket: null } : null,
    unarmed: Boolean(unarmed),
    equipBuildingId: null,
  };

  snapLandUnitToLand(state, unit);
  state.civUnits.push(unit);
  noteUnitSpawn(state, unit);

  if (homeBuildingId != null) {
    const home = getCivBuilding(state, homeBuildingId);
    if (home) assignResidentToHut(state, unit, home);
  } else if (isCivilianRole(role)) {
    const hut = findAvailableHousing(state, factionId);
    if (hut) assignResidentToHut(state, unit, hut);
  }

  if (producer) finishProduction(state, producer, unit);
  return unit;
}

/**
 * Place a Civ+RTS building and update the owning faction's population cap.
 * @param {object} state
 * @param {{ factionId: string|number, typeId: string, x: number, y: number, completed?: boolean }} spec
 * @returns {object}
 */
const WALL_OR_GATE_IDS = new Set(['palisade_wall', 'palisade_gate', 'mudbrick_wall', 'wall_gate', 'stone_wall', 'gatehouse']);

/** Which way a gate centred on (x, y) should run: along the wall line it stands in or touches. */
export function inferGateOrientation(state, x, y, factionId = null) {
  const blds = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
  const gx = Math.floor(Number(x) || 0);
  const gy = Math.floor(Number(y) || 0);
  let alongX = 0;
  let alongY = 0;
  for (let i = 0; i < blds.length; i++) {
    const b = blds[i];
    if (!b || (Number(b.hp) || 0) <= 0 || !WALL_OR_GATE_IDS.has(b.typeId)) continue;
    if (factionId != null && b.factionId !== factionId) continue;
    const bx = Math.floor(Number(b.x) || 0);
    const by = Math.floor(Number(b.y) || 0);
    const dx = Math.max(bx - gx, 0, gx - (bx + ((b.w | 0) || 1) - 1));
    const dy = Math.max(by - gy, 0, gy - (by + ((b.h | 0) || 1) - 1));
    if (dy === 0 && dx > 0 && dx <= 2) alongX += 3 - dx;
    else if (dx === 0 && dy > 0 && dy <= 2) alongY += 3 - dy;
  }
  return alongY > alongX ? 'y' : 'x';
}

export function placeCivBuilding(state, { factionId, typeId, x, y, completed = false, orientation = null }) {
  initCivState(state);

  const def = lookupById(CIV_BUILDING_BY_ID, typeId);
  let w = Math.max(1, Math.floor(Number(def?.w ?? def?.width ?? def?.footprint?.w) || 2));
  let h = Math.max(1, Math.floor(Number(def?.h ?? def?.height ?? def?.footprint?.h) || 2));
  if (typeId === 'palisade_gate') ({ w, h } = gateFootprint(orientation));
  const maxHp = Number(def?.hp ?? def?.maxHp) || 200;
  const buildWork = Number(def?.buildWork ?? def?.buildTime) || 60;
  const maxResidents = Number(def?.maxResidents ?? def?.housing ?? def?.popCap ?? def?.popBonus) || 0;
  const bx = Number.isFinite(x) ? x : 0;
  const by = Number.isFinite(y) ? y : 0;
  const isDone = Boolean(completed);

  const building = {
    id: allocCivId(state),
    factionId,
    typeId,
    x: bx,
    y: by,
    w,
    h,
    orientation: orientation === 'x' || orientation === 'y' ? orientation : null,
    hp: isDone ? maxHp : Math.max(1, Math.round(maxHp * 0.15)),
    maxHp,
    completed: isDone,
    buildProgress: isDone ? buildWork : 0,
    buildWork,
    residentIds: [],
    maxResidents,
    trainQueue: [],
    rallyX: bx + w * 0.5,
    rallyY: by + h + 1,
  };

  state.civBuildings.push(building);
  invalidateCivPathCache(state);
  recomputeFactionPopCap(state, factionId);

  if (isDone && maxResidents > 0) {
    for (let i = 0; i < state.civUnits.length; i++) {
      if (building.residentIds.length >= maxResidents) break;
      const u = state.civUnits[i];
      if (
        u &&
        u.factionId === factionId &&
        u.action !== 'dead' &&
        isCivilianRole(u.role) &&
        u.homeBuildingId == null
      ) {
        assignResidentToHut(state, u, building);
      }
    }
  }

  return building;
}

/**
 * Return true if `stockpile` contains at least the amounts specified in `cost`.
 * @param {object} stockpile
 * @param {object|null|undefined} cost
 * @returns {boolean}
 */
export function canAffordCost(stockpile, cost) {
  if (!cost || typeof cost !== 'object') return true;
  if (!stockpile || typeof stockpile !== 'object') return false;
  const keys = Object.keys(cost);
  for (let i = 0; i < keys.length; i++) {
    const res = keys[i];
    const needed = Number(cost[res]) || 0;
    if (needed > 0 && (Number(stockpile[res]) || 0) < needed) {
      return false;
    }
  }
  return true;
}

/**
 * Deduct `cost` from `stockpile` if affordable. Returns true on success.
 * @param {object} stockpile
 * @param {object|null|undefined} cost
 * @returns {boolean}
 */
export function spendCost(stockpile, cost) {
  if (!canAffordCost(stockpile, cost)) return false;
  if (!cost || typeof cost !== 'object') return true;
  const keys = Object.keys(cost);
  for (let i = 0; i < keys.length; i++) {
    const res = keys[i];
    const needed = Number(cost[res]) || 0;
    if (needed > 0) {
      stockpile[res] = (Number(stockpile[res]) || 0) - needed;
    }
  }
  return true;
}

/**
 * Queue a unit for training at a completed building after validating era, tech, cost, and popCap.
 * @param {object} state
 * @param {number} buildingId
 * @param {string} typeId
 * @returns {{ ok: boolean, reason?: string, entry?: { typeId: string, remainingTicks: number, totalTicks: number } }}
 */
export function trainCivUnit(state, buildingId, typeId) {
  initCivState(state);
  const building = getCivBuilding(state, buildingId);
  if (!building || !building.completed || building.hp <= 0) {
    return { ok: false, reason: 'invalid_building' };
  }

  const faction = getCivFaction(state, building.factionId);
  if (!faction) {
    return { ok: false, reason: 'unknown_faction' };
  }

  const def = lookupById(CIV_UNIT_BY_ID, typeId);
  if (!def) return { ok: false, reason: 'unknown_unit' };
  if (def.battleLabOnly) return { ok: false, reason: 'battle_lab_only' };
  if ((state.civLan || hasAgeCap(state)) && !trainableUnitIds(building.typeId).includes(typeId)) return { ok: false, reason: 'wrong_building' };
  // Battle Lab, mass war and skirmishes from older saves do not lock units by age and technology.
  const unified = campaignMatch(state) || Boolean(state.civLan) || hasAgeCap(state);
  const reqEra = def.eraIndex ?? (unified ? CIV_ERA_BY_ID[def.eraId]?.index : null) ?? def.era;
  if (typeof reqEra === 'number' && (faction.eraIndex || 0) < reqEra) {
    return { ok: false, reason: 'era_locked' };
  }
  const reqTech = (unified ? def.techReq : null) ?? def.requiresTech ?? def.requiredTech ?? def.tech ?? null;
  if (reqTech && (!Array.isArray(faction.unlockedTechs) || !faction.unlockedTechs.includes(reqTech))) {
    return { ok: false, reason: 'tech_locked', tech: reqTech };
  }

  const isTrainingGround =
    campaignMatch(state) &&
    typeId !== 'villager' &&
    def.role !== 'civilian' &&
    (building.typeId === 'barracks' ||
      building.typeId === 'archery_range' ||
      building.typeId === 'chariot_stable' ||
      building.typeId === 'chariot_yard' ||
      building.typeId === 'gunsmith_armory');

  let recruit = null;
  if (isTrainingGround) {
    // Barracks is a real training ground: enlist a living villager from your Huts to walk in and train!
    const cx = (Number(building.x) || 0) + (Number(building.w) || 2) * 0.5;
    const cy = (Number(building.y) || 0) + (Number(building.h) || 2) * 0.5;
    const alreadyEnlisted = new Set();
    for (const b of state.civBuildings || []) {
      for (const q of b?.trainQueue || []) {
        if (q?.recruitUnitId != null) alreadyEnlisted.add(q.recruitUnitId);
      }
    }
    let bestScore = Infinity;
    for (const cand of state.civUnits || []) {
      if (!cand || cand.factionId !== faction.id || cand.typeId !== 'villager') continue;
      if (cand.action === 'dead' || cand.hp <= 0 || cand.action === 'enlist') continue;
      if (cand.insideBuildingId != null || cand.embarkedIn != null) continue;
      if (alreadyEnlisted.has(cand.id)) continue;
      const dist = hypot((cand.x || 0) - cx, (cand.y || 0) - cy);
      // Strongly prefer idle, unordered villagers so active builders/gatherers aren't disrupted first
      const penalty = (cand.action === 'idle' ? 0 : 40) + (cand.playerOrdered ? 80 : 0);
      if (dist + penalty < bestScore) {
        bestScore = dist + penalty;
        recruit = cand;
      }
    }
    if (!recruit) {
      return { ok: false, reason: 'no_villager_recruit' };
    }
  } else {
    const popStats = computeFactionPopStats(state, faction.id);
    const { queued: queuedForFaction } = countUnitsAndQueued(state, faction.id);
    if (popStats.population + queuedForFaction >= popStats.popCap) {
      return { ok: false, reason: 'pop_cap' };
    }
    if (!hasUnitRoom(state, faction.id)) return { ok: false, reason: 'faction_cap' };

    const { alive: totalAlive, queued: totalQueued } = countUnitsAndQueued(state, null);
    if (totalAlive + (state.civLan ? totalQueued : queuedForFaction) >= simUnitCap(state)) {
      return { ok: false, reason: 'sim_cap' };
    }
  }

  const isCampaign = campaignMatch(state);
  const animalNeed = isCampaign ? livestockNeed(typeId) : null;
  if (animalNeed) {
    for (const [kind, required] of Object.entries(animalNeed)) {
      const have = livestockCount(faction, kind);
      if (have < required) {
        return { ok: false, reason: 'missing_livestock', kind, required, have };
      }
    }
  }

  const cost = def?.cost ?? { food: 30 };
  if (!spendCost(faction.stockpile, cost)) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  let livestockUsed = null;
  if (animalNeed) {
    const stock = ensureFactionLivestock(faction);
    livestockUsed = {};
    for (const [kind, required] of Object.entries(animalNeed)) {
      stock[kind] = Math.max(0, stock[kind] - required);
      livestockUsed[kind] = required;
    }
  }

  const totalTicks = Math.max(1, Math.round(Number(def?.trainTicks ?? def?.trainTime) || 40));
  const entry = recruit
    ? { typeId, remainingTicks: totalTicks, totalTicks, recruitUnitId: recruit.id, arrived: false }
    : { typeId, remainingTicks: totalTicks, totalTicks };
  if (livestockUsed) entry.livestockUsed = livestockUsed;
  if (recruit) {
    const cx = (Number(building.x) || 0) + (Number(building.w) || 2) * 0.5;
    const cy = (Number(building.y) || 0) + (Number(building.h) || 2) * 0.5;
    recruit.action = 'enlist';
    recruit.enlistBuildingId = building.id;
    recruit.enlistTypeId = typeId;
    recruit.targetX = cx;
    recruit.targetY = cy;
    recruit.targetUnitId = null;
    recruit.targetBuildingId = null;
    recruit.targetResourceId = null;
    recruit.treeTileX = null;
    recruit.treeTileY = null;
    recruit.waypoints = null;
    recruit.waypointIdx = 0;
    recruit.playerOrdered = false;
    recruit.forceMove = false;
  }
  if (!Array.isArray(building.trainQueue)) building.trainQueue = [];
  building.trainQueue.push(entry);
  return { ok: true, entry, recruitUnitId: recruit?.id ?? null };
}

/**
 * Cancel a queued training entry, refunding its resource cost and any reserved livestock,
 * and releasing an enlisted villager recruit back to idle.
 */
export function cancelCivUnitTraining(state, buildingId, index = -1) {
  const building = getCivBuilding(state, buildingId);
  if (!building || !Array.isArray(building.trainQueue) || building.trainQueue.length === 0) {
    return { ok: false, reason: 'empty_queue' };
  }
  const idx = index < 0 ? building.trainQueue.length - 1 : index;
  if (idx < 0 || idx >= building.trainQueue.length) {
    return { ok: false, reason: 'invalid_index' };
  }
  const [entry] = building.trainQueue.splice(idx, 1);
  const faction = getCivFaction(state, building.factionId);
  const def = entry ? lookupById(CIV_UNIT_BY_ID, entry.typeId) : null;
  if (faction) {
    const cost = def?.cost ?? { food: 30 };
    if (faction.stockpile && cost) {
      for (const [k, v] of Object.entries(cost)) {
        const amt = Number(v) || 0;
        if (amt > 0) faction.stockpile[k] = (Number(faction.stockpile[k]) || 0) + amt;
      }
    }
    if (entry?.livestockUsed) refundLivestock(faction, entry.livestockUsed);
  }
  if (entry?.recruitUnitId != null) {
    const recruit = getCivUnit(state, entry.recruitUnitId);
    if (recruit && recruit.action === 'enlist') {
      recruit.action = 'idle';
      recruit.enlistBuildingId = null;
      recruit.enlistTypeId = null;
      recruit.insideBuildingId = null;
      recruit.targetX = null;
      recruit.targetY = null;
    }
  }
  return { ok: true, entry };
}

/**
 * Set a building's unit spawn rally point.
 * @param {object} state
 * @param {number} buildingId
 * @param {number} rx
 * @param {number} ry
 * @returns {boolean}
 */
export function setBuildingRally(state, buildingId, rx, ry) {
  const building = getCivBuilding(state, buildingId);
  if (!building || !Number.isFinite(rx) || !Number.isFinite(ry)) return false;
  building.rallyX = rx;
  building.rallyY = ry;
  return true;
}

/** Only completed producers and buildings with occupants can send units. */
export function canRallyBuilding(b) {
  return !!b && b.hp > 0 && b.completed !== false &&
    !!(trainableUnitIds(b.typeId).length || b.typeId === 'wonder_terracotta_army' || b.residentIds?.length || b.garrisonIds?.length);
}

// A resource can run out while the training queue is still working. March there instead.
function sendToRally(state, point, units) {
  const resource = point.resourceId != null && state.civResources?.find(r => r?.id === point.resourceId && r.amount > 0);
  const gather = [], move = [];
  for (const u of units) {
    if (resource && u.typeId === 'villager') gather.push(u.id);
    else move.push(u.id);
  }
  if (gather.length) issueUnitOrder(state, gather, { type: 'gather', resourceId: resource.id });
  if (move.length) issueUnitOrder(state, move, { type: 'move', x: point.x, y: point.y });
}

function finishProduction(state, building, unit) {
  unit.producerBuildingId = building.id;
  if (building.rallyPoint) sendToRally(state, building.rallyPoint, [unit]);
}

/** Dispatch the building's own units and remember the order for subsequent recruits, not the spawn door. */
export function setBuildingRallyPoint(state, buildingId, x, y, target = {}) {
  const b = getCivBuilding(state, buildingId);
  if (!canRallyBuilding(b) || !Number.isFinite(x) || !Number.isFinite(y)) return false;
  const maxW = state.map?.width > 0 ? state.map.width - 0.5 : Infinity;
  const maxH = state.map?.height > 0 ? state.map.height - 0.5 : Infinity;
  const point = { x: Math.max(0.5, Math.min(maxW, x)), y: Math.max(0.5, Math.min(maxH, y)) };
  const resource = target.resourceId != null
    ? state.civResources?.find(r => r?.id === target.resourceId)
    : Number.isInteger(target.treeTileX) && Number.isInteger(target.treeTileY)
      ? materializeTreeResource(state, target.treeTileX, target.treeTileY) : null;
  if (resource?.amount > 0) {
    point.resourceId = resource.id;
    point.x = resource.tileX ?? resource.x;
    point.y = resource.tileY ?? resource.y;
  }
  b.rallyPoint = point;
  const garrison = new Set(b.garrisonIds);
  const units = (state.civUnits || []).filter(u => {
    if (!u || u.factionId !== b.factionId || u.hp <= 0 || u.action === 'dead' || u.enlistBuildingId != null ||
        u.embarkedIn != null || u.action === 'riding' || u.ridingSplineVehicleId != null) return false;
    if (u.insideBuildingId != null && u.action !== 'sleep') return u.insideBuildingId === b.id && garrison.has(u.id);
    return u.homeBuildingId === b.id || u.producerBuildingId === b.id || u.workBuildingId === b.id;
  });
  if (garrison.size) ungarrisonBuilding(state, b);
  sendToRally(state, point, units);
  return true;
}

/**
 * Compute a deterministic formation offset (dx, dy) for unit index `idx` of `count`
 * oriented along `heading` (radians).
 * Supports 'line', 'wedge', 'box', and 'scattered'.
 * @param {string} formation
 * @param {number} idx
 * @param {number} count
 * @param {number} heading
 * @returns {{ dx: number, dy: number }}
 */
function computeFormationOffset(formation, idx, count, heading) {
  if (count <= 1) return { dx: 0, dy: 0 };
  const spacing = 1.25;
  let localForward = 0;
  let localRight = 0;

  if (formation === 'line') {
    localForward = 0;
    localRight = (idx - (count - 1) * 0.5) * spacing;
  } else if (formation === 'wedge') {
    if (idx === 0) {
      localForward = 0;
      localRight = 0;
    } else {
      const rank = Math.floor((idx + 1) / 2);
      const side = idx % 2 === 1 ? -1 : 1;
      localForward = -rank * spacing;
      localRight = side * rank * spacing;
    }
  } else if (formation === 'scattered') {
    const goldenAngle = 2.399963229728653;
    const angle = idx * goldenAngle;
    const radius = spacing * 1.15 * Math.sqrt(idx + 0.5);
    localForward = cos(angle) * radius;
    localRight = sin(angle) * radius;
  } else {
    // Default 'box' formation
    const cols = Math.ceil(Math.sqrt(count));
    const rows = Math.ceil(count / cols);
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    localForward = -(row - (rows - 1) * 0.5) * spacing;
    localRight = (col - (cols - 1) * 0.5) * spacing;
  }

  const cosH = cos(heading);
  const sinH = sin(heading);
  return {
    dx: localForward * cosH - localRight * sinH,
    dy: localForward * sinH + localRight * cosH,
  };
}

/**
 * Issue an RTS command to one or more units.
 * Supports order.type: 'move', 'gather', 'build', 'attack', 'attack_move', 'stop', 'return_home', 'hunt' (order.deerId).
 * When multiple units receive a 'move' or 'attack_move' order, applies clean formation offsets
 * (order.formation: 'line' | 'wedge' | 'box' | 'scattered', default 'box') around (order.x, order.y).
 * @param {object} state
 * @param {number[]} unitIds
 * @param {object} order
 * @returns {number} Number of units that received the order.
 */
export function issueUnitOrder(state, unitIds, order) {
  if (!state || !order || typeof order.type !== 'string' || !unitIds) return 0;
  const ids = Array.isArray(unitIds) ? unitIds : Array.from(unitIds);

  const validUnits = [];
  const find = unitFinder(state, ids.length);
  for (let i = 0; i < ids.length; i++) {
    const unit = find(ids[i]);
    if (!unit || unit.action === 'dead') continue;
    validUnits.push(unit);
  }
  if (validUnits.length === 0) return 0;

  const orderX = Number.isFinite(order.x) ? order.x : order.targetX;
  const orderY = Number.isFinite(order.y) ? order.y : order.targetY;
  const useFormation =
    validUnits.length > 1 &&
    (order.type === 'move' || order.type === 'attack_move') &&
    Number.isFinite(orderX) &&
    Number.isFinite(orderY);

  let heading = 0, cx = 0, cy = 0; // direction of travel and centre of the squad
  const formation = UNIT_FORMATIONS.includes(order.formation) ? order.formation : 'box';
  if (useFormation) {
    let sumX = 0;
    let sumY = 0;
    for (let i = 0; i < validUnits.length; i++) {
      sumX += validUnits[i].x;
      sumY += validUnits[i].y;
    }
    cx = sumX / validUnits.length;
    cy = sumY / validUnits.length;
    const dx = orderX - cx;
    const dy = orderY - cy;
    if (dx * dx + dy * dy > 1e-4) {
      heading = atan2(dy, dx);
    }
  }

  // Class-sorted closest-slot assignment (0 A.D. Formation.js:730-897)
  // Front tier: melee/cavalry/armor; mid tier: ranged/archer/siege; back tier: civilian/support.
  let assignedOffsets = null;
  let sharedWaypoints = null;
  if (useFormation) {
    const n = validUnits.length;
    const slots = new Array(n);
    for (let i = 0; i < n; i++) {
      const off = computeFormationOffset(formation, i, n, heading);
      slots[i] = { dx: off.dx, dy: off.dy, fwd: off.dx * cos(heading) + off.dy * sin(heading), used: false };
    }
    // Sort slots front-to-back so heavier/melee units take front rows.
    slots.sort((a, b) => b.fwd - a.fwd);
    assignedOffsets = new Array(n);

    if (n <= 64) {
      const unitTier = (u) => {
        const d = CIV_UNIT_BY_ID[u.typeId];
        const r = u.role || d?.role || '';
        if (r === 'civilian' || u.typeId === 'shaman' || u.typeId === 'monk' || u.typeId === 'general' || u.typeId === 'chieftain' || u.typeId === 'supply_wagon') return 2;
        if (r === 'ranged' || r === 'siege' || d?.unitClass === 'ranged' || (Number(d?.range) || 0) >= 2.5) return 1;
        return 0;
      };
      const indices = new Array(n);
      for (let i = 0; i < n; i++) indices[i] = i;
      indices.sort((ia, ib) => {
        const ta = unitTier(validUnits[ia]);
        const tb = unitTier(validUnits[ib]);
        if (ta !== tb) return ta - tb;
        return (Number(validUnits[ia].id) || 0) - (Number(validUnits[ib].id) || 0);
      });
      // Partition slots sequentially per tier, then pick the unused slot closest to the unit's place in the squad
      // as it stands now. (Measured from afar, the first units would take the near slots and block the rest.)
      let slotCursor = 0;
      let startIdx = 0;
      while (startIdx < n) {
        const tier = unitTier(validUnits[indices[startIdx]]);
        let endIdx = startIdx + 1;
        while (endIdx < n && unitTier(validUnits[indices[endIdx]]) === tier) endIdx++;
        const sliceStart = slotCursor;
        const sliceEnd = Math.min(n, slotCursor + (endIdx - startIdx));
        for (let k = startIdx; k < endIdx; k++) {
          const ui = indices[k];
          const u = validUnits[ui];
          let bestS = -1;
          let bestD2 = Infinity;
          for (let s = sliceStart; s < sliceEnd; s++) {
            if (slots[s].used) continue;
            const ddx = slots[s].dx - (u.x - cx);
            const ddy = slots[s].dy - (u.y - cy);
            const d2 = ddx * ddx + ddy * ddy;
            if (d2 < bestD2) { bestD2 = d2; bestS = s; }
          }
          if (bestS >= 0) {
            slots[bestS].used = true;
            assignedOffsets[ui] = slots[bestS];
          } else {
            assignedOffsets[ui] = slots[ui];
          }
        }
        slotCursor = sliceEnd;
        startIdx = endIdx;
      }
    } else {
      for (let i = 0; i < n; i++) assignedOffsets[i] = slots[i];
    }

    // Shared group pathing: compute 1 leader path for the whole squad when >= 3 same-domain units move far.
    if (n >= 3 && !order.queue) {
      let sumX = 0, sumY = 0;
      const dom0 = getUnitDomain(validUnits[0]);
      let sameDom = dom0 !== 'air';
      for (let i = 0; i < n; i++) {
        sumX += validUnits[i].x;
        sumY += validUnits[i].y;
        if (sameDom && getUnitDomain(validUnits[i]) !== dom0) sameDom = false;
      }
      if (sameDom) {
        const gcx = sumX / n;
        const gcy = sumY / n;
        if (hypot(orderX - gcx, orderY - gcy) > 3.0) {
          const groupPath = findCivUnitPath(state, gcx, gcy, orderX, orderY, {
            domain: dom0,
            factionId: validUnits[0].factionId,
            snapToReachable: true,
          });
          if (Array.isArray(groupPath) && groupPath.length > 0 && !groupPath.deferred) {
            // Without its last point: from there each unit goes to his own slot. Through the common centre
            // the squad would jam.
            sharedWaypoints = groupPath.slice(0, -1);
          }
        }
      }
    }
  }

  for (let i = 0; i < validUnits.length; i++) {
    const unit = validUnits[i];
    if (!Array.isArray(unit.orderQueue)) unit.orderQueue = [];

    let unitOrder = order;
    if (useFormation && assignedOffsets[i]) {
      const off = assignedOffsets[i];
      unitOrder = {
        ...order,
        x: orderX + off.dx,
        y: orderY + off.dy,
      };
    }

    if (unitOrder.queue && unit.action !== 'idle') {
      unit.orderQueue.push({ ...unitOrder, queue: false });
      unit.playerOrdered = true;
    } else {
      unit.orderQueue.length = 0;
      applyOrderToUnit(state, unit, unitOrder, Boolean(sharedWaypoints));
      if (sharedWaypoints && (unit.action === 'walk' || unit.action === 'attack')) {
        // Assign shared immutable waypoint array with per-unit cursor (zero waypoint cloning!).
        unit.waypoints = sharedWaypoints;
        unit.waypointIdx = 0;
        delete unit.pathPending;
      }
    }
  }
  return validUnits.length;
}

/**
 * Set the combat stance ('aggressive', 'defensive', or 'stand_ground') for one or more units.
 * Anchors postX/postY to each unit's current position for defensive/stand-ground behavior.
 * @param {object} state
 * @param {number[]} unitIds
 * @param {'aggressive'|'defensive'|'stand_ground'} stance
 * @returns {number} Number of units updated.
 */
export function setUnitStance(state, unitIds, stance) {
  if (!state || !unitIds || !UNIT_STANCES.includes(stance)) return 0;
  const ids = Array.isArray(unitIds) ? unitIds : Array.from(unitIds);
  let count = 0;
  const find = unitFinder(state, ids.length);

  for (let i = 0; i < ids.length; i++) {
    const unit = find(ids[i]);
    if (!unit || unit.action === 'dead') continue;
    unit.stance = stance;
    unit.postX = unit.x;
    unit.postY = unit.y;
    if (
      stance === 'stand_ground' &&
      unit.action === 'walk' &&
      (unit.targetUnitId != null || unit.targetBuildingId != null)
    ) {
      unit.action = 'idle';
      unit.vx = 0;
      unit.vy = 0;
      unit.targetX = null;
      unit.targetY = null;
    }
    count++;
  }
  return count;
}

/**
 * Set the tactical formation (`'line'`, `'wedge'`, `'box'`, or `'scattered'`) for one or more units.
 * @param {object} state
 * @param {number[]} unitIds
 * @param {'line'|'wedge'|'box'|'scattered'} formation
 * @returns {number} Number of units updated.
 */
export function setUnitFormation(state, unitIds, formation) {
  if (!state || !unitIds || !UNIT_FORMATIONS.includes(formation)) return 0;
  const ids = Array.isArray(unitIds) ? unitIds : Array.from(unitIds);
  let count = 0;
  const find = unitFinder(state, ids.length);
  for (let i = 0; i < ids.length; i++) {
    const unit = find(ids[i]);
    if (!unit || unit.action === 'dead') continue;
    unit.formation = formation;
    count++;
  }
  return count;
}

/**
 * Begin researching a technology for a faction after validating era, prerequisites, and cost.
 * @param {object} state
 * @param {string|number} factionId
 * @param {string} techId
 * @returns {{ ok: boolean, reason?: string, activeResearch?: { techId: string, progress: number, required: number } }}
 */
export function startCivResearch(state, factionId, techId) {
  const faction = getCivFaction(state, factionId);
  if (!faction) return { ok: false, reason: 'unknown_faction' };

  if (campaignMatch(state)) {
    const project = campaignTechById.get(techId);
    if (!project) return { ok: false, reason: 'unknown_tech' };
    const status = campaignResearchStatus(state, faction, project);
    if (!status.ok) return status;
    let effectiveCost = project.cost;
    const techCostMult = getFactionTechGateMods(faction).techCostMult;
    if (techCostMult > 0 && techCostMult < 1 && project.cost && typeof project.cost === 'object') {
      effectiveCost = {};
      for (const [k, v] of Object.entries(project.cost)) {
        effectiveCost[k] = typeof v === 'number' && v > 0 ? Math.max(1, Math.round(v * techCostMult)) : v;
      }
    }
    if (!spendCost(faction.stockpile, effectiveCost)) return { ok: false, reason: 'insufficient_resources' };
    faction.activeResearch = { techId, progress: 0, required: project.durationDays * TICKS_PER_DAY };
    return { ok: true, activeResearch: faction.activeResearch };
  }

  const tech = lookupById(CIV_TECH_BY_ID, techId);
  if (!tech) return { ok: false, reason: 'unknown_tech' };
  if (CIV_ERA_BY_ID[tech.eraId]?.index > lastEraIndex(state)) return { ok: false, reason: 'era_locked' };

  if (!Array.isArray(faction.unlockedTechs)) faction.unlockedTechs = [];
  if (faction.unlockedTechs.includes(techId)) {
    return { ok: false, reason: 'already_unlocked' };
  }

  const reqEra = tech.eraIndex ?? tech.era;
  if (typeof reqEra === 'number' && (faction.eraIndex || 0) < reqEra) {
    return { ok: false, reason: 'era_locked' };
  }

  const prereqs = Array.isArray(tech.requires)
    ? tech.requires
    : Array.isArray(tech.prereqs)
      ? tech.prereqs
      : [];
  for (let i = 0; i < prereqs.length; i++) {
    if (!faction.unlockedTechs.includes(prereqs[i])) {
      return { ok: false, reason: 'missing_prereq' };
    }
  }

  let researchCostMult = 1.0;
  if (Array.isArray(state?.civBuildings)) {
    for (let i = 0; i < state.civBuildings.length; i++) {
      const b = state.civBuildings[i];
      if (
        b &&
        b.factionId === faction.id &&
        b.typeId === 'wonder_versailles' &&
        b.completed &&
        (b.hp === undefined || (Number(b.hp) || 0) > 0)
      ) {
        researchCostMult = 0.75;
        break;
      }
    }
  }

  if (tech.cost && typeof tech.cost === 'object') {
    let effectiveCost = tech.cost;
    if (researchCostMult < 1 && Number(tech.cost.science) > 0) {
      effectiveCost = {
        ...tech.cost,
        science: Math.max(1, Math.round(Number(tech.cost.science) * researchCostMult)),
      };
    }
    if (!spendCost(faction.stockpile, effectiveCost)) {
      return { ok: false, reason: 'insufficient_resources' };
    }
  }

  const rawRequired = Math.max(
    1,
    Number(tech.scienceCost ?? tech.rpCost ?? tech.researchCost) || 50,
  );
  const required = researchCostMult < 1 ? Math.max(1, Math.round(rawRequired * researchCostMult)) : rawRequired;
  faction.activeResearch = {
    techId,
    progress: 0,
    required,
  };
  return { ok: true, activeResearch: faction.activeResearch };
}

/**
 * Advance a faction to the next era if requirements and costs are met.
 * @param {object} state
 * @param {string|number} factionId
 * @returns {{ ok: boolean, reason?: string, eraIndex?: number, eraId?: string, era?: object }}
 */
/**
 * Evaluate whether `faction` satisfies `nextEra`'s tech gate (`requiredTechs` numeric
 * threshold counting unlocked techs in current/prior eras, plus any explicit `requiresTechs` IDs).
 * @param {object} faction
 * @param {object} nextEra
 * @returns {{ ok: boolean, required: number, have: number }}
 */
export function checkEraTechGate(faction, nextEra) {
  const unlocked = Array.isArray(faction?.unlockedTechs) ? faction.unlockedTechs : [];
  const currentEraIdx = Number(faction?.eraIndex) || 0;

  if (Array.isArray(nextEra?.requiresTechs)) {
    for (let i = 0; i < nextEra.requiresTechs.length; i++) {
      if (!unlocked.includes(nextEra.requiresTechs[i])) {
        return { ok: false, required: nextEra.requiresTechs.length, have: unlocked.length };
      }
    }
  }

  const required = Math.max(0, Number(nextEra?.requiredTechs) || 0);
  if (required <= 0) {
    return { ok: true, required: 0, have: unlocked.length };
  }

  const seen = new Set();
  let have = 0;
  for (let i = 0; i < unlocked.length; i++) {
    const techId = unlocked[i];
    if (!techId || seen.has(techId)) continue;
    seen.add(techId);
    const techDef = lookupById(CIV_TECH_BY_ID, techId);
    if (!techDef) {
      have++;
      continue;
    }
    let techEraIdx = currentEraIdx;
    if (typeof techDef.eraIndex === 'number') {
      techEraIdx = techDef.eraIndex;
    } else if (typeof techDef.eraId === 'string') {
      const idx = Array.isArray(CIV_ERAS) ? CIV_ERAS.findIndex((e) => e && e.id === techDef.eraId) : -1;
      if (idx >= 0) techEraIdx = idx;
    }
    if (techEraIdx <= currentEraIdx) {
      have++;
    }
  }

  return { ok: have >= required, required, have };
}

export function advanceCivEra(state, factionId, opts = {}) {
  initCivState(state);
  const faction = getCivFaction(state, factionId);
  if (!faction) return { ok: false, reason: 'unknown_faction' };

  const nextIndex = (Number(faction.eraIndex) || 0) + 1;
  const nextEra = getEraSafe(nextIndex);
  if (!nextEra || nextIndex > lastEraIndex(state)) return { ok: false, reason: 'max_era' };

  const ignoreTechGate = Boolean(opts && (opts.ignoreTechGate || opts.free));
  if (!ignoreTechGate) {
    const gate = checkEraTechGate(faction, nextEra);
    if (!gate.ok) {
      return { ok: false, reason: 'missing_tech', required: gate.required, have: gate.have };
    }
  }

  const cost = nextEra.advanceCost ?? nextEra.cost ?? null;
  if (!opts?.free && cost && !spendCost(faction.stockpile, cost)) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  faction.eraIndex = nextIndex;
  faction.eraId = nextEra.id ?? `era_${nextIndex}`;

  pushFloatingEvent(state, {
    type: 'era',
    factionId: faction.id,
    text: nextEra.name ?? faction.eraId,
    x: Number.isFinite(faction.capitalX) ? faction.capitalX : 0,
    y: Number.isFinite(faction.capitalY) ? faction.capitalY : 0,
    ttl: 90,
  });

  return {
    ok: true,
    eraIndex: faction.eraIndex,
    eraId: faction.eraId,
    era: nextEra,
  };
}

/**
 * Combine a multiplier bonus that may be expressed either as an additive delta (e.g. 0.25)
 * or a multiplicative factor (e.g. 1.25).
 * @param {number} current
 * @param {number} val
 * @returns {number}
 */
function applyMultiplierBonus(current, val) {
  if (!Number.isFinite(val) || val === 0) return current;
  if (val > 1) return current * val;
  return current + val;
}

/**
 * Aggregate all unlocked technology multipliers and armor bonuses for a faction.
 * @param {object} state
 * @param {string|number} factionId
 * @returns {{ gatherSpeedMult: number, buildSpeedMult: number, moveSpeedMult: number, attackMult: number, armorBonus: number, scienceRateMult: number }}
 */
export { getFactionTechModifiers };

export function getFactionTechMultipliers(state, factionId) {
  const result = {
    gatherSpeedMult: 1,
    buildSpeedMult: 1,
    moveSpeedMult: 1,
    attackMult: 1,
    armorBonus: 0,
    scienceRateMult: 1,
  };

  const faction = getCivFaction(state, factionId);
  if (!faction || !Array.isArray(faction.unlockedTechs)) return result;

  for (let i = 0; i < faction.unlockedTechs.length; i++) {
    const tech = lookupById(CIV_TECH_BY_ID, faction.unlockedTechs[i]);
    const eff = tech?.effects ?? tech?.multipliers ?? tech?.bonuses;
    if (!eff || typeof eff !== 'object') continue;

    if (typeof eff.gatherSpeedMult === 'number') {
      result.gatherSpeedMult = applyMultiplierBonus(result.gatherSpeedMult, eff.gatherSpeedMult);
    }
    if (typeof eff.buildSpeedMult === 'number') {
      result.buildSpeedMult = applyMultiplierBonus(result.buildSpeedMult, eff.buildSpeedMult);
    }
    if (typeof eff.moveSpeedMult === 'number') {
      result.moveSpeedMult = applyMultiplierBonus(result.moveSpeedMult, eff.moveSpeedMult);
    }
    if (typeof eff.attackMult === 'number') {
      result.attackMult = applyMultiplierBonus(result.attackMult, eff.attackMult);
    }
    if (typeof eff.armorBonus === 'number') {
      result.armorBonus += eff.armorBonus;
    }
    if (typeof eff.scienceRateMult === 'number') {
      result.scienceRateMult = applyMultiplierBonus(result.scienceRateMult, eff.scienceRateMult);
    }
  }

  return result;
}

/**
 * Compute center coordinates of a building footprint.
 * @param {object} b
 * @returns {{ x: number, y: number }}
 */
function getBuildingCenter(b) {
  return {
    x: (Number(b.x) || 0) + (Number(b.w) || 2) * 0.5,
    y: (Number(b.y) || 0) + (Number(b.h) || 2) * 0.5,
  };
}

/**
 * Check whether `unitFactionId` can trade with a hub owned by `hubFactionId`
 * (same faction, or allied / bilateral trade pact in `state.civDiplomacy`).
 * @param {object} state
 * @param {number|string} unitFactionId
 * @param {number|string} hubFactionId
 * @returns {boolean}
 */
function canTradeWithHub(state, unitFactionId, hubFactionId) {
  if (unitFactionId === hubFactionId) return true;
  const dip = state?.civDiplomacy;
  if (!dip || typeof dip !== 'object') return false;
  const a = String(unitFactionId);
  const b = String(hubFactionId);
  const key = a < b ? `${a}:${b}` : `${b}:${a}`;
  const rec = dip[key] ?? dip[`${a}:${b}`] ?? dip[`${b}:${a}`] ?? null;
  if (!rec || typeof rec !== 'object') return false;
  return rec.state === 'alliance' || rec.tradePact === true;
}

/**
 * Return true if `factionId` has an allied/trade-pact partner OR a completed `wonder_colossus`.
 * @param {object} state
 * @param {number|string} factionId
 * @returns {boolean}
 */
function hasTradeBonus(state, factionId) {
  const buildings = state?.civBuildings;
  if (Array.isArray(buildings)) {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (
        b &&
        b.factionId === factionId &&
        b.typeId === 'wonder_colossus' &&
        b.completed &&
        (Number(b.hp) || 0) > 0
      ) {
        return true;
      }
    }
  }
  const dip = state?.civDiplomacy;
  if (dip && typeof dip === 'object') {
    const fStr = String(factionId);
    const keys = Object.keys(dip);
    for (let i = 0; i < keys.length; i++) {
      const rec = dip[keys[i]];
      if (!rec || typeof rec !== 'object') continue;
      const involves =
        rec.factionA === factionId ||
        rec.factionB === factionId ||
        String(rec.factionA) === fStr ||
        String(rec.factionB) === fStr;
      if (involves && (rec.state === 'alliance' || rec.tradePact === true)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Find the best pair of distinct accessible trade hubs (`market` or `civic_center`,
 * preferring markets and longer route distances) for a `trade_cart`.
 * @param {object} state
 * @param {object} unit
 * @returns {{ from: object, to: object } | null}
 */
function findBestTradeHubPair(state, unit) {
  const buildings = state?.civBuildings;
  if (!Array.isArray(buildings)) return null;

  const hubs = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || !b.completed || (Number(b.hp) || 0) <= 0) continue;
    if (b.typeId !== 'market' && b.typeId !== 'civic_center') continue;
    if (!canTradeWithHub(state, unit.factionId, b.factionId)) continue;
    hubs.push(b);
  }
  if (hubs.length < 2) return null;

  let bestA = null;
  let bestB = null;
  let bestScore = -Infinity;

  for (let i = 0; i < hubs.length; i++) {
    const a = hubs[i];
    const ca = getBuildingCenter(a);
    for (let j = i + 1; j < hubs.length; j++) {
      const b = hubs[j];
      const cb = getBuildingCenter(b);
      const dist = hypot(cb.x - ca.x, cb.y - ca.y);
      const marketBonus =
        (a.typeId === 'market' ? 1000 : 0) + (b.typeId === 'market' ? 1000 : 0);
      const allyBonus =
        a.factionId !== unit.factionId || b.factionId !== unit.factionId ? 250 : 0;
      const score = marketBonus + allyBonus + dist;
      if (score > bestScore) {
        bestScore = score;
        bestA = a;
        bestB = b;
      }
    }
  }

  if (!bestA || !bestB) return null;
  const ca = getBuildingCenter(bestA);
  const cb = getBuildingCenter(bestB);
  const da = hypot(ca.x - unit.x, ca.y - unit.y);
  const db = hypot(cb.x - unit.x, cb.y - unit.y);
  return da <= db ? { from: bestA, to: bestB } : { from: bestB, to: bestA };
}

/**
 * Assign or resume a shuttle route for an idle `trade_cart`.
 * @param {object} state
 * @param {object} u
 */
function assignTradeCartRoute(state, u) {
  let fromHub = u.tradeRoute?.fromId != null ? getCivBuilding(state, u.tradeRoute.fromId) : null;
  let toHub = u.tradeRoute?.toId != null ? getCivBuilding(state, u.tradeRoute.toId) : null;

  const validHub = (b) =>
    b &&
    b.completed &&
    (Number(b.hp) || 0) > 0 &&
    (b.typeId === 'market' || b.typeId === 'civic_center') &&
    canTradeWithHub(state, u.factionId, b.factionId);

  if (!validHub(fromHub) || !validHub(toHub) || fromHub.id === toHub.id) {
    const pair = findBestTradeHubPair(state, u);
    if (!pair) return;
    fromHub = pair.from;
    toHub = pair.to;
    u.tradeRoute = {
      fromId: fromHub.id,
      toId: toHub.id,
      leg: 'outbound',
      goldEarned: Number(u.tradeRoute?.goldEarned) || 0,
    };
  }

  const targetHub = u.tradeRoute.leg === 'return' ? fromHub : toHub;
  const center = getBuildingCenter(targetHub);
  u.targetBuildingId = targetHub.id;
  u.targetX = center.x;
  u.targetY = center.y;
  u.waypoints = null;
  u.waypointIdx = 0;
  u.action = 'walk';
  u.playerOrdered = false;
}

/**
 * Advance all Civ+RTS units, building training queues, research progress, day/night
 * civilian routines, and cleanup for one simulation tick.
 * @param {object} state
 */
/**
 * Return true if `scholar` is within 6 tiles of a completed friendly
 * `monastery`, `research_hall`, or `wonder_supercollider`.
 * @param {object} state
 * @param {object} scholar
 * @returns {boolean}
 */
function hasScholarCampusBonus(state, scholar) {
  const buildings = state?.civBuildings;
  if (!Array.isArray(buildings) || !scholar) return false;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (
      !b ||
      b.factionId !== scholar.factionId ||
      !b.completed ||
      (Number(b.hp) || 0) <= 0 ||
      !SCHOLAR_CAMPUS_BUILDINGS.has(b.typeId)
    ) {
      continue;
    }
    const center = getBuildingCenter(b);
    if (hypot(center.x - scholar.x, center.y - scholar.y) <= SCHOLAR_CAMPUS_RADIUS) {
      return true;
    }
  }
  return false;
}

/** Faction tech modifiers, cached for the current tick. */
function getTechMods(ctx, factionId) {
  let tm = ctx.techMods.get(factionId);
  if (!tm) {
    tm = getFactionTechModifiers(getCivFaction(ctx.state, factionId));
    ctx.techMods.set(factionId, tm);
  }
  return tm;
}

/** Faction tech multipliers, cached for the current tick. */
function getMults(ctx, factionId) {
  let m = ctx.mults.get(factionId);
  if (!m) {
    m = getFactionTechMultipliers(ctx.state, factionId);
    ctx.mults.set(factionId, m);
  }
  return m;
}

/** Advance the head of a building's training queue, training an enlisted villager or spawning a new settler. */
function advanceTrainingQueue(state, b) {
  if (!Array.isArray(b.trainQueue) || b.trainQueue.length === 0) return;
  const head = b.trainQueue[0];
  const cx = (Number(b.x) || 0) + (Number(b.w) || 2) * 0.5;
  const cy = (Number(b.y) || 0) + (Number(b.h) || 2) * 0.5;

  // Barracks / Training Ground path: wait for the enlisted villager to walk into the building!
  if (head.recruitUnitId != null) {
    const recruit = (state.civUnits || []).find((x) => x && x.id === head.recruitUnitId);
    if (!recruit || recruit.action === 'dead' || recruit.hp <= 0) {
      b.trainQueue.shift();
      if (head.livestockUsed) {
        const faction = getCivFaction(state, b.factionId);
        if (faction) refundLivestock(faction, head.livestockUsed);
      }
      return;
    }
    if (!head.arrived) {
      if (hypot((recruit.x || 0) - cx, (recruit.y || 0) - cy) <= 3.2) {
        head.arrived = true;
        recruit.insideBuildingId = b.id;
        recruit.vx = 0;
        recruit.vy = 0;
        recruit.targetX = null;
        recruit.targetY = null;
      } else {
        recruit.action = 'enlist';
        recruit.targetX = cx;
        recruit.targetY = cy;
        return;
      }
    }
    head.remainingTicks -= 1;
    if (head.remainingTicks <= 0) {
      b.trainQueue.shift();
      const sx = Number.isFinite(b.rallyX) ? b.rallyX : cx;
      const sy = Number.isFinite(b.rallyY) ? b.rallyY : (Number(b.y) || 0) + (Number(b.h) || 2) + 1;
      const uDef = lookupById(CIV_UNIT_BY_ID, head.typeId);
      const newMaxHp = Number(uDef?.hp ?? uDef?.maxHp) || 55;
      // Convert the villager into the specific trained unit (unarmed until equipped at Workshop/Armory)
      detachUnitFromHome(state, recruit);
      recruit.typeId = head.typeId;
      invalidateCivRegistry(state);
      recruit.role = uDef?.role || 'infantry';
      recruit.maxHp = newMaxHp;
      recruit.hp = newMaxHp;
      recruit.insideBuildingId = null;
      recruit.enlistBuildingId = null;
      recruit.enlistTypeId = null;
      recruit.action = 'idle';
      recruit.x = sx;
      recruit.y = sy;
      recruit.postX = sx;
      recruit.postY = sy;
      recruit.carryType = null;
      recruit.carryAmt = 0;
      recruit.equipment = { weapon: null, clothes: recruit.equipment?.clothes || null, armor: null, tool: null, basket: null };
      recruit.unarmed = true;
      snapLandUnitToLand(state, recruit);
      finishProduction(state, b, recruit);
    }
    return;
  }

  head.remainingTicks -= 1;
  if (head.remainingTicks <= 0) {
    b.trainQueue.shift();
    const sx = Number.isFinite(b.rallyX) ? b.rallyX : cx;
    const sy = Number.isFinite(b.rallyY) ? b.rallyY : (Number(b.y) || 0) + (Number(b.h) || 2) + 1;
    const isCampaign = campaignMatch(state);
    const uDef = lookupById(CIV_UNIT_BY_ID, head.typeId);
    const isCombatSpawn = Boolean(uDef && uDef.role !== 'civilian');
    spawnCivUnit(state, {
      producer: b,
      factionId: b.factionId,
      typeId: head.typeId,
      x: sx,
      y: sy,
      unarmed: isCampaign && isCombatSpawn,
      withEquipment: isCampaign,
    });
  }
}

/** Add a building's science and compute output to the tick's faction totals. */
function accumulateBuildingOutput(ctx, b) {
  const { scienceByFaction, computeByFaction } = ctx;
  const bDef = lookupById(CIV_BUILDING_BY_ID, b.typeId);
  let sciRate = Number(bDef?.sciencePerTick) || 0;
  if (sciRate === 0) {
    if (b.typeId === 'research_hall') sciRate = 0.25;
    else if (b.typeId === 'civic_center') sciRate = 0.08;
  }
  if (sciRate > 0) {
    scienceByFaction.set(b.factionId, (scienceByFaction.get(b.factionId) || 0) + sciRate);
  }

  let compRate = Number(bDef?.computePerTick) || 0;
  if (compRate === 0) {
    if (b.typeId === 'research_hall') compRate = 0.35;
    else if (b.typeId === 'civic_center') compRate = 0.15;
    else if (b.typeId === 'wonder_supercollider') compRate = 0.8;
  }
  if (compRate > 0) {
    computeByFaction.set(b.factionId, (computeByFaction.get(b.factionId) || 0) + compRate);
  }
}

/** Training queues, sabotage stun and building science/compute. */
function tickBuildingProduction(ctx) {
  const { state } = ctx;
  for (let i = 0; i < state.civBuildings.length; i++) {
    const b = state.civBuildings[i];
    if (!b || !b.completed || b.hp <= 0) continue;
    const isSabotaged =
      Number.isFinite(b.sabotagedUntilTick) &&
      (Number.isFinite(state.tick) ? state.tick : 0) < b.sabotagedUntilTick;
    if (isSabotaged) {
      b.productionStunTicks = Math.max(0, b.sabotagedUntilTick - (Number(state.tick) || 0));
      continue;
    }
    if (b.productionStunTicks) b.productionStunTicks = 0;

    advanceTrainingQueue(state, b);
    accumulateBuildingOutput(ctx, b);
  }
}

/** Steady science & compute generation from active Scholar specialists. */
function accumulateScholarOutput(ctx) {
  const { state, scienceByFaction, computeByFaction } = ctx;
  for (let i = 0; i < state.civUnits.length; i++) {
    const u = state.civUnits[i];
    if (!u || u.typeId !== 'scholar' || u.action === 'dead' || u.action === 'sleep' || u.hp <= 0 || u.embarkedIn != null) {
      continue;
    }
    const sDef = lookupById(CIV_UNIT_BY_ID, u.typeId);
    const campusMult = hasScholarCampusBonus(state, u) ? SCHOLAR_CAMPUS_MULT : 1;
    const scholarSci = (Number(sDef?.sciencePerTick) || 0.2) * campusMult;
    if (scholarSci > 0) {
      scienceByFaction.set(u.factionId, (scienceByFaction.get(u.factionId) || 0) + scholarSci);
    }
    const scholarComp = Number(sDef?.computePerTick) || 0.25;
    if (scholarComp > 0) {
      computeByFaction.set(u.factionId, (computeByFaction.get(u.factionId) || 0) + scholarComp);
    }
  }
}

/** Apply one faction's science and Era 6+ compute gain to its stockpile and active research. */
function applyFactionScience(ctx, f) {
  if (!f.stockpile || typeof f.stockpile !== 'object') {
    f.stockpile = { wood: 0, food: 0, stone: 0, gold: 0, iron: 0, oil: 0, science: 0, compute: 0 };
  }
  if (!Number.isFinite(f.stockpile.compute)) {
    f.stockpile.compute = Number(f.stockpile.compute) || 0;
  }

  const sciMult = getMults(ctx, f.id).scienceRateMult * getTechMods(ctx, f.id).scienceRateMult;
  const unlocked = Array.isArray(f.unlockedTechs) ? f.unlockedTechs : [];
  const computeEligible =
    (Number(f.eraIndex) || 0) >= 6 ||
    unlocked.includes('semiconductors') ||
    unlocked.includes('cloud_computing');
  if (computeEligible) {
    const baseComp = ctx.computeByFaction.get(f.id) || 0;
    if (baseComp > 0) {
      f.stockpile.compute = (Number(f.stockpile.compute) || 0) + baseComp * sciMult;
    }
  }

  const baseSci = ctx.scienceByFaction.get(f.id) || 0;
  const timed = campaignMatch(ctx.state);
  if (baseSci <= 0 && !timed) return;

  const gateResearchMult = timed ? getFactionTechGateMods(f).researchMult : 1;
  const gain = baseSci * sciMult * gateResearchMult;
  // Later wonders still consume science. Stone/Bronze projects need time, not Ideas.
  if (!timed || f.eraIndex >= 2) f.stockpile.science = (Number(f.stockpile.science) || 0) + gain;

  if (f.activeResearch) {
    f.activeResearch.progress += timed ? gateResearchMult : gain;
    if (f.activeResearch.progress >= f.activeResearch.required) {
      const completedId = f.activeResearch.techId;
      grantFactionTech(ctx.state, f.id, completedId);
      const techDef = timed ? campaignTechById.get(completedId) : lookupById(CIV_TECH_BY_ID, completedId);
      pushFloatingEvent(ctx.state, {
        type: 'tech',
        factionId: f.id,
        text: techDef?.name ?? completedId,
        x: Number.isFinite(f.capitalX) ? f.capitalX : 0,
        y: Number.isFinite(f.capitalY) ? f.capitalY : 0,
        ttl: 90,
      });
      f.activeResearch = null;
      ctx.mults.delete(f.id);
      ctx.techMods.delete(f.id);
    }
  }
}

/** Trickle crafted-goods revenue from an active Iron Smith. */
function tickIronSmith(ctx, u) {
  const { state } = ctx;
  if (u.typeId === 'iron_smith' && u.action !== 'sleep') {
    const smithFaction = getCivFaction(state, u.factionId);
    if (smithFaction) {
      if (!smithFaction.stockpile || typeof smithFaction.stockpile !== 'object') {
        smithFaction.stockpile = { wood: 0, food: 0, stone: 0, gold: 0, iron: 0, oil: 0, science: 0, compute: 0 };
      }
      const sDef = lookupById(CIV_UNIT_BY_ID, u.typeId);
      const gatherMult = getMults(ctx, u.factionId).gatherSpeedMult * getTechMods(ctx, u.factionId).gatherRateMult;
      const goldGain = (Number(sDef?.goldPerTick) || 0.14) * gatherMult;
      const ironGain = (Number(sDef?.ironPerTick) || 0.08) * gatherMult;
      smithFaction.stockpile.gold = (Number(smithFaction.stockpile.gold) || 0) + goldGain;
      smithFaction.stockpile.iron = (Number(smithFaction.stockpile.iron) || 0) + ironGain;
      if (u.animTick > 0 && u.animTick % 180 === 0) {
        pushFloatingEvent(state, {
          type: 'trade',
          factionId: u.factionId,
          text: '+' + Math.round(goldGain * 180) + 'g +' + Math.round(ironGain * 180) + 'Fe',
          x: u.x,
          y: u.y,
          ttl: 45,
        });
      }
    }
  }
}

/** Periodic research indicator for active Scholars (science itself is applied per faction). */
function showScholarProgress(ctx, u) {
  const { state } = ctx;
  if (u.typeId === 'scholar' && u.action !== 'sleep' && u.animTick > 0 && u.animTick % 200 === 0) {
    const sDef = lookupById(CIV_UNIT_BY_ID, u.typeId);
    const campusMult = hasScholarCampusBonus(state, u) ? SCHOLAR_CAMPUS_MULT : 1;
    const sciGain = (Number(sDef?.sciencePerTick) || 0.2) * campusMult * getMults(ctx, u.factionId).scienceRateMult * getTechMods(ctx, u.factionId).scienceRateMult;
    pushFloatingEvent(state, {
      type: 'tech',
      factionId: u.factionId,
      text: '+' + Math.round(sciGain * 200) + ' sci',
      x: u.x,
      y: u.y,
      ttl: 45,
    });
  }
}

/**
 * Night half of the civilian routine: go home and sleep.
 * @returns {boolean} true when the unit is finished for this tick
 */
function sleepAtNight(state, u) {
  if (u.insideBuildingId != null) {
    u.action = 'sleep';
    u.vx = 0;
    u.vy = 0;
    return true;
  }
  const home = u.homeBuildingId != null ? getCivBuilding(state, u.homeBuildingId) : null;
  if (home && home.completed && home.hp > 0) {
    const hx = home.x + home.w * 0.5;
    const hy = home.y + home.h * 0.5;
    const distHome = hypot(hx - u.x, hy - u.y);
    if (distHome <= 1.2) {
      u.insideBuildingId = home.id;
      u.x = hx;
      u.y = hy;
      u.vx = 0;
      u.vy = 0;
      u.targetX = null;
      u.targetY = null;
      u.action = 'sleep';
      return true;
    }
    u.targetX = hx;
    u.targetY = hy;
    u.targetBuildingId = home.id;
    u.action = 'walk';
  } else {
    u.action = 'sleep';
    u.vx = 0;
    u.vy = 0;
    return true;
  }

  return false;
}

/** Morning half of the civilian routine: leave home and become idle. */
function wakeUp(state, u) {
  if (u.insideBuildingId != null) {
    const home = getCivBuilding(state, u.insideBuildingId);
    if (home) {
      u.x = home.x + home.w * 0.5;
      u.y = home.y + home.h + 0.5;
    }
    u.insideBuildingId = null;
  }
  u.action = 'idle';
}

/** Request an A* path when the unit has none and its target is far. */
function requestPathIfFar(state, u) {
  const wpIdx = u.waypointIdx || 0;
  const hasWp = Array.isArray(u.waypoints) && wpIdx < u.waypoints.length;
  if (u.pathPending || (!hasWp && hypot(u.targetX - u.x, u.targetY - u.y) > 3)) {
    planPath(state, u);
  }
}

/** Re-plan when the next leg of a held path has become impassable (once per offending tile). */
function replanIfBlocked(ctx, u) {
  const { state } = ctx;
  const wps = u.waypoints;
  const wpIdx = u.waypointIdx || 0;
  const wp = Array.isArray(wps) && wpIdx < wps.length ? wps[wpIdx] : null;
  if (!wp) return;
  const bIndex = ctx.buildingIndex || (ctx.buildingIndex = (Array.isArray(state.civBuildings) && state.civBuildings.length > 0 ? rebuildBuildingIndex(state) : null));
  const tile = blockedTileAhead(state, u, wp.x, wp.y, u.targetX, u.targetY, getUnitDomain(u), bIndex);
  if (tile >= 0 && tile !== u.replanTile) {
    u.replanTile = tile;
    planPath(state, u);
  }
}

/** Leg finished at a trade hub: pay out and turn around, or drop a broken route. */
function completeTradeLeg(ctx, u, uDef) {
  const { state } = ctx;
  const fromHub = getCivBuilding(state, u.tradeRoute.fromId);
  const toHub = getCivBuilding(state, u.tradeRoute.toId);
  if (fromHub && toHub && fromHub.hp > 0 && toHub.hp > 0) {
    const ca = getBuildingCenter(fromHub);
    const cb = getBuildingCenter(toHub);
    const routeDist = hypot(cb.x - ca.x, cb.y - ca.y);
    const tradeGate = campaignMatch(state) ? getFactionTechGateMods(getCivFaction(state, u.factionId)) : null;
    const tradeGateMult = tradeGate ? (tradeGate.tradePayoutMult * tradeGate.tradeIncomeMult) : 1;
    const shuttleMult = (Number(uDef?.tradePayoutMult) || 1.0) * getTechMods(ctx, u.factionId).tradePayoutMult * tradeGateMult;
    let gold = Math.round((15 + Math.min(45, Math.round(routeDist * 1.5))) * shuttleMult);
    if (hasTradeBonus(state, u.factionId)) {
      gold = Math.round(gold * 1.25);
    }
    const foodYield = uDef?.tradeFoodWoodYield ? Math.max(6, Math.round(gold * 0.45)) : 0;
    const woodYield = uDef?.tradeFoodWoodYield ? Math.max(5, Math.round(gold * 0.35)) : 0;
    const faction = getCivFaction(state, u.factionId);
    if (faction) {
      if (!faction.stockpile || typeof faction.stockpile !== 'object') {
        faction.stockpile = { wood: 0, food: 0, stone: 0, gold: 0, iron: 0, oil: 0, science: 0, compute: 0 };
      }
      faction.stockpile.gold = (Number(faction.stockpile.gold) || 0) + gold;
      if (foodYield > 0) {
        faction.stockpile.food = (Number(faction.stockpile.food) || 0) + foodYield;
      }
      if (woodYield > 0) {
        faction.stockpile.wood = (Number(faction.stockpile.wood) || 0) + woodYield;
      }
    }
    u.tradeRoute.goldEarned = (Number(u.tradeRoute.goldEarned) || 0) + gold;
    pushFloatingEvent(state, {
      type: 'trade',
      factionId: u.factionId,
      text: uDef?.tradeFoodWoodYield ? `+${gold}g +${foodYield}f +${woodYield}w` : `+${gold}g`,
      x: u.x,
      y: u.y,
      ttl: 45,
    });
    u.tradeRoute.leg = u.tradeRoute.leg === 'outbound' ? 'return' : 'outbound';
    const nextHub = u.tradeRoute.leg === 'outbound' ? toHub : fromHub;
    const nextCenter = getBuildingCenter(nextHub);
    u.targetBuildingId = nextHub.id;
    u.targetX = nextCenter.x;
    u.targetY = nextCenter.y;
    u.waypoints = null;
    u.waypointIdx = 0;
    u.action = 'walk';
    u.playerOrdered = false;
  } else {
    u.targetBuildingId = null;
    u.tradeRoute = null;
    u.action = 'idle';
    u.playerOrdered = false;
  }
}

/** Arrived at `targetBuildingId`: trade, build, sleep or idle. */
function arriveAtBuilding(ctx, u, uDef) {
  const { state, hour } = ctx;
  const tb = getCivBuilding(state, u.targetBuildingId);
  if (
    TRADE_SHUTTLE_UNIT_TYPES.has(u.typeId) &&
    u.tradeRoute &&
    tb &&
    tb.completed &&
    tb.hp > 0 &&
    (tb.id === u.tradeRoute.toId || tb.id === u.tradeRoute.fromId)
  ) {
    completeTradeLeg(ctx, u, uDef);
    return;
  }

  if (u.garrisonTargetId != null && tb && tb.id === u.garrisonTargetId) {
    u.garrisonTargetId = null;
    u.targetBuildingId = null;
    if (!garrisonUnit(state, u, tb)) {
      u.action = 'idle';
      u.playerOrdered = false;
    }
    return;
  }

  if (tb && !tb.completed && tb.hp > 0) {
    u.action = 'build';
  } else if (
    tb &&
    tb.completed &&
    tb.id === u.homeBuildingId &&
    isNightHour(hour + (u.wakeOffset || 0))
  ) {
    u.insideBuildingId = tb.id;
    u.action = 'sleep';
    u.playerOrdered = false;
  } else {
    u.targetBuildingId = null;
    u.action = 'idle';
    u.playerOrdered = false;
  }
}

function arriveAtResource(state, u) {
  const res = state.civResources.find((r) => r && r.id === u.targetResourceId) ?? null;
  if (res && res.amount > 0) {
    u.action = gatherActionForResource(res.type);
  } else {
    u.targetResourceId = null;
    u.action = 'idle';
    u.playerOrdered = false;
  }
}

function arriveAtUnit(state, u) {
  const targetUnit = getCivUnit(state, u.targetUnitId);
  if (targetUnit && targetUnit.action !== 'dead') {
    u.action = 'attack';
  } else {
    u.targetUnitId = null;
    u.action = 'idle';
    u.playerOrdered = false;
  }
}

function arriveAtDeer(state, u) {
  // Arrived at the deer's (moving) stale position: keep hunting —
  // tickCivGathering re-steps toward the live deer each tick.
  const deerList = Array.isArray(state.civGame) ? state.civGame : [];
  const deer = deerList.find((d) => d && d.id === u.targetDeerId) ?? null;
  if (deer && deer.state !== 'dead' && deer.hp > 0) {
    u.action = 'walk';
  } else {
    u.targetDeerId = null;
    u.action = 'idle';
    u.playerOrdered = false;
  }
}

/** The unit reached its final destination: pick the follow-up action. */
function arriveAtTarget(ctx, u, uDef) {
  const { state } = ctx;
  u.vx = 0;
  u.vy = 0;
  u.targetX = null;
  u.targetY = null;

  if (u.targetBuildingId != null) {
    arriveAtBuilding(ctx, u, uDef);
  } else if (u.targetResourceId != null) {
    arriveAtResource(state, u);
  } else if (u.targetUnitId != null) {
    arriveAtUnit(state, u);
  } else if (u.targetDeerId != null) {
    arriveAtDeer(state, u);
  } else if (Array.isArray(u.orderQueue) && u.orderQueue.length > 0) {
    const nextOrder = u.orderQueue.shift();
    applyOrderToUnit(state, u, nextOrder);
  } else if (u.targetJobId != null) {
    // U1a: arrived at a job's stand point; civGathering flips to 'build' on the next tick while in range.
    u.action = 'walk';
  } else {
    u.action = 'idle';
    u.playerOrdered = Boolean(u.holdSpot);
    u.attackMove = false;
    u.forceMove = false;
  }
}

/** Take only the x or only the y part of a blocked step, the longer one first. */
export function slideAlongShore(state, u, sx, sy) {
  const parts = Math.abs(sx) > Math.abs(sy) ? [[sx, 0], [0, sy]] : [[0, sy], [sx, 0]];
  for (const [px, py] of parts) {
    if (Math.abs(px) + Math.abs(py) < 1e-3 || !isLandFootDry(state, u.x + px, u.y + py)) continue;
    u.x += px;
    u.y += py;
    return true;
  }
  return false;
}

/** Movement toward targetX/targetY (with A* waypoints for longer paths) and 8-direction facing (0..7). */
function moveUnit(ctx, u) {
  const { state } = ctx;
  const uDef = lookupById(CIV_UNIT_BY_ID, u.typeId);
  const baseRoadMult = getSplineRoadSpeedMultiplier(state, u.x, u.y, u);
  // Building membership is fixed for the movement pass. Transit still checks live HP and diplomacy.
  const gates = ctx.gates ??= state.civBuildings.filter(b => b?.typeId === 'gatehouse');
  const gateSpeed = gates.length ? getGatehouseTransitEffect(state, u.x, u.y, u.factionId, gates).speedMult : 1;
  const isCamp = campaignMatch(state);
  const uFaction = isCamp ? getCivFaction(state, u.factionId) : null;
  const techGate = isCamp ? getFactionTechGateMods(uFaction) : null;
  const roadSpeedMult = (techGate && baseRoadMult > 1) ? baseRoadMult * techGate.roadSpeedMult : baseRoadMult;
  let extraMoveMult = 1;
  if (isCamp) {
    if (u.role === 'naval' && techGate.navalSpeedMult > 1) extraMoveMult *= techGate.navalSpeedMult;
    else if (u.role !== 'civilian' && u.role !== 'naval' && techGate.armyMarchSpeedMult > 1) {
      extraMoveMult *= techGate.armyMarchSpeedMult;
    }
    const nowTick = Number.isFinite(state.tick) ? state.tick : 0;
    extraMoveMult *= getUnitSkillSpeedMult(uFaction, u, nowTick);
  }
  const speed = (Number(uDef?.speed) || 0.14) * getMults(ctx, u.factionId).moveSpeedMult * roadSpeedMult * gateSpeed * extraMoveMult;

  requestPathIfFar(state, u);
  replanIfBlocked(ctx, u);
  // Wait for a deferred search instead of walking straight at whatever lies between.
  // Enlisting recruits (`enlist`) and gear-seekers (`equip`) share 'walk' movement semantics,
  // so they must not be treated as non-walking while `moveUnit` was entered for them.
  if (u.pathPending) return;
  if (u.action !== 'walk' && u.action !== 'enlist' && u.action !== 'equip') return;

  let stepX = u.targetX;
  let stepY = u.targetY;
  let usingWaypoint = false;
  let wpIdx = u.waypointIdx || 0;
  if (Array.isArray(u.waypoints) && wpIdx < u.waypoints.length) {
    const wp = u.waypoints[wpIdx];
    if (wp && Number.isFinite(wp.x) && Number.isFinite(wp.y)) {
      stepX = wp.x;
      stepY = wp.y;
      usingWaypoint = true;
    } else {
      u.waypointIdx = wpIdx + 1;
    }
  }

  const dx = stepX - u.x;
  const dy = stepY - u.y;
  const dist = hypot(dx, dy);

  // Loaded paths and separation pushes can invalidate even the last short leg.
  const fraction = dist <= speed || dist < 0.05 ? 1 : speed / dist;
  const skipTerrain = isCamp && unitIgnoresTerrain(u, Number.isFinite(state.tick) ? state.tick : 0);
  if (!skipTerrain && deterministicCivPaths(state) && getUnitDomain(u) === 'land' &&
      !isLandFootDry(state, u.x + dx * fraction, u.y + dy * fraction)) {
    u.vx = u.vy = 0;
    // At a shore corner the straight step can clip the water although the leg is open; planning again gives
    // the same leg for ever. Slide along one axis instead.
    if (state.history10k?.techLocks && slideAlongShore(state, u, dx * fraction, dy * fraction)) return;
    planPath(state, u);
    return;
  }
  if (dist <= speed || dist < 0.05) {
    u.x = stepX;
    u.y = stepY;
    if (usingWaypoint) {
      const nextIdx = (u.waypointIdx || 0) + 1;
      if (nextIdx < u.waypoints.length) {
        u.waypointIdx = nextIdx;
        return;
      }
      u.waypoints = null;
      u.waypointIdx = 0;
      if (Number.isFinite(u.targetX) && Number.isFinite(u.targetY) &&
          hypot(u.targetX - u.x, u.targetY - u.y) > 0.25) {
        return;
      }
    }
    arriveAtTarget(ctx, u, uDef);
  } else {
    const nx = dx / dist;
    const ny = dy / dist;
    u.vx = nx * speed;
    u.vy = ny * speed;
    u.x += u.vx;
    u.y += u.vy;
    u.dir = ((Math.round(atan2(ny, nx) / (Math.PI / 4)) % 8) + 8) % 8;
  }
}

/** One unit's whole update. Phases are interleaved per unit, so their order here matters. */
function updateUnit(ctx, u) {
  const { state, hour } = ctx;

  if (u.action === 'dead') {
    u.deadTicks = (u.deadTicks || 0) + 1;
    if (u.deadTicks >= DEAD_UNIT_TTL_TICKS) ctx.hasExpiredDead = true;
    return;
  }

  if (u.hp <= 0) {
    u.action = 'dead';
    u.deadTicks = 0;
    u.vx = 0;
    u.vy = 0;
    u.selected = false;
    u.insideBuildingId = null;
    u.tameAnimalId = null;
    u.tameProgress = 0;
    detachUnitFromHome(state, u);
    return;
  }

  u.animTick = (u.animTick || 0) + 1;
  u.animPhase = (u.animTick % 16) / 16;

  if (u.action === 'riding' || u.action === 'wait_transit' || u.embarkedIn != null) {
    return;
  }

  // Active Trade Shuttle (trade_cart, bullock_cart, merchant_truck) dispatch when idle.
  if (TRADE_SHUTTLE_UNIT_TYPES.has(u.typeId) && u.action === 'idle' && !u.playerOrdered) {
    assignTradeCartRoute(state, u);
  }

  tickIronSmith(ctx, u);
  showScholarProgress(ctx, u);

  // Automatic day/night sleep routine for non-player-ordered civilians (excluding trade shuttles).
  // Enlisting recruits and gear-seekers keep marching to the Barracks/Armory instead of sleeping through training.
  if (!u.playerOrdered && !TRADE_SHUTTLE_UNIT_TYPES.has(u.typeId) && isCivilianRole(u.role) && u.action !== 'enlist' && u.action !== 'equip' && u.action !== 'tame') {
    if (isNightHour(hour + (u.wakeOffset || 0))) {
      if (sleepAtNight(state, u)) return;
    } else if (u.insideBuildingId != null || u.action === 'sleep') {
      wakeUp(state, u);
    }
  }

  if ((u.action === 'walk' || u.action === 'equip' || u.action === 'enlist') && Number.isFinite(u.targetX) && Number.isFinite(u.targetY)) {
    moveUnit(ctx, u);
  }
}

/** Land-unit water guard: no land unit may end a tick on a water tile. */
function keepLandUnitsDry(state) {
  for (let i = 0; i < state.civUnits.length; i++) {
    const gu = state.civUnits[i];
    if (gu && gu.action !== 'dead') snapLandUnitToLand(state, gu);
  }
}

/** Clean up expired dead units. */
function removeExpiredDeadUnits(state) {
  state.civUnits = state.civUnits.filter(
    (u) => u && !(u.action === 'dead' && (u.deadTicks || 0) >= DEAD_UNIT_TTL_TICKS),
  );
}

/** Drop dead or missing units from the selection list. */
function pruneSelection(state) {
  if (state.civSelectedUnitIds.length > 0) {
    const aliveIds = new Set();
    for (let i = 0; i < state.civUnits.length; i++) {
      const u = state.civUnits[i];
      if (u && u.action !== 'dead') aliveIds.add(u.id);
    }
    state.civSelectedUnitIds = state.civSelectedUnitIds.filter((id) => aliveIds.has(id));
  }
}

/** Age and prune floating events (capped at MAX_FLOATING_EVENTS). */
function ageFloatingEvents(state) {
  if (state.civFloatingEvents.length > 0) {
    for (let i = state.civFloatingEvents.length - 1; i >= 0; i--) {
      const evt = state.civFloatingEvents[i];
      if (!evt) {
        state.civFloatingEvents.splice(i, 1);
        continue;
      }
      evt.ttl = (Number.isFinite(evt.ttl) ? evt.ttl : 60) - 1;
      if (evt.ttl <= 0) {
        state.civFloatingEvents.splice(i, 1);
      }
    }
    if (state.civFloatingEvents.length > MAX_FLOATING_EVENTS) {
      state.civFloatingEvents.splice(0, state.civFloatingEvents.length - MAX_FLOATING_EVENTS);
    }
  }
}

export function tickCivUnits(state) {
  initCivState(state);

  // Shared by every helper this tick; allocated once per tick, never per unit.
  const ctx = {
    state,
    hour: getDayHour(state),
    techMods: new Map(),
    mults: new Map(),
    scienceByFaction: new Map(),
    computeByFaction: new Map(),
    hasExpiredDead: false,
    buildingIndex: null,
    gates: null,
  };

  // 1. Building training queues and science generation, then Scholar specialists.
  tickBuildingProduction(ctx);
  accumulateScholarOutput(ctx);

  // 2. Faction stockpiles and active research.
  for (let i = 0; i < state.civFactions.length; i++) {
    const f = state.civFactions[i];
    if (f) applyFactionScience(ctx, f);
  }

  // 3. Per-unit movement, animation, and day/night routines.
  for (let i = 0; i < state.civUnits.length; i++) {
    const u = state.civUnits[i];
    if (u) updateUnit(ctx, u);
  }
  keepLandUnitsDry(state);

  // 4. Dead-unit and selection cleanup.
  if (ctx.hasExpiredDead) removeExpiredDeadUnits(state);
  pruneSelection(state);

  // 5. Floating events.
  ageFloatingEvents(state);
}
