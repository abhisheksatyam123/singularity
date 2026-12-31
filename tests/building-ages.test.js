// Artist B (job T11): later-age looks of the core buildings. Every age a player
// reaches for these buildings must resolve to a picture drawn for this age (or an
// allowed shared neighbour), the PNGs must be real hard-alpha pixel art, and the
// manifest framing must stay on the building's footprint/anchor.
// Round 2 (reviewer): approved size = scale 0.347222 and picture widths 2x2 96 art px (99 units),
// 3x2 120 (124), 3x3 144 (149), 1x1 walls/gate/house 60 art px (~60 units).
import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { PAINTED_MAX_ERA } from '../js/renderer/core/paintedSprites.js';
import { CIV_BUILDINGS } from '../js/config/civ/civUnits.js';

const root = resolve(import.meta.dir, '..');
const manifest = JSON.parse(readFileSync(join(root, 'assets/sprites/buildings/manifest.json'), 'utf8'));
const points = JSON.parse(readFileSync(join(root, 'tools/data/building-activity/building-points-ages.json'), 'utf8'));

const REQUIRED = {
  civic_center: { 2: 'iron', 4: 'gunpowder', 5: 'industrial', 6: 'modern', 7: 'ai' },
  mud_hut: { 2: 'iron', 3: 'gunpowder', 4: 'gunpowder', 5: 'industrial', 6: 'modern', 7: 'ai' },
  castle: { 4: 'gunpowder', 5: 'gunpowder', 6: 'modern', 7: 'ai' },
  barracks: { 2: 'iron', 4: 'gunpowder', 5: 'industrial', 6: 'modern', 7: 'ai' },
  armory_workshop: { 2: 'iron', 3: 'iron', 4: 'industrial', 5: 'industrial', 6: 'modern', 7: 'ai' },
  storage_depot: { 2: 'iron', 4: 'industrial', 5: 'industrial', 6: 'modern', 7: 'ai' },
  granary: { 2: 'iron', 4: 'industrial', 5: 'industrial', 6: 'modern', 7: 'ai' },
  storage_pit: { 4: 'gunpowder', 5: 'gunpowder', 6: 'modern', 7: 'ai' },
  market: { 4: 'gunpowder', 5: 'gunpowder', 6: 'modern', 7: 'ai' },
  watchtower: { 4: 'gunpowder', 5: 'gunpowder', 6: 'modern', 7: 'ai' },
  watch_tower: { 4: 'gunpowder', 5: 'gunpowder', 6: 'modern', 7: 'ai' },
  archery_range: { 2: 'iron', 4: 'gunpowder', 5: 'gunpowder', 6: 'modern', 7: 'ai' },
  animal_pen: { 2: 'iron', 3: 'iron', 4: 'industrial', 5: 'industrial', 6: 'modern', 7: 'ai' },
  lumber_camp: { 2: 'iron', 3: 'iron', 4: 'industrial', 5: 'industrial', 6: 'modern', 7: 'ai' },
  bronze_smithy: { 2: 'iron', 3: 'iron', 4: 'industrial', 5: 'industrial', 6: 'modern', 7: 'ai' },
  stone_wall: { 4: 'gunpowder', 5: 'gunpowder', 6: 'modern', 7: 'ai' },
  mudbrick_wall: { 4: 'gunpowder', 5: 'gunpowder', 6: 'modern', 7: 'ai' },
  wall_gate: { 4: 'gunpowder', 5: 'gunpowder', 6: 'modern', 7: 'ai' },
  gatehouse: { 4: 'gunpowder', 5: 'gunpowder', 6: 'modern', 7: 'ai' },
};

// Round-2 batch rebuilt at the approved scale (the rest follow in later batches).
const SCALE = 0.347222;
const R2 = {
  civic_center: { canvas: [144, 144], ages: [2, 4, 5], units: 149 },
  mud_hut: { canvas: [60, 60], ages: [2, 3, 4, 5], units: 60 },
  barracks: { canvas: [120, 96], ages: [2, 4, 5], units: 124 },
  stone_wall: { canvas: [60, 60], ages: [4, 5], units: 60 },
  mudbrick_wall: { canvas: [60, 60], ages: [4, 5], units: 60 },
  wall_gate: { canvas: [60, 60], ages: [4, 5], units: 60 },
};
// Round-3 batch: ages 2-5 of the other 13 buildings (ages 6-7 belong to artist A from here on).
const R3 = {
  armory_workshop: { canvas: [96, 96], ages: [2, 3, 4, 5], units: 99 },
  bronze_smithy: { canvas: [96, 96], ages: [2, 3, 4, 5], units: 99 },
  animal_pen: { canvas: [96, 96], ages: [2, 3, 4, 5], units: 99 },
  storage_depot: { canvas: [96, 96], ages: [2, 4, 5], units: 99 },
  granary: { canvas: [96, 96], ages: [2, 4, 5], units: 99 },
  storage_pit: { canvas: [96, 96], ages: [4, 5], units: 99 },
  market: { canvas: [120, 96], ages: [4, 5], units: 124 },
  archery_range: { canvas: [120, 96], ages: [2, 4, 5], units: 124 },
  lumber_camp: { canvas: [96, 96], ages: [2, 3, 4, 5], units: 99 },
  castle: { canvas: [192, 192], ages: [4, 5], units: 199 },
  gatehouse: { canvas: [96, 96], ages: [4, 5], units: 99 },
  watchtower: { canvas: [72, 116], ages: [4, 5], units: 60 },
  watch_tower: { canvas: [72, 116], ages: [4, 5], units: 60 },
};
// Batch H1 (ages 6-7 redraw, batch 1): civic_center 6/7, mud_hut 6/7, stone_wall 6, wall_gate 6.
const H1 = {
  civic_center: { canvas: [144, 144], ages: [6, 7], units: 149 },
  mud_hut: { canvas: [60, 60], ages: [6, 7], units: 60 },
  stone_wall: { canvas: [60, 60], ages: [6], units: 60 },
  wall_gate: { canvas: [60, 60], ages: [6], units: 60 },
};
// Batch H2 (ages 6-7 redraw, batch 2): walls, gatehouse, towers, castle, barracks.
const H2 = {
  stone_wall: { canvas: [60, 60], ages: [6, 7], units: 60 },
  mudbrick_wall: { canvas: [60, 60], ages: [6, 7], units: 60 },
  wall_gate: { canvas: [60, 60], ages: [6, 7], units: 60 },
  gatehouse: { canvas: [96, 96], ages: [6, 7], units: 99 },
  watchtower: { canvas: [72, 116], ages: [6, 7], units: 60 },
  watch_tower: { canvas: [72, 116], ages: [6, 7], units: 60 },
  castle: { canvas: [192, 192], ages: [6, 7], units: 199 },
  barracks: { canvas: [120, 96], ages: [6, 7], units: 124 },
};
// Merge age lists when a building appears in more than one batch map.
function mergedSpecs(...maps) {
  const out = {};
  for (const map of maps) for (const [id, spec] of Object.entries(map)) {
    const prev = out[id];
    out[id] = prev ? { ...spec, ages: [...new Set([...prev.ages, ...spec.ages])].sort((a, b) => a - b) } : spec;
  }
  return out;
}
const ALL_SPECS = mergedSpecs(R2, R3, H1, H2);
const WALL_PIECES = ['stone_wall', 'mudbrick_wall', 'wall_gate'];

const legacyKeep = {
  civic_center: { 0: 'assets/sprites/buildings/stone/civic_center_v2.png', 1: 'assets/sprites/buildings/bronze/civic_center.png', 3: 'assets/sprites/buildings/medieval/civic_center.png' },
  mud_hut: { 0: 'assets/sprites/buildings/stone/mud_hut_v2.png', 1: 'assets/sprites/buildings/stone/mud_hut.png' },
  castle: { 3: 'assets/sprites/buildings/medieval/castle.png' },
  market: { 3: 'assets/sprites/buildings/medieval/market.png' },
  watchtower: { 3: 'assets/sprites/buildings/medieval/watchtower.png' },
  gatehouse: { 3: 'assets/sprites/buildings/medieval/gatehouse.png' },
};

function artSizes() {
  const out = {};
  for (const id of Object.keys(REQUIRED)) for (const sub of new Set(Object.values(REQUIRED[id]))) {
    const rel = `assets/sprites/buildings/${sub}/${id}.png`;
    out[rel] = join(root, rel);
  }
  return out;
}

// One python process reads every new PNG: size, hard alpha, colour count and opaque bbox (PNG px = 3x art px).
const PY = `
import json, sys
from PIL import Image
files = json.loads(sys.argv[1])
out = {}
for rel, path in files.items():
    im = Image.open(path).convert('RGBA')
    px = im.load(); w, h = im.size
    alphas = set(); cols = set(); x0 = y0 = 10**9; x1 = y1 = -1
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            alphas.add(a)
            if a:
                cols.add((r, g, b))
                if x < x0: x0 = x
                if y < y0: y0 = y
                if x > x1: x1 = x
                if y > y1: y1 = y
    out[rel] = {'w': w, 'h': h, 'alphas': sorted(alphas), 'colors': len(cols),
                'bbox': [x0, y0, x1 + 1, y1 + 1] if x1 >= 0 else None}
print(json.dumps(out))
`;
const meta = JSON.parse(execFileSync('python3', ['-c', PY, JSON.stringify(artSizes())], { maxBuffer: 32 * 1024 * 1024, cwd: root }).toString());

const defById = Object.fromEntries(CIV_BUILDINGS.map((b) => [b.id, b]));
const relOf = (id, age) => `assets/sprites/buildings/${REQUIRED[id][age]}/${id}.png`;
const artHeight = (m) => (m.bbox[3] - m.bbox[1]) / 3;

const lookups = JSON.parse(execFileSync(process.execPath, ['tests/fixtures/building-lookups.mjs', ...Object.keys(REQUIRED)], {
  cwd: root, encoding: 'utf8', timeout: 10000,
}));

describe('later-age building looks', () => {
  test('every requested age maps to its new picture and the manifest keeps older looks', () => {
    for (const [id, ages] of Object.entries(REQUIRED)) {
      const entry = manifest.buildings[id];
      expect(entry, `${id} manifest entry`).toBeTruthy();
      for (const [ageStr, sub] of Object.entries(ages)) {
        const rel = `assets/sprites/buildings/${sub}/${id}.png`;
        expect(entry.eras?.[ageStr], `${id} era ${ageStr}`).toBe(rel);
        expect(existsSync(join(root, rel)), rel).toBe(true);
      }
      for (const [ageStr, rel] of Object.entries(legacyKeep[id] || {})) {
        expect(entry.eras?.[ageStr], `${id} keeps legacy era ${ageStr}`).toBe(rel);
      }
    }
  });

  test('every new picture is hard-alpha pixel art, uncut, at most 32 colours', () => {
    for (const [rel, m] of Object.entries(meta)) {
      expect(m.alphas.every((a) => a === 0 || a === 255), `${rel} hard alpha`).toBe(true);
      expect(m.w % 3, `${rel} 3x width`).toBe(0);
      expect(m.h % 3, `${rel} 3x height`).toBe(0);
      expect(m.colors, `${rel} colours`).toBeLessThanOrEqual(32);
      expect(m.bbox, `${rel} not empty`).toBeTruthy();
      const [x0, y0, x1, y1] = m.bbox;
      expect(y0, `${rel} clips top`).toBeGreaterThan(0);
      expect(y1, `${rel} clips bottom`).toBeLessThan(m.h);
      expect(x1 - x0, `${rel} width`).toBeGreaterThan(40 * 3);
    }
  });

  test('round 2 + 3 batches: approved scale 0.347222 and visible width >= 95% of the footprint width', () => {
    for (const [id, spec] of Object.entries(ALL_SPECS)) {
      const def = defById[id];
      expect(def, `${id} in CIV_BUILDINGS`).toBeTruthy();
      const [CW, CH] = spec.canvas;
      const cy = CH - Math.floor(CW / 4) - 2;
      const anchors = new Set();
      for (const age of spec.ages) {
        const rel = relOf(id, age);
        const m = meta[rel];
        expect([m.w / 3, m.h / 3], `${rel} art canvas`).toEqual([CW, CH]);
        const fr = manifest.buildings[id].eraFraming?.[String(age)];
        expect(fr, `${id} eraFraming[${age}]`).toBeTruthy();
        expect(fr.scale, `${id} age ${age} scale`).toBeCloseTo(SCALE, 6);
        expect(fr.anchorX, `${id} age ${age} anchorX`).toBeCloseTo(0.5, 4);
        expect(fr.anchorY, `${id} age ${age} anchorY`).toBeCloseTo(cy / CH, 3);
        anchors.add(JSON.stringify([fr.anchorX, fr.anchorY, fr.scale]));
        const visibleW = (m.bbox[2] - m.bbox[0]) * fr.scale;
        expect(visibleW, `${id} age ${age} visible width ${visibleW.toFixed(1)} of ${spec.units}`).toBeGreaterThanOrEqual(spec.units * 0.95);
        const groundRow = m.h - m.bbox[3];
        expect(groundRow <= 5 * 3, `${id} age ${age} ground line`).toBe(true);
      }
      expect(anchors.size, `${id} keeps one anchor for every age`).toBe(1);
      if (id === 'mud_hut' || WALL_PIECES.includes(id)) expect(def.footprint, id).toEqual({ w: 1, h: 1 });
      if (id === 'barracks' || id === 'market' || id === 'archery_range') expect(def.footprint, id).toEqual({ w: 3, h: 2 });
      if (id === 'civic_center') expect(def.footprint, id).toEqual({ w: 3, h: 3 });
      if (id === 'castle') expect(def.footprint, id).toEqual({ w: 4, h: 4 });
      if (id === 'watchtower' || id === 'watch_tower') expect(def.footprint, id).toEqual({ w: 1, h: 1 });
    }
  });

  test('wall and gate pieces have equal heights within one art pixel and join along a line', () => {
    for (const age of [4, 5, 6, 7]) {
      const pieces = WALL_PIECES;
      const rows = pieces.map((id) => {
        const rel = relOf(id, age);
        const m = meta[rel];
        const fr = manifest.buildings[id].eraFraming[String(age)];
        return { id, rel, m, fr, artH: artHeight(m), top: m.bbox[1] / 3, bottom: m.bbox[3] / 3 };
      });
      const ref = rows[0];
      for (const r of rows) {
        expect(r.m.w / 3, `${r.rel} canvas width`).toBe(60);
        expect(r.m.h / 3, `${r.rel} canvas height`).toBe(60);
        expect(r.fr.scale, `${r.rel} scale`).toBeCloseTo(SCALE, 6);
        expect(r.fr.anchorX, `${r.rel} anchorX`).toBe(ref.fr.anchorX);
        expect(r.fr.anchorY, `${r.rel} anchorY`).toBe(ref.fr.anchorY);
        expect((r.m.bbox[2] - r.m.bbox[0]) * r.fr.scale, `${r.rel} fills the tile`).toBeGreaterThanOrEqual(60 * 0.93);
        expect(Math.abs(r.artH - ref.artH), `${r.rel} height ${r.artH} vs ${ref.artH} art px`).toBeLessThanOrEqual(1);
        expect(Math.abs(r.top - ref.top), `${r.rel} top row`).toBeLessThanOrEqual(1);
        expect(Math.abs(r.bottom - ref.bottom), `${r.rel} ground row`).toBeLessThanOrEqual(1);
      }
    }
  });

  test('animation points file covers every new picture and stays inside its canvas', () => {
    for (const [id, ages] of Object.entries(REQUIRED)) {
      for (const [ageStr, sub] of Object.entries(ages)) {
        const rel = `assets/sprites/buildings/${sub}/${id}.png`;
        const rec = points.buildings?.[id]?.[ageStr];
        expect(rec, `${id} era ${ageStr} points`).toBeTruthy();
        expect(rec.file).toBe(rel);
        const [CW, CH] = rec.canvas;
        const ours = Number(ageStr) <= 5 || Boolean(H1[id]?.ages.includes(Number(ageStr))) || Boolean(H2[id]?.ages.includes(Number(ageStr)));
        if (ours) {
          expect(meta[rel].w / 3).toBe(CW);
          expect(meta[rel].h / 3).toBe(CH);
        }
        if (ALL_SPECS[id] && ALL_SPECS[id].ages.includes(Number(ageStr))) {
          expect(rec.scale, `${rel} points scale`).toBeCloseTo(SCALE, 6);
        }
        for (const kind of ['chimney', 'fire', 'window', 'door', 'moving']) {
          expect(Array.isArray(rec.points?.[kind]), `${rel} ${kind} list`).toBe(true);
          for (const p of rec.points[kind]) {
            expect(p.length === 2 || p.length === 4, `${rel} ${kind} shape`).toBe(true);
            for (const v of p) expect(Number.isFinite(v)).toBe(true);
            const x0 = p[0], y0 = p[1], x1 = p.length === 4 ? p[2] : p[0], y1 = p.length === 4 ? p[3] : p[1];
            expect(x0 >= 0 && y0 >= 0 && x1 <= CW && y1 <= CH, `${rel} ${kind} in canvas`).toBe(true);
          }
        }
      }
    }
  });

  test('rendered lookup and HUD lookup show the right age picture, with no era cap left', async () => {
    const { skipLegacyPainted } = await import('../js/renderer/civ/civBuildingModels.js');
    for (const [id, ages] of Object.entries(REQUIRED)) {
      expect(PAINTED_MAX_ERA[id], `${id} no PAINTED_MAX_ERA cap`).toBeUndefined();
      for (let age = 0; age <= 7; age++) {
        expect(skipLegacyPainted(id, age), `${id} age ${age} not skipped`).toBe(false);
      }
      for (const [ageStr, sub] of Object.entries(ages)) {
        const rel = ageStr === '2' ? 'assets/sprites/buildings/early/iron/' + id + '.png' : `assets/sprites/buildings/${sub}/${id}.png`;
        const got = lookups[id][ageStr].world;
        expect(got?.src, `${id} world age ${ageStr}`).toBe(rel);
        expect(got.eraIndex).toBe(Number(ageStr));
        const hud = lookups[id][ageStr].hud;
        expect(hud, `${id} HUD age ${ageStr}`).toBe(rel);
        expect(lookups[id][7].hud, `${id} HUD age 7`).toBe(manifest.buildings[id].eras['7'] || manifest.buildings[id].src);
      }
    }
  });

  test('wall_gate_y pictures exist for both new ages and gateFacing picks them for y walls', () => {
    for (const [age, sub] of [[6, 'modern'], [7, 'ai']]) {
      const rel = 'assets/sprites/buildings/' + sub + '/wall_gate_y.png';
      expect(existsSync(join(root, rel)), rel).toBe(true);
      const entry = manifest.buildings.wall_gate_y;
      expect(entry, 'wall_gate_y manifest entry').toBeTruthy();
      expect(entry.eras?.[String(age)], 'wall_gate_y era ' + age).toBe(rel);
      const fr = entry.eraFraming?.[String(age)];
      expect(fr.scale, 'wall_gate_y era ' + age + ' scale').toBeCloseTo(SCALE, 6);
      expect(fr.anchorX).toBeCloseTo(0.5, 4);
      expect(fr.anchorY).toBeCloseTo(43 / 60, 3);
      const rec = points.buildings?.wall_gate_y?.[String(age)];
      expect(rec?.file, 'wall_gate_y era ' + age + ' points').toBe(rel);
      expect(rec.canvas).toEqual([60, 60]);
      for (const kind of ['chimney', 'fire', 'window', 'door', 'moving']) expect(Array.isArray(rec.points?.[kind])).toBe(true);
    }
    expect(lookups.wall_gate[6].x).toEqual({ typeId: 'wall_gate', mirror: false });
    expect(lookups.wall_gate[6].y).toEqual({ typeId: 'wall_gate_y', mirror: false });
    expect(lookups.wall_gate[7].y).toEqual({ typeId: 'wall_gate_y', mirror: false });
    // Older ages have no _y picture in the same folder, so they keep the mirrored fallback.
    expect(lookups.wall_gate[5].y).toEqual({ typeId: 'wall_gate', mirror: true });
    expect(lookups.barracks[6].y).toEqual({ typeId: 'barracks', mirror: false });
  });
});
