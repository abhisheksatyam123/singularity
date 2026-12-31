/** Large battles: the crowd kernel must give the same bits on one thread and on many, and the true nearest enemy. */
import { afterAll, describe, expect, test } from 'bun:test';
import { crowdMemory, findNearestAll, installCrowdPool, NEAREST_CAP, separateCrowd } from '../js/simulation/civ/units/crowdKernel.js';
import { buildBuildingIndex, createBuildingIndex, isPointInLiveBuilding } from '../js/simulation/civ/units/civBuildingIndex.js';
import { helperCount, startCrowdPool } from '../js/simworker/crowdPool.js';

const SIZE = 200, N = 6000;
/** A crowd with armies on top of each other, equal distances, two units on one spot and strays beyond the map edge. */
function fill(mem, seed) {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < N; i++) {
    const f = i % 5, grid = i % 7 === 0;
    let x = 60 + f * 14 + rnd() * 25, y = 60 + rnd() * 40;
    if (grid) { x = Math.round(x); y = Math.round(y); }
    if (i % 500 === 1) { x = mem.x[i - 1]; y = mem.y[i - 1]; }
    if (i % 1500 === 2) { x = -3 - rnd(); y = SIZE + 2; }
    mem.x[i] = x; mem.y[i] = y; mem.id[i] = 1000 + i * 3; mem.order[i] = i; mem.flags[i] = f;
  }
  mem.hostile.fill(0);
  for (let f = 0; f < 5; f++) mem.hostile[f] = f === 4 ? 0 : 15 - 2 ** f; // faction 4 is at peace with all
  mem.tieCell[0] = 8;
}
const separate = (seed) => {
  const mem = crowdMemory(N, SIZE, SIZE);
  fill(mem, seed);
  for (let i = 0; i < N; i++) mem.flags[i] = (i % 40 === 0 ? 2 : i % 30 === 0 ? 1 : 0) + (i % 11 === 0 ? 4 : 0);
  separateCrowd(N, SIZE, SIZE);
  return [mem.ax.slice(0, N), mem.ay.slice(0, N)];
};
const nearest = (seed) => {
  const mem = crowdMemory(N, SIZE, SIZE);
  fill(mem, seed);
  findNearestAll(N, SIZE, SIZE);
  return mem.best.slice(0, N);
};

afterAll(() => installCrowdPool(null, null));

describe('crowd kernel', () => {
  test('nearest enemy equals a search through everybody, ties included', () => {
    const best = nearest(5), mem = crowdMemory(N, SIZE, SIZE);
    let none = 0;
    for (let i = 0; i < N; i++) {
      let found = -1, far = NEAREST_CAP ** 2, key = null;
      if (mem.flags[i] !== 4) for (let j = 0; j < N; j++) {
        if (mem.flags[j] === 4 || mem.flags[j] === mem.flags[i]) continue;
        const d2 = (mem.x[j] - mem.x[i]) ** 2 + (mem.y[j] - mem.y[i]) ** 2;
        if (d2 > far) continue;
        const k = [Math.floor(mem.x[j] / 8), Math.floor(mem.y[j] / 8), j];
        if (d2 === far && found >= 0 && (k[0] - key[0] || k[1] - key[1] || k[2] - key[2]) < 0) continue;
        found = j; far = d2; key = k;
      }
      if (found < 0) none++;
      if (best[i] !== found) throw new Error('unit ' + i + ': ' + best[i] + ' instead of ' + found);
    }
    expect(none).toBeGreaterThan(100);
  }, 20000);

  test('helper threads change no bit', async () => {
    installCrowdPool(null, null);
    const alone = [3, 9, 27].map((s) => [separate(s), nearest(s)]);
    const pool = startCrowdPool({ helpers: 3 });
    for (let n = 0; n < 200 && !pool.helpers(); n++) await Bun.sleep(10);
    expect(pool.helpers()).toBe(3);
    expect(crowdMemory(N, SIZE, SIZE).x.buffer).toBeInstanceOf(SharedArrayBuffer);
    for (let round = 0; round < 20; round++) expect([3, 9, 27].map((s) => [separate(s), nearest(s)])).toEqual(alone);
    pool.dispose();
    expect(pool.helpers()).toBe(0);
    expect(separate(3)).toEqual(alone[0][0]);
  }, 20000);

  test('a helper that dies is replaced by the simulation itself', async () => {
    installCrowdPool(null, null);
    const alone = nearest(3), made = [];
    const pool = startCrowdPool({ helpers: 2, createWorker: () => { const w = new Worker(new URL('../js/simworker/crowdHelper.js', import.meta.url).href); made.push(w); return w; } });
    for (let n = 0; n < 200 && !pool.helpers(); n++) await Bun.sleep(10);
    expect(pool.helpers()).toBe(2);
    made[0].terminate();
    await Bun.sleep(50);
    expect(nearest(3)).toEqual(alone);
    expect(nearest(3)).toEqual(alone);
    pool.dispose();
  }, 20000);

  test('small machines keep their cores', () => {
    expect([undefined, 2, 4, 6, 8, 12, 32].map(helperCount)).toEqual([0, 0, 0, 2, 3, 3, 3]);
  });
});

test('the building index is kept while nothing moves and rebuilt when something does', () => {
  const index = createBuildingIndex(), list = [{ x: 4, y: 4, w: 2, h: 2, hp: 9 }, { x: 20, y: 9, w: 3, h: 3, hp: 9 }];
  buildBuildingIndex(index, list);
  const items = index.items.slice();
  expect(isPointInLiveBuilding(buildBuildingIndex(index, list), 5, 5)).toBe(true);
  expect(index.items.slice()).toEqual(items);
  list[0].x = 40;
  buildBuildingIndex(index, list);
  expect([isPointInLiveBuilding(index, 5, 5), isPointInLiveBuilding(index, 41, 5)]).toEqual([false, true]);
  list.push({ x: 60, y: 60, w: 1, h: 1, hp: 9 });
  expect(isPointInLiveBuilding(buildBuildingIndex(index, list), 60.5, 60.5)).toBe(true);
  list.splice(1, 1);
  expect(isPointInLiveBuilding(buildBuildingIndex(index, list), 21, 10)).toBe(false);
});
