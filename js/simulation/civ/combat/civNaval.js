/**
 * Pure Civ+RTS Naval Transport Embark, Disembark & Passenger Sync module.
 *
 * Zero DOM, zero `performance.now`, zero UI/renderer imports, zero circular imports.
 */

import { CIV_UNIT_BY_ID } from '../../../config/civ/civUnits.js';
import { getCivUnit } from '../units/civUnits.js';
import { areFactionsHostile, getDiplomacyState } from '../ai/civDiplomacy.js';
import { hypot } from '../../core/detMath.js';

export const TRANSPORT_MAX_PASSENGERS = 6;
export const BOARDING_RANGE = 4.5;
export const SUBMARINE_DETECT_RADIUS = 9;
export const SUBMARINE_REVEAL_TICKS = 45;
/** 0 A.D. GarrisonHolder `EjectHealth` ratio: transports below this HP% refuse new boarding. */
export const TRANSPORT_EJECT_HEALTH_PCT = 0.25;

// Reusable module-level scratch buffers (cleared after use; zero per-tick GC in land battles).
const _subsScratch = [];
const _detectorsScratch = [];
const _revealedScratch = new Set();
const _unitByIdScratch = new Map();
const _alivePassengersScratch = [];

function arraysEqual(a, b) {
  if (!Array.isArray(a) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

const SONAR_DETECTOR_UNIT_TYPES = new Set(['destroyer', 'aircraft_carrier', 'spy']);
const SONAR_DETECTOR_BUILDING_TYPES = new Set(['air_defense_turret', 'civic_center']);

const WATER_TERRAINS = new Set(['water', 'deep_water', 'river', 'ocean', 'sea']);

/**
 * Determine whether a unit is a naval or air unit (not eligible for land transport embarkation).
 * @param {object} unit
 * @returns {boolean}
 */
function isNavalOrAirUnit(unit) {
  if (!unit) return true;
  const def = CIV_UNIT_BY_ID[unit.typeId];
  if (def?.domain === 'naval' || def?.domain === 'air') return true;
  if (def?.isNaval || def?.isAir) return true;
  if (unit.role === 'naval' || unit.role === 'air_ai') return true;
  if (unit.isNaval || unit.isAir) return true;
  return false;
}

/**
 * Return true if `(tx, ty)` is a passable non-water land tile on `state.map || state.grid`.
 * Gracefully returns true if the state has no tile grid (e.g. minimal unit-test states).
 * @param {object} state
 * @param {number} tx
 * @param {number} ty
 * @returns {boolean}
 */
function isPassableLandTile(state, tx, ty) {
  const grid = state?.map || state?.grid;
  if (!grid || !Number.isInteger(grid.width) || !Number.isInteger(grid.height)) return true;
  if (tx < 0 || ty < 0 || tx >= grid.width || ty >= grid.height) return false;
  if (!Array.isArray(grid.tiles) || grid.tiles.length === 0) return true;
  const tile = grid.tiles[ty * grid.width + tx];
  if (!tile) return false;
  if (tile.isWater) return false;
  if (typeof tile.terrain === 'string' && WATER_TERRAINS.has(tile.terrain)) return false;
  const buildings = state?.civBuildings;
  if (Array.isArray(buildings)) {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || (Number(b.hp) || 0) <= 0) continue;
      const bx = Math.floor(Number(b.x) || 0);
      const by = Math.floor(Number(b.y) || 0);
      const bw = Math.max(1, Math.ceil(Number(b.w) || 1));
      const bh = Math.max(1, Math.ceil(Number(b.h) || 1));
      if (tx >= bx && tx < bx + bw && ty >= by && ty < by + bh) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Find the nearest passable land tile to `(cx, cy)` within `maxRadius`.
 * Returns `null` if a tile grid exists and no passable land tile is found within `maxRadius`.
 * @param {object} state
 * @param {number} cx
 * @param {number} cy
 * @param {number} [maxRadius=10]
 * @returns {{ x: number, y: number } | null}
 */
function findNearestPassableLand(state, cx, cy, maxRadius = 10) {
  const grid = state?.map || state?.grid;
  const rx = Math.round(Number.isFinite(cx) ? cx : 0);
  const ry = Math.round(Number.isFinite(cy) ? cy : 0);

  if (!grid || !Number.isInteger(grid.width) || !Number.isInteger(grid.height) || !Array.isArray(grid.tiles)) {
    return { x: rx, y: ry };
  }

  let best = null;
  let bestDistSq = Infinity;

  for (let r = 0; r <= maxRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const tx = rx + dx;
        const ty = ry + dy;
        if (!isPassableLandTile(state, tx, ty)) continue;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          best = { x: tx, y: ty };
        }
      }
    }
    if (best) return best;
  }

  return null;
}

/**
 * Embark a friendly land unit into a `transport_ship` within coastal boarding range.
 * Validates capacity (`TRANSPORT_MAX_PASSENGERS = 6`), land-only unit eligibility,
 * and proximity, then records `unit.embarkedIn = transport.id` and adds `unit.id`
 * to `transport.passengers`.
 *
 * @param {object} state
 * @param {number} unitId
 * @param {number} transportId
 * @returns {{ ok: boolean, reason?: string, unitId?: number, transportId?: number, passengerCount?: number }}
 */
export function embarkUnitIntoTransport(state, unitId, transportId) {
  if (!state || typeof state !== 'object') {
    return { ok: false, reason: 'invalid_state' };
  }

  const unit = getCivUnit(state, unitId);
  const transport = getCivUnit(state, transportId);
  if (!unit || unit.action === 'dead' || (Number(unit.hp) || 0) <= 0) {
    return { ok: false, reason: 'unknown_unit' };
  }
  if (!transport || transport.action === 'dead' || (Number(transport.hp) || 0) <= 0) {
    return { ok: false, reason: 'unknown_transport' };
  }
  if (transport.typeId !== 'transport_ship') {
    return { ok: false, reason: 'not_a_transport' };
  }
  if (Number.isFinite(transport.maxHp) && transport.maxHp > 0 && (Number(transport.hp) || 0) / transport.maxHp < TRANSPORT_EJECT_HEALTH_PCT) {
    return { ok: false, reason: 'transport_damaged' };
  }
  if (unit.id === transport.id || isNavalOrAirUnit(unit)) {
    return { ok: false, reason: 'invalid_passenger_type' };
  }
  if (unit.factionId !== transport.factionId) {
    return { ok: false, reason: 'faction_mismatch' };
  }
  if (unit.embarkedIn != null) {
    return { ok: false, reason: 'already_embarked' };
  }

  if (!Array.isArray(transport.passengers)) {
    transport.passengers = [];
  }
  if (transport.passengers.length >= TRANSPORT_MAX_PASSENGERS) {
    return { ok: false, reason: 'transport_full' };
  }

  const dist = hypot(transport.x - unit.x, transport.y - unit.y);
  if (!Number.isFinite(dist) || dist > BOARDING_RANGE) {
    return { ok: false, reason: 'out_of_range' };
  }

  if (!transport.passengers.includes(unit.id)) {
    transport.passengers.push(unit.id);
  }
  unit.embarkedIn = transport.id;
  unit.x = transport.x;
  unit.y = transport.y;
  unit.vx = 0;
  unit.vy = 0;
  unit.targetX = null;
  unit.targetY = null;
  unit.targetUnitId = null;
  unit.targetBuildingId = null;
  unit.targetResourceId = null;
  unit.insideBuildingId = null;
  if (unit.ridingSplineVehicleId != null) {
    const vehicles = state?.splineNet?.vehicles;
    if (Array.isArray(vehicles)) {
      const sv = vehicles.find((v) => v && v.id === unit.ridingSplineVehicleId);
      if (sv && Array.isArray(sv.passengers)) {
        const idx = sv.passengers.indexOf(unit.id);
        if (idx >= 0) sv.passengers.splice(idx, 1);
      }
    }
    unit.ridingSplineVehicleId = null;
  }
  unit.selected = false;
  unit.action = 'riding';

  return {
    ok: true,
    unitId: unit.id,
    transportId: transport.id,
    passengerCount: transport.passengers.length,
  };
}

/**
 * Disembark all passengers from a `transport_ship` onto passable land tiles near
 * `(destX, destY)` (or the nearest passable land tile around the transport), clearing
 * `unit.embarkedIn` and `transport.passengers`.
 *
 * @param {object} state
 * @param {number} transportId
 * @param {number} [destX]
 * @param {number} [destY]
 * @returns {{ ok: boolean, reason?: string, transportId?: number, disembarkedIds?: number[] }}
 */
export function disembarkTransport(state, transportId, destX, destY) {
  if (!state || typeof state !== 'object') {
    return { ok: false, reason: 'invalid_state' };
  }

  const transport = getCivUnit(state, transportId);
  if (!transport || transport.action === 'dead' || (Number(transport.hp) || 0) <= 0) {
    return { ok: false, reason: 'unknown_transport' };
  }
  if (transport.typeId !== 'transport_ship') {
    return { ok: false, reason: 'not_a_transport' };
  }

  const passengers = Array.isArray(transport.passengers) ? transport.passengers.slice() : [];
  if (passengers.length === 0) {
    transport.passengers = [];
    return { ok: true, transportId: transport.id, disembarkedIds: [] };
  }

  const maxDisembarkRange = BOARDING_RANGE + 2;
  let targetX = Number.isFinite(destX) ? destX : transport.x;
  let targetY = Number.isFinite(destY) ? destY : transport.y;
  const reqDx = targetX - transport.x;
  const reqDy = targetY - transport.y;
  const reqDist = hypot(reqDx, reqDy);
  if (reqDist > maxDisembarkRange && reqDist > 1e-6) {
    const scale = maxDisembarkRange / reqDist;
    targetX = transport.x + reqDx * scale;
    targetY = transport.y + reqDy * scale;
  }
  const landSpot =
    findNearestPassableLand(state, targetX, targetY, Math.ceil(maxDisembarkRange)) ||
    findNearestPassableLand(state, transport.x, transport.y, Math.ceil(maxDisembarkRange) + 2);

  if (!landSpot) {
    return { ok: false, reason: 'no_passable_land' };
  }

  const disembarkedIds = [];
  for (let i = 0; i < passengers.length; i++) {
    const u = getCivUnit(state, passengers[i]);
    if (!u) continue;

    const offsetX = ((i % 3) - 1) * 0.45;
    const offsetY = (Math.floor(i / 3) - 0.5) * 0.45;
    const candX = landSpot.x + offsetX;
    const candY = landSpot.y + offsetY;
    const useCand = isPassableLandTile(state, Math.floor(candX), Math.floor(candY));

    u.x = useCand ? candX : landSpot.x;
    u.y = useCand ? candY : landSpot.y;
    u.embarkedIn = null;
    u.vx = 0;
    u.vy = 0;
    u.targetX = null;
    u.targetY = null;
    u.playerOrdered = false;
    if (u.action !== 'dead' && (Number(u.hp) || 0) > 0) {
      u.action = 'idle';
    }
    disembarkedIds.push(u.id);
  }

  transport.passengers = [];
  return {
    ok: true,
    transportId: transport.id,
    disembarkedIds,
  };
}

/**
 * Per-tick naval transport synchronization and destroyed-transport passenger cleanup.
 * @param {object} state
 */
/**
 * Return true if `unit` (specifically a submerged `submarine`) is currently
 * stealthed to `observerFactionId`.
 *
 * @param {object} unit
 * @param {number|string} observerFactionId
 * @param {object} state
 * @returns {boolean}
 */
export function isUnitStealthedTo(unit, observerFactionId, state) {
  if (!unit || unit.typeId !== 'submarine' || unit.action === 'dead' || (Number(unit.hp) || 0) <= 0) {
    return false;
  }
  if (observerFactionId == null || unit.factionId === observerFactionId) {
    return false;
  }
  const diplo = getDiplomacyState(state, unit.factionId, observerFactionId);
  if (diplo === 'alliance' || diplo === 'allied') {
    return false;
  }
  if (unit.isSubmerged === false) {
    return false;
  }
  const tick = Number.isFinite(state?.tick) ? state.tick : 0;
  if (Number.isFinite(unit.revealedUntilTick) && unit.revealedUntilTick > tick) {
    return false;
  }
  if (Array.isArray(unit.revealedToFactions) && unit.revealedToFactions.includes(observerFactionId)) {
    return false;
  }
  return true;
}

/**
 * Update submarine stealth and sonar/radar detection state across all units and buildings.
 * Submarines default to `isSubmerged = true` and `revealedToFactions = []`, becoming
 * revealed for 45 ticks after attacking or while within 9 tiles of a hostile
 * `destroyer`, `aircraft_carrier`, `air_defense_turret`, `spy`, or `civic_center`.
 *
 * @param {object} state
 */
export function updateSubmarineStealth(state) {
  const units = state?.civUnits;
  if (!Array.isArray(units) || units.length === 0) return;

  // Zero-alloc skip-when-idle fast path: land/surface battles have no alive submarines.
  let hasSub = false;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u && u.typeId === 'submarine' && u.action !== 'dead' && (Number(u.hp) || 0) > 0) {
      hasSub = true;
      break;
    }
  }
  if (!hasSub) return;

  const tick = Number.isFinite(state?.tick) ? state.tick : 0;
  const detectR2 = SUBMARINE_DETECT_RADIUS * SUBMARINE_DETECT_RADIUS;
  _detectorsScratch.length = 0;
  _subsScratch.length = 0;

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.action === 'dead' || (Number(u.hp) || 0) <= 0) continue;
    if (u.typeId === 'submarine') {
      _subsScratch.push(u);
    } else if (SONAR_DETECTOR_UNIT_TYPES.has(u.typeId)) {
      _detectorsScratch.push(u);
    }
  }

  const buildings = state?.civBuildings;
  if (Array.isArray(buildings)) {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || !b.completed || (Number(b.hp) || 0) <= 0) continue;
      if (!SONAR_DETECTOR_BUILDING_TYPES.has(b.typeId)) continue;
      _detectorsScratch.push(b);
    }
  }

  const factions = Array.isArray(state?.civFactions) ? state.civFactions : [];

  for (let i = 0; i < _subsScratch.length; i++) {
    const sub = _subsScratch[i];
    sub.isSubmerged = true;
    _revealedScratch.clear();

    const attackRevealed = Number.isFinite(sub.revealedUntilTick) && sub.revealedUntilTick > tick;
    if (attackRevealed) {
      for (let f = 0; f < factions.length; f++) {
        const fac = factions[f];
        if (fac && fac.id !== sub.factionId) {
          _revealedScratch.add(fac.id);
        }
      }
    }

    for (let d = 0; d < _detectorsScratch.length; d++) {
      const det = _detectorsScratch[d];
      if (det.factionId === sub.factionId) continue;
      if (!areFactionsHostile(state, det.factionId, sub.factionId)) continue;
      const isBldg = det.w !== undefined || det.h !== undefined;
      const dx = (isBldg ? (Number(det.x) || 0) + (Number(det.w) || 1) * 0.5 : det.x) - sub.x;
      const dy = (isBldg ? (Number(det.y) || 0) + (Number(det.h) || 1) * 0.5 : det.y) - sub.y;
      if (dx * dx + dy * dy <= detectR2) {
        _revealedScratch.add(det.factionId);
      }
    }

    const prev = sub.revealedToFactions;
    if (Array.isArray(prev) && prev.length === _revealedScratch.size) {
      let same = true;
      for (let k = 0; k < prev.length; k++) {
        if (!_revealedScratch.has(prev[k])) { same = false; break; }
      }
      if (!same) sub.revealedToFactions = Array.from(_revealedScratch);
    } else {
      sub.revealedToFactions = Array.from(_revealedScratch);
    }
  }

  _subsScratch.length = 0;
  _detectorsScratch.length = 0;
  _revealedScratch.clear();
}

export function tickCivNaval(state) {
  updateSubmarineStealth(state);
  const units = state?.civUnits;
  if (!Array.isArray(units) || units.length === 0) return;

  // Zero-alloc skip-when-idle fast path: land battles have no loaded transports or embarked units.
  let hasWork = false;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u) continue;
    if (u.embarkedIn != null || (u.typeId === 'transport_ship' && Array.isArray(u.passengers) && u.passengers.length > 0)) {
      hasWork = true;
      break;
    }
  }
  if (!hasWork) return;

  _unitByIdScratch.clear();
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u) _unitByIdScratch.set(u.id, u);
  }

  for (let i = 0; i < units.length; i++) {
    const t = units[i];
    if (!t || t.typeId !== 'transport_ship') continue;
    if (!Array.isArray(t.passengers) || t.passengers.length === 0) continue;

    const transportDead = t.action === 'dead' || (Number(t.hp) || 0) <= 0;
    if (transportDead) {
      const shore = findNearestPassableLand(state, t.x, t.y, 4);
      for (let p = 0; p < t.passengers.length; p++) {
        const u = _unitByIdScratch.get(t.passengers[p]);
        if (!u) continue;
        u.embarkedIn = null;
        u.vx = 0;
        u.vy = 0;
        u.targetX = null;
        u.targetY = null;
        if (shore && u.action !== 'dead' && (Number(u.hp) || 0) > 0) {
          const candX = shore.x + ((p % 3) - 1) * 0.4;
          const candY = shore.y + (Math.floor(p / 3) - 0.5) * 0.4;
          const okCand = isPassableLandTile(state, Math.floor(candX), Math.floor(candY));
          u.x = okCand ? candX : shore.x;
          u.y = okCand ? candY : shore.y;
          u.action = 'idle';
        } else {
          u.hp = 0;
          u.action = 'dead';
          u.deadTicks = 0;
          u.selected = false;
        }
      }
      t.passengers = [];
      continue;
    }

    _alivePassengersScratch.length = 0;
    for (let p = 0; p < t.passengers.length; p++) {
      const u = _unitByIdScratch.get(t.passengers[p]);
      if (!u || u.action === 'dead' || (Number(u.hp) || 0) <= 0) {
        if (u) u.embarkedIn = null;
        continue;
      }
      u.embarkedIn = t.id;
      u.x = t.x;
      u.y = t.y;
      u.vx = 0;
      u.vy = 0;
      u.targetX = null;
      u.targetY = null;
      u.action = 'riding';
      _alivePassengersScratch.push(u.id);
    }
    if (!arraysEqual(t.passengers, _alivePassengersScratch)) {
      t.passengers = _alivePassengersScratch.slice();
    }
  }

  // Clean up any orphaned embarked units whose transport was pruned from state.civUnits.
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.embarkedIn == null) continue;
    const t = _unitByIdScratch.get(u.embarkedIn);
    if (!t || t.action === 'dead' || (Number(t.hp) || 0) <= 0) {
      u.embarkedIn = null;
      const shore = findNearestPassableLand(state, u.x, u.y, 4);
      if (shore && u.action !== 'dead' && (Number(u.hp) || 0) > 0) {
        u.x = shore.x;
        u.y = shore.y;
        u.action = 'idle';
      } else {
        u.hp = 0;
        u.action = 'dead';
        u.deadTicks = 0;
      }
    }
  }

  _unitByIdScratch.clear();
  _alivePassengersScratch.length = 0;
}
