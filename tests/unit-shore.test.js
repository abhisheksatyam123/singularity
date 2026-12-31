// Protects short-order inlet detours against stale waypoints, walkable 1-tile banks and clean termination for unreachable goals.
// Covers civUnits.js and tileWater.js.
import { expect, test } from 'bun:test';
import { tickCivUnits } from '../js/simulation/civ/units/civUnits.js';
import { isDryFooting } from '../js/simulation/civ/units/tileWater.js';

function walk(wet, start, end, waypoints = null) {
  const u = { id: 1, factionId: 1, typeId: 'villager', role: 'civilian', hp: 30, playerOrdered: true,
    x: start[0], y: start[1], targetX: end[0], targetY: end[1], action: 'walk', waypoints };
  const map = { width: 24, height: 24, tiles: Array.from({ length: 576 }, (_, i) => ({ terrain: wet(i % 24, Math.floor(i / 24)) ? 'river' : 'grass' })) };
  const state = { map, history10k: { enabled: true }, civUnits: [u], tick: 0 };
  let farY = 0;
  while (u.action === 'walk' && ++state.tick < 1500) {
    tickCivUnits(state);
    expect(isDryFooting(map, u.x, u.y)).toBe(true);
    farY = Math.max(farY, u.y);
  }
  expect(u.action).toBe('idle');
  return { u, farY };
}

test('short order detours around a long inlet even with stale direct waypoints', () => {
  const { u, farY } = walk((x, y) => x === 10 && y < 16, [9.25, 8], [11.25, 8], [{ x: 11.25, y: 8 }]);
  expect(farY).toBeGreaterThanOrEqual(16);
  expect(u.x).toBe(11.25);
  expect(u.y).toBe(8);
});

test('one tile bank remains walkable to the edge', () => {
  const { u } = walk((x, y) => y !== 8, [2.25, 8.25], [21.5, 8.5]);
  expect(Math.floor(u.x)).toBe(21);
});

test('disconnected orders end without walking into the river', () => {
  const { u } = walk(x => x === 10, [5.25, 8], [18, 8]);
  expect(u.x).toBe(5.25);
  expect(u.playerOrdered).toBe(false);
});
