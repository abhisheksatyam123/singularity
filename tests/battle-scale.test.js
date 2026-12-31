// Protects warm registry updates on reinforcement, ranged retargeting of doomed enemies, gatehouse shortlists and dynamic iso depth sorting.
// Covers isoDepthSort.js, civRegistry.js and civCombat.js.
import { expect, test } from 'bun:test';
import { sortIsoRenderItems } from '../js/renderer/core/isoDepthSort.js';
import { getCivRegistry, invalidateCivRegistry } from '../js/simulation/civ/units/civRegistry.js';
import { spawnCivUnit } from '../js/simulation/civ/units/civUnits.js';
import { findNearestEnemyUnit } from '../js/simulation/civ/combat/civCombat.js';
import { createFactionGrid, rebuildFactionGrid } from '../js/simulation/civ/units/factionGrid.js';
import { getGatehouseTransitEffect } from '../js/simulation/transport/spline/splineNet.js';

test('reinforcements update warm indexes without hiding a removal, replacement or invalidation', () => {
  const s = { civUnits: [], civBuildings: [], nextCivId: 1 };
  const spawn = () => spawnCivUnit(s, { factionId: 1, typeId: 'archer', x: 3, y: 2 });
  const reg = getCivRegistry(s);
  const first = spawn(), second = spawn();
  expect(reg.byId.get(second.id)).toBe(second);
  expect(reg.byFaction.get(1)).toEqual([first, second]);
  expect(reg.byKind.get('archer')).toEqual([first, second]);
  s.civUnits.shift();
  const third = spawn();
  expect(getCivRegistry(s).byId.has(first.id)).toBe(false);
  s.civUnits = [third];
  spawn();
  expect(getCivRegistry(s).byId.has(second.id)).toBe(false);
  invalidateCivRegistry(s);
  third.typeId = 'clubman';
  spawn();
  expect(getCivRegistry(s).byKind.get('clubman')).toEqual([third]);
});

test('ranged retarget skips doomed enemies, breaks ties by lowest ID and leaves normal targeting intact', () => {
  const make = (id, x) => ({ id, factionId: 2, x, y: 4, typeId: 'clubman', hp: 10, action: 'idle' });
  const units = [make(1, 8), make(2, 9), make(4, 10), make(3, 6)];
  const grid = rebuildFactionGrid(createFactionGrid(), units);
  const s = { tick: 1, civDiplomacy: {}, civUnits: units };
  const incoming = new Map([[2,10]]);
  const retarget = () => findNearestEnemyUnit(s, grid, 8, 4, 2, 1, 8, false, incoming, units[0]);
  expect(retarget()).toBe(units[3]);
  incoming.set(3, 11);
  expect(retarget()).toBe(units[2]);
  units[2].action = 'dead';
  expect(retarget()).toBeNull();
  expect(findNearestEnemyUnit(s, grid, 8, 4, 2, 1)).toBe(units[0]);
});

test('gatehouse movement shortlist honors destruction, sabotage and hostile priority', () => {
  const gate = (id) => ({ id, factionId: id, typeId: 'gatehouse', x: 3, y: 3, hp: 100, completed: true });
  const gates = [gate(1), gate(2)];
  const s = { tick: 1, civBuildings: [gates[0], { typeId: 'barracks' }, gates[1]] };
  const pass = () => getGatehouseTransitEffect(s, 4, 4, 1, gates);
  expect(pass()).toEqual(getGatehouseTransitEffect(s, 4, 4, 1));
  expect(pass().relation).toBe('hostile');
  gates[1].sabotagedUntilTick = 2;
  expect(pass().relation).toBe('allied');
  gates[0].hp = 0;
  expect(pass().relation).toBe('none');
});

test('depth graph grows beyond 1,024 edges, preserves stable ties, and resets for a smaller view', () => {
  const box = { x0: 2, y0: 2, x1: 4, y1: 4, depth: 0 };
  const point = (t, depth) => ({ x0: t, x1: t, y0: t, y1: t, depth });
  const behind = Array.from({ length: 2000 }, () => point(1, 1));
  const front = point(5, -1);
  const result = sortIsoRenderItems([front, box, ...behind]);
  expect(result.length).toBe(2002);
  expect(behind.every((p, i) => result[i] === p)).toBe(true);
  expect(result.slice(-2)).toEqual([box, front]);
  expect(sortIsoRenderItems([box, behind[0]])).toEqual([behind[0], box]);
  expect(sortIsoRenderItems([box, point(5, 1)])[0]).toBe(box);
});
