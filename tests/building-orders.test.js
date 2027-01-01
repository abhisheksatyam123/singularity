// Direct building commands must survive new recruits, campaign growth, and a save/load without moving the spawn door.
import { expect, test } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { tickCampaignVillagerGrowth } from '../js/simulation/civ/economy/campaignCiv.js';
import { tickCivWonders } from '../js/simulation/civ/economy/civWonders.js';
import { clearProduction, garrisonUnit, placeCivBuilding, spawnCivUnit, tickCivUnits } from '../js/simulation/civ/units/civUnits.js';
import { findNearestTreeGrove } from '../js/simulation/civ/economy/civTrees.js';

function campaign() {
  const game = Game.create({ scenario: 'human_history_10k', seed: 7, rivals: 1 });
  const s = game.state;
  const cc = s.civBuildings.find(b => b.factionId === 1 && b.typeId === 'civic_center');
  const hut = s.civBuildings.find(b => b.factionId === 1 && b.typeId === 'mud_hut');
  const workers = s.civUnits.filter(u => u.factionId === 1 && u.typeId === 'villager');
  const stone = s.civResources.find(r => r.type === 'stone');
  const target = { x: stone.x, y: stone.y, resourceId: stone.id };
  return { game, s, cc, hut, workers, stone, target };
}

test('starting villagers gather from the chosen node; a new ground order replaces work and holds position', () => {
  const { game, s, cc, workers, stone, target } = campaign();
  const before = stone.amount;
  const rival = s.civUnits.find(u => u.factionId !== 1);
  const rivalTarget = rival.targetResourceId;
  const outsider = spawnCivUnit(s, { factionId: 1, typeId: 'clubman', x: 20, y: 20 });
  expect(game.civSetRallyPoint({ buildingId: cc.id, ...target })).toBe(true);
  expect(workers.length).toBe(5);
  expect(workers.every(u => u.targetResourceId === stone.id)).toBe(true);
  expect(rival.targetResourceId).toBe(rivalTarget);
  expect(outsider.action).toBe('idle');
  for (let i = 0; i < 180; i++) game.step();
  expect(stone.amount).toBeLessThan(before);
  expect(game.civSetRallyPoint(cc.id, cc.x + 3.5, cc.y + 5.5)).toBe(true);
  expect(cc.rallyPoint.resourceId).toBeUndefined();
  expect(workers.every(u => u.targetResourceId == null && u.holdSpot && !u.attackMove)).toBe(true);
  for (let i = 0; i < 240; i++) game.step();
  expect(workers.every(u => u.action === 'idle' && u.holdSpot && u.playerOrdered)).toBe(true);
});

test('resident and garrison orders exclude recruits; trained soldiers march, never mine', () => {
  const { game, s, cc, hut, workers, target } = campaign();
  const barracks = placeCivBuilding(s, { typeId: 'barracks', x: 30, y: 30, factionId: 1, completed: true });
  const recruit = workers[0];
  Object.assign(recruit, { action: 'enlist', insideBuildingId: barracks.id, enlistBuildingId: barracks.id });
  barracks.trainQueue.push({ recruitUnitId: recruit.id, typeId: 'clubman', arrived: true, remainingTicks: 1 });
  const guard = spawnCivUnit(s, { factionId: 1, typeId: 'clubman', x: hut.x, y: hut.y });
  expect(garrisonUnit(s, guard, hut)).toBe(true);
  expect(game.civSetRallyPoint({ buildingId: hut.id, ...target })).toBe(true);
  expect(hut.garrisonIds).toEqual([]);
  expect(guard.insideBuildingId).toBeNull();
  expect(guard.holdSpot).toBe(true);
  expect(workers.slice(1).every(u => u.targetResourceId === target.resourceId)).toBe(true);
  expect(recruit.action).toBe('enlist');
  expect(game.civSetRallyPoint({ buildingId: barracks.id, ...target })).toBe(true);
  tickCivUnits(s);
  expect(recruit.typeId).toBe('clubman');
  expect(recruit.targetResourceId).toBeNull();
  expect(recruit.targetX).toBe(target.x);
  expect(recruit.holdSpot).toBe(true);
  game.civSetRallyPoint(cc.id, 38, 39);
  expect(recruit.targetX).toBe(target.x);
  game.civSetRallyPoint(barracks.id, 40, 41);
  expect(recruit.targetX).toBe(40);
});

test('tree rally survives save/load, applies to growth and queued units and falls back to ground after depletion', () => {
  const { game, s, cc } = campaign();
  const g = findNearestTreeGrove(s, cc.x, cc.y, 40);
  const door = [cc.rallyX, cc.rallyY];
  expect(game.civSetRallyPoint({ buildingId: cc.id, x: g.tx, y: g.ty, treeTileX: g.tx, treeTileY: g.ty })).toBe(true);
  const id = cc.rallyPoint.resourceId;
  expect(id).toBeGreaterThan(0);
  const loaded = Game.deserialize(game.serialize()).state;
  const b = loaded.civBuildings.find(b => b.id === cc.id);
  expect(b.rallyPoint).toEqual({ x: g.tx, y: g.ty, resourceId: id });
  expect(loaded.civUnits.filter(u => u.producerBuildingId === b.id)).toHaveLength(5);
  expect(tickCampaignVillagerGrowth(loaded).spawned).toBe(1);
  const newcomer = loaded.civUnits.findLast(u => u.producerBuildingId === b.id);
  expect([newcomer.x, newcomer.y]).toEqual(door);
  expect(newcomer.targetResourceId).toBe(id);
  b.trainQueue.push({ typeId: 'villager', remainingTicks: 1 }, { typeId: 'villager', remainingTicks: 1 });
  tickCivUnits(loaded);
  expect(loaded.civUnits.at(-1).targetResourceId).toBe(id);
  loaded.civResources.find(r => r.id === id).amount = 0;
  tickCivUnits(loaded);
  expect(loaded.civUnits.at(-1)).toMatchObject({ targetResourceId: null, holdSpot: true, postX: g.tx, postY: g.ty });
});

test('automatic infantry production follows orders but capture clears the old owner’s rally', () => {
  const { game, s } = campaign();
  const wonder = placeCivBuilding(s, { typeId: 'wonder_terracotta_army', x: 30, y: 30, factionId: 1, completed: true });
  expect(game.civSetRallyPoint(wonder.id, 30, 41)).toBe(true);
  const [soldier] = tickCivWonders(s, 30).spawnedUnits;
  expect(soldier).toMatchObject({ producerBuildingId: wonder.id, targetX: 30, targetY: 41, holdSpot: true });
  clearProduction(wonder);
  expect(wonder.rallyPoint).toBeUndefined();
});
