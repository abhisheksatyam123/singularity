// Protects explicit Move/Shift-queue precedence, Gather validation on live villagers and non-firing on drag or cancel.
// Covers rtsSelectTool.js.
import { test, expect } from 'bun:test';
import { createRtsSelectController } from '../js/ui/tools/rtsSelectTool.js';

const ground = { x: 50, y: 50 }, resource = { x: 20, y: 20 }, unit = { x: 2, y: 2 };
function setup() {
  const calls = [];
  const state = {
    settings: { civRtsMode: true },
    civUnits: [
      { ...unit, id: 1, typeId: 'villager', factionId: 1 },
      { x: 8, y: 8, id: 2, typeId: 'soldier', factionId: 1 },
    ],
    civBuildings: [{ x: 25, y: 25, id: 3, factionId: 1, completed: true }],
    civResources: [{ ...resource, id: 4, amount: 10 }],
  };
  const game = {
    state, civOrder: (ids, order) => calls.push({ ids, ...order }),
    civBuild: () => { calls.push('build'); return { ok: true }; },
    civSetRallyPoint: (...args) => calls.push(args),
  };
  const renderer = { pickTile: (x, y) => ({ x, y }), overlay: {} };
  const c = createRtsSelectController({ game, renderer });
  c.selectUnits([1, 2]);
  return { c, calls, state, renderer };
}

test('explicit Move wins over context, queues on Shift; a tap on empty ground moves too', () => {
  const { c, calls } = setup();
  c.armMove();
  c.handleTap(resource, { shiftKey: true });
  c.handleTap(resource);
  c.handleTap(ground);
  expect(calls).toEqual([
    { ids: [1, 2], type: 'move', ...resource, formation: 'line', queue: true },
    { ids: [1], type: 'gather', resourceId: 4, queue: false },
    { ids: [1, 2], type: 'move', ...ground, formation: 'line', queue: false },
  ]);
  expect(c.selectedUnitIds).toEqual([1, 2]);
  c.selectUnits([1]);
  c.handleRightClick(ground);
  expect(calls.at(-1).type).toBe('move');
});

test('Gather rejects ground, remains armed for a resource, and requires live villagers', () => {
  const { c, calls, state } = setup();
  c.armGather();
  c.handleTap(ground);
  expect(c.getSelection().gatherArmed).toBe(true);
  c.handlePointerDown(resource);
  c.handlePointerUp(resource);
  expect(calls).toEqual([{ ids: [1], type: 'gather', resourceId: 4, queue: false }]);
  expect(c.gatherArmed).toBe(false);
  c.armGather();
  state.civUnits[0].action = 'dead';
  c.syncSelection();
  expect(c.gatherArmed).toBe(false);
  expect(c.armGather()).toBe(false);
});

test('drag and cancellation never fire armed orders, even if the pointer returns to its origin', () => {
  const { c, calls } = setup();
  for (const arm of [c.armMove, c.armGather, c.setAttackMoveArmed, () => c.setPendingBuild('house')]) {
    arm();
    c.handlePointerDown(resource);
    c.handlePointerMove(ground);
    c.handlePointerUp(resource);
    c.handlePointerDown(resource);
    c.cancelGesture();
    c.handlePointerUp(resource);
    c.handlePointerDown(resource);
    c.handlePointerUp(ground);
  }
  expect(calls).toEqual([]);
  c.selectBuilding(3);
  c.armRally();
  c.handlePointerDown(resource);
  c.handlePointerUp(ground);
  c.handleTap(ground);
  expect(calls).toEqual([[3, 50.5, 50.5]]);
});

test('placement, box, and order modes are exclusive; stop and selection clear stale targets', () => {
  const { c, renderer, calls } = setup();
  c.setPendingBuild('house');
  c.handleTap(ground);
  expect(c.pendingAnchor).not.toBeNull();
  c.armMove();
  expect(renderer.overlay.toolActive).toBe(false);
  expect(c.pendingAnchor).toBeNull();
  c.setAttackMoveArmed(true);
  expect(c.moveArmed).toBe(false);
  c.setTouchSelectMode(true);
  expect(c.attackMoveArmed).toBe(false);
  for (const p of [resource, unit, unit]) {
    c.handlePointerDown(p);
    c.handlePointerUp(p, { shiftKey: true, detail: 2 });
  }
  expect(c.selectedUnitIds).toEqual([1, 2]);
  expect(calls).toEqual([]);
  c.armGather();
  expect(c.touchSelectMode).toBe(false);
  c.issueStopOrder();
  expect(c.gatherArmed).toBe(false);
  c.armMove();
  c.selectUnits([2]);
  expect(c.moveArmed).toBe(false);
});

test('work taps mark the actual target and leave the ground move pulse distinct', () => {
  const { c, state } = setup();
  state.map = { width: 64, height: 64, tiles: [] };
  state.map.tiles[14 * 64 + 14] = { terrain: 'forest' };
  state.civResources[0].type = 'stone';
  state.civBuildings[0].completed = false;
  c.handleTap({ x: 14, y: 14 });
  c.handleTap({ x: 20.2, y: 20 });
  c.handleTap({ x: 25, y: 25 });
  state.civResources[0].type = 'food';
  c.armGather();
  c.handleTap(resource);
  c.handleTap(ground);
  expect(c.getMoveMarkers().map(({ x, y, action }) => ({ x, y, action }))).toEqual([
    { x: 14, y: 14, action: 'chop' },
    { ...resource, action: 'mine' },
    { x: 25, y: 25, action: 'build' },
    { ...resource, action: 'forage' },
    { ...ground, action: 'move' },
  ]);
});
