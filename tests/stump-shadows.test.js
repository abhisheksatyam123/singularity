// Protects forest tint removal on final tree fall, save persistence, replanting restore and depleted-grove silhouette suppression.
// Covers terrainGpu.js, map.js, civTrees.js, treeFelling.js and civWorldLayer.js.
import {test, expect} from 'bun:test';
import {BIOME_ID, packMapTextureData} from '../js/gpu2d/terrainGpu.js';
import {getChunkVersion} from '../js/simulation/world/map.js';
import {workTree, plantTreeAt, FALL_TICKS} from '../js/simulation/civ/economy/civTrees.js';
import {drawFelling} from '../js/renderer/civ/treeFelling.js';
import {gpuAddTree} from '../js/renderer/civ/civWorldLayer.js';

test('forest tint disappears at final fall, persists across load and returns on planting', () => {
  const map = {width: 1, height: 1, tiles: [{terrain: 'forest', height: 0, trees: 1}]};
  const state = {map, tick: 11};
  const res = {id: 1, x: 0, y: 0, treeTileX: 0, treeTileY: 0, trunkTotal: 1, amount: 10, maxAmount: 10, isTreeGrove: true};
  const worker = {x: 0.5, y: 0};
  const version = getChunkVersion(map, 0, 0);
  expect(packMapTextureData(state)[0]).toBe(BIOME_ID.forest);
  workTree(state, res, worker, 40, 1);
  expect(getChunkVersion(map, 0, 0)).toBeGreaterThan(version);
  const cleared = packMapTextureData(state)[0];
  expect([BIOME_ID.grass, BIOME_ID.meadow]).toContain(cleared);
  state.tick += FALL_TICKS;
  workTree(state, res, worker, 1, 10);
  expect(packMapTextureData(JSON.parse(JSON.stringify(state)))[0]).toBe(cleared);
  expect(packMapTextureData({map, civTrees: {'0,0': {stage: 0, amount: 0}}})[0]).toBe(cleared);
  plantTreeAt(state, 0, 0);
  expect(packMapTextureData(state)[0]).toBe(BIOME_ID.forest);
});

test('both GPU paths suppress silhouettes for depleted groves', () => {
  const shadows = [];
  const gpu = { getSlot: () => ({}), push(...args) { shadows.push(args.at(-1)?.shadow); return true; } };
  const grove = {species:'oak', seed:5, stage:0, amount:0, maxAmount:100, cut:{remaining:0}};
  const item = {sx:10, sy:10};
  drawFelling(gpu, grove, item, 1, 120);
  gpuAddTree(gpu, grove, item, 1, 0);
  expect(shadows).toEqual([false, false]);
});
