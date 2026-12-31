// Protects units and gatherers from getting stuck on shoreline corners.
// Covers civUnits.js and civTick.js.
import { test, expect } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { issueUnitOrder } from '../js/simulation/civ/units/civUnits.js';

// Reproduces a villager found in a match standing at (33.501, 89.99996): the next step towards its first
// waypoint (up and left) clipped the water tile below, and planning again gave the same step for ever.
test('a unit at a shore corner gets away', () => {
  const state = Game.create({ scenario: 'human_history_10k', seed: 1 }).state;
  const unit = state.civUnits.find((u) => u.typeId === 'villager');
  const cx = Math.round(unit.x) + 6;
  const cy = Math.round(unit.y);
  for (let dy = -6; dy <= 6; dy++) {
    for (let dx = -6; dx <= 6; dx++) {
      const t = state.map.tiles[(cy + dy) * state.map.width + cx + dx];
      Object.assign(t, { terrain: 'grass', water: false, isWater: false, trees: 0 });
    }
  }
  for (const [dx, dy] of [[-1, 0], [-1, -1], [0, 0]]) state.map.tiles[(cy + dy) * state.map.width + cx + dx].terrain = 'water';
  Object.assign(unit, { x: cx + 0.501, y: cy - 0.00004 });
  issueUnitOrder(state, [unit.id], { type: 'move', x: cx - 0.5 + 0.001, y: cy - 3 });
  unit.waypoints = [{ x: cx + 0.25, y: cy - 0.75 }, { x: cx - 0.499, y: cy - 3 }];
  const start = { x: unit.x, y: unit.y };
  for (let i = 0; i < 200; i++) issueOrStep(state);
  expect(Math.hypot(unit.x - start.x, unit.y - start.y)).toBeGreaterThan(1.5);
});

import { tickCivRts } from '../js/simulation/civ/world/civTick.js';
function issueOrStep(state) { state.tick++; tickCivRts(state); }

test('a gatherer at a shore corner gets away too', () => {
  const state = Game.create({ scenario: 'human_history_10k', seed: 1 }).state;
  const unit = state.civUnits.find((u) => u.typeId === 'villager');
  const cx = Math.round(unit.x) + 6;
  const cy = Math.round(unit.y);
  for (let dy = -6; dy <= 6; dy++) {
    for (let dx = -6; dx <= 6; dx++) {
      const t = state.map.tiles[(cy + dy) * state.map.width + cx + dx];
      Object.assign(t, { terrain: 'grass', water: false, isWater: false, trees: 0 });
    }
  }
  for (const [dx, dy] of [[-1, 0], [-1, -1], [0, 0]]) state.map.tiles[(cy + dy) * state.map.width + cx + dx].terrain = 'water';
  const node = { id: state.nextCivId++, type: 'stone', x: cx - 0.5, y: cy - 4, amount: 100, maxAmount: 100 };
  state.civResources.push(node);
  issueUnitOrder(state, [unit.id], { type: 'gather', resourceId: node.id });
  Object.assign(unit, { x: cx + 0.501, y: cy - 0.00004, targetX: null, targetY: null, gatherPath: { key: Math.floor(node.x) + ',' + Math.floor(node.y), wps: [{ x: cx + 0.25, y: cy - 0.75 }, { x: cx - 0.5, y: cy - 4 }] } });
  const start = { x: unit.x, y: unit.y };
  for (let i = 0; i < 200; i++) issueOrStep(state);
  expect(Math.hypot(unit.x - start.x, unit.y - start.y)).toBeGreaterThan(1.5);
});
