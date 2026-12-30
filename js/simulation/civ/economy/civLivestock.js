/**
 * Livestock taming, ownership, pen breeding, and passive animal benefits.
 * Pure simulation module: zero DOM, zero renderer/UI imports, zero Math.random/Date,
 * zero circular imports (does not import civ/units/civUnits.js).
 */

import { LIVESTOCK, LIVESTOCK_KINDS, livestockKindForSpecies, zeroLivestock } from '../../../config/civ/livestock.js';
import { hypot } from '../../core/detMath.js';

const DOG_THREATS = new Set(LIVESTOCK.dog.effects.threats);

function findFaction(state, factionId) {
  const list = state?.civFactions;
  if (!Array.isArray(list)) return null;
  for (let i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === factionId) return list[i];
  }
  return null;
}

function findBuilding(state, buildingId) {
  const list = state?.civBuildings;
  if (!Array.isArray(list)) return null;
  for (let i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === buildingId) return list[i];
  }
  return null;
}

function findAnimal(state, animalId) {
  const list = state?.civGame;
  if (!Array.isArray(list)) return null;
  for (let i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === animalId) return list[i];
  }
  return null;
}

function canAfford(stockpile, cost) {
  if (!cost) return true;
  if (!stockpile || typeof stockpile !== 'object') return false;
  for (const [k, v] of Object.entries(cost)) {
    const need = Number(v) || 0;
    if (need > 0 && (Number(stockpile[k]) || 0) < need) return false;
  }
  return true;
}

function spend(stockpile, cost) {
  if (!canAfford(stockpile, cost)) return false;
  for (const [k, v] of Object.entries(cost)) {
    const need = Number(v) || 0;
    if (need > 0) stockpile[k] = (Number(stockpile[k]) || 0) - need;
  }
  return true;
}

function refund(stockpile, cost) {
  if (!stockpile || !cost) return;
  for (const [k, v] of Object.entries(cost)) {
    const amt = Number(v) || 0;
    if (amt > 0) stockpile[k] = (Number(stockpile[k]) || 0) + amt;
  }
}

function findHomeAnchor(state, factionId) {
  const list = state?.civBuildings;
  if (!Array.isArray(list)) return null;
  let fallback = null;
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (!b || b.factionId !== factionId || !(b.hp > 0)) continue;
    const cx = (Number(b.x) || 0) + (Number(b.w) || 2) * 0.5;
    const cy = (Number(b.y) || 0) + (Number(b.h) || 2) * 0.5;
    if (b.typeId === 'civic_center') return { x: cx, y: cy };
    if (!fallback) fallback = { x: cx, y: cy };
  }
  return fallback;
}

function tileIsPassable(map, x, y) {
  if (!map || !Array.isArray(map.tiles)) return true;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false;
  const t = map.tiles[ty * map.width + tx];
  if (!t) return false;
  if (t.terrain === 'water' || t.terrain === 'deep_water' || t.water) return false;
  return true;
}

function clearTameState(unit) {
  if (!unit) return;
  unit.tameAnimalId = null;
  unit.tameProgress = 0;
  unit.tameWalkTicks = 0;
  if (unit.action === 'tame') unit.action = 'idle';
}

/** Ensure `faction.livestock` exists with non-negative integer counts for dog, ox, horse. */
export function ensureFactionLivestock(faction) {
  if (!faction || typeof faction !== 'object') return zeroLivestock();
  const src = faction.livestock;
  if (!src || typeof src !== 'object' || Array.isArray(src)) {
    faction.livestock = zeroLivestock();
    return faction.livestock;
  }
  for (let i = 0; i < LIVESTOCK_KINDS.length; i++) {
    const k = LIVESTOCK_KINDS[i];
    const v = Number(src[k]);
    src[k] = Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  }
  return src;
}

/** Return how many animals of `kind` `faction` owns (missing = 0). */
export function livestockCount(faction, kind) {
  if (!faction || !faction.livestock || !Object.prototype.hasOwnProperty.call(LIVESTOCK, kind)) return 0;
  const v = Number(faction.livestock[kind]);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

/** Refund a `{ [kind]: count }` map back into `faction.livestock`. */
export function refundLivestock(faction, used) {
  if (!faction || !used || typeof used !== 'object') return;
  const stock = ensureFactionLivestock(faction);
  for (let i = 0; i < LIVESTOCK_KINDS.length; i++) {
    const k = LIVESTOCK_KINDS[i];
    const n = Number(used[k]);
    if (Number.isFinite(n) && n > 0) stock[k] += Math.floor(n);
  }
}

/** Farmland food output multiplier provided by owned oxen (e.g. +5% per ox, capped at +35%). */
export function livestockFarmMult(faction) {
  const ox = livestockCount(faction, 'ox');
  if (ox <= 0) return 1;
  const eff = LIVESTOCK.ox.effects;
  return 1 + Math.min(eff.farmBonusCap, ox * eff.farmBonusPerOx);
}

/** Extra carry capacity per villager provided by owned oxen (e.g. +2 per ox, capped at +12). */
export function livestockHaulBonus(faction) {
  const ox = livestockCount(faction, 'ox');
  if (ox <= 0) return 0;
  const eff = LIVESTOCK.ox.effects;
  return Math.min(eff.haulBonusCap, ox * eff.haulBonusPerOx);
}

/**
 * Pure check for whether `factionId` may tame `animalId`.
 * Returns `{ ok: true, kind, def, animal, faction }` or `{ ok: false, reason, ... }`.
 */
export function canTameAnimal(state, factionId, animalId) {
  const faction = findFaction(state, factionId);
  if (!faction) return { ok: false, reason: 'unknown_faction' };

  const animal = findAnimal(state, animalId);
  if (!animal || animal.state === 'dead' || !(animal.hp > 0)) {
    return { ok: false, reason: 'invalid_animal' };
  }

  const kind = livestockKindForSpecies(animal.species);
  if (!kind) return { ok: false, reason: 'not_tameable' };

  if (animal.ownerFactionId != null) {
    return { ok: false, reason: 'already_owned', ownerFactionId: animal.ownerFactionId };
  }

  const def = LIVESTOCK[kind];
  const unlocked = Array.isArray(faction.unlockedTechs) ? faction.unlockedTechs : [];
  if (!unlocked.includes(def.tech)) {
    return { ok: false, reason: 'tech_locked', techId: def.tech, kind };
  }

  return { ok: true, kind, def, animal, faction };
}

/**
 * Order the closest living villager among `unitIds` belonging to `factionId` to walk to and tame `animalId`.
 */
export function orderTameAnimal(state, factionId, unitIds, animalId) {
  const check = canTameAnimal(state, factionId, animalId);
  if (!check.ok) return check;

  const ids = Array.isArray(unitIds) ? unitIds : (unitIds != null ? [unitIds] : []);
  const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
  let chosen = null;
  let bestDist = Infinity;

  for (let i = 0; i < ids.length; i++) {
    const uid = ids[i];
    const u = units.find((c) => c && c.id === uid);
    if (!u || u.factionId !== factionId || u.typeId !== 'villager') continue;
    if (u.action === 'dead' || !(u.hp > 0) || u.insideBuildingId != null || u.embarkedIn != null) continue;
    if (u.action === 'enlist') continue;
    const dist = hypot((u.x || 0) - check.animal.x, (u.y || 0) - check.animal.y);
    if (dist < bestDist) {
      bestDist = dist;
      chosen = u;
    }
  }

  if (!chosen) return { ok: false, reason: 'no_villager' };

  chosen.targetUnitId = null;
  chosen.targetBuildingId = null;
  chosen.targetResourceId = null;
  chosen.targetDeerId = null;
  chosen.targetJobId = null;
  chosen.resumeGatherType = null;
  chosen.supplyWorkshopId = null;
  chosen.storageBlocked = false;
  chosen.storageBlockedHint = null;
  chosen.waypoints = null;
  chosen.holdSpot = false;
  chosen.attackMove = false;
  chosen.forceMove = false;
  chosen.retaliating = false;
  chosen.action = 'tame';
  chosen.tameAnimalId = check.animal.id;
  chosen.tameProgress = 0;
  chosen.tameWalkTicks = 0;
  chosen.targetX = check.animal.x;
  chosen.targetY = check.animal.y;
  chosen.playerOrdered = true;

  return {
    ok: true,
    unitId: chosen.id,
    animalId: check.animal.id,
    kind: check.kind,
    requiredTicks: check.def.tameTicks,
  };
}

/**
 * Queue breeding of `kind` ('dog' | 'ox' | 'horse') at a completed `animal_pen`.
 * Requires the species tech, at least 1 owned animal (2+ for full speed; 1 takes 2x time), and food.
 * No hard ownership cap.
 */
export function breedLivestock(state, buildingId, kind) {
  const building = findBuilding(state, buildingId);
  if (!building || building.typeId !== 'animal_pen' || !building.completed || !(building.hp > 0)) {
    return { ok: false, reason: 'invalid_building' };
  }

  const faction = findFaction(state, building.factionId);
  if (!faction) return { ok: false, reason: 'unknown_faction' };

  if (!Object.prototype.hasOwnProperty.call(LIVESTOCK, kind)) {
    return { ok: false, reason: 'invalid_kind' };
  }
  const def = LIVESTOCK[kind];
  const unlocked = Array.isArray(faction.unlockedTechs) ? faction.unlockedTechs : [];
  if (!unlocked.includes(def.tech)) {
    return { ok: false, reason: 'tech_locked', techId: def.tech, kind };
  }

  const have = livestockCount(faction, kind);
  if (have < 1) {
    return { ok: false, reason: 'missing_livestock', kind, required: 1, have };
  }

  if (!spend(faction.stockpile, def.breedCost)) {
    return { ok: false, reason: 'insufficient_resources', cost: def.breedCost };
  }

  const solo = have < def.breedMinOwned;
  const totalTicks = solo ? Math.round(def.breedTicks * def.soloBreedMult) : def.breedTicks;
  const entry = { kind, remainingTicks: totalTicks, totalTicks };
  if (!Array.isArray(building.breedQueue)) building.breedQueue = [];
  building.breedQueue.push(entry);

  return { ok: true, entry, kind, totalTicks, solo };
}

/** Cancel a queued breeding entry at an animal pen and refund its food cost. */
export function cancelBreedLivestock(state, buildingId, index = -1) {
  const building = findBuilding(state, buildingId);
  if (!building || !Array.isArray(building.breedQueue) || building.breedQueue.length === 0) {
    return { ok: false, reason: 'empty_queue' };
  }
  const idx = index < 0 ? building.breedQueue.length - 1 : index;
  if (idx < 0 || idx >= building.breedQueue.length) {
    return { ok: false, reason: 'invalid_index' };
  }
  const [entry] = building.breedQueue.splice(idx, 1);
  const faction = findFaction(state, building.factionId);
  const def = entry && LIVESTOCK[entry.kind];
  if (faction && def) refund(faction.stockpile, def.breedCost);
  return { ok: true, entry };
}

function tickTaming(state) {
  const units = state?.civUnits;
  if (!Array.isArray(units)) return;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u) continue;
    if (u.action !== 'tame') {
      if (u.tameAnimalId != null || u.tameProgress) {
        u.tameAnimalId = null;
        u.tameProgress = 0;
      }
      continue;
    }
    if (!(u.hp > 0) || u.typeId !== 'villager' || u.tameAnimalId == null) {
      clearTameState(u);
      continue;
    }
    const check = canTameAnimal(state, u.factionId, u.tameAnimalId);
    if (!check.ok) {
      clearTameState(u);
      u.playerOrdered = false;
      continue;
    }

    const { animal, def, faction, kind } = check;
    const dist = hypot((u.x || 0) - animal.x, (u.y || 0) - animal.y);
    if (dist > def.tameRange) continue; // still walking there (civGathering.js walkToAnimal)

    u.vx = 0;
    u.vy = 0;
    u.tameProgress = (Number(u.tameProgress) || 0) + 1;
    if (u.tameProgress >= def.tameTicks) {
      if (animal.species !== def.tamedSpecies) {
        animal.species = def.tamedSpecies;
        if (def.tamedSpecies === 'dog') {
          animal.maxHp = Math.max(Number(animal.maxHp) || 0, 60);
          animal.hp = animal.maxHp;
          animal.size = 0.95;
        }
      }
      const home = findHomeAnchor(state, u.factionId);
      animal.ownerFactionId = u.factionId;
      animal.tamed = true;
      animal.state = 'graze';
      animal.timer = 60;
      animal.preyId = null;
      animal.foeId = null;
      animal.foeTicks = 0;
      if (home) {
        animal.homeX = home.x;
        animal.homeY = home.y;
      }
      ensureFactionLivestock(faction)[kind] += 1;
      clearTameState(u);
      u.playerOrdered = false;
    }
  }
}

function tickBreeding(state) {
  const buildings = state?.civBuildings;
  if (!Array.isArray(buildings)) return;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.typeId !== 'animal_pen' || !Array.isArray(b.breedQueue) || b.breedQueue.length === 0) continue;
    if (!(b.hp > 0)) {
      b.breedQueue.length = 0;
      continue;
    }
    if (!b.completed) continue;
    const head = b.breedQueue[0];
    if (!head || !LIVESTOCK[head.kind]) {
      b.breedQueue.shift();
      continue;
    }
    head.remainingTicks = (Number(head.remainingTicks) || 0) - 1;
    if (head.remainingTicks <= 0) {
      b.breedQueue.shift();
      const faction = findFaction(state, b.factionId);
      if (faction) ensureFactionLivestock(faction)[head.kind] += 1;
    }
  }
}

function tickDogGuards(state) {
  const factions = state?.civFactions;
  const animals = state?.civGame;
  if (!Array.isArray(factions) || !Array.isArray(animals) || animals.length === 0) return;

  const eff = LIVESTOCK.dog.effects;
  const tick = Number(state.tick) || 0;

  for (let fi = 0; fi < factions.length; fi++) {
    const f = factions[fi];
    if (!f) continue;
    const dogs = livestockCount(f, 'dog');
    if (dogs <= 0) continue;
    const anchor = findHomeAnchor(state, f.id);
    if (!anchor) continue;

    const guardRadius = Math.min(eff.maxGuardRadius, eff.guardRadius + (dogs - 1) * eff.maxRadiusPerExtraDog);
    let warnedSpecies = null;

    for (let ai = 0; ai < animals.length; ai++) {
      const a = animals[ai];
      if (!a || a.state === 'dead' || !(a.hp > 0) || a.ownerFactionId != null) continue;
      if (!DOG_THREATS.has(a.species)) continue;
      const dx = a.x - anchor.x;
      const dy = a.y - anchor.y;
      const dist = hypot(dx, dy);
      if (dist > guardRadius) continue;

      const nx = dist > 1e-4 ? dx / dist : 1;
      const ny = dist > 1e-4 ? dy / dist : 0;
      const fx = a.x + nx * eff.deterSpeed;
      const fy = a.y + ny * eff.deterSpeed;
      if (tileIsPassable(state.map, fx, fy)) {
        a.x = fx;
        a.y = fy;
      }
      a.fleeX = nx;
      a.fleeY = ny;
      a.state = 'flee';
      a.timer = Math.max(Number(a.timer) || 0, 45);
      a.preyId = null;
      if (!warnedSpecies) warnedSpecies = a.species;
    }

    if (warnedSpecies) {
      f.dogAlert = { tick, species: warnedSpecies };
    }
  }
}

/** Advance taming work, animal pen breeding queues, and guard-dog predator deterrence by one tick. */
export function tickCivLivestock(state) {
  if (!state) return;
  tickTaming(state);
  tickBreeding(state);
  tickDogGuards(state);
}
