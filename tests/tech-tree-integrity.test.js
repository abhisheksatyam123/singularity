// Protects CIV_TECHS and campaignTechs DAG validity, era monotonicity and resolution of buildings, units and Chronicle milestones.
// Covers civRtsEras.js, campaignResearch.js, civUnits.js, civWeapons.js and civSkills.js.
import { expect, test } from 'bun:test';
import { CIV_ERAS, CIV_TECHS, CIV_TECH_BY_ID } from '../js/config/civ/civRtsEras.js';
import { campaignTechs, campaignTechById } from '../js/config/civ/campaignResearch.js';
import { CIV_BUILDINGS, CIV_BUILDING_BY_ID, CIV_UNIT_BY_ID, CIV_UNIT_TYPES } from '../js/config/civ/civUnits.js';
import { CIV_WEAPONS, CIV_WEAPON_BY_ID } from '../js/config/civ/civWeapons.js';
import { CIV_SKILLS, CIV_SKILL_BY_ID } from '../js/config/civ/civSkills.js';
import { CIV_CIVICS, CIV_UPGRADES } from '../js/config/civ/civCivics.js';
import { FACTORY_RECIPES } from '../js/config/industry/factoryRecipes.js';
import {
  ALL_REGISTERED_ITEMS,
  UNLOCK_DOMAINS,
  getTechUnlockSummary,
  getBuildingTrainRoster,
  getTechUnlocks,
  isItemUnlocked,
  resolveUnitLoadout,
} from '../js/config/progression/techUnlockRegistry.js';
import { HISTORY_TO_CAMPAIGN_TECH } from '../js/simulation/progression/history10kProgression.js';

const ERA_INDEX = new Map(CIV_ERAS.map((e) => [e.id, e.index]));

function verifyDag(techs, label, { enforceEraMonotonic = true } = {}) {
  const byId = new Map();
  for (const t of techs) {
    expect(byId.has(t.id), label + ': duplicate id ' + t.id).toBe(false);
    expect(ERA_INDEX.has(t.eraId), label + ': invalid eraId ' + t.eraId + ' on ' + t.id).toBe(true);
    byId.set(t.id, t);
  }

  const indeg = new Map();
  const kids = new Map();
  for (const t of techs) {
    indeg.set(t.id, (t.prereqs || []).length);
    for (const p of t.prereqs || []) {
      expect(byId.has(p), label + ': missing prereq ' + p + ' in ' + t.id).toBe(true);
      if (enforceEraMonotonic) {
        expect(
          ERA_INDEX.get(byId.get(p).eraId) <= ERA_INDEX.get(t.eraId),
          label + ': era inversion ' + t.id + ' (' + t.eraId + ') requires ' + p + ' (' + byId.get(p).eraId + ')',
        ).toBe(true);
      }
      if (!kids.has(p)) kids.set(p, []);
      kids.get(p).push(t.id);
    }
  }

  const q = [...indeg.entries()].filter(([, d]) => d === 0).map(([id]) => id);
  let visited = 0;
  while (q.length) {
    const u = q.shift();
    visited++;
    for (const v of kids.get(u) || []) {
      indeg.set(v, indeg.get(v) - 1);
      if (indeg.get(v) === 0) q.push(v);
    }
  }
  expect(visited, label + ': cycle detected').toBe(techs.length);
}

function hasAncestor(byId, techId, ancestorId) {
  const seen = new Set();
  const stack = [...(byId.get(techId)?.prereqs || [])];
  while (stack.length) {
    const cur = stack.pop();
    if (cur === ancestorId) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const p of byId.get(cur)?.prereqs || []) stack.push(p);
  }
  return false;
}

test('CIV_TECHS and campaignTechs are valid, acyclic, era-monotonic DAGs', () => {
  expect(CIV_TECHS.length).toBe(111);
  verifyDag(CIV_TECHS, 'CIV_TECHS', { enforceEraMonotonic: true });
  verifyDag(campaignTechs, 'campaignTechs', { enforceEraMonotonic: true });
});

test('all buildings, units, and Chronicle milestones resolve cleanly against the tech tree', () => {
  for (const b of CIV_BUILDINGS) {
    if (!b.techReq) continue;
    const tech = CIV_TECH_BY_ID[b.techReq] ?? campaignTechs.find((t) => t.id === b.techReq); // some are campaign only
    expect(Boolean(tech), 'building ' + b.id + ' references missing tech ' + b.techReq).toBe(true);
    if (Number.isFinite(b.eraMin)) {
      expect(
        ERA_INDEX.get(tech.eraId) <= b.eraMin,
        'building ' + b.id + ' eraMin=' + b.eraMin + ' precedes tech ' + tech.id + ' (' + tech.eraId + ')',
      ).toBe(true);
    }
  }

  for (const u of CIV_UNIT_TYPES) {
    if (!u.techReq) continue;
    const tech = CIV_TECH_BY_ID[u.techReq];
    expect(Boolean(tech), 'unit ' + u.id + ' references missing tech ' + u.techReq).toBe(true);
    if (Number.isFinite(u.eraMin)) {
      expect(
        ERA_INDEX.get(tech.eraId) <= u.eraMin,
        'unit ' + u.id + ' eraMin=' + u.eraMin + ' precedes tech ' + tech.id + ' (' + tech.eraId + ')',
      ).toBe(true);
    }
  }

  for (const [hId, cId] of Object.entries(HISTORY_TO_CAMPAIGN_TECH)) {
    expect(campaignTechById.has(cId), 'Chronicle mapping ' + hId + ' -> missing ' + cId).toBe(true);
  }
});

test('core historical technology causal chains and unit/building ordering are intact', () => {
  const byId = new Map(CIV_TECHS.map((t) => [t.id, t]));
  const chains = [
    ['pottery_kilns', 'bronze_metallurgy', 'iron_smelting', 'blast_furnace', 'coal_coke_smelting', 'bessemer_steel', 'railroad_networks'],
    ['coal_coke_smelting', 'steam_engine', 'electrification_grid', 'aluminum_smelting', 'commercial_aviation'],
    ['industrial_chemistry', 'oil_refining', 'internal_combustion', 'commercial_aviation'],
    ['oil_refining', 'petrochemicals_plastics', 'carbon_fiber_composites', 'photolithography'],
    ['electrification_grid', 'radio_vacuum_tubes', 'transistor', 'integrated_circuit', 'optical_lithography', 'semiconductor_fab', 'photolithography', 'transformer_neural_nets', 'self_improving_agi', 'singularity_core'],
    ['writing_recordkeeping', 'law_codes', 'democracy_civic_law', 'constitutional_law', 'public_education', 'global_trade_standards'],
    ['scientific_method', 'germ_theory_vaccines', 'antibiotics_medicine', 'biotech_crispr', 'self_improving_agi'],
    ['electrification_grid', 'nuclear_fission', 'fusion_power_grid', 'self_improving_agi'],
    // Military historical ordering chains
    ['tribal_spears', 'archery_fletching', 'equestrian_archery'],
    ['wheel_and_chariotry', 'heavy_plow_stirrup', 'stirrups_barding', 'heavy_cavalry_chivalry'],
    ['glassblowing_chemistry', 'black_powder', 'black_powder_handgonnes', 'flintlock_muskets', 'rifled_barrels', 'automatic_firearms'],
  ];

  for (const chain of chains) {
    for (let i = 1; i < chain.length; i++) {
      expect(
        hasAncestor(byId, chain[i], chain[i - 1]),
        'Expected ' + chain[i - 1] + ' to precede ' + chain[i],
      ).toBe(true);
    }
  }

  // Explicit unit & building ordering checks
  expect(CIV_UNIT_BY_ID.archer.eraMin).toBeLessThan(CIV_UNIT_BY_ID.horse_archer.eraMin);
  expect(CIV_UNIT_BY_ID.hand_cannoneer.eraMin).toBeLessThan(CIV_UNIT_BY_ID.musketeer.eraMin);
  expect(CIV_UNIT_BY_ID.musketeer.techReq).toBe('flintlock_muskets');
  expect(CIV_BUILDING_BY_ID.gunsmith_armory.techReq).toBe('flintlock_muskets');
  expect(CIV_BUILDING_BY_ID.archery_range.techReq).toBe('archery_fletching');
  expect(CIV_UNIT_BY_ID.transport_ship.techReq).toBe('sailing_shipwrighting');
  expect(CIV_UNIT_BY_ID.transport_ship.eraMin).toBe(1);
  expect(CIV_UNIT_BY_ID.cannon_galleon.eraMin).toBe(4);
  expect(CIV_BUILDING_BY_ID.castle.techReq).toBe('siege_engineering');
  expect(CIV_BUILDING_BY_ID.castle.eraMin).toBe(3);
  expect(CIV_BUILDING_BY_ID.wonder_versailles.techReq).toBe('constitutional_law');
  expect(CIV_BUILDING_BY_ID.wonder_versailles.eraMin).toBe(4);
});

test('unified 9-domain techUnlockRegistry covers 100% of technologies and validates all items', () => {
  expect(UNLOCK_DOMAINS.length).toBe(9);
  expect(ALL_REGISTERED_ITEMS.length).toBeGreaterThan(500);

  // Every registered item points to a real tech (or is a starter item)
  for (const item of ALL_REGISTERED_ITEMS) {
    if (item.starter) continue;
    const valid = Boolean(CIV_TECH_BY_ID[item.techReq] || campaignTechById.has(item.techReq));
    expect(valid, item.domain + ':' + item.id + ' references missing tech ' + item.techReq).toBe(true);
  }

  // Every upgrade chain in weapons & skills resolves cleanly
  for (const w of CIV_WEAPONS) {
    if (w.upgradesFrom) expect(Boolean(CIV_WEAPON_BY_ID[w.upgradesFrom]), 'missing upgradesFrom ' + w.upgradesFrom).toBe(true);
    for (const uid of w.appliesTo) expect(Boolean(CIV_UNIT_BY_ID[uid]), 'weapon ' + w.id + ' targets unknown unit ' + uid).toBe(true);
  }
  for (const s of CIV_SKILLS) {
    if (s.upgradesFrom) expect(Boolean(CIV_SKILL_BY_ID[s.upgradesFrom]), 'missing upgradesFrom ' + s.upgradesFrom).toBe(true);
    for (const uid of s.appliesTo) expect(Boolean(CIV_UNIT_BY_ID[uid]), 'skill ' + s.id + ' targets unknown unit ' + uid).toBe(true);
  }
  expect(FACTORY_RECIPES.length).toBeGreaterThan(25);
  expect(CIV_CIVICS.length).toBeGreaterThanOrEqual(7);
  expect(CIV_UPGRADES.length).toBeGreaterThanOrEqual(15);

  // 100% of campaign technologies unlock at least 1 concrete item across the 9 domains
  for (const t of campaignTechs) {
    const summary = getTechUnlockSummary(t.id);
    expect(summary.total, 'tech ' + t.id + ' has zero concrete unlocks across all 9 domains').toBeGreaterThan(0);
  }

  // Spot-check single-source gate helper
  expect(isItemUnlocked([], 'units', 'villager')).toBe(true);
  expect(isItemUnlocked([], 'units', 'archer')).toBe(false);
  expect(isItemUnlocked(['archery_fletching'], 'units', 'archer', 1)).toBe(true);
  expect(isItemUnlocked(['archery_fletching'], 'units', 'horse_archer', 1)).toBe(false);
  expect(isItemUnlocked(['archery_fletching', 'equestrian_archery'], 'units', 'horse_archer', 2)).toBe(true);
  expect(getTechUnlocks('photolithography').recipes.length).toBeGreaterThan(0);
});

test('infantry and archers start with inferior early-age gear/skills and scale up across eras', () => {
  // Archer progression: Bronze -> Iron -> Medieval
  const archerBronze = resolveUnitLoadout('archer', ['archery_fletching']);
  const archerIron = resolveUnitLoadout('archer', ['archery_fletching', 'equestrian_archery', 'iron_smelting']);
  const archerMedieval = resolveUnitLoadout('archer', ['archery_fletching', 'equestrian_archery', 'iron_smelting', 'steel_crossbows', 'blast_furnace']);

  expect(archerBronze.weapon.id).toBe('wpn_self_bow');
  expect(archerIron.weapon.id).toBe('wpn_composite_recurve_bow');
  expect(archerMedieval.weapon.id).toBe('wpn_steel_crossbow_warbow');
  expect(archerBronze.effectiveStats.attack).toBeLessThan(archerIron.effectiveStats.attack);
  expect(archerIron.effectiveStats.attack).toBeLessThan(archerMedieval.effectiveStats.attack);
  expect(archerBronze.effectiveStats.armorPiercing).toBeLessThan(archerMedieval.effectiveStats.armorPiercing);
  expect(archerBronze.skills[0].rank).toBeLessThan(archerIron.skills[0].rank);
  expect(archerIron.skills[0].rank).toBeLessThan(archerMedieval.skills[0].rank);

  // Clubman / melee infantry progression: Stone -> Bronze -> Iron -> Medieval
  const clubStone = resolveUnitLoadout('clubman', ['flint_tools', 'woven_baskets']);
  const clubBronze = resolveUnitLoadout('clubman', ['flint_tools', 'woven_baskets', 'bronze_metallurgy']);
  const clubIron = resolveUnitLoadout('clubman', ['flint_tools', 'woven_baskets', 'bronze_metallurgy', 'iron_smelting']);
  const clubMed = resolveUnitLoadout('clubman', ['flint_tools', 'woven_baskets', 'bronze_metallurgy', 'iron_smelting', 'blast_furnace']);

  expect(clubStone.effectiveStats.attack).toBeLessThan(clubBronze.effectiveStats.attack);
  expect(clubBronze.effectiveStats.attack).toBeLessThan(clubIron.effectiveStats.attack);
  expect(clubIron.effectiveStats.attack).toBeLessThan(clubMed.effectiveStats.attack);
  expect(clubStone.effectiveStats.armor).toBeLessThan(clubIron.effectiveStats.armor);

  // Spearman / polearm progression: Stone -> Bronze -> Iron -> Medieval
  const spearStone = resolveUnitLoadout('spearman', ['tribal_spears']);
  const spearIron = resolveUnitLoadout('spearman', ['tribal_spears', 'bronze_metallurgy', 'iron_smelting', 'phalanx_pikes']);
  const spearMed = resolveUnitLoadout('spearman', ['tribal_spears', 'bronze_metallurgy', 'iron_smelting', 'phalanx_pikes', 'blast_furnace']);

  expect(spearStone.effectiveStats.attack).toBeLessThan(spearIron.effectiveStats.attack);
  expect(spearIron.effectiveStats.attack).toBeLessThan(spearMed.effectiveStats.attack);
  expect(spearStone.skills[0].id).toBe('skl_tribal_skirmish');
  expect(spearIron.skills[0].id).toBe('skl_phalanx_brace');
});

test('building training roster hides future-era units and orders current era above past eras', () => {
  // Stone Age (Era 0), no techs yet: Barracks only shows Stone Age units (Clubman ready, Spearman tech-locked)
  const stoneFaction = { eraIndex: 0, unlockedTechs: [], stockpile: { food: 500, wood: 500, stone: 200 } };
  const stoneBarracks = getBuildingTrainRoster('barracks', stoneFaction, 0);
  expect(stoneBarracks.currentEra.map((u) => u.id)).toEqual(['clubman', 'spearman']);
  expect(stoneBarracks.pastEras).toEqual([]);
  expect(stoneBarracks.currentEra[0].techLocked).toBe(false);
  expect(stoneBarracks.currentEra[1].techLocked).toBe(true);
  // Zero future-era units allowed in Stone Age
  for (const forbidden of ['archer', 'hand_cannoneer', 'musketeer', 'rifleman', 'sniper', 'machine_gunner', 'rail_sniper']) {
    expect(stoneBarracks.all.some((u) => u.id === forbidden), forbidden + ' leaked into Stone Age barracks').toBe(false);
  }

  // Bronze Age (Era 1) with tribal_spears & archery_fletching unlocked:
  // Bronze Archer is on top (currentEra), Stone units appear below (pastEras)
  const bronzeFaction = { eraIndex: 1, unlockedTechs: ['tribal_spears', 'archery_fletching'], stockpile: { food: 500, wood: 500, gold: 200 } };
  const bronzeBarracks = getBuildingTrainRoster('barracks', bronzeFaction, 1);
  expect(bronzeBarracks.currentEra.map((u) => u.id)).toEqual(['archer']);
  expect(bronzeBarracks.pastEras.map((u) => u.id)).toEqual(['spearman', 'clubman']);
  expect(bronzeBarracks.all.some((u) => u.id === 'sniper')).toBe(false);

  // Iron Age (Era 2): Iron units top, then Bronze Archer, then Stone units
  const ironFaction = { eraIndex: 2, unlockedTechs: ['tribal_spears', 'archery_fletching', 'phalanx_pikes'], stockpile: { food: 500, wood: 500, iron: 200, gold: 200 } };
  const ironBarracks = getBuildingTrainRoster('barracks', ironFaction, 2);
  expect(ironBarracks.currentEra.map((u) => u.id).sort()).toEqual(['general', 'pikeman', 'skirmisher']);
  expect(ironBarracks.pastEras[0].id).toBe('archer');
  expect(ironBarracks.pastEras[0].eraIndex).toBe(1);
});

test('newer-era units are strictly more expensive and more capable than past-era equivalents', () => {
  const costOf = (id) => Object.values(CIV_UNIT_BY_ID[id].cost || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  const powerOf = (id) => {
    const u = CIV_UNIT_BY_ID[id];
    return Math.round((u.hp || 0) * 0.6 + (u.attack || 0) * 3.5 + (u.armor || 0) * 6 + (u.range || 0) * 5 + (u.armorPiercing || 0) * 2);
  };
  const lines = [
    ['clubman', 'spearman', 'pikeman', 'champion'],
    ['archer', 'skirmisher', 'crossbowman', 'musketeer', 'rifleman', 'sniper', 'rail_sniper'],
    ['war_chariot', 'horse_archer', 'hussar', 'dragoon', 'mounted_rifleman', 'hover_cavalry'],
    ['mangonel', 'field_cannon', 'bombard_cannon', 'artillery'],
    ['galley', 'fire_ship', 'frigate', 'battleship', 'aircraft_carrier'],
    ['fighter_jet', 'attack_helicopter', 'autonomous_drone', 'singularity_mech'],
  ];
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const prev = line[i - 1], cur = line[i];
      expect(costOf(cur), cur + ' should cost more than ' + prev).toBeGreaterThan(costOf(prev));
      expect(powerOf(cur), cur + ' should be more capable than ' + prev).toBeGreaterThan(powerOf(prev));
    }
  }
});
