// Protects canonical { ok: false, reason: tech_locked, tech } refusals and full accounting of all 30 CIV_SKILLS.
// Covers techUnlockRegistry.js, techGates.js, civCombat.js and civSkills.js.
import { expect, test } from 'bun:test';
import { tickCivCombat } from '../js/simulation/civ/combat/civCombat.js';
import { CIV_UNIT_BY_ID } from '../js/config/civ/civUnits.js';
import { CIV_SKILLS } from '../js/config/civ/civSkills.js';
import { checkItemGate } from '../js/config/progression/techUnlockRegistry.js';
import {
  checkTechGate,
  checkSkillGate,
  checkCivicGate,
  checkUpgradeGate,
  factionHasTech,
  getFactionTechGateMods,
} from '../js/simulation/civ/progression/techGates.js';
import {
  SKILL_TICKS_PER_SEC,
  UNIMPLEMENTED_SKILL_IDS,
  getFactionSkillCache,
  getPassiveProfile,
} from '../js/simulation/civ/combat/civSkillEffects.js';

function makeUnit(id, factionId, typeId, x, y, extra = {}) {
  const def = CIV_UNIT_BY_ID[typeId];
  return {
    id,
    factionId,
    typeId,
    role: def?.role || 'infantry',
    x,
    y,
    vx: 0,
    vy: 0,
    hp: def?.hp || 60,
    maxHp: def?.hp || 60,
    action: 'idle',
    stance: 'aggressive',
    attackCooldown: 0,
    targetUnitId: null,
    targetBuildingId: null,
    dir: 'e',
    ...extra,
  };
}

function makeBuilding(id, factionId, typeId, x, y, extra = {}) {
  return {
    id,
    factionId,
    typeId,
    x,
    y,
    w: 2,
    h: 2,
    hp: 500,
    maxHp: 500,
    completed: true,
    ...extra,
  };
}

function makeBattleState(factions, units, buildings = [], extra = {}) {
  return {
    tick: 1,
    nextCivId: 1000,
    map: { width: 128, height: 128 },
    civFactions: factions,
    civUnits: units,
    civBuildings: buildings,
    civProjectiles: [],
    civVfxEvents: [],
    civSfxQueue: [],
    civFloatingEvents: [],
    civDiplomacy: { '1:2': { state: 'war' } },
    ...extra,
  };
}

test('locked tech gates return canonical { ok: false, reason: tech_locked, tech }', () => {
  const emptyFaction = { id: 1, unlockedTechs: [], eraIndex: 0 };
  expect(checkTechGate(emptyFaction, 'archery_fletching')).toEqual({
    ok: false,
    reason: 'tech_locked',
    tech: 'archery_fletching',
  });
  expect(checkSkillGate(emptyFaction, 'skl_loose_volley')).toEqual({
    ok: false,
    reason: 'tech_locked',
    tech: 'archery_fletching',
  });
  expect(checkCivicGate(emptyFaction, 'civ_civic_democracy')).toEqual({
    ok: false,
    reason: 'tech_locked',
    tech: 'democracy_civic_law',
  });
  expect(checkUpgradeGate(emptyFaction, 'upg_radio_radar_net')).toEqual({
    ok: false,
    reason: 'tech_locked',
    tech: 'radio_vacuum_tubes',
  });
  expect(checkItemGate(emptyFaction, 'skills', 'skl_loose_volley')).toEqual({
    ok: false,
    reason: 'tech_locked',
    tech: 'archery_fletching',
  });

  // Unlocking opens every gate
  const unlocked = { id: 1, unlockedTechs: ['archery_fletching', 'democracy_civic_law', 'radio_vacuum_tubes'], eraIndex: 7 };
  expect(checkTechGate(unlocked, 'archery_fletching').ok).toBe(true);
  expect(checkSkillGate(unlocked, 'skl_loose_volley').ok).toBe(true);
  expect(checkCivicGate(unlocked, 'civ_civic_democracy').ok).toBe(true);
  expect(checkUpgradeGate(unlocked, 'upg_radio_radar_net').ok).toBe(true);
  expect(checkItemGate(unlocked, 'skills', 'skl_loose_volley').ok).toBe(true);
});

test('all 30 CIV_SKILLS are accounted for with zero skipped skills', () => {
  expect(CIV_SKILLS.length).toBe(30);
  expect(UNIMPLEMENTED_SKILL_IDS.size).toBe(0);
});

test('passive skill: skl_tribal_skirmish boosts spearman vs cavalry only after tech', () => {
  const runCase = (techs) => {
    const f1 = { id: 1, unlockedTechs: techs, eraIndex: 2 };
    const f2 = { id: 2, unlockedTechs: [], eraIndex: 2 };
    const spear = makeUnit(1, 1, 'spearman', 10, 10);
    const cav = makeUnit(2, 2, 'cavalry', 10.8, 10, { stance: 'stand_ground', attackCooldown: 999 });
    const st = makeBattleState([f1, f2], [spear, cav]);
    tickCivCombat(st);
    return cav.maxHp - cav.hp;
  };
  const dmgBefore = runCase([]);
  const dmgAfter = runCase(['tribal_spears']);
  expect(dmgAfter).toBeGreaterThan(dmgBefore);
});

test('passive skill: skl_rifled_marksmanship extends rifleman range only after tech', () => {
  const baseRange = CIV_UNIT_BY_ID.rifleman.range;
  const dist = baseRange + 0.6; // out of base range, inside +1.0 rifled range
  const runCase = (techs) => {
    const f1 = { id: 1, unlockedTechs: techs, eraIndex: 5 };
    const f2 = { id: 2, unlockedTechs: [], eraIndex: 5 };
    const shooter = makeUnit(1, 1, 'rifleman', 10, 10, { stance: 'stand_ground' });
    const target = makeUnit(2, 2, 'spearman', 10 + dist, 10, { stance: 'stand_ground', attackCooldown: 999 });
    const st = makeBattleState([f1, f2], [shooter, target]);
    tickCivCombat(st);
    return st.civProjectiles.length;
  };
  expect(runCase([])).toBe(0);
  expect(runCase(['rifled_barrels'])).toBe(1);
});

test('passive skill: skl_antibiotic_trauma applies hpMult once and survives reload', () => {
  const f1 = { id: 1, unlockedTechs: ['antibiotics_medicine'], eraIndex: 6 };
  const f2 = { id: 2, unlockedTechs: [], eraIndex: 6 };
  const soldier = makeUnit(1, 1, 'rifleman', 10, 10);
  const baseMax = soldier.maxHp;
  const st = makeBattleState([f1, f2], [soldier]);
  tickCivCombat(st);
  const boostedMax = soldier.maxHp;
  expect(boostedMax).toBe(Math.round(baseMax * 1.15));
  expect(soldier.skillHpApplied).toBe(1.15);

  // Damage soldier slightly, set old lastHitTick for out-of-combat regen
  soldier.hp = boostedMax - 10;
  soldier.lastHitTick = -200;

  // Save/reload round-trip must NOT double-multiply maxHp
  const reloaded = JSON.parse(JSON.stringify(st));
  reloaded.tick += 1;
  tickCivCombat(reloaded);
  const rSoldier = reloaded.civUnits[0];
  expect(rSoldier.maxHp).toBe(boostedMax);
  expect(rSoldier.hp).toBeGreaterThan(boostedMax - 10);
});

test('aura skill: skl_supply_train_aura restores supplied flag and speeds reload only after tech', () => {
  const runCase = (techs) => {
    const f1 = { id: 1, unlockedTechs: techs, eraIndex: 4 };
    const f2 = { id: 2, unlockedTechs: [], eraIndex: 4 };
    const wagon = makeUnit(1, 1, 'supply_wagon', 10, 10, { stance: 'stand_ground' });
    const ally = makeUnit(2, 1, 'spearman', 12, 10, { supplied: false, stance: 'aggressive' });
    const enemy = makeUnit(3, 2, 'spearman', 12.8, 10, { stance: 'stand_ground', attackCooldown: 999 });
    const st = makeBattleState([f1, f2], [wagon, ally, enemy]);
    tickCivCombat(st);
    return { supplied: ally.supplied, cooldown: ally.attackCooldown };
  };
  const before = runCase([]);
  const after = runCase(['logistics_supply_trains']);
  expect(before.supplied).toBe(false);
  expect(after.supplied).toBe(true);
  expect(after.cooldown).toBeLessThan(before.cooldown);
});

test('aura skill: skl_gps_fire_control grants range bonus to artillery and nearby allies', () => {
  const runCase = (techs) => {
    const f1 = { id: 1, unlockedTechs: techs, eraIndex: 6 };
    const f2 = { id: 2, unlockedTechs: [], eraIndex: 6 };
    const arty = makeUnit(1, 1, 'artillery', 10, 10, { stance: 'stand_ground', attackCooldown: 999 });
    const rifle = makeUnit(2, 1, 'rifleman', 11, 10, { stance: 'stand_ground' });
    const enemy = makeUnit(3, 2, 'spearman', 11 + CIV_UNIT_BY_ID.rifleman.range + 0.5, 10, { stance: 'stand_ground', attackCooldown: 999 });
    const st = makeBattleState([f1, f2], [arty, rifle, enemy]);
    tickCivCombat(st);
    return st.civProjectiles.length;
  };
  expect(runCase([])).toBe(0);
  expect(runCase(['gps_logistics'])).toBe(1);
});

test('active skill: skl_loose_volley fires burst only after tech, respects cooldown, works for rival', () => {
  const runBurst = (techs, factionId) => {
    const otherId = factionId === 1 ? 2 : 1;
    const fA = { id: factionId, unlockedTechs: techs, eraIndex: 2 };
    const fB = { id: otherId, unlockedTechs: [], eraIndex: 2 };
    const archer = makeUnit(1, factionId, 'archer', 10, 10, { stance: 'stand_ground' });
    const target = makeUnit(2, otherId, 'spearman', 13, 10, { stance: 'stand_ground', attackCooldown: 999, hp: 500, maxHp: 500 });
    const st = makeBattleState([fA, fB], [archer, target]);
    tickCivCombat(st);
    return { shots: st.civProjectiles.length, cd: archer.skillCooldowns?.skl_loose_volley || 0 };
  };

  // Before tech: 1 normal arrow, no skill cooldown
  expect(runBurst([], 1)).toEqual({ shots: 1, cd: 0 });
  // After tech (player): 2 burst arrows + 18s cooldown
  const pAfter = runBurst(['archery_fletching'], 1);
  expect(pAfter.shots).toBe(2);
  expect(pAfter.cd).toBe(1 + 18 * SKILL_TICKS_PER_SEC);
  // After tech (rival): same effect for rival faction
  const rAfter = runBurst(['archery_fletching'], 2);
  expect(rAfter.shots).toBe(2);
  expect(rAfter.cd).toBe(1 + 18 * SKILL_TICKS_PER_SEC);
});

test('save and reload during active-skill cooldown preserves cooldown accurately', () => {
  const f1 = { id: 1, unlockedTechs: ['archery_fletching'], eraIndex: 2 };
  const f2 = { id: 2, unlockedTechs: [], eraIndex: 2 };
  const archer = makeUnit(1, 1, 'archer', 10, 10, { stance: 'stand_ground' });
  const target = makeUnit(2, 2, 'spearman', 13, 10, { stance: 'stand_ground', attackCooldown: 999, hp: 1000, maxHp: 1000 });
  const st = makeBattleState([f1, f2], [archer, target]);

  // First shot triggers skl_loose_volley (2 projectiles)
  tickCivCombat(st);
  expect(st.civProjectiles.length).toBe(2);
  const expectedReadyTick = st.civUnits[0].skillCooldowns.skl_loose_volley;
  expect(expectedReadyTick).toBe(1 + 18 * SKILL_TICKS_PER_SEC);

  // Save/reload mid-cooldown (tick 50)
  st.civProjectiles.length = 0;
  st.tick = 50;
  st.civUnits[0].attackCooldown = 0;
  const reloaded = JSON.parse(JSON.stringify(st));
  tickCivCombat(reloaded);
  // Must NOT re-fire burst while on cooldown
  expect(reloaded.civProjectiles.length).toBe(1);
  expect(reloaded.civUnits[0].skillCooldowns.skl_loose_volley).toBe(expectedReadyTick);

  // Advance to ready tick and fire again -> burst returns (2 projectiles)
  reloaded.civProjectiles.length = 0;
  reloaded.tick = expectedReadyTick;
  reloaded.civUnits[0].attackCooldown = 0;
  tickCivCombat(reloaded);
  expect(reloaded.civProjectiles.length).toBe(2);
});

test('determinism: two identical combat runs with passive, aura, and active skills match exactly', () => {
  const runSim = () => {
    const f1 = { id: 1, unlockedTechs: ['tribal_spears', 'archery_fletching', 'logistics_supply_trains', 'stirrups_barding'], eraIndex: 4 };
    const f2 = { id: 2, unlockedTechs: ['tribal_spears', 'archery_fletching'], eraIndex: 4 };
    const units = [
      makeUnit(1, 1, 'knight', 10, 10),
      makeUnit(2, 1, 'archer', 8, 10),
      makeUnit(3, 1, 'supply_wagon', 7, 10, { stance: 'stand_ground' }),
      makeUnit(4, 2, 'spearman', 11, 10),
      makeUnit(5, 2, 'archer', 14, 10),
    ];
    const st = makeBattleState([f1, f2], units);
    for (let t = 1; t <= 80; t++) {
      st.tick = t;
      tickCivCombat(st);
    }
    return {
      units: st.civUnits.map((u) => ({ id: u.id, hp: u.hp, x: u.x, y: u.y, cd: u.skillCooldowns || null })),
      projectiles: st.civProjectiles.length,
    };
  };
  expect(runSim()).toEqual(runSim());
});

test('cache updates immediately when a faction unlocks a new tech', () => {
  const faction = { id: 1, unlockedTechs: [], eraIndex: 4 };
  expect(factionHasTech(faction, 'rifled_barrels')).toBe(false);
  expect(getPassiveProfile(faction, 'rifleman').rangeBonus).toBe(0);
  expect(getFactionSkillCache(faction).hasAnySkill).toBe(false);
  expect(getFactionTechGateMods(faction).hasAnyCombatGate).toBe(false);

  faction.unlockedTechs.push('rifled_barrels');
  expect(factionHasTech(faction, 'rifled_barrels')).toBe(true);
  expect(getPassiveProfile(faction, 'rifleman').rangeBonus).toBe(1.0);
  expect(getFactionSkillCache(faction).hasAnySkill).toBe(true);

  faction.unlockedTechs.push('black_powder');
  expect(getFactionTechGateMods(faction).globalBuildingDmgMult).toBeCloseTo(1.15, 5);
});

test('techGates combat effects: black_powder, hydraulic_concrete, democracy civic, radar upgrade', () => {
  const runBuildingDmg = (attackerTechs, defenderTechs) => {
    const f1 = { id: 1, unlockedTechs: attackerTechs, eraIndex: 5 };
    const f2 = { id: 2, unlockedTechs: defenderTechs, eraIndex: 5 };
    const ram = makeUnit(1, 1, 'battering_ram', 10.3, 10, { targetBuildingId: 100 });
    const b = makeBuilding(100, 2, 'watchtower', 11, 9);
    const st = makeBattleState([f1, f2], [ram], [b]);
    tickCivCombat(st);
    return b.maxHp - b.hp;
  };
  const baseDmg = runBuildingDmg([], []);
  const powderDmg = runBuildingDmg(['black_powder'], []);
  const concreteDmg = runBuildingDmg([], ['hydraulic_concrete']);
  const demoDmg = runBuildingDmg(['democracy_civic_law'], []);
  expect(baseDmg).toBeGreaterThan(0);
  expect(powderDmg).toBeGreaterThan(baseDmg);
  expect(concreteDmg).toBeLessThan(baseDmg);
  expect(demoDmg).toBeGreaterThan(baseDmg);

  // Check radio_vacuum_tubes anti-air upgrade against stealth_bomber
  const runAntiAir = (techs) => {
    const f1 = { id: 1, unlockedTechs: techs, eraIndex: 6 };
    const f2 = { id: 2, unlockedTechs: [], eraIndex: 6 };
    const aa = makeUnit(1, 1, 'aa_gun', 10, 10, { stance: 'stand_ground' });
    const bomber = makeUnit(2, 2, 'stealth_bomber', 13, 10, { stance: 'stand_ground', attackCooldown: 999 });
    const st = makeBattleState([f1, f2], [aa, bomber]);
    tickCivCombat(st);
    return st.civProjectiles[0]?.damage || 0;
  };
  expect(runAntiAir(['radio_vacuum_tubes'])).toBeGreaterThan(runAntiAir([]));
});

import { isUnlocked, unlockRefusal, requirementOf } from '../js/simulation/progression/unlocks.js';
import { campaignBuildCost } from '../js/simulation/civ/progression/techGates.js';
import {
  getUnitSkillSpeedMult,
  unitIgnoresTerrain,
  unitCanMoveAndShoot,
} from '../js/simulation/civ/combat/civSkillEffects.js';
import { computeFactionPopStats, startCivResearch, tickCivUnits } from '../js/simulation/civ/units/civUnits.js';
import { TICKS_PER_DAY } from '../js/simulation/core/constants.js';

function makeCampaignState(unlockedTechs = [], eraId = 'bronze_iron_age', year = -1000, eraIndex = 2) {
  return {
    tick: 10,
    nextCivId: 500,
    map: { width: 64, height: 64, tiles: null },
    history10k: { enabled: true, eraId, historicalYear: year },
    civRts: {},
    civFactions: [{
      id: 1,
      isPlayer: true,
      eraIndex,
      eraId: eraIndex === 0 ? 'stone_age' : eraIndex === 1 ? 'bronze_age' : 'iron_classical',
      unlockedTechs: [...unlockedTechs],
      stockpile: { food: 2000, wood: 2000, stone: 2000, gold: 2000, iron: 2000, oil: 2000, science: 2000, compute: 2000 },
      activeResearch: null,
      popCap: 20,
    }],
    civBuildings: [{
      id: 1, factionId: 1, typeId: 'civic_center', x: 10, y: 10, w: 3, h: 3, hp: 1000, maxHp: 1000, completed: true, trainQueue: [], residentIds: [],
    }],
    civUnits: [],
    civProjectiles: [],
    civVfxEvents: [],
    civSfxQueue: [],
    civFloatingEvents: [],
    civDiplomacy: {},
  };
}

test('unlocks.js enforces entry.techReq in campaign and names the missing technology', () => {
  const lockedState = makeCampaignState([], 'bronze_iron_age', -1000, 2);
  // A save from before this rule keeps what it had; new games carry the techLocks mark.
  expect(isUnlocked(lockedState, 'road', 'avenue')).toBe(true);
  lockedState.history10k.techLocks = true;
  // road:avenue is era 1 + techReq: 'paved_stone_roads'
  expect(isUnlocked(lockedState, 'road', 'avenue')).toBe(false);
  expect(unlockRefusal(lockedState, 'road', 'avenue')).toContain('Paved Stone Roads');
  expect(requirementOf(lockedState, 'road', 'avenue')).toEqual({ id: 'paved_stone_roads', name: 'Paved Stone Roads' });

  // Stone Age starter road/surface/stop/depot stay unlocked with 0 techs
  const stoneState = makeCampaignState([], 'neolithic_wilderness', -8000, 0);
  stoneState.history10k.techLocks = true;
  expect(isUnlocked(stoneState, 'road', 'street')).toBe(true);
  expect(isUnlocked(stoneState, 'surface', 'dirt')).toBe(true);
  expect(isUnlocked(stoneState, 'stop', 'truck')).toBe(true);
  expect(isUnlocked(stoneState, 'depot', 'road')).toBe(true);

  // Researching paved_stone_roads opens road:avenue
  lockedState.civFactions[0].unlockedTechs.push('paved_stone_roads');
  expect(isUnlocked(lockedState, 'road', 'avenue')).toBe(true);
  expect(unlockRefusal(lockedState, 'road', 'avenue')).toBeNull();
});

test('campaignBuildCost discounts only in campaign when buildCostMult < 1', () => {
  const camp = makeCampaignState([], 'bronze_iron_age', -1000, 1);
  const f = camp.civFactions[0];
  const def = { cost: { wood: 100, stone: 50 } };
  expect(campaignBuildCost(camp, f, def)).toBe(def.cost);

  f.unlockedTechs.push('law_codes'); // civ_codified_law: buildCostMult 0.94
  expect(campaignBuildCost(camp, f, def)).toEqual({ wood: 94, stone: 47 });

  // Non-campaign (skirmish) leaves def.cost untouched
  const skirmish = { ...camp, history10k: { enabled: false } };
  expect(campaignBuildCost(skirmish, f, def)).toBe(def.cost);
});

test('civUnits campaign hooks: popCapMult, techCostMult, researchMult', () => {
  const sBase = makeCampaignState([], 'bronze_iron_age', -1000, 2);
  const basePop = computeFactionPopStats(sBase, 1).popCap;

  const sUp = makeCampaignState(['aqueduct_engineering', 'writing_recordkeeping', 'printing_press'], 'medieval_feudal', 1450, 3);
  const upPop = computeFactionPopStats(sUp, 1).popCap;
  expect(upPop).toBeGreaterThan(basePop);

  // techCostMult (printing_press: 0.92) reduces campaign research cost
  const beforeGold = sUp.civFactions[0].stockpile.food;
  const r = startCivResearch(sUp, 1, 'flint_tools');
  expect(r.ok).toBe(true);
  expect(sUp.civFactions[0].stockpile.food).toBeGreaterThan(beforeGold - 40);

  // researchMult (> 1) speeds up campaign research tick progress
  tickCivUnits(sUp);
  expect(sUp.civFactions[0].activeResearch.progress).toBeGreaterThan(1);
  expect(sUp.civFactions[0].activeResearch.required).toBeGreaterThan(0);
  expect(TICKS_PER_DAY).toBeGreaterThan(0);
});

test('skill movement helpers: speedBonus, active speedMult, slow debuff, ignoresTerrain, moveAndShoot', () => {
  const f = { id: 1, unlockedTechs: [] };
  const u = makeUnit(1, 1, 'horse_archer', 10, 10, { forceMove: true, action: 'walk' });
  expect(getUnitSkillSpeedMult(f, u, 10)).toBe(1);
  expect(unitIgnoresTerrain(u, 10)).toBe(false);
  expect(unitCanMoveAndShoot(f, 'horse_archer')).toBe(false);

  f.unlockedTechs.push('equestrian_archery');
  expect(getUnitSkillSpeedMult(f, u, 10)).toBeCloseTo(1.15, 5);
  expect(unitCanMoveAndShoot(f, 'horse_archer')).toBe(true);

  // Active speed & ignore-terrain buffs
  u.skillSpeedMult = 1.6;
  u.skillSpeedUntilTick = 50;
  u.skillIgnoreTerrainUntilTick = 50;
  expect(getUnitSkillSpeedMult(f, u, 20)).toBeCloseTo(1.15 * 1.6, 5);
  expect(unitIgnoresTerrain(u, 20)).toBe(true);
  expect(unitIgnoresTerrain(u, 60)).toBe(false);

  // Suppressed debuff slows unit to 0.6x
  u.skillSpeedUntilTick = 0;
  u.skillSuppressedUntilTick = 50;
  expect(getUnitSkillSpeedMult(f, u, 20)).toBeCloseTo(1.15 * 0.6, 5);
});
