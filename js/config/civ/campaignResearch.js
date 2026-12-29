/** Campaign overlays on the existing tree. Skirmish and AI keep their original costs. */
import { CIV_ERAS, CIV_TECHS } from './civRtsEras.js';
import { CIV_BUILDING_BY_ID } from './civUnits.js';

const agriculture = {
  id: 'domestication_and_plow', name: 'Agriculture & Oxen', eraId: 'stone_age', category: 'economy',
  prereqs: ['woven_baskets'], cost: { food: 60, wood: 25 }, researchTicks: 288,
  desc: 'Cultivate cleared land and tame oxen. Unlocks farmland, Animal Pens, and ox breeding.', effects: {},
};

const horseTaming = {
  id: 'horse_taming', name: 'Horse Taming', eraId: 'stone_age', category: 'economy',
  prereqs: ['domestication_and_plow'], cost: { food: 70, wood: 30 }, researchTicks: 288,
  desc: 'Capture and break wild horses for breeding at Animal Pens, chariots, and mounted warfare.', effects: {},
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
  horse_taming: { working: 2, durationSec: 120 },
  pottery_kilns: { eraId: 'stone_age', buildings: ['granary', 'storage_pit'], durationSec: 150 },
  wheel_and_chariotry: {
    eraId: 'stone_age', cost: { wood: 90, food: 45 }, buildings: ['lumber_camp'], army: 3, durationSec: 180,
    prereqs: ['stone_axes', 'domestication_and_plow', 'horse_taming'],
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

export const campaignTechs = [...CIV_TECHS, agriculture, horseTaming].map(tech => {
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
  // A storage pause preserves the assignment, just like a walk back to the resource.
  if (u.storageBlocked && u.resumeGatherType) return true;
  return WORKING_ACTIONS.has(u.action) || u.targetResourceId != null || u.targetBuildingId != null || u.treeTileX != null;
}

/**
 * Road tiles a faction has laid itself, counted up to `enough`: its own tile roads (the player's carry owner
 * 'company', a rival's civRoadFaction) and the tiles under its own spline roads, each tile once.
 * Games from before the technology locks keep the old count (it read a field that does not exist: always 0).
 */
function countRoads(state, faction, enough) {
  const map = state?.history10k?.techLocks ? state.map : null;
  if (!map?.tiles) return 0;
  const player = Boolean(faction?.isPlayer || faction?.id === 1);
  const tiles = new Set();
  for (let i = 0; i < map.tiles.length && tiles.size < enough; i++) {
    const t = map.tiles[i];
    if (t?.road && (player ? t.owner === 'company' : t.civRoadFaction === faction.id)) tiles.add(i);
  }
  if (tiles.size >= enough) return tiles.size;
  const nodes = new Map((state.splineNet?.nodes || []).map((n) => [n.id, n]));
  for (const seg of state.splineNet?.segments || []) {
    if (!seg || (seg.kind || 'road') !== 'road') continue;
    if (player ? seg.factionId != null && seg.factionId !== faction.id : seg.factionId !== faction.id) continue;
    const a = nodes.get(seg.fromNodeId);
    const b = nodes.get(seg.toNodeId);
    if (!a || !b) continue;
    const steps = Math.max(2, Math.ceil((Number(seg.length) || 1) * 4));
    for (let i = 0; i <= steps && tiles.size < enough; i++) {
      const t = i / steps;
      const u = 1 - t;
      const at = (k) => u * u * u * a[k] + 3 * u * u * t * seg.cp1[k] + 3 * u * t * t * seg.cp2[k] + t * t * t * b[k];
      const x = Math.floor(at('x'));
      const y = Math.floor(at('y'));
      if (x >= 0 && y >= 0 && x < map.width && y < map.height) tiles.add(y * map.width + x);
    }
  }
  return tiles.size;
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
    const count = countRoads(state, faction, tech.roads);
    const how = state?.history10k?.techLocks ? ' tiles (road tool in the Build menu)' : '';
    checkItem(count >= tech.roads, 'missing_roads', 'Build roads: ' + count + '/' + tech.roads + how);
  }

  for (const [key, amount] of Object.entries(tech.cost)) {
    const have = Math.floor(faction.stockpile?.[key] || 0);
    if (have < amount) requireCondition('insufficient_resources', key + ': ' + have + '/' + amount);
  }

  return { ok: !reason, reason, missing, checklist };
}

/** Technologies of the present age a people must know before the next age can begin. */
export const AGE_GATE_TECHS = 3;

/** Leaving the Stone Age takes bronze_metallurgy; every later age takes AGE_GATE_TECHS discoveries of the present one. */
export function campaignAgeGate(faction) {
  const known = faction?.unlockedTechs || [];
  const era = CIV_ERAS[Number(faction?.eraIndex) || 0];
  if (!era || era.index === 0) {
    const have = known.includes('bronze_metallurgy') ? 1 : 0;
    return { ok: have === 1, required: 1, have };
  }
  let have = 0;
  for (const id of known) if (campaignTechById.get(id)?.eraId === era.id) have++;
  return { ok: have >= AGE_GATE_TECHS, required: AGE_GATE_TECHS, have };
}
