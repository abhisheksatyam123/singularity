/**
 * Shared HUD helpers for livestock taming, breeding, counts, dog alerts,
 * and plain-English technology lock messages. No DOM mutations, no RNG.
 */
import { LIVESTOCK, LIVESTOCK_KINDS, livestockKindForSpecies, livestockNeed } from '../../config/civ/livestock.js';
import { campaignAgeGate, campaignTechById } from '../../config/civ/campaignResearch.js';
import { CIV_ERAS } from '../../config/civ/civRtsEras.js';
import { CIV_TECHS } from '../../config/civ/civRtsEras.js';
import { lastEraIndex } from '../../simulation/progression/ageCap.js';
import { livestockCount, canTameAnimal } from '../../simulation/civ/economy/civLivestock.js';
import { wildlifePortraitSrc } from './wildlifeInspector.js';

export const SIM_TICKS_PER_SEC = 24;

const CIV_TECH_NAME = new Map(CIV_TECHS.map((t) => [t.id, t.name]));

const KIND_PLURAL = Object.freeze({
  dog: 'dogs',
  ox: 'oxen',
  horse: 'horses',
});

const KIND_WILD_HINT = Object.freeze({
  dog: 'Tame a wolf first',
  ox: 'Tame an ox first',
  horse: 'Tame a horse first',
});

const prettyId = (id) => String(id || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export function techDisplayName(techId) {
  if (!techId) return '';
  return campaignTechById.get(techId)?.name || CIV_TECH_NAME.get(techId) || prettyId(techId);
}

export function techLockMessage(techId) {
  const name = techDisplayName(techId);
  return name ? 'Research ' + name + ' first' : 'Research required tech first';
}

export function livestockName(kind, count = 1) {
  if (count === 1) return LIVESTOCK[kind]?.name?.toLowerCase() || String(kind || 'animal');
  return KIND_PLURAL[kind] || (String(kind || 'animal') + 's');
}

export function formatLivestockNeed(needMap) {
  if (!needMap || typeof needMap !== 'object') return '';
  const parts = [];
  for (const [kind, n] of Object.entries(needMap)) {
    const qty = Number(n) || 0;
    if (qty > 0) parts.push(qty + ' ' + livestockName(kind, qty));
  }
  return parts.join(', ');
}

export function formatTicksSeconds(ticks) {
  const s = Math.max(1, Math.round((Number(ticks) || 0) / SIM_TICKS_PER_SEC));
  return s + 's';
}

export function livestockWildHint(kind) {
  return KIND_WILD_HINT[kind] || ('Tame a ' + kind + ' first');
}

export function livestockReasonMessage(res) {
  if (!res || res.ok !== false) return '';
  const reason = res.reason;
  if (reason === 'tech_locked') {
    return techLockMessage(res.techId || res.tech);
  }
  if (reason === 'missing_livestock') {
    const req = Number(res.required) || 1;
    const have = Number(res.have) || 0;
    const k = res.kind || 'horse';
    if (req === 1 && have === 0 && res.forBreed) return livestockWildHint(k);
    return 'Need ' + req + ' ' + livestockName(k, req) + ' (have ' + have + ')';
  }
  if (reason === 'insufficient_resources') {
    const keys = res.cost && typeof res.cost === 'object' ? Object.keys(res.cost) : [];
    if (keys.length) return 'Need more ' + keys.map((k) => k.replace(/_/g, ' ')).join(', ');
    return 'Not enough resources';
  }
  if (reason === 'already_owned') return 'Already tamed';
  if (reason === 'no_villager') return 'Select a villager first';
  if (reason === 'no_villager_recruit') return 'Need a villager first';
  if (reason === 'not_tameable') return 'Cannot tame this animal';
  if (reason === 'invalid_building') return 'Pen is not ready';
  if (reason === 'empty_queue') return 'Nothing queued';
  if (reason === 'invalid_animal') return 'Animal is gone';
  return String(reason || 'Cannot do that').replace(/_/g, ' ');
}

export function livestockUnlockedByTech(techId) {
  if (!techId) return [];
  const out = [];
  for (let i = 0; i < LIVESTOCK_KINDS.length; i++) {
    const def = LIVESTOCK[LIVESTOCK_KINDS[i]];
    if (def.tech === techId) out.push(def);
  }
  return out;
}

export function isLivestockTechKnown(faction, kind) {
  const def = LIVESTOCK[kind];
  if (!def || !faction) return false;
  const unlocked = Array.isArray(faction.unlockedTechs) ? faction.unlockedTechs : [];
  return unlocked.includes(def.tech) || livestockCount(faction, kind) > 0;
}

export function hasAnyLivestockTech(faction) {
  if (!faction) return false;
  return LIVESTOCK_KINDS.some((k) => isLivestockTechKnown(faction, k));
}

export function visibleLivestockKinds(faction) {
  if (!faction) return [];
  return LIVESTOCK_KINDS.filter((k) => isLivestockTechKnown(faction, k));
}

export function animalPortraitSrc(kind, size = 48) {
  const def = LIVESTOCK[kind];
  const species = def ? def.tamedSpecies : kind;
  return wildlifePortraitSrc(species, size);
}

export function unitLivestockShortfall(faction, typeId) {
  const need = livestockNeed(typeId);
  if (!need) return null;
  const missing = [];
  for (const [kind, required] of Object.entries(need)) {
    const have = livestockCount(faction, kind);
    if (have < required) missing.push({ kind, required, have });
  }
  return missing.length ? missing : null;
}

export function breedingCardModel(faction, kind, stock = {}) {
  const def = LIVESTOCK[kind];
  const have = livestockCount(faction, kind);
  const unlocked = Array.isArray(faction?.unlockedTechs) && faction.unlockedTechs.includes(def.tech);
  const foodCost = Number(def.breedCost?.food) || 0;
  const foodHave = Math.floor(Number(stock?.food) || 0);
  const solo = have === 1;
  const ticks = solo ? Math.round(def.breedTicks * def.soloBreedMult) : def.breedTicks;

  let lockKind = '';
  let reason = '';
  if (!unlocked) {
    lockKind = 'tech';
    reason = techLockMessage(def.tech);
  } else if (have < 1) {
    lockKind = 'livestock';
    reason = livestockWildHint(kind);
  } else if (foodHave < foodCost) {
    lockKind = 'need';
    reason = 'Need ' + foodCost + ' food';
  }

  return {
    kind,
    name: def.name,
    wildSpecies: def.primaryWildSpecies,
    techId: def.tech,
    techName: techDisplayName(def.tech),
    have,
    cost: def.breedCost,
    foodCost,
    foodHave,
    ticks,
    timeText: formatTicksSeconds(ticks),
    solo,
    lockKind,
    reason,
    canBreed: !lockKind,
  };
}

export function dogAlertMessage(species) {
  const name = String(species || 'predator').replace(/_/g, ' ').toLowerCase();
  return 'Dogs drove off a ' + name + ' near camp.';
}

/** Find any player villager currently walking to or taming `animalId`. */
export function tamerForAnimal(state, animalId, factionId = 1) {
  if (!Array.isArray(state?.civUnits) || animalId == null) return null;
  for (let i = 0; i < state.civUnits.length; i++) {
    const u = state.civUnits[i];
    if (u && u.factionId === factionId && u.action === 'tame' && u.tameAnimalId === animalId && u.hp > 0) {
      return u;
    }
  }
  return null;
}

/** Compute live taming percentage (0..100) for a villager or animal. */
export function tameProgressPct(unit, animal) {
  if (!unit || unit.action !== 'tame') return null;
  const kind = livestockKindForSpecies(animal?.species);
  const req = Number(LIVESTOCK[kind]?.tameTicks) || 200;
  const cur = Number(unit.tameProgress) || 0;
  return Math.max(0, Math.min(100, Math.round((cur / Math.max(1, req)) * 100)));
}

/**
 * Decorate a wildlifeInspectorModel with taming action, lock hint, and live taming progress.
 */
export function decorateAnimalInspectorModel(state, model, factionId = 1) {
  if (!model || model.kind !== 'animal' || !model.portraitAnimal) return model;
  const animal = model.portraitAnimal;
  const kind = livestockKindForSpecies(animal.species);
  if (!kind) return model;

  const def = LIVESTOCK[kind];
  if (animal.ownerFactionId === factionId) {
    return {
      ...model,
      roleLabel: 'Tamed ' + def.name,
      task: animal.species === 'dog' ? 'Guarding camp' : 'Tamed',
      tameInfo: { owned: true, kind, name: def.name },
    };
  }

  const tamer = tamerForAnimal(state, animal.id, factionId);
  const check = canTameAnimal(state, factionId, animal.id);
  const acts = [];
  let task = model.task;
  let taskProgress = null;
  let carry = model.carry;

  if (tamer) {
    const pct = tameProgressPct(tamer, animal);
    task = pct > 0 ? 'Being tamed ' + pct + '%' : 'Tamer on the way';
    taskProgress = pct;
  } else if (animal.ownerFactionId == null) {
    acts.push(['tame_animal', check.ok ? 'Tame ' + def.name : 'Tame (' + techDisplayName(def.tech) + ')']);
    if (!check.ok && check.reason === 'tech_locked') {
      carry = techLockMessage(check.techId);
    }
  }

  for (const a of (model.actions || model.acts || [])) acts.push(a);

  return {
    ...model,
    task,
    taskProgress,
    carry,
    l2: task ? 'Task: ' + task : model.l2,
    l3: carry,
    actions: acts,
    acts,
    tameInfo: {
      owned: false,
      kind,
      name: def.name,
      canTame: check.ok,
      reason: check.ok ? '' : livestockReasonMessage(check),
      techId: def.tech,
      techName: techDisplayName(def.tech),
      taming: !!tamer,
      progressPct: taskProgress,
    },
  };
}

export const AGRICULTURE_TECH_ID = 'domestication_and_plow';
const FARM_WATER_TERRAINS = new Set(['water', 'deep_water', 'river', 'ocean', 'sea']);

export function hasAgricultureTech(state, factionId = 1) {
  const fac = (state?.civFactions || []).find((f) => f && f.id === factionId);
  if (Array.isArray(fac?.unlockedTechs) && fac.unlockedTechs.includes(AGRICULTURE_TECH_ID)) return true;
  if (state?.history10k?.enabled) {
    const h = state.history10k;
    if ((Number(h.eraIndex) || 0) >= 1) return true;
    if (Array.isArray(h.unlockedTechs) && h.unlockedTechs.includes(AGRICULTURE_TECH_ID)) return true;
  }
  return false;
}

/** Pure client-side preview matching convertClearedToFarm rules. */
export function farmTileCheck(state, tx, ty, factionId = 1) {
  const map = state?.map;
  if (!map || !Array.isArray(map.tiles) || tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) {
    return { ok: false, reason: 'out_of_bounds', message: 'Out of bounds' };
  }
  const tile = map.tiles[ty * map.width + tx];
  if (!tile) return { ok: false, reason: 'out_of_bounds', message: 'Out of bounds' };
  if (FARM_WATER_TERRAINS.has(tile.terrain) || tile.water || tile.isWater) {
    return { ok: false, reason: 'water', message: 'Cannot farm water' };
  }
  if (tile.terrain === 'mountain' || tile.terrain === 'rock') {
    return { ok: false, reason: 'rock', message: 'Cannot farm rock' };
  }
  if (tile.farmland) {
    return { ok: false, reason: 'already_farm', message: 'Already farmland' };
  }
  if (tile.terrain === 'forest' || tile.wilderness || (tile.trees | 0) > 0) {
    return { ok: false, reason: 'forest', message: 'Clear trees first' };
  }
  if (tile.building) {
    return { ok: false, reason: 'building', message: 'Tile has a building' };
  }
  const blds = state?.civBuildings || [];
  for (let i = 0; i < blds.length; i++) {
    const b = blds[i];
    if (!b || (Number(b.hp) || 0) <= 0) continue;
    const bx = Math.floor(Number(b.x) || 0);
    const by = Math.floor(Number(b.y) || 0);
    const bw = Math.max(1, Number(b.w) || 2);
    const bh = Math.max(1, Number(b.h) || 2);
    if (tx >= bx && tx < bx + bw && ty >= by && ty < by + bh) {
      return { ok: false, reason: 'building', message: 'Tile has a building' };
    }
  }
  if (!hasAgricultureTech(state, factionId) && state?.history10k?.enabled) {
    return { ok: false, reason: 'tech_locked', techId: AGRICULTURE_TECH_ID, message: techLockMessage(AGRICULTURE_TECH_ID) };
  }
  return { ok: true, reason: '', message: 'Allowed farmland tile' };
}

/** Return nearby cleared tiles suitable for farming around (cx, cy). */
export function allowedFarmTilesNear(state, cx, cy, maxRadius = 6, factionId = 1) {
  const map = state?.map;
  if (!map || !Array.isArray(map.tiles)) return [];
  const ox = Math.round(cx);
  const oy = Math.round(cy);
  const out = [];
  for (let dy = -maxRadius; dy <= maxRadius; dy++) {
    for (let dx = -maxRadius; dx <= maxRadius; dx++) {
      if (Math.hypot(dx, dy) > maxRadius + 0.25) continue;
      const tx = ox + dx;
      const ty = oy + dy;
      const chk = farmTileCheck(state, tx, ty, factionId);
      if (chk.ok) out.push({ x: tx, y: ty });
    }
  }
  return out;
}

/**
 * Next-age discovery gate label from `campaignAgeGate(faction)`.
 * Returns null for non-campaign games, final age, or old saves without `state.history10k.techLocks` after the Stone Age.
 */
export function ageGateStatus(state, faction) {
  if (!state?.history10k?.enabled || !faction) return null;
  const eraIdx = Math.max(0, Number(faction.eraIndex) || 0);
  if (eraIdx >= Math.min(CIV_ERAS.length - 1, lastEraIndex(state))) return null;
  if (eraIdx >= 1 && !state.history10k.techLocks) return null;
  const curEra = CIV_ERAS[eraIdx];
  const nextEra = CIV_ERAS[eraIdx + 1];
  if (!curEra || !nextEra) return null;
  const gate = campaignAgeGate(faction);
  if (!gate) return null;
  const text = gate.ok
    ? (nextEra.name + ' ready')
    : eraIdx === 0
      ? (nextEra.name + ': ' + gate.have + ' of ' + gate.required + ' (Bronze Metallurgy)')
      : (nextEra.name + ': ' + gate.have + ' of ' + gate.required + ' ' + curEra.name + ' discoveries');
  return {
    ok: !!gate.ok,
    have: gate.have,
    required: gate.required,
    currentEra: curEra.name,
    nextEra: nextEra.name,
    text,
  };
}
