// Protects gate passability during pathfinding/smoothing, river blocking unless bridged and cached detour snapping.
// Covers civPathfinder.js.
import { expect, test } from 'bun:test';
import { findCivUnitPath, getCivPathStats } from '../js/simulation/civ/units/civPathfinder.js';

function world(battleLab = false) {
  return {
    history10k: { enabled: true },
    civRts: { battleLab },
    civBuildings: [],
    map: { width: 24, height: 10, tiles: Array.from({ length: 240 }, () => ({})) },
  };
}

function river(state) {
  for (let y = 0; y < 10; y++) state.map.tiles[y * 24 + 14].water = true;
}

const wall = { x: 6, y: 2, w: 2, h: 6, hp: 10, completed: true };

for (const battleLab of [false, true]) {
  const mode = battleLab ? 'Battle Lab' : 'campaign';
  test(mode + `: clear lines bypass maxNodes but respect the tick budget`, () => {
    const state = world(battleLab);
    const route = () => findCivUnitPath(state, 1, 5, 21.75, 5, { maxNodes: 16 });
    expect(route()).toEqual([{ x: 21.75, y: 5 }]);
    expect(route()).toEqual([{ x: 21.75, y: 5 }]);
    const { budgetUsed, budgetLimit } = getCivPathStats(state);
    expect(budgetUsed).toBe(battleLab ? 1 : 2);
    for (let i = budgetUsed; i < budgetLimit; i++) {
      findCivUnitPath(state, i % 10, Math.floor(i / 10), 22, 8);
    }
    expect(findCivUnitPath(state, 1, 5, 20, 5).deferred).toBe(true);
  });

  test(mode + `: walls cause detours, except at the start and goal`, () => {
    const state = world(battleLab);
    state.civBuildings.push(wall);
    const path = findCivUnitPath(state, 1, 5, 16, 5);
    expect(path.length).toBeGreaterThan(1);
    expect(path.at(-1)).toEqual({ x: 16, y: 5 });
    expect(findCivUnitPath(state, 6, 5, 16, 5)).toEqual([{ x: 16, y: 5 }]);
    expect(findCivUnitPath(state, 16, 5, 6, 5)).toEqual([{ x: 6, y: 5 }]);
  });
}

test('the grid checks unfinished gates; smoothing still sees completed open gates', () => {
  function cross(changes) {
    const state = world();
    state.civBuildings.push({ ...wall, typeId: 'wall_gate', y: 0, h: 10, factionId: 1, ...changes });
    return findCivUnitPath(state, 1, 5, 11, 5, { factionId: 2 });
  }
  expect(cross({ completed: false })).toEqual([]);
  expect(cross({ committed: false })).toEqual([{ x: 11, y: 5 }]);
  expect(cross({ gateMode: 'locked' })).toEqual([]);
  expect(cross({ gateMode: 'auto' })).toEqual([]);
  expect(cross({ gateMode: 'open' })).toEqual([
    { x: 1.25, y: 5.25 }, { x: 11.25, y: 5.25 }, { x: 11, y: 5 },
  ]);
});

test('a river blocks the direct path unless bridged', () => {
  const state = world();
  river(state);
  expect(findCivUnitPath(state, 1, 5, 16, 5)).toEqual([]);
  const bridged = world();
  river(bridged);
  bridged.splineNet = {
    nodes: [{ id: 1, x: 13, y: 5 }, { id: 2, x: 16, y: 5 }],
    segments: [{ fromNodeId: 1, toNodeId: 2, isBridge: true }],
  };
  expect(findCivUnitPath(bridged, 1, 5, 16, 5)).toEqual([{ x: 16, y: 5 }]);
});

test('a cached detour must not append the unreachable destination after a snap', () => {
  const state = world();
  river(state);
  state.civBuildings.push(wall);
  const route = () => findCivUnitPath(state, 1, 5, 16, 5, { snapToReachable: true });
  const cold = route();
  expect(cold.length).toBeGreaterThan(1);
  expect(cold.at(-1)).toEqual({ x: 13.25, y: 5.25 });
  expect(route()).toEqual(cold);
});

test('naval snap is independent of a cached unsnapped order to shore', () => {
  const state = world();
  for (const tile of state.map.tiles) tile.water = true;
  state.map.tiles[5 * 24 + 16].water = false;
  const route = (snapToReachable) => findCivUnitPath(state, 1, 5, 16, 5, { domain: 'naval', snapToReachable });
  expect(route(false)).toEqual([{ x: 16, y: 5 }]);
  expect(route(true)).toEqual([{ x: 16.5, y: 4.5 }]);
});

test('campaign smoothing uses the exact start even after a search from the same tile', () => {
  const state = world();
  state.civBuildings.push({ ...wall, y: 5, w: 1, h: 1 });
  const direct = [{ x: 11, y: 6 }];
  const detour = [{ x: 7.25, y: 4.25 }, ...direct];
  expect(findCivUnitPath(state, 1, 3, 11, 6)).toEqual(direct);
  expect(findCivUnitPath(state, 1, 3.99, 11, 6)).toEqual(detour);
  expect(findCivUnitPath(state, 1, 3, 11, 6)).toEqual(direct);
});

test('exact corners and off-map endpoints preserve campaign footing', () => {
  const state = world();
  expect(findCivUnitPath(state, 9, 9, 1, 1)).toEqual([{ x: 1, y: 1 }]);
  expect(findCivUnitPath(state, -1, 1, 22, 1)).toEqual([{ x: 0.25, y: 1.25 }, { x: 22, y: 1 }]);
  expect(findCivUnitPath(state, 1, 1, 25, 1)).toEqual([{ x: 23.25, y: 1.25 }]);
});

test('short campaign step (<= 2.5 tiles) detours around a completed wall', () => {
  const state = world();
  state.civBuildings.push({ id: 9, factionId: 1, typeId: 'palisade_wall', x: 10, y: 5, w: 1, h: 1, hp: 250, maxHp: 250, committed: true, completed: true });
  const path = findCivUnitPath(state, 9.5, 5.5, 11.5, 5.5);
  expect(path.length).toBeGreaterThan(1);
  expect(path.some((wp) => wp.y !== 5.5)).toBe(true);
});
