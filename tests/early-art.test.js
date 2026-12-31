// Protects early building variant plot fit, world/HUD sprite parity, field harvest/regrowth cells and construction handoff.
// Covers assets/sprites/buildings/manifest.json, civRtsEras.js and civUnits.js.
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import manifest from '../assets/sprites/buildings/manifest.json' with { type: 'json' };
import fields from '../assets/sprites/buildings/early/fields.json' with { type: 'json' };
import { CIV_ERAS } from '../js/config/civ/civRtsEras.js';
import { CIV_BUILDINGS } from '../js/config/civ/civUnits.js';
import { cropFrame } from '../js/renderer/civ/civResourceArt.js';
import { siteFrame } from '../js/renderer/civ/earlyArt.js';
import { ART_PIXEL_UNITS } from '../js/gpu2d/pixelArt.js';
import { BUILDING_VISUAL_SCALE } from '../js/renderer/core/paintedSprites.js';

test('all early building variants fit their plots and resolve identically in the world and HUD', () => {
  const looks = JSON.parse(execFileSync(process.execPath, ['tests/fixtures/building-lookups.mjs', ...Object.keys(manifest.native)]));
  const files = new Set();
  let count = 0;
  for (const def of CIV_BUILDINGS) {
    const first = Math.max(def.eraMin ?? 0, CIV_ERAS.findIndex(e => e.id === def.eraId));
    if (def.battleLabOnly || first > 2) continue;
    for (let age = first; age <= 2; age++) {
      count++;
      const { world, hud } = looks[def.id][age];
      const dir = age === 2 && ['wonder_colossus', 'wonder_pyramids'].includes(def.id) ? 'bronze' : ['stone', 'bronze', 'iron'][age];
      expect(world.src).toBe('assets/sprites/buildings/early/' + dir + '/' + def.id + '.png');
      expect(hud).toBe(world.src);
      expect(world.scale * BUILDING_VISUAL_SCALE).toBeCloseTo(ART_PIXEL_UNITS, 6);
      expect(looks[def.id][3].world?.native).not.toBe(true);
      files.add(hud);
      const { data, width, height } = PNG.sync.read(readFileSync(hud));
      const { w, h } = def.footprint;
      expect(width - 2, def.id).toBeLessThanOrEqual(def.id === 'wall_gate' ? 50 : (w + h) * 24);
      expect(height - 2).toBeLessThanOrEqual(152);
      expect(world.anchorY).toBeGreaterThan(0.45);
      expect(world.anchorY).toBeLessThan(1);
      const colors = new Set();
      for (let i = 0; i < data.length; i += 4) {
        if (!data[i + 3]) continue;
        const x = i / 4 % width, y = Math.floor(i / 4 / width);
        if (data[i + 3] !== 255 || !x || !y || x === width - 1 || y === height - 1) throw Error('Soft or clipped: ' + hud);
        colors.add(data.readUInt32BE(i));
      }
      expect(colors.size).toBeGreaterThanOrEqual(10);
      expect(colors.size).toBeLessThanOrEqual(32);
      for (const p of world.points) expect(p.x >= 0 && p.x + (p.w || 0) <= width && p.y >= 0 && p.y + (p.h || 0) <= height, hud).toBe(true);
    }
  }
  expect(count).toBe(79);
  expect(files.size).toBe(77);
});

test('harvest and regrowth choose real field cells; construction hands off to the specific building', () => {
  const node = { kind: 'farm', id: 9, x: 1.5, y: 2.5, maxAmount: 60 };
  const faction = { unlockedTechs: ['crop_rotation', 'irrigation_canals'] };
  const frames = [0, 12, 36, 60].map(amount => cropFrame({ ...node, amount }, faction));
  expect(frames[0]).toBe('tilled');
  expect(frames[2]).toBe('rotation');
  expect(new Set(frames).size).toBe(4);
  expect(cropFrame({ ...node, amount: 60 }, faction)).toBe(frames[3]);
  for (const age of [0, 1, 2]) {
    for (const pct of [0, 0.4]) frames.push(siteFrame('granary', age, pct));
    expect(siteFrame('granary', age, 0.7)).toBeNull();
  }
  expect(siteFrame('granary', 3, 0.1)).toBeNull();
  expect(siteFrame('mud_hut', 0, 0.45)).toBe('hut_frame');
  expect(siteFrame('wonder_colosseum', 2, 0.5)).toBe('wonder_frame');
  for (const key of frames) expect(fields[key], key).toBeTruthy();
  const { width, height } = PNG.sync.read(readFileSync('assets/sprites/buildings/early/fields.png'));
  for (const { x, y, w, h } of Object.values(fields)) expect(x >= 0 && y >= 0 && x + w <= width && y + h <= height).toBe(true);
});
