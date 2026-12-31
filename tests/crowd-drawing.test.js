// Protects sprite recording cache invalidation on page repack, x-ray ghost parity and batched health bar geometry/colours.
// Covers worldInstancer.js, civWorldLayer.js and civMarkers.js.
import { expect, test } from 'bun:test';
import { WorldInstancer } from '../js/gpu2d/worldInstancer.js';
import { pushUnitXrays } from '../js/renderer/civ/civWorldLayer.js';
import { createHpBarBatch, drawUnitHpBar } from '../js/renderer/civ/civMarkers.js';

test('recorded sprites come back unchanged, and not once their page was repacked', () => {
  const gi = new WorldInstancer(null, undefined, { atlas: { size: 64, maxPages: 1 } }), src = { width: 40, height: 40 };
  gi.beginFrame();
  const slot = gi.getSlot('a', () => ({ source: src, w: 40, h: 40 }));
  gi.push(slot, 5, 6, 40, 40, 0.5, 1);
  const kept = gi.record(0, 0), sp = [...gi.sp.slice(0, 16)], sh = [...gi.sh.slice(0, 16)];
  gi.beginFrame();
  expect(gi.replay(kept)).toBe(true);
  expect([gi.spCount, gi.shCount]).toEqual([1, 1]);
  expect([...gi.sp.slice(0, 16)]).toEqual(sp);
  expect([...gi.sh.slice(0, 16)]).toEqual(sh);
  expect(gi.atlas.touch(slot)).toBe(true);
  gi.beginFrame();
  gi.getSlot('b', () => ({ source: src, w: 40, h: 40 })); // takes the only page
  expect(gi.replay(kept)).toBe(false);
  expect(gi.atlas.touch(slot)).toBe(false);
});

test('x-ray ghosts are the same as comparing every unit with every tree', () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const box = (seq, w, h) => { const x0 = rnd() * 900 - 50, y0 = rnd() * 700 - 50; return { seq, x0, y0, x1: x0 + w, y1: y0 + h }; };
  const occ = Array.from({ length: 300 }, (_, i) => box(i * 3, 20 + rnd() * 90, 20 + rnd() * 90));
  const units = Array.from({ length: 800 }, (_, i) => ({ ...box(Math.floor(rnd() * 900), 10, 24), sx: i }));
  const got = []; pushUnitXrays({ pushXray: (slot, sx) => { got.push(sx); return true; } }, units, occ);
  const cover = (u, o) => { const w = Math.min(u.x1, o.x1) - Math.max(u.x0, o.x0), h = Math.min(u.y1, o.y1) - Math.max(u.y0, o.y0); return w > 0 && h > 0 ? w * h / 240 : 0; };
  const sums = units.map((u) => occ.reduce((s, o) => s + (o.seq > u.seq ? cover(u, o) : 0), 0));
  const least = Math.min(...got.map((i) => sums[i])), most = Math.max(...units.filter((u) => !got.includes(u.sx)).map((u) => sums[u.sx]));
  expect(got.length).toBeGreaterThan(20);
  expect(least).toBeGreaterThan(most); // one threshold separates ghosts from the rest
});

test('batched health bars fill the same rectangles in the same colours', () => {
  const recorder = () => { const calls = []; return { calls, save() {}, restore() {}, fillStyle: '', fillRect(...r) { calls.push(this.fillStyle + r.join()); } }; };
  const units = [['clubman', 10], ['war_elephant', 40], ['fighter_jet', 80], ['villager', 0]].map(([typeId, hp]) => ({ typeId, hp, maxHp: 100 }));
  const one = recorder(), many = recorder(), batch = createHpBarBatch();
  units.forEach((u, i) => { drawUnitHpBar(one, i * 30, 50, 0.6, u); batch.add(i * 30, 50, 0.6, u); });
  batch.flush(many);
  expect(many.calls.sort()).toEqual(one.calls.sort());
});

test('a full atlas makes room for the next frame by emptying the page used least', () => {
  const gi = new WorldInstancer(null, undefined, { atlas: { size: 128, maxPages: 2 } });
  const get = (k, size) => gi.getSlot(k, () => ({ source: {}, w: size, h: size }));
  gi.beginFrame();
  for (const k of ['a', 'b', 'c', 'd', 'e']) get(k, k === 'e' ? 100 : 20); // four small ones on one page, one large on the other
  expect(gi.atlas.pageCount).toBe(2);
  expect(get('f', 100)).toBeNull();
  gi.beginFrame();
  expect(gi.atlas.has('e')).toBe(false);
  expect(['a', 'b', 'c', 'd'].every((k) => gi.atlas.has(k))).toBe(true);
  expect(get('f', 100)).toBeTruthy();
});
