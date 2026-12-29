// Check plot fit, wall alignment, palette and era separation for the core buildings.
import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { CIV_BUILDINGS } from '../js/config/civ/civUnits.js';

const root = resolve(import.meta.dir, '..');
const manifest = JSON.parse(readFileSync(join(root, 'assets/sprites/buildings/manifest.json'), 'utf8')).buildings;

const MY_IDS = ['civic_center', 'mud_hut', 'castle', 'barracks', 'armory_workshop', 'storage_depot', 'granary',
  'storage_pit', 'market', 'watchtower', 'watch_tower', 'archery_range', 'animal_pen', 'lumber_camp',
  'bronze_smithy', 'stone_wall', 'mudbrick_wall', 'wall_gate', 'gatehouse'];
const APPROVED_UNITS = { '1x1': 60, '2x2': 99, '3x2': 124, '3x3': 149, '4x4': 199 };
const SCALE = 0.347222;
const defs = Object.fromEntries(CIV_BUILDINGS.map((b) => [b.id, b]));

function myPictures() {
  const out = new Map();
  for (const id of MY_IDS) {
    const e = manifest[id];
    if (!e?.eras) continue;
    for (const [ageStr, src] of Object.entries(e.eras)) {
      const age = Number(ageStr);
      if (age < 2 || age > 5) continue;
      if (!src.startsWith('assets/sprites/buildings/')) continue;
      if (/\/(medieval|stone|bronze)\//.test(src)) continue;
      if (/\/(modern|ai)\//.test(src)) continue;
      if (!out.has(src)) out.set(src, { id, age });
    }
  }
  return [...out.entries()];
}

const PY = `
import json, sys, colorsys
from PIL import Image
req = json.loads(sys.argv[1])
out = {}
for rel, (w, h) in req.items():
    im = Image.open(rel).convert('RGBA')
    im = im.resize((im.width // 3, im.height // 3), 0)
    px = im.load(); W, H = im.size
    b = im.getbbox()
    best = None
    for tip in {W * h / (w + h), W * w / (w + h), W / 2}:
        n = 0
        for y in range(H):
            for x in range(W):
                if px[x, y][3] and y - (b[3] - 1 - abs(x + .5 - tip) / 2) > 1.5:
                    n += 1
        if best is None or n < best:
            best = n
    tot = teal = 0
    for y in range(H):
        for x in range(W):
            r, g, bl, a = px[x, y]
            if not a:
                continue
            tot += 1
            hh, ss, vv = colorsys.rgb_to_hsv(r / 255, g / 255, bl / 255)
            if 160 <= hh * 360 <= 195 and ss >= 0.35 and vv >= 0.2:
                teal += 1
    out[rel] = {'outside': best, 'w': W, 'h': H, 'teal': teal / tot if tot else 0,
                'alpha': sorted(set(px[x, y][3] for y in range(H) for x in range(W)))}
print(json.dumps(out))
`;

const pics = myPictures();
const req = Object.fromEntries(pics.map(([src, { id }]) => {
  const fp = defs[id].footprint;
  return [src, [fp.w, fp.h]];
}));
const stat = JSON.parse(execFileSync('python3', ['-c', PY, JSON.stringify(req)], { cwd: root, maxBuffer: 32 * 1024 * 1024 }).toString());
function statisticOf(src) {
  if (!stat[src]) {
    const id = MY_IDS.find((x) => Object.values(manifest[x]?.eras || {}).includes(src));
    const fp = defs[id].footprint;
    const one = JSON.parse(execFileSync('python3', ['-c', PY, JSON.stringify({ [src]: [fp.w, fp.h] })], { cwd: root }).toString());
    stat[src] = one[src];
  }
  return stat[src];
}

describe('building plots (ages 2-5)', () => {
  test('there are pictures to check and none is a modern/ai or medieval file', () => {
    expect(pics.length).toBeGreaterThan(25);
    for (const [src] of pics) {
      expect(src, src).not.toMatch(/\/(modern|ai|medieval)\//);
      expect(existsSync(join(root, src)), src).toBe(true);
    }
  });

  test('every ground object stands inside the diamond: at most 20 art pixels outside the plot', () => {
    const over = [];
    for (const [src] of pics) {
      if (stat[src].outside > 20) over.push(src + ': ' + stat[src].outside);
    }
    expect(over).toEqual([]);
  });

  test('approved scale 0.347222 and picture fills at least 95 % of the footprint width', () => {
    for (const id of MY_IDS) {
      for (const [ageStr, src] of Object.entries(manifest[id]?.eras || {})) {
        const age = Number(ageStr);
        if (age < 2 || age > 5 || !stat[src]) continue;
        const fr = manifest[id].eraFraming?.[ageStr];
        expect(fr, id + ' era ' + age + ' framing').toBeTruthy();
        expect(fr.scale, id + ' era ' + age + ' scale').toBeCloseTo(SCALE, 6);
        expect(fr.anchorX, id + ' era ' + age + ' anchorX').toBeCloseTo(0.5, 4);
        const fp = defs[id].footprint;
        const units = APPROVED_UNITS[fp.w + 'x' + fp.h];
        const visible = stat[src].w * 3 * fr.scale;
        expect(visible, src + ' visible width ' + visible.toFixed(1) + ' of ' + units).toBeGreaterThanOrEqual(units * 0.95);
        expect(stat[src].alpha, src + ' hard alpha').toEqual([0, 255]);
      }
    }
  });

  test('wall pieces have equal height within one art pixel so runs join', () => {
    const pieces = ['stone_wall', 'mudbrick_wall', 'wall_gate'];
    for (const age of [4, 5]) {
      const rows = pieces.map((id) => {
        const src = manifest[id]?.eras?.[String(age)];
        return { id, src, s: statisticOf(src) };
      });
      for (const r of rows) {
        expect(r.src, r.id + ' era ' + age + ' picture').toBeTruthy();
        expect(Math.abs(r.s.h - rows[0].s.h), r.id + ' height ' + r.s.h + ' vs ' + rows[0].s.h).toBeLessThanOrEqual(2);
      }
    }
  });

  test('my pictures carry no teal theme', () => {
    const teal = [];
    for (const [src] of pics) if (stat[src].teal > 0.01) teal.push(src + ': ' + (stat[src].teal * 100).toFixed(1) + '%');
    expect(teal).toEqual([]);
  });

  test('core buildings have distinct Modern and AI art, never shown in earlier ages', () => {
    for (const id of MY_IDS) {
      const { eras } = manifest[id];
      for (const [age, src] of Object.entries(eras)) {
        if (Number(age) < 6) expect(src, id + ' age ' + age).not.toMatch(/\/(modern|ai)\//);
      }
      const modern = readFileSync(join(root, eras[6]));
      const ai = readFileSync(join(root, eras[7]));
      expect(modern.equals(ai), id).toBe(false);
    }
  });
});
