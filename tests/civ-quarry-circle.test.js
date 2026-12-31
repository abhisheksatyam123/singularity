// Protects building a quarry from wood when stone is exhausted, build menu price parity and legacy save compatibility.
// Covers techGates.js, civMining.js and startBuild.js.
import { test, expect } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { campaignBuildCost } from '../js/simulation/civ/progression/techGates.js';
import { CIV_BUILDING_BY_ID } from '../js/config/civ/civUnits.js';
import { ensureQuarryResources, getQuarryMinerals } from '../js/simulation/civ/economy/civMining.js';
import { createStartBuild } from '../js/ui/hud/civ/startBuild.js';

const quarry = CIV_BUILDING_BY_ID.quarry_camp;
const setup = () => {
  const game = Game.create({ scenario: 'human_history_10k', seed: 1 });
  const state = game.state;
  const player = state.civFactions[0];
  Object.assign(player, { eraIndex: 1, unlockedTechs: ['bronze_metallurgy'] });
  Object.assign(player.stockpile, { wood: 140, stone: 0 });
  state.civResources = state.civResources.filter((r) => r.type !== 'stone');
  const builders = state.civUnits.filter((u) => u.typeId === 'villager').map((u) => u.id);
  const cc = state.civBuildings.find((b) => b.typeId === 'civic_center');
  let spot = null;
  for (let dy = -12; dy <= 12 && !spot; dy++) {
    for (let dx = -12; dx <= 12 && !spot; dx++) {
      if (game.civBuild('quarry_camp', cc.x + dx, cc.y + dy, { dryRun: true, builderIds: builders }).ok) spot = [cc.x + dx, cc.y + dy];
    }
  }
  return { game, state, player, builders, spot };
};

test('with no stone anywhere a quarry can still be built from wood, and gives stone again', () => {
  const { game, state, player, builders, spot } = setup();
  expect(campaignBuildCost(state, player, quarry)).toEqual({ wood: 140 });
  expect(game.civBuild('quarry_camp', ...spot, { dryRun: true, builderIds: builders }).cost).toEqual({ wood: 140 });
  expect([player.stockpile.wood, player.stockpile.stone]).toEqual([140, 0]); // looking and backing out costs nothing
  const res = game.civBuild('quarry_camp', ...spot, { builderIds: builders });
  expect(res.ok).toBe(true);
  expect([player.stockpile.wood, player.stockpile.stone]).toEqual([0, 0]);
  res.building.completed = true;
  ensureQuarryResources(state);
  expect(state.civResources.some((r) => r.kind === 'quarry' && r.type === 'stone')).toBe(true);
});

test('the build menu shows and checks the price the game charges', () => {
  const { game, player } = setup();
  const start = createStartBuild({ game, getPlayerFaction: () => player, refresh() {} });
  expect(start('quarry_camp')).toBe(true);
  player.stockpile.wood = 139;
  expect(start('quarry_camp')).toBe(false);
});

test('old games keep the old price', () => {
  const { state, player } = setup();
  delete state.history10k.techLocks;
  expect(campaignBuildCost(state, player, quarry)).toEqual({ wood: 100, stone: 40 });
});

test('a country with no iron or gold left still gets a trickle, so their technologies stay payable', () => {
  const { game, state, builders, spot } = setup();
  state.civResources = state.civResources.filter((r) => r.type !== 'iron' && r.type !== 'gold');
  for (const t of state.map.tiles) delete t.deposit;
  const b = game.civBuild('quarry_camp', ...spot, { builderIds: builders }).building;
  b.completed = true;
  expect(getQuarryMinerals(state, b)).toEqual(expect.arrayContaining(['stone', 'iron', 'gold']));
  delete state.history10k.techLocks;
  expect(getQuarryMinerals(state, b)).toEqual(['stone']);
});
