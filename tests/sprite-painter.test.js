// Protects exact colour byte encoding, pixel-for-pixel plant/animal painting and canvas-free team recolouring.
// Covers worldInstancer.js, spritePainter.js, pixelSprites.js and pixelPeople.js.
import { expect, test } from 'bun:test';
import { ShelfAtlas } from '../js/gpu2d/worldInstancer.js';
import { artCodes, artPalette, packColour, paintedPixels } from '../js/gpu2d/spritePainter.js';
import { paletteFor, pixelArt, pixelRows, PIXEL_PLANT_KINDS } from '../js/renderer/civ/pixelSprites.js';
import { personFrame, personSlot, teamRamp } from '../js/renderer/civ/pixelPeople.js';

const at = (px, w, x, y) => { const i = (y * w + x) * 4; return px[i + 3] ? '#' + [0, 1, 2].map((k) => px[i + k].toString(16).padStart(2, '0')).join('') : null; };

test('colours keep their exact bytes; other notations are refused', () => {
  expect([...new Uint8Array(new Uint32Array([packColour('#12abEF')]).buffer)]).toEqual([0x12, 0xab, 0xef, 255]);
  expect(packColour('rgba(1,2,3,.5)')).toBeNull();
  expect(artPalette((ch) => (ch === 'a' ? 'red' : null))).toBeNull();
  expect(artCodes(['é'])).toBeNull();
  expect([...artCodes(['ab', 'c'], 2)]).toEqual([97, 98, 99, 46]);
});

test('plants and animals are painted pixel for pixel from their rows', () => {
  for (const key of [...PIXEL_PLANT_KINDS, 'deer:idle0:0', 'tree:oak:0', 'wolf:walk1']) {
    const rows = pixelRows(key);
    if (!rows) continue;
    const art = pixelArt(key), px = paintedPixels(art), colours = paletteFor(key);
    rows.forEach((row, y) => { for (let x = 0; x < art.w; x++) expect(at(px, art.w, x, y)).toBe(row[x] === '.' || !colours[row[x]] ? null : colours[row[x]].toLowerCase()); });
  }
});

test('a unit gets its team colours without a canvas', () => {
  const key = 'villager:idle0:SW', team = '#2563eb', frame = personFrame(key), ramp = teamRamp(team);
  let source;
  personSlot({ fineScale: 2, getSlot: (k, make) => { source = make().source; return { k }; } }, key, team);
  expect(source.codes.length).toBe(frame.w * frame.h);
  const px = paintedPixels(source);
  let seen = 0;
  frame.rows.forEach((row, y) => { for (let x = 0; x < frame.w; x++) {
    if (row[x] === '.') expect(at(px, frame.w, x, y)).toBeNull();
    if (ramp[row[x]]) { seen++; expect(at(px, frame.w, x, y)).toBe(ramp[row[x]]); }
  } });
  expect(seen).toBeGreaterThan(0);
});

test('a page packed anew forgets pictures still waiting for it', () => {
  globalThis.GPUTextureUsage ??= { TEXTURE_BINDING: 1, COPY_DST: 2, RENDER_ATTACHMENT: 4, COPY_SRC: 8 };
  const atlas = new ShelfAtlas({ limits: {}, createTexture: () => ({ destroy() {}, depthOrArrayLayers: 1 }) }, { size: 64, maxPages: 1 });
  const art = { codes: new Uint8Array(50 * 50), palette: new Uint32Array(128), w: 50, h: 50 };
  atlas.frame = 1; expect(atlas.add('a', art, 50, 50)).toBeTruthy();
  atlas.frame = 2; expect(atlas.add('b', art, 50, 50)).toBeTruthy();
  expect(atlas.painter.queue.length).toBe(1);
});
