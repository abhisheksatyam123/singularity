/** Campaign overlays on the existing tree. Skirmish and AI keep their original costs. */
import { CIV_ERAS, CIV_TECHS } from './civRtsEras.js';
import { CIV_BUILDING_BY_ID } from './civUnits.js';

const agriculture = {
  id: 'domestication_and_plow', name: 'Agriculture & Oxen', eraId: 'stone_age', category: 'economy',
  prereqs: ['woven_baskets'], cost: { food: 60, wood: 25 }, researchTicks: 288,
  desc: 'Cultivate cleared land for a steady food supply. Unlocks farmland in the Chronicle.', effects: {},
};

const WORKING_ACTIONS = new Set(['gather', 'chop', 'mine', 'forage', 'farm', 'build', 'haul']);

// ~24 ticks/sec at 1x speed (96 ticks/day = ~4s/day): 120s = 30d, 150s = 38d, 180s = 45d.
const SEC_PER_DAY = 4;

const rules = {
  flint_tools: { buildings: ['civic_center'], durationSec: 120 },
  fire_hearths: { buildings: ['civic_center'], working: 1, durationSec: 120 },
  woven_baskets: { population: 5, working: 2, durationSec: 120 },
  stone_axes: { buildings: ['lumber_camp'], population: 6, working: 2, durationSec: 150 },
  tribal_spears: { buildings: ['barracks'], army: 2, durationSec: 150 },
  domestication_and_plow: { buildings: ['granary'], working: 2, durationSec: 150 },
  pottery_kilns: { eraId: 'stone_age', buildings: ['granary', 'storage_pit'], durationSec: 150 },
  wheel_and_chariotry: {
    eraId: 'stone_age', cost: { wood: 90, food: 45 }, buildings: ['lumber_camp'], army: 3, durationSec: 180,
    prereqs: ['stone_axes', 'domestication_and_plow'],
  },
  bronze_metallurgy: {
    eraId: 'stone_age', cost: { food: 120, wood: 80, stone: 70 }, population: 10, army: 4, working: 3, durationSec: 180,
    prereqs: ['pottery_kilns', 'wheel_and_chariotry'], buildings: ['granary', 'lumber_camp', 'barracks'],
    desc: 'Master metalworking and enter the Bronze Age. Unlocks quarry camps and bronze tools.',
  },
  paved_stone_roads: { roads: 10, durationSec: 180 },
};

export function formatResearchTime(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? (m + 'm ' + String(rem).padStart(2, '0') + 's') : (rem + 's');
}

export const campaignTechs = [...CIV_TECHS, agriculture].map(tech => {
  const cost = { ...tech.cost };
  delete cost.science;
  const r = rules[tech.id] || {};
  const durationSec = r.durationSec || Math.max(120, Math.min(180, Math.ceil((tech.researchTicks || 288) / 96) * 30));
  const durationDays = Math.max(1, Math.round(durationSec / SEC_PER_DAY));
  return {
    ...tech, cost, buildings: [], population: 0, army: 0, working: 0, roads: 0,
    ...r, durationSec, durationDays,
  };
});
export const campaignTechById = new Map(campaignTechs.map(t => [t.id, t]));

function isWorkingVillager(u) {
  if (!u || u.typeId !== 'villager' || u.hp <= 0 || u.action === 'dead') return false;
  return WORKING_ACTIONS.has(u.action) || u.targetResourceId != null || u.targetBuildingId != null || u.treeTileX != null;
}

function countRoads(state) {
  const tiles = state?.tiles;
  if (!tiles) return 0;
  let n = 0;
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i]?.road) n++;
  }
  return n;
}

/** Pure check shared by the command and the HUD. Buildings and villagers are never spent. */
export function campaignResearchStatus(state, faction, tech) {
  const missing = [];
  const checklist = [];
  let reason = null;
  function requireCondition(code, message) {
    reason ??= code;
    missing.push(message);
  }
  function checkItem(done, code, label) {
    checklist.push({ label, done });
    if (!done) requireCondition(code, label);
  }

  const known = faction.unlockedTechs || [];
  if (known.includes(tech.id)) return { ok: false, reason: 'already_unlocked', missing, checklist };
  if (faction.activeResearch) requireCondition('research_busy', 'Finish current research');

  const era = CIV_ERAS.find(e => e.id === tech.eraId);
  if (!era || era.index > (faction.eraIndex || 0)) requireCondition('era_locked', era?.name || tech.eraId);

  for (const id of tech.prereqs) {
    const name = campaignTechById.get(id)?.name || id;
    if (!known.includes(id)) requireCondition('missing_prereq', name);
  }

  for (const id of tech.buildings) {
    const built = !!state.civBuildings?.some(b => b?.factionId === faction.id && b.typeId === id && b.completed && b.hp > 0);
    checkItem(built, 'missing_building', 'Build ' + (CIV_BUILDING_BY_ID[id]?.name || id));
  }

  if (tech.population) {
    let count = 0;
    for (const u of state.civUnits || []) {
      if (u?.factionId === faction.id && u.typeId === 'villager' && u.hp > 0 && u.action !== 'dead') count++;
    }
    checkItem(count >= tech.population, 'missing_population', 'Villagers: ' + count + '/' + tech.population);
  }

  if (tech.working) {
    let count = 0;
    for (const u of state.civUnits || []) {
      if (u?.factionId === faction.id && isWorkingVillager(u)) count++;
    }
    checkItem(count >= tech.working, 'missing_workers', 'Assign workers: ' + count + '/' + tech.working);
  }

  if (tech.army) {
    let count = 0;
    for (const u of state.civUnits || []) {
      if (u?.factionId === faction.id && u.typeId !== 'villager' && u.hp > 0 && u.action !== 'dead') count++;
    }
    checkItem(count >= tech.army, 'missing_army', 'Train army: ' + count + '/' + tech.army);
  }

  if (tech.roads) {
    const count = countRoads(state);
    checkItem(count >= tech.roads, 'missing_roads', 'Build roads: ' + count + '/' + tech.roads);
  }

  for (const [key, amount] of Object.entries(tech.cost)) {
    const have = Math.floor(faction.stockpile?.[key] || 0);
    if (have < amount) requireCondition('insufficient_resources', key + ': ' + have + '/' + amount);
  }

  return { ok: !reason, reason, missing, checklist };
}
