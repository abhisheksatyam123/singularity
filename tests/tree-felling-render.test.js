// Protects active felling trunk pivoting, save-driven acceleration/timber, shore-safe counts and signed GPU pivot packing.
// Covers treeFelling.js, civTreeArt.js, groveTrunks.js and worldInstancer.js.
import { expect, test } from 'bun:test';
import { trunkPose } from '../js/renderer/civ/treeFelling.js';
import { treeInstances } from '../js/renderer/civ/civTreeArt.js';
import { groveTrunkCount } from '../js/simulation/civ/economy/groveTrunks.js';
import { WorldInstancer } from '../js/gpu2d/worldInstancer.js';

test('only the current trunk pivots; saved tick drives acceleration and timber', () => {
  const cut = { remaining: 2, hits: 1, fallTick: 100, dir: -1, logs: 0 };
  expect(trunkPose(cut, 0, 120)).toEqual({});
  expect(trunkPose(cut, 2, 120)).toEqual({ stump: true, logs: 0 });
  const angles = [100, 115, 130].map(t => trunkPose(cut, 1, t).angle);
  expect(angles[0]).toBeLessThan(0);
  expect(angles[0] - angles[1]).toBeLessThan(angles[1] - angles[2]);
  expect(trunkPose(cut, 1, 172)).toEqual({ stump: true, logs: 3 });
  expect(trunkPose({ ...cut, logs: 1 }, 1, 200).logs).toBe(1);
});

test('seeded layouts agree on original number of trees even near shores', () => {
  for (const shore of [true, false]) for (const species of ['oak','pine','birch','mixed']) for (let seed = 0; seed < 64; seed++) {
    expect(treeInstances(species, seed % 4, 3, shore, seed).length).toBe(groveTrunkCount(species, seed, shore));
  }
});

test('GPU packs signed pivot rotations without changing sprite or wind modes', () => {
  const gi = new WorldInstancer(); gi.active = true;
  for (const angle of [-1.52, 1.52, 0]) {
    const slot = { gen: gi.atlas.generation, page: 0, u0: 0, v0: 0, u1: 1, v1: 1 };
    expect(gi.push(slot, 30, 80, 40, 100, 0.5, 1, { angle, shear: 0.02, shadow: false })).toBe(true);
    const mode = gi.sp[(gi.spCount - 1) * 16 + 7];
    expect(mode).toBeCloseTo(angle ? -1 + angle / (2 * Math.PI) : 0.02, 6);
  }
});
