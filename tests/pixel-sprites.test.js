// One pixel-art style: every sprite uses known palette colours, one pixel size, hard edges; zoom keeps whole pixels.
import { expect, test } from 'bun:test';
import { loadArtScale, setArtScale } from '../js/ui/prefs/artScalePrefs.js';
import { ART_PIXEL_UNITS, ART_SCALES, PIXEL_ZOOMS, campaignPixelScale, stepPixelZoom, zoomForArtScale } from '../js/gpu2d/pixelArt.js';
import { CAT_KINDS } from '../js/renderer/civ/pixelCats.js';
import { FAUNA_KINDS } from '../js/renderer/civ/pixelFauna.js';
import { DEAD_KINDS, WILDLIFE_CLIPS } from '../js/renderer/civ/wildlifeClips.js';
import { animalKeys, catalogue } from '../tools/pixel-studio/catalogue.mjs';
import { PIXEL_DEPOSITS } from '../js/renderer/civ/pixelDeposits.js';
import { PIXEL_TREES } from '../js/renderer/civ/pixelTrees.js';
import { TREES } from '../assets/trees/catalog.js';
import { PIXEL_PLANT_KINDS, paletteColour, pixelRows, pixelate, snapColour } from '../js/renderer/civ/pixelSprites.js';
import { wildlifePixelKey } from '../js/renderer/civ/civWildlife.js';

// Every contract frame that is drawn; a frame that is not drawn yet is replaced in the game (wildlife-animation.test.mjs).
const listed = new Set([...catalogue().values()].flat());
const animals = Object.keys(WILDLIFE_CLIPS).flatMap(animalKeys).filter((k) => listed.has(k));
const deposits = Object.entries(PIXEL_DEPOSITS).flatMap(([type, levels]) => levels.map((_, i) => 'deposit:' + type + ':' + i));
const trees = Object.entries(PIXEL_TREES).flatMap(([id, frames]) => frames.map((_, i) => 'tree:' + id + ':' + i));

test('every tree in the catalog is drawn and all new art stays small', () => {
  for (const t of TREES) if (!t.legacy) expect([t.id, !!PIXEL_TREES[t.id]]).toEqual([t.id, true]);
  const px = [...PIXEL_PLANT_KINDS, ...animals, ...trees, ...deposits].reduce((n, k) => n + pixelRows(k).length * pixelRows(k)[0].length, 0);
  expect(px).toBeLessThan(1050000); // under 25% of one 2048 x 2048 atlas page (with 2x-res trees + 13 new animals)
});

test('all frames of one clip share one width, so the body does not jump sideways', () => {
  for (const [kind, clips] of Object.entries(WILDLIFE_CLIPS)) for (const [clip, n] of Object.entries(clips)) for (const tail of kind === 'deer' ? [':0', ':1'] : ['']) {
    const rows = Array.from({ length: n }, (_, f) => pixelRows(kind + ':' + clip + f + tail));
    if (rows.every(Boolean)) expect([kind, clip, new Set(rows.map((r) => r[0].length)).size]).toEqual([kind, clip, 1]);
  }
});

test('Pixel Studio lists a distinct fall sequence and a still body for every animal', () => {
  for (const [kind, clips] of Object.entries(WILDLIFE_CLIPS)) {
    for (const tail of kind === 'deer' ? [':0', ':1'] : ['']) {
      const frames = Array.from({ length: clips.death }, (_, i) => kind + ':death' + i + tail);
      expect(frames.length).toBeGreaterThanOrEqual(4);
      for (const key of [...frames, kind + ':dead' + tail]) expect(listed.has(key), key).toBe(true);
      expect(new Set(frames.map((key) => pixelRows(key).join())).size, kind).toBe(frames.length);
    }
  }
});

test('every animal is drawn, with a dark outline', () => {
  for (const kind of Object.keys(WILDLIFE_CLIPS)) expect([kind, animals.some((k) => k.startsWith(kind + ':'))]).toEqual([kind, true]);
  for (const kind of DEAD_KINDS) expect([kind, animals.some((k) => k.startsWith(kind + ':dead'))]).toEqual([kind, true]);
  for (const key of animals) if (!key.startsWith('bird:')) expect([key, pixelRows(key).some((r) => [...r].some((c) => paletteColour(c, key) === '#2b1d16'))]).toEqual([key, true]);
});

test('sprites are rectangular and only use palette colours', () => {
  for (const key of [...PIXEL_PLANT_KINDS, ...animals, ...trees, ...deposits]) {
    const rows = pixelRows(key);
    expect(rows.length).toBeGreaterThan(2);
    for (const row of rows) {
      expect([key, row.length]).toEqual([key, rows[0].length]);
      for (const ch of row) if (ch !== '.') expect([key, ch, !!paletteColour(ch, key)]).toEqual([key, ch, true]);
    }
  }
});

test('every deer and boar state maps to an existing sprite', () => {
  for (const kind of ['deer', 'boar']) for (const s of [{}, { grazeAmt: 1 }, { moveBlend: 1, gait: -3 }, { flee: true, gait: 99 }, { dead: true }]) {
    if (kind === 'boar' && s.dead) continue; // boars are decorative and never die
    expect(pixelRows(wildlifePixelKey({ kind, antlers: true, ...s }))).toBeTruthy();
  }
});

test('every cat and ambient animal state maps to an existing sprite', () => {
  const states = [{}, { grazeAmt: 1 }, { moveBlend: 1, gait: 2 }, { flee: true, gait: 99 }, { grazeAmt: 1, timeSec: 5 }, { grazeAmt: 1, timeSec: 40 }];
  for (const s of states) {
    for (const kind of FAUNA_KINDS) expect(pixelRows(wildlifePixelKey({ kind, ...s }))).toBeTruthy();
    for (const species of CAT_KINDS) for (const more of [{}, { petElapsed: 0.2 }, { defensiveSwipeTicks: 9 }, { dead: true }]) expect(pixelRows(wildlifePixelKey({ kind: species, species, ...s, ...more }))).toBeTruthy();
  }
});

test('converted art has hard edges and shared colours', () => {
  const d = new Uint8ClampedArray([200, 100, 50, 255, 200, 100, 50, 60, 10, 200, 30, 200, 0, 0, 0, 0]);
  pixelate(d, 4, 1);
  expect([d[3], d[7], d[11], d[15]]).toEqual([255, 0, 255, 0]);
  expect([...d.slice(0, 3)]).toEqual(snapColour(200, 100, 50));
});

test('campaign zoom steps show whole art pixels', () => {
  for (const z of PIXEL_ZOOMS.slice(1)) expect(z * ART_PIXEL_UNITS).toBeCloseTo(campaignPixelScale(z), 9);
  expect(PIXEL_ZOOMS.slice(1).map(campaignPixelScale)).toEqual([1, 2, 4]);
  expect(stepPixelZoom(1.6, 1)).toBe(3.2);
  expect(stepPixelZoom(1.65, -1)).toBe(1.6);
  expect(stepPixelZoom(3.2, 1)).toBe(3.2);
  expect(stepPixelZoom(0.5, -1)).toBe(0.5);
});

test('art scale is 2x or 4x only and moves a campaign camera to that step', () => {
  expect([...ART_SCALES]).toEqual([2, 4]);
  for (const s of ART_SCALES) expect(PIXEL_ZOOMS).toContain(zoomForArtScale(s));
  expect(loadArtScale()).toBe(2);
  const camera = { zoom: 1.6, zoomAt(f) { this.zoom *= f; } };
  const app = { renderer: { camera }, game: { state: { settings: { civRtsMode: true } } } };
  expect(setArtScale('4', app)).toBe(4);
  expect(camera.zoom).toBeCloseTo(3.2, 9);
  expect(setArtScale(3, app)).toBe(2);
  expect(camera.zoom).toBeCloseTo(1.6, 9);
  app.game.state.settings.civRtsMode = false;
  setArtScale(4, app);
  expect(camera.zoom).toBeCloseTo(1.6, 9);
  setArtScale(2);
});
