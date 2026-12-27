// Ground plants: leaning frames keep their roots and pixels, wind is smooth, movers part the grass.
import { expect, test } from 'bun:test';
import { PIXEL_PLANT_KINDS, pixelRows } from '../js/renderer/civ/pixelSprites.js';
import { SWAY_KINDS, collectMovers, leanFrame, partAt, pieces, swayLevel, swayRows, windAt, windLevel } from '../js/renderer/civ/plantSway.js';

const solid = (rows) => rows.join('').replace(/\./g, '').split('').sort().join('');
const width = (rows) => Math.max(...rows.map((r) => r.length));

test('every listed kind is a real plant; rigid things never sway', () => {
  for (const kind of Object.keys(SWAY_KINDS)) expect(PIXEL_PLANT_KINDS).toContain(kind);
  for (const kind of ['pebbles', 'log_moss', 'fallen_log', 'moss_pad', 'mushroom_red', 'clover_patch']) expect(swayLevel(kind)).toBe(0);
  for (const kind of ['shrub_green', 'sapling_pine']) expect(swayLevel(kind)).toBe(1);
  for (const kind of ['tuft_tall', 'reeds', 'fern', 'lupine']) expect(swayLevel(kind)).toBe(2);
});

test('leaning frames shift whole rows, keep roots and anchor, and detach nothing', () => {
  for (const kind of Object.keys(SWAY_KINDS)) {
    const rows = pixelRows(kind), w = width(rows);
    for (const frame of [1, 2, 3, 4]) {
      const out = swayRows(rows, frame), pad = (width(out) - w) / 2, tag = kind + '~' + frame;
      expect(Number.isInteger(pad) && pad > 0, tag).toBe(true);
      expect(out.length, tag).toBe(rows.length);
      expect(solid(out), tag).toBe(solid(rows));
      expect(pieces(out), tag).toBeLessThanOrEqual(pieces(rows));
      let prev = 0;
      for (let y = rows.length - 1; y >= 0; y--) {
        expect(out[y].length, tag).toBe(w + 2 * pad);
        const src = rows[y].padEnd(w, '.');
        if (!/[^.]/.test(src)) continue;
        const s = out[y].search(/[^.]/) - pad - src.search(/[^.]/);
        expect(out[y].replace(/^\.+|\.+$/g, ''), tag).toBe(src.replace(/^\.+|\.+$/g, ''));
        if (y === rows.length - 1) expect(s, tag).toBe(0);
        expect(s * (frame < 3 ? 1 : -1), tag).toBeGreaterThanOrEqual(prev); // never less towards the top
        prev = Math.abs(s);
      }
      expect(prev, tag).toBeGreaterThan(0);
    }
    expect(swayRows(rows, 2), kind).not.toEqual(swayRows(rows, 1));
    expect(swayRows(rows, 0)).toBe(rows);
  }
});

test('mirrored plants lean the same way on screen', () => {
  expect([leanFrame(1, 1, false), leanFrame(2, 1, false), leanFrame(1, -1, false), leanFrame(2, -1, false)]).toEqual([1, 2, 4, 3]);
  expect([leanFrame(1, 1, true), leanFrame(2, 1, true), leanFrame(1, -1, true)]).toEqual([4, 3, 1]);
  expect(leanFrame(0, 1, false)).toBe(0);
});

test('wind is continuous, travels, and is often calm', () => {
  let calm = 0, strong = 0, n = 0;
  for (let i = 0; i < 20000; i++) {
    const x = (i * 7.31) % 97, y = (i * 3.17) % 89, t = 1000 + i * 0.113;
    const w = windAt(x, y, t);
    expect(w >= 0 && w <= 1).toBe(true);
    expect(Math.abs(windAt(x, y, t + 1 / 60) - w)).toBeLessThan(0.05);
    expect(Math.abs(windAt(x + 0.05, y, t) - w)).toBeLessThan(0.05);
    n++; if (!windLevel(x, y, t)) calm++; if (windLevel(x, y, t) === 2) strong++;
  }
  expect(calm / n).toBeGreaterThan(0.5);
  expect(calm / n).toBeLessThan(0.85);
  expect(strong).toBeGreaterThan(0);
  // the same gust arrives later further downwind
  const d = 3 * 0.7071;
  expect(windAt(10 + d, 10 - d, 50 + 3 / 2.2)).toBeCloseTo(windAt(10, 10, 50), 3);
  // one plant changes lean only a few times a second at most
  let changes = 0, last = windLevel(12.3, 4.5, 0);
  for (let f = 1; f <= 60 * 120; f++) { const l = windLevel(12.3, 4.5, f / 60); if (l !== last) changes++; last = l; }
  expect(changes).toBeLessThan(240);
});

test('only visible movers part plants, away from themselves', () => {
  const bounds = { minX: 0, maxX: 20, minY: 0, maxY: 20 };
  const state = {
    civUnits: [{ x: 5, y: 5, action: 'walk' }, { x: 8, y: 8, action: 'idle' }, { x: 11, y: 11, action: 'walk', insideBuildingId: 1 },
      { x: 50, y: 50, action: 'walk' }, { x: 14, y: 14, action: 'walk', secret: true }],
    civGame: [{ x: 17, y: 3, state: 'flee' }, { x: 3, y: 17, state: 'graze' }],
  };
  expect(collectMovers(state, bounds, (u) => u.secret)).toBe(true);
  expect(partAt(5.2, 5)).toBe(2);
  expect(partAt(4.8, 5)).toBe(-2);
  expect(partAt(5.5, 5)).toBe(1);
  expect(partAt(5.7, 5)).toBe(0);
  expect(partAt(17.2, 3)).toBe(2);
  for (const [x, y] of [[8.1, 8], [11.1, 11], [50.1, 50], [14.1, 14], [3.1, 17]]) expect(partAt(x, y)).toBe(0);
  expect(collectMovers({}, bounds)).toBe(false);
  expect(partAt(5.2, 5)).toBe(0);
});
