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

test('a selected producer sends orders on click and tap; selection takes priority over rally', () => {
  const { c, state, calls } = setup();
  Object.assign(state.civBuildings[0], { typeId: 'civic_center', hp: 100 });
  state.map = { width: 64, height: 64, tiles: [] };
  state.map.tiles[14 * 64 + 14] = { terrain: 'forest' };
  state.civResources[0].type = 'stone';
  const click = p => { c.handlePointerDown(p); c.handlePointerUp(p); };
  c.selectBuilding(3);
  click(ground);
  c.handleTap(resource);
  expect(c.selectedBuildingId).toBe(3);
  c.handleRightClick({ x: 14, y: 14 });
  expect(calls).toEqual([
    [3, 50.5, 50.5], [{ buildingId: 3, ...resource, resourceId: 4 }],
    [{ buildingId: 3, x: 14, y: 14, treeTileX: 14, treeTileY: 14 }],
  ]);
  expect(c.getMoveMarkers().map(m => m.action)).toEqual(['move', 'mine', 'chop']);
  click(unit);
  expect(c.selectedUnitIds).toEqual([1]);
  click(resource);
  expect(calls.at(-1)).toMatchObject({ ids: [1], type: 'gather', resourceId: 4 });
  expect(c.getMoveMarkers().at(-1).action).toBe('mine');
  c.selectBuilding(3);
  state.civBuildings[0].completed = false;
  state.map.tiles[21 * 64 + 21] = { terrain: 'forest' }; // canopy overlapping the node
  c.handleTap(resource);
  expect(c.selectedResourceId).toBe(4);
  expect(calls).toHaveLength(4);
});

test('ground hold clears building, tree or resource without giving an order or cancelling unit selection', () => {
  const { c, state, calls } = setup();
  state.map = { width: 64, height: 64, tiles: [] };
  state.map.tiles[14 * 64 + 14] = { terrain: 'forest' };
  expect(c.deselectOnGround(ground)).toBe(false);
  for (const select of [() => c.selectBuilding(3), () => c.selectTree(14, 14), () => c.selectResource(4)]) {
    select();
    for (const p of [resource, unit, { x: 25, y: 25 }, { x: 14, y: 14 }, { x: -1, y: 10 }]) {
      expect(c.deselectOnGround(p)).toBe(false);
    }
    c.handlePointerDown(ground);
    expect(c.deselectOnGround(ground)).toBe(true);
    expect(c.handlePointerUp(ground)).toBe(false);
    expect(c.getSelection()).toMatchObject({ selectedBuildingId: null, selectedTreeTile: null, selectedResourceId: null });
  }
  expect(calls).toEqual([]);
});
