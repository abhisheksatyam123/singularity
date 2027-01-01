// Protects frame store capacity/LRU eviction, negative caching of missing sprites and exact regeneration of dropped unit pictures.
// Covers frameStore.js, pixelPeople.js, people.js and unitFrameBudget.js.
import { afterEach, expect, test } from 'bun:test';
import { createFrameStore } from '../js/renderer/civ/frameStore.js';
import { drawFrame, FRAME_STORE_BYTES, frameStoreStats, hasFrame, personFrame, personFrameKey, personKindFor } from '../js/renderer/civ/pixelPeople.js';
import { PEOPLE_CLIPS, PEOPLE_KINDS } from '../js/renderer/civ/people/people.js';
import { heldPose, setFrameClock } from '../js/renderer/civ/unitFrameBudget.js';

afterEach(() => setFrameClock());

test('the store never exceeds its limit and keeps what is used', () => {
  const gone = [], store = createFrameStore({ limit: 100, sizeOf: () => 10, onDrop: (keys) => gone.push(...keys) });
  store.add('used', 1);
  for (let i = 0; i < 200; i++) {
    store.add('k' + i, i);
    expect(store.get('used')).toBe(1);
    expect(store.stats().bytes).toBeLessThanOrEqual(100);
    for (let j = Math.max(0, i - 3); j <= i; j++) expect(store.has('k' + j)).toBe(true); // the latest stay
  }
  expect(store.has('k0')).toBe(false);
  expect(gone).not.toContain('used');
  expect(new Set(gone).size).toBe(gone.length);
  expect(store.stats().dropped).toBe(gone.length);
  expect(store.stats().bytes).toBe(store.stats().count * 10);
});

test('a missing picture is remembered as missing', () => {
  const store = createFrameStore({ limit: 100, sizeOf: () => 10 });
  store.add('none', null);
  expect(store.get('none')).toBeNull();
  expect(store.get('other')).toBeUndefined();
});

test('dropped unit pictures are drawn again exactly, and held poses survive the drop', () => {
  let pending = [];
  setFrameClock({ now: () => 0, schedule: (fn) => pending.push(fn) });
  const unit = { id: 1, typeId: 'spearman' }, sel = { pose: 'idle', frame: 0, dir8: 4, phase: null };
  const key = personFrameKey(personKindFor('spearman', 1, 2), sel, unit, 2);
  heldPose(unit, sel, 2, '#3a6bb4');
  const first = personFrame(key), copy = { ...first, codes: [...first.codes] };
  fill: for (const light of ['', '#torch', '#lantern', '#lamp']) for (const outfit of ['', '@iron-sarissa-mail', '@iron-fists-', '@bronze-socket-scale', '@bronze-blade-scale', '@stone-flint-tunic']) for (const kind of PEOPLE_KINDS) {
    for (const [clip, n] of Object.entries(PEOPLE_CLIPS[kind])) for (let f = 0; f < n; f++) {
      personFrame(kind + ':' + clip + f + ':SW' + outfit + light);
      expect(frameStoreStats().bytes).toBeLessThanOrEqual(FRAME_STORE_BYTES);
      if (!frameStoreStats().dropped) continue;
      if (frameStoreStats().dropped > 6000) break fill;
    }
  }
  expect(frameStoreStats().dropped).toBeGreaterThan(0);
  const walk = { ...sel, pose: 'walk', frame: 2 };
  for (let i = 0; i < 30; i++) { const run = pending; pending = []; run.forEach((fn) => fn()); heldPose(unit, walk, 2, '#3a6bb4'); }
  expect(heldPose(unit, walk, 2, '#3a6bb4').pose).toBe('walk');
  expect(hasFrame(personFrameKey(personKindFor('spearman', 1, 2), walk, unit, 2))).toBe(true);
  const again = drawFrame(key);
  expect({ ...again, codes: [...again.codes] }).toEqual(copy);
  expect(personFrame(key).rows).toEqual(first.rows);
}, 60000);
