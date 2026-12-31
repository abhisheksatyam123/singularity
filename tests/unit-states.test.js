// Protects action-to-clip mapping across unit kinds, unknown action fallback, walk triggers and death/hit interrupt priority.
// Covers civMotion.js, civUnitSprites.js and unitStates.js.
import { expect, test } from 'bun:test';
import { civDisplayUnit, civMotionFrame } from '../js/renderer/civ/civMotion.js';
import { framesForUnitPose, normalizeUnitPose, unitPoseFor } from '../js/renderer/civ/civUnitSprites.js';
import { isWalking, poseClip, poseOfAction, UNIT_ACTIONS } from '../js/renderer/civ/unitStates.js';

/** Walks a unit east for a second of 40 ticks and returns what is drawn at the end. */
function drawnAfter(action, step) {
  const u = { id: 'm' + action + step, typeId: 'clubman', action, x: 10, y: 10, dir: 0 }, state = { tick: 1, civUnits: [u] };
  let now = 1000;
  for (let i = 0; i < 40; i++) { state.tick++; u.x += step; now += 25; civMotionFrame(state, now); }
  return { ...civDisplayUnit(u), sim: u };
}

test('every action has a clip for every kind, and unknown ones stand', () => {
  for (const kind of ['villager', 'warrior', 'spearman', 'monk', null]) for (const action of UNIT_ACTIONS) {
    expect(poseClip(poseOfAction(kind, action)).frames, kind + action).toBeGreaterThan(0);
  }
  for (const action of ['sleep', 'riding', 'wait_transit', 'constructor', 'pose', '', undefined, 7]) expect(normalizeUnitPose('villager', action)).toBe('idle');
  expect([normalizeUnitPose('villager', 'haul'), normalizeUnitPose('warrior', 'haul')]).toEqual(['haul', 'walk']);
  expect([normalizeUnitPose('spearman', 'forage'), normalizeUnitPose('monk', 'heal'), normalizeUnitPose('warrior', 'chop')]).toEqual(['gather', 'attack', 'attack']);
  expect(['idle', 'walk', 'haul', 'death', 'attack', 'hit'].map(framesForUnitPose)).toEqual([4, 8, 8, 6, 4, 4]);
});

test('units walking to enlist, to fetch gear or to an animal walk like any other, and stand when they stand', () => {
  const walk = drawnAfter('walk', 0.036);
  expect(walk.unit.action).toBe('walk');
  for (const action of ['enlist', 'equip', 'tame']) {
    const errand = drawnAfter(action, 0.036);
    expect(errand.unit.action, action).toBe('walk');
    expect(errand.x, action).toBeCloseTo(walk.x, 6); // drawn where it is, not trailing behind
    expect(errand.unit.walkDist, action).toBeCloseTo(walk.unit.walkDist, 6);
    expect(unitPoseFor(errand.unit, 41, 2000, 2).pose, action).toBe('walk');
    expect(errand.sim.action).toBe(action); // the simulation is only read
    expect(drawnAfter(action, 0).unit.action, action).toBe(action);
    expect(unitPoseFor(drawnAfter(action, 0).unit, 41, 2000, 2).pose, action).toBe('idle');
  }
  expect([isWalking('equip', 0.002), isWalking('idle', 1), isWalking('walk', 0)]).toEqual([false, false, true]);
});

test('death interrupts everything, a hit covers the action only briefly', () => {
  const unit = { id: 3, typeId: 'spearman', action: 'walk', walkDist: 1, dir: 0, lastHitTick: 100, hp: 5 };
  expect(unitPoseFor(unit, 104, 0, 2).pose).toBe('hit');
  expect(unitPoseFor(unit, 140, 0, 2).pose).toBe('walk');
  expect(unitPoseFor({ ...unit, action: 'dead' }, 104, 0, 2).pose).toBe('death');
});

test('units out of view are left alone and stand where they are when they come in', () => {
  const near = { id: 'v1', typeId: 'clubman', action: 'walk', x: 10, y: 10, dir: 0 }, far = { ...near, id: 'v2', x: 60 };
  const state = { tick: 1, civUnits: [near, far] }, view = { minTx: 0, maxTx: 20, minTy: 0, maxTy: 20 };
  let now = 50000;
  const ticks = (n) => { for (let i = 0; i < n; i++) { state.tick++; now += 25; near.x += 0.036; far.x -= 0.2; civMotionFrame(state, now, view); } };
  ticks(10);
  expect(civDisplayUnit(near).unit.simUnit).toBe(near);
  expect(civDisplayUnit(far).unit).toBe(far); // no display state yet
  ticks(180); // it walked in, long past the edge
  const shown = civDisplayUnit(far);
  expect(shown.unit.simUnit).toBe(far);
  expect(Math.abs(shown.x - far.x)).toBeLessThan(0.8);
  far.x = 90; ticks(5); far.x = 15; ticks(1);
  expect(civDisplayUnit(far).x).toBeCloseTo(far.x, 6); // no glide from where it was last drawn
});
