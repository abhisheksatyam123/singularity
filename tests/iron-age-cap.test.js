// Protects Iron Age unlock paths, tech requirements from Bronze Age onward and the campaign-only animal pen gate.
// Covers civRtsEras.js, civUnits.js, campaignResearch.js and livestock.js.
import { describe, expect, test } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { CIV_ERAS, CIV_TECHS } from '../js/config/civ/civRtsEras.js';
import { CIV_BUILDINGS, CIV_UNIT_TYPES } from '../js/config/civ/civUnits.js';
import { campaignAgeGate, campaignTechs } from '../js/config/civ/campaignResearch.js';
import { LIVESTOCK, livestockNeed } from '../js/config/civ/livestock.js';
import { ERA_START_YEAR, LAST_PLAYABLE_ERA } from '../js/config/progression/eraTable.js';
import { lastEraIndex } from '../js/simulation/progression/ageCap.js';
import { advanceCivEra, checkEraTechGate, getCivFaction, placeCivBuilding, startCivResearch, trainCivUnit } from '../js/simulation/civ/units/civUnits.js';
import { advanceHistoryYear } from '../js/simulation/world/wildernessMap.js';
import { applyCivSkirmishPreset } from '../js/simulation/civ/battle/civSkirmishPresets.js';
import { createLanMatch } from '../js/simulation/civ/battle/lanMatch.js';
import { evaluateCivVictory, getCivScenarioObjectives } from '../js/simulation/civ/ai/civVictory.js';
import { personKindFor } from '../js/renderer/civ/pixelPeople.js';
import { computeVictoryPaths } from '../js/ui/hud/civ/viewModels.js';

const ERA_INDEX = new Map(CIV_ERAS.map((e) => [e.id, e.index]));
const eraOf = (def) => Math.max(def.eraMin ?? 0, ERA_INDEX.get(def.eraId) ?? 0);
const inScope = (def) => eraOf(def) <= LAST_PLAYABLE_ERA && !def.battleLabOnly;
const units = CIV_UNIT_TYPES.filter(inScope);
const buildings = CIV_BUILDINGS.filter(inScope);

/** Play the unlock rules from the Stone Age until nothing new opens. */
function reachable(techs, ageGate, campaign) {
  const known = new Set();
  const built = new Set(['civic_center']);
  const trained = new Set();
  let era = 0;
  for (let changed = true; changed;) {
    changed = false;
    const add = (set, id) => { if (!set.has(id)) { set.add(id); changed = true; } };
    const open = (def) => eraOf(def) <= era && (!def.techReq || known.has(def.techReq));
    for (const b of buildings) if (open(b)) add(built, b.id);
    for (const u of units) {
      const animals = campaign ? Object.keys(livestockNeed(u.id) || {}) : [];
      if (open(u) && built.has(u.trainBuilding) && animals.every((k) => known.has(LIVESTOCK[k].tech))) add(trained, u.id);
    }
    for (const t of techs) {
      if (ERA_INDEX.get(t.eraId) <= era && t.prereqs.every((p) => known.has(p)) && (t.buildings || []).every((b) => built.has(b))) add(known, t.id);
    }
    if (era < LAST_PLAYABLE_ERA && ageGate({ eraIndex: era, unlockedTechs: [...known] })) { era++; changed = true; }
  }
  return { known, built, trained, era };
}

describe('unlock paths up to the last playable age', () => {
  const modes = {
    campaign: [campaignTechs, (f) => campaignAgeGate(f).ok, true],
    // Technologies only the campaign has (animals) are left out: see the campaign-only test below.
    'local match': [CIV_TECHS, (f) => checkEraTechGate(f, CIV_ERAS[f.eraIndex + 1]).ok, false],
  };
  for (const [mode, [techs, gate, campaign]] of Object.entries(modes)) {
    test(mode + ': every technology, building and unit can be reached', () => {
      const r = reachable(techs, gate, campaign);
      const ids = new Set(techs.map((t) => t.id));
      const missing = (list, got) => list.filter((d) => (!d.techReq || ids.has(d.techReq)) && !got.has(d.id)).map((d) => d.id);
      expect(r.era).toBe(LAST_PLAYABLE_ERA);
      expect(techs.filter((t) => ERA_INDEX.get(t.eraId) <= LAST_PLAYABLE_ERA && !r.known.has(t.id)).map((t) => t.id)).toEqual([]);
      expect(missing(buildings, r.built)).toEqual([]);
      expect(missing(units, r.trained)).toEqual([]);
    });
  }

  test('only the animal pen needs a technology that local matches do not have', () => {
    const ids = new Set(CIV_TECHS.map((t) => t.id));
    expect([...buildings, ...units].filter((d) => d.techReq && !ids.has(d.techReq)).map((d) => d.id)).toEqual(['animal_pen']);
  });

  test('from the Bronze Age on everything needs a technology', () => {
    expect([...buildings, ...units].filter((d) => eraOf(d) > 0 && !d.techReq).map((d) => d.id)).toEqual([]);
  });

  test('every unit has pixel art in the last playable age', () => {
    expect(units.filter((u) => !personKindFor(u.id, 2, LAST_PLAYABLE_ERA)).map((u) => u.id)).toEqual([]);
  });

  test('a building that trains has somebody to train, and the unit names it as its place', () => {
    const ids = new Set(units.map((u) => u.id));
    // The Monastery heals and houses scholars before it trains monks.
    const empty = buildings.filter((b) => b.trainsUnits?.length && !(b.healAuraRadius > 0) && !b.trainsUnits.some((u) => ids.has(u)));
    expect(empty.map((b) => b.id)).toEqual([]);
    const byId = new Map(buildings.map((b) => [b.id, b]));
    for (const u of units) expect(byId.get(u.trainBuilding)?.trainsUnits || [], u.id).toContain(u.id);
  });
});

const campaign = (opts = {}) => Game.create({ scenario: 'human_history_10k', seed: 5, rivals: 1, ...opts }).state;
const allTechs = (last) => campaignTechs.filter((t) => ERA_INDEX.get(t.eraId) <= last).map((t) => t.id);

describe('a new match ends with the last playable age', () => {
  test('campaign: neither discoveries nor the calendar go further, also after a reload', () => {
    const fresh = campaign();
    expect(lastEraIndex(fresh)).toBe(LAST_PLAYABLE_ERA);
    const state = Game.deserialize(new Game(fresh).serialize()).state;
    expect(lastEraIndex(state)).toBe(LAST_PLAYABLE_ERA);
    const f = getCivFaction(state, 1);
    f.eraIndex = LAST_PLAYABLE_ERA;
    f.unlockedTechs = allTechs(LAST_PLAYABLE_ERA);
    state.history10k.historicalYear = ERA_START_YEAR[LAST_PLAYABLE_ERA];
    for (let i = 0; i < 100; i++) advanceHistoryYear(state);
    expect(state.history10k.historicalYear).toBeLessThan(ERA_START_YEAR[LAST_PLAYABLE_ERA + 1]);
    expect(advanceCivEra(state, 1, { free: true })).toMatchObject({ ok: false, reason: 'max_era' });
  });

  test('an older save keeps all its ages', () => {
    const state = campaign();
    delete state.history10k.lastEra;
    const f = getCivFaction(state, 1);
    f.eraIndex = LAST_PLAYABLE_ERA;
    expect(advanceCivEra(state, 1, { free: true })).toMatchObject({ ok: true, eraIndex: LAST_PLAYABLE_ERA + 1 });
  });

  test('local match: later ages and their technologies are refused', () => {
    const { state } = createLanMatch({ seats: [{ factionId: 1 }, { factionId: 2 }] });
    const f = getCivFaction(state, 1);
    f.eraIndex = LAST_PLAYABLE_ERA;
    f.unlockedTechs = CIV_TECHS.filter((t) => ERA_INDEX.get(t.eraId) <= LAST_PLAYABLE_ERA).map((t) => t.id);
    expect(advanceCivEra(state, 1, { free: true }).reason).toBe('max_era');
    const later = CIV_TECHS.find((t) => ERA_INDEX.get(t.eraId) === LAST_PLAYABLE_ERA + 1);
    expect(startCivResearch(state, 1, later.id).reason).toBe('era_locked');
  });

  test('skirmish: starts in the last playable age and locks units by technology', () => {
    const state = new Game(campaign()).state;
    expect(applyCivSkirmishPreset(state, 'highland_crossroads').ok).toBe(true);
    const f = getCivFaction(state, 1);
    expect(f.eraIndex).toBe(LAST_PLAYABLE_ERA);
    expect(lastEraIndex(state)).toBe(LAST_PLAYABLE_ERA);
    Object.assign(f.stockpile, { food: 5000, wood: 5000, iron: 5000, gold: 5000 });
    const barracks = state.civBuildings.find((b) => b.factionId === 1 && b.typeId === 'barracks');
    expect(trainCivUnit(state, barracks.id, 'pikeman')).toMatchObject({ ok: false, reason: 'tech_locked', tech: 'phalanx_pikes' });
    expect(trainCivUnit(state, barracks.id, 'champion').reason).toBe('era_locked');
    f.unlockedTechs.push('phalanx_pikes');
    expect(trainCivUnit(state, barracks.id, 'pikeman').ok).toBe(true);
    expect(trainCivUnit(state, barracks.id, 'war_chariot').reason).toBe('wrong_building');
    applyCivSkirmishPreset(state, 'mass_war_arena');
    expect(lastEraIndex(state)).toBe(Infinity);
  });

  test('the ram is trained at the Siege Workshop, the General at the Barracks', () => {
    const state = campaign();
    const f = getCivFaction(state, 1);
    f.eraIndex = 2;
    f.unlockedTechs = allTechs(2);
    f.stockpile = { food: 9000, wood: 9000, stone: 9000, iron: 9000, gold: 9000 };
    const at = (typeId, x) => placeCivBuilding(state, { factionId: 1, typeId, x, y: 20, completed: true });
    placeCivBuilding(state, { factionId: 1, typeId: 'adobe_house', x: 30, y: 30, completed: true });
    expect(trainCivUnit(state, at('siege_workshop', 20).id, 'battering_ram')).toMatchObject({ ok: true });
    expect(trainCivUnit(state, at('barracks', 26).id, 'general')).toMatchObject({ ok: true });
  });
});

test('skirmish: the rival farms, works again under siege and fields Iron Age soldiers', () => {
  const game = Game.create({ scenario: 'human_history_10k', seed: 1 });
  game.civLoadSkirmishPreset({ presetId: 'highland_crossroads' });
  const s = game.state;
  const seen = new Set();
  for (let i = 0; i < 30000 && !s.civVictory; i++) {
    game.step();
    if (i % 100 === 0) for (const u of s.civUnits) if (u.factionId === 2) seen.add(u.typeId);
  }
  const later = [...seen].filter((id) => !units.some((u) => u.id === id));
  expect(later).toEqual([]);
  expect([...seen].some((id) => units.find((u) => u.id === id).eraMin === LAST_PLAYABLE_ERA)).toBe(true);
  expect(s.map.tiles.some((t) => t.farmland?.factionId === 2)).toBe(true);
}, 60000);

describe('conquest is the only victory before the last age', () => {
  test('land and wonders win nothing, the fall of the rival does', () => {
    const state = campaign();
    const rival = state.civFactions.find((f) => f.id !== 1);
    for (const id of ['wonder_pyramids', 'wonder_colossus', 'wonder_colosseum', 'wonder_terracotta_army']) {
      placeCivBuilding(state, { factionId: 1, typeId: id, x: 20, y: 20, completed: true });
    }
    const owners = state.civTerritory?.owners ?? state.civTerritory;
    if (owners?.fill) owners.fill(1);
    evaluateCivVictory(state);
    expect(state.civVictory ?? null).toBeNull();
    const uncapped = structuredClone(state); // the same position does win without the limit
    delete uncapped.history10k.lastEra;
    evaluateCivVictory(uncapped);
    expect(uncapped.civVictory).toMatchObject({ winnerFactionId: 1 });
    expect(uncapped.civVictory.victoryType).not.toBe('conquest');
    const goals = getCivScenarioObjectives(state, 1).map((o) => o.id);
    expect(goals).toContain('victory_conquest');
    expect(goals.filter((id) => /wonder|singularity|economic/.test(id))).toEqual([]);
    expect(computeVictoryPaths(state, getCivFaction(state, 1)).paths.map((p) => p.id)).toEqual(['conquest']);
    rival.defeatedTick = state.tick;
    evaluateCivVictory(state);
    expect(state.civVictory).toMatchObject({ winnerFactionId: 1, victoryType: 'conquest' });
  });
});
