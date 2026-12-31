/**
 * Simulation enforcement for CIV_SKILLS (passive, aura, active) and
 * techGates.js combat effects.
 *
 * Pure simulation module: zero DOM, zero Math.random, zero Date, zero performance.now.
 * - A unit only has a skill when its faction knows `skill.techReq`.
 * - Cached per faction by `unlockedTechs.length` (plus last tech id for swap safety).
 * - Zero allocation per unit per tick on Skirmish / Battle Lab (`unlockedTechs: []`).
 * - Active skill cooldowns & buffs use plain unit fields so save/reload is exact.
 */

import { CIV_SKILLS } from '../../../config/civ/civSkills.js';
import { CIV_UNIT_BY_ID } from '../../../config/civ/civUnits.js';
import { getFactionTechGateMods } from '../progression/techGates.js';
import { queryUnitsInRadius } from '../units/civSpatialHash.js';
import { BUILDING_CELL_SIZE } from '../units/civBuildingIndex.js';
import { hypot } from '../../core/detMath.js';

const SKILL_AURA_INTERVAL_TICKS = 4;
const skillQueryBuf = [];
const healedSetScratch = new Set();

export const SKILL_TICKS_PER_SEC = 20;
const OUT_OF_COMBAT_TICKS = 5 * SKILL_TICKS_PER_SEC; // 5s without taking damage
const ACTIVE_BUFF_TICKS = 4 * SKILL_TICKS_PER_SEC;   // 4s timed armor/evasion buff
const DEBUFF_TICKS = 3 * SKILL_TICKS_PER_SEC;        // 3s shaken/suppressed debuff
const REVEAL_TICKS = 5 * SKILL_TICKS_PER_SEC;        // 5s stealth reveal / sabotage
const GARRISON_NEAR_RADIUS = 3.5;
const NEAR_ARMOR_RADIUS = 4.5;

const DEFENSIVE_BUILDINGS = new Set(['watchtower', 'castle', 'civic_center']);
const EXPLOSIVE_UNITS = new Set([
  'trebuchet',
  'mangonel',
  'bombard_cannon',
  'field_cannon',
  'battle_tank',
  'artillery',
  'anti_tank_squad',
  'grenadier',
  'stealth_bomber',
  'attack_helicopter',
]);

/** All 30 skills have live combat effects; empty set means zero skipped skills. */
export const UNIMPLEMENTED_SKILL_IDS = new Set([]);

/** Secondary sub-effects on a few skills that require hooks in files outside T3 ownership. */
export const SKILL_EXTERNAL_HOOKS = Object.freeze([
  Object.freeze({ skillId: 'skl_tribal_skirmish', fields: 'offensive bonusVsWildlife (0.3) in huntAnimal', file: 'js/simulation/civ/economy/civGathering.js' }),
  Object.freeze({ skillId: 'skl_arid_endurance', fields: 'attritionMult (0.5) — no desert attrition system exists yet', file: 'none' }),
  Object.freeze({ skillId: 'skl_field_sanitation', fields: 'attritionMult (0.5) — no disease attrition system exists yet', file: 'none' }),
  Object.freeze({ skillId: 'skl_clandestine_sabotage', fields: 'revealFogRadius (8) — fog layer consumer outside T3', file: 'js/ui/hud/...' }),
]);

const EMPTY_LIST = Object.freeze([]);
const EMPTY_PASSIVE = Object.freeze({
  rangeBonus: 0,
  accuracyMult: 1,
  bonusVsCavalry: 0,
  bonusVsMounted: 0,
  bonusVsWildlife: 0,
  garrisonDamageTakenMult: 1,
  garrisonRangeBonus: 0,
  nearArmorAttackMult: 1,
  nearArmorArmorBonus: 0,
  outOfCombatRegenPerSec: 0,
  inCombatRegenPerSec: 0,
  hpMult: 1,
  speedBonus: 0,
  moveAndShoot: false,
});

const EMPTY_CACHE = Object.freeze({
  count: 0,
  lastId: null,
  hasAnySkill: false,
  hasAnyAura: false,
  hasAnyRegenOrHp: false,
  passiveByUnit: Object.freeze(Object.create(null)),
  activeByUnit: Object.freeze(Object.create(null)),
  auraByUnit: Object.freeze(Object.create(null)),
  activeIds: EMPTY_LIST,
});

const skillCacheByFaction = new WeakMap();

// Pre-index skills by unit type once at module load
const SKILLS_BY_UNIT = new Map();
for (let i = 0; i < CIV_SKILLS.length; i++) {
  const s = CIV_SKILLS[i];
  for (let j = 0; j < s.appliesTo.length; j++) {
    const uid = s.appliesTo[j];
    let list = SKILLS_BY_UNIT.get(uid);
    if (!list) {
      list = [];
      SKILLS_BY_UNIT.set(uid, list);
    }
    list.push(s);
  }
}

function isMountedTarget(targetUnit, targetDef) {
  if (!targetUnit) return false;
  if (targetDef) {
    if (targetDef.role === 'cavalry' || targetDef.unitClass === 'mounted') return true;
  }
  return false;
}

function isCavalryTarget(targetUnit, targetDef) {
  if (!targetUnit) return false;
  return Boolean(targetDef && (targetDef.role === 'cavalry' || targetDef.unitClass === 'mounted'));
}

function isArmoredTarget(targetDef) {
  if (!targetDef) return false;
  return targetDef.role === 'armor' || (Number(targetDef.armor) || 0) >= 5;
}

function buildFactionSkillCache(faction, count, lastId) {
  const raw = faction.unlockedTechs;
  const unlocked = raw instanceof Set ? raw : new Set(raw);

  // Determine unlocked skills, keeping only highest rank per (unitId, track, kind)
  const passiveByUnit = Object.create(null);
  const activeByUnit = Object.create(null);
  const auraByUnit = Object.create(null);
  const activeIds = [];
  let hasAnySkill = false;
  let hasAnyAura = false;
  let hasAnyRegenOrHp = false;

  for (const [unitId, unitSkills] of SKILLS_BY_UNIT.entries()) {
    const bestByTrackKind = Object.create(null);
    for (let i = 0; i < unitSkills.length; i++) {
      const s = unitSkills[i];
      if (s.techReq && !unlocked.has(s.techReq)) continue;
      hasAnySkill = true;
      const key = s.track + ':' + s.kind;
      const cur = bestByTrackKind[key];
      if (!cur || (Number(s.rank) || 1) >= (Number(cur.rank) || 1)) {
        bestByTrackKind[key] = s;
      }
    }

    let pRange = 0;
    let pAcc = 1;
    let pVsCav = 0;
    let pVsMnt = 0;
    let pVsWild = 0;
    let pGarDmg = 1;
    let pGarRng = 0;
    let pNearAtk = 1;
    let pNearArm = 0;
    let pOocRegen = 0;
    let pIcRegen = 0;
    let pHpMult = 1;
    let pSpeedBonus = 0;
    let pMoveAndShoot = false;
    let hasPassive = false;

    let actives = null;
    let auras = null;

    for (const key in bestByTrackKind) {
      const s = bestByTrackKind[key];
      const e = s.effects || {};
      if (s.kind === 'passive') {
        hasPassive = true;
        if (e.rangeBonus) pRange += e.rangeBonus;
        if (e.accuracyMult && e.accuracyMult > pAcc) pAcc = e.accuracyMult;
        if (e.bonusVsCavalry) pVsCav += e.bonusVsCavalry;
        if (e.bonusVsMounted) pVsMnt += e.bonusVsMounted;
        if (e.bonusVsWildlife) pVsWild += e.bonusVsWildlife;
        if (e.garrisonDamageTakenMult && e.garrisonDamageTakenMult < pGarDmg) pGarDmg = e.garrisonDamageTakenMult;
        if (e.garrisonRangeBonus) pGarRng += e.garrisonRangeBonus;
        if (e.nearArmorAttackMult && e.nearArmorAttackMult > pNearAtk) pNearAtk = e.nearArmorAttackMult;
        if (e.nearArmorArmorBonus) pNearArm += e.nearArmorArmorBonus;
        if (e.outOfCombatRegenPerSec) pOocRegen = Math.max(pOocRegen, e.outOfCombatRegenPerSec);
        if (e.inCombatRegenPerSec) pIcRegen = Math.max(pIcRegen, e.inCombatRegenPerSec);
        if (e.hpMult && e.hpMult > pHpMult) pHpMult = e.hpMult;
        if (e.speedBonus) pSpeedBonus += e.speedBonus;
        if (e.moveAndShoot) pMoveAndShoot = true;
        if (e.outOfCombatRegenPerSec || e.inCombatRegenPerSec || (e.hpMult && e.hpMult > 1)) {
          hasAnyRegenOrHp = true;
        }
      } else if (s.kind === 'active') {
        if (!actives) actives = [];
        actives.push(s);
        if (!activeIds.includes(s.id)) activeIds.push(s.id);
      } else if (s.kind === 'aura') {
        if (!auras) auras = [];
        auras.push(s);
        hasAnyAura = true;
      }
    }

    if (hasPassive) {
      passiveByUnit[unitId] = Object.freeze({
        rangeBonus: pRange,
        accuracyMult: pAcc,
        bonusVsCavalry: pVsCav,
        bonusVsMounted: pVsMnt,
        bonusVsWildlife: pVsWild,
        garrisonDamageTakenMult: pGarDmg,
        garrisonRangeBonus: pGarRng,
        nearArmorAttackMult: pNearAtk,
        nearArmorArmorBonus: pNearArm,
        outOfCombatRegenPerSec: pOocRegen,
        inCombatRegenPerSec: pIcRegen,
        hpMult: pHpMult,
        speedBonus: pSpeedBonus,
        moveAndShoot: pMoveAndShoot,
      });
    }
    if (actives) activeByUnit[unitId] = Object.freeze(actives);
    if (auras) auraByUnit[unitId] = Object.freeze(auras);
  }

  return {
    count,
    lastId,
    hasAnySkill,
    hasAnyAura,
    hasAnyRegenOrHp,
    passiveByUnit: Object.freeze(passiveByUnit),
    activeByUnit: Object.freeze(activeByUnit),
    auraByUnit: Object.freeze(auraByUnit),
    activeIds: Object.freeze(activeIds),
  };
}

/** Return per-faction skill cache keyed by monotonic `techVersion` (fallback: unlockedTechs count + last id). */
export function getFactionSkillCache(faction) {
  if (!faction || typeof faction !== 'object') return EMPTY_CACHE;
  const arr = faction.unlockedTechs;
  const len = Array.isArray(arr) ? arr.length : (arr instanceof Set ? arr.size : 0);
  if (len === 0) return EMPTY_CACHE;

  const hasVer = Number.isInteger(faction.techVersion);
  const prev = skillCacheByFaction.get(faction);
  if (hasVer && prev && prev.techVersion === faction.techVersion && prev.count === len) return prev;

  let lastId = null;
  if (Array.isArray(arr)) {
    lastId = arr[len - 1];
  } else {
    for (const v of arr) lastId = v;
  }

  if (!hasVer && prev && prev.count === len && prev.lastId === lastId) return prev;

  const built = buildFactionSkillCache(faction, len, lastId);
  built.techVersion = hasVer ? faction.techVersion : null;
  skillCacheByFaction.set(faction, built);
  return built;
}

/** Return passive profile for `unitTypeId` under `faction` (shared frozen default if none). */
export function getPassiveProfile(faction, unitTypeId) {
  const cache = getFactionSkillCache(faction);
  if (!cache.hasAnySkill) return EMPTY_PASSIVE;
  return cache.passiveByUnit[unitTypeId] || EMPTY_PASSIVE;
}

/** Return active skills unlocked for `unitTypeId` under `faction`. */
export function getActiveSkillsForUnit(faction, unitTypeId) {
  const cache = getFactionSkillCache(faction);
  if (!cache.hasAnySkill) return EMPTY_LIST;
  return cache.activeByUnit[unitTypeId] || EMPTY_LIST;
}

/**
 * Initialize reusable skill scratch state on a combat context object once per tick.
 * Returns true if at least one faction in the battle has any skill OR combat gate tech.
 */
export function initCombatSkillContext(ctx) {
  const { state } = ctx;
  const factions = state.civFactions;
  let anySkill = false;
  let anyAura = false;
  let anyGate = false;
  let anyRegenOrHp = false;

  for (let i = 0; i < factions.length; i++) {
    const f = factions[i];
    if (!f) continue;
    const sc = getFactionSkillCache(f);
    if (sc.hasAnySkill) anySkill = true;
    if (sc.hasAnyAura) anyAura = true;
    if (sc.hasAnyRegenOrHp) anyRegenOrHp = true;
    const gm = getFactionTechGateMods(f);
    if (gm.hasAnyCombatGate) {
      anyGate = true;
      if (gm.globalOutOfCombatRegen > 0 || gm.roleOutOfCombatRegen) anyRegenOrHp = true;
    }
  }

  ctx.anySkillActive = anySkill;
  ctx.anySkillAura = anyAura;
  ctx.anyTechGate = anyGate;
  ctx.anySkillRegenOrHp = anyRegenOrHp;
  ctx.skillSystemOn = anySkill || anyGate;

  // Reuse non-enumerable pooled aura maps on `state` (zero alloc per tick).
  if (anyAura) {
    let store = state._civSkillAuraStore;
    if (!store) {
      store = {
        command: new Map(),
        supply: new Set(),
        gps: new Map(),
        cmdPool: [],
        gpsPool: [],
        hydrated: false,
        lastUnitCount: -1,
      };
      Object.defineProperty(state, '_civSkillAuraStore', {
        value: store,
        writable: true,
        configurable: true,
        enumerable: false,
      });
    }
    ctx.skillAuraStore = store;
    ctx.skillCommandAura = store.command;
    ctx.skillSupplyAura = store.supply;
    ctx.skillGpsAura = store.gps;
  } else {
    ctx.skillAuraStore = null;
    ctx.skillCommandAura = null;
    ctx.skillSupplyAura = null;
    ctx.skillGpsAura = null;
  }

  // Reusable scratch object for resolveCombatAttack / calculateAttackDamage (zero alloc per unit)
  ctx.skillAtkScratch = {
    attackMult: 1,
    armorPiercingBonus: 0,
    cooldownMult: 1,
    burstShots: 1,
    sortieCount: 0,
    repairAirPerSec: 0,
    knockback: 0,
    cleaveRadius: 0,
    splashRadius: 0,
    linePierce: false,
    revealStealth: false,
    sabotageMult: 0,
    moraleShock: 0,
    suppressTarget: false,
    firedSkillId: null,
    firedSkillKind: null,
  };
}

function unitIsNearDefensiveBuilding(state, unit, bIndex = null) {
  const blds = state.civBuildings;
  if (!blds || blds.length === 0) return false;
  const ux = unit.x;
  const uy = unit.y;
  const fid = unit.factionId;
  const r2 = GARRISON_NEAR_RADIUS * GARRISON_NEAR_RADIUS;

  if (!bIndex || blds.length <= 8) {
    for (let i = 0; i < blds.length; i++) {
      const b = blds[i];
      if (!b || b.factionId !== fid || !b.completed || (Number(b.hp) || 0) <= 0) continue;
      if (!DEFENSIVE_BUILDINGS.has(b.typeId)) continue;
      const dx = ux - ((Number(b.x) || 0) + (Number(b.w) || 2) * 0.5);
      const dy = uy - ((Number(b.y) || 0) + (Number(b.h) || 2) * 0.5);
      if (dx * dx + dy * dy <= r2) return true;
    }
    return false;
  }

  const { buildings, far, items, start, left, top, width, height } = bIndex;
  for (let i = 0; i < far.length; i++) {
    const b = buildings[far[i]];
    if (!b || b.factionId !== fid || !b.completed || (Number(b.hp) || 0) <= 0) continue;
    if (!DEFENSIVE_BUILDINGS.has(b.typeId)) continue;
    const dx = ux - ((Number(b.x) || 0) + (Number(b.w) || 2) * 0.5);
    const dy = uy - ((Number(b.y) || 0) + (Number(b.h) || 2) * 0.5);
    if (dx * dx + dy * dy <= r2) return true;
  }
  const x0 = Math.max(0, Math.floor((ux - GARRISON_NEAR_RADIUS) / BUILDING_CELL_SIZE) - left);
  const x1 = Math.min(width - 1, Math.floor((ux + GARRISON_NEAR_RADIUS) / BUILDING_CELL_SIZE) - left);
  const y0 = Math.max(0, Math.floor((uy - GARRISON_NEAR_RADIUS) / BUILDING_CELL_SIZE) - top);
  const y1 = Math.min(height - 1, Math.floor((uy + GARRISON_NEAR_RADIUS) / BUILDING_CELL_SIZE) - top);
  for (let cx = x0; cx <= x1; cx++) {
    for (let cy = y0; cy <= y1; cy++) {
      const c = cx * height + cy;
      for (let j = start[c], end = start[c + 1]; j < end; j++) {
        const b = buildings[items[j]];
        if (!b || b.factionId !== fid || !b.completed || (Number(b.hp) || 0) <= 0) continue;
        if (!DEFENSIVE_BUILDINGS.has(b.typeId)) continue;
        const dx = ux - ((Number(b.x) || 0) + (Number(b.w) || 2) * 0.5);
        const dy = uy - ((Number(b.y) || 0) + (Number(b.h) || 2) * 0.5);
        if (dx * dx + dy * dy <= r2) return true;
      }
    }
  }
  return false;
}

function unitIsNearFriendlyArmor(activeHash, unit) {
  if (!activeHash) return false;
  const near = queryUnitsInRadius(
    activeHash,
    unit.x,
    unit.y,
    NEAR_ARMOR_RADIUS,
    (other) => {
      if (!other || other.id === unit.id || other.factionId !== unit.factionId || other.action === 'dead') return false;
      const d = CIV_UNIT_BY_ID[other.typeId];
      return Boolean(d && d.role === 'armor');
    },
    skillQueryBuf,
  );
  return near.length > 0;
}

/** Collect tech-gated skill auras (command banner, monastic healing, supply train, GPS fire control). */
export function collectAndApplySkillAuras(ctx) {
  if (!ctx.anySkillAura) return;
  const { state, activeHash, factionById, skillAuraStore, skillCommandAura, skillSupplyAura, skillGpsAura } = ctx;
  const units = state.civUnits;
  if (!units || !activeHash || !skillAuraStore) return;

  const nowTick = Number.isFinite(state.tick) ? (state.tick | 0) : 0;
  // Deterministic cadence keyed directly to simulation tick (no unsaved phase drift across reload).
  const refreshBuffs =
    (nowTick % SKILL_AURA_INTERVAL_TICKS === 0) ||
    !skillAuraStore.hydrated ||
    skillAuraStore.lastUnitCount !== units.length;

  if (refreshBuffs) {
    skillAuraStore.hydrated = true;
    skillAuraStore.lastUnitCount = units.length;
    for (const v of skillCommandAura.values()) skillAuraStore.cmdPool.push(v);
    skillCommandAura.clear();
    skillSupplyAura.clear();
    for (const v of skillGpsAura.values()) skillAuraStore.gpsPool.push(v);
    skillGpsAura.clear();
  }

  healedSetScratch.clear();

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.action === 'dead' || u.insideBuildingId != null || u.embarkedIn != null) continue;
    const faction = factionById.get(u.factionId);
    const cache = getFactionSkillCache(faction);
    if (!cache.hasAnyAura) continue;
    const auras = cache.auraByUnit[u.typeId];
    if (!auras) continue;

    for (let k = 0; k < auras.length; k++) {
      const s = auras[k];
      const e = s.effects || {};
      const radius = Number(e.auraRadius) || 4.5;

      if (s.id === 'skl_monastic_healing') {
        const healPerTick = (Number(e.healPerSec) || 3) / SKILL_TICKS_PER_SEC;
        const injured = queryUnitsInRadius(
          activeHash, u.x, u.y, radius,
          (o) => o && o.id !== u.id && o.factionId === u.factionId && o.action !== 'dead' &&
            o.insideBuildingId == null && (Number(o.maxHp) || 0) > 0 && (Number(o.hp) || 0) < Number(o.maxHp),
          skillQueryBuf,
        );
        for (let j = 0; j < injured.length; j++) {
          const p = injured[j];
          if (healedSetScratch.has(p.id)) continue;
          healedSetScratch.add(p.id);
          p.hp = Math.min(Number(p.maxHp), (Number(p.hp) || 0) + healPerTick);
        }
        continue;
      }

      if (!refreshBuffs) continue;

      if (s.id === 'skl_command_banner') {
        const allies = queryUnitsInRadius(
          activeHash, u.x, u.y, radius,
          (o) => o && o.factionId === u.factionId && o.action !== 'dead' && o.insideBuildingId == null,
          skillQueryBuf,
        );
        const atkM = Number(e.allyAttackMult) || 1.15;
        const dmgM = Number(e.allyDamageTakenMult) || 0.75;
        for (let j = 0; j < allies.length; j++) {
          const aid = allies[j].id;
          const prev = skillCommandAura.get(aid);
          if (!prev) {
            const entry = skillAuraStore.cmdPool.pop() || { atkMult: 1, dmgTakenMult: 1 };
            entry.atkMult = atkM;
            entry.dmgTakenMult = dmgM;
            skillCommandAura.set(aid, entry);
          } else {
            if (atkM > prev.atkMult) prev.atkMult = atkM;
            if (dmgM < prev.dmgTakenMult) prev.dmgTakenMult = dmgM;
          }
        }
      } else if (s.id === 'skl_supply_train_aura') {
        const allies = queryUnitsInRadius(
          activeHash, u.x, u.y, radius,
          (o) => o && o.factionId === u.factionId && o.action !== 'dead' && o.insideBuildingId == null,
          skillQueryBuf,
        );
        for (let j = 0; j < allies.length; j++) {
          const a = allies[j];
          skillSupplyAura.add(a.id);
          if (e.blocksAttrition) a.supplied = true;
        }
      } else if (s.id === 'skl_gps_fire_control') {
        const rangeBonus = Number(e.rangeBonus) || 1.5;
        const accuracyMult = Number(e.accuracyMult) || 1.35;
        let selfEntry = skillGpsAura.get(u.id);
        if (!selfEntry) {
          selfEntry = skillAuraStore.gpsPool.pop() || { rangeBonus: 0, accuracyMult: 1 };
          skillGpsAura.set(u.id, selfEntry);
        }
        selfEntry.rangeBonus = rangeBonus;
        selfEntry.accuracyMult = accuracyMult;
        const allies = queryUnitsInRadius(
          activeHash, u.x, u.y, radius,
          (o) => o && o.id !== u.id && o.factionId === u.factionId && o.action !== 'dead' && o.insideBuildingId == null,
          skillQueryBuf,
        );
        const allyRange = rangeBonus * 0.5;
        const allyAcc = 1 + (accuracyMult - 1) * 0.5;
        for (let j = 0; j < allies.length; j++) {
          const aid = allies[j].id;
          const prev = skillGpsAura.get(aid);
          if (!prev) {
            const entry = skillAuraStore.gpsPool.pop() || { rangeBonus: 0, accuracyMult: 1 };
            entry.rangeBonus = allyRange;
            entry.accuracyMult = allyAcc;
            skillGpsAura.set(aid, entry);
          } else {
            if (allyRange > prev.rangeBonus) prev.rangeBonus = allyRange;
            if (allyAcc > prev.accuracyMult) prev.accuracyMult = allyAcc;
          }
        }
      }
    }
  }
}

/** Apply passive HP multiplier (once, save/reload safe) and passive regen skills/gates. */
export function tickSkillPassives(ctx) {
  if (!ctx.anySkillRegenOrHp) return;
  const { state, factionById } = ctx;
  const units = state.civUnits;
  if (!units) return;
  const nowTick = Number.isFinite(state.tick) ? state.tick : 0;

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.action === 'dead' || u.insideBuildingId != null) continue;
    const faction = factionById.get(u.factionId);
    const passive = getPassiveProfile(faction, u.typeId);
    const gate = getFactionTechGateMods(faction);

    // Track applied hpMult on unit so save/reload never double-multiplies maxHp.
    if (passive.hpMult > 1) {
      const prevMult = Number.isFinite(u.skillHpApplied) && u.skillHpApplied > 0 ? u.skillHpApplied : 1;
      if (passive.hpMult > prevMult + 1e-6) {
        const ratio = passive.hpMult / prevMult;
        const curMax = Number(u.maxHp) || Number(CIV_UNIT_BY_ID[u.typeId]?.hp) || 50;
        const nextMax = Math.round(curMax * ratio);
        const delta = Math.max(0, nextMax - curMax);
        u.maxHp = nextMax;
        u.hp = Math.min(nextMax, (Number(u.hp) || 0) + delta);
        u.skillHpApplied = passive.hpMult;
      }
    }

    const maxHp = Number(u.maxHp) || 0;
    const curHp = Number(u.hp) || 0;
    if (maxHp <= 0 || curHp >= maxHp) continue;

    let regenPerSec = passive.inCombatRegenPerSec || 0;
    const lastHit = Number.isFinite(u.lastHitTick) ? u.lastHitTick : -9999;
    const outOfCombat = (nowTick - lastHit) >= OUT_OF_COMBAT_TICKS;
    if (outOfCombat) {
      if (passive.outOfCombatRegenPerSec > regenPerSec) {
        regenPerSec = passive.outOfCombatRegenPerSec;
      }
      let gateRegen = gate.globalOutOfCombatRegen || 0;
      if (gate.roleOutOfCombatRegen && u.role && gate.roleOutOfCombatRegen[u.role]) {
        gateRegen += gate.roleOutOfCombatRegen[u.role];
      }
      if (gateRegen > 0) regenPerSec += gateRegen;
    }

    if (regenPerSec > 0) {
      u.hp = Math.min(maxHp, curHp + regenPerSec / SKILL_TICKS_PER_SEC);
    }
  }
}

/** Return total bonus attack range from unlocked skills, GPS aura, ready standoff skill, and techGates. */
export function getUnitSkillRangeBonus(ctx, unit) {
  if (!ctx.skillSystemOn) return 0;
  const faction = ctx.factionById.get(unit.factionId);
  if (!faction) return 0;

  let bonus = 0;
  const passive = getPassiveProfile(faction, unit.typeId);
  if (passive.rangeBonus > 0) bonus += passive.rangeBonus;
  if (passive.garrisonRangeBonus > 0 && unitIsNearDefensiveBuilding(ctx.state, unit, ctx.buildingIndex)) {
    bonus += passive.garrisonRangeBonus;
  }

  if (ctx.skillGpsAura) {
    const gps = ctx.skillGpsAura.get(unit.id);
    if (gps && gps.rangeBonus > 0) bonus += gps.rangeBonus;
  }

  const gate = getFactionTechGateMods(faction);
  if (gate.roleRangeBonuses && unit.role && gate.roleRangeBonuses[unit.role]) {
    bonus += gate.roleRangeBonuses[unit.role];
  }

  // If skl_strategic_strike is ready on stealth_bomber, grant standoff range up to 18 tiles.
  const actives = getActiveSkillsForUnit(faction, unit.typeId);
  if (actives.length > 0) {
    const nowTick = Number.isFinite(ctx.state.tick) ? ctx.state.tick : 0;
    const cds = unit.skillCooldowns;
    for (let i = 0; i < actives.length; i++) {
      const s = actives[i];
      const sr = Number(s.effects?.standoffRange) || 0;
      if (sr <= 0) continue;
      const readyTick = cds ? (Number(cds[s.id]) || 0) : 0;
      if (nowTick >= readyTick) {
        const baseR = Number(ctx.def?.range) || 1.2;
        if (sr - baseR > bonus) bonus = sr - baseR;
      }
    }
  }
  return bonus;
}

/** Return extra armor from timed skill buffs, combined-arms passive, and techGates. */
export function getUnitSkillBonusArmor(ctx, targetUnit) {
  if (!ctx.skillSystemOn || !targetUnit) return 0;
  const faction = ctx.factionById.get(targetUnit.factionId);
  let bonus = 0;
  const nowTick = Number.isFinite(ctx.state.tick) ? ctx.state.tick : 0;

  if (Number.isFinite(targetUnit.skillArmorUntilTick) && nowTick < targetUnit.skillArmorUntilTick) {
    bonus += Number(targetUnit.skillArmorBonus) || 0;
  }

  const passive = getPassiveProfile(faction, targetUnit.typeId);
  if (passive.nearArmorArmorBonus > 0 && unitIsNearFriendlyArmor(ctx.activeHash, targetUnit)) {
    bonus += passive.nearArmorArmorBonus;
  }

  const gate = getFactionTechGateMods(faction);
  if (gate.globalArmorBonus) bonus += gate.globalArmorBonus;
  if (gate.roleArmorBonuses && targetUnit.role && gate.roleArmorBonuses[targetUnit.role]) {
    bonus += gate.roleArmorBonuses[targetUnit.role];
  }
  return bonus;
}

/** Return extra building armor from techGates.js (hydraulic_concrete, portland_cement, electrification_grid). */
export function getBuildingSkillBonusArmor(ctx, targetBuilding) {
  if (!ctx.anyTechGate || !targetBuilding) return 0;
  const faction = ctx.factionById.get(targetBuilding.factionId);
  if (!faction) return 0;
  return getFactionTechGateMods(faction).globalBuildingArmor || 0;
}

/** Apply incoming damage modifiers (command banner aura, bastion garrison, antigrav evasion). */
export function applyIncomingSkillDefense(ctx, targetUnit, damage) {
  if (!ctx.skillSystemOn || !targetUnit) return damage;
  let dmg = damage;
  const nowTick = Number.isFinite(ctx.state.tick) ? ctx.state.tick : 0;

  if (ctx.skillCommandAura) {
    const cmd = ctx.skillCommandAura.get(targetUnit.id);
    if (cmd && cmd.dmgTakenMult < 1) dmg *= cmd.dmgTakenMult;
  }

  const faction = ctx.factionById.get(targetUnit.factionId);
  const passive = getPassiveProfile(faction, targetUnit.typeId);
  if (passive.garrisonDamageTakenMult < 1 && unitIsNearDefensiveBuilding(ctx.state, targetUnit, ctx.buildingIndex)) {
    dmg *= passive.garrisonDamageTakenMult;
  }

  if (Number.isFinite(targetUnit.skillEvasionUntilTick) && nowTick < targetUnit.skillEvasionUntilTick) {
    const ev = Math.max(0, Math.min(0.6, Number(targetUnit.skillEvasion) || 0));
    dmg *= (1 - ev);
  }

  return Math.max(1, Math.round(dmg));
}

/**
 * Compute offensive skill & techGate modifiers for an attack and auto-trigger
 * the first ready active skill on cooldown. Writes into `ctx.skillAtkScratch`
 * (zero allocation per attack).
 */
export function evaluateAttackSkills(ctx, attacker, targetUnit, targetBuilding) {
  const out = ctx.skillAtkScratch;
  out.attackMult = 1;
  out.armorPiercingBonus = 0;
  out.cooldownMult = 1;
  out.burstShots = 1;
  out.sortieCount = 0;
  out.repairAirPerSec = 0;
  out.knockback = 0;
  out.cleaveRadius = 0;
  out.splashRadius = 0;
  out.linePierce = false;
  out.revealStealth = false;
  out.sabotageMult = 0;
  out.moraleShock = 0;
  out.suppressTarget = false;
  out.firedSkillId = null;
  out.firedSkillKind = null;

  if (!ctx.skillSystemOn) return out;

  const nowTick = Number.isFinite(ctx.state.tick) ? ctx.state.tick : 0;
  const faction = ctx.factionById.get(attacker.factionId);
  const targetDef = targetUnit ? CIV_UNIT_BY_ID[targetUnit.typeId] : null;
  const isExplosive = EXPLOSIVE_UNITS.has(attacker.typeId);

  // Debuffs on attacker from enemy active skills
  if (Number.isFinite(attacker.skillShakenUntilTick) && nowTick < attacker.skillShakenUntilTick) {
    out.attackMult *= 0.85;
  }
  if (Number.isFinite(attacker.skillSuppressedUntilTick) && nowTick < attacker.skillSuppressedUntilTick) {
    out.attackMult *= 0.85;
  }

  // Aura offense bonuses (only when faction knows the aura tech)
  if (ctx.skillCommandAura) {
    const cmd = ctx.skillCommandAura.get(attacker.id);
    if (cmd && cmd.atkMult > 1) out.attackMult *= cmd.atkMult;
  }
  if (ctx.skillSupplyAura && ctx.skillSupplyAura.has(attacker.id)) {
    out.cooldownMult /= 1.1; // reloadSpeedMult: 1.1
  }
  if (ctx.skillGpsAura) {
    const gps = ctx.skillGpsAura.get(attacker.id);
    if (gps && gps.accuracyMult > 1) {
      out.attackMult *= (1 + (gps.accuracyMult - 1) * 0.25);
    }
  }

  // Passive skill bonuses
  const passive = getPassiveProfile(faction, attacker.typeId);
  if (passive !== EMPTY_PASSIVE) {
    if (passive.accuracyMult > 1) {
      out.attackMult *= (1 + (passive.accuracyMult - 1) * 0.25);
    }
    if (targetUnit && passive.bonusVsCavalry > 0 && isCavalryTarget(targetUnit, targetDef)) {
      out.attackMult *= (1 + passive.bonusVsCavalry);
    }
    if (targetUnit && passive.bonusVsMounted > 0 && isMountedTarget(targetUnit, targetDef)) {
      out.attackMult *= (1 + passive.bonusVsMounted);
    }
    if (passive.nearArmorAttackMult > 1 && unitIsNearFriendlyArmor(ctx.activeHash, attacker)) {
      out.attackMult *= passive.nearArmorAttackMult;
    }
  }

  // techGates.js combat/civic/upgrade effects
  const gate = getFactionTechGateMods(faction);
  if (gate.hasAnyCombatGate) {
    out.attackMult *= gate.globalAttackMult;
    out.cooldownMult *= gate.globalCooldownMult;
    if (attacker.role) {
      if (gate.roleAttackMults && gate.roleAttackMults[attacker.role]) {
        out.attackMult *= gate.roleAttackMults[attacker.role];
      }
      if (gate.roleCooldownMults && gate.roleCooldownMults[attacker.role]) {
        out.cooldownMult *= gate.roleCooldownMults[attacker.role];
      }
    }
    if (attacker.role === 'ranged' && gate.rangedAttackMult > 1) {
      out.attackMult *= gate.rangedAttackMult;
    }
    if (attacker.role === 'air_ai' && gate.airAttackMult > 1) {
      out.attackMult *= gate.airAttackMult;
    }
    if ((attacker.typeId === 'autonomous_drone' || attacker.typeId === 'singularity_mech') && gate.droneAttackMult > 1) {
      out.attackMult *= gate.droneAttackMult;
    }
    if (isExplosive && gate.explosiveAttackMult > 1) {
      out.attackMult *= gate.explosiveAttackMult;
    }
    if (targetUnit && targetDef && targetDef.unitClass === 'air' && gate.antiAirAccuracyMult > 1) {
      out.attackMult *= gate.antiAirAccuracyMult;
    }
    if (targetBuilding) {
      out.attackMult *= gate.globalBuildingDmgMult;
      if (attacker.role && gate.roleBuildingDmgMults && gate.roleBuildingDmgMults[attacker.role]) {
        out.attackMult *= gate.roleBuildingDmgMults[attacker.role];
      }
      if (isExplosive && gate.explosiveBuildingDmgMult > 1) {
        out.attackMult *= gate.explosiveBuildingDmgMult;
      }
    }
  }

  // Active skills: trigger highest-priority ready active skill on cooldown
  const actives = getActiveSkillsForUnit(faction, attacker.typeId);
  if (actives.length > 0) {
    const cds = attacker.skillCooldowns;
    for (let i = 0; i < actives.length; i++) {
      const s = actives[i];
      const readyTick = cds ? (Number(cds[s.id]) || 0) : 0;
      if (nowTick < readyTick) continue;

      const e = s.effects || {};
      // Skip spy sabotage when hitting a non-building if no stealth/reveal need? Still allow reveal.
      if (!attacker.skillCooldowns) attacker.skillCooldowns = {};
      const cdTicks = Math.max(20, Math.round((Number(s.cooldownSec) || 16) * SKILL_TICKS_PER_SEC));
      attacker.skillCooldowns[s.id] = nowTick + cdTicks;
      out.firedSkillId = s.id;
      out.firedSkillKind = s.kind;

      if (e.attackMult) out.attackMult *= e.attackMult;
      if (e.chargeDamageMult) out.attackMult *= e.chargeDamageMult;
      if (e.critMult) out.attackMult *= e.critMult;
      if (e.armorPiercingBonus) out.armorPiercingBonus += e.armorPiercingBonus;
      if (e.cooldownMult) out.cooldownMult *= e.cooldownMult;
      if (e.burstShots && e.burstShots > out.burstShots) out.burstShots = Math.floor(e.burstShots);
      if (e.launchSortieCount) out.sortieCount = Math.floor(e.launchSortieCount);
      if (e.repairAirPerSec) out.repairAirPerSec = e.repairAirPerSec;
      if (e.knockback) out.knockback = e.knockback;
      if (e.cleaveRadius) out.cleaveRadius = e.cleaveRadius;
      if (e.splashRadius) out.splashRadius = e.splashRadius;
      if (e.linePierce) out.linePierce = true;
      if (e.revealStealth) out.revealStealth = true;
      if (e.sabotageBuildingMult) out.sabotageMult = e.sabotageBuildingMult;
      if (e.moraleShock) out.moraleShock = e.moraleShock;
      if (e.enemySlowMult && e.enemySlowMult < 1) out.suppressTarget = true;

      if (targetUnit && e.bonusVsCavalry && isCavalryTarget(targetUnit, targetDef)) {
        out.attackMult *= (1 + e.bonusVsCavalry);
      }
      if (targetUnit && e.bonusVsArmored && isArmoredTarget(targetDef)) {
        out.attackMult *= (1 + e.bonusVsArmored);
      }
      if (targetBuilding && e.bonusVsBuildings) {
        out.attackMult *= (1 + e.bonusVsBuildings);
      }
      if (e.frontalArmorBonus || e.armorBonus) {
        attacker.skillArmorBonus = Number(e.frontalArmorBonus || e.armorBonus) || 0;
        attacker.skillArmorUntilTick = nowTick + ACTIVE_BUFF_TICKS;
      }
      if (e.evasionBonus) {
        attacker.skillEvasion = Number(e.evasionBonus) || 0;
        attacker.skillEvasionUntilTick = nowTick + ACTIVE_BUFF_TICKS;
      }
      if (e.stealth) {
        attacker.skillStealthUntilTick = nowTick + REVEAL_TICKS;
      }
      if (e.speedMult && e.speedMult > 1) {
        attacker.skillSpeedMult = Number(e.speedMult) || 1;
        attacker.skillSpeedUntilTick = nowTick + ACTIVE_BUFF_TICKS;
      }
      if (e.ignoresTerrain) {
        attacker.skillIgnoreTerrainUntilTick = nowTick + ACTIVE_BUFF_TICKS;
      }
      // Fire at most one active skill per attack swing
      break;
    }
  }

  return out;
}

/**
 * Apply secondary effects of a triggered active skill (burst shots, sorties, air repair,
 * knockback, cleave/splash, line pierce, sabotage, reveal stealth, morale/suppression).
 */
export function applyPostAttackSkillEffects(ctx, attacker, targetUnit, targetBuilding, damage, trig, helpers) {
  if (!trig || !trig.firedSkillId) return;
  const { state, activeHash } = ctx;
  const nowTick = Number.isFinite(state.tick) ? state.tick : 0;

  if (targetUnit && targetUnit.action !== 'dead') {
    if (trig.moraleShock > 0) targetUnit.skillShakenUntilTick = nowTick + DEBUFF_TICKS;
    if (trig.suppressTarget) targetUnit.skillSuppressedUntilTick = nowTick + DEBUFF_TICKS;
    if (trig.revealStealth) targetUnit.revealedUntilTick = Math.max(Number(targetUnit.revealedUntilTick) || 0, nowTick + REVEAL_TICKS);

    // Deterministic knockback away from attacker
    if (trig.knockback > 0) {
      const dx = targetUnit.x - attacker.x;
      const dy = targetUnit.y - attacker.y;
      const len = hypot(dx, dy) || 1;
      const nx = targetUnit.x + (dx / len) * trig.knockback;
      const ny = targetUnit.y + (dy / len) * trig.knockback;
      const w = state.map?.width;
      const h = state.map?.height;
      ctx.unitsMoved = true; // positions indexed at the start of the tick no longer hold
      targetUnit.x = Number.isInteger(w) ? Math.max(0.5, Math.min(w - 0.5, nx)) : nx;
      targetUnit.y = Number.isInteger(h) ? Math.max(0.5, Math.min(h - 0.5, ny)) : ny;
    }
  }

  // Sabotage pauses target building's defensive volleys & reveals nearby enemy stealth
  if (trig.sabotageMult > 0) {
    if (targetBuilding && (Number(targetBuilding.hp) || 0) > 0) {
      targetBuilding.sabotagedUntilTick = Math.max(Number(targetBuilding.sabotagedUntilTick) || 0, nowTick + REVEAL_TICKS);
    }
    if (activeHash) {
      const nearbyEnemies = queryUnitsInRadius(
        activeHash, attacker.x, attacker.y, 8,
        (o) => o && o.action !== 'dead' && helpers.isHostile(attacker.factionId, o.factionId),
        skillQueryBuf,
      );
      for (let i = 0; i < nearbyEnemies.length; i++) {
        nearbyEnemies[i].revealedUntilTick = Math.max(Number(nearbyEnemies[i].revealedUntilTick) || 0, nowTick + REVEAL_TICKS);
      }
    }
  }

  // Cleave / splash AoE around primary target
  const aoeRadius = Math.max(trig.cleaveRadius || 0, trig.splashRadius || 0);
  if (aoeRadius > 0 && activeHash) {
    const cx = targetUnit ? targetUnit.x : (targetBuilding ? (Number(targetBuilding.x) || 0) + (Number(targetBuilding.w) || 1) * 0.5 : attacker.x);
    const cy = targetUnit ? targetUnit.y : (targetBuilding ? (Number(targetBuilding.y) || 0) + (Number(targetBuilding.h) || 1) * 0.5 : attacker.y);
    const splashDmg = Math.max(1, Math.round(damage * 0.4));
    const hits = queryUnitsInRadius(
      activeHash, cx, cy, aoeRadius,
      (o) => o && o.action !== 'dead' && o.id !== targetUnit?.id && helpers.isHostile(attacker.factionId, o.factionId),
      skillQueryBuf,
    );
    for (let i = 0; i < hits.length; i++) {
      helpers.dealUnitDamage(hits[i], splashDmg);
    }
  }

  // Line pierce hits up to 2 additional enemies near the target
  if (trig.linePierce && activeHash && targetUnit) {
    const pierceDmg = Math.max(1, Math.round(damage * 0.65));
    const candidates = queryUnitsInRadius(
      activeHash, targetUnit.x, targetUnit.y, 3.0,
      (o) => o && o.action !== 'dead' && o.id !== targetUnit.id && helpers.isHostile(attacker.factionId, o.factionId),
      skillQueryBuf,
    );
    const limit = Math.min(2, candidates.length);
    for (let i = 0; i < limit; i++) {
      helpers.dealUnitDamage(candidates[i], pierceDmg);
    }
  }

  // Carrier air repair around carrier
  if (trig.repairAirPerSec > 0 && activeHash) {
    const airAllies = queryUnitsInRadius(
      activeHash, attacker.x, attacker.y, 6.0,
      (o) => {
        if (!o || o.id === attacker.id || o.factionId !== attacker.factionId || o.action === 'dead') return false;
        const d = CIV_UNIT_BY_ID[o.typeId];
        return Boolean(d && d.unitClass === 'air' && (Number(o.hp) || 0) < (Number(o.maxHp) || 0));
      },
      skillQueryBuf,
    );
    const heal = trig.repairAirPerSec;
    for (let i = 0; i < airAllies.length; i++) {
      airAllies[i].hp = Math.min(Number(airAllies[i].maxHp), (Number(airAllies[i].hp) || 0) + heal);
    }
  }

  // Extra burst / sortie shots (direct bonus projectiles or bonus damage for melee)
  const extraShots = Math.max(0, (trig.burstShots || 1) - 1) + (trig.sortieCount || 0);
  if (extraShots > 0) {
    const shotDmg = trig.sortieCount > 0 ? Math.max(1, Math.round(damage * 0.6)) : damage;
    helpers.fireExtraShots(extraShots, shotDmg);
  }
}

/** Return movement speed multiplier from unlocked passive/active skills and suppression debuffs. */
export function getUnitSkillSpeedMult(faction, unit, nowTick) {
  let mult = 1;
  if (unit && Number.isFinite(unit.skillSuppressedUntilTick) && nowTick < unit.skillSuppressedUntilTick) {
    mult *= 0.6;
  }
  if (unit && Number.isFinite(unit.skillSpeedUntilTick) && nowTick < unit.skillSpeedUntilTick) {
    const sm = Number(unit.skillSpeedMult) || 1;
    if (sm > 1) mult *= sm;
  }
  const passive = getPassiveProfile(faction, unit?.typeId);
  if (passive.speedBonus > 0) mult *= (1 + passive.speedBonus);
  return mult;
}

/** Return true if a unit currently ignores impassable land/water checks via skl_antigrav_surge. */
export function unitIgnoresTerrain(unit, nowTick) {
  return Boolean(unit && Number.isFinite(unit.skillIgnoreTerrainUntilTick) && nowTick < unit.skillIgnoreTerrainUntilTick);
}

/** Return true if a unit can fire while moving (skl_parthian_kite passive or skl_dragoon_skirmish unlocked). */
export function unitCanMoveAndShoot(faction, unitTypeId) {
  const passive = getPassiveProfile(faction, unitTypeId);
  if (passive.moveAndShoot) return true;
  const actives = getActiveSkillsForUnit(faction, unitTypeId);
  for (let i = 0; i < actives.length; i++) {
    if (actives[i].effects?.moveAndShoot) return true;
  }
  return false;
}
