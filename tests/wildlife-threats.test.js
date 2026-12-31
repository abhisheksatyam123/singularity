// Protects predator fear/alert radii, stalking stealth, dry-land fleeing beside shores and determinism.
// Covers civHerds.js, civAnimals.js and wildlife.js.
import { test, expect } from 'bun:test';
import { tickCivGame } from '../js/simulation/civ/economy/civHerds.js';
import { isPassableLand } from '../js/simulation/civ/economy/civAnimals.js';
import { fillAnimalFields } from '../js/config/civ/wildlife.js';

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

function world(animals, map = flatMap()) {
  return {
    map, civGame: animals, civGameSeeded: true, civResources: [], civBuildings: [], civUnits: [],
    nextCivId: 500, tick: 0, seed: 1, settings: {},
  };
}

const lionAt = (x, y, more = {}) => makeAnimal(50, 'lion', x, y, {
  herdId: 10, hp: 120, maxHp: 120, state: 'walk', timer: 500, targetX: x + 4, targetY: y, hunger: 100, ...more,
});

test('a walking lion next to a deer herd makes deer and fawn flee promptly, and nearby herd mates follow', () => {
  const deer = makeAnimal(1, 'deer', 10.5, 10.5);
  const fawn = makeAnimal(2, 'fawn', 6.8, 10.5, { herdId: 0 });
  const lion = lionAt(13.0, 10.5);
  const st = world([deer, fawn, lion]);
  tickCivGame(st);
  expect(lion.state).toBe('walk'); // it was not stalking or charging
  expect(deer.state).toBe('flee');
  expect(fawn.state).toBe('flee'); // alarmed by the fleeing deer even though the lion is 6+ tiles away
});

test('a walking tiger close to a deer causes fear too, while a walking cub does not', () => {
  const deer = makeAnimal(1, 'deer', 10.5, 10.5);
  const tiger = makeAnimal(51, 'tiger', 12.8, 10.7, {
    herdId: 11, hp: 90, maxHp: 90, state: 'walk', timer: 500, targetX: 17, targetY: 10.7, hunger: 100,
  });
  const st = world([deer, tiger]);
  tickCivGame(st);
  expect(tiger.state).toBe('walk');
  expect(deer.state).toBe('flee');

  const deer2 = makeAnimal(3, 'deer', 10.5, 10.5);
  const cub = makeAnimal(52, 'cub', 12.3, 10.5, { herdId: 10, hp: 20, maxHp: 20, state: 'walk', timer: 500, targetX: 17, targetY: 10.5 });
  const st2 = world([deer2, cub]);
  for (let i = 0; i < 5; i++) tickCivGame(st2);
  expect(deer2.state).not.toBe('flee');
});

test('a walking lion farther away alerts the deer instead of making it flee', () => {
  const deer = makeAnimal(2, 'deer', 10.5, 10.5);
  const lion = lionAt(15.4, 10.5); // ~4.9 tiles: inside alert radius, outside flee radius
  const st = world([deer, lion]);
  tickCivGame(st);
  expect(lion.state).toBe('walk');
  expect(deer.state).toBe('alert');
  expect(deer.timer).toBeGreaterThan(40);
});

test('wolves are predators: one close makes deer flee, one farther alerts it', () => {
  const deer = makeAnimal(1, 'deer', 10.5, 10.5);
  const wolf = makeAnimal(60, 'wolf', 13.0, 10.5, { hp: 40, maxHp: 40, state: 'walk', timer: 400, targetX: 16, targetY: 10.5 });
  const st = world([deer, wolf]);
  tickCivGame(st);
  expect(deer.state).toBe('flee');

  const deer2 = makeAnimal(2, 'deer', 10.5, 10.5, { herdId: 1 });
  const wolf2 = makeAnimal(61, 'wolf', 14.4, 10.5, { hp: 40, maxHp: 40, state: 'walk', timer: 400, targetX: 18, targetY: 10.5 });
  const st2 = world([deer2, wolf2]);
  tickCivGame(st2);
  expect(deer2.state).toBe('alert');
});

test('stalking cats keep their stealth: a stalking tiger outside close range does not spook a deer by sight alone', () => {
  const deer = makeAnimal(2, 'deer', 10.5, 10.5);
  const tiger = makeAnimal(51, 'tiger', 14.5, 10.5, {
    herdId: 11, hp: 90, maxHp: 90, state: 'stalk', timer: 100, hunger: 7000, preyId: 2,
    targetX: 10.5, targetY: 10.5,
  });
  const st = world([deer, tiger]);
  // stateTicks becomes 1, and deer id 2 means the tick % 10 stealth check is not run this tick.
  tickCivGame(st);
  expect(deer.state).toBe('graze');
  expect(tiger.state).toBe('stalk');
});

test('fleeing a nearby walking lion keeps the deer on dry land beside a shore', () => {
  const map = flatMap(32, 32, (x) => x >= 12);
  const deer = makeAnimal(1, 'deer', 10.5, 10.5);
  const lion = lionAt(8.3, 10.5, { targetX: 4, targetY: 10.5 }); // west of the deer, so it runs east towards water
  const st = world([deer, lion], map);
  let fled = false;
  for (let i = 0; i < 90; i++) {
    tickCivGame(st);
    if (deer.state === 'flee') fled = true;
    expect(isPassableLand(map, deer.x, deer.y)).toBe(true);
  }
  expect(fled).toBe(true);
  expect(deer.x).toBeLessThan(12);
});

test('predator fear is deterministic for identical worlds', () => {
  const build = () => world([
    makeAnimal(1, 'deer', 10.5, 10.5),
    makeAnimal(2, 'fawn', 11.2, 10.8, { herdId: 0 }),
    lionAt(13.0, 10.5),
    makeAnimal(60, 'wolf', 15.5, 11.2, { hp: 40, maxHp: 40, state: 'walk', timer: 400, targetX: 19, targetY: 11.2 }),
  ]);
  const a = build(), b = build();
  for (let i = 0; i < 40; i++) { tickCivGame(a); tickCivGame(b); }
  const sig = (st) => JSON.stringify(st.civGame.map((d) => [d.species, d.x, d.y, d.state, d.hp, d.rng]));
  expect(sig(a)).toBe(sig(b));
});
