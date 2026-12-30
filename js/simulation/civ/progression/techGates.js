/**
 * Central faction technology gate helpers, cached civic/upgrade modifiers, and
 * modest direct simulation effects for technologies whose primary subsystems
 * (recipes, transport UNLOCKS, economy/research hooks) live outside combat.
 *
 * Pure simulation module: zero DOM, zero Math.random, zero Date, zero performance.now.
 * Cache per faction is keyed by unlockedTechs count (plus last id for swap safety).
 * When a faction has no unlocked techs, shared frozen zero-cost defaults are returned.
 */

import { CIV_CIVICS, CIV_CIVIC_BY_ID, CIV_UPGRADES, CIV_UPGRADE_BY_ID } from '../../../config/civ/civCivics.js';
import { CIV_SKILL_BY_ID } from '../../../config/civ/civSkills.js';
import { campaignMatch } from '../../progression/campaignMatch.js';

/** Civics actively applied inside civCombat.js today. */
export const ENFORCED_CIVIC_IDS = Object.freeze([
  'civ_civic_democracy',
]);

/** Upgrades actively applied inside civCombat.js today. */
export const ENFORCED_UPGRADE_IDS = Object.freeze([
  'upg_scientific_empiricism',
  'upg_radio_radar_net',
]);

/**
 * Small, historically fitting combat/survival effects applied in civCombat.js
 * ONLY when a faction has unlocked the named tech in `faction.unlockedTechs`.
 * Skirmish and Battle Lab factions start with `unlockedTechs: []`, so they see zero change.
 */
export const TECH_GATE_EFFECTS = Object.freeze({
  // Stone Age
  fire_hearths: Object.freeze({ outOfCombatRegen: 0.5, roles: Object.freeze(['civilian', 'infantry', 'ranged']), label: 'Cooked food & watchfires' }),
  domestication_and_plow: Object.freeze({ outOfCombatRegen: 0.5, roles: Object.freeze(['civilian']), label: 'Agricultural food surplus' }),
  // Bronze Age
  law_codes: Object.freeze({ attackMult: 1.03, label: 'Codified militia discipline' }),
  writing_recordkeeping: Object.freeze({ cooldownMult: 0.97, label: 'Written muster & drill logs' }),
  // Iron & Classical
  aqueduct_engineering: Object.freeze({ outOfCombatRegen: 0.5, label: 'Clean water garrison health' }),
  coinage_markets: Object.freeze({ attackMult: 1.03, label: 'Paid standing troops' }),
  glassblowing_chemistry: Object.freeze({ rangedAttackMult: 1.06, label: 'Incendiary glass flasks' }),
  hydraulic_concrete: Object.freeze({ buildingArmor: 1, label: 'Hydraulic concrete masonry' }),
  mathematics_astronomy: Object.freeze({ rangeBonus: 0.25, roles: Object.freeze(['siege', 'ranged']), label: 'Surveyed firing tables' }),
  paved_stone_roads: Object.freeze({ cooldownMult: 0.96, label: 'Rapid road resupply cadence' }),
  // Medieval & Feudal
  banking_bookkeeping: Object.freeze({ attackMult: 1.03, label: 'Financed mercenary & supply contracts' }),
  black_powder: Object.freeze({ buildingDmgMult: 1.15, label: 'Early black-powder sapping' }),
  printing_press: Object.freeze({ cooldownMult: 0.96, label: 'Printed drill manuals' }),
  // Gunpowder & Maritime
  coal_coke_smelting: Object.freeze({ armorBonus: 1, roles: Object.freeze(['infantry', 'cavalry']), label: 'Hardened coke-smelted plate' }),
  industrial_chemistry: Object.freeze({ explosiveAttackMult: 1.1, label: 'Refined high-explosive propellant' }),
  // Industrial & Steam
  portland_cement: Object.freeze({ buildingArmor: 2, label: 'Reinforced Portland-cement bastions' }),
  public_education: Object.freeze({ attackMult: 1.04, label: 'Literate NCO corps' }),
  railroad_networks: Object.freeze({ cooldownMult: 0.95, label: 'Rail-fed ammunition cadence' }),
  steam_engine: Object.freeze({ buildingDmgMult: 1.08, roles: Object.freeze(['siege', 'naval']), label: 'Steam-driven heavy machinery' }),
  telegraph_comms: Object.freeze({ rangeBonus: 0.35, roles: Object.freeze(['siege', 'ranged']), label: 'Telegraph artillery spotting' }),
  // Modern & Information
  aluminum_smelting: Object.freeze({ armorBonus: 1, roles: Object.freeze(['air_ai']), label: 'Duralumin airframes' }),
  assembly_line: Object.freeze({ cooldownMult: 0.95, roles: Object.freeze(['armor', 'ranged']), label: 'Standardized ammo & parts' }),
  automated_warehousing: Object.freeze({ cooldownMult: 0.96, label: 'Automated munitions dispatch' }),
  carbon_fiber_composites: Object.freeze({ armorBonus: 1, roles: Object.freeze(['armor', 'air_ai']), label: 'Composite armor plating' }),
  containerization: Object.freeze({ cooldownMult: 0.96, label: 'Intermodal supply turnaround' }),
  electrification_grid: Object.freeze({ buildingArmor: 1, label: 'Electrified perimeter & searchlights' }),
  global_trade_standards: Object.freeze({ attackMult: 1.04, label: 'Standardized NATO-style interoperability' }),
  haber_bosch_fertilizer: Object.freeze({ explosiveAttackMult: 1.08, label: 'Synthetic nitrate propellants' }),
  integrated_circuit: Object.freeze({ cooldownMult: 0.95, roles: Object.freeze(['armor', 'air_ai']), label: 'Digital fire-control cycles' }),
  internet_protocols: Object.freeze({ rangeBonus: 0.4, roles: Object.freeze(['armor', 'air_ai', 'siege']), label: 'Networked target sharing' }),
  nuclear_fission: Object.freeze({ buildingDmgMult: 1.15, explosiveOnly: true, label: 'Strategic fission ordnance doctrine' }),
  oil_refining: Object.freeze({ attackMult: 1.05, roles: Object.freeze(['armor', 'naval']), label: 'High-octane fuel readiness' }),
  optical_lithography: Object.freeze({ rangeBonus: 0.25, roles: Object.freeze(['ranged', 'siege', 'armor']), label: 'Precision optical fire-control' }),
  photolithography: Object.freeze({ attackMult: 1.05, roles: Object.freeze(['air_ai', 'armor']), label: 'Guidance avionics chips' }),
  renewables_li_ion: Object.freeze({ outOfCombatRegen: 1, roles: Object.freeze(['air_ai', 'armor']), label: 'Silent field battery recharge' }),
  rocketry_satellites: Object.freeze({ rangeBonus: 0.5, roles: Object.freeze(['siege', 'air_ai']), label: 'Orbital targeting telemetry' }),
  semiconductor_fab: Object.freeze({ attackMult: 1.05, roles: Object.freeze(['armor', 'air_ai', 'ranged']), label: 'Digital targeting chips' }),
  transistor: Object.freeze({ rangeBonus: 0.25, roles: Object.freeze(['armor', 'air_ai', 'ranged']), label: 'Transistorized radio spotting' }),
  // AI & Singularity
  orbital_infrastructure: Object.freeze({ rangeBonus: 0.75, roles: Object.freeze(['air_ai', 'siege']), label: 'Orbital relay guidance' }),
  self_improving_agi: Object.freeze({ airAttackMult: 1.15, label: 'Superintelligent air/drone tactics' }),
  transformer_neural_nets: Object.freeze({ droneAttackMult: 1.1, label: 'Neural autonomous targeting' }),
});

/** Exact hooks still needed in files outside T3 ownership for full non-combat enforcement. */
export const TECH_GATE_HOOKS = Object.freeze([
  Object.freeze({
    area: 'transport_and_city_unlocks',
    file: 'js/simulation/progression/unlocks.js',
    note: 'campaignMissing() checks entry.era and entry.tech, never entry.techReq (316 entries have techReq, 0 have tech). Check factionHasTech(playerFaction, entry.techReq) and return tech_locked with entry.techReq.',
  }),
  Object.freeze({
    area: 'factory_recipes',
    file: 'js/simulation/industry/industries.js (or new civFactory.js)',
    note: 'FACTORY_RECIPES has 0 consumers in js/simulation/. Gate recipe execution using checkTechGate(faction, recipe.techReq).',
  }),
  Object.freeze({
    area: 'civics_and_upgrades_economy',
    file: 'js/simulation/civ/units/civUnits.js',
    note: 'Multiply research gain, build cost/speed, popCap, movement speed (moveAndShoot / speedMult / armyMarchSpeedMult), and trade payout by getFactionTechGateMods(faction).',
  }),
  Object.freeze({
    area: 'gather_and_wildlife_skills',
    file: 'js/simulation/civ/economy/civGathering.js / civPredators.js',
    note: 'Apply skl_tribal_skirmish bonusVsWildlife (0.3) and upg_three_field_yield foodYieldMult (1.25) when gathering/hunting.',
  }),
  Object.freeze({
    area: 'campaign_train_gating_rivals',
    file: 'js/simulation/civ/units/civUnits.js:925',
    note: 'unified currently only gates faction.id === 1; extend to rival factions in campaign matches so rivals respect techReq too.',
  }),
  Object.freeze({
    area: 'spy_fog_reveal_and_terrain_ignore',
    file: 'js/simulation/civ/units/civUnits.js',
    note: 'Consume unit.skillStealthUntilTick, unit.skillSuppressedUntilTick, skl_antigrav_surge ignoresTerrain/speedMult, and skl_parthian_kite / skl_dragoon_skirmish moveAndShoot.',
  }),
  Object.freeze({
    area: 'domestication_and_plow_stats',
    file: 'js/config/civ/civRtsEras.js or campaignResearch.js',
    note: 'domestication_and_plow exists only in campaignResearch.js, not CIV_TECH_BY_ID; add it to CIV_TECH_BY_ID if base tech mults should include it.',
  }),
]);

const EMPTY_TECH_SET = new Set();

const EMPTY_GATE_MODS = Object.freeze({
  count: 0,
  lastId: null,
  techSet: EMPTY_TECH_SET,
  hasAny: false,
  hasAnyCombatGate: false,
  // Aggregated civic/upgrade multipliers (for any sim consumer)
  researchMult: 1,
  taxIncomeMult: 1,
  tradeIncomeMult: 1,
  tradePayoutMult: 1,
  buildCostMult: 1,
  buildSpeedMult: 1,
  popGrowthMult: 1,
  popCapMult: 1,
  foodYieldMult: 1,
  factoryOutputMult: 1,
  computeOutputMult: 1,
  roadSpeedMult: 1,
  armyMarchSpeedMult: 1,
  navalSpeedMult: 1,
  storageCapMult: 1,
  techCostMult: 1,
  moraleBonus: 0,
  visionRangeBonus: 0,
  antiAirAccuracyMult: 1,
  // Combat-scoped direct gate modifiers
  globalAttackMult: 1,
  globalArmorBonus: 0,
  globalBuildingArmor: 0,
  globalCooldownMult: 1,
  globalBuildingDmgMult: 1,
  explosiveAttackMult: 1,
  explosiveBuildingDmgMult: 1,
  rangedAttackMult: 1,
  airAttackMult: 1,
  droneAttackMult: 1,
  globalOutOfCombatRegen: 0,
  // Conditional maps (null when none active)
  roleAttackMults: null,
  roleArmorBonuses: null,
  roleCooldownMults: null,
  roleRangeBonuses: null,
  roleBuildingDmgMults: null,
  roleOutOfCombatRegen: null,
  // Active civic/upgrade ids
  activeCivicIds: Object.freeze([]),
  activeUpgradeIds: Object.freeze([]),
});

// Per-faction cache keyed by faction object (WeakMap avoids leaks across scenarios/tests)
const factionCache = new WeakMap();

/**
 * Ensure `factionId` has `techId` in `unlockedTechs` and ALWAYS bump
 * `faction.techVersion` when newly added so cached techGates/skill profiles invalidate.
 * Supports both Array-backed (canonical) and Set-backed `unlockedTechs`.
 *
 * @param {object} state
 * @param {string|number} factionId
 * @param {string} techId
 * @returns {boolean} True when newly added; false if already known or invalid args.
 */
export function grantFactionTech(state, factionId, techId) {
  if (!state || typeof state !== 'object' || !techId) return false;
  const factions = state.civFactions;
  if (!Array.isArray(factions)) return false;
  let faction = null;
  for (let i = 0; i < factions.length; i++) {
    const f = factions[i];
    if (f && f.id === factionId) {
      faction = f;
      break;
    }
  }
  if (!faction) return false;
  if (faction.unlockedTechs instanceof Set) {
    if (faction.unlockedTechs.has(techId)) return false;
    faction.unlockedTechs.add(techId);
    faction.techVersion = ((faction.techVersion | 0) + 1);
    return true;
  }
  if (!Array.isArray(faction.unlockedTechs)) {
    faction.unlockedTechs = [];
  }
  if (faction.unlockedTechs.includes(techId)) return false;
  faction.unlockedTechs.push(techId);
  faction.techVersion = ((faction.techVersion | 0) + 1);
  return true;
}

/** Canonical refusal object for locked items so HUDs can name the technology. */
export function techLocked(techId) {
  return { ok: false, reason: 'tech_locked', tech: techId || null };
}

function getOrBuildCache(faction) {
  if (!faction || typeof faction !== 'object') return EMPTY_GATE_MODS;
  const arr = faction.unlockedTechs;
  const len = Array.isArray(arr) ? arr.length : (arr instanceof Set ? arr.size : 0);
  if (len === 0) return EMPTY_GATE_MODS;

  let lastId = null;
  if (Array.isArray(arr)) {
    lastId = arr[len - 1];
  } else {
    for (const v of arr) lastId = v;
  }

  const hasVer = Number.isInteger(faction.techVersion);
  const prev = factionCache.get(faction);
  if (hasVer && prev && prev.techVersion === faction.techVersion && prev.count === len) {
    return prev;
  }
  if (!hasVer && prev && prev.count === len && prev.lastId === lastId) {
    return prev;
  }

  const techSet = arr instanceof Set ? arr : new Set(arr);
  const entry = computeGateMods(techSet, len, lastId);
  entry.techVersion = hasVer ? faction.techVersion : null;
  factionCache.set(faction, entry);
  return entry;
}

function addRoleMap(map, roles, val, combine) {
  if (!map) map = Object.create(null);
  for (let i = 0; i < roles.length; i++) {
    const r = roles[i];
    map[r] = map[r] === undefined ? val : combine(map[r], val);
  }
  return map;
}

function computeGateMods(techSet, count, lastId) {
  let researchMult = 1;
  let taxIncomeMult = 1;
  let tradeIncomeMult = 1;
  let tradePayoutMult = 1;
  let buildCostMult = 1;
  let buildSpeedMult = 1;
  let popGrowthMult = 1;
  let popCapMult = 1;
  let foodYieldMult = 1;
  let factoryOutputMult = 1;
  let computeOutputMult = 1;
  let roadSpeedMult = 1;
  let armyMarchSpeedMult = 1;
  let navalSpeedMult = 1;
  let storageCapMult = 1;
  let techCostMult = 1;
  let moraleBonus = 0;
  let visionRangeBonus = 0;
  let antiAirAccuracyMult = 1;

  // Track highest-rank civic per slot so upgrades replace prior tiers cleanly
  const bestCivicBySlot = Object.create(null);
  const activeCivicIds = [];
  for (let i = 0; i < CIV_CIVICS.length; i++) {
    const c = CIV_CIVICS[i];
    if (!c.techReq || !techSet.has(c.techReq)) continue;
    activeCivicIds.push(c.id);
    const cur = bestCivicBySlot[c.slot];
    if (!cur || c.upgradesFrom === cur.id) {
      bestCivicBySlot[c.slot] = c;
    }
  }
  for (const slot in bestCivicBySlot) {
    const e = bestCivicBySlot[slot].effects;
    if (!e) continue;
    if (e.researchMult) researchMult *= e.researchMult;
    if (e.taxIncomeMult) taxIncomeMult *= e.taxIncomeMult;
    if (e.tradeIncomeMult) tradeIncomeMult *= e.tradeIncomeMult;
    if (e.buildCostMult) buildCostMult *= e.buildCostMult;
    if (e.popGrowthMult) popGrowthMult *= e.popGrowthMult;
    if (e.factoryOutputMult) factoryOutputMult *= e.factoryOutputMult;
    if (e.computeOutputMult) computeOutputMult *= e.computeOutputMult;
    if (e.moraleBonus) moraleBonus += e.moraleBonus;
  }

  const activeUpgradeIds = [];
  for (let i = 0; i < CIV_UPGRADES.length; i++) {
    const u = CIV_UPGRADES[i];
    if (!u.techReq || !techSet.has(u.techReq)) continue;
    activeUpgradeIds.push(u.id);
    const e = u.effects;
    if (!e) continue;
    if (e.researchMult) researchMult *= e.researchMult;
    if (e.tradeIncomeMult) tradeIncomeMult *= e.tradeIncomeMult;
    if (e.tradePayoutMult) tradePayoutMult *= e.tradePayoutMult;
    if (e.buildSpeedMult) buildSpeedMult *= e.buildSpeedMult;
    if (e.popCapMult) popCapMult *= e.popCapMult;
    if (e.foodYieldMult) foodYieldMult *= e.foodYieldMult;
    if (e.factoryOutputMult) factoryOutputMult *= e.factoryOutputMult;
    if (e.computeOutputMult) computeOutputMult *= e.computeOutputMult;
    if (e.roadSpeedMult) roadSpeedMult *= e.roadSpeedMult;
    if (e.armyMarchSpeedMult) armyMarchSpeedMult *= e.armyMarchSpeedMult;
    if (e.navalSpeedMult) navalSpeedMult *= e.navalSpeedMult;
    if (e.storageCapMult) storageCapMult *= e.storageCapMult;
    if (e.techCostMult) techCostMult *= e.techCostMult;
    if (e.visionRangeBonus) visionRangeBonus += e.visionRangeBonus;
    if (e.antiAirAccuracyMult) antiAirAccuracyMult *= e.antiAirAccuracyMult;
  }

  let globalAttackMult = 1;
  let globalArmorBonus = 0;
  let globalBuildingArmor = 0;
  let globalCooldownMult = 1;
  let globalBuildingDmgMult = 1;
  let explosiveAttackMult = 1;
  let explosiveBuildingDmgMult = 1;
  let rangedAttackMult = 1;
  let airAttackMult = 1;
  let droneAttackMult = 1;
  let globalOutOfCombatRegen = 0;

  let roleAttackMults = null;
  let roleArmorBonuses = null;
  let roleCooldownMults = null;
  let roleRangeBonuses = null;
  let roleBuildingDmgMults = null;
  let roleOutOfCombatRegen = null;

  let hasAnyCombatGate = false;

  // Enforced combat civic: democracy moraleBonus -> modest attack edge (+0.3% per morale point, capped +6%)
  if (moraleBonus > 0) {
    const moraleMult = 1 + Math.min(0.06, moraleBonus * 0.003);
    globalAttackMult *= moraleMult;
    hasAnyCombatGate = true;
  }
  // Enforced combat upgrade: radio_vacuum_tubes anti-air accuracy
  if (antiAirAccuracyMult > 1) {
    hasAnyCombatGate = true;
  }
  // Enforced combat upgrade: scientific_method visionRangeBonus -> modest +0.25 ranged attack range
  if (activeUpgradeIds.includes('upg_scientific_empiricism')) {
    roleRangeBonuses = addRoleMap(roleRangeBonuses, ['ranged'], 0.25, (a, b) => a + b);
    hasAnyCombatGate = true;
  }

  for (const tid in TECH_GATE_EFFECTS) {
    if (!techSet.has(tid)) continue;
    const fx = TECH_GATE_EFFECTS[tid];
    hasAnyCombatGate = true;
    const roles = fx.roles || null;

    if (fx.attackMult) {
      if (roles) roleAttackMults = addRoleMap(roleAttackMults, roles, fx.attackMult, (a, b) => a * b);
      else globalAttackMult *= fx.attackMult;
    }
    if (fx.armorBonus) {
      if (roles) roleArmorBonuses = addRoleMap(roleArmorBonuses, roles, fx.armorBonus, (a, b) => a + b);
      else globalArmorBonus += fx.armorBonus;
    }
    if (fx.buildingArmor) {
      globalBuildingArmor += fx.buildingArmor;
    }
    if (fx.cooldownMult) {
      if (roles) roleCooldownMults = addRoleMap(roleCooldownMults, roles, fx.cooldownMult, (a, b) => a * b);
      else globalCooldownMult *= fx.cooldownMult;
    }
    if (fx.rangeBonus && roles) {
      roleRangeBonuses = addRoleMap(roleRangeBonuses, roles, fx.rangeBonus, (a, b) => a + b);
    }
    if (fx.buildingDmgMult) {
      if (fx.explosiveOnly) explosiveBuildingDmgMult *= fx.buildingDmgMult;
      else if (roles) roleBuildingDmgMults = addRoleMap(roleBuildingDmgMults, roles, fx.buildingDmgMult, (a, b) => a * b);
      else globalBuildingDmgMult *= fx.buildingDmgMult;
    }
    if (fx.explosiveAttackMult) {
      explosiveAttackMult *= fx.explosiveAttackMult;
    }
    if (fx.rangedAttackMult) {
      rangedAttackMult *= fx.rangedAttackMult;
    }
    if (fx.airAttackMult) {
      airAttackMult *= fx.airAttackMult;
    }
    if (fx.droneAttackMult) {
      droneAttackMult *= fx.droneAttackMult;
    }
    if (fx.outOfCombatRegen) {
      if (roles) roleOutOfCombatRegen = addRoleMap(roleOutOfCombatRegen, roles, fx.outOfCombatRegen, (a, b) => a + b);
      else globalOutOfCombatRegen += fx.outOfCombatRegen;
    }
  }

  // Clamp cumulative multipliers conservatively so late-game stacking stays fun and balanced.
  if (globalAttackMult > 1.35) globalAttackMult = 1.35;
  if (globalCooldownMult < 0.78) globalCooldownMult = 0.78;
  if (globalBuildingDmgMult > 1.5) globalBuildingDmgMult = 1.5;

  return {
    count,
    lastId,
    techSet,
    hasAny: true,
    hasAnyCombatGate,
    researchMult,
    taxIncomeMult,
    tradeIncomeMult,
    tradePayoutMult,
    buildCostMult,
    buildSpeedMult,
    popGrowthMult,
    popCapMult,
    foodYieldMult,
    factoryOutputMult,
    computeOutputMult,
    roadSpeedMult,
    armyMarchSpeedMult,
    navalSpeedMult,
    storageCapMult,
    techCostMult,
    moraleBonus,
    visionRangeBonus,
    antiAirAccuracyMult,
    globalAttackMult,
    globalArmorBonus,
    globalBuildingArmor,
    globalCooldownMult,
    globalBuildingDmgMult,
    explosiveAttackMult,
    explosiveBuildingDmgMult,
    rangedAttackMult,
    airAttackMult,
    droneAttackMult,
    globalOutOfCombatRegen,
    roleAttackMults,
    roleArmorBonuses,
    roleCooldownMults,
    roleRangeBonuses,
    roleBuildingDmgMults,
    roleOutOfCombatRegen,
    activeCivicIds,
    activeUpgradeIds,
  };
}

/** Return cached unlocked-tech Set for a faction (never allocates on cache hit). */
export function getFactionUnlockedTechSet(faction) {
  if (!faction || typeof faction !== 'object') return EMPTY_TECH_SET;
  const c = getOrBuildCache(faction);
  return c.techSet || EMPTY_TECH_SET;
}

/** Fast cached check whether `faction` knows `techId`. */
export function factionHasTech(faction, techId) {
  if (!techId) return true;
  if (!faction) return false;
  const set = getFactionUnlockedTechSet(faction);
  return set.has(techId);
}

/** Gate check for a raw tech id. Returns `{ ok: true }` or `{ ok: false, reason: 'tech_locked', tech }`. */
export function checkTechGate(faction, techId) {
  if (!techId) return { ok: true };
  return factionHasTech(faction, techId) ? { ok: true } : techLocked(techId);
}

/** Gate check for a skill id. Returns `{ ok: true, skill }` or `{ ok: false, reason: 'tech_locked', tech }`. */
export function checkSkillGate(faction, skillId) {
  const skill = CIV_SKILL_BY_ID[skillId];
  if (!skill) return { ok: false, reason: 'unknown_skill', tech: null };
  if (!skill.techReq) return { ok: true, skill };
  return factionHasTech(faction, skill.techReq) ? { ok: true, skill } : techLocked(skill.techReq);
}

/** Gate check for a civic id. Returns `{ ok: true, civic }` or `{ ok: false, reason: 'tech_locked', tech }`. */
export function checkCivicGate(faction, civicId) {
  const civic = CIV_CIVIC_BY_ID[civicId];
  if (!civic) return { ok: false, reason: 'unknown_civic', tech: null };
  if (!civic.techReq) return { ok: true, civic };
  return factionHasTech(faction, civic.techReq) ? { ok: true, civic } : techLocked(civic.techReq);
}

/** Gate check for an upgrade id. Returns `{ ok: true, upgrade }` or `{ ok: false, reason: 'tech_locked', tech }`. */
export function checkUpgradeGate(faction, upgradeId) {
  const upgrade = CIV_UPGRADE_BY_ID[upgradeId];
  if (!upgrade) return { ok: false, reason: 'unknown_upgrade', tech: null };
  if (!upgrade.techReq) return { ok: true, upgrade };
  return factionHasTech(faction, upgrade.techReq) ? { ok: true, upgrade } : techLocked(upgrade.techReq);
}

/** Return cached aggregated civic/upgrade/combat gate modifiers for `faction`. */
export function getFactionTechGateMods(faction) {
  return getOrBuildCache(faction);
}

/**
 * Return the building cost object to charge. Returns `def.cost` unchanged outside
 * the campaign or when the faction has no buildCostMult discount (e.g. civ_codified_law).
 */
export function campaignBuildCost(state, faction, def) {
  let base = def && def.cost;
  if (!base || typeof base !== 'object') return base;
  if (!state || !campaignMatch(state)) return base;
  // With technology locks the Quarry is built of wood alone: it is the source of stone once the surface stone
  // is gone, so it must not need any (nobody with less than its price could ever get stone again).
  if (def.id === 'quarry_camp' && state.history10k?.techLocks && base.stone > 0) {
    const { stone, ...rest } = base;
    base = { ...rest, wood: (base.wood || 0) + stone };
  }
  const mult = getOrBuildCache(faction).buildCostMult;
  if (!(mult > 0 && mult < 1)) return base;
  const scaled = {};
  for (const key of Object.keys(base)) {
    const val = base[key];
    scaled[key] = typeof val === 'number' && val > 0 ? Math.max(1, Math.round(val * mult)) : val;
  }
  return scaled;
}
