// Protects ground species overlap separation, head-on sidestepping, shore safety and determinism.
// Covers civHerds.js, civAnimals.js and wildlife.js.
import { test, expect } from 'bun:test';
import { tickCivGame } from '../js/simulation/civ/economy/civHerds.js';
import { isPassableLand } from '../js/simulation/civ/economy/civAnimals.js';
import { fillAnimalFields } from '../js/config/civ/wildlife.js';

const MIN_GAP = 0.56; // two size-1 animals: 2 * 0.28

function flatMap(width = 32, height = 32, wet = () => false) {
  return {
    width,
    height,
    tiles: Array.from({ length: width * height }, (_, i) => ({
      terrain: wet(i % width, Math.floor(i / width)) ? 'water' : 'grass',
    })),
  };
}

function makeAnimal(id, species, x, y, more = {}) {
  const d = {
    id, species, x, y, vx: 0, vy: 0, hp: 30, maxHp: 30, state: 'graze', timer: 500,
    stateTicks: 0, stamina: 240, wary: 0, homeX: x, homeY: y, herdId: 0,
    targetX: x, targetY: y, fleeX: 1, fleeY: 0, dir: 0, screenFace: 1,
    walkDist: 0, antlers: false, size: 1, seed01: 0.35, rng: 1000 + id,
    carcassResourceId: null, ...more,
  };
  fillAnimalFields(d);
  return Object.assign(d, more);
}

function world(animals, map = flatMap(), more = {}) {
  return {
    map, civGame: animals, civGameSeeded: true, civResources: [], civBuildings: [], civUnits: [],
    nextCivId: 500, tick: 0, seed: 1, settings: {}, ...more,
  };
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const livingDeer = (st, herdId) => st.civGame.filter((d) => d.species === 'deer' && d.herdId === herdId && d.state !== 'dead').length;

test('every ground species pair that starts on top of each other is pushed apart and stays dry', () => {
  const species = ['deer', 'fawn', 'lion', 'lioness', 'tiger', 'tigress', 'cub', 'dog', 'sheep', 'horse', 'ox',
    'mammoth', 'bison', 'wolf', 'hyena', 'crocodile', 'vulture', 'snake', 'monkey'];
  for (const sp of species) {
    const a = makeAnimal(1, sp, 10.5, 10.5, { hunger: 100 });
    const b = makeAnimal(2, sp, 10.57, 10.5, { hunger: 100 });
    const st = world([a, b]);
    tickCivGame(st);
    expect(dist(a, b)).toBeGreaterThanOrEqual(MIN_GAP - 1e-6);
    expect(isPassableLand(st.map, a.x, a.y)).toBe(true);
    expect(isPassableLand(st.map, b.x, b.y)).toBe(true);
  }
});

test('two walking deer heading through each other never overlap and sidestep past one another', () => {
  const left = makeAnimal(1, 'deer', 10, 10.5, { state: 'walk', targetX: 12, targetY: 10.5, timer: 600 });
  const right = makeAnimal(2, 'deer', 11, 10.5, { state: 'walk', targetX: 9, targetY: 10.5, timer: 600 });
  const st = world([left, right]);
  let passed = false;
  for (let t = 0; t < 300; t++) {
    tickCivGame(st);
    expect(dist(left, right)).toBeGreaterThanOrEqual(MIN_GAP - 1e-6);
    expect(isPassableLand(st.map, left.x, left.y)).toBe(true);
    expect(isPassableLand(st.map, right.x, right.y)).toBe(true);
    if (left.x > right.x) passed = true;
  }
  expect(passed).toBe(true); // they went around each other instead of deadlocking head-on
});

test('spacing never pushes a pair into water beside a shore', () => {
  const map = flatMap(32, 32, (x) => x >= 12);
  const a = makeAnimal(1, 'deer', 11.35, 10.5);
  const b = makeAnimal(2, 'deer', 11.45, 10.5);
  const st = world([a, b], map);
  for (let t = 0; t < 20; t++) {
    tickCivGame(st);
    expect(isPassableLand(map, a.x, a.y)).toBe(true);
    expect(isPassableLand(map, b.x, b.y)).toBe(true);
    expect(dist(a, b)).toBeGreaterThanOrEqual(MIN_GAP - 1e-6);
  }
});

test('feeding animals still reach and eat from a carcass despite spacing', () => {
  const carcass = { id: 77, type: 'food', kind: 'carcass', amount: 100, x: 10.5, y: 10.5 };
  const hyenaA = makeAnimal(1, 'hyena', 10.45, 10.5, { hp: 60, maxHp: 60 });
  const hyenaB = makeAnimal(2, 'hyena', 10.55, 10.5, { hp: 60, maxHp: 60 });
  const st = world([hyenaA, hyenaB], flatMap(), { civResources: [carcass] });
  for (let t = 0; t < 120; t++) tickCivGame(st);
  expect(hyenaA.state).toBe('eat');
  expect(hyenaB.state).toBe('eat');
  expect(carcass.amount).toBeLessThan(100);
});

test('a chasing cat still reaches melee range beside its prey', () => {
  const deer = makeAnimal(1, 'deer', 10.5, 10.5);
  const tiger = makeAnimal(2, 'tiger', 10.7, 10.5, {
    herdId: 11, hp: 90, maxHp: 90, state: 'chase', timer: 50, hunger: 7000, preyId: 1, stamina: 70,
  });
  const st = world([deer, tiger]);
  tickCivGame(st);
  expect(tiger.state).toBe('attack');
  expect(dist(deer, tiger)).toBeLessThan(1.2); // inside BLOW_REACH
});

test('wolves stop at the herd floor and rest after a kill instead of endless slaughter', () => {
  const deer = [[10.5, 10.5], [11.5, 10.5], [10.5, 11.5], [11.5, 11.5]].map(([x, y], i) =>
    makeAnimal(i + 1, 'deer', x, y, { x, y, herdId: 0 }));
  const wolf = makeAnimal(10, 'wolf', 12.2, 10.5, { hp: 65, maxHp: 65, state: 'walk', timer: 300, targetX: 14, targetY: 10.5 });
  const st = world([...deer, wolf]);
  let killed = 0, sawRestAfterKill = false;
  const wasAlive = new Set(deer.map((d) => d.id));
  for (let t = 0; t < 5000; t++) {
    tickCivGame(st);
    for (const d of deer) if (wasAlive.has(d.id) && d.state === 'dead') { wasAlive.delete(d.id); killed++; }
    if (killed > 0 && wolf.wary > 0) sawRestAfterKill = true;
    expect(livingDeer(st, 0)).toBeGreaterThanOrEqual(3);
  }
  expect(killed).toBeGreaterThan(0);
  expect(killed).toBeLessThanOrEqual(1); // four deer in the herd, floor is three
  expect(sawRestAfterKill).toBe(true);
});

test('a crocodile also leaves the last three deer of a herd and does not maul a villager to death', () => {
  const deer = [[10.8, 10.5], [11.6, 10.5], [11.2, 11.2], [12.0, 11.2]].map(([x, y], i) =>
    makeAnimal(i + 1, 'deer', x, y, { herdId: 0 }));
  const croc = makeAnimal(10, 'crocodile', 10.5, 10.5, { hp: 95, maxHp: 95 });
  const st = world([...deer, croc]);
  for (let t = 0; t < 2500; t++) {
    tickCivGame(st);
    expect(livingDeer(st, 0)).toBeGreaterThanOrEqual(3);
  }

  const croc2 = makeAnimal(20, 'crocodile', 10.5, 10.5, { hp: 95, maxHp: 95 });
  const villager = { id: 900, action: 'idle', hp: 40, maxHp: 40, x: 10.8, y: 10.5, insideBuildingId: null, embarkedIn: null };
  const st2 = world([croc2], flatMap(), { civUnits: [villager] });
  for (let t = 0; t < 300; t++) tickCivGame(st2);
  expect(villager.hp).toBeGreaterThan(0);
  expect(villager.hp).toBeGreaterThanOrEqual(24);
});

test('wolves still flee camp dogs and do not attack villagers who stand close', () => {
  const wolf = makeAnimal(10, 'wolf', 10.5, 10.5, { hp: 65, maxHp: 65, state: 'graze', timer: 200 });
  const dog = makeAnimal(11, 'dog', 12.5, 10.5, { hp: 60, maxHp: 60 });
  const villager = { id: 900, action: 'idle', hp: 40, maxHp: 40, x: 9.5, y: 10.5, insideBuildingId: null, embarkedIn: null };
  const st = world([wolf, dog], flatMap(), { civUnits: [villager] });
  for (let t = 0; t < 120; t++) tickCivGame(st);
  expect(wolf.state).toBe('flee');
  expect(villager.hp).toBe(40);
});

test('spacing and close encounters are deterministic for identical worlds', () => {
  const build = () => world([
    makeAnimal(1, 'deer', 10.5, 10.5),
    makeAnimal(2, 'fawn', 10.6, 10.5, { herdId: 0 }),
    makeAnimal(3, 'deer', 10.55, 10.65, { herdId: 0 }),
    makeAnimal(10, 'wolf', 12.0, 10.5, { hp: 65, maxHp: 65, state: 'walk', timer: 400, targetX: 15, targetY: 10.5 }),
    makeAnimal(11, 'hyena', 14.5, 12.5, { hp: 60, maxHp: 60 }),
  ]);
  const a = build(), b = build();
  for (let t = 0; t < 200; t++) { tickCivGame(a); tickCivGame(b); }
  const sig = (st) => JSON.stringify(st.civGame.map((d) => [d.species, d.x, d.y, d.state, d.hp, d.rng, d.wary]));
  expect(sig(a)).toBe(sig(b));
});
