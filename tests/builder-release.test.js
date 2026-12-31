// Protects releasing approaching builders when a lumber camp finishes regardless of tick processing order.
// Covers game.js, civUnits.js and civGathering.js.
import { expect, test } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { issueUnitOrder } from '../js/simulation/civ/units/civUnits.js';
import { tickCivGathering } from '../js/simulation/civ/economy/civGathering.js';

test('lumber camp completion releases builders still approaching from either side of tick order', () => {
  const s = Game.create({ scenario: 'human_history_10k', seed: 1 }).state;
  const b = { ...s.civBuildings[0], id: 99999, typeId: 'lumber_camp', completed: false,
    buildProgress: 0, buildWork: 2, w: 2, h: 2 };
  s.civBuildings.push(b);
  const worker = s.civUnits[0];
  s.civUnits = [5, 6, 1, 7, 8].map((dx, i) => ({ ...worker, id: 100 + i,
    x: b.x + dx, y: b.y + 1, orderQueue: [] }));
  issueUnitOrder(s, s.civUnits.map(u => u.id), { type: 'build', buildingId: b.id });
  tickCivGathering(s);
  expect(b.completed).toBe(false);
  for (let i = 0; i < 5; i++) {
    s.tick++;
    tickCivGathering(s);
  }
  expect(b.completed).toBe(true);
  for (const u of s.civUnits) {
    expect(u.targetBuildingId).toBeNull();
    // Done building: wait there for orders, not back to an earlier job.
    expect(u.action).toBe('idle');
    expect(u.targetResourceId ?? u.targetDeerId ?? null).toBeNull();
  }
});
