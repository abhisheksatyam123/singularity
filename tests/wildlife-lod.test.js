// Protects wildlife view-distance calculation, hot/warm/asleep LOD tiers and boundary hysteresis.
// Covers civWildlife.js.
import { test, expect } from 'bun:test';
import { appendCivWildlife, ambientHerds, advanceHerdLod, herdViewDistance, lodPhase, lodTierForDistance, viewDistanceTiles, SHOW_TILES, HOT_TILES, WARM_TILES, WARM_INTERVAL, WARM_MAX_STEP } from '../js/renderer/civ/civWildlife.js';

const TB = { minTx: 20, minTy: 20, maxTx: 30, maxTy: 30 };
const herdAt = (x, y, key = 7) => ({ key, anchorX: x, anchorY: y, animals: [] });

test('view distance: inside is 0, outside is Chebyshev tiles to the rectangle', () => {
  expect(viewDistanceTiles(25, 25, TB)).toBe(0);
  expect(viewDistanceTiles(20, 30, TB)).toBe(0);
  expect(viewDistanceTiles(18, 25, TB)).toBe(2);
  expect(viewDistanceTiles(18, 15, TB)).toBe(5);
  expect(viewDistanceTiles(NaN, 25, TB)).toBe(Infinity);
  expect(herdViewDistance(herdAt(35, 25), TB)).toBe(5);
  expect(herdViewDistance(null, TB)).toBe(Infinity);
});

test('tiers: hot covers the drawn margin, warm is a wider band, then asleep', () => {
  expect(HOT_TILES).toBeGreaterThan(SHOW_TILES); // no pop-in: live before drawable
  expect(WARM_TILES).toBeGreaterThan(HOT_TILES);
  expect(HOT_TILES).toBeLessThan(WARM_TILES);
  expect(lodTierForDistance(0)).toBe('hot');
  expect(lodTierForDistance(SHOW_TILES)).toBe('hot');
  expect(lodTierForDistance(HOT_TILES - 2)).toBe('hot');
  expect(lodTierForDistance(WARM_TILES - 2)).toBe('warm');
  expect(lodTierForDistance(WARM_TILES + 1)).toBe('asleep');
  expect(lodTierForDistance(Infinity)).toBe('asleep');
});

test('hysteresis: a tier is held past its boundary, so boundary cameras do not flap', () => {
  expect(lodTierForDistance(HOT_TILES + 1, 'hot')).toBe('hot');
  expect(lodTierForDistance(HOT_TILES + 3, 'hot')).not.toBe('hot');
  expect(lodTierForDistance(HOT_TILES + 1, 'asleep')).toBe('warm'); // wakes via warm, not straight hot
  expect(lodTierForDistance(WARM_TILES + 1, 'warm')).toBe('warm');
  expect(lodTierForDistance(WARM_TILES + 3, 'warm')).toBe('asleep');
});

test('warm herds update at a lower, staggered frequency; hot herds every frame', () => {
  const warm = herdAt(30 + WARM_TILES - 3, 25); // distance WARM_TILES-3
  let steps = 0, total = 0;
  for (let t = 0; t < 2; t += 1 / 60) { const s = advanceHerdLod(warm, 1 / 60, TB); if (s > 0) { steps++; total += s; expect(s).toBeLessThanOrEqual(WARM_MAX_STEP); } }
  expect(warm._lodTier).toBe('warm');
  expect(steps).toBeLessThan(2 * 60); // not every frame
  expect(steps).toBeGreaterThan(0);
  expect(total).toBeLessThanOrEqual(2 + WARM_MAX_STEP);
  expect(WARM_INTERVAL).toBeGreaterThan(1 / 60);
  // staggering spreads distinct keys across the interval
  const phases = new Set(Array.from({ length: 32 }, (_, k) => lodPhase(k).toFixed(4)));
  expect(phases.size).toBeGreaterThan(8);
  for (let k = 0; k < 32; k++) { expect(lodPhase(k)).toBeGreaterThanOrEqual(0); expect(lodPhase(k)).toBeLessThan(WARM_INTERVAL); expect(lodPhase(k)).toBe(lodPhase(k)); }
});

test('hot herds are updated smoothly with the full dt', () => {
  const hot = herdAt(25, 25);
  for (let i = 0; i < 10; i++) expect(advanceHerdLod(hot, 1 / 60, TB)).toBeCloseTo(1 / 60);
  expect(hot._lodTier).toBe('hot');
});

test('distant herds sleep and banking no time: waking has no catch-up jump', () => {
  const far = herdAt(90, 90);
  for (let i = 0; i < 600; i++) expect(advanceHerdLod(far, 1 / 60, TB)).toBe(0);
  expect(far._lodTier).toBe('asleep');
  // camera jumps to the herd: first hot step is exactly one frame's dt, never the slept time
  const near = { ...TB, minTx: 85, maxTx: 95, minTy: 85, maxTy: 95 };
  expect(advanceHerdLod(far, 1 / 60, near)).toBeCloseTo(1 / 60);
  // a long pause delivered as one huge dt to a warm herd is capped, the excess dropped
  const warm = herdAt(30 + WARM_TILES - 3, 25);
  advanceHerdLod(warm, 1 / 60, TB); // promote to warm
  expect(advanceHerdLod(warm, 100, TB)).toBeLessThanOrEqual(WARM_MAX_STEP);
  // paused clock: nothing advances
  expect(advanceHerdLod(warm, 0, TB)).toBe(0);
  expect(advanceHerdLod(null, 1, TB)).toBe(0);
});

const map = { width: 96, height: 96, seed: 4, tiles: Array.from({ length: 96 ** 2 }, () => ({ terrain: 'grass' })) };
const project = (x, y) => ({ x: x * 10, y: y * 8 });
function frame(stateOverrides, tb, timeSec, tick) {
  const list = [];
  appendCivWildlife({ map, history10k: { enabled: true }, tick: tick ?? 1, civGame: [], ...stateOverrides },
    list, { camera: { zoom: 1 }, zoom: 1, project, tileBounds: tb, timeSec });
  return list;
}

test('a visible member wakes a group even when its anchor is far away', () => {
  const herd = herdAt(44, 25);
  herd.animals.push({ x: 29, y: 25 });
  expect(advanceHerdLod(herd, 0.025, TB)).toBe(0.025);
});

test('a retained sleeping herd freezes its timers, then wakes on camera return', () => {
  const wide = { minTx: 0, minTy: 0, maxTx: 95, maxTy: 95 };
  frame({}, wide, 0, 1);
  const h = ambientHerds(map).find(g => g.anchorX > 20 && g.animals.length && g.animals.every(a => a.x > g.anchorX - 4));
  expect(h).toBeTruthy();
  const before = JSON.stringify(h.animals);
  const away = { ...wide, maxTx: h.anchorX - 13 };
  for (let i = 1; i <= 40; i++) frame({}, away, i / 40, 1 + i);
  expect(ambientHerds(map)).toContain(h);
  expect(h._lodTier).toBe('asleep');
  expect(JSON.stringify(h.animals)).toBe(before);
  frame({}, wide, 1.025, 42);
  expect(h._lodTier).toBe('hot');
  expect(JSON.stringify(h.animals)).not.toBe(before);
});

test('integration: a herd entering the view is drawn (no pop-in gap) and moves smoothly', () => {
  frame({}, { minTx: 40, minTy: 40, maxTx: 60, maxTy: 60 }, 0, 1);
  const herd = ambientHerds(map)[0];
  expect(herd).toBeTruthy();
  const tb = { minTx: Math.floor(herd.anchorX) - 2, minTy: Math.floor(herd.anchorY) - 2, maxTx: Math.floor(herd.anchorX) + 2, maxTy: Math.floor(herd.anchorY) + 2 };
  let t = 0.025, drawn = 0;
  for (let i = 0; i < 5; i++) { const list = frame({}, tb, t += 0.025, 2 + i); drawn += list.filter(it => herd.animals.includes(it.animal)).length; }
  expect(drawn).toBeGreaterThan(0);
});
