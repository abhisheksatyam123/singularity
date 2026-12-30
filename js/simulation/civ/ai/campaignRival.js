/**
 * Campaign-rules AI & opt-in rival settlement spawning.
 *
 * Pure simulation module: zero DOM, zero renderer imports, strictly deterministic
 * (seeded RNG only, plain JSON aiState that survives save/reload).
 *
 * Plays by the player's rules:
 *  - No free resources, no hidden stat bonuses, no free instant buildings.
 *  - Researches via `campaignResearchStatus` + `startCivResearch` without skipping prereqs.
 *  - Builds only unlocked buildings, pays their cost, sends real villagers to build.
 *  - Respects storage caps via `getStorageRoom` / `getFactionStorageCapacity`.
 *  - Tames & breeds livestock strictly through `civLivestock.js` contract functions.
 *  - Trains villagers and army via `trainCivUnit`, crafts & equips via `civArmory`.
 *  - Ages follow the discoveries for everybody (civTick.js); only games without technology locks pay here.
 *  - Scouts / sights an enemy before attacking; respects a minimum defence time;
 *    defends home, retreats when losing, and regroups between waves.
 */

import { CIV_BUILDING_BY_ID, CIV_UNIT_BY_ID } from '../../../config/civ/civUnits.js';
import { CIV_ERAS, CIV_ERA_BY_ID } from '../../../config/civ/civRtsEras.js';
import {
  campaignTechs,
  campaignTechById,
  campaignResearchStatus,
  campaignAgeGate,
} from '../../../config/civ/campaignResearch.js';
import { getCompatibleGearForUnit } from '../../../config/civ/civWeapons.js';
import { CIV_GAME_MAX } from '../../../config/civ/wildlife.js';
import { LIVESTOCK, LIVESTOCK_KINDS, livestockNeed } from '../../../config/civ/livestock.js';
import { hashSeed, makeRng } from '../../core/rng.js';
import { markTileDirty } from '../../world/map.js';
import { constructionTotal } from '../../company/prices.js';
import { COSTS } from '../../../config/transport/costs.js';
import { campaignMatch } from '../../progression/campaignMatch.js';
import { campaignBuildCost } from '../progression/techGates.js';
import {
  initCivState,
  allocCivId,
  computeFactionPopStats,
  canAffordCost,
  spendCost,
  placeCivBuilding,
  spawnCivUnit,
  assignResidentToHut,
  trainCivUnit,
  issueUnitOrder,
  canGarrisonInBuilding,
  ungarrisonBuilding,
  startCivResearch,
  advanceCivEra,
} from '../units/civUnits.js';
import {
  AI_TACTIC_ACTIONS,
  AI_TACTIC_STATES,
  createAiTacticsState,
  stepAiTactics,
  selectAiAttackTarget,
  serializeAiTactics,
  deserializeAiTactics,
} from './aiTactics.js';
import { findCivUnitPath } from '../units/civPathfinder.js';
import { getFactionStorageCapacity, getStorageRoom } from '../economy/civStorage.js';
import { findNearestResource } from '../economy/civGathering.js';
import { countFactionFarms, establishFarmNear } from '../economy/civFarming.js';
import { findNearestMineralDeposit, getQuarryMinerals } from '../economy/civMining.js';
import { clearTreesInFootprint, findNearestTreeGrove, materializeTreeResource } from '../economy/civTrees.js';
import {
  ensureFactionArmory,
  isGearUnlockedForFaction,
  queueArmoryCraft,
  setArmoryTarget,
  unitCanEquipFromArmory,
  orderUnitsToEquip,
  findNearestArmoryBuilding,
} from '../economy/civArmory.js';
import {
  livestockCount,
  canTameAnimal,
  orderTameAnimal,
  breedLivestock,
} from '../economy/civLivestock.js';
import { initCivDiplomacy, areFactionsHostile } from './civDiplomacy.js';

const WATER_TERRAINS = new Set(['water', 'deep_water', 'river', 'ocean', 'sea']);

const STARTING_STOCKPILE = Object.freeze({
  wood: 120,
  food: 120,
  stone: 60,
  gold: 40,
  iron: 0,
  oil: 0,
  science: 0,
  compute: 0,
});

const RESOURCE_AMOUNTS = Object.freeze({
  wood: 250,
  food: 200,
  stone: 350,
  gold: 400,
  iron: 400,
  oil: 500,
});

// Tameable first: a save keeps at most CIV_GAME_MAX animals, so the list may not fill up.
const EVEN_SPECIES = Object.freeze(['horse', 'ox', 'dog', 'deer', 'sheep', 'bison', 'fawn']);
const WILD_GAME_RADIUS = 36;

const RIVAL_NAMES = Object.freeze([
  'Red River Clan',
  'Ochre Ridge Tribe',
  'Amber Steppe Folk',
  'Slate Valley Hold',
  'Ironwood Band',
  'Sunstone Kin',
]);

const RIVAL_COLORS = Object.freeze([
  '#dc2626',
  '#d97706',
  '#7c3aed',
  '#0891b2',
  '#65a30d',
  '#db2777',
]);

const PROGRESSION_BUILDINGS = Object.freeze([
  'quarry_camp', 'research_hall', 'bronze_smithy', 'archery_range', 'market',
  'pottery_kiln', 'granary_silo', 'irrigation_sluice', 'chariot_stable',
  'siege_workshop', 'monastery', 'watermill', 'blacksmith', 'castle',
  'gunsmith_armory', 'siege_tank_factory', 'military_airfield', 'drone_hangar', 'singularity_core_site',
]);

const LATE_UNIT_ORDER = Object.freeze([
  'hover_cavalry', 'battle_tank', 'mechanized_infantry', 'attack_helicopter', 'armored_car',
  'commando', 'flamethrower', 'anti_tank_squad', 'aa_gun',
  'mounted_rifleman', 'rifleman', 'machine_gunner', 'sniper', 'rail_sniper', 'field_cannon',
  'dragoon', 'musketeer', 'hand_cannoneer', 'grenadier', 'bombard_cannon',
  'paladin', 'knight', 'hussar', 'cavalry', 'champion', 'crossbowman', 'trebuchet', 'mangonel', 'battering_ram',
  'horse_archer', 'pikeman', 'skirmisher', 'camel_rider', 'camel_archer', 'war_elephant',
  'war_chariot', 'archer', 'spearman', 'clubman',
]);

const HOUSING_BUILDINGS = Object.freeze(['mud_hut', 'adobe_house', 'timber_house', 'manor_house', 'brick_apartment', 'arcology']);
const STORAGE_BUILDINGS_BY_RES = Object.freeze({
  food: ['granary', 'storage_pit', 'granary_silo', 'storage_depot'],
  wood: ['storage_pit', 'storage_depot'],
  stone: ['storage_pit', 'storage_depot'],
  gold: ['storage_depot'],
  iron: ['storage_depot'],
  oil: ['storage_depot'],
});
const MOUNTED_CAVALRY_TYPES = new Set([
  'war_chariot',
  'horse_archer',
  'cavalry',
  'knight',
  'dragoon',
  'mounted_rifleman',
  'hussar',
  'paladin',
  'camel_rider',
  'camel_archer',
  'war_elephant',
]);

/**
 * Single difficulty table for campaign AI (no free resources or stat bonuses).
 * Controls only decision cadence, scouting/attack patience, squad sizing, and tactics.
 * minFirstAttackTick is the defence time: a town that researches steadily has its Bronze Age at about
 * tick 37000, so Normal opens its raids there, Easy once the Iron Age is in reach, Hard in the Stone Age.
 * waveRestTicks: after a raid the survivors come home and the next one waits this long (twice as long against
 * a town of an older age), so a beaten defender has time to train again.
 */
export const CAMPAIGN_AI_DIFFICULTY = Object.freeze({
  easy: Object.freeze({
    decisionIntervalTicks: 40,
    minFirstAttackTick: 56000,
    waveRestTicks: 18000,
    scoutStartTick: 6000,
    scoutIntervalTicks: 1800,
    sightRadius: 12,
    minAttackSquadSize: 6,
    homeGuard: 2,
    retreatHpFraction: 0.4,
    retreatOutnumberedRatio: 1.3,
    defendHomeRadius: 14,
    regroupRadius: 5,
    targetVillagersBase: 7,
    targetVillagersMax: 12,
    maxPendingBuildings: 1,
    maxMilitaryPerEra: 6,
    tameSearchRadius: 28,
  }),
  normal: Object.freeze({
    decisionIntervalTicks: 24,
    minFirstAttackTick: 36000,
    waveRestTicks: 12000,
    scoutStartTick: 4000,
    scoutIntervalTicks: 1200,
    sightRadius: 14,
    minAttackSquadSize: 4,
    homeGuard: 4,
    retreatHpFraction: 0.3,
    retreatOutnumberedRatio: 1.6,
    defendHomeRadius: 15,
    regroupRadius: 5,
    targetVillagersBase: 10,
    targetVillagersMax: 18,
    maxPendingBuildings: 2,
    maxMilitaryPerEra: 10,
    tameSearchRadius: 36,
  }),
  hard: Object.freeze({
    decisionIntervalTicks: 16,
    minFirstAttackTick: 22000,
    waveRestTicks: 7000,
    scoutStartTick: 2400,
    scoutIntervalTicks: 800,
    sightRadius: 15,
    minAttackSquadSize: 6,
    homeGuard: 3,
    retreatHpFraction: 0.25,
    retreatOutnumberedRatio: 1.9,
    defendHomeRadius: 16,
    regroupRadius: 4,
    targetVillagersBase: 12,
    targetVillagersMax: 22,
    maxPendingBuildings: 2,
    maxMilitaryPerEra: 14,
    tameSearchRadius: 42,
  }),
});

/**
 * Three deterministic campaign AI strategies.
 * All strategies strictly follow tech prerequisites and can advance through later ages.
 */
export const CAMPAIGN_AI_STRATEGIES = Object.freeze({
  farmer: Object.freeze({
    id: 'farmer',
    label: 'Farmer',
    techOrder: Object.freeze([
      'flint_tools',
      'woven_baskets',
      'domestication_and_plow',
      'fire_hearths',
      'pottery_kilns',
      'stone_axes',
      'tribal_spears',
      'horse_taming',
      'wheel_and_chariotry',
      'bronze_metallurgy',
      'irrigation_canals',
      'writing_recordkeeping',
      'law_codes',
      'masonry_walls',
      'archery_fletching',
      'sailing_shipwrighting',
    ]),
    earlyBuildings: Object.freeze(['storage_pit', 'granary', 'lumber_camp', 'animal_pen', 'armory_workshop', 'barracks', 'chariot_stable']),
    unitOrder: Object.freeze(['war_chariot', 'horse_archer', 'knight', 'spearman', 'archer', 'clubman', 'pikeman']),
    targetFarms: 5,
    villagerBonus: 2,
    militaryBonus: 0,
    preferredLivestock: Object.freeze(['ox', 'dog', 'horse']),
    livestockTargets: Object.freeze({ dog: 1, ox: 3, horse: 2 }),
    gatherWeights: Object.freeze({ food: 1.25, wood: 1.0, stone: 0.85, gold: 0.7, iron: 0.6 }),
  }),
  herder: Object.freeze({
    id: 'herder',
    label: 'Herder',
    techOrder: Object.freeze([
      'fire_hearths',
      'flint_tools',
      'woven_baskets',
      'domestication_and_plow',
      'horse_taming',
      'stone_axes',
      'tribal_spears',
      'pottery_kilns',
      'wheel_and_chariotry',
      'bronze_metallurgy',
      'archery_fletching',
      'masonry_walls',
      'irrigation_canals',
      'writing_recordkeeping',
      'sailing_shipwrighting',
    ]),
    earlyBuildings: Object.freeze(['storage_pit', 'lumber_camp', 'granary', 'animal_pen', 'armory_workshop', 'barracks', 'chariot_stable']),
    unitOrder: Object.freeze(['war_chariot', 'horse_archer', 'cavalry', 'knight', 'archer', 'spearman', 'clubman']),
    targetFarms: 3,
    villagerBonus: 0,
    militaryBonus: 1,
    preferredLivestock: Object.freeze(['dog', 'horse', 'ox']),
    livestockTargets: Object.freeze({ dog: 2, ox: 1, horse: 4 }),
    gatherWeights: Object.freeze({ food: 1.15, wood: 1.05, stone: 0.8, gold: 0.85, iron: 0.7 }),
  }),
  forager_warrior: Object.freeze({
    id: 'forager_warrior',
    label: 'Forager-Warrior',
    techOrder: Object.freeze([
      'flint_tools',
      'tribal_spears',
      'fire_hearths',
      'woven_baskets',
      'stone_axes',
      'domestication_and_plow',
      'horse_taming',
      'pottery_kilns',
      'wheel_and_chariotry',
      'bronze_metallurgy',
      'archery_fletching',
      'masonry_walls',
      'sailing_shipwrighting',
      'irrigation_canals',
      'writing_recordkeeping',
    ]),
    earlyBuildings: Object.freeze(['barracks', 'armory_workshop', 'storage_pit', 'lumber_camp', 'granary', 'animal_pen', 'chariot_stable']),
    unitOrder: Object.freeze(['war_chariot', 'spearman', 'clubman', 'archer', 'pikeman', 'skirmisher', 'champion', 'knight']),
    targetFarms: 2,
    villagerBonus: -1,
    militaryBonus: 2,
    preferredLivestock: Object.freeze(['dog', 'ox', 'horse']),
    livestockTargets: Object.freeze({ dog: 2, ox: 1, horse: 2 }),
    gatherWeights: Object.freeze({ food: 1.1, wood: 1.15, stone: 0.9, gold: 0.75, iron: 0.8 }),
  }),
});

const STRATEGY_IDS = Object.freeze(Object.keys(CAMPAIGN_AI_STRATEGIES));

function getDifficulty(name) {
  return CAMPAIGN_AI_DIFFICULTY[name] || CAMPAIGN_AI_DIFFICULTY.normal;
}

function getStrategy(strategyId) {
  return CAMPAIGN_AI_STRATEGIES[strategyId] || CAMPAIGN_AI_STRATEGIES.farmer;
}

function pickStrategyFromSeed(seed, slotIndex = 0) {
  const rng = makeRng(hashSeed(String(seed ?? 0) + ':rival_strat:' + slotIndex));
  return rng.pick(STRATEGY_IDS);
}

function isLandTile(map, x, y) {
  if (!map) return true;
  const w = map.width;
  const h = map.height;
  if (x < 0 || y < 0 || x >= w || y >= h) return false;
  const tile = map.tiles ? map.tiles[y * w + x] : null;
  if (!tile) return false;
  if (WATER_TERRAINS.has(tile.terrain)) return false;
  if (tile.water || tile.isWater) return false;
  return true;
}

function isFlatLandArea(map, cx, cy, radius = 2) {
  if (!map || !map.tiles) return true;
  const w = map.width;
  const h = map.height;
  if (cx - radius < 2 || cy - radius < 2 || cx + radius >= w - 2 || cy + radius >= h - 2) return false;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (!isLandTile(map, cx + dx, cy + dy)) return false;
    }
  }
  return true;
}

function isAreaClearOfBuildings(state, x, y, w, h, pad = 1) {
  const list = state.civBuildings || [];
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (!b || (Number(b.hp) || 0) <= 0) continue;
    const bx = Math.floor(Number(b.x) || 0);
    const by = Math.floor(Number(b.y) || 0);
    const bw = Math.max(1, Number(b.w) || 2);
    const bh = Math.max(1, Number(b.h) || 2);
    if (
      x < bx + bw + pad &&
      x + w + pad > bx &&
      y < by + bh + pad &&
      y + h + pad > by
    ) {
      return false;
    }
  }
  return true;
}

function isAreaClearOfResources(state, x, y, w, h) {
  const list = state.civResources || [];
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (!r || (Number(r.amount) || 0) <= 0) continue;
    if (r.x >= x - 0.5 && r.x <= x + w + 0.5 && r.y >= y - 0.5 && r.y <= y + h + 0.5) {
      return false;
    }
  }
  return true;
}

function findNearbyLandTile(map, targetX, targetY, searchRadius = 5) {
  const w = map?.width || 96;
  const h = map?.height || 96;
  const tx = Math.max(2, Math.min(w - 3, Math.round(targetX)));
  const ty = Math.max(2, Math.min(h - 3, Math.round(targetY)));
  if (isLandTile(map, tx, ty)) return { x: tx, y: ty };
  for (let r = 1; r <= searchRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const nx = tx + dx;
        const ny = ty + dy;
        if (isLandTile(map, nx, ny)) return { x: nx, y: ny };
      }
    }
  }
  return { x: tx, y: ty };
}

function spawnLocalResourceNode(state, type, x, y, amount) {
  if (!Array.isArray(state.civResources)) state.civResources = [];
  const node = {
    id: allocCivId(state),
    type,
    x,
    y,
    amount,
    maxAmount: amount,
  };
  state.civResources.push(node);
  return node;
}

function spawnLocalWoodNode(state, x, y) {
  const tx = Math.max(0, Math.min((state.map?.width || 96) - 1, Math.floor(x)));
  const ty = Math.max(0, Math.min((state.map?.height || 96) - 1, Math.floor(y)));
  const tile = state.map?.tiles?.[ty * state.map.width + tx];
  if (tile && !WATER_TERRAINS.has(tile.terrain)) {
    tile.terrain = 'forest';
    tile.trees = Math.max(4, Number(tile.trees) || 4);
    const mat = materializeTreeResource(state, tx, ty);
    if (mat) return mat;
  }
  return spawnLocalResourceNode(state, 'wood', tx + 0.5, ty + 0.5, RESOURCE_AMOUNTS.wood);
}

function hasDryNeighbors(map, x, y) {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!isLandTile(map, x + dx, y + dy)) return false;
    }
  }
  return true;
}

function findDryResourceTile(map, tx, ty, maxR = 6) {
  const first = findNearbyLandTile(map, tx, ty, maxR);
  if (hasDryNeighbors(map, first.x, first.y)) return first;
  for (let r = 1; r <= maxR; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const nx = first.x + dx;
        const ny = first.y + dy;
        if (isLandTile(map, nx, ny) && hasDryNeighbors(map, nx, ny)) return { x: nx, y: ny };
      }
    }
  }
  return first;
}

function spawnLocalResourceRing(state, type, cx, cy, count, minR, maxR, angleOffset, avoidRect) {
  const nodes = [];
  const amount = RESOURCE_AMOUNTS[type] || 250;
  for (let i = 0; i < count; i++) {
    const angle = angleOffset + (i / count) * Math.PI * 2;
    const dist = minR + ((i % 2) * 0.45 + 0.2) * (maxR - minR);
    let tx = Math.round(cx + Math.cos(angle) * dist);
    let ty = Math.round(cy + Math.sin(angle) * dist);
    if (avoidRect && tx >= avoidRect.x0 && tx <= avoidRect.x1 && ty >= avoidRect.y0 && ty <= avoidRect.y1) {
      tx = Math.round(cx + Math.cos(angle) * (maxR + 2));
      ty = Math.round(cy + Math.sin(angle) * (maxR + 2));
    }
    const spot = findDryResourceTile(state.map, tx, ty, 6);
    if (!isAreaClearOfBuildings(state, spot.x, spot.y, 1, 1, 0)) continue;
    const node = type === 'wood'
      ? spawnLocalWoodNode(state, spot.x, spot.y)
      : spawnLocalResourceNode(state, type, spot.x + 0.5, spot.y + 0.5, amount);
    if (node) nodes.push(node);
  }
  return nodes;
}

function findRivalAnchor(state, options = {}) {
  const map = state.map;
  const w = Number.isInteger(map?.width) ? map.width : 96;
  const h = Number.isInteger(map?.height) ? map.height : 96;
  const player = (state.civFactions || []).find((f) => f && f.isPlayer) || state.civFactions?.[0];
  const px = Number.isFinite(player?.capitalX) ? player.capitalX : Math.floor(w / 2);
  const py = Number.isFinite(player?.capitalY) ? player.capitalY : Math.floor(h / 2);

  const minDist = Number.isFinite(options.minDist) ? options.minDist : Math.max(18, Math.min(28, Math.floor(Math.min(w, h) * 0.24)));
  const maxDist = Number.isFinite(options.maxDist) ? options.maxDist : Math.max(minDist + 8, Math.min(46, Math.floor(Math.min(w, h) * 0.42)));
  const minRivalGap = Number.isFinite(options.minRivalGap) ? options.minRivalGap : Math.max(16, Math.floor(minDist * 0.85));

  const existingAnchors = (state.civFactions || [])
    .filter((f) => f && Number.isFinite(f.capitalX) && Number.isFinite(f.capitalY))
    .map((f) => ({ x: f.capitalX, y: f.capitalY }));

  const seed = hashSeed(String(state.seed ?? 0) + ':rival_anchor:' + existingAnchors.length + ':' + (options.seedOffset ?? 0));
  const rng = makeRng(seed);
  const baseAngle = rng.next() * Math.PI * 2;

  const tryRings = [
    { lo: minDist, hi: maxDist, gap: minRivalGap, checkPath: true },
    { lo: Math.max(14, minDist - 6), hi: maxDist + 6, gap: Math.max(12, minRivalGap - 4), checkPath: true },
    { lo: Math.max(12, minDist - 8), hi: Math.floor(Math.min(w, h) * 0.46), gap: 10, checkPath: false },
  ];

  for (const ring of tryRings) {
    const candidates = [];
    for (let step = 0; step < 36; step++) {
      const angle = baseAngle + (step / 36) * Math.PI * 2;
      const dist = ring.lo + rng.next() * Math.max(1, ring.hi - ring.lo);
      const ax = Math.max(6, Math.min(w - 9, Math.round(px + Math.cos(angle) * dist)));
      const ay = Math.max(6, Math.min(h - 9, Math.round(py + Math.sin(angle) * dist)));
      if (!isFlatLandArea(map, ax, ay, 3)) continue;
      if (!isAreaClearOfBuildings(state, ax - 3, ay - 3, 9, 9, 1)) continue;
      const dPlayer = Math.hypot(ax - px, ay - py);
      if (dPlayer < ring.lo - 1) continue;
      let tooClose = false;
      for (const other of existingAnchors) {
        if (Math.hypot(ax - other.x, ay - other.y) < ring.gap) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      candidates.push({ x: ax, y: ay, dPlayer });
    }
    candidates.sort((a, b) => Math.abs(a.dPlayer - (ring.lo + ring.hi) * 0.5) - Math.abs(b.dPlayer - (ring.lo + ring.hi) * 0.5));
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      if (!ring.checkPath) return { x: c.x, y: c.y, reachable: false };
      const path = findCivUnitPath(state, px + 1.5, py + 1.5, c.x + 1.5, c.y + 1.5, { domain: 'land' });
      if (Array.isArray(path) && path.length > 0) {
        return { x: c.x, y: c.y, reachable: true };
      }
    }
  }
  return null;
}

function createInitialAiState(strategyId, difficultyId) {
  return {
    strategy: strategyId,
    difficulty: difficultyId,
    lastSightedTarget: null,
    enemySightedTick: null,
    lastScoutTick: -99999,
    scoutIndex: 0,
    firstAttackTick: null,
    lastWaveTick: null,
    retreatingUnitIds: [],
    waveState: 'build',
    lastTechAttemptTick: -99999,
    lastResearchId: null,
    lastTameAttemptTick: -99999,
    lastFarmAttemptTick: -99999,
    unitProgress: {},
    tactics: serializeAiTactics(createAiTacticsState()),
  };
}

function ensureAiState(state, faction, options = {}) {
  if (!faction.aiState || typeof faction.aiState !== 'object') {
    const slot = faction.isPlayer ? 7 : Math.max(0, (faction.id || 1) - 2);
    const strat = options.strategy || faction.aiStrategy || pickStrategyFromSeed(state?.seed, slot);
    const diff = options.difficulty || 'normal';
    faction.aiStrategy = strat;
    faction.aiState = createInitialAiState(strat, diff);
  }
  if (options.strategy && CAMPAIGN_AI_STRATEGIES[options.strategy]) {
    faction.aiState.strategy = options.strategy;
    faction.aiStrategy = options.strategy;
  }
  if (options.difficulty && CAMPAIGN_AI_DIFFICULTY[options.difficulty]) {
    faction.aiState.difficulty = options.difficulty;
  }
  if (!Array.isArray(faction.aiState.retreatingUnitIds)) {
    faction.aiState.retreatingUnitIds = [];
  }
  if (!faction.aiState.unitProgress || typeof faction.aiState.unitProgress !== 'object') {
    faction.aiState.unitProgress = {};
  }
  if (!faction.aiState.tactics || typeof faction.aiState.tactics !== 'object') {
    faction.aiState.tactics = serializeAiTactics(createAiTacticsState());
  } else {
    faction.aiState.tactics = serializeAiTactics(deserializeAiTactics(faction.aiState.tactics));
  }
  return faction.aiState;
}

/**
 * The herds were seeded around the player's settlement only. A rival gets the same huntable and tameable
 * animals around its own: what it lacks within reach is copied over, mirrored, with full health.
 */
function evenWildGame(state, anchor) {
  const player = (state.civFactions || []).find((f) => f?.isPlayer);
  if (!player || !Array.isArray(state.civGame)) return;
  const near = (a, x, y) => Math.hypot(a.x - x, a.y - y) <= WILD_GAME_RADIUS;
  const alive = state.civGame.filter((a) => a && a.hp > 0 && a.state !== 'dead' && a.ownerFactionId == null);
  for (const species of EVEN_SPECIES) {
    const model = alive.filter((a) => a.species === species && near(a, player.capitalX, player.capitalY));
    let have = alive.filter((a) => a.species === species && near(a, anchor.x, anchor.y)).length;
    for (let i = 0; i < model.length && have < model.length && state.civGame.length < CIV_GAME_MAX; i++, have++) {
      const src = model[i];
      const spot = findNearbyLandTile(state.map, anchor.x - (src.x - player.capitalX), anchor.y - (src.y - player.capitalY), 8);
      const x = spot.x + 0.5;
      const y = spot.y + 0.5;
      state.civGame.push({ ...src, id: allocCivId(state), x, y, homeX: x, homeY: y, targetX: x, targetY: y, herdId: (src.herdId || 0) + 300 });
    }
  }
}

/**
 * Opt-in deterministic rival settlement spawner for campaign matches.
 * Does NOT alter default campaign startup (caller invokes explicitly).
 *
 * @param {object} state
 * @param {object} [options={}]
 * @returns {{ ok: boolean, reason?: string, faction?: object, civicCenter?: object, huts?: object[], villagers?: object[], strategy?: string, reachable?: boolean }}
 */
export function spawnCampaignRival(state, options = {}) {
  if (!state || typeof state !== 'object') return { ok: false, reason: 'invalid_state' };
  initCivState(state);

  const anchor = findRivalAnchor(state, options);
  if (!anchor) return { ok: false, reason: 'no_reachable_land' };

  const existingIds = new Set((state.civFactions || []).map((f) => f?.id).filter((id) => id != null));
  let factionId = 2;
  while (existingIds.has(factionId)) factionId++;

  const slotIndex = Math.max(0, factionId - 2);
  const strategyId = options.strategy && CAMPAIGN_AI_STRATEGIES[options.strategy]
    ? options.strategy
    : pickStrategyFromSeed(state.seed, slotIndex);
  const difficultyId = options.difficulty && CAMPAIGN_AI_DIFFICULTY[options.difficulty]
    ? options.difficulty
    : 'normal';

  const startEra = CIV_ERAS[0] || { id: 'stone_age', index: 0 };
  const faction = {
    id: factionId,
    name: options.name || RIVAL_NAMES[slotIndex % RIVAL_NAMES.length],
    color: options.color || RIVAL_COLORS[slotIndex % RIVAL_COLORS.length],
    isPlayer: false,
    eraIndex: startEra.index ?? 0,
    eraId: startEra.id ?? 'stone_age',
    stockpile: { ...STARTING_STOCKPILE },
    unlockedTechs: [],
    activeResearch: null,
    popCap: 0,
    capitalX: anchor.x,
    capitalY: anchor.y,
    aiCampaign: true,
    aiStrategy: strategyId,
    aiState: createInitialAiState(strategyId, difficultyId),
  };
  state.civFactions.push(faction);
  // Same bankroll as the player: the player's gold is the company treasury (one wallet, campaignEconomy.js).
  // Only campaign games, which all carry technology locks when they are new.
  const player = state.civFactions.find((f) => f?.isPlayer);
  if (player?.stockpile && campaignMatch(state)) {
    const wallet = Object.getOwnPropertyDescriptor(player.stockpile, 'gold')?.get;
    const treasury = (Number(player.stockpile.gold) || 0) + (wallet ? 0 : Number(state.company?.money) || 0);
    faction.stockpile.gold = Math.max(faction.stockpile.gold, treasury);
    faction.bankrollGold = faction.stockpile.gold; // never counts as earned (civVictory.js)
  }

  const ccDef = CIV_BUILDING_BY_ID.civic_center;
  const ccW = ccDef?.footprint?.w || 3;
  const ccH = ccDef?.footprint?.h || 3;
  const civicCenter = placeCivBuilding(state, {
    factionId,
    typeId: 'civic_center',
    x: anchor.x,
    y: anchor.y,
    completed: true,
  });
  civicCenter.w = ccW;
  civicCenter.h = ccH;
  clearTreesInFootprint(state, anchor.x - 3, anchor.y - 3, ccW + 6, ccH + 6);

  const hutSpot = findNearbyLandTile(state.map, anchor.x - 3, anchor.y + 2, 4);
  const hut = placeCivBuilding(state, {
    factionId,
    typeId: 'mud_hut',
    x: hutSpot.x,
    y: hutSpot.y,
    completed: true,
  });
  hut.maxResidents = Math.max(4, Number(hut.maxResidents) || 4);

  const villagers = [];
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2;
    const vx = anchor.x + 1.5 + Math.cos(angle) * 2.5;
    const vy = anchor.y + 1.5 + Math.sin(angle) * 2.5;
    const v = spawnCivUnit(state, {
      factionId,
      typeId: 'villager',
      x: vx,
      y: vy,
      homeBuildingId: hut.id,
    });
    if (v && hut && v.homeBuildingId !== hut.id) {
      assignResidentToHut(state, v, hut);
    }
    if (v) villagers.push(v);
  }

  evenWildGame(state, anchor);

  const cx = anchor.x + 1;
  const cy = anchor.y + 1;
  const courtyard = { x0: anchor.x - 3, y0: anchor.y - 3, x1: anchor.x + 5, y1: anchor.y + 5 };
  const woodNodes = spawnLocalResourceRing(state, 'wood', cx, cy, 8, 6, 11, 0.2, courtyard);
  const foodNodes = spawnLocalResourceRing(state, 'food', cx, cy, 4, 6, 10, 0.7, courtyard);
  spawnLocalResourceRing(state, 'stone', cx, cy, 3, 7, 12, 1.1, courtyard);
  spawnLocalResourceRing(state, 'gold', cx, cy, 2, 10, 15, 0.5, courtyard);
  spawnLocalResourceRing(state, 'iron', cx, cy, 2, 14, 22, 1.8, courtyard);
  spawnLocalResourceRing(state, 'oil', cx, cy, 2, 14, 22, 3.3, courtyard);

  for (let i = 0; i < 2; i++) {
    if (villagers[i] && woodNodes[i]) {
      villagers[i].targetResourceId = woodNodes[i].id;
      villagers[i].action = 'walk';
    }
  }
  for (let i = 0; i < 2; i++) {
    const v = villagers[2 + i];
    if (v && foodNodes[i]) {
      v.targetResourceId = foodNodes[i].id;
      v.action = 'walk';
    }
  }

  initCivDiplomacy(state);
  computeFactionPopStats(state, factionId);
  state.civTerritoryDirty = true;

  return {
    ok: true,
    faction,
    civicCenter,
    huts: [hut],
    villagers,
    strategy: strategyId,
    reachable: anchor.reachable,
  };
}

function eraIndexOfTech(tech) {
  if (!tech) return 0;
  if (typeof tech.eraIndex === 'number') return tech.eraIndex;
  const era = CIV_ERA_BY_ID[tech.eraId];
  return era ? era.index : 0;
}

function isBuildingUnlocked(def, faction) {
  if (!def) return false;
  const eraIndex = Number(faction.eraIndex) || 0;
  const reqEra = typeof def.eraIndex === 'number'
    ? def.eraIndex
    : (def.eraId ? (CIV_ERA_BY_ID[def.eraId]?.index ?? 0) : 0);
  if (eraIndex < reqEra) return false;
  const reqTech = def.techReq ?? def.requiresTech ?? def.requiredTech ?? def.tech ?? null;
  if (reqTech && !(faction.unlockedTechs || []).includes(reqTech)) return false;
  return true;
}

function isUnitUnlocked(def, faction) {
  if (!def || def.battleLabOnly) return false;
  const eraIndex = Number(faction.eraIndex) || 0;
  const reqEra = def.eraIndex ?? (def.eraId ? (CIV_ERA_BY_ID[def.eraId]?.index ?? 0) : 0);
  if (eraIndex < reqEra) return false;
  const reqTech = def.techReq ?? def.requiresTech ?? def.requiredTech ?? def.tech ?? null;
  if (reqTech && !(faction.unlockedTechs || []).includes(reqTech)) return false;
  return true;
}

function hasUnitLivestock(faction, typeId) {
  const need = livestockNeed(typeId);
  if (!need) return true;
  for (const [kind, required] of Object.entries(need)) {
    if (livestockCount(faction, kind) < required) return false;
  }
  return true;
}

function resolvePrereqTech(techId, knownSet, eraIndex, visited = new Set()) {
  if (!techId || visited.has(techId) || knownSet.has(techId)) return null;
  visited.add(techId);
  const tech = campaignTechById.get(techId);
  if (!tech) return null;
  if (eraIndexOfTech(tech) > eraIndex) return null;
  for (const prereqId of tech.prereqs || []) {
    if (!knownSet.has(prereqId)) {
      const sub = resolvePrereqTech(prereqId, knownSet, eraIndex, visited);
      if (sub) return sub;
    }
  }
  return tech;
}

/**
 * Pick the next campaign technology for `faction` according to `strategy`,
 * strictly respecting all prerequisites and current era.
 */
export function pickNextCampaignTech(state, faction, strategyInput = null) {
  const strat = typeof strategyInput === 'string'
    ? getStrategy(strategyInput)
    : (strategyInput || getStrategy(faction?.aiStrategy || faction?.aiState?.strategy));
  const eraIndex = Number(faction?.eraIndex) || 0;
  const knownSet = new Set(faction?.unlockedTechs || []);
  const isBlockedByRoads = (tech) => {
    if (!tech || !(Number(tech.roads) > 0)) return false;
    return campaignResearchStatus(state, faction, tech).missing?.some((m) => /road/i.test(m));
  };

  let roadFallback = null;
  for (const techId of strat.techOrder) {
    if (knownSet.has(techId)) continue;
    const tech = campaignTechById.get(techId);
    if (!tech || eraIndexOfTech(tech) > eraIndex) continue;
    const resolved = resolvePrereqTech(techId, knownSet, eraIndex);
    if (!resolved) continue;
    if (isBlockedByRoads(resolved)) { roadFallback ??= resolved; continue; }
    return resolved;
  }

  for (const tech of campaignTechs) {
    if (knownSet.has(tech.id)) continue;
    if (eraIndexOfTech(tech) > eraIndex) continue;
    const prereqsMet = (tech.prereqs || []).every((p) => knownSet.has(p));
    if (!prereqsMet) continue;
    if (isBlockedByRoads(tech)) { roadFallback ??= tech; continue; }
    return tech;
  }

  return roadFallback;
}

function isBusyWithTame(u) {
  return u.action === 'tame' || u.tameAnimalId != null;
}

function isMilitaryUnit(u) {
  if (!u || u.hp <= 0 || u.action === 'dead') return false;
  if (u.typeId === 'villager') return false;
  const def = CIV_UNIT_BY_ID[u.typeId];
  return Boolean(def && def.role !== 'civilian');
}

function unitStrength(u) {
  const def = CIV_UNIT_BY_ID[u.typeId];
  const atk = Number(def?.attack) || 5;
  const hp = Math.max(0, Number(u.hp) || 0);
  const maxHp = Math.max(1, Number(u.maxHp ?? def?.hp) || 50);
  const weaponBonus = u.equippedWeapon ? 3 : 0;
  return (atk + weaponBonus) * (0.4 + 0.6 * (hp / maxHp));
}

function findBuildSpotNear(state, cx, cy, w, h, maxRadius = 11) {
  const map = state.map;
  for (let r = 2; r <= maxRadius; r++) {
    const candidates = [];
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const x = Math.round(cx + dx);
        const y = Math.round(cy + dy);
        if (!isFlatLandArea(map, x + Math.floor(w / 2), y + Math.floor(h / 2), Math.max(1, Math.ceil(Math.max(w, h) / 2)))) {
          continue;
        }
        if (!isAreaClearOfBuildings(state, x, y, w, h, 1)) continue;
        if (!isAreaClearOfResources(state, x, y, w, h)) continue;
        candidates.push({ x, y, d2: dx * dx + dy * dy });
      }
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => a.d2 - b.d2);
      return candidates[0];
    }
  }
  return null;
}

function canReassignVillager(v) {
  return v.action !== 'enlist' && v.insideBuildingId == null && v.targetBuildingId == null && v.targetDeerId == null && !isBusyWithTame(v);
}

function tryPlaceAndAssignBuilding(state, faction, typeId, capX, capY, villagers, pendingCount, diff) {
  if (pendingCount >= diff.maxPendingBuildings) return null;
  const def = CIV_BUILDING_BY_ID[typeId];
  if (!def || !isBuildingUnlocked(def, faction)) return null;
  const bCost = campaignBuildCost(state, faction, def);
  if (!canAffordCost(faction.stockpile, bCost)) return null;

  const w = Math.max(1, Math.floor(Number(def.w ?? def.width ?? def.footprint?.w) || 2));
  const h = Math.max(1, Math.floor(Number(def.h ?? def.height ?? def.footprint?.h) || 2));
  const spot = findBuildSpotNear(state, capX, capY, w, h, 12);
  if (!spot) return null;

  if (!spendCost(faction.stockpile, bCost)) return null;
  clearTreesInFootprint(state, spot.x, spot.y, w, h);
  const b = placeCivBuilding(state, {
    factionId: faction.id,
    typeId,
    x: spot.x,
    y: spot.y,
    completed: false,
  });

  const free = villagers
    .filter(canReassignVillager)
    .sort((a, b2) => {
      const ia = a.action === 'idle' ? 0 : 1;
      const ib = b2.action === 'idle' ? 0 : 1;
      if (ia !== ib) return ia - ib;
      return Math.hypot(a.x - spot.x, a.y - spot.y) - Math.hypot(b2.x - spot.x, b2.y - spot.y);
    });
  if (free[0]) {
    issueUnitOrder(state, [free[0].id], { type: 'build', buildingId: b.id });
  }
  return b;
}


function tryPlaceBuildingAtTarget(state, faction, typeId, targetX, targetY, villagers, pendingCount, diff) {
  if (pendingCount >= diff.maxPendingBuildings) return null;
  const def = CIV_BUILDING_BY_ID[typeId];
  if (!def || !isBuildingUnlocked(def, faction)) return null;
  const bCost = campaignBuildCost(state, faction, def);
  if (!canAffordCost(faction.stockpile, bCost)) return null;

  const w = Math.max(1, Math.floor(Number(def.w ?? def.width ?? def.footprint?.w) || 2));
  const h = Math.max(1, Math.floor(Number(def.h ?? def.height ?? def.footprint?.h) || 2));
  const spot = findBuildSpotNear(state, targetX, targetY, w, h, 8);
  if (!spot) return null;

  if (!spendCost(faction.stockpile, bCost)) return null;
  clearTreesInFootprint(state, spot.x, spot.y, w, h);
  const b = placeCivBuilding(state, {
    factionId: faction.id,
    typeId,
    x: spot.x,
    y: spot.y,
    completed: false,
  });
  const free = villagers
    .filter(canReassignVillager)
    .sort((a, b2) => (a.action === 'idle' ? 0 : 1) - (b2.action === 'idle' ? 0 : 1) || Math.hypot(a.x - spot.x, a.y - spot.y) - Math.hypot(b2.x - spot.x, b2.y - spot.y));
  if (free[0]) issueUnitOrder(state, [free[0].id], { type: 'build', buildingId: b.id });
  return b;
}

function chooseHousingType(faction) {
  for (let i = HOUSING_BUILDINGS.length - 1; i >= 0; i--) {
    const id = HOUSING_BUILDINGS[i];
    if (isBuildingUnlocked(CIV_BUILDING_BY_ID[id], faction)) return id;
  }
  return 'mud_hut';
}

function chooseStorageBuilding(faction, resourceKey, completedCounts) {
  const candidates = STORAGE_BUILDINGS_BY_RES[resourceKey] || ['storage_pit'];
  for (const id of candidates) {
    const def = CIV_BUILDING_BY_ID[id];
    if (!def || !isBuildingUnlocked(def, faction)) continue;
    if (id === 'storage_depot' || (completedCounts.get(id) || 0) < 2) return id;
  }
  return candidates.find((id) => isBuildingUnlocked(CIV_BUILDING_BY_ID[id], faction)) || null;
}

function assignBuildersToIncomplete(state, faction, incompleteBuildings, villagers) {
  if (!incompleteBuildings.length) return;
  for (const b of incompleteBuildings) {
    let builders = 0;
    for (const v of villagers) {
      if (v.targetBuildingId === b.id && v.action !== 'dead') builders++;
    }
    if (builders >= 1) continue;
    const candidate = villagers
      .filter(canReassignVillager)
      .sort((a, b2) => {
        const ia = a.action === 'idle' ? 0 : 1;
        const ib = b2.action === 'idle' ? 0 : 1;
        if (ia !== ib) return ia - ib;
        return Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(b2.x - b.x, b2.y - b.y);
      })[0];
    if (candidate) {
      issueUnitOrder(state, [candidate.id], { type: 'build', buildingId: b.id });
    }
  }
}

function computeResourceNeeds(state, faction, nextTech, nextEra, strat) {
  const needs = {
    food: 120 * strat.gatherWeights.food,
    wood: 120 * strat.gatherWeights.wood,
    stone: 70 * strat.gatherWeights.stone,
    gold: ((faction.eraIndex || 0) >= 1 ? 120 : 30) * strat.gatherWeights.gold,
    iron: ((faction.eraIndex || 0) >= 1 ? 100 : 0) * strat.gatherWeights.iron,
    oil: ((faction.eraIndex || 0) >= 5 ? 120 : 0),
  };
  const addCost = (cost) => {
    if (!cost || typeof cost !== 'object') return;
    for (const [k, v] of Object.entries(cost)) {
      if (k in needs) needs[k] = Math.max(needs[k], Number(v) || 0);
    }
  };
  if (nextTech) addCost(nextTech.cost);
  if (nextEra) addCost(nextEra.advanceCost ?? nextEra.cost);
  // The last goal: store up what the Singularity Core Site costs.
  if ((faction.unlockedTechs || []).includes('singularity_core')
    && !(state.civBuildings || []).some((b) => b.factionId === faction.id && b.typeId === 'singularity_core_site')) {
    addCost(campaignBuildCost(state, faction, CIV_BUILDING_BY_ID.singularity_core_site));
  }
  if (nextTech?.buildings) {
    for (const bid of nextTech.buildings) {
      addCost(campaignBuildCost(state, faction, CIV_BUILDING_BY_ID[bid]));
    }
  }
  return needs;
}

function sendVillagerToResource(state, v, pick) {
  const node = findNearestResource(state, v.x, v.y, pick, 48, v.factionId);
  if (node) {
    issueUnitOrder(state, [v.id], { type: 'gather', resourceId: node.id, x: node.x, y: node.y });
    return true;
  }
  if (pick === 'wood') {
    const grove = findNearestTreeGrove(state, v.x, v.y, 48);
    if (grove) {
      issueUnitOrder(state, [v.id], { type: 'gather', treeTileX: grove.tx, treeTileY: grove.ty, x: grove.tx + 0.5, y: grove.ty + 0.5 });
      return true;
    }
  }
  return false;
}

function assignGatherers(state, faction, villagers, needs, room) {
  const stock = faction.stockpile || {};
  const ordered = Object.entries(needs)
    .filter(([k, target]) => target > 0 && (room[k] === undefined || room[k] > 0))
    .map(([k, target]) => ({
      key: k,
      target,
      have: Number(stock[k]) || 0,
      ratio: (Number(stock[k]) || 0) / Math.max(1, target),
    }))
    .sort((a, b) => a.ratio - b.ratio);

  if (!ordered.length) return;

  // 1. Assign idle villagers first.
  // A villager stopped by a full store but carrying nothing can do other work.
  const idle = villagers.filter((v) => canReassignVillager(v) && v.action === 'idle' && !(v.storageBlocked && v.carryAmt > 0));
  for (let i = 0; i < idle.length; i++) {
    const v = idle[i];
    let assigned = false;
    for (let j = 0; j < ordered.length; j++) {
      if (sendVillagerToResource(state, v, ordered[(i + j) % ordered.length].key)) {
        assigned = true;
        break;
      }
    }
    if (!assigned) {
      const anyNode = findNearestResource(state, v.x, v.y, null, 48, v.factionId);
      if (anyNode && (room[anyNode.type] === undefined || room[anyNode.type] > 0)) {
        issueUnitOrder(state, [v.id], { type: 'gather', resourceId: anyNode.id, x: anyNode.x, y: anyNode.y });
      }
    }
  }

  // 2. Rebalance up to 3 surplus gatherers when needed resources are starved (< 65% of need).
  //    Crucial because wood chopping is 8x slower than food foraging/farming.
  const starvedList = ordered.filter((o) => o.ratio < 0.65);
  if (starvedList.length > 0) {
    const resMap = new Map();
    for (const r of state.civResources || []) {
      if (r) resMap.set(r.id, r.type);
    }
    const surplusKeys = new Set(
      Object.entries(needs)
        .filter(([k, target]) => target > 0 && ((Number(stock[k]) || 0) / Math.max(1, target) > 1.15 || (room[k] !== undefined && room[k] <= 0)))
        .map(([k]) => k),
    );
    if (surplusKeys.size > 0) {
      const donors = villagers.filter((v) => {
        if (!canReassignVillager(v) || v.action === 'idle' || v.storageBlocked) return false;
        const rtype = v.targetResourceId != null ? resMap.get(v.targetResourceId) : null;
        return rtype && surplusKeys.has(rtype);
      });
      let moved = 0;
      for (let di = 0; di < donors.length && moved < 3; di++) {
        const dType = resMap.get(donors[di].targetResourceId);
        // Keep at least 1 donor on food if food isn't completely full.
        if (dType === 'food' && (room.food === undefined || room.food > 20) && donors.length - moved <= 1) continue;
        const target = starvedList[moved % starvedList.length];
        if (sendVillagerToResource(state, donors[di], target.key)) moved++;
      }
    }
  }
}

/**
 * Tame wild animals (dogs/oxen/horses) and breed at completed `animal_pen` buildings
 * strictly through the `civLivestock.js` contract functions.
 */
const HUNT_RANGE_FROM_HOME = 26;
const MAX_STORAGE_DEPOTS = 6;
const HUNT_PREY_SPECIES = new Set(['deer', 'bison', 'sheep']);

/**
 * A technology that asks for roads: the rival lays a straight road beside its town, on open ground, with the
 * same price per tile the player's road tool charges (treasury gold) plus one wood a tile.
 */
function layTownRoad(state, faction, capX, capY, length) {
  if (!state.history10k?.techLocks || !state.map?.tiles) return false;
  const gold = constructionTotal(state, length * COSTS.road);
  if ((Number(faction.stockpile.gold) || 0) < gold || (Number(faction.stockpile.wood) || 0) < length) return false;
  const open = (x, y) => {
    const t = x >= 1 && y >= 1 && x < state.map.width - 1 && y < state.map.height - 1 && state.map.tiles[y * state.map.width + x];
    return Boolean(t) && !WATER_TERRAINS.has(t.terrain) && !t.road && !t.rail && !t.farmland && !t.building
      && isAreaClearOfBuildings(state, x, y, 1, 1, 0) && !(state.civResources || []).some((r) => r && !r.isTreeGrove && r.amount > 0 && Math.floor(r.x) === x && Math.floor(r.y) === y);
  };
  for (let d = 3; d <= 14; d++) {
    for (const [sx, sy, dx, dy] of [[-4, d, 1, 0], [-4, -d, 1, 0], [d, -4, 0, 1], [-d, -4, 0, 1]]) {
      const run = [];
      for (let i = 0; i < length; i++) {
        const x = Math.round(capX) + sx + dx * i;
        const y = Math.round(capY) + sy + dy * i;
        if (!open(x, y)) break;
        run.push([x, y]);
      }
      if (run.length < length) continue;
      faction.stockpile.gold -= gold;
      faction.stockpile.wood -= length;
      run.forEach(([x, y], i) => {
        clearTreesInFootprint(state, x, y, 1, 1);
        const t = state.map.tiles[y * state.map.width + x];
        // Road tiles hold the directions they join: north 1, east 2, south 4, west 8.
        t.road = (i < length - 1 ? (dx ? 2 : 4) : 0) | (i > 0 ? (dx ? 8 : 1) : 0);
        if (faction.isPlayer) t.owner = 'company'; // only an AI-vs-AI match drives the player side
        else t.civRoadFaction = faction.id;
        markTileDirty(state.map, x, y);
      });
      return true;
    }
  }
  return false;
}

/** True when no other town is nearer to `a` than ours: workers do not wander into a neighbour's fields. */
function isOwnGround(state, faction, a, capX, capY) {
  const own = Math.hypot(a.x - capX, a.y - capY);
  return !(state.civBuildings || []).some((b) => b.typeId === 'civic_center' && b.factionId !== faction.id && b.hp > 0
    && Math.hypot(a.x - b.x, a.y - b.y) < own);
}

function manageFarmingAndHunting(state, faction, villagers, strat, capX, capY, aiState, nowTick) {
  const known = faction.unlockedTechs || [];
  const foodStock = Number(faction.stockpile?.food) || 0;

  // 1. Convert cleared land near home into lasting farmland once Agriculture & Oxen is unlocked.
  if (known.includes('domestication_and_plow') && nowTick - (aiState.lastFarmAttemptTick ?? -99999) >= 240) {
    const targetFarms = strat.targetFarms || 3;
    if (countFactionFarms(state, faction.id) < targetFarms) {
      establishFarmNear(state, faction.id, capX, capY, 10);
      aiState.lastFarmAttemptTick = nowTick;
    }
  }

  // 2. Count active hunters and check whether local berry/farm food nodes have food left.
  let activeHunters = 0;
  for (const v of villagers) {
    if (v.targetDeerId != null) activeHunters++;
  }
  const foodNode = findNearestResource(state, capX + 1, capY + 1, 'food', 22, faction.id);
  const woodStock = Number(faction.stockpile?.wood) || 0;
  const lowFood = foodStock < 150 || ((!foodNode || (Number(foodNode.amount) || 0) < 15) && foodStock < 220);
  const maxHunters = (foodStock < 90 || (lowFood && woodStock >= 50)) ? 2 : (lowFood ? 1 : 0);

  if (activeHunters >= maxHunters) return;
  const gameList = Array.isArray(state.civGame) ? state.civGame : [];
  if (!gameList.length) return;

  const freeHunters = villagers
    .filter((v) => canReassignVillager(v) && (v.action === 'idle' || (lowFood && !v.storageBlocked)))
    .sort((a, b) => (a.action === 'idle' ? 0 : 1) - (b.action === 'idle' ? 0 : 1));
  const usedAnimals = new Set();
  for (const v of villagers) if (v.targetDeerId != null) usedAnimals.add(v.targetDeerId);

  for (const v of freeHunters) {
    if (activeHunters >= maxHunters) break;
    // Prefer keeping at least 1 wood/stone gatherer if village is tiny.
    if (v.action !== 'idle' && villagers.length <= 3) break;
    let best = null;
    let bestD2 = Infinity;
    for (let i = 0; i < gameList.length; i++) {
      const a = gameList[i];
      if (!a || a.state === 'dead' || !(a.hp > 0) || a.ownerFactionId != null) continue;
      if (!HUNT_PREY_SPECIES.has(a.species) || usedAnimals.has(a.id)) continue;
      const d2 = (a.x - v.x) ** 2 + (a.y - v.y) ** 2;
      if (d2 > 42 * 42 || d2 >= bestD2) continue;
      // Not into a neighbour's fields: hunters stay around their own town.
      if (Math.hypot(a.x - capX, a.y - capY) > HUNT_RANGE_FROM_HOME || !isOwnGround(state, faction, a, capX, capY)) continue;
      bestD2 = d2;
      best = a;
    }
    if (best) {
      issueUnitOrder(state, [v.id], { type: 'hunt', deerId: best.id });
      usedAnimals.add(best.id);
      activeHunters++;
    }
  }
}

function manageLivestock(state, faction, buildings, villagers, strat, capX, capY, aiState, diff, nowTick) {
  const known = faction.unlockedTechs || [];
  const targets = strat.livestockTargets || { dog: 1, ox: 1, horse: 2 };

  // 1. Tame a wild animal if tech is unlocked, below target, and not already taming.
  const alreadyTaming = villagers.some(isBusyWithTame);
  if (!alreadyTaming && nowTick - (aiState.lastTameAttemptTick ?? -99999) >= 120) {
    const gameList = Array.isArray(state.civGame) ? state.civGame : [];
    const freeVillager = villagers
      .filter((v) => canReassignVillager(v) && (v.action === 'idle' || !v.storageBlocked))
      .sort((a, b) => (a.action === 'idle' ? 0 : 1) - (b.action === 'idle' ? 0 : 1))[0];
    if (freeVillager && gameList.length > 0 && villagers.length >= 4) {
      const tameOrder = [...(strat.preferredLivestock || LIVESTOCK_KINDS)];
      if (known.includes('horse_taming') && livestockCount(faction, 'horse') < 2) {
        const hi = tameOrder.indexOf('horse');
        if (hi > 0) { tameOrder.splice(hi, 1); tameOrder.unshift('horse'); }
      } else if (known.includes('domestication_and_plow') && livestockCount(faction, 'ox') < 1) {
        const oi = tameOrder.indexOf('ox');
        if (oi > 0) { tameOrder.splice(oi, 1); tameOrder.unshift('ox'); }
      }
      for (const kind of tameOrder) {
        const rad = kind === 'horse' ? Math.max(diff.tameSearchRadius, 72) : diff.tameSearchRadius;
        const rSq = rad * rad;
        const def = LIVESTOCK[kind];
        if (!def || !known.includes(def.tech)) continue;
        if (livestockCount(faction, kind) >= (targets[kind] ?? 1)) continue;

        let best = null;
        let bestD2 = Infinity;
        for (let i = 0; i < gameList.length; i++) {
          const a = gameList[i];
          if (!a || a.state === 'dead' || !(a.hp > 0)) continue;
          if (!def.wildSpecies.includes(a.species)) continue;
          const d2 = (a.x - capX) ** 2 + (a.y - capY) ** 2;
          if (d2 > rSq || d2 >= bestD2 || !isOwnGround(state, faction, a, capX, capY)) continue;
          const chk = canTameAnimal(state, faction.id, a.id);
          if (chk.ok) {
            bestD2 = d2;
            best = a;
          }
        }
        if (best) {
          const res = orderTameAnimal(state, faction.id, [freeVillager.id], best.id);
          aiState.lastTameAttemptTick = nowTick;
          if (res?.ok) break;
        }
      }
    }
  }

  // 2. Breed owned livestock at completed, idle `animal_pen` buildings when food allows.
  const foodHave = Number(faction.stockpile?.food) || 0;
  const queuedByKind = { dog: 0, ox: 0, horse: 0 };
  for (const b of buildings) {
    if (b.typeId === 'animal_pen' && Array.isArray(b.breedQueue)) {
      for (const q of b.breedQueue) if (q?.kind in queuedByKind) queuedByKind[q.kind]++;
    }
  }
  const pens = buildings.filter((b) => b.typeId === 'animal_pen' && b.completed && (!Array.isArray(b.breedQueue) || b.breedQueue.length === 0));
  for (const pen of pens) {
    for (const kind of strat.preferredLivestock || LIVESTOCK_KINDS) {
      const def = LIVESTOCK[kind];
      if (!def || !known.includes(def.tech)) continue;
      const owned = livestockCount(faction, kind);
      if (owned < 1 || owned + (queuedByKind[kind] || 0) >= (targets[kind] ?? 2)) continue;
      const costFood = Number(def.breedCost?.food) || 0;
      const reserve = kind === 'horse' && owned < 2 ? 25 : 80;
      if (foodHave - costFood < reserve) continue;
      const res = breedLivestock(state, pen.id, kind);
      if (res?.ok) { queuedByKind[kind] = (queuedByKind[kind] || 0) + 1; break; }
    }
  }
}

function manageArmory(state, faction, buildings, military, reserveCost = null, savingForEra = false) {
  const workshop = buildings.find((b) => b.typeId === 'armory_workshop' && b.completed);
  if (!workshop) return;
  const armory = ensureFactionArmory(faction);
  const queue = Array.isArray(workshop.craftQueue) ? workshop.craftQueue : [];

  const hasSpareFor = (inputs) => {
    if (!inputs || typeof inputs !== 'object') return true;
    const stock = faction.stockpile || {};
    for (const [k, v] of Object.entries(inputs)) {
      const need = (Number(v) || 0) + (Number(reserveCost?.[k]) || 0);
      if ((Number(stock[k]) || 0) < need) return false;
    }
    return true;
  };

  // Cap targets and queue size; respect reserveCost so armory never drains wood/stone/iron to 0.
  if (!savingForEra && queue.length < 4 && military.length > 0) {
    const wantPerUnit = Math.min(4, Math.max(1, military.length));
    for (const u of military) {
      if (queue.length >= 4) break;
      for (const kind of ['weapon', 'armor']) {
        const compat = getCompatibleGearForUnit(u.typeId, kind);
        const best = compat.find((g) => isGearUnlockedForFaction(g, faction));
        if (!best) continue;
        const inputs = best.craftRecipe?.inputs || {};
        if (!hasSpareFor(inputs)) continue;
        const currentTarget = Number(armory.targets?.[best.id]) || 0;
        if (currentTarget < wantPerUnit) {
          setArmoryTarget(state, faction.id, best.id, wantPerUnit);
        }
        const stockHave = Number(armory.stock?.[best.id]) || 0;
        // b.craftQueue stores itemId strings (civArmory.js:101), not objects.
        let queued = 0;
        for (let qi = 0; qi < queue.length; qi++) {
          const entry = queue[qi];
          if (entry === best.id || entry?.itemId === best.id) queued += entry?.count || 1;
        }
        const inProgress = workshop.craftJob?.itemId === best.id ? 1 : 0;
        if (stockHave + queued + inProgress < 1 && canAffordCost(faction.stockpile, inputs)) {
          queueArmoryCraft(state, workshop.id, best.id, 1);
          if (queue.length >= 4) break;
        }
      }
    }
  }

  const needEquip = military.filter(
    (u) =>
      u.action !== 'attack' &&
      !u.targetUnitId &&
      u.insideBuildingId == null &&
      unitCanEquipFromArmory(u, faction) &&
      findNearestArmoryBuilding(state, faction.id, u.x, u.y),
  );
  if (needEquip.length > 0) {
    orderUnitsToEquip(state, needEquip.slice(0, 3).map((u) => u.id));
  }
}

function updateEnemySighting(state, faction, aiState, ownUnits, diff, nowTick) {
  const r2 = diff.sightRadius * diff.sightRadius;
  let nearest = null;
  let bestD2 = Infinity;

  const hostileBuildings = (state.civBuildings || []).filter(
    (b) => b && (Number(b.hp) || 0) > 0 && b.factionId !== faction.id && areFactionsHostile(state, faction.id, b.factionId),
  );
  const hostileUnits = (state.civUnits || []).filter(
    (u) => u && u.action !== 'dead' && (Number(u.hp) || 0) > 0 && u.factionId !== faction.id && areFactionsHostile(state, faction.id, u.factionId),
  );

  // Sorted by x, only the hostiles within the nearest distance found so far need a look; ties go to the earlier unit.
  const byX = [];
  for (let j = 0; j < hostileUnits.length; j++) if (hostileUnits[j].x === hostileUnits[j].x) byX.push({ x: hostileUnits[j].x, y: hostileUnits[j].y, j });
  byX.sort((a, b) => a.x - b.x || a.j - b.j);

  for (let i = 0; i < ownUnits.length; i++) {
    const u = ownUnits[i];
    let lo = 0;
    for (let hi = byX.length; lo < hi;) {
      const mid = (lo + hi) >> 1;
      if (byX[mid].x < u.x) lo = mid + 1; else hi = mid;
    }
    let found = -1, foundD2 = bestD2;
    const look = (e) => {
      const dx2 = (e.x - u.x) ** 2;
      if (dx2 > r2 || dx2 > foundD2) return false;
      const d2 = dx2 + (e.y - u.y) ** 2;
      if (d2 <= r2 && (d2 < foundD2 || (d2 === foundD2 && found >= 0 && e.j < found))) { foundD2 = d2; found = e.j; }
      return true;
    };
    for (let k = lo; k < byX.length && look(byX[k]); k++);
    for (let k = lo - 1; k >= 0 && look(byX[k]); k--);
    if (found >= 0) {
      const e = hostileUnits[found];
      bestD2 = foundD2;
      nearest = { x: e.x, y: e.y, factionId: e.factionId, kind: 'unit', tick: nowTick };
    }
    for (let j = 0; j < hostileBuildings.length; j++) {
      const b = hostileBuildings[j];
      const bx = b.x + (b.w || 2) * 0.5;
      const by = b.y + (b.h || 2) * 0.5;
      const d2 = (bx - u.x) ** 2 + (by - u.y) ** 2;
      if (d2 <= r2 && d2 < bestD2) {
        bestD2 = d2;
        nearest = { x: bx, y: by, factionId: b.factionId, kind: 'building', tick: nowTick };
      }
    }
  }

  if (nearest) {
    if (!aiState.lastSightedTarget || nearest.kind === 'building' || aiState.lastSightedTarget.kind !== 'building') {
      aiState.lastSightedTarget = nearest;
    } else {
      aiState.lastSightedTarget.tick = nowTick;
    }
    if (aiState.enemySightedTick == null) aiState.enemySightedTick = nowTick;
  }
}

function runScouting(state, faction, aiState, capX, capY, military, villagers, diff, nowTick) {
  if (aiState.lastSightedTarget && aiState.lastSightedTarget.kind === 'building') return;
  if (nowTick < diff.scoutStartTick) return;
  if (nowTick - (aiState.lastScoutTick ?? -99999) < diff.scoutIntervalTicks) return;

  // Within the defence time a villager looks around: a soldier would start killing whoever it finds.
  const scout = nowTick >= diff.minFirstAttackTick
    ? military.find((u) => u.action === 'idle' && u.insideBuildingId == null)
    : villagers.find((v) => canReassignVillager(v) && v.action === 'idle')
      || (villagers.length >= 8 ? villagers.find((v) => canReassignVillager(v) && v.carryAmt === 0) : null);
  if (!scout) return;

  const mapW = state.map?.width || 96;
  const mapH = state.map?.height || 96;
  const angle = (aiState.scoutIndex * 2.39996) % (Math.PI * 2);
  const dist = 22 + (aiState.scoutIndex % 3) * 10;
  const tx = Math.max(4, Math.min(mapW - 5, Math.round(capX + Math.cos(angle) * dist)));
  const ty = Math.max(4, Math.min(mapH - 5, Math.round(capY + Math.sin(angle) * dist)));
  const spot = findNearbyLandTile(state.map, tx, ty, 6);
  issueUnitOrder(state, [scout.id], { type: 'move', x: spot.x + 0.5, y: spot.y + 0.5 });
  aiState.scoutIndex = (aiState.scoutIndex || 0) + 1;
  aiState.lastScoutTick = nowTick;
}

/** Share of a wave's peak size at which the survivors turn back. */
const CAMPAIGN_WAVE_RETREAT_RATIO = 0.45;

function hasHostileNear(state, faction, hostileUnits, x, y) {
  if (x == null || y == null) return false;
  if (hostileUnits.some((u) => Math.hypot(u.x - x, u.y - y) <= 8)) return true;
  return (state.civBuildings || []).some((b) => b && (Number(b.hp) || 0) > 0 && b.factionId !== faction.id
    && areFactionsHostile(state, faction.id, b.factionId)
    && Math.hypot(b.x + (b.w || 2) * 0.5 - x, b.y + (b.h || 2) * 0.5 - y) <= 4);
}

function findFactionCivicCenter(state, factionId) {
  const list = state.civBuildings || [];
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (b && b.factionId === factionId && b.typeId === 'civic_center' && (Number(b.hp) || 0) > 0) {
      return b;
    }
  }
  return null;
}

function selectCampaignAttackTarget(state, faction, aiState, capX, capY, ownUnits, diff) {
  const sighted = aiState.lastSightedTarget;
  if (!sighted) return null;
  const candidates = [];
  const buildings = state.civBuildings || [];
  const sightR2 = diff.sightRadius * diff.sightRadius;
  const nearSightedR2 = 18 * 18;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (
      !b ||
      (Number(b.hp) || 0) <= 0 ||
      b.factionId === faction.id ||
      !areFactionsHostile(state, faction.id, b.factionId)
    ) {
      continue;
    }
    const bDef = CIV_BUILDING_BY_ID[b.typeId];
    const bw = Number(b.w) || Number(bDef?.footprint?.w) || 2;
    const bh = Number(b.h) || Number(bDef?.footprint?.h) || 2;
    const bx = (Number(b.x) || 0) + bw * 0.5;
    const by = (Number(b.y) || 0) + bh * 0.5;
    let known = (bx - sighted.x) ** 2 + (by - sighted.y) ** 2 <= nearSightedR2;
    if (!known) {
      for (let j = 0; j < ownUnits.length; j++) {
        const u = ownUnits[j];
        if ((bx - u.x) ** 2 + (by - u.y) ** 2 <= sightR2) { known = true; break; }
      }
    }
    if (!known) continue;
    const atk = Number(b.attack ?? bDef?.attack) || 0;
    candidates.push({
      id: b.id,
      x: bx,
      y: by,
      type: b.typeId,
      category: bDef?.category || '',
      hp: Number(b.hp) || 0,
      maxHp: Number(b.maxHp ?? bDef?.hp) || 100,
      defense: atk * 0.5,
      strength: atk,
      fortified: bDef?.category === 'defense' || b.fortified === true,
    });
  }
  const picked = selectAiAttackTarget(candidates, capX, capY);
  return picked || { x: sighted.x, y: sighted.y };
}

function runCombatTactics(state, faction, aiState, capX, capY, military, diff, nowTick) {
  const homeRadiusSq = diff.defendHomeRadius * diff.defendHomeRadius;
  const rawRegX = capX + 1.5 + (aiState.lastSightedTarget ? Math.sign(aiState.lastSightedTarget.x - capX) * 4 : 4);
  const rawRegY = capY + 1.5 + (aiState.lastSightedTarget ? Math.sign(aiState.lastSightedTarget.y - capY) * 4 : 0);
  const regSpot = findDryResourceTile(state.map, rawRegX, rawRegY, 5);
  const regroupX = regSpot.x + 0.5;
  const regroupY = regSpot.y + 0.5;

  let threat = null;
  let bestThreatD2 = Infinity;
  let homeEnemyPow = 0;
  let homeEnemyCount = 0;
  const hostileUnits = (state.civUnits || []).filter(
    (u) => u && u.action !== 'dead' && (Number(u.hp) || 0) > 0 && u.factionId !== faction.id && areFactionsHostile(state, faction.id, u.factionId),
  );
  for (const e of hostileUnits) {
    const d2 = (e.x - capX) ** 2 + (e.y - capY) ** 2;
    if (d2 <= homeRadiusSq) {
      homeEnemyCount++;
      homeEnemyPow += unitStrength(e);
      if (d2 < bestThreatD2) {
        bestThreatD2 = d2;
        threat = e;
      }
    }
  }

  const alertX = threat ? threat.x : null;
  const alertY = threat ? threat.y : null;
  // Only saved state may drive this (`_civAttackAlerts` is non-enumerable and lost on reload).
  const underAttack = Boolean(threat);

  const civicCenter = findFactionCivicCenter(state, faction.id);
  const minArmy = Math.max(1, (diff.minAttackSquadSize || 4) + (diff.homeGuard || 0));
  const avgOwnStrength = military.length > 0
    ? Math.max(1, military.reduce((s, u) => s + unitStrength(u), 0) / military.length)
    : 6;
  const normEnemyStrength = underAttack
    ? Math.max(homeEnemyCount > 0 ? homeEnemyPow / avgOwnStrength : 1, 0)
    : 0;
  const maxStagingTicks = Math.max(60, Math.min(240, Math.floor((diff.waveRestTicks || 12000) * 0.02)));
  const retreatCooldownTicks = Math.max(120, Math.min(600, Math.floor((diff.waveRestTicks || 12000) * 0.05)));

  if (!military.length && !underAttack) {
    if (civicCenter?.garrisonIds?.length > 0) ungarrisonBuilding(state, civicCenter);
    return;
  }

  const tacticsIn = deserializeAiTactics(aiState.tactics);

  const retreatSet = new Set(aiState.retreatingUnitIds || []);
  const nextRetreat = [];
  for (const u of military) {
    const def = CIV_UNIT_BY_ID[u.typeId];
    const maxHp = Math.max(1, Number(u.maxHp ?? def?.hp) || 50);
    const hpFrac = (Number(u.hp) || 0) / maxHp;
    const distHome = Math.hypot(u.x - capX, u.y - capY);
    if (retreatSet.has(u.id)) {
      if (hpFrac >= 0.7 || distHome <= diff.regroupRadius + 1) continue;
      nextRetreat.push(u.id);
    } else if (hpFrac < diff.retreatHpFraction && distHome > diff.defendHomeRadius * 0.6) {
      nextRetreat.push(u.id);
      issueUnitOrder(state, [u.id], { type: 'move', x: regroupX, y: regroupY });
    }
  }
  aiState.retreatingUnitIds = nextRetreat;
  const nowRetreating = new Set(nextRetreat);

  // Within the defence time a chase ends at the edge of home: nobody follows an intruder into his town.
  if (nowTick < diff.minFirstAttackTick) {
    const far = military.filter((u) => u.insideBuildingId == null && !nowRetreating.has(u.id)
      && Math.hypot(u.x - capX, u.y - capY) > diff.defendHomeRadius + 2);
    if (far.length > 0) {
      issueUnitOrder(state, far.map((u) => u.id), { type: 'move', x: regroupX, y: regroupY });
      for (const u of far) nowRetreating.add(u.id);
    }
  }

  const applyGarrisonPolicy = (shouldGarrison) => {
    if (shouldGarrison && civicCenter?.completed) {
      const cx = (Number(civicCenter.x) || 0) + (Number(civicCenter.w) || 2) * 0.5;
      const cy = (Number(civicCenter.y) || 0) + (Number(civicCenter.h) || 2) * 0.5;
      const units = state.civUnits || [];
      for (let i = 0; i < units.length; i++) {
        const v = units[i];
        if (!v || v.factionId !== faction.id || v.typeId !== 'villager') continue;
        if (!canReassignVillager(v) || !canGarrisonInBuilding(state, v, civicCenter)) continue;
        if (Math.hypot((Number(v.x) || 0) - cx, (Number(v.y) || 0) - cy) <= 14) {
          issueUnitOrder(state, [v.id], { type: 'garrison', buildingId: civicCenter.id });
        }
      }
    } else if (!underAttack && Array.isArray(civicCenter?.garrisonIds) && civicCenter.garrisonIds.length > 0) {
      ungarrisonBuilding(state, civicCenter);
    }
  };

  // Defend home takes highest priority (does NOT count as firstAttackTick).
  if (underAttack) {
    const defendDecision = stepAiTactics(tacticsIn, {
      tick: nowTick,
      armyCount: military.filter((u) => !nowRetreating.has(u.id)).length,
      minArmy: 1, // garrison according to the size of the threat, not raid readiness
      retreatRatio: CAMPAIGN_WAVE_RETREAT_RATIO,
      rallyX: regroupX,
      rallyY: regroupY,
      targetX: null,
      targetY: null,
      underAttack: true,
      alertX,
      alertY,
      enemyStrength: normEnemyStrength,
      homeX: capX,
      homeY: capY,
      maxStagingTicks,
      retreatCooldownTicks,
    });
    aiState.tactics = serializeAiTactics(defendDecision.nextState);
    applyGarrisonPolicy(defendDecision.shouldGarrisonVillagers);
    if (defendDecision.shouldPullDefenders && alertX != null && alertY != null) {
      const defenders = military.filter((u) => !nowRetreating.has(u.id) && u.insideBuildingId == null);
      if (defenders.length > 0) {
        issueUnitOrder(state, defenders.map((u) => u.id), { type: 'attack_move', x: alertX, y: alertY });
      }
    }
    return;
  }

  applyGarrisonPolicy(false);

  // Retreat if an attacking squad away from home is heavily outnumbered.
  const attackersAway = military.filter(
    (u) => !nowRetreating.has(u.id) && Math.hypot(u.x - capX, u.y - capY) > diff.defendHomeRadius,
  );
  if (attackersAway.length > 0) {
    const avgX = attackersAway.reduce((s, u) => s + u.x, 0) / attackersAway.length;
    const avgY = attackersAway.reduce((s, u) => s + u.y, 0) / attackersAway.length;
    let friendPow = 0;
    for (const u of attackersAway) friendPow += unitStrength(u);
    let enemyPow = 0;
    for (const e of hostileUnits) {
      if (Math.hypot(e.x - avgX, e.y - avgY) <= 10) enemyPow += unitStrength(e);
    }
    if (enemyPow > friendPow * diff.retreatOutnumberedRatio && enemyPow > 0) {
      for (const u of attackersAway) {
        nowRetreating.add(u.id);
        aiState.retreatingUnitIds.push(u.id);
      }
      issueUnitOrder(state, attackersAway.map((u) => u.id), { type: 'move', x: regroupX, y: regroupY });
      aiState.waveState = 'regroup';
      aiState.tactics = serializeAiTactics(createAiTacticsState({
        ...tacticsIn,
        prevState: tacticsIn.state,
        state: AI_TACTIC_STATES.RETREATING,
        enteredAtTick: nowTick,
        lastTick: nowTick,
        lastRetreatTick: nowTick,
        rallyX: regroupX,
        rallyY: regroupY,
      }));
      return;
    }
  }

  // Regroup idle military units near the staging point.
  const ready = military.filter(
    (u) => !nowRetreating.has(u.id) && u.action === 'idle' && u.insideBuildingId == null,
  );
  const enemy = (state.civFactions || []).find((f) => f?.id === aiState.lastSightedTarget?.factionId);
  const rest = diff.waveRestTicks * (enemy && (Number(enemy.eraIndex) || 0) < (Number(faction.eraIndex) || 0) ? 2 : 1);
  const resting = aiState.lastWaveTick != null && nowTick - aiState.lastWaveTick < rest;
  const canLaunch = !aiState.defendOnly && !resting && nowTick >= diff.minFirstAttackTick && Boolean(aiState.lastSightedTarget);
  // A running wave keeps its target while something hostile is still there; a new one needs a full squad.
  const attacking = tacticsIn.state === AI_TACTIC_STATES.ATTACKING;
  let chosenTarget = null;
  if (attacking) {
    if (hasHostileNear(state, faction, hostileUnits, tacticsIn.targetX, tacticsIn.targetY)) {
      chosenTarget = { x: tacticsIn.targetX, y: tacticsIn.targetY };
    }
  } else if (canLaunch && ready.length >= minArmy) {
    chosenTarget = selectCampaignAttackTarget(state, faction, aiState, capX, capY, military, diff);
  }
  const alive = military.filter((u) => !nowRetreating.has(u.id) && u.insideBuildingId == null);

  const tacticsDecision = stepAiTactics(tacticsIn, {
    tick: nowTick,
    armyCount: attacking ? alive.length : ready.length,
    minArmy,
    readinessMultiplier: 1,
    retreatRatio: CAMPAIGN_WAVE_RETREAT_RATIO,
    rallyX: regroupX,
    rallyY: regroupY,
    targetX: chosenTarget ? chosenTarget.x : null,
    targetY: chosenTarget ? chosenTarget.y : null,
    underAttack: false,
    alertX: null,
    alertY: null,
    enemyStrength: 0,
    homeX: capX,
    homeY: capY,
    maxStagingTicks,
    retreatCooldownTicks,
  });
  aiState.tactics = serializeAiTactics(tacticsDecision.nextState);

  // Heavy losses: bring the rest of the wave home.
  if (tacticsDecision.action === AI_TACTIC_ACTIONS.RETREAT) {
    const away = alive.filter((u) => Math.hypot(u.x - capX, u.y - capY) > diff.defendHomeRadius);
    if (attacking && away.length > 0) {
      issueUnitOrder(state, away.map((u) => u.id), { type: 'move', x: regroupX, y: regroupY });
      aiState.waveState = 'regroup';
      return;
    }
  }

  const farIdle = ready.filter((u) => Math.hypot(u.x - regroupX, u.y - regroupY) > diff.regroupRadius + 3);
  if (farIdle.length > 0 && (ready.length < diff.minAttackSquadSize || resting || tacticsDecision.action === AI_TACTIC_ACTIONS.STAGE)) {
    issueUnitOrder(state, farIdle.map((u) => u.id), { type: 'move', x: regroupX, y: regroupY });
    return;
  }

  // Launch coordinated attack only after min defence time AND sighting an enemy AND squad ready.
  // A home guard stays back, so a lost wave does not leave the town open.
  if (
    canLaunch &&
    chosenTarget &&
    tacticsDecision.action === AI_TACTIC_ACTIONS.ATTACK &&
    tacticsDecision.targetX != null &&
    tacticsDecision.targetY != null &&
    ready.length >= minArmy
  ) {
    issueUnitOrder(state, ready.slice(diff.homeGuard).map((u) => u.id), {
      type: 'attack_move',
      x: tacticsDecision.targetX,
      y: tacticsDecision.targetY,
    });
    if (aiState.firstAttackTick == null) aiState.firstAttackTick = nowTick;
    aiState.lastWaveTick = nowTick;
    aiState.waveState = 'attack';
  }
}

/**
 * Drive one campaign faction (rival OR explicitly player in headless AI-vs-AI mode).
 * Normal simulation tick (`tickCivRivalAi`) MUST never pass `faction.isPlayer`.
 *
 * @param {object} state
 * @param {object} faction
 * @param {object} [options={}]
 */
function unstuckOwnUnits(state, ownUnits, capX, capY, aiState, nowTick) {
  const prog = aiState.unitProgress || (aiState.unitProgress = {});
  const detoured = new Set();
  const alive = new Set();
  for (let i = 0; i < ownUnits.length; i++) {
    const u = ownUnits[i];
    alive.add(String(u.id));
    if (u.action === 'walk' && Number.isFinite(u.targetX) && Number.isFinite(u.targetY) && Math.hypot(u.targetX - u.x, u.targetY - u.y) > 1.5) {
      const key = String(u.id);
      const prev = prog[key];
      if (prev && Math.hypot(u.x - prev.x, u.y - prev.y) < 0.15) {
        prev.ticks = (prev.ticks || 0) + 1;
        if (prev.ticks >= 6) {
          // Unit is wedged against a shoreline or corner: alternate perpendicular detours & inland step.
          const dx = capX + 1.5 - u.x;
          const dy = capY + 1.5 - u.y;
          const flip = (prev.retries || 0) % 2 === 0 ? 1 : -1;
          const mx = (prev.retries || 0) >= 2 ? (u.x + Math.sign(dx) * 3) : (u.x - Math.sign(dy || 1) * 3 * flip);
          const my = (prev.retries || 0) >= 2 ? (u.y + Math.sign(dy) * 3) : (u.y + Math.sign(dx || 1) * 3 * flip);
          const safe = findDryResourceTile(state.map, mx, my, 4);
          issueUnitOrder(state, [u.id], { type: 'move', x: safe.x + 0.5, y: safe.y + 0.5 });
          prev.ticks = 0;
          prev.until = nowTick + 200;
          prev.retries = ((prev.retries || 0) + 1) % 4;
          prev.x = u.x;
          prev.y = u.y;
        }
      } else {
        prog[key] = { x: u.x, y: u.y, ticks: 0, retries: prev?.retries, until: prev?.until };
      }
    } else {
      delete prog[String(u.id)];
    }
  }
  for (const key of Object.keys(prog)) {
    if (!alive.has(key)) delete prog[key];
    else if (prog[key].until > nowTick) detoured.add(key);
  }
  return detoured;
}

const AI_ESCROW_KEYS = Object.freeze(['econ', 'military', 'tech', 'wonder']);
const AI_ESCROW_RES = Object.freeze(['food', 'wood', 'stone', 'gold', 'iron']);

/**
 * Petra-inspired 4-bucket priority resource escrow (`econ`, `military`, `tech`, `wonder`).
 * Caps each bucket at `firstCost + 0.6 * nextCost` and halves a bucket's effective
 * priority once it can already afford its first item, preventing any single queue
 * from starving economy, tech, or wonder progress.
 * Pure & deterministic (sorts ties lexicographically by bucket key).
 *
 * @param {Record<string, number>} stockpile
 * @param {Record<string, { priority: number, firstCost?: Record<string, number>, nextCost?: Record<string, number> }>} buckets
 * @returns {Record<string, Record<string, number>>} allocated resource budgets per bucket
 */
export function allocateAiEscrow(stockpile, buckets) {
  const out = { econ: {}, military: {}, tech: {}, wonder: {} };
  if (!stockpile || !buckets) return out;
  for (let rIdx = 0; rIdx < AI_ESCROW_RES.length; rIdx++) {
    const res = AI_ESCROW_RES[rIdx];
    const avail = Math.max(0, Number(stockpile[res]) || 0);
    if (avail <= 0) continue;

    // Build deterministic active list sorted by (effectivePriority desc, key asc).
    const active = [];
    let totalPrio = 0;
    for (let kIdx = 0; kIdx < AI_ESCROW_KEYS.length; kIdx++) {
      const key = AI_ESCROW_KEYS[kIdx];
      const b = buckets[key];
      if (!b || !(b.priority > 0)) continue;
      const first = Math.max(0, Number(b.firstCost?.[res]) || 0);
      const next = Math.max(0, Number(b.nextCost?.[res]) || 0);
      const cap = first + 0.6 * next;
      if (cap <= 0) continue;
      const prev = Math.max(0, Number(b.saved?.[res]) || 0);
      const effPrio = prev >= first && first > 0 ? b.priority * 0.5 : b.priority;
      active.push({ key, effPrio, cap });
      totalPrio += effPrio;
    }
    if (totalPrio <= 0) continue;
    active.sort((a, b) => (b.effPrio - a.effPrio) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

    let remaining = avail;
    for (let i = 0; i < active.length && remaining > 0; i++) {
      const a = active[i];
      const share = Math.min(remaining, a.cap, avail * (a.effPrio / totalPrio));
      const amt = Math.floor(share);
      if (amt > 0) {
        out[a.key][res] = amt;
        remaining -= amt;
      }
    }
  }
  return out;
}

export function runCivAiFaction(state, faction, options = {}) {
  if (!state || !faction || typeof faction !== 'object') return;
  const nowTick = Number(state.tick) || 0;
  const aiState = ensureAiState(state, faction, options);
  const diff = getDifficulty(aiState.difficulty);
  const stagger = ((Number(faction.id) || 0) * 3) % Math.max(1, diff.decisionIntervalTicks);
  if (!options.force && (nowTick + stagger) % diff.decisionIntervalTicks !== 0) return;

  const strat = getStrategy(aiState.strategy);
  initCivState(state);

  if (!faction.stockpile || typeof faction.stockpile !== 'object') {
    faction.stockpile = { ...STARTING_STOCKPILE };
  }
  if (!Array.isArray(faction.unlockedTechs)) faction.unlockedTechs = [];

  const buildings = [];
  const incompleteBuildings = [];
  const completedCounts = new Map();
  let civicCenter = null;

  for (let i = 0; i < (state.civBuildings || []).length; i++) {
    const b = state.civBuildings[i];
    if (!b || b.factionId !== faction.id || (Number(b.hp) || 0) <= 0) continue;
    buildings.push(b);
    if (!b.completed) {
      incompleteBuildings.push(b);
    } else {
      completedCounts.set(b.typeId, (completedCounts.get(b.typeId) || 0) + 1);
      if (b.typeId === 'civic_center' && !civicCenter) civicCenter = b;
    }
  }
  if (!civicCenter) {
    civicCenter = buildings.find((b) => b.typeId === 'civic_center') || null;
  }
  if (!civicCenter) return;

  const capX = Number.isFinite(civicCenter.x) ? civicCenter.x : (Number(faction.capitalX) || 0);
  const capY = Number.isFinite(civicCenter.y) ? civicCenter.y : (Number(faction.capitalY) || 0);

  const ownUnits = [];
  const villagers = [];
  const military = [];
  for (let i = 0; i < (state.civUnits || []).length; i++) {
    const u = state.civUnits[i];
    if (!u || u.factionId !== faction.id || u.action === 'dead' || (Number(u.hp) || 0) <= 0) continue;
    ownUnits.push(u);
    if (u.typeId === 'villager') villagers.push(u);
    else if (isMilitaryUnit(u)) military.push(u);
  }

  assignBuildersToIncomplete(state, faction, incompleteBuildings, villagers);

  const nextTech = pickNextCampaignTech(state, faction, strat);
  const nextEra = CIV_ERAS[(Number(faction.eraIndex) || 0) + 1] || null;
  const eraGate = nextEra ? campaignAgeGate(faction) : { ok: false };
  // With technology locks civTick.js opens ages for everybody at no cost; only older rival games pay.
  const paysForEra = Boolean(nextEra && nextEra.index > 1 && !faction.isPlayer && !state.history10k?.techLocks);
  const savingForEra = paysForEra && eraGate.ok;

  if (!faction.activeResearch && nextTech && !savingForEra) {
    const status = campaignResearchStatus(state, faction, nextTech);
    if (status.ok) {
      const res = startCivResearch(state, faction.id, nextTech.id);
      if (res?.ok) {
        aiState.lastResearchId = nextTech.id;
        aiState.lastTechAttemptTick = nowTick;
      }
    }
  }

  if (savingForEra) {
    advanceCivEra(state, faction.id);
  }

  // As soon as a technology that asks for roads is within reach, not only when nothing else is left.
  const roadTech = campaignTechs.find((t) => t.roads > 0 && !faction.unlockedTechs.includes(t.id)
    && eraIndexOfTech(t) <= (Number(faction.eraIndex) || 0) && t.prereqs.every((p) => faction.unlockedTechs.includes(p)));
  if (roadTech && campaignResearchStatus(state, faction, roadTech).missing?.some((m) => m.startsWith('Build roads'))) {
    layTownRoad(state, faction, capX, capY, roadTech.roads);
  }

  const pendingCount = incompleteBuildings.length;
  const hasQueuedOrPlaced = (typeId) => buildings.some((b) => b.typeId === typeId);
  let placedThisTick = false;

  const tryBuildOnce = (typeId) => {
    if (placedThisTick || !typeId || hasQueuedOrPlaced(typeId)) return false;
    const b = tryPlaceAndAssignBuilding(state, faction, typeId, capX, capY, villagers, pendingCount, diff);
    if (b) {
      placedThisTick = true;
      return true;
    }
    return false;
  };

  const popStats = computeFactionPopStats(state, faction.id);
  const queuedVillagers = buildings.reduce(
    (sum, b) => sum + (b.trainQueue || []).filter((q) => q?.typeId === 'villager').length,
    0,
  );
  const eraVilCap = (Number(faction.eraIndex) || 0) >= 1 ? diff.targetVillagersMax + 4 : diff.targetVillagersMax;
  const wantVillagers = Math.min(
    eraVilCap,
    Math.max(
      diff.targetVillagersBase + strat.villagerBonus + (Number(faction.eraIndex) || 0) * 2,
      Number(nextTech?.population) || 0,
      4,
    ),
  );
  if (
    !placedThisTick &&
    (popStats.population + queuedVillagers >= popStats.popCap - 1 || (popStats.popCap < wantVillagers && popStats.popCap <= wantVillagers))
  ) {
    const housingType = chooseHousingType(faction);
    const b = tryPlaceAndAssignBuilding(state, faction, housingType, capX, capY, villagers, pendingCount, diff);
    if (b) placedThisTick = true;
  }

  if (!placedThisTick && nextTech?.buildings?.length) {
    for (const reqB of nextTech.buildings) {
      if (tryBuildOnce(reqB)) break;
    }
  }

  const caps = getFactionStorageCapacity(state, faction.id);
  const room = getStorageRoom(state, faction.id);
  const needs = computeResourceNeeds(state, faction, nextTech, savingForEra ? nextEra : null, strat);
  const aiEscrow = allocateAiEscrow(faction.stockpile, {
    econ: { priority: popStats.population >= popStats.popCap - 1 ? 4 : 2, firstCost: { wood: 40, food: 50 }, nextCost: { wood: 30, food: 40 } },
    military: { priority: military.length < 3 ? 2.5 : 1.5, firstCost: { food: 40, wood: 30, gold: 20 }, nextCost: { food: 40, wood: 30, gold: 20 } },
    tech: { priority: nextTech || savingForEra ? 3.5 : 0.5, firstCost: nextTech?.cost || { wood: 40, food: 40 }, nextCost: nextEra?.cost || {} },
    wonder: { priority: (Number(faction.eraIndex) || 0) >= 2 ? 1 : 0, firstCost: { stone: 120, gold: 120, wood: 80 }, nextCost: {} },
  });
  let tc = state._campaignAiTurnCache;
  if (!tc || typeof tc !== 'object') {
    tc = { escrowByFaction: new Map() };
    Object.defineProperty(state, '_campaignAiTurnCache', { value: tc, writable: true, configurable: true, enumerable: false });
  }
  tc.escrowByFaction.set(faction.id, aiEscrow);
  const capNeeds = computeResourceNeeds(state, faction, nextTech, paysForEra ? nextEra : null, strat);
  if (!placedThisTick) {
    for (const [resKey, targetAmt] of Object.entries(capNeeds)) {
      if (targetAmt <= 0) continue;
      const cap = Number(caps[resKey]);
      if (Number.isFinite(cap) && cap > 0 && cap < targetAmt + 40) {
        const sb = chooseStorageBuilding(faction, resKey, completedCounts);
        if (sb && tryPlaceAndAssignBuilding(state, faction, sb, capX, capY, villagers, pendingCount, diff)) {
          placedThisTick = true;
          break;
        }
      }
    }
  }

  // 5d-1. Quarry & Mining Camp: build near mineral deposits (wildernessMap preferred) as soon as unlocked.
  if (!placedThisTick && isBuildingUnlocked(CIV_BUILDING_BY_ID.quarry_camp, faction)) {
    const quarries = buildings.filter((b) => b.typeId === 'quarry_camp');
    if (quarries.length === 0) {
      const dep = findNearestMineralDeposit(state, capX, capY, 'stone', 48)
        || findNearestMineralDeposit(state, capX, capY, 'iron', 48)
        || findNearestMineralDeposit(state, capX, capY, 'gold', 48);
      const tx = dep ? dep.x : capX;
      const ty = dep ? dep.y : capY;
      if (tryPlaceBuildingAtTarget(state, faction, 'quarry_camp', tx, ty, villagers, pendingCount, diff)) {
        placedThisTick = true;
      } else if (tryPlaceAndAssignBuilding(state, faction, 'quarry_camp', capX, capY, villagers, pendingCount, diff)) {
        placedThisTick = true;
      }
    } else if (quarries.length < 2 && (Number(faction.eraIndex) || 0) >= 1) {
      const hasIronQuarry = quarries.some((q) => getQuarryMinerals(state, q).includes('iron'));
      const hasGoldQuarry = quarries.some((q) => getQuarryMinerals(state, q).includes('gold'));
      const wantType = !hasIronQuarry ? 'iron' : (!hasGoldQuarry ? 'gold' : null);
      if (wantType) {
        const dep = findNearestMineralDeposit(state, capX, capY, wantType, 56);
        if (dep && tryPlaceBuildingAtTarget(state, faction, 'quarry_camp', dep.x, dep.y, villagers, pendingCount, diff)) {
          placedThisTick = true;
        }
      }
    }
  }

  // 5d-2. New Lumber Camp near remaining forest when existing camp(s) have no trees within 16 tiles.
  if (!placedThisTick && isBuildingUnlocked(CIV_BUILDING_BY_ID.lumber_camp, faction)) {
    const camps = buildings.filter((b) => b.typeId === 'lumber_camp');
    if (camps.length > 0 && camps.length < 3) {
      const campHasTrees = camps.some((c) => findNearestTreeGrove(state, c.x + (c.w || 2) * 0.5, c.y + (c.h || 2) * 0.5, 16));
      if (!campHasTrees) {
        const farGrove = findNearestTreeGrove(state, capX, capY, 56);
        if (farGrove && tryPlaceBuildingAtTarget(state, faction, 'lumber_camp', farGrove.tx, farGrove.ty, villagers, pendingCount, diff)) {
          placedThisTick = true;
        }
      }
    }
  }

  if (!placedThisTick) {
    for (const bid of strat.earlyBuildings) {
      if (tryBuildOnce(bid)) break;
    }
  }
  // Save for the era advance once campaignAgeGate passes; before that, only spend spare wood/stone on optional era buildings.
  if (!placedThisTick && !savingForEra && (Number(faction.eraIndex) || 0) >= 1) {
    const needW = (Number(nextTech?.cost?.wood) || 0);
    const needS = (Number(nextTech?.cost?.stone) || 0);
    const haveW = Number(faction.stockpile?.wood) || 0;
    const haveS = Number(faction.stockpile?.stone) || 0;
    for (const bid of PROGRESSION_BUILDINGS) {
      if (hasQueuedOrPlaced(bid)) continue;
      const def = CIV_BUILDING_BY_ID[bid];
      if (!def || !isBuildingUnlocked(def, faction)) continue;
      const bc = campaignBuildCost(state, faction, def);
      const essential = bid === 'quarry_camp' || bid === 'chariot_stable' || bid === 'siege_workshop' || bid === 'gunsmith_armory' || bid === 'siege_tank_factory' || bid === 'military_airfield' || bid === 'drone_hangar' || bid === 'blacksmith' || bid === 'singularity_core_site';
      if (!essential && (haveW - (Number(bc?.wood) || 0) < needW || haveS - (Number(bc?.stone) || 0) < needS)) continue;
      if (tryBuildOnce(bid)) break;
    }
  }
  if (!placedThisTick && (Number(faction.eraIndex) || 0) >= 1) {
    tryBuildOnce('storage_depot');
  }
  // Every store full and hands idle: one more depot gives them work again (a few, not a warehouse town).
  if (!placedThisTick && ['wood', 'food', 'stone'].every((k) => !(room[k] > 0))
    && villagers.filter((v) => v.action === 'idle').length >= 4
    && buildings.filter((b) => b.typeId === 'storage_depot').length < MAX_STORAGE_DEPOTS
    && tryPlaceAndAssignBuilding(state, faction, 'storage_depot', capX, capY, villagers, pendingCount, diff)) {
    placedThisTick = true;
  }

  if (villagers.length + queuedVillagers < wantVillagers && popStats.population + queuedVillagers < popStats.popCap) {
    const trainer = buildings.find(
      (b) => b.completed && (b.typeId === 'civic_center' || b.typeId === 'mud_hut' || b.typeId === 'timber_house') && (b.trainQueue || []).length < 1,
    );
    if (trainer && canAffordCost(faction.stockpile, CIV_UNIT_BY_ID.villager?.cost)) {
      trainCivUnit(state, trainer.id, 'villager');
    }
  }

  const minWorking = Math.max(3, Number(nextTech?.working) || 0);
  const wantMilitary = Math.max(
    Number(nextTech?.army) || 0,
    // Later ages field bigger armies (and so bigger raids): one more soldier for each age after the Medieval.
    Math.min(diff.maxMilitaryPerEra + Math.max(0, (Number(faction.eraIndex) || 0) - 3) + strat.militaryBonus,
      4 + (Number(faction.eraIndex) || 0) * 3 + strat.militaryBonus),
  );
  const queuedMilitary = buildings.reduce(
    (sum, b) => sum + (b.trainQueue || []).filter((q) => q?.typeId && q.typeId !== 'villager').length,
    0,
  );
  const foodNow = Number(faction.stockpile?.food) || 0;
  const needArmyForTech = military.length + queuedMilitary < (Number(nextTech?.army) || 0);
  const minVilsForEnlist = needArmyForTech ? Math.max(minWorking + 1, 5) : Math.max(minWorking + 2, 7);
  const escrowFoodHold = (Number(aiEscrow?.tech?.food) || 0) + (popStats.population >= popStats.popCap - 1 ? (Number(aiEscrow?.econ?.food) || 0) : 0);
  const trainFoodReserve = needArmyForTech ? 30 : Math.max(55, Number(nextTech?.cost?.food) || 0, Math.min(escrowFoodHold, 120));
  if (
    !savingForEra &&
    military.length + queuedMilitary < wantMilitary &&
    villagers.length >= minVilsForEnlist
  ) {
    for (const b of buildings) {
      if (!b.completed || (b.trainQueue || []).length >= 1) continue;
      const bDef = CIV_BUILDING_BY_ID[b.typeId];
      if (!bDef || !Array.isArray(bDef.trainsUnits) || bDef.trainsUnits.length === 0) continue;
      if (b.typeId === 'civic_center' || b.typeId === 'mud_hut' || b.typeId === 'timber_house') continue;
      const candidateOrder = (Number(faction.eraIndex) || 0) >= 2 ? [...LATE_UNIT_ORDER, ...strat.unitOrder] : strat.unitOrder;
      const pick = candidateOrder.find(
        (uid) => {
          const uDef = CIV_UNIT_BY_ID[uid];
          if (!bDef.trainsUnits.includes(uid) || !isUnitUnlocked(uDef, faction) || !hasUnitLivestock(faction, uid)) return false;
          if (!canAffordCost(faction.stockpile, uDef?.cost)) return false;
          const fCost = Number(uDef?.cost?.food) || 0;
          const wCost = Number(uDef?.cost?.wood) || 0;
          const woodHold = needArmyForTech ? 0 : Math.min(Number(aiEscrow?.tech?.wood) || 0, 80);
          const woodNow = Number(faction.stockpile?.wood) || 0;
          return (foodNow - fCost >= trainFoodReserve && woodNow - wCost >= woodHold) || uid === 'war_chariot';
        },
      );
      if (pick) {
        const trained = trainCivUnit(state, b.id, pick);
        if (trained?.ok) break;
      }
    }
  }

  manageFarmingAndHunting(state, faction, villagers, strat, capX, capY, aiState, nowTick);
  manageLivestock(state, faction, buildings, villagers, strat, capX, capY, aiState, diff, nowTick);
  if (villagers.length <= 4 && (Number(faction.stockpile.food) || 0) < 60 && room.food > 0) {
    // A broken town needs food for new villagers before anything else.
    for (const v of villagers) {
      if (!canReassignVillager(v) || v.targetDeerId != null) continue;
      const node = state.civResources.find((r) => r.id === v.targetResourceId);
      if (node?.type !== 'food' && v.carryAmt === 0) sendVillagerToResource(state, v, 'food');
    }
  } else {
    assignGatherers(state, faction, villagers, needs, room);
  }
  const detoured = unstuckOwnUnits(state, ownUnits, capX, capY, aiState, nowTick);
  manageArmory(state, faction, buildings, military, savingForEra ? (nextEra?.advanceCost ?? nextEra?.cost) : nextTech?.cost, savingForEra);
  updateEnemySighting(state, faction, aiState, ownUnits, diff, nowTick);
  runScouting(state, faction, aiState, capX, capY, military, villagers, diff, nowTick);
  // A unit on its way round an obstacle keeps that order for a while.
  runCombatTactics(state, faction, aiState, capX, capY, military.filter((u) => !detoured.has(String(u.id))), diff, nowTick);
}

/**
 * Tick all non-player factions in a campaign match.
 * Strictly skips `faction.isPlayer` so normal play never drives the player.
 *
 * @param {object} state
 * @param {object} [options={}]
 */
export function tickCampaignRivals(state, options = {}) {
  if (!state || typeof state !== 'object' || !campaignMatch(state)) return;
  if (!Array.isArray(state.civFactions)) return;
  for (let i = 0; i < state.civFactions.length; i++) {
    const faction = state.civFactions[i];
    if (!faction || faction.isPlayer) continue;
    runCivAiFaction(state, faction, options);
  }
}

export function isMountedCavalryType(typeId) {
  return MOUNTED_CAVALRY_TYPES.has(typeId);
}
