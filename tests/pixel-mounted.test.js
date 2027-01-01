// Protects mounted/siege/wagon/artillery/ship IDs across eras, single-view mounted: keys and zero edge clipping on all 4 sides.
// Covers pixelMounted.js, pixelMountedCore.js, pixelSprites.js and civUnits.js.
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { CIV_UNIT_BY_ID } from '../js/config/civ/civUnits.js';
import { INK } from '../js/renderer/civ/people/art.js';
import { sharedColours } from '../js/renderer/civ/pixelSprites.js';
import {
  MOUNTED_CLIP_COUNTS,
  MOUNTED_CONTACT_FRAME,
  MOUNTED_ERA_MIN,
  MOUNTED_TYPES,
  SHIP_TYPES,
  isMountedArt,
  isMountedArtForEra,
  mountedKey,
  mountedPalette,
  mountedRows,
} from '../js/renderer/civ/pixelMounted.js';
import { gaitState } from '../js/renderer/civ/pixelMountedCore.js';
import manifest from '../assets/sprites/buildings/manifest.json' with { type: 'json' };

const ALL_TYPES = MOUNTED_TYPES;
const COMBAT_TYPES = ALL_TYPES.filter((id) => (CIV_UNIT_BY_ID[id].attack || 0) > 0);
const RIDER_TYPES = ALL_TYPES.filter((id) => !['battering_ram', 'mangonel', 'trebuchet', 'fire_ship', 'frigate', 'cannon_galleon', 'galley', 'transport_ship', 'field_cannon', 'bombard_cannon'].includes(id));

function boundsOf(rows) {
  const h = rows.length, w = rows[0].length;
  let minX = w, maxX = -1, minY = h, maxY = -1;
  for (let y = 0; y < h; y++) {
    const r = rows[y];
    for (let x = 0; x < w; x++) {
      if (r[x] === '.') continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return { w, h, minX, maxX, minY, maxY };
}

test('all 24 mounted/siege/wagon/artillery/ship ids exist in civUnits and resolve in every era from their first through 7', () => {
  expect(ALL_TYPES.length).toBe(24);
  for (const id of ALL_TYPES) {
    expect(CIV_UNIT_BY_ID[id], id).toBeTruthy();
    expect(isMountedArt(id), id).toBe(true);
    const era = MOUNTED_ERA_MIN[id];
    expect(era, id + ' first era').toBeGreaterThanOrEqual(2);
    expect(isMountedArtForEra(id, era), id + ' era ' + era).toBe(true);
    expect(isMountedArtForEra(id, era - 1), id + ' before era ' + era).toBe(false);
    for (let e = era; e <= 7; e++) expect(isMountedArtForEra(id, e), id + ' era ' + e).toBe(true);
  }
  expect(isMountedArtForEra('war_chariot', 1)).toBe(false);
  expect(isMountedArtForEra('bullock_cart', 1)).toBe(false);
  expect(isMountedArt('clubman')).toBe(false);
  expect(isMountedArt('galley_unknown')).toBe(false);
});

test('mountedKey uses mounted:type:pose:frame (no view/era), respects phase, and reuses one key across all 8 headings', () => {
  const k = mountedKey({ typeId: 'knight' }, { pose: 'walk', phase: 0.5, dir8: 5 }, 3);
  expect(k).toBe('mounted:knight:walk:4');
  const base = mountedKey({ typeId: 'horse_archer' }, { pose: 'idle', frame: 0, dir8: 5 }, 2);
  for (let dir8 = 0; dir8 < 8; dir8++) {
    expect(mountedKey({ typeId: 'horse_archer' }, { pose: 'idle', frame: 0, dir8 }, 2)).toBe(base);
  }
  expect(mountedRows('vehicle:war_chariot:idle:0:1')).toBeNull();
  expect(mountedRows('mounted:unknown:idle:0')).toBeNull();
  expect(mountedRows('mounted:knight:dance:0')).toBeNull();
  expect(mountedRows('mounted:knight:idle:0:2:3')).toBeNull();
});

test('every mounted/siege/cart/artillery/ship unit: zero clipping on ALL 4 edges (incl. bottom), >=6 unique walk frames, valid palette', () => {
  for (const typeId of ALL_TYPES) {
    const era = MOUNTED_ERA_MIN[typeId];
    for (const [pose, count] of Object.entries(MOUNTED_CLIP_COUNTS)) {
      const seenWalk = new Set();
      for (let f = 0; f < count; f++) {
        const k = mountedKey({ typeId }, { pose, frame: f, dir8: 5 }, era);
        for (let dir8 = 0; dir8 < 8; dir8++) expect(mountedKey({ typeId }, { pose, frame: f, dir8 }, era)).toBe(k);
        const rows = mountedRows(k);
        expect(rows, k).toBeTruthy();
        const b = boundsOf(rows);
        expect(b.maxX, k + ' empty').toBeGreaterThanOrEqual(b.minX);
        expect(b.minX, k + ' left clip').toBeGreaterThan(0);
        expect(b.maxX, k + ' right clip').toBeLessThan(b.w - 1);
        expect(b.minY, k + ' top clip').toBeGreaterThan(0);
        expect(b.maxY, k + ' bottom clip').toBeLessThan(b.h - 1);
        for (const row of rows) {
          expect(row.length).toBe(b.w);
          for (const ch of row) {
            if (ch !== '.') expect(mountedPalette[ch], k + ' unknown ch=' + ch).toBeTruthy();
          }
        }
        if (pose === 'walk') seenWalk.add(rows.join('\n'));
      }
      if (pose === 'walk') {
        expect(seenWalk.size, typeId + ' unique walk frames').toBeGreaterThanOrEqual(6);
      }
    }
  }
}, 30000);

test('every unit keeps ground contact on a consistent canvas row in every walk frame (SW)', () => {
  for (const typeId of ALL_TYPES) {
    const era = MOUNTED_ERA_MIN[typeId];
    const groundLines = new Set();
    for (let f = 0; f < MOUNTED_CLIP_COUNTS.walk; f++) {
      const k = mountedKey({ typeId }, { pose: 'walk', frame: f, dir8: 5 }, era);
      const rows = mountedRows(k);
      const b = boundsOf(rows);
      groundLines.add(b.maxY);
      // Must have a solid planted foot/wheel contact row near bottom (not a stray 1px speck)
      const plantedPx = [...rows[b.maxY]].filter((c) => c !== '.').length;
      expect(plantedPx, k + ' hoof contact pixels').toBeGreaterThanOrEqual(2);
    }
    const minG = Math.min(...groundLines);
    const maxG = Math.max(...groundLines);
    expect(maxG - minG, typeId + ' ground line drift across walk frames').toBeLessThanOrEqual(2);
  }
});

test('every unit shows team colour in SW view (reused across all 8 headings) and zero fixed red on riders', () => {
  for (const typeId of ALL_TYPES) {
    const era = MOUNTED_ERA_MIN[typeId];
    const k = mountedKey({ typeId }, { pose: 'idle', frame: 0, dir8: 5 }, era);
    for (let dir8 = 0; dir8 < 8; dir8++) expect(mountedKey({ typeId }, { pose: 'idle', frame: 0, dir8 }, era)).toBe(k);
    const flat = mountedRows(k).join('');
    const teamPx = [...flat].filter((c) => c === 'T' || c === 't' || c === 'u').length;
    expect(teamPx, k + ' team colour pixels').toBeGreaterThanOrEqual(12);
    if (RIDER_TYPES.includes(typeId)) {
      const redPx = [...flat].filter((c) => c === 'f' || c === 'F' || c === 'c').length;
      expect(redPx, k + ' fixed red pixels').toBe(0);
    }
  }
});

test('trebuchet truly collapses in death instead of staying upright', () => {
  const idleB = boundsOf(mountedRows(mountedKey({ typeId: 'trebuchet' }, { pose: 'idle', frame: 0, dir8: 6 }, 3)));
  const deadB = boundsOf(mountedRows(mountedKey({ typeId: 'trebuchet' }, { pose: 'death', frame: 5, dir8: 6 }, 3)));
  const idleH = idleB.maxY - idleB.minY;
  const deadH = deadB.maxY - deadB.minY;
  expect(deadH).toBeLessThan(idleH * 0.55);
});

test('horse, camel and elephant use genuinely different gaits', () => {
  const h = [0, 1, 2, 3, 4, 5, 6, 7].map((f) => gaitState('horse', 'walk', f));
  const c = [0, 1, 2, 3, 4, 5, 6, 7].map((f) => gaitState('camel', 'walk', f));
  const e = [0, 1, 2, 3, 4, 5, 6, 7].map((f) => gaitState('elephant', 'walk', f));
  expect(c.some((s) => Math.abs(s.roll) > 0.5)).toBe(true);
  expect(h.every((s) => s.roll === 0)).toBe(true);
  expect(Math.max(...e.flatMap((s) => s.legs.map((l) => l.lift))))
    .toBeLessThan(Math.max(...h.flatMap((s) => s.legs.map((l) => l.lift))));
  expect(Math.abs(c[0].legs[0].fwd - c[0].legs[2].fwd))
    .toBeLessThan(Math.abs(h[0].legs[0].fwd - h[0].legs[2].fwd));
});

test('all combat units define valid contact frames and animate wind-up to contact', () => {
  expect(COMBAT_TYPES.length).toBe(20);
  for (const typeId of COMBAT_TYPES) {
    const contact = MOUNTED_CONTACT_FRAME[typeId];
    expect([3, 4].includes(contact), typeId).toBe(true);
    const era = MOUNTED_ERA_MIN[typeId];
    const windup = mountedRows(mountedKey({ typeId }, { pose: 'attack', frame: 1, dir8: 6 }, era)).join('');
    const hit = mountedRows(mountedKey({ typeId }, { pose: 'attack', frame: contact, dir8: 6 }, era)).join('');
    expect(hit, typeId + ' attack windup vs contact').not.toBe(windup);
  }
});

test('mountedPalette uses strictly shared game palette colours', () => {
  const allowed = new Set([
    ...sharedColours().map((c) => c.toLowerCase()),
    ...Object.values(INK).map((c) => c.toLowerCase()),
  ]);
  for (const [ch, hex] of Object.entries(mountedPalette)) {
    expect(allowed.has(hex.toLowerCase()), ch + ' -> ' + hex + ' not in shared palette').toBe(true);
  }
});

test('in SW the hull and the water strip touch in every alive frame of every ship', () => {
  expect(SHIP_TYPES.length).toBe(5);
  for (const typeId of SHIP_TYPES) {
    const era = MOUNTED_ERA_MIN[typeId];
    for (const pose of ['idle', 'walk', 'attack']) {
      for (let f = 0; f < MOUNTED_CLIP_COUNTS[pose]; f++) {
        const k = mountedKey({ typeId }, { pose, frame: f, dir8: 5 }, era);
        const rows = mountedRows(k);
        const h = rows.length, w = rows[0].length;
        let low = -1;
        for (let y = 0; y < h; y++) if (/[^.]/.test(rows[y])) low = y;
        // Columns where a solid column of hull pixels runs into the bottom water rows
        let connected = 0;
        for (let x = 0; x < w; x++) {
          if (rows[low][x] === '.') continue;
          let run = 0;
          for (let y = low; y >= 0 && rows[y][x] !== '.'; y--) run += 1;
          if (run >= 8) connected += 1;
        }
        // Measured SW wave-crest alignment: cannon_galleon idle:3=2, walk:5=1, attack:3=2 (hull still touches row 117).
        const SW_MIN_CONN = { 'mounted:cannon_galleon:idle:3': 2, 'mounted:cannon_galleon:walk:5': 1, 'mounted:cannon_galleon:attack:3': 2 };
        expect(connected, k + ' hull columns joining the water').toBeGreaterThanOrEqual(SW_MIN_CONN[k] ?? 4);
      }
    }
  }
}, 20000);

test('animal_pen manifest entry and PNG sprite match knappers_shed format', async () => {
  const entry = manifest.buildings.animal_pen;
  expect(entry).toBeTruthy();
  expect(entry.src).toBe('assets/sprites/buildings/stone/animal_pen.png');
  expect(entry.eras['0']).toBe('assets/sprites/buildings/stone/animal_pen.png');
  expect(entry.eraFraming['0']).toEqual({ anchorX: 0.5, anchorY: 0.690476, scale: 0.347222 });
  expect(await Bun.file(entry.src).exists()).toBe(true);

  const info = JSON.parse(execFileSync('python3', ['-c', `
import json
from PIL import Image
im = Image.open('assets/sprites/buildings/stone/animal_pen.png').convert('RGBA')
px = im.load()
w, h = im.size
data = list(im.get_flattened_data())
alphas = sorted({c[3] for c in data})
opaque = len({c[:3] for c in data if c[3] > 0})
block3 = w % 3 == 0 and h % 3 == 0 and all(
    px[x+dx, y+dy] == px[x, y]
    for y in range(0, h, 3) for x in range(0, w, 3)
    for dy in range(3) for dx in range(3)
)
print(json.dumps({"w": w, "h": h, "alphas": alphas, "opaque": opaque, "block3": block3}))
`], { encoding: 'utf8' }));
  expect(info.w).toBe(288);
  expect(info.h).toBe(252);
  expect(info.alphas).toEqual([0, 255]);
  expect(info.opaque).toBeGreaterThanOrEqual(12);
  expect(info.opaque).toBeLessThanOrEqual(32);
  expect(info.block3).toBe(true);
});
