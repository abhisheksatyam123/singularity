/**
 * Lightweight 3-Commander Delegation System (Steward, Quartermaster, Marshal).
 *
 * Pure simulation module (zero DOM, zero renderer imports).
 * Lets the player focus on Technology, Factory/Mine placement & high-level Strategy
 * while delegated Commanders handle day-to-day equipping, gathering, construction,
 * and settlement defense without ever overriding manual player orders.
 */

import { getCompatibleGearForUnit } from '../../../config/civ/civWeapons.js';
import { getStorageRoom } from '../economy/civStorage.js';
import { campaignMatch } from '../../progression/campaignMatch.js';
import {
  ensureFactionArmory,
  findNearestArmoryBuilding,
  isGearUnlockedForFaction,
  unitCanEquipFromArmory,
} from '../economy/civArmory.js';
import { getCivFaction, issueUnitOrder } from '../units/civUnits.js';
import { cos, hypot, sin } from '../../core/detMath.js';

export const COMMANDER_MODES = Object.freeze({
  steward: Object.freeze(['manual', 'balanced', 'economy', 'war']),
  quartermaster: Object.freeze(['auto', 'manual']),
  marshal: Object.freeze(['defend', 'guard', 'rally', 'manual']),
});

/** Ensure `faction.commanders` is initialized with sensible zero-overhead defaults. */
export function ensureFactionCommanders(faction) {
  if (!faction) return null;
  if (!faction.commanders || typeof faction.commanders !== 'object') {
    faction.commanders = {
      // Steward defaults to 'manual' until toggled or enabled, keeping headless tests deterministic;
      // Quartermaster ('auto') & Marshal ('defend') immediately keep newly trained troops armed & guarding.
      steward: { mode: 'manual' },
      quartermaster: { mode: 'auto' },
      marshal: { mode: 'defend' },
    };
  }
  faction.commanders.steward ??= { mode: 'manual' };
  faction.commanders.quartermaster ??= { mode: 'auto' };
  faction.commanders.marshal ??= { mode: 'defend' };
  return faction.commanders;
}

/** Update a Commander directive mode (`steward`, `quartermaster`, or `marshal`). */
export function setFactionCommanderMode(state, factionId, role, mode) {
  const faction = getCivFaction(state, factionId);
  if (!faction) return { ok: false, reason: 'unknown_faction' };
  const allowed = COMMANDER_MODES[role];
  if (!allowed || !allowed.includes(mode)) return { ok: false, reason: 'invalid_mode' };
  const cmds = ensureFactionCommanders(faction);
  cmds[role].mode = mode;
  return { ok: true, role, mode };
}

/** Quartermaster: automatically sets Factorio-style Armory targets for active & unlocked gear. */
function runQuartermaster(state, faction) {
  const armory = ensureFactionArmory(faction);
  const units = (state.civUnits || []).filter(
    (u) => u && u.factionId === faction.id && u.action !== 'dead' && u.hp > 0,
  );
  const buildings = (state.civBuildings || []).filter(
    (b) => b && b.factionId === faction.id && b.completed && b.hp > 0,
  );
  if (!buildings.length) return;

  // Determine which combat unit types exist or can be trained at completed barracks/workshops
  const activeTypes = new Set();
  let unarmedCount = 0;
  for (const u of units) {
    if (u.equipment) activeTypes.add(u.typeId);
    if (u.equipment && u.role !== 'civilian' && !u.equipment.weapon) unarmedCount++;
  }
  // Always keep basic recruit gear stocked once a Barracks is built
  const hasWorkshop = buildings.some((b) => b.typeId === 'armory_workshop');
  const hasBarracks = buildings.some((b) => b.typeId === 'barracks');
  if (hasWorkshop) activeTypes.add('villager');
  if (hasBarracks || hasWorkshop) activeTypes.add('clubman');
  if (hasBarracks && Array.isArray(faction.unlockedTechs) && faction.unlockedTechs.includes('tribal_spears')) {
    activeTypes.add('spearman');
  }
  if (buildings.some((b) => b.typeId === 'archery_range') || (Array.isArray(faction.unlockedTechs) && faction.unlockedTechs.includes('archery_fletching'))) {
    activeTypes.add('archer');
  }

  const desiredTarget = Math.max(3, Math.min(12, unarmedCount + 3));
  for (const uType of activeTypes) {
    const slots = uType === 'villager' ? ['clothes', 'tool', 'basket'] : ['weapon', 'clothes', 'armor'];
    for (const slot of slots) {
      const isBasket = slot === 'basket';
      const gearKind = isBasket ? 'tool' : slot;
      const unlockedBest = getCompatibleGearForUnit(uType, gearKind)
        .filter((item) => (isBasket ? item.track === 'basket' : item.track !== 'basket'))
        .find((item) => isGearUnlockedForFaction(item, faction));
      if (!unlockedBest) continue;
      // Only auto-target if a completed building can actually craft it
      const canCraftHere = buildings.some((b) => unlockedBest.craftRecipe?.buildings?.includes(b.typeId));
      if (!canCraftHere) continue;
      const curTarget = Number(armory.targets[unlockedBest.id]) || 0;
      if (curTarget < desiredTarget) armory.targets[unlockedBest.id] = desiredTarget;
    }
  }
}

/** Steward: assigns truly idle, unordered villagers to unfinished buildings or needed raw materials. */
function runSteward(state, faction, mode) {
  if (mode === 'manual') return;
  const idleVillagers = (state.civUnits || []).filter(
    (u) =>
      u &&
      u.factionId === faction.id &&
      u.typeId === 'villager' &&
      u.action === 'idle' &&
      !u.playerOrdered &&
      u.insideBuildingId == null &&
      u.embarkedIn == null &&
      u.targetBuildingId == null &&
      (u.targetResourceId == null || u.action === 'idle') &&
      u.treeTileX == null,
  );
  if (!idleVillagers.length) return;

  // 1. Finish any placed unfinished building first
  const unfinished = (state.civBuildings || []).find(
    (b) => b && b.factionId === faction.id && !b.completed && b.hp > 0,
  );
  if (unfinished) {
    const v = idleVillagers.shift();
    if (v) {
      issueUnitOrder(state, [v.id], { type: 'build', buildingId: unfinished.id });
      v.playerOrdered = false;
    }
  }
  if (!idleVillagers.length) return;

  // 2. Pick whichever raw resource is lowest relative to Steward focus
  const stock = faction.stockpile || {};
  const wantFood = mode === 'economy' ? 240 : 160;
  const wantWood = mode === 'war' ? 260 : 180;
  const wantStone = mode === 'war' ? 160 : 90;
  const priorities = [
    { key: 'food', ratio: (Number(stock.food) || 0) / wantFood },
    { key: 'wood', ratio: (Number(stock.wood) || 0) / wantWood },
    { key: 'stone', ratio: (Number(stock.stone) || 0) / wantStone },
  ].sort((a, b) => a.ratio - b.ratio);

  const room = getStorageRoom(state, faction.id);
  const nodes = (state.civResources || []).filter(r => r && r.amount > 0);
  if (!nodes.length) return;

  for (const v of idleVillagers.slice(0, 3)) {
    let chosen = null;
    for (const p of priorities) {
      let best = null;
      let bestD2 = 40 * 40;
      for (const n of nodes) {
        const k = String(n.type || n.resourceType || '').toLowerCase();
        const match =
          (p.key === 'food' && (k === 'food' || k === 'berry' || k === 'berries')) ||
          (p.key === 'wood' && (k === 'wood' || k === 'timber' || k === 'forest')) ||
          (p.key === 'stone' && (k === 'stone' || k === 'iron' || k === 'gold'));
        const type = p.key === 'stone' ? k : p.key;
        if (!match || !(room[type] > 0)) continue;
        const d2 = (n.x - v.x) ** 2 + (n.y - v.y) ** 2;
        if (d2 < bestD2) { bestD2 = d2; best = n; }
      }
      if (best) { chosen = best; break; }
    }
    if (chosen) {
      issueUnitOrder(state, [v.id], { type: 'gather', resourceId: chosen.id });
      v.playerOrdered = false;
    }
  }
}

/** Marshal: routes unarmed troops to Armory and stages equipped idle troops by Commander posture. */
function runMarshal(state, faction, mode) {
  if (mode === 'manual') return;
  const buildings = (state.civBuildings || []).filter(
    (b) => b && b.factionId === faction.id && b.completed && b.hp > 0,
  );
  if (!buildings.length) return;

  const anchor =
    (mode === 'rally' && buildings.find((b) => b.typeId === 'barracks')) ||
    (mode === 'guard' && buildings.find((b) => b.typeId === 'lumber_camp' || b.typeId === 'quarry_camp')) ||
    buildings.find((b) => b.typeId === 'civic_center') ||
    buildings[0];
  const ax = Number.isFinite(anchor.rallyX) && mode === 'rally'
    ? anchor.rallyX
    : (Number(anchor.x) || 0) + (Number(anchor.w) || 2) * 0.5;
  const ay = Number.isFinite(anchor.rallyY) && mode === 'rally'
    ? anchor.rallyY
    : (Number(anchor.y) || 0) + (Number(anchor.h) || 2) + 2.5;

  let slot = 0;
  for (const u of state.civUnits || []) {
    if (!u || u.factionId !== faction.id || u.action === 'dead' || u.hp <= 0) continue;
    if (u.role === 'civilian' || u.playerOrdered || u.insideBuildingId != null || u.embarkedIn != null) continue;
    if (u.action !== 'idle') continue;

    // Priority 1: If unarmed or upgradable and gear is in Armory stock, send to Armory!
    if (u.equipment && unitCanEquipFromArmory(u, faction)) {
      const arm = findNearestArmoryBuilding(state, faction.id, u.x, u.y);
      if (arm) {
        u.action = 'equip';
        u.equipBuildingId = arm.id;
        u.targetX = (Number(arm.x) || 0) + (Number(arm.w) || 2) * 0.5;
        u.targetY = (Number(arm.y) || 0) + (Number(arm.h) || 2) * 0.5;
        u.waypoints = null;
        continue;
      }
    }

    // Priority 2: Hold a neat protective perimeter around the Marshal's anchor
    const angle = (slot++ % 10) * (Math.PI * 2 / 10);
    const radius = mode === 'rally' ? 2.0 : 4.2;
    const gx = ax + cos(angle) * radius;
    const gy = ay + sin(angle) * radius;
    if (hypot(u.x - gx, u.y - gy) > 5.5) {
      u.postX = gx;
      u.postY = gy;
      u.targetX = gx;
      u.targetY = gy;
      u.action = 'walk';
      u.waypoints = null;
    }
  }
}

/** Tick delegated Commanders every 30 simulation ticks (~1.25s) to keep CPU cost near zero. */
export function tickCivCommanders(state) {
  if (!state || !Array.isArray(state.civFactions)) return;
  if (!campaignMatch(state)) return;
  if ((Number(state.tick) || 0) % 30 !== 0) return;

  const player = getCivFaction(state, 1);
  if (!player) return;
  const cmds = ensureFactionCommanders(player);
  if (cmds.quartermaster.mode === 'auto') runQuartermaster(state, player);
  if (cmds.steward.mode !== 'manual') runSteward(state, player, cmds.steward.mode);
  if (cmds.marshal.mode !== 'manual') runMarshal(state, player, cmds.marshal.mode);
}
