// Protects unique resource node/tree ID generation on new games and duplicate-ID repair when loading old saves.
// Covers game.js and civTrees.js.
import { test, expect } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { materializeTreeResource, findNearestTreeGrove } from '../js/simulation/civ/economy/civTrees.js';

const ids = (s) => s.civResources.map((r) => r.id);
const unique = (s) => new Set(ids(s)).size === ids(s).length;

function materializeAround(state, n) {
  const cc = state.civBuildings.find((b) => b.typeId === 'civic_center');
  const out = [];
  for (let dy = -30; dy <= 30 && out.length < n; dy++) {
    for (let dx = -30; dx <= 30 && out.length < n; dx++) {
      const res = materializeTreeResource(state, cc.x + dx, cc.y + dy);
      if (res && !out.includes(res)) out.push(res);
    }
  }
  return out;
}

test('a new game numbers every resource node uniquely, trees included', () => {
  const game = Game.create({ scenario: 'human_history_10k', seed: 2, rivals: 1 });
  expect(materializeAround(game.state, 80).length).toBeGreaterThan(20);
  for (let i = 0; i < 600; i++) game.step();
  expect(unique(game.state)).toBe(true);
});

test('an old save with a doubled tree id loads and is repaired', () => {
  const game = Game.create({ scenario: 'human_history_10k', seed: 2 });
  const state = game.state;
  const cc = state.civBuildings.find((b) => b.typeId === 'civic_center');
  const berries = state.civResources.find((r) => r.type === 'food');
  const g = findNearestTreeGrove(state, cc.x, cc.y, 40);
  const tree = materializeTreeResource(state, g.tx, g.ty);
  // What older code wrote: the tree took an id another node already had.
  const rec = state.civTrees[g.tx + ',' + g.ty];
  tree.id = berries.id;
  rec.materializedId = berries.id;
  const chopper = state.civUnits.find((u) => u.typeId === 'villager');
  Object.assign(chopper, { targetResourceId: berries.id, carryType: 'wood', carryAmt: 1, targetX: tree.x, targetY: tree.y });
  expect(unique(state)).toBe(false);

  const loaded = Game.deserialize(game.serialize()).state;
  expect(unique(loaded)).toBe(true);
  const t2 = loaded.civResources.find((r) => r.isTreeGrove && r.treeTileX === g.tx && r.treeTileY === g.ty);
  expect(t2.id).not.toBe(berries.id);
  expect(loaded.civTrees[g.tx + ',' + g.ty].materializedId).toBe(t2.id);
  expect(loaded.civUnits.find((u) => u.id === chopper.id).targetResourceId).toBe(t2.id);
  expect(materializeTreeResource(loaded, g.tx, g.ty)).toBe(t2);
  expect(loaded.civResources.find((r) => r.id === berries.id).type).toBe('food');
});
