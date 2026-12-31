// Protects campaign material research billing/exclusivity/timing, settlement discovery gates and one-time migration of old saves.
// Covers campaignResearch.js, civTick.js and wildernessMap.js.
import { expect, test } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { getCivFaction } from '../js/simulation/civ/units/civUnits.js';
import { tickCivRts } from '../js/simulation/civ/world/civTick.js';
import { campaignTechs } from '../js/config/civ/campaignResearch.js';
import { advanceHistoryYear } from '../js/simulation/world/wildernessMap.js';
import { researchHistoryTech } from '../js/simulation/progression/history10kProgression.js';

function setup() {
  const g = Game.create({ scenario: 'human_history_10k', seed: 1 });
  const s = g.state;
  return { g, s, f: getCivFaction(s, 1) };
}
function advance(s, ticks) {
  for (let i = 0; i < ticks; i++) { s.tick++; tickCivRts(s); }
}

test('campaign material research charges once, is exclusive and completes on time without Ideas', () => {
  const { g, s, f } = setup();
  expect(g.civTrain(s.civBuildings[0].id, 'spearman').reason).toBe('wrong_building');
  s.civBuildings.push({ ...s.civBuildings[0], id: 799, typeId: 'barracks', trainQueue: [] });
  expect(g.civTrain(799, 'spearman').reason).toBe('tech_locked');
  s.civBuildings.pop();
  const stone = f.stockpile.stone;
  expect(g.civResearch('flint_tools').ok).toBe(true);
  expect(f.stockpile.stone).toBe(stone - 20);
  const paid = { ...f.stockpile };
  expect(g.civResearch('fire_hearths').reason).toBe('research_busy');
  expect(f.stockpile).toEqual(paid);
  advance(s, f.activeResearch.required - 1);
  expect(f.unlockedTechs).not.toContain('flint_tools');
  advance(s, 1);
  expect(f.unlockedTechs).toContain('flint_tools');
  expect(f.stockpile.science).toBe(0);
  expect(g.civResearch('flint_tools').reason).toBe('already_unlocked');
  expect(g.civResearch('stone_axes').reason).toBe('missing_building');
  expect(g.civResearch('irrigation_canals').reason).toBe('era_locked');
  expect(g.civResearch('bronze_metallurgy').reason).toBe('missing_prereq');
});

test('settlement gates and discoveries lead to Bronze, not elapsed years or Chronicle purchases', () => {
  const { g, s, f } = setup();
  s.civRaid = { at: Infinity, id: 0, alert: 0 }; // no predators: this test counts villagers
  for (let i = 0; i < 25; i++) advanceHistoryYear(s);
  expect(s.history10k.historicalYear).toBeLessThan(-3000);
  expect(researchHistoryTech(s, 'slash_and_burn').ok).toBe(false);
  Object.assign(f.stockpile, { food: 1000, wood: 1000, stone: 1000 });
  function finish(id) {
    expect(g.civResearch(id).ok).toBe(true);
    advance(s, f.activeResearch.required);
    expect(f.unlockedTechs).toContain(id);
  }
  finish('flint_tools');
  // Assign 3 villagers to gather/build so worker-task prerequisites are satisfied
  for (let i = 0; i < 3 && i < s.civUnits.length; i++) s.civUnits[i].action = 'gather';
  finish('fire_hearths');
  finish('woven_baskets');
  expect(g.civResearch('domestication_and_plow').reason).toBe('missing_building');
  const camp = { ...s.civBuildings[0], id: 800, typeId: 'lumber_camp', completed: false };
  s.civBuildings.push(
    camp,
    { ...camp, id: 801, typeId: 'granary', completed: true },
    { ...camp, id: 802, typeId: 'storage_pit', completed: true },
    { ...camp, id: 803, typeId: 'barracks', completed: true },
  );
  expect(g.civResearch('stone_axes').reason).toBe('missing_building');
  camp.completed = true;
  expect(g.civResearch('stone_axes').reason).toBe('missing_population');
  for (let i = 0; i < 5; i++) s.civUnits.push({ ...s.civUnits[0], id: 900 + i });
  // Army gate check before training soldiers
  expect(g.civResearch('tribal_spears').reason).toBe('missing_army');
  for (let i = 0; i < 4; i++) s.civUnits.push({ ...s.civUnits[0], id: 950 + i, typeId: 'clubman', action: 'idle' });
  expect(g.civResearch('tribal_spears').ok).toBe(true);
  advance(s, f.activeResearch.required);
  for (const id of ['stone_axes', 'domestication_and_plow', 'pottery_kilns', 'horse_taming', 'wheel_and_chariotry', 'bronze_metallurgy']) finish(id);
  expect(f.eraIndex).toBe(1);
  expect(s.history10k.eraId).toBe('bronze_iron_age');
  expect(s.history10k.unlockedTechs).toContain('wheel_and_dirt_track');
  expect(s.history10k.chronicle.filter(e => e.techId === 'bronze_metallurgy')).toHaveLength(1);
}, 30000);

test('old discoveries migrate once, with no charge or loss of ongoing progress', () => {
  const { s, f } = setup();
  s.history10k.unlockedTechs = ['slash_and_burn'];
  f.activeResearch = { techId: 'flint_tools', progress: 12, required: 50 };
  const wood = f.stockpile.wood;
  advance(s, 2);
  expect(f.unlockedTechs).toEqual(['fire_hearths']);
  expect(f.activeResearch.progress).toBe(14);
  expect(f.stockpile.wood).toBe(wood);
});

test('skirmish overlay keeps science prices; all campaign costs exclude science', () => {
  const { g, s, f } = setup();
  s.civRts = { activeSkirmishPreset: 'test' };
  expect(g.civResearch('flint_tools').reason).toBe('insufficient_resources');
  f.stockpile.science = 25;
  expect(g.civResearch('flint_tools').ok).toBe(true);
  expect(f.stockpile.science).toBe(0);
  for (const t of campaignTechs) {
    expect(t.cost.science).toBeUndefined();
    expect(t.durationDays).toBeGreaterThan(0);
  }
});
