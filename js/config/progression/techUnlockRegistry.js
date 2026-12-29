/**
 * Canonical 9-Domain Tech Unlock Registry & Dynamic Unit Loadout Resolver.
 *
 * Pure static config module (zero DOM, zero simulation imports).
 * Derives one read-only index binding every canonical technology (CIV_TECHS + campaignTechs)
 * to all 9 unlock domains:
 *   1. units     — Combat & civilian unit archetypes (CIV_UNIT_TYPES)
 *   2. vehicles  — Transport & logistics fleet (UNLOCKS vehicle:*)
 *   3. buildings — Civ RTS, city, utility & factory buildings (CIV_BUILDINGS + UNLOCKS building:*)
 *   4. weapons   — Tiered weapons, armor & tools that scale unit stats across eras (CIV_WEAPONS)
 *   5. skills    — Tiered active/passive/aura combat & support skills (CIV_SKILLS)
 *   6. infra     — Roads, surfaces, rails, bridges, airports, canals, docks, signals (UNLOCKS)
 *   7. recipes   — Resource extraction & industrial factory chains (FACTORY_RECIPES)
 *   8. civics    — Governments, laws, finance & civic institutions (CIV_CIVICS)
 *   9. upgrades  — Global scientific, economic & logistical upgrades (CIV_UPGRADES)
 */

import { CIV_ERAS, CIV_TECH_BY_ID } from '../civ/civRtsEras.js';
import { campaignTechById } from '../civ/campaignResearch.js';
import { CIV_BUILDING_BY_ID, CIV_BUILDINGS, CIV_UNIT_BY_ID, CIV_UNIT_TYPES } from '../civ/civUnits.js';
import { CIV_WEAPONS } from '../civ/civWeapons.js';
import { CIV_SKILLS } from '../civ/civSkills.js';
import { CIV_CIVICS, CIV_UPGRADES } from '../civ/civCivics.js';
import { LIVESTOCK } from '../civ/livestock.js';
import { FACTORY_RECIPES } from '../industry/factoryRecipes.js';
import { UNLOCKS } from './unlocks.js';

const ERA_INDEX_BY_ID = Object.freeze(Object.fromEntries(CIV_ERAS.map((e) => [e.id, e.index])));

export const UNLOCK_DOMAINS = Object.freeze([
  Object.freeze({ id: 'units', label: 'Units', badge: 'U' }),
  Object.freeze({ id: 'vehicles', label: 'Vehicles', badge: 'V' }),
  Object.freeze({ id: 'buildings', label: 'Buildings', badge: 'B' }),
  Object.freeze({ id: 'weapons', label: 'Weapons & Armor', badge: 'W' }),
  Object.freeze({ id: 'skills', label: 'Skills & Doctrines', badge: 'S' }),
  Object.freeze({ id: 'infra', label: 'Infrastructure', badge: 'I' }),
  Object.freeze({ id: 'recipes', label: 'Factory Recipes', badge: 'R' }),
  Object.freeze({ id: 'civics', label: 'Civics & Laws', badge: 'C' }),
  Object.freeze({ id: 'upgrades', label: 'Empire Upgrades', badge: '+' }),
]);

const INFRA_PREFIXES = new Set([
  'road', 'surface', 'rail', 'bridge', 'airport', 'signal',
  'station', 'stop', 'depot', 'tunnel', 'viaduct', 'tram', 'metro', 'water', 'dock',
]);

const RAIL_LABELS = Object.freeze({
  '0': 'Standard Steel Rail',
  '1': 'Electrified Rail',
  '2': 'Monorail Track',
  '3': 'Maglev Guideway',
});

function humanizeId(prefix, rawId) {
  if (prefix === 'rail' && RAIL_LABELS[rawId]) return RAIL_LABELS[rawId];
  const clean = rawId
    .replace(/^(ac|air|bus|eng|ship|tram|trk|wag)_/, (m) => ({
      ac_: 'Aircraft ',
      air_: 'Air ',
      bus_: 'Bus ',
      eng_: 'Locomotive ',
      ship_: 'Ship ',
      tram_: 'Tram ',
      trk_: 'Truck ',
      wag_: 'Rail Wagon ',
    }[m] || ''))
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
  if (INFRA_PREFIXES.has(prefix) && prefix !== 'rail') {
    const pName = prefix.charAt(0).toUpperCase() + prefix.slice(1);
    return clean.toLowerCase().includes(prefix) ? clean : (clean + ' ' + pName);
  }
  return clean;
}

function makeEmptyBucket() {
  return {
    units: [],
    vehicles: [],
    buildings: [],
    weapons: [],
    skills: [],
    infra: [],
    recipes: [],
    civics: [],
    upgrades: [],
  };
}

const byTech = new Map();
const byDomainAndId = new Map();
const starterItems = makeEmptyBucket();

function ensureBucket(techId) {
  let b = byTech.get(techId);
  if (!b) {
    b = makeEmptyBucket();
    byTech.set(techId, b);
  }
  return b;
}

function registerItem(domain, entry) {
  const tech = entry.techReq ? (CIV_TECH_BY_ID[entry.techReq] || campaignTechById.get(entry.techReq) || null) : null;
  const eraId = entry.eraId || tech?.eraId || 'stone_age';
  const eraIndex = Number.isFinite(entry.eraMin)
    ? entry.eraMin
    : (ERA_INDEX_BY_ID[eraId] ?? 0);
  const rec = Object.freeze({
    ...entry,
    domain,
    eraId,
    eraIndex,
    starter: !entry.techReq,
  });
  const key = domain + ':' + rec.id;
  if (!byDomainAndId.has(key)) byDomainAndId.set(key, rec);
  if (rec.techReq) {
    ensureBucket(rec.techReq)[domain].push(rec);
  } else {
    starterItems[domain].push(rec);
  }
}

// 1. Units (CIV_UNIT_TYPES)
for (const u of CIV_UNIT_TYPES) {
  registerItem('units', {
    id: u.id,
    name: u.name,
    role: u.role,
    unitClass: u.unitClass,
    eraId: u.eraId,
    eraMin: u.eraMin,
    techReq: u.techReq || null,
    trainBuilding: u.trainBuilding || null,
    desc: u.desc || '',
  });
}

// 2. Civ RTS Buildings (CIV_BUILDINGS)
const seenBuildingIds = new Set();
for (const b of CIV_BUILDINGS) {
  seenBuildingIds.add(b.id);
  registerItem('buildings', {
    id: b.id,
    name: b.name,
    category: b.category,
    eraId: b.eraId,
    eraMin: b.eraMin,
    techReq: b.techReq || null,
    source: 'civ',
    desc: b.desc || '',
  });
}

// 3. Vehicles, City/Industry Buildings & Infrastructure from UNLOCKS
for (const [key, spec] of Object.entries(UNLOCKS)) {
  const sep = key.indexOf(':');
  if (sep < 0) continue;
  const prefix = key.slice(0, sep);
  const rawId = key.slice(sep + 1);
  const techReq = spec.techReq || null;
  if (prefix === 'vehicle') {
    registerItem('vehicles', {
      id: rawId,
      unlockKey: key,
      name: humanizeId(prefix, rawId),
      techReq,
      source: 'transport',
    });
  } else if (prefix === 'building') {
    if (seenBuildingIds.has(rawId)) continue;
    registerItem('buildings', {
      id: rawId,
      unlockKey: key,
      name: humanizeId(prefix, rawId),
      techReq,
      source: 'city',
    });
  } else if (INFRA_PREFIXES.has(prefix)) {
    registerItem('infra', {
      id: key,
      unlockKey: key,
      kind: prefix,
      name: humanizeId(prefix, rawId),
      techReq,
      source: 'infra',
    });
  }
}

// 4. Weapons, Armor & Tools
for (const w of CIV_WEAPONS) {
  registerItem('weapons', {
    id: w.id,
    name: w.name,
    kind: w.kind,
    track: w.track,
    tier: w.tier,
    eraId: w.eraId,
    techReq: w.techReq || null,
    upgradesFrom: w.upgradesFrom || null,
    appliesTo: w.appliesTo,
    stats: w.stats,
    desc: w.desc,
  });
}

// 5. Skills & Doctrines
for (const s of CIV_SKILLS) {
  registerItem('skills', {
    id: s.id,
    name: s.name,
    kind: s.kind,
    track: s.track,
    rank: s.rank,
    eraId: s.eraId,
    techReq: s.techReq || null,
    upgradesFrom: s.upgradesFrom || null,
    appliesTo: s.appliesTo,
    cooldownSec: s.cooldownSec,
    effects: s.effects,
    desc: s.desc,
  });
}

// 6. Factory Recipes
for (const r of FACTORY_RECIPES) {
  registerItem('recipes', {
    id: r.id,
    name: r.name,
    kind: r.kind,
    eraId: r.eraId,
    techReq: r.techReq || null,
    building: r.building,
    inputs: r.inputs,
    outputs: r.outputs,
    cycleSec: r.cycleSec,
    desc: r.desc,
  });
}

// 7. Civics & Laws
for (const c of CIV_CIVICS) {
  registerItem('civics', {
    id: c.id,
    name: c.name,
    slot: c.slot,
    eraId: c.eraId,
    techReq: c.techReq || null,
    upgradesFrom: c.upgradesFrom || null,
    effects: c.effects,
    desc: c.desc,
  });
}

// 8. Empire Upgrades
for (const u of CIV_UPGRADES) {
  registerItem('upgrades', {
    id: u.id,
    name: u.name,
    category: u.category,
    eraId: u.eraId,
    techReq: u.techReq || null,
    effects: u.effects,
    desc: u.desc,
  });
}

// 9. Animals a people can tame and breed once the technology is known
for (const a of Object.values(LIVESTOCK)) {
  registerItem('upgrades', {
    id: 'livestock_' + a.id,
    name: 'Tame & breed: ' + a.name,
    category: 'livestock',
    eraId: campaignTechById.get(a.tech)?.eraId || 'stone_age',
    techReq: a.tech,
    effects: a.effects,
    desc: 'Tame a wild one, then breed more at an Animal Pen.',
  });
}

// Freeze buckets
const EMPTY_UNLOCKS = Object.freeze(
  Object.fromEntries(UNLOCK_DOMAINS.map((d) => [d.id, Object.freeze([])])),
);
const FROZEN_BY_TECH = new Map();
for (const [tid, bucket] of byTech.entries()) {
  const frozen = {};
  for (const d of UNLOCK_DOMAINS) frozen[d.id] = Object.freeze(bucket[d.id]);
  FROZEN_BY_TECH.set(tid, Object.freeze(frozen));
}

export const STARTER_UNLOCKS = Object.freeze(
  Object.fromEntries(UNLOCK_DOMAINS.map((d) => [d.id, Object.freeze(starterItems[d.id])])),
);

export const ALL_REGISTERED_ITEMS = Object.freeze([...byDomainAndId.values()]);

/** Return all 9 domain unlock arrays for a technology id. */
export function getTechUnlocks(techId) {
  return FROZEN_BY_TECH.get(techId) || EMPTY_UNLOCKS;
}

/** Return per-domain counts and total unlock count for a technology id. */
export function getTechUnlockSummary(techId) {
  const u = getTechUnlocks(techId);
  const counts = {};
  let total = 0;
  for (const d of UNLOCK_DOMAINS) {
    const n = u[d.id].length;
    counts[d.id] = n;
    total += n;
  }
  return { counts, total };
}

/** Look up unlock metadata for any registered item by domain & id. */
export function getItemRequirement(domain, itemId) {
  return byDomainAndId.get(domain + ':' + itemId) || null;
}

function toTechSet(unlockedTechIds) {
  if (unlockedTechIds instanceof Set) return unlockedTechIds;
  if (Array.isArray(unlockedTechIds)) return new Set(unlockedTechIds);
  if (unlockedTechIds && Array.isArray(unlockedTechIds.unlockedTechs)) {
    return new Set(unlockedTechIds.unlockedTechs);
  }
  return new Set();
}

/** Single-source gate: checks whether an item is unlocked for a faction or tech set. */
export function isItemUnlocked(unlockedTechIdsOrFaction, domain, itemId, currentEraIndex = null) {
  const req = getItemRequirement(domain, itemId);
  if (!req) return false;
  if (req.starter) return true;
  const set = toTechSet(unlockedTechIdsOrFaction);
  if (!set.has(req.techReq)) return false;
  const eraIdx = currentEraIndex !== null
    ? currentEraIndex
    : (Number.isFinite(unlockedTechIdsOrFaction?.eraIndex) ? unlockedTechIdsOrFaction.eraIndex : null);
  if (eraIdx !== null && eraIdx < req.eraIndex) return false;
  return true;
}

/**
 * Gate helper returning `{ ok: true }` or `{ ok: false, reason, tech }` so HUDs can name the tech.
 */
export function checkItemGate(unlockedTechIdsOrFaction, domain, itemId, currentEraIndex = null) {
  const req = getItemRequirement(domain, itemId);
  if (!req) return { ok: false, reason: 'unknown_item', tech: null };
  if (req.starter) return { ok: true, tech: null };
  const set = toTechSet(unlockedTechIdsOrFaction);
  if (!set.has(req.techReq)) return { ok: false, reason: 'tech_locked', tech: req.techReq };
  const eraIdx = currentEraIndex !== null
    ? currentEraIndex
    : (Number.isFinite(unlockedTechIdsOrFaction?.eraIndex) ? unlockedTechIdsOrFaction.eraIndex : null);
  if (eraIdx !== null && eraIdx < req.eraIndex) {
    return { ok: false, reason: 'era_locked', tech: req.techReq, eraIndex: req.eraIndex };
  }
  return { ok: true, tech: req.techReq };
}

/**
 * Full era-by-era progression ladder of weapons, armor, tools & skills for a unit archetype.
 * Shows how early-era infantry/archers/cavalry start with inferior gear/skills and scale up.
 */
export function getUnitProgressionLadder(unitDefOrId) {
  const unitId = typeof unitDefOrId === 'string' ? unitDefOrId : unitDefOrId?.id;
  const baseUnit = typeof unitDefOrId === 'string' ? CIV_UNIT_BY_ID[unitDefOrId] : unitDefOrId;
  if (!unitId || !baseUnit) return null;
  const sortEquip = (a, b) => (a.tier - b.tier) || ((ERA_INDEX_BY_ID[a.eraId] ?? 0) - (ERA_INDEX_BY_ID[b.eraId] ?? 0));
  const sortSkill = (a, b) => (a.rank - b.rank) || ((ERA_INDEX_BY_ID[a.eraId] ?? 0) - (ERA_INDEX_BY_ID[b.eraId] ?? 0));
  const equip = CIV_WEAPONS.filter((w) => w.appliesTo.includes(unitId));
  return {
    unit: baseUnit,
    weapons: equip.filter((w) => w.kind === 'weapon').sort(sortEquip),
    armors: equip.filter((w) => w.kind === 'armor').sort(sortEquip),
    tools: equip.filter((w) => w.kind === 'tool').sort(sortEquip),
    skills: CIV_SKILLS.filter((s) => s.appliesTo.includes(unitId)).sort(sortSkill),
  };
}

/**
 * Dynamically resolve the best unlocked weapon, armor, tool, skills, and effective combat stats
 * for any unit given a faction's researched technologies.
 * Newer tiers on the same track supersede inferior earlier tiers via `upgradesFrom`.
 */
export function resolveUnitLoadout(unitDefOrId, unlockedTechIdsOrFaction) {
  const ladder = getUnitProgressionLadder(unitDefOrId);
  if (!ladder) return null;
  const set = toTechSet(unlockedTechIdsOrFaction);
  const pickBest = (list) => {
    const unlocked = list.filter((x) => !x.techReq || set.has(x.techReq));
    if (!unlocked.length) return null;
    // Highest tier wins (if multiple tracks apply, pick highest tier then latest era)
    return unlocked[unlocked.length - 1];
  };
  const weapon = pickBest(ladder.weapons);
  const armor = pickBest(ladder.armors);
  const tool = pickBest(ladder.tools);

  // For skills, keep the highest unlocked rank on each distinct skill track
  const unlockedSkills = ladder.skills.filter((s) => !s.techReq || set.has(s.techReq));
  const byTrack = new Map();
  for (const s of unlockedSkills) {
    const prev = byTrack.get(s.track);
    if (!prev || s.rank >= prev.rank) byTrack.set(s.track, s);
  }
  const activeSkills = [...byTrack.values()];

  const base = ladder.unit;
  const wStats = weapon?.stats || {};
  const aStats = armor?.stats || {};
  const tStats = tool?.stats || {};
  let attack = (Number(base.attack) || 0) + (wStats.attackBonus || 0);
  let range = (Number(base.range) || 0) + (wStats.rangeBonus || 0);
  let armorVal = (Number(base.armor) || 0) + (aStats.armorBonus || 0);
  let armorPiercing = (Number(base.armorPiercing) || 0) + (wStats.armorPiercingBonus || 0);
  let hp = (Number(base.hp) || 0) + (aStats.hpBonus || 0);
  let attackCooldown = (Number(base.attackCooldown) || 1) * (wStats.cooldownMult || 1);
  let gatherRate = (Number(base.gatherRate) || 0) * (1 + (tStats.gatherMultBonus || 0));

  for (const s of activeSkills) {
    if (s.kind !== 'passive') continue;
    if (s.effects.rangeBonus) range += s.effects.rangeBonus;
    if (s.effects.hpMult) hp = Math.round(hp * s.effects.hpMult);
  }

  return {
    baseUnit: base,
    weapon,
    armor,
    tool,
    skills: activeSkills,
    effectiveStats: {
      attack: Math.round(attack * 100) / 100,
      range: Math.round(range * 100) / 100,
      armor: armorVal,
      armorPiercing,
      hp,
      attackCooldown: Math.round(attackCooldown * 100) / 100,
      gatherRate: Math.round(gatherRate * 100) / 100,
    },
  };
}

/**
 * Era-gated, current-age-first trainable unit roster for a production building.
 * - Never includes future-era units (`unitEra > eraIndex`) or battleLabOnly units.
 * - `currentEra`: all units belonging to `eraIndex` (unlocked first, then tech-locked current-era units).
 * - `pastEras`: unlocked (or starter) units from earlier eras (`unitEra < eraIndex`), sorted newest-era first.
 * Each entry includes `{ id, def, eraIndex, eraName, isCurrentEra, techReq, techName, techLocked, canAfford }`.
 */
export function getBuildingTrainRoster(buildingDefOrId, faction, eraIndexOverride = null) {
  const bDef = typeof buildingDefOrId === 'string' ? CIV_BUILDING_BY_ID[buildingDefOrId] : buildingDefOrId;
  const rawIds = Array.isArray(bDef?.trainsUnits) ? bDef.trainsUnits : [];
  const eraIndex = Number.isFinite(eraIndexOverride)
    ? eraIndexOverride
    : (Number(faction?.eraIndex) || 0);
  const unlocked = toTechSet(faction);
  const stock = faction?.stockpile || null;
  const seen = new Set();
  const currentEra = [];
  const pastEras = [];

  for (const uid of rawIds) {
    if (!uid || seen.has(uid)) continue;
    seen.add(uid);
    const def = CIV_UNIT_BY_ID[uid];
    if (!def || def.battleLabOnly === true) continue;
    const uEra = Number.isFinite(def.eraMin) ? def.eraMin : (ERA_INDEX_BY_ID[def.eraId] ?? 0);
    // Strict rule: never show units from future ages!
    if (uEra > eraIndex) continue;
    const techReq = def.techReq || null;
    const techLocked = Boolean(techReq && !unlocked.has(techReq));
    // For past ages, only surface unlocked/starter units (no clutter from skipped past locks unless unlocked)
    if (uEra < eraIndex && techLocked) continue;
    let canAfford = true;
    if (stock && def.cost) {
      for (const [res, amt] of Object.entries(def.cost)) {
        if ((Number(amt) || 0) > (Number(stock[res]) || 0)) { canAfford = false; break; }
      }
    }
    const techDef = techReq ? (CIV_TECH_BY_ID[techReq] || campaignTechById.get(techReq) || null) : null;
    const entry = {
      id: def.id,
      def,
      eraIndex: uEra,
      eraName: CIV_ERAS[uEra]?.name || def.eraId || 'Era ' + (uEra + 1),
      isCurrentEra: uEra === eraIndex,
      techReq,
      techName: techDef?.name || techReq || '',
      techLocked,
      canAfford,
    };
    if (uEra === eraIndex) currentEra.push(entry);
    else pastEras.push(entry);
  }

  const totalCost = (d) => Object.values(d.cost || {}).reduce((a, v) => a + (Number(v) || 0), 0);
  // Current era: villager first if present, then unlocked before tech-locked, then lower cost first
  currentEra.sort((a, b) =>
    (a.id === 'villager' ? -1 : b.id === 'villager' ? 1 : 0)
    || (Number(a.techLocked) - Number(b.techLocked))
    || (totalCost(a.def) - totalCost(b.def))
  );
  // Past eras: newest past era first (e.g. Bronze before Stone when in Iron Age), villager first within era
  pastEras.sort((a, b) =>
    (b.eraIndex - a.eraIndex)
    || (a.id === 'villager' ? -1 : b.id === 'villager' ? 1 : 0)
    || (totalCost(b.def) - totalCost(a.def))
  );

  return { currentEra, pastEras, all: [...currentEra, ...pastEras] };
}
