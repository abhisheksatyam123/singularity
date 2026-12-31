// Protects land animal steering around inlets and pride pathing to shoreline kills without entering water.
// Covers civAnimals.js and civHerds.js.
import { test, expect } from 'bun:test';
import { stepToLand, isPassableLand } from '../js/simulation/civ/economy/civAnimals.js';
import { tickCivGame, killCivDeer } from '../js/simulation/civ/economy/civHerds.js';

function terrain(wet) {
  return { width: 24, height: 24, tiles: Array.from({ length: 576 }, (_, i) => ({ terrain: wet(i % 24, Math.floor(i / 24)) ? 'river' : 'grass' })) };
}

test('land animals turn around an inlet and reach dry ground just before water', () => {
  const map = terrain((x, y) => (x === 10 && y < 13) || x >= 15);
  const d = { x: 8, y: 10 };
  for (let i = 0; i < 500 && Math.hypot(14.3 - d.x, 10 - d.y) > 0.04; i++) {
    expect(stepToLand(map, d, 14.3, 10, 0.04)).toBe(true);
    expect(isPassableLand(map, d.x, d.y)).toBe(true);
  }
  expect(d.x).toBeCloseTo(14.3, 1);
  expect(d.y).toBeCloseTo(10, 1);
});

test('the pride reaches a shoreline kill and finishes eating', () => {
  const map = terrain((x, y) => y >= 13);
  const deer = { id: 1, species: 'deer', x: 12, y: 12.3, hp: 30, state: 'graze' };
  const pride = ['lion', 'lioness', 'lioness', 'cub', 'cub'].map((species, i) => ({
    id: i + 2, species, x: 9 + i, y: 9, homeX: 12, homeY: 10, herdId: 10, hp: 50,
    state: 'walk', timer: 1800, preyId: 1, rng: 17 + i, stamina: 100, stateTicks: 0, hunger: 7000,
  }));
  const state = { map, civGame: [deer, ...pride], tick: 1, nextCivId: 100, civResources: [], civBuildings: [], civUnits: [] };
  killCivDeer(state, deer, false);
  let ate = false;
  for (let i = 0; i < 1900; i++) {
    state.tick++;
    tickCivGame(state);
    if (pride.every(d => d.state === 'eat')) ate = true;
    expect(pride.every(d => d.y < 12.5)).toBe(true);
  }
  expect(ate).toBe(true);
  expect(pride.every(d => d.preyId == null)).toBe(true);
});
