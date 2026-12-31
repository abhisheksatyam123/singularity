// Protects indexed wildlife threat lookup parity with direct scans across cell boundaries, ties, flee range and grid resets.
// Covers ambientWildlife.js.
import { test, expect } from 'bun:test';
import { collectThreats, createEnv, threatened } from '../js/renderer/civ/ambientWildlife.js';

test('indexed threats match direct scan across cell boundaries, ties, fleeing range and grid reset', () => {
  const env = createEnv({}, new Map());
  const local = [{ x: 13, y: 12 }, { x: 11, y: 12 }];
  const crowd = local.concat(Array.from({ length: 200 }, (_, i) => ({ x: 100 + i, y: 100 })));
  const cats = [{ species: 'lion', state: 'chase', hp: 10, x: 24, y: 12 }];
  const probe = people => {
    collectThreats(env, people, cats);
    return [12, 10, 19, 33, 40].map(x => threatened(env, 'gazelle', x, 12, 6) && [env.dx, env.dist]);
  };
  const direct = probe(local);
  expect(direct[0]).toEqual([-1, 1]);
  expect(direct[3][1]).toBeCloseTo(9 / 1.6);
  expect(probe(crowd)).toEqual(direct);
  expect(probe(local)).toEqual(direct);
  collectThreats(env, [], []);
  expect(threatened(env, 'gazelle', 12, 12, 6)).toBe(false);
});
