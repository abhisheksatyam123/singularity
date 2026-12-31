// Protects frame-budgeted animation drawing so crowds always show frames, attack on time and finish death poses promptly.
// Covers unitFrameBudget.js.
import { afterAll, beforeEach, expect, test } from 'bun:test';
import { MAX_DEATH_LAG, MAX_LAG_FRAMES, clearHeldPoses, forgetHeldPose, heldPose, heldPoseStats, setFrameClock } from '../js/renderer/civ/unitFrameBudget.js';

// Each picture "costs" 1.5 ms to generate and 1 ms to paint, so only a few fit into the 4 ms of one screen frame.
let time = 0, pending = [];
const clock = { now: () => (time += 1.5), schedule: (fn) => pending.push(fn) };
const nextFrame = () => { const run = pending; pending = []; for (const fn of run) fn(); };
beforeEach(() => { time = 0; pending = []; setFrameClock(clock); });
afterAll(() => setFrameClock());

const TYPES = ['battle_tank', 'armored_car', 'attack_helicopter', 'artillery', 'singularity_mech', 'autonomous_drone', 'fighter_jet', 'stealth_bomber',
  'musketeer', 'grenadier', 'rifleman', 'sniper', 'machine_gunner', 'anti_tank_squad', 'commando', 'flamethrower', 'rail_sniper'];
// 40 units, no two sharing a picture: type and facing differ.
const units = Array.from({ length: 40 }, (_, i) => ({ id: i + 1, typeId: TYPES[i % TYPES.length], dir8: [4, 5, 6][Math.floor(i / TYPES.length)] }));
const sel = (unit, pose, frame) => ({ pose, frame, dir8: unit.dir8, phase: null });
const BOUND = 40;

test('without screen frames nothing is held back', () => {
  setFrameClock(null);
  const wanted = sel(units[0], 'attack', 3);
  expect(heldPose(units[0], wanted, 7, '#3a6bb4')).toBe(wanted);
});

test('40 units attack at once: every unit has a picture in every screen frame and attacks within 40 frames', () => {
  for (const u of units) heldPose(u, sel(u, 'idle', 0), 7, '#3a6bb4');
  const attacking = new Set();
  let held = 0;
  for (let f = 0; f <= BOUND && attacking.size < units.length; f++) {
    nextFrame();
    for (const u of units) {
      const drawn = heldPose(u, sel(u, 'attack', 3), 7, '#3a6bb4');
      expect(['idle', 'attack']).toContain(drawn.pose);
      expect(drawn.dir8).toBe(u.dir8);
      if (drawn.pose === 'attack') attacking.add(u.id); else held++;
    }
  }
  expect(held).toBeGreaterThan(0); // the work really was spread out
  expect(attacking.size).toBe(units.length);
});

test('a dying unit lags at most a few frames and ends on the last death frame', () => {
  for (const u of units) heldPose(u, sel(u, 'idle', 0), 7, '#3a6bb4');
  let drawn = [];
  for (let f = 0; f <= MAX_DEATH_LAG; f++) {
    nextFrame();
    drawn = units.map((u) => heldPose(u, sel(u, 'death', 5), 7, '#3a6bb4'));
  }
  for (const d of drawn) expect([d.pose, d.frame]).toEqual(['death', 5]);
});

test('a new type, age or team is drawn at once, and forgotten units leave the map', () => {
  const u = { id: 1, typeId: 'rifleman', dir8: 4 };
  heldPose(u, sel(u, 'idle', 0), 6, '#3a6bb4');
  nextFrame();
  for (const [unit, era, team] of [[{ ...u, typeId: 'sniper' }, 6, '#3a6bb4'], [u, 7, '#3a6bb4'], [u, 7, '#b03f2e']]) {
    for (let i = 0; i < 4; i++) heldPose({ id: 50 + i, typeId: TYPES[i] }, sel(u, 'walk', 1), 7, team); // uses up the budget
    const wanted = sel(unit, 'attack', 2);
    expect(heldPose(unit, wanted, era, team)).toBe(wanted);
  }
  for (let i = 0; i < 400; i++) nextFrame();
  expect(heldPoseStats()).toEqual({ units: 0, waiting: 0 });
});

test('a screen frame scheduled before a reset never runs afterwards', () => {
  const old = [];
  setFrameClock({ now: () => (time += 1.5), schedule: (fn) => old.push(fn) });
  heldPose(units[0], sel(units[0], 'idle', 0), 7, '#3a6bb4');
  expect(old.length).toBe(1);
  setFrameClock(clock); // a new clock is installed while the old callback is still pending
  heldPose(units[1], sel(units[1], 'idle', 0), 7, '#3a6bb4');
  old.shift()(); // the stale callback fires: it must not touch the new state or schedule work in it
  expect(pending.length).toBe(1);
  expect(heldPoseStats().units).toBe(1);
});

test('a turn holds the old facing for at most a few frames, and never more than one step', () => {
  const u = { id: 1, typeId: 'battle_tank', dir8: 4 };
  heldPose(u, sel(u, 'idle', 0), 7, '#3a6bb4');
  nextFrame();
  for (let i = 0; i < 6; i++) heldPose({ id: 200 + i, typeId: TYPES[i] }, { pose: 'attack', frame: 3, dir8: 4, phase: null }, 7, '#3a6bb4'); // budget used up
  const turned = { ...u, dir8: 5 };
  let shown = null;
  for (let f = 0; f <= MAX_LAG_FRAMES; f++) {
    nextFrame();
    for (let i = 0; i < 6; i++) heldPose({ id: 200 + i, typeId: TYPES[i] }, { pose: 'attack', frame: 4, dir8: 4, phase: null }, 7, '#3a6bb4');
    shown = heldPose(turned, { pose: 'idle', frame: 0, dir8: 5, phase: null }, 7, '#3a6bb4');
    expect([4, 5]).toContain(shown.dir8);
    if (shown.dir8 === 5) break;
  }
  expect(shown.dir8).toBe(5); // the new facing is drawn after at most MAX_LAG_FRAMES
  // a two-step turn is drawn at once even when the budget is used up
  nextFrame();
  for (let i = 0; i < 6; i++) heldPose({ id: 200 + i, typeId: TYPES[i] }, { pose: 'attack', frame: 5, dir8: 4, phase: null }, 7, '#3a6bb4');
  const away = heldPose({ ...u, dir8: 7 }, { pose: 'idle', frame: 0, dir8: 7, phase: null }, 7, '#3a6bb4');
  expect(away.dir8).toBe(7); // 90 degrees away from the shown facing: drawn at once
});

test('a removed unit leaves the map and its waiting picture leaves the queue', () => {
  const u = { id: 7, typeId: 'rifleman', dir8: 4 };
  heldPose(u, sel(u, 'idle', 0), 7, '#3a6bb4');
  nextFrame();
  for (let i = 0; i < 6; i++) heldPose({ id: 300 + i, typeId: TYPES[i] }, { pose: 'attack', frame: 3, dir8: 4, phase: null }, 7, '#3a6bb4');
  heldPose(u, sel(u, 'attack', 2), 7, '#3a6bb4'); // waits its turn
  expect(heldPoseStats().waiting).toBeGreaterThan(0);
  forgetHeldPose(7);
  expect(heldPoseStats().units).toBe(6); // only the six fillers remain
  clearHeldPoses();
  expect(heldPoseStats()).toEqual({ units: 0, waiting: 0 });
});

test('a corpse ends on its last death frame and no unit is ever left without a picture', () => {
  const corpse = { id: 9, typeId: 'battle_tank', dir8: 4 };
  heldPose(corpse, sel(corpse, 'idle', 0), 7, '#3a6bb4');
  nextFrame();
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 8; i++) heldPose({ id: 400 + i, typeId: TYPES[i] }, { pose: 'death', frame: f, dir8: 4, phase: null }, 7, '#3a6bb4');
    const drawn = heldPose(corpse, { pose: 'death', frame: f, dir8: 4, phase: null }, 7, '#3a6bb4');
    expect(drawn.pose === 'death' && drawn.frame <= f).toBe(true);
  }
  let last = null;
  for (let k = 0; k < 12; k++) {
    nextFrame();
    last = heldPose(corpse, { pose: 'death', frame: 5, dir8: 4, phase: null }, 7, '#3a6bb4');
    if (last.frame === 5) break;
  }
  expect(last.frame).toBe(5); // the last death frame is always reached
});
