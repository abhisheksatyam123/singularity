// Protects continuous grass/flower flora across zoomed-out pans and wildlife visibility under zoom and crowding.
// Covers civGroundFlora.js and civWildlife.js.
import { test, expect } from 'bun:test';
import { drawGroundFloraPass } from '../js/renderer/civ/civGroundFlora.js';
import { appendCivWildlife } from '../js/renderer/civ/civWildlife.js';

const map = { width: 96, height: 96, seed: 4, tiles: Array.from({ length: 96 ** 2 }, () => ({ terrain: 'grass' })) };
const state = { map, history10k: { enabled: true }, tick: 1 };
test('zoomed-out pans retain grass and flowers throughout shared terrain', () => {
  const saved = globalThis.OffscreenCanvas;
  globalThis.OffscreenCanvas = class { getContext() { return { fillRect() {} }; } };
  try {
    function picture(left) {
      const drawn = [];
      const gi = { getSlot: key => key, push(key, x, y) {
        if (x >= 160 && x < 480) drawn.push([key, x, y].join(':'));
        return true;
      } };
      drawGroundFloraPass(gi, null, state, { minX: left, maxX: left + 64, minY: 0, maxY: 95 },
        (x, y) => ({ x: x * 10, y: y * 10 }), 0.35);
      return drawn.sort();
    }
    const a = picture(0);
    expect(a.some(k => k.includes('flower'))).toBe(true);
    expect(a.some(k => k.includes('tuft'))).toBe(true);
    expect(picture(12)).toEqual(a);
  } finally {
    if (saved) globalThis.OffscreenCanvas = saved;
    else delete globalThis.OffscreenCanvas;
  }
});

test('visible simulated animals survive zoom and crowding', () => {
  const civGame = Array.from({ length: 45 }, (_, id) => ({ id, x: 20 + id, y: 40, species: 'deer', hp: 10, state: 'graze' }));
  for (const zoom of [1, 0.35]) {
    const list = [];
    appendCivWildlife({ ...state, civGame }, list, { camera: { zoom }, zoom, project: (x, y) => ({ x: x * 10, y: y * 8 }),
      tileBounds: { minTx: 0, minTy: 0, maxTx: 95, maxTy: 95 } });
    expect(list.filter(it => it.animal.id != null).length).toBeGreaterThanOrEqual(45);
  }
});
