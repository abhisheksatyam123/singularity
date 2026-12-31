// Protects urgent-first deduplicated picture worker dispatch, fallback on worker error and byte parity with main-thread drawing.
// Covers pictureWorkers.js, pixelPeople.js and unitFrameBudget.js.
import { afterEach, expect, test } from 'bun:test';
import { createPictureWorkers } from '../js/renderer/civ/pictureWorkers.js';
import { acceptFrame, drawFrame, personFrame } from '../js/renderer/civ/pixelPeople.js';
import { clearHeldPoses, heldPose, MAX_THREAD_LAG, setFrameClock, setPictureWorkers } from '../js/renderer/civ/unitFrameBudget.js';

afterEach(() => { setPictureWorkers(null); setFrameClock(); });

const fakeCrew = () => { const crew = []; return { crew, createWorker: () => { const w = { sent: [], postMessage(k) { this.sent.push(k); }, terminate() { this.gone = true; } }; crew.push(w); return w; } }; };

test('keys are shared between idle workers, urgent ones first, each only once', () => {
  const { crew, createWorker } = fakeCrew(), got = [];
  const pool = createPictureWorkers({ threads: 2, createWorker, onPicture: (k) => got.push(k) });
  for (let i = 0; i < 9; i++) pool.request('k' + i);
  pool.request('fall', true); pool.request('k3'); pool.feed();
  expect(crew[0].sent[0]).toEqual(['fall', 'k0', 'k1', 'k2', 'k3', 'k4']);
  expect(crew[1].sent[0]).toEqual(['k5', 'k6', 'k7', 'k8']);
  crew[0].onmessage({ data: [{ key: 'fall', frame: {} }, { key: 'k0', frame: null }] });
  expect(got).toEqual(['fall']);
  expect(pool.request('k0')).toBe(false); // refused: drawn by the caller
});

test('a broken worker hands the drawing back', () => {
  const { crew, createWorker } = fakeCrew(); let failed = 0;
  const warn = console.warn; console.warn = () => {};
  const pool = createPictureWorkers({ threads: 2, createWorker, onPicture() {}, onFail: () => failed++ });
  crew[0].onerror({ message: 'no' }); crew[1].onerror({ message: 'no' }); console.warn = warn;
  expect([failed, pool.active, pool.request('a'), crew[1].gone]).toEqual([1, false, false, true]);
});

test('a real worker makes the same art as the main thread', async () => {
  const keys = ['villager:walk1:S', 'clubman:idle0:W', 'villager:idle0:S#torch'], got = new Map();
  const pool = createPictureWorkers({ threads: 1, onPicture: (k, f) => got.set(k, f) });
  for (const k of keys) pool.request(k);
  pool.feed();
  for (let i = 0; i < 200 && got.size < keys.length; i++) await new Promise((r) => setTimeout(r, 25));
  pool.stop();
  for (const k of keys) {
    const f = personFrame(k), g = got.get(k);
    expect([g.w, g.h, g.px, g.py, g.lamps]).toEqual([f.w, f.h, f.px, f.py, f.lamps]);
    expect(Buffer.from(g.codes).equals(Buffer.from(f.codes))).toBe(true);
  }
});

test('a unit keeps its earlier pose until the worker answers, and never for long', () => {
  let next = null; const asked = [];
  setFrameClock({ now: () => 0, schedule: (fn) => { next = fn; } });
  const pool = { active: true, request: (k) => { asked.push(k); return true; }, cancel() {}, feed() {} };
  setPictureWorkers(pool);
  const unit = { id: 1, typeId: 'clubman' }, sel = (pose, frame) => ({ pose, frame, dir8: 4, srcDir: 4 });
  expect(heldPose(unit, sel('idle', 0), 0, '#fff').pose).toBe('idle');
  expect(heldPose(unit, sel('walk', 1), 0, '#fff').pose).toBe('idle');
  expect(asked.length).toBeGreaterThan(0);
  let shown = 'idle', frames = 0;
  while (shown === 'idle' && frames < 100) { next(); frames++; shown = heldPose(unit, sel('walk', 1), 0, '#fff').pose; }
  expect(frames).toBeLessThanOrEqual(MAX_THREAD_LAG + 1);
  clearHeldPoses();
});

test('an accepted frame still gives rows to a canvas', () => {
  const k = 'villager:walk2:SW', { codes, w, h, px, py, lamps, rows } = drawFrame(k);
  acceptFrame(k, { codes, w, h, px, py, lamps });
  expect(personFrame(k).codes).toBe(codes);
  expect(personFrame(k).rows).toEqual(rows);
  expect(rows.length).toBe(h);
});
