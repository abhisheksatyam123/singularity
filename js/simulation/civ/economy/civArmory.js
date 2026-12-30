/**
 * Factorio-Style Armory, Equipment Manufacturing & Autonomous Unit Equipping.
 *
 * Pure simulation module (zero DOM, zero renderer imports).
 * Every piece of Weapon, Clothes, Armor, and Worker Tool is manufactured at workshops
 * (Barracks, Smithy, Archery Range, Gunsmith, Factories) from extracted raw materials
 * and deposited into the faction's Armory inventory.
 * Unarmed or upgradable units autonomously walk to the nearest Armory/Barracks/Supply Wagon
 * to equip manufactured gear (returning older gear back to stock for fresh recruits).
 */

import { CIV_ERAS } from '../../../config/civ/civRtsEras.js';
import { CIV_UNIT_BY_ID } from '../../../config/civ/civUnits.js';
import {
  CIV_WEAPONS,
  CIV_WEAPON_BY_ID,
  getCompatibleGearForUnit,
  resolveEquippedUnitStats,
} from '../../../config/civ/civWeapons.js';
import { campaignMatch } from '../../progression/campaignMatch.js';
import { canAffordCost, getCivBuilding, getCivFaction, spendCost } from '../units/civUnits.js';
import { hypot } from '../../core/detMath.js';

const ERA_INDEX_BY_ID = Object.freeze(Object.fromEntries(CIV_ERAS.map((e) => [e.id, e.index])));

/** Building types where soldiers & settlers can pick up manufactured Armory gear. */
export const ARMORY_PICKUP_BUILDINGS = new Set([
  'armory_workshop',
  'barracks',
  'civic_center',
  'bronze_smithy',
  'blacksmith',
  'archery_range',
  'gunsmith_armory',
  'castle',
  'chariot_stable',
  'chariot_yard',
  'siege_workshop',
  'siege_tank_factory',
  'drone_hangar',
  'shipyard',
  'dock',
  'military_airfield',
  'market',
]);

const EQUIP_PICKUP_RANGE = 3.4;

/** Ensure `faction.armory` exists with clean Factorio stock, targets, and bottleneck state. */
export function ensureFactionArmory(faction) {
  if (!faction) return null;
  if (!faction.armory || typeof faction.armory !== 'object') {
    faction.armory = {
      stock: {},
      targets: {},
      bottlenecks: [],
      craftedTotal: 0,
    };
  }
  if (!faction.armory.stock || typeof faction.armory.stock !== 'object') faction.armory.stock = {};
  if (!faction.armory.targets || typeof faction.armory.targets !== 'object') faction.armory.targets = {};
  if (!Array.isArray(faction.armory.bottlenecks)) faction.armory.bottlenecks = [];
  if (!Number.isFinite(faction.armory.craftedTotal)) faction.armory.craftedTotal = 0;
  return faction.armory;
}

/** Return true if a gear item is unlocked by the faction's era and researched techs. */
export function isGearUnlockedForFaction(item, faction) {
  if (!item || !faction) return false;
  const eraIdx = Number(faction.eraIndex) || 0;
  const itemEra = ERA_INDEX_BY_ID[item.eraId] ?? 0;
  if (itemEra > eraIdx) return false;
  if (!item.techReq) return true;
  return Array.isArray(faction.unlockedTechs) && faction.unlockedTechs.includes(item.techReq);
}

/** Return all Weapons, Clothes, Armor & Tools craftable at `buildingTypeId` for `faction`. */
export function getCraftableGearForBuilding(buildingTypeId, faction) {
  if (!buildingTypeId || !faction) return [];
  return CIV_WEAPONS.filter(
    (item) =>
      isGearUnlockedForFaction(item, faction) &&
      item.craftRecipe?.buildings?.includes(buildingTypeId),
  ).sort((a, b) => (b.tier - a.tier) || a.kind.localeCompare(b.kind));
}

/** Queue explicit crafting of `count` units of `itemId` at `buildingId`. */
export function queueArmoryCraft(state, buildingId, itemId, count = 1) {
  const b = getCivBuilding(state, buildingId);
  if (!b || !b.completed || b.hp <= 0) return { ok: false, reason: 'invalid_building' };
  const faction = getCivFaction(state, b.factionId);
  if (!faction) return { ok: false, reason: 'unknown_faction' };
  const item = CIV_WEAPON_BY_ID[itemId];
  if (!item) return { ok: false, reason: 'unknown_item' };
  if (!isGearUnlockedForFaction(item, faction)) return { ok: false, reason: 'tech_locked' };
  if (!item.craftRecipe?.buildings?.includes(b.typeId)) {
    return { ok: false, reason: 'wrong_building' };
  }
  ensureFactionArmory(faction);
  if (!Array.isArray(b.craftQueue)) b.craftQueue = [];
  const n = Math.max(1, Math.min(20, Math.floor(Number(count) || 1)));
  for (let i = 0; i < n; i++) b.craftQueue.push(itemId);
  return { ok: true, queued: n, itemId };
}

/** Set Factorio-style maintain-stock target for `itemId` in `faction.armory.targets`. */
export function setArmoryTarget(state, factionId, itemId, targetCount) {
  const faction = getCivFaction(state, factionId);
  if (!faction) return { ok: false, reason: 'unknown_faction' };
  const item = CIV_WEAPON_BY_ID[itemId];
  if (!item) return { ok: false, reason: 'unknown_item' };
  const armory = ensureFactionArmory(faction);
  const val = Math.max(0, Math.min(99, Math.floor(Number(targetCount) || 0)));
  if (val === 0) delete armory.targets[itemId];
  else armory.targets[itemId] = val;
  return { ok: true, itemId, target: val };
}

/** Return the best compatible item currently in `faction.armory.stock` that improves `unit`'s slot. */
export function findUpgradeItemInStock(unit, slotKind, faction) {
  if (!unit?.equipment || !faction?.armory?.stock) return null;
  const stock = faction.armory.stock;
  const isBasket = slotKind === 'basket';
  const gearKind = isBasket ? 'tool' : slotKind;
  const curId = unit.equipment[slotKind] || null;
  const curTier = curId && CIV_WEAPON_BY_ID[curId] ? CIV_WEAPON_BY_ID[curId].tier : -1;
  const candidates = getCompatibleGearForUnit(unit.typeId, gearKind).filter((item) =>
    isBasket ? item.track === 'basket' : item.track !== 'basket',
  );
  for (const item of candidates) {
    if (item.tier <= curTier) break;
    if ((Number(stock[item.id]) || 0) > 0) return item;
  }
  return null;
}

/** True when `unit` has any slot (`weapon`, `clothes`, `armor`, `tool`, `basket`) improvable from current stock. */
export function unitCanEquipFromArmory(unit, faction) {
  if (!unit?.equipment || !faction?.armory?.stock) return false;
  const slots = unit.typeId === 'villager' ? ['clothes', 'tool', 'basket'] : ['weapon', 'clothes', 'armor'];
  for (const k of slots) {
    if (findUpgradeItemInStock(unit, k, faction)) return true;
  }
  return false;
}

/** Apply maxHp delta cleanly after equipping/swapping Clothes or Armor. */
function syncUnitEquipmentHp(unit) {
  const def = CIV_UNIT_BY_ID[unit.typeId];
  if (!def) return;
  const baseMax = Number(def.hp) || 50;
  const stats = resolveEquippedUnitStats(unit, def);
  const prevMax = Number(unit.maxHp) || baseMax;
  const nextMax = Math.max(10, baseMax + (stats.hpBonus || 0));
  if (nextMax !== prevMax) {
    const ratio = prevMax > 0 ? Math.min(1, Math.max(0, (Number(unit.hp) || 0) / prevMax)) : 1;
    unit.maxHp = nextMax;
    unit.hp = Math.max(1, Math.min(nextMax, Math.round(nextMax * ratio + Math.max(0, nextMax - prevMax))));
  }
  unit.unarmed = !stats.armed;
}

/** Equip all available better Weapons, Clothes, Armor, and Tools from `faction.armory.stock` onto `unit`. */
export function equipUnitFromArmory(unit, faction) {
  if (!unit?.equipment || !faction) return { equipped: [] };
  const armory = ensureFactionArmory(faction);
  const stock = armory.stock;
  const kinds = unit.typeId === 'villager' ? ['clothes', 'tool', 'basket'] : ['weapon', 'clothes', 'armor'];
  const equipped = [];
  for (const k of kinds) {
    const best = findUpgradeItemInStock(unit, k, faction);
    if (!best) continue;
    const prevId = unit.equipment[k] || null;
    stock[best.id] = Math.max(0, (Number(stock[best.id]) || 0) - 1);
    // Return old lower-tier gear back into Armory stock so fresh recruits can reuse it!
    if (prevId && CIV_WEAPON_BY_ID[prevId]) {
      stock[prevId] = (Number(stock[prevId]) || 0) + 1;
    }
    unit.equipment[k] = best.id;
    equipped.push(best.id);
  }
  if (equipped.length > 0) syncUnitEquipmentHp(unit);
  return { equipped };
}

/** Find nearest completed Armory / Barracks / Workshop for `factionId`. */
export function findNearestArmoryBuilding(state, factionId, x, y) {
  const buildings = state?.civBuildings;
  if (!Array.isArray(buildings)) return null;
  let best = null;
  let bestD2 = Infinity;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.factionId !== factionId || !b.completed || b.hp <= 0) continue;
    if (!ARMORY_PICKUP_BUILDINGS.has(b.typeId)) continue;
    const cx = (Number(b.x) || 0) + (Number(b.w) || 2) * 0.5;
    const cy = (Number(b.y) || 0) + (Number(b.h) || 2) * 0.5;
    const rawD2 = (cx - x) * (cx - x) + (cy - y) * (cy - y);
    const d2 = b.typeId === 'armory_workshop' ? rawD2 * 0.25 : rawD2;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = b;
    }
  }
  return best;
}

/** Explicitly order selected units to walk to the nearest Armory and pick up / upgrade gear. */
export function orderUnitsToEquip(state, unitIds) {
  if (!state || !Array.isArray(unitIds) || !unitIds.length) return 0;
  const wanted = new Set(unitIds);
  let ordered = 0;
  for (const u of state.civUnits || []) {
    if (!u || !wanted.has(u.id) || u.action === 'dead' || u.hp <= 0) continue;
    if (!u.equipment) continue;
    const faction = getCivFaction(state, u.factionId);
    if (!faction || !unitCanEquipFromArmory(u, faction)) continue;
    const b = findNearestArmoryBuilding(state, u.factionId, u.x, u.y);
    if (!b) continue;
    const cx = (Number(b.x) || 0) + (Number(b.w) || 2) * 0.5;
    const cy = (Number(b.y) || 0) + (Number(b.h) || 2) * 0.5;
    if (hypot(u.x - cx, u.y - cy) <= EQUIP_PICKUP_RANGE) {
      equipUnitFromArmory(u, faction);
      ordered++;
      continue;
    }
    u.action = 'equip';
    u.equipBuildingId = b.id;
    u.targetX = cx;
    u.targetY = cy;
    u.targetUnitId = null;
    u.targetBuildingId = null;
    u.waypoints = null;
    u.forceMove = false;
    ordered++;
  }
  return ordered;
}

/** Pick the next item `b` should craft (manual queue first, then unfulfilled Armory stock targets). */
function pickNextCraftForBuilding(b, faction) {
  if (Array.isArray(b.craftQueue) && b.craftQueue.length > 0) {
    const nextId = b.craftQueue[0];
    const item = CIV_WEAPON_BY_ID[nextId];
    if (item && isGearUnlockedForFaction(item, faction)) {
      return { item, fromQueue: true };
    }
    b.craftQueue.shift();
  }
  const armory = ensureFactionArmory(faction);
  const targets = armory.targets;
  const stock = armory.stock;
  let best = null;
  let bestDeficit = 0;
  for (const [itemId, target] of Object.entries(targets)) {
    const t = Number(target) || 0;
    if (t <= 0) continue;
    const have = Number(stock[itemId]) || 0;
    const deficit = t - have;
    if (deficit <= 0) continue;
    const item = CIV_WEAPON_BY_ID[itemId];
    if (!item || !isGearUnlockedForFaction(item, faction)) continue;
    if (!item.craftRecipe?.buildings?.includes(b.typeId)) continue;
    if (deficit > bestDeficit || (deficit === bestDeficit && best && item.tier > best.tier)) {
      best = item;
      bestDeficit = deficit;
    }
  }
  return best ? { item: best, fromQueue: false } : null;
}

/**
 * Advance Factorio-style Armory manufacturing and autonomous unit pickup for all factions.
 * Only activates in campaign matches (or when a faction already has an explicit craft queue/target),
 * preserving Skirmish & Battle-Lab behavior untouched.
 */
export function tickCivArmory(state) {
  if (!state || !Array.isArray(state.civFactions) || !Array.isArray(state.civBuildings)) return;
  const isCampaign = campaignMatch(state);

  for (const faction of state.civFactions) {
    if (!faction) continue;
    const hasManualArmory = Boolean(faction.armory);
    if (!isCampaign && !hasManualArmory) continue;
    const armory = ensureFactionArmory(faction);
    const bottlenecks = [];

    // 1. Advance workshop crafting jobs
    for (let i = 0; i < state.civBuildings.length; i++) {
      const b = state.civBuildings[i];
      if (!b || b.factionId !== faction.id || !b.completed || b.hp <= 0) continue;
      if (!ARMORY_PICKUP_BUILDINGS.has(b.typeId)) continue;

      const factionHasWorkshop = (state.civBuildings || []).some(
        (x) => x && x.factionId === faction.id && x.typeId === 'armory_workshop' && x.completed && x.hp > 0,
      );
      const isBarracksTrainingGround = b.typeId === 'barracks' && factionHasWorkshop;
      if (isBarracksTrainingGround && !b.craftJob && !(Array.isArray(b.craftQueue) && b.craftQueue.length)) {
        // Barracks only trains & equips; all manufacturing happens at the Workshop & Armory.
        continue;
      }

      if (b.craftJob && b.craftJob.itemId) {
        b.craftJob.remainingTicks -= 1;
        if (b.craftJob.remainingTicks <= 0) {
          const doneId = b.craftJob.itemId;
          armory.stock[doneId] = (Number(armory.stock[doneId]) || 0) + 1;
          armory.craftedTotal += 1;
          b.craftJob = null;
        }
        continue;
      }

      const next = pickNextCraftForBuilding(b, faction);
      if (!next) continue;
      const inputs = next.item.craftRecipe?.inputs || {};
      if (b.typeId === 'armory_workshop' && !b.workshopInput) {
        b.workshopInput = { wood: 0, stone: 0, food: 0, iron: 0 };
      }
      if (canAffordCost(faction.stockpile, inputs)) {
        spendCost(faction.stockpile, inputs);
        // Mirror consumption against local delivered workshopInput buffer so players see hauled wood/stone being used
        if (b.workshopInput) {
          for (const [k, v] of Object.entries(inputs)) {
            if (b.workshopInput[k] > 0) b.workshopInput[k] = Math.max(0, b.workshopInput[k] - (Number(v) || 0));
          }
        }
        if (next.fromQueue && Array.isArray(b.craftQueue)) b.craftQueue.shift();
        const ticks = Math.max(12, Number(next.item.craftRecipe?.craftTicks) || 60);
        b.craftJob = {
          itemId: next.item.id,
          remainingTicks: ticks,
          totalTicks: ticks,
        };
      } else {
        // Dispatch an idle villager to gather the missing raw material directly for this Workshop!
        if (b.typeId === 'armory_workshop' && (Number(state.tick) || 0) % 20 === 0) {
          const neededKey = Object.keys(inputs).find((k) => (Number(faction.stockpile?.[k]) || 0) < (Number(inputs[k]) || 0));
          if (neededKey) {
            const idleV = (state.civUnits || []).find(
              (u) => u && u.factionId === faction.id && u.typeId === 'villager' && u.action === 'idle' && !u.playerOrdered && u.insideBuildingId == null,
            );
            const node = idleV && (state.civResources || []).find((r) => {
              if (!r || (Number(r.amount) || 0) <= 0) return false;
              const k = String(r.type || r.resourceType || '').toLowerCase();
              return (neededKey === 'wood' && (k === 'wood' || k === 'timber' || k === 'forest'))
                || (neededKey === 'stone' && k === 'stone')
                || (neededKey === 'food' && (k === 'food' || k === 'berry' || k === 'berries'))
                || (neededKey === 'iron' && k === 'iron');
            });
            if (idleV && node) {
              idleV.supplyWorkshopId = b.id;
              idleV.targetResourceId = node.id;
              idleV.targetX = node.x;
              idleV.targetY = node.y;
              idleV.action = 'walk';
            }
          }
        }
        if (bottlenecks.length < 3) {
        const missing = Object.entries(inputs)
          .filter(([k, v]) => (Number(faction.stockpile?.[k]) || 0) < (Number(v) || 0))
          .map(([k, v]) => Math.ceil((Number(v) || 0) - (Number(faction.stockpile?.[k]) || 0)) + ' ' + k);
        if (missing.length) {
          bottlenecks.push(next.item.name + ': need ' + missing.join(', '));
        }
        }
      }
    }
    armory.bottlenecks = bottlenecks;

    // 2. Process units currently walking to an Armory (`action === 'equip'`) or standing beside one
    for (let i = 0; i < (state.civUnits || []).length; i++) {
      const u = state.civUnits[i];
      if (!u || u.factionId !== faction.id || u.action === 'dead' || u.hp <= 0 || !u.equipment) continue;
      if (u.insideBuildingId != null || u.embarkedIn != null) continue;

      if (u.action === 'equip') {
        const targetB = u.equipBuildingId != null ? getCivBuilding(state, u.equipBuildingId) : null;
        if (!targetB || !targetB.completed || targetB.hp <= 0 || !unitCanEquipFromArmory(u, faction)) {
          u.action = 'idle';
          u.equipBuildingId = null;
          u.targetX = null;
          u.targetY = null;
          continue;
        }
        // Re-assert enlist-style movement toward the Armory (night sleep may have cleared the target)
        if (Number.isFinite(targetB.x)) {
          const tcx = (Number(targetB.x) || 0) + (Number(targetB.w) || 2) * 0.5;
          const tcy = (Number(targetB.y) || 0) + (Number(targetB.h) || 2) * 0.5;
          if (hypot(u.x - tcx, u.y - tcy) > EQUIP_PICKUP_RANGE && u.targetX == null) {
            u.targetX = tcx;
            u.targetY = tcy;
            u.waypoints = null;
          }
        }
        const cx = (Number(targetB.x) || 0) + (Number(targetB.w) || 2) * 0.5;
        const cy = (Number(targetB.y) || 0) + (Number(targetB.h) || 2) * 0.5;
        if (hypot(u.x - cx, u.y - cy) <= EQUIP_PICKUP_RANGE) {
          equipUnitFromArmory(u, faction);
          u.action = 'idle';
          u.equipBuildingId = null;
          u.targetX = null;
          u.targetY = null;
          u.vx = 0;
          u.vy = 0;
        } else {
          // Keep heading toward the Armory
          u.targetX = cx;
          u.targetY = cy;
        }
        continue;
      }

      // Passive auto-pickup if an idle/unarmed unit is already standing right next to an Armory
      if (u.action === 'idle' && !u.playerOrdered && unitCanEquipFromArmory(u, faction)) {
        const b = findNearestArmoryBuilding(state, faction.id, u.x, u.y);
        if (b) {
          const cx = (Number(b.x) || 0) + (Number(b.w) || 2) * 0.5;
          const cy = (Number(b.y) || 0) + (Number(b.h) || 2) * 0.5;
          if (hypot(u.x - cx, u.y - cy) <= EQUIP_PICKUP_RANGE) {
            equipUnitFromArmory(u, faction);
          } else {
            u.action = 'equip';
            u.equipBuildingId = b.id;
            u.targetX = cx;
            u.targetY = cy;
            u.waypoints = null;
          }
        }
      }
    }
  }
}

/** Cancel the last queued craft job at `buildingId` (last-in, first-out). */
export function cancelArmoryCraft(state, buildingId) {
  const b = getCivBuilding(state, buildingId);
  if (!b) return { ok: false, reason: 'invalid_building' };
  if (Array.isArray(b.craftQueue) && b.craftQueue.length > 0) {
    const removed = b.craftQueue.pop();
    return { ok: true, removed, queueLength: b.craftQueue.length };
  }
  return { ok: false, reason: 'queue_empty' };
}

/** Remove one queued craft of `itemId` from `buildingId`'s craft queue. */
export function cancelArmoryCraftItem(state, buildingId, itemId) {
  const b = getCivBuilding(state, buildingId);
  if (!b) return { ok: false, reason: 'invalid_building' };
  if (!Array.isArray(b.craftQueue)) return { ok: false, reason: 'queue_empty' };
  const idx = b.craftQueue.lastIndexOf(itemId);
  if (idx < 0) return { ok: false, reason: 'not_queued' };
  b.craftQueue.splice(idx, 1);
  return { ok: true, removed: itemId, queueLength: b.craftQueue.length };
}

/** Clear the entire craft queue at `buildingId`. Returns how many jobs were removed. */
export function clearArmoryQueue(state, buildingId) {
  const b = getCivBuilding(state, buildingId);
  if (!b) return { ok: false, reason: 'invalid_building', removed: 0 };
  const n = Array.isArray(b.craftQueue) ? b.craftQueue.length : 0;
  if (Array.isArray(b.craftQueue)) b.craftQueue.length = 0;
  return { ok: true, removed: n };
}
