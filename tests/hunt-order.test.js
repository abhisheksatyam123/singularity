// Protects hunt target selection (living adult animals only) and hunt order eligibility (villagers/soldiers, not ships).
// Covers rtsSelectTool.js and groupOrders.js.
import { test, expect } from 'bun:test';
import { huntableAtPoint } from '../js/ui/tools/rtsSelectTool.js';
import { applicableUnitIds } from '../js/ui/tools/transport/groupOrders.js';

const renderer = { camera: { zoom: 1, worldToScreen: (x, y) => ({ x, y }) }, tileCenterScreen: (x, y) => ({ x: x * 50, y: y * 50 }) };
const animal = (id, species, x, extra = {}) => ({ id, species, x, y: 4, hp: 30, state: 'graze', ...extra });

test('only a living adult animal under the cursor can be hunted', () => {
  const state = { civGame: [animal(1, 'deer', 2), animal(2, 'tiger', 6), animal(3, 'cub', 10), animal(4, 'deer', 14, { state: 'dead', hp: 0 })] };
  const at = (x, y = 190) => huntableAtPoint(state, renderer, { x, y })?.id ?? null;
  expect([at(100), at(300), at(500), at(700), at(200), at(100, 260)]).toEqual([1, 2, null, null, null, null]);
});

test('villagers and soldiers hunt, ships do not', () => {
  const u = (id, typeId) => ({ id, typeId, factionId: 1, action: 'idle' });
  const state = { civUnits: [u(1, 'villager'), u(2, 'spearman'), u(3, 'galley')] };
  expect(applicableUnitIds(state, [1, 2, 3], 'hunt')).toEqual([1, 2]);
});
