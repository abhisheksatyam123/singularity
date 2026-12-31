// Protects GPU sprite grid alignment under pan/zoom/DPR, dirty-rect clearing and gap-free integer line/ellipse plotting.
// Covers pixelArt.js, pixelOverlay.js and civUnitSprites.js.
import { expect, test } from 'bun:test';
import { pixelSnappedView, zoomForArtScale } from '../js/gpu2d/pixelArt.js';
import {
  createPixelOverlay,
  overlayGridMetrics,
  overlayCompositeRect,
  plotLine,
  plotEllipse,
} from '../js/renderer/civ/pixelOverlay.js';
import {
  clearUnitCorpses,
  recordDeadUnitCorpse,
  deleteDeadUnitCorpse,
  collectDetachedCorpses,
  setGpuCorpseFlushActive,
  flushUnitCorpsesForFrame,
} from '../js/renderer/civ/civUnitSprites.js';

function makeMockCtx() {
  const ops = [];
  const stack = [];
  const ctx = {
    ops,
    fillStyle: '#000',
    globalAlpha: 1,
    imageSmoothingEnabled: true,
    setTransform(...args) { ops.push(['setTransform', ...args]); },
    clearRect(...args) { ops.push(['clearRect', ...args]); },
    fillRect(...args) { ops.push(['fillRect', ...args]); },
    drawImage(...args) { ops.push(['drawImage', ...args, { smooth: ctx.imageSmoothingEnabled }]); },
    save() { stack.push({ smooth: ctx.imageSmoothingEnabled, fill: ctx.fillStyle, alpha: ctx.globalAlpha }); ops.push(['save']); },
    restore() { const st = stack.pop(); if (st) { ctx.imageSmoothingEnabled = st.smooth; ctx.fillStyle = st.fill; ctx.globalAlpha = st.alpha; } ops.push(['restore']); },
  };
  return ctx;
}

function makeMockFactory() {
  const created = [];
  const createCanvas = (w, h) => {
    const ctx = makeMockCtx();
    const cv = { width: w, height: h, getContext: () => ctx, _ctx: ctx };
    created.push(cv);
    return cv;
  };
  return { createCanvas, created };
}

test('overlay grid coincides with GPU sprite cells while panning at 2x/4x and dpr 1/2', () => {
  for (const scale of [2, 4]) {
    const zoom = zoomForArtScale(scale); // 1.6 for 2x, 3.2 for 4x
    for (const dpr of [1, 2]) {
      const baseCam = { x: 412.37, y: -128.91, zoom, viewW: 1280, viewH: 800 };
      const baseView = pixelSnappedView(baseCam, scale, dpr, true);
      const baseMetrics = overlayGridMetrics(baseView, scale);
      // Exact world-to-art-pixel position of a fixed world point (500.25, -40.75)
      const worldPoint = { x: 500.25, y: -40.75 };
      const artPos = (cam, v, m) => {
        const sx = (worldPoint.x - cam.x) * cam.zoom + cam.viewW / 2;
        const sy = (worldPoint.y - cam.y) * cam.zoom + cam.viewH / 2;
        return { ax: sx * m.scale + m.tx, ay: sy * m.scale + m.ty };
      };
      const p0 = artPos(baseCam, baseView, baseMetrics);

      for (let i = 0; i < 30; i++) {
        const cam = { ...baseCam, x: baseCam.x + i * 0.41, y: baseCam.y + i * 0.67 };
        const view = pixelSnappedView(cam, scale, dpr, true);
        const m = overlayGridMetrics(view, scale);
        const rect = overlayCompositeRect(view, dpr);

        // Canvas covers whole art pixels matching gpuCanvas CSS size
        expect(m.w * scale).toBe(view.viewW);
        expect(m.h * scale).toBe(view.viewH);
        // Composite destination aligns to exact whole device pixels
        expect(rect.devLeft).toBe(Math.round(rect.devLeft));
        expect(rect.devTop).toBe(Math.round(rect.devTop));
        expect(rect.devWidth).toBe(view.viewW * dpr);
        expect(rect.devHeight).toBe(view.viewH * dpr);
        // Same world point lands on the same art-pixel sub-phase as the camera pans
        const pi = artPos(cam, view, m);
        const dx = (pi.ax - p0.ax) - Math.round(pi.ax - p0.ax);
        const dy = (pi.ay - p0.ay) - Math.round(pi.ay - p0.ay);
        expect(Math.abs(dx)).toBeLessThan(1e-6);
        expect(Math.abs(dy)).toBeLessThan(1e-6);
        // World-space screen pos maps identically to GPU sprite shader: (sx + offX) / pxScale
        const sx = (worldPoint.x - cam.x) * cam.zoom + cam.viewW / 2;
        const sy = (worldPoint.y - cam.y) * cam.zoom + cam.viewH / 2;
        expect(pi.ax).toBeCloseTo((sx + view.offX) / scale, 6);
        expect(pi.ay).toBeCloseTo((sy + view.offY) / scale, 6);
      }
    }
  }
});

test('pixelOverlay skips composite when empty and clears only dirty rect', () => {
  const { createCanvas, created } = makeMockFactory();
  const ov = createPixelOverlay({ createCanvas });
  const mainCtx = makeMockCtx();
  const view = pixelSnappedView({ x: 100, y: 200, zoom: 1.6, viewW: 640, viewH: 360 }, 2, 2, true);

  // Frame 1: nothing drawn -> skip composite
  expect(ov.begin(view, 2, 2)).toBe(true);
  expect(ov.flush(mainCtx)).toBe(false);
  expect(mainCtx.ops.filter((o) => o[0] === 'drawImage').length).toBe(0);
  expect(created.length).toBe(1);

  // Frame 2: draw a bar -> single nearest-neighbour composite at exact view rect
  ov.begin(view, 2, 2);
  ov.bar(120, 80, 26, 5, 0.5);
  expect(ov.flush(mainCtx)).toBe(true);
  const draws = mainCtx.ops.filter((o) => o[0] === 'drawImage');
  expect(draws.length).toBe(1);
  expect(draws[0][2]).toBe(view.left);
  expect(draws[0][3]).toBe(view.top);
  expect(draws[0][4]).toBe(view.viewW);
  expect(draws[0][5]).toBe(view.viewH);
  // Every fillRect on the art canvas used integer coordinates
  const fills = created[0]._ctx.ops.filter((o) => o[0] === 'fillRect');
  expect(fills.length).toBeGreaterThanOrEqual(3);
  for (const [, x, y, w, h] of fills) {
    expect(Number.isInteger(x)).toBe(true);
    expect(Number.isInteger(y)).toBe(true);
    expect(Number.isInteger(w)).toBe(true);
    expect(Number.isInteger(h)).toBe(true);
  }
  // Check imageSmoothingEnabled was disabled on mainCtx during composite
  expect(draws[0][6].smooth).toBe(false);
  expect(mainCtx.imageSmoothingEnabled).toBe(true); // restored after save/restore

  // Frame 3: nothing drawn -> clears only previous dirty rect, skips drawImage
  const offOps = created[0]._ctx.ops;
  offOps.length = 0;
  ov.begin(view, 2, 2);
  const clears = offOps.filter((o) => o[0] === 'clearRect');
  expect(clears.length).toBe(1);
  expect(clears[0][3]).toBeLessThan(created[0].width);
  expect(clears[0][4]).toBeLessThan(created[0].height);
  expect(ov.flush(mainCtx)).toBe(false);
  expect(mainCtx.ops.filter((o) => o[0] === 'drawImage').length).toBe(1);
});

test('plotLine and plotEllipse emit integer art-pixel coordinates with no gaps', () => {
  const linePts = [];
  plotLine(10, 10, 22, 16, (x, y) => linePts.push([x, y]));
  expect(linePts[0]).toEqual([10, 10]);
  expect(linePts[linePts.length - 1]).toEqual([22, 16]);
  for (let i = 1; i < linePts.length; i++) {
    expect(Math.abs(linePts[i][0] - linePts[i - 1][0])).toBeLessThanOrEqual(1);
    expect(Math.abs(linePts[i][1] - linePts[i - 1][1])).toBeLessThanOrEqual(1);
  }

  const ellPts = [];
  plotEllipse(50, 30, 16, 8, (x, y) => ellPts.push([x, y]), { dashOn: 3, dashOff: 2 });
  expect(ellPts.length).toBeGreaterThan(20);
  for (const [x, y] of ellPts) {
    expect(Number.isInteger(x)).toBe(true);
    expect(Number.isInteger(y)).toBe(true);
    expect(Math.abs(x - 50)).toBeLessThanOrEqual(16);
    expect(Math.abs(y - 30)).toBeLessThanOrEqual(8);
  }
});

test('detached corpses are collected once after removal from civUnits and Canvas2D flush is suppressed during GPU pass', () => {
  clearUnitCorpses();
  const prevWin = globalThis.window;
  const state = { civUnits: [{ id: 101, typeId: 'clubman', x: 10, y: 12, action: 'dead' }] };
  globalThis.window = { __game: { state }, __renderer: { camera: { zoom: 1.6, worldToScreen: (x, y) => ({ x, y }) } } };
  try {
    const t0 = 1000;
    recordDeadUnitCorpse(state.civUnits[0], '#ef4444', 0, t0, state);
    // While still in state.civUnits, detached collector skips it (drawn once in live pass)
    expect(collectDetachedCorpses(state, t0 + 100, 1).length).toBe(0);

    // Once removed from state.civUnits, detached collector returns it sorted once
    state.civUnits = [];
    const list = collectDetachedCorpses(state, t0 + 200, 2);
    expect(list.length).toBe(1);
    expect(list[0].corpse.id).toBe(101);
    expect(list[0].alpha).toBe(1);

    // While GPU corpse pass is active, Canvas2D flush returns 0 (no double draw)
    setGpuCorpseFlushActive(true);
    const dummyCtx = makeMockCtx();
    expect(flushUnitCorpsesForFrame(dummyCtx, 1.6, null, 2)).toBe(0);
    expect(dummyCtx.ops.length).toBe(0);
    setGpuCorpseFlushActive(false);

    // Delete works
    deleteDeadUnitCorpse(101);
    expect(collectDetachedCorpses(state, t0 + 300, 3).length).toBe(0);

    // Expiry prunes automatically after fall(800) + hold(800) + fade(2050)
    recordDeadUnitCorpse({ id: 202, typeId: 'spearman', x: 5, y: 6, action: 'dead' }, '#3b82f6', 0, t0, state);
    expect(collectDetachedCorpses(state, t0 + 4000, 4).length).toBe(0);
  } finally {
    setGpuCorpseFlushActive(false);
    clearUnitCorpses();
    globalThis.window = prevWin;
  }
});
