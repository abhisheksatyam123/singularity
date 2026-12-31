// Protects faction road counting across reloads (including spline roads) and rival road construction pricing.
// Covers game.js, campaignResearch.js and campaignRival.js.
import { test, expect } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { campaignResearchStatus, campaignTechById } from '../js/config/civ/campaignResearch.js';
import { runCivAiFaction } from '../js/simulation/civ/ai/campaignRival.js';

const tech = campaignTechById.get('paved_stone_roads');
const roadsLine = (state, faction) => campaignResearchStatus(state, faction, tech).checklist
  .map((c) => c.label ?? c.message ?? c).map(String).find((m) => m.startsWith('Build roads'))
  ?? campaignResearchStatus(state, faction, tech).missing.find((m) => m.startsWith('Build roads'));
const world = () => {
  const game = Game.create({ scenario: 'human_history_10k', seed: 1, rivals: 1 });
  const [player, rival] = game.state.civFactions;
  for (const f of [player, rival]) Object.assign(f, { eraIndex: 2 });
  const cc = game.state.civBuildings.find((b) => b.factionId === 1 && b.typeId === 'civic_center');
  return { game, state: game.state, player, rival, cc };
};

test('the road tool counts: the player lays ten tiles and the condition is met, and survives a reload', () => {
  const { game, state, player, rival, cc } = world();
  expect(roadsLine(state, player)).toBe('Build roads: 0/10 tiles (road tool in the Build menu)');
  expect(game.buildRoad(cc.x - 4, cc.y + 9, cc.x - 2, cc.y + 9).ok).toBe(true);
  expect(roadsLine(state, player)).toBe('Build roads: 3/10 tiles (road tool in the Build menu)');
  expect(game.buildRoad(cc.x - 1, cc.y + 9, cc.x + 6, cc.y + 9).ok).toBe(true);
  expect(campaignResearchStatus(state, player, tech).missing.some((m) => m.startsWith('Build roads'))).toBe(false);
  expect(campaignResearchStatus(state, rival, tech).missing.some((m) => m.startsWith('Build roads'))).toBe(true); // not the rival's roads
  const loaded = Game.deserialize(game.serialize()).state;
  expect(campaignResearchStatus(loaded, loaded.civFactions[0], tech).missing.some((m) => m.startsWith('Build roads'))).toBe(false);
});

test('a spline road of the faction counts once, another faction\'s does not', () => {
  const { game, state, player, rival, cc } = world();
  const line = [{ x: cc.x - 5.5, y: cc.y + 9.5 }, { x: cc.x + 0.5, y: cc.y + 9.5 }];
  expect(game.buildUnifiedSplineRoad(line, { factionId: 1 }).ok).toBe(true);
  game.buildUnifiedSplineRoad(line, { factionId: 1 }); // drawn twice
  expect(roadsLine(state, player)).toBe('Build roads: 7/10 tiles (road tool in the Build menu)');
  expect(roadsLine(state, rival)).toBe('Build roads: 0/10 tiles (road tool in the Build menu)');
});

test('a rival lays its own road at the price the tool charges, and it survives a reload', () => {
  const { game, state, player, rival } = world();
  // Everything before Iron, and every Iron technology that needs no road, so Paved Stone Roads is next.
  for (const t of campaignTechById.values()) {
    const early = t.eraId === 'stone_age' || t.eraId === 'bronze_age';
    const waitsForRoads = t.id === 'paved_stone_roads' || t.prereqs.includes('paved_stone_roads');
    if (early || (t.eraId === 'iron_classical' && !waitsForRoads)) rival.unlockedTechs.push(t.id);
  }
  Object.assign(rival.stockpile, { wood: 500, stone: 500 });
  const before = { gold: rival.stockpile.gold };
  runCivAiFaction(state, rival, { force: true });
  const tiles = state.map.tiles.filter((t) => t.civRoadFaction === rival.id);
  expect(tiles.length).toBe(10);
  expect(rival.stockpile.gold).toBeLessThan(before.gold);
  expect(campaignResearchStatus(state, rival, tech).missing.some((m) => m.startsWith('Build roads'))).toBe(false);
  expect(campaignResearchStatus(state, player, tech).missing.some((m) => m.startsWith('Build roads'))).toBe(true);
  const loaded = Game.deserialize(game.serialize()).state;
  expect(loaded.map.tiles.filter((t) => t.civRoadFaction === rival.id).length).toBe(10);
});

test('games without technology locks are as they were', () => {
  const { game, state, player, cc } = world();
  delete state.history10k.techLocks;
  game.buildRoad(cc.x - 5, cc.y + 9, cc.x + 6, cc.y + 9);
  expect(campaignResearchStatus(state, player, tech).missing).toContain('Build roads: 0/10');
});
