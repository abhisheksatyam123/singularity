// Protects player move orders from full-basket hijacking, automatic forager stopping at capacity and partial-delivery waiting/resuming.
// Covers civUnits.js and civGathering.js.
import { test, expect } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { issueUnitOrder, tickCivUnits } from '../js/simulation/civ/units/civUnits.js';
import { tickCivGathering } from '../js/simulation/civ/economy/civGathering.js';

function town() {
  const game = Game.create({ scenario: 'human_history_10k', seed: 1 });
  const s = game.state;
  const b = s.civBuildings.find(b => b.typeId === 'civic_center');
  const stock = s.civFactions[0].stockpile;
  Object.assign(stock, { food: 300, wood: 240, stone: 60 });
  const u = s.civUnits[2];
  s.civUnits = [u];
  const food = s.civResources.find(r => r.id === u.targetResourceId);
  const wood = s.civResources.find(r => r.type === 'wood');
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) { s.tick++; tickCivUnits(s); tickCivGathering(s); }
  };
  Object.assign(u, { x: b.x + 3.3, y: b.y + 2.6, action: 'haul', carryAmt: 10, carryType: 'food', storageBlocked: true });
  return { game, s, u, food, wood, stock, step };
}

test('a full basket cannot hijack a player move or pull the villager back after arrival', () => {
  const { s, u, step } = town();
  const x = u.x + 2, y = u.y;
  issueUnitOrder(s, [u.id], { type: 'move', x, y });
  step(100);
  expect(Math.hypot(u.x - x, u.y - y)).toBeLessThan(0.1);
  expect(u.action).toBe('idle');
  expect(u.carryAmt).toBe(10);
  expect(u.storageBlocked).toBeFalsy();
});

test('automatic foragers stop at capacity, switch to useful work and leave the centre', () => {
  const { s, u, stock, food, step } = town();
  const x = u.x, y = u.y;
  const amount = food.amount;
  step(70);
  expect(stock.food).toBe(300);
  expect(food.amount).toBe(amount);
  expect(s.civResources.find(r => r.id === u.targetResourceId)?.type).toBe('wood');
  expect(Math.hypot(u.x - x, u.y - y)).toBeGreaterThan(1);
  expect(u.storageBlocked).toBeFalsy();
  expect(s.civResources.filter(r => r.kind === 'bundle' && r.type === 'food').reduce((n,r) => n+r.amount, 0)).toBe(10);
});

test('partial delivery waits as idle, not hauling, and resumes when there is room', () => {
  const { s, u, food, stock, step } = town();
  stock.food = 297;
  u.playerOrdered = true;
  const before = s.civStats.resourcesGathered || 0;
  step(50);
  expect([stock.food, u.carryAmt, u.action]).toEqual([300, 7, 'idle']);
  expect(s.civStats.resourcesGathered - before).toBe(3);
  expect(u.targetResourceId).toBe(food.id);
  stock.food -= 50;
  step();
  expect([stock.food, u.carryAmt, u.action]).toEqual([257, 0, 'walk']);
  expect(s.civStats.resourcesGathered - before).toBe(10);
});

test('two workers share the last storage space without stripping extra berries', () => {
  const { s, u, food, stock, step } = town();
  stock.food = 296;
  Object.assign(u, { x: food.x, y: food.y, action: 'walk', carryAmt: 0, storageBlocked: false });
  s.civUnits.push({ ...u, id: 999 });
  const start = food.amount;
  step(280);
  expect(stock.food).toBe(300);
  expect(start - food.amount).toBeCloseTo(4, 6);
  expect(s.civUnits.some(v => v.storageBlocked || v.targetResourceId === food.id)).toBe(false);
});

test('when food and wood are full, mine stone; when all are full, stay available', () => {
  const { s, u, stock, step } = town();
  stock.wood = 500;
  u.carryAmt = 0;
  u.action = 'walk';
  step(3);
  expect(s.civResources.find(r => r.id === u.targetResourceId)?.type).toBe('stone');
  stock.stone = 300;
  step(3);
  expect(u.action).toBe('idle');
  expect(u.playerOrdered).toBe(false);
  stock.food -= 50;
  step(2);
  expect(s.civResources.find(r => r.id === u.targetResourceId)?.type).toBe('food');
});

test('loading a save with a Move overwritten by haul restores its destination', () => {
  const { game, s, u } = town();
  const x = u.x + 2, y = u.y;
  issueUnitOrder(s, [u.id], { type: 'move', x, y });
  Object.assign(u, { action: 'haul', storageBlocked: true });
  const loaded = Game.deserialize(game.serialize());
  for (let i = 0; i < 100; i++) loaded.step();
  const v = loaded.state.civUnits.find(v => v.id === u.id);
  expect(Math.hypot(v.x - x, v.y - y)).toBeLessThan(0.1);
  expect([v.action, v.carryAmt, v.storageBlocked]).toEqual(['idle', 10, false]);
});

test('a new wood order keeps its target and never converts excess food into wood', () => {
  const { s, u, stock, wood, step } = town();
  stock.food = 297;
  issueUnitOrder(s, [u.id], { type: 'gather', resourceId: wood.id });
  step(160);
  expect([u.targetResourceId, u.playerOrdered, u.action, u.carryType]).toEqual([wood.id, true, 'chop', 'wood']);
  expect(stock.food).toBe(300);
  expect(s.civResources.find(r => r.kind === 'bundle' && r.type === 'food')?.amount).toBe(7);
  stock.food -= 50;
  step(350);
  expect(stock.wood).toBeGreaterThan(240);
  expect(u.targetResourceId).toBe(wood.id);
  expect(stock.food).toBe(250);
});

test('an already stuck forager finishes a wood trip, then recovers the saved basket after spending', () => {
  const { game, u } = town();
  const loaded = Game.deserialize(game.serialize());
  const s = loaded.state, stock = s.civFactions[0].stockpile;
  const v = s.civUnits.find(v => v.id === u.id);
  for (let i = 0; i < 160; i++) loaded.step();
  expect(v.action).toBe('chop');
  expect(v.resumeGatherType).toBe('food');
  const bundle = s.civResources.find(r => r.kind === 'bundle');
  expect(bundle.amount).toBe(10);
  stock.food -= 50;
  for (let i = 0; i < 600 && stock.food === 250; i++) loaded.step();
  expect(stock.wood).toBe(250);
  expect(stock.food).toBe(260);
  expect(bundle.amount).toBeCloseTo(0, 6);
  expect(v.resumeGatherType).toBeNull();
});

test('overbooked carriers fill the last three slots and keep all remaining food', () => {
  const { s, u, stock, step } = town();
  stock.food = 297;
  s.civUnits.push({ ...u, id: 999 });
  const before = s.civStats.resourcesGathered || 0;
  step(3);
  expect(stock.food).toBe(300);
  expect(s.civStats.resourcesGathered - before).toBe(3);
  const baskets = s.civResources.filter(r => r.kind === 'bundle');
  expect(baskets.map(r => [r.type, r.amount])).toEqual([['food', 17]]);
  expect(s.civUnits.every(v => !v.storageBlocked && v.action === 'walk')).toBe(true);
});

test('a paused assignment counts for research, but a villager ordered away does not', () => {
  const { game, s, u, stock, step } = town();
  Object.assign(stock, { wood: 500, stone: 300 });
  s.civFactions[0].unlockedTechs = ['flint_tools'];
  step();
  expect(u.action).toBe('idle');
  expect(game.civResearch('fire_hearths').ok).toBe(true);
  s.civFactions[0].activeResearch = null;
  issueUnitOrder(s, [u.id], { type: 'move', x: u.x + 2, y: u.y });
  expect(game.civResearch('fire_hearths').reason).toBe('missing_workers');
});

test('setting down food beside a wood target cannot reserve extra wood space', () => {
  const { s, u, wood, stock, step } = town();
  stock.wood = 499;
  Object.assign(wood, { isTreeGrove: false, x: u.x, y: u.y });
  const other = { ...u, id: 999, carryAmt: 0, carryType: null };
  s.civUnits.push(other);
  issueUnitOrder(s, [u.id, other.id], { type: 'gather', resourceId: wood.id });
  step();
  expect(u.carryType).toBe('wood');
  expect(u.carryAmt).toBeGreaterThan(0);
  expect(other.carryAmt).toBe(0);
  expect(other.storageBlocked).toBe(true);
});
