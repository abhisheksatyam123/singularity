// Protects the pixel-art work confirmation pins: stepped animation frames, integer art-pixel
// fillRect drawing (no text/arcs/antialiasing) and distinct readable tools per gather action.
// Covers workMarkerArt.js and its use from rtsOverlay.js.
import { expect, test, describe } from 'bun:test';
import { drawWorkMarker, isWorkMarkerAction, workMarkerFrame } from '../js/ui/hud/workMarkerArt.js';

const ACTIONS = ['chop', 'mine', 'forage', 'farm', 'build'];

function makeMockCtx() {
  const rects = [];
  const calls = [];
  const ctx = {
    rects,
    calls,
    fillStyle: '#000',
    globalAlpha: 1,
    imageSmoothingEnabled: true,
    save() { calls.push('save'); },
    restore() { calls.push('restore'); },
    fillRect(x, y, w, h) { rects.push({ x, y, w, h, color: ctx.fillStyle, alpha: ctx.globalAlpha }); },
    beginPath() { calls.push('beginPath'); },
    arc() { calls.push('arc'); },
    fill() { calls.push('fill'); },
    fillText() { calls.push('fillText'); },
    stroke() { calls.push('stroke'); },
  };
  return ctx;
}

describe('work marker frames', () => {
  test('eight stepped frames cover the 950ms marker with two swings', () => {
    const frames = [];
    for (let i = 0; i < 8; i++) frames.push(workMarkerFrame((i + 0.5) / 8).frame);
    expect(frames).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(workMarkerFrame(0).frame).toBe(0);
    expect(workMarkerFrame(1).frame).toBe(7);
    expect(workMarkerFrame(0).raise).toBe(1);
    expect(workMarkerFrame(0.31)).toMatchObject({ frame: 2, strike: 1, spark: 1 });
    expect(workMarkerFrame(0.44)).toMatchObject({ frame: 3, spark: 2 });
    expect(workMarkerFrame(0.31).raise).toBe(0);
    expect(workMarkerFrame(0.95).alpha).toBeLessThan(1);
    // Sparks only appear on the two strike/impact frames of each swing.
    const sparkFrames = frames.filter((f) => workMarkerFrame((f + 0.5) / 8).spark);
    expect(sparkFrames).toEqual([2, 3, 6]);
  });

  test('recognises only the work actions', () => {
    for (const a of ACTIONS) expect(isWorkMarkerAction(a)).toBe(true);
    for (const a of ['move', 'attack_move', '', undefined, 'chop ', 'CHOP']) expect(isWorkMarkerAction(a)).toBe(false);
  });
});

describe('work marker drawing', () => {
  test('every action and frame draws crisp integer art pixels only', () => {
    for (const action of ACTIONS) {
      const seen = new Set();
      for (let f = 0; f < 8; f++) {
        const ctx = makeMockCtx();
        drawWorkMarker(ctx, 100, 200, action, (f + 0.5) / 8);
        expect(ctx.calls.filter((c) => c !== 'save' && c !== 'restore')).toEqual([]);
        expect(ctx.calls).toEqual(['save', 'restore']);
        expect(ctx.rects.length).toBeGreaterThan(80);
        for (const r of ctx.rects) {
          expect(Number.isInteger(r.x)).toBe(true);
          expect(Number.isInteger(r.y)).toBe(true);
          expect(r.w).toBe(2);
          expect(r.h).toBe(2);
          expect(r.x % 2).toBe(100 % 2);
          expect(r.y % 2).toBe((200 - 2) % 2);
          expect(r.x).toBeGreaterThanOrEqual(100 - 16);
          expect(r.x).toBeLessThanOrEqual(100 + 20);
          expect(r.y).toBeGreaterThanOrEqual(200 - 44);
          expect(r.y).toBeLessThanOrEqual(200 - 2);
          expect(r.color).toMatch(/^#[0-9a-f]{6}$/);
          seen.add(r.color);
        }
      }
      // Dark plaque, light rim highlight and several tool tones: not a flat silhouette.
      expect(seen.size).toBeGreaterThanOrEqual(8);
      expect(seen.has('#0c1219')).toBe(true);
      expect(seen.has('#1b2836')).toBe(true);
    }
  });

  test('each action has its own accent rim and unknown actions draw nothing', () => {
    const accents = { chop: '#a3e675', mine: '#88d9ff', forage: '#ffe477', farm: '#8fe06a', build: '#ffbb68' };
    expect(new Set(Object.values(accents)).size).toBe(ACTIONS.length);
    for (const action of ACTIONS) {
      const ctx = makeMockCtx();
      drawWorkMarker(ctx, 0, 0, action, 0.31);
      expect(ctx.rects.some((r) => r.color === accents[action])).toBe(true);
    }
    const ctx = makeMockCtx();
    drawWorkMarker(ctx, 0, 0, 'move', 0.3);
    expect(ctx.rects.length).toBe(0);
  });
});
