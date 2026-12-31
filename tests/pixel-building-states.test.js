// Protects the bounded set of construction/damage sprite states and ensures bare foundations never show fire.
// Covers pixelBuildingStates.js.
import { expect, test } from 'bun:test';
import { buildingStateLook } from '../js/renderer/civ/pixelBuildingStates.js';

test('building sites and damage use a small fixed set of pictures', () => {
  expect(buildingStateLook(1, 1, 0)).toBeNull();
  expect(buildingStateLook(1, 0.75, 0)).toBeNull();
  const keys = new Set();
  for (let p = 0; p <= 1; p += 0.01) for (const hp of [1, 0.6, 0.2]) for (let t = 0; t < 2; t += 0.05) {
    const l = buildingStateLook(p, hp, t);
    if (l) keys.add(l.key + ':' + l.frame);
  }
  expect(keys.size).toBeLessThanOrEqual(6 + 6 * 2 * 6);
  expect(buildingStateLook(0.1, 0.2, 1).hp).toBe(1); // a bare foundation does not burn
  expect(buildingStateLook(0.5, 1, 0.9).frame).toBe(0);
  expect(buildingStateLook(1, 0.3, 0).key).not.toBe(buildingStateLook(1, 0.6, 0).key);
});
