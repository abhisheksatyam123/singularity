// The GPU world is drawn on whole art pixels and shifted by the remainder: no shimmer, still smooth and aligned.
import { expect, test } from 'bun:test';
import { pixelSnappedView } from '../js/gpu2d/pixelArt.js';

const cams = [];
for (const zoom of [0.5, 1, 1.4, 1.65, 2.6]) for (const viewW of [1600, 1367]) {
  for (let i = 0; i < 40; i++) cams.push({ x: 812.3 + i * 0.37, y: -91.7 + i * 0.53, zoom, viewW, viewH: 901 });
}
const frac = (v) => v - Math.floor(v);

test('a still point keeps its sub-pixel phase while panning', () => {
  for (const cam of cams) {
    const v = pixelSnappedView(cam, 2);
    const base = pixelSnappedView({ ...cam, x: 812.3, y: -91.7 }, 2);
    const at = (w) => ((900.123 - w.x) * w.zoom + w.viewW / 2) / 2;
    const d = frac(at(v) - at(base) + 0.5) - 0.5;
    expect(Math.abs(d)).toBeLessThan(1e-6);
  }
});

test('shifted world matches the exact camera and covers the viewport', () => {
  for (const cam of cams) {
    const v = pixelSnappedView(cam, 2);
    const exact = (900 - cam.x) * cam.zoom + cam.viewW / 2;
    const world = (900 - v.x) * v.zoom + v.viewW / 2;
    expect(world).toBeCloseTo(exact + v.offX, 6);
    expect(Math.abs(world + v.left - exact)).toBeLessThanOrEqual(0.5 + 1e-6);
    expect(v.left).toBeLessThanOrEqual(0);
    expect(v.top).toBeLessThanOrEqual(0);
    expect(v.left + v.viewW).toBeGreaterThanOrEqual(cam.viewW);
    expect(v.top + v.viewH).toBeGreaterThanOrEqual(cam.viewH);
  }
});

test('the terrain dither moves with the world', () => {
  for (const cam of cams) {
    const a = pixelSnappedView(cam, 2), b = pixelSnappedView({ ...cam, x: cam.x + 6 / cam.zoom }, 2);
    expect((b.ditherX - a.ditherX + 4) % 4).toBe(3); // 6 CSS px = 3 art px
  }
});

test('pixel art off and fixed-view exports use the exact camera', () => {
  const cam = cams[7];
  for (const v of [pixelSnappedView(cam, 1, 1, false), pixelSnappedView(cam, 2, 1, false)]) {
    expect(v).toEqual({ ...cam, offX: 0, offY: 0, left: 0, top: 0, ditherX: 0, ditherY: 0 });
  }
});
