// Protects silent wood stockpile delivery, ground-only wildlife grass parting, predator steering and one-shot sound cues.
// Covers civGathering.js, plantSway.js and wildlife behaviour.
import { expect, test } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { getCivFaction } from '../js/simulation/civ/units/civUnits.js';
import { tickCivGathering } from '../js/simulation/civ/economy/civGathering.js';
import { collectMovers, partAt } from '../js/renderer/civ/plantSway.js';
import { createHerd } from '../js/renderer/civ/ambientPlacement.js';
import { collectThreats, createEnv, updateHerd } from '../js/renderer/civ/ambientWildlife.js';

test('wood reaches stockpile without a deposit label or chime', () => {
  const s = Game.create({ scenario: 'human_history_10k', seed: 1 }).state;
  const b = s.civBuildings[0], u = s.civUnits[0], f = getCivFaction(s, u.factionId);
  const before = f.stockpile.wood;
  Object.assign(u, { x: b.x + 1, y: b.y + 1, action: 'haul', carryType: 'wood', carryAmt: 10 });
  s.civSfxQueue = []; s.civFloatingEvents = [];
  tickCivGathering(s);
  expect(f.stockpile.wood).toBe(before + 10);
  expect(u.carryAmt).toBe(0);
  expect(s.civSfxQueue).not.toContain('dropoff');
  expect(s.civFloatingEvents.some(e => e.kind === 'dropoff')).toBe(false);
});

test('moving ground wildlife parts grass, airborne wildlife does not', () => {
  const item = { kind: 'wildlife', animal: { clip: 'walk', x: 5, y: 5 } };
  const bounds = { minX: 0, maxX: 9, minY: 0, maxY: 9 };
  collectMovers({}, bounds, null, [item]);
  expect(partAt(5.1, 5)).toBe(2);
  item.animal.alt = 10;
  collectMovers({}, bounds, null, [item]);
  expect(partAt(5.1, 5)).toBe(0);
});

test('a walking bear steers around a stationary deer', () => {
  const map = { width: 32, height: 32, tiles: Array.from({ length: 1024 }, () => ({ terrain: 'grass' })) };
  const herd = createHerd(1, 'bear', 10, 10, 1, map, []), a = herd.animals[0];
  const env = createEnv(map, new Map([[1, herd]]));
  Object.assign(a, { x: 10, y: 10, hx: 1, hy: 0, tx: 14, ty: 10, state: 'walk', timer: 30 });
  const deer = { species: 'deer', hp: 20, x: 11.5, y: 10 };
  for (let i = 0; i < 400; i++) {
    collectThreats(env, [], [deer]);
    updateHerd(herd, env, 0.025);
    expect(Math.hypot(a.x - deer.x, a.y - deer.y)).toBeGreaterThanOrEqual(0.9);
  }
  expect(a.x).toBeGreaterThan(11.5);
});

import { appendCivWildlife, setWildlifeSoundSink, wildlifePixelKey } from '../js/renderer/civ/civWildlife.js';
test('visible state changes cue once; pause and camera entry do not replay sounds', () => {
  const map = { width: 32, height: 32, tiles: Array.from({ length: 1024 }, () => ({ terrain: 'grass' })) };
  const deer = { id: 5, species: 'deer', hp: 30, x: 10, y: 10, state: 'graze' };
  const state = { map, tick: 1, history10k: { enabled: true }, civGame: [deer] };
  const cues = [];
  const frame = (x = 220) => appendCivWildlife(state, [], { timeSec: state.tick / 40, camera: { zoom: 1 }, project: () => ({ x, y: 200 }), tileBounds: { minTx: 9, minTy: 9, maxTx: 11, maxTy: 11 } });
  setWildlifeSoundSink(e => cues.push(e));
  try {
    frame(); state.tick++; deer.state = 'flee'; frame(); frame(); state.tick++; frame();
    state.tick++; frame(-400); state.tick++; frame();
    expect(cues.filter(c => c.id === 5).map(c => c.activity)).toEqual(['flee']);
    expect(wildlifePixelKey({ kind: 'peacock', clip: 'dance', frame: 2 })).toBe('peacock:dance2');
    expect(wildlifePixelKey({ kind: 'peacock', clip: 'walk', frame: 1 })).toBe('peacock:walk1');
  } finally { setWildlifeSoundSink(null); }
});

test('an idle decorative animal yields to an approaching simulated body', () => {
  const map = { width: 32, height: 32, tiles: Array.from({ length: 1024 }, () => ({ terrain: 'grass' })) };
  const h = createHerd(1, 'bear', 10, 10, 1, map, []), a = h.animals[0];
  const env = createEnv(map, new Map([[1, h]]));
  const deer = { species: 'deer', hp: 20, x: a.x - 1, y: a.y };
  for (let i = 0; i < 30; i++) {
    deer.x += 0.04;
    collectThreats(env, [], [deer]);
    updateHerd(h, env, 0.025);
    expect(a.x - deer.x).toBeGreaterThan(0.89);
  }
});
