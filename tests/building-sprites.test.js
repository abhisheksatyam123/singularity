// Protects building PNG format rules (hard alpha, palette cap, 3x nearest-neighbour) and manifest anchor, scale, footprint and era mappings.
// Covers assets/sprites/buildings/manifest.json and civUnits.js.
import { expect, test } from 'bun:test';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { CIV_BUILDINGS } from '../js/config/civ/civUnits.js';
import manifest from '../assets/sprites/buildings/manifest.json' with { type: 'json' };

// Artist A (T11): the 3 pilots, the 14 missing first-age buildings and the 7 early-age looks.
const MINE = [
  // id, subdir, fw, fh, first era
  ['quarry_camp', 'bronze', 2, 2, 1],
  ['wonder_pyramids', 'bronze', 4, 4, 1],
  ['siege_tank_factory', 'industrial', 3, 3, 5],
  ['research_hall', 'bronze', 2, 2, 1],
  ['chariot_stable', 'bronze', 3, 2, 1],
  ['wonder_colossus', 'bronze', 3, 3, 1],
  ['wonder_colosseum', 'iron', 4, 4, 2],
  ['wonder_terracotta_army', 'iron', 4, 4, 2],
  ['wonder_versailles', 'gunpowder', 4, 4, 4],
  ['brick_apartment', 'industrial', 2, 2, 5],
  ['military_airfield', 'modern', 4, 3, 6],
  ['air_defense_turret', 'modern', 2, 2, 6],
  ['missile_silo', 'modern', 3, 3, 6],
  ['wonder_supercollider', 'modern', 4, 4, 6],
  ['arcology', 'ai', 3, 3, 7],
  ['drone_hangar', 'ai', 3, 3, 7],
  ['singularity_core_site', 'ai', 4, 4, 7],
  // early looks grafted into existing entries (eras + eraFraming)
  ['timber_house', 'bronze', 2, 2, 1],
  ['watchtower', 'bronze', 1, 1, 1],
  ['gatehouse', 'bronze', 2, 2, 1],
  ['shipyard', 'bronze', 3, 2, 1],
  ['market', 'bronze', 3, 2, 1],
  ['monastery', 'iron', 3, 3, 2],
  ['siege_workshop', 'iron', 3, 3, 2],
];
const EARLY_AGES = {
  timber_house: [1, 2], watchtower: [1, 2], gatehouse: [1, 2], shipyard: [1, 2], market: [1, 2],
  monastery: [2], siege_workshop: [2],
};
const SCALE = 0.347222;
const TILE_HALF_ART = 24; // W = (fw + fh) * 24 art px
const PNG_SIG = '89504e470d0a1a0a';

function decodePng(path) {
  const buf = readFileSync(path);
  if (buf.subarray(0, 8).toString('hex') !== PNG_SIG) throw new Error('bad PNG signature: ' + path);
  let off = 8, w = 0, h = 0, bit = 0, ct = 0, il = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString('ascii');
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      bit = data[8]; ct = data[9]; il = data[12];
    } else if (type === 'IDAT') idat.push(data);
    off += 12 + len;
  }
  if (bit !== 8 || ct !== 6 || il !== 0) throw new Error('unsupported PNG ' + path);
  const raw = inflateSync(Buffer.concat(idat));
  const bpp = 4, stride = w * bpp;
  const out = Buffer.alloc(h * stride);
  let p = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[p++];
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = (x >= bpp && y > 0) ? out[(y - 1) * stride + x - bpp] : 0;
      let v = raw[p + x];
      if (f === 1) v = (v + a) & 255;
      else if (f === 2) v = (v + b) & 255;
      else if (f === 3) v = (v + ((a + b) >> 1)) & 255;
      else if (f === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        v = (v + ((pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c))) & 255;
      } else if (f !== 0) throw new Error('bad PNG filter ' + f + ' in ' + path);
      out[y * stride + x] = v;
    }
    p += stride;
  }
  return { w, h, data: out };
}

function parsePngInfo(path) {
  const info = decodePng(path);
  const { w, h, data } = info;
  const colors = new Set();
  let softAlpha = 0, opaque = 0, minX = w, maxX = -1, minY = h, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const a = data[i + 3];
      if (a !== 0 && a !== 255) softAlpha++;
      if (a !== 0) {
        opaque++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        colors.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
      }
    }
  }
  return { w, h, data, colors: colors.size, colorSet: colors, softAlpha, opaque, minX, maxX, minY, maxY };
}

test('every Artist-A building PNG is 3x nearest-neighbour art with hard alpha, <=32 colours and a sane file size', () => {
  for (const [id, sub, fw, fh] of MINE) {
    const path = 'assets/sprites/buildings/' + sub + '/' + id + '.png';
    expect(existsSync(path), path).toBe(true);
    const size = statSync(path).size;
    expect(size, id + ' file size > 1KB').toBeGreaterThan(1000);
    expect(size, id + ' file size < 120KB').toBeLessThan(120000);
    const info = parsePngInfo(path);
    expect(info.w % 3, id + ' width divisible by 3').toBe(0);
    expect(info.h % 3, id + ' height divisible by 3').toBe(0);
    expect(info.w / 3, id + ' art width matches footprint').toBe((fw + fh) * TILE_HALF_ART);
    expect(info.softAlpha, id + ' hard alpha').toBe(0);
    expect(info.colors, id + ' colour count <= 32').toBeLessThanOrEqual(32);
    expect(info.colors, id + ' colour count >= 10').toBeGreaterThanOrEqual(10);
    expect(info.minY, id + ' not clipped at top').toBeGreaterThan(0);
    expect(info.maxY, id + ' not clipped at bottom').toBeLessThan(info.h - 1);
    // lowest opaque pixels (the footprint tip) sit near the centre column
    const cx = info.w / 2;
    let bMin = info.w, bMax = -1;
    for (let y = info.maxY - 2; y <= info.maxY; y++) {
      for (let x = 0; x < info.w; x++) {
        if (info.data[(y * info.w + x) * 4 + 3] !== 0) { bMin = Math.min(bMin, x); bMax = Math.max(bMax, x); }
      }
    }
    expect(bMin, id + ' bottom tip centred (left)').toBeGreaterThanOrEqual(cx - 12);
    expect(bMax, id + ' bottom tip centred (right)').toBeLessThanOrEqual(cx + 12);
  }
});

test('manifest entries carry exact anchor, scale, footprint and era mapping for every Artist-A building', () => {
  const byId = Object.fromEntries(CIV_BUILDINGS.map(b => [b.id, b]));
  for (const [id, sub, fw, fh, first] of MINE) {
    const entry = manifest.buildings[id];
    expect(entry, 'manifest entry ' + id).toBeTruthy();
    const path = 'assets/sprites/buildings/' + sub + '/' + id + '.png';
    expect(entry.eras && entry.eras[String(first)], id + ' era ' + first + ' path').toBe(path);
    if (EARLY_AGES[id]) {
      for (const era of EARLY_AGES[id]) expect(entry.eras[String(era)], id + ' era ' + era).toBe(path);
      const framing = entry.eraFraming && entry.eraFraming[String(first)];
      expect(framing, id + ' eraFraming[' + first + ']').toBeTruthy();
    } else {
      expect(entry.src, id + ' src').toBe(path);
    }
    const framing = EARLY_AGES[id] ? entry.eraFraming[String(first)] : entry;
    const info = parsePngInfo(path);
    const H = info.h / 3;
    const W = info.w / 3;
    const cy = H - W / 4 - 2;
    expect(byId[id].footprint.w, id + ' config footprint w').toBe(fw);
    expect(byId[id].footprint.h, id + ' config footprint h').toBe(fh);
    expect(W, id + ' width = (w+h)*24').toBe((fw + fh) * 24);
    expect(framing.anchorX, id + ' anchorX').toBe(0.5);
    expect(framing.anchorY, id + ' anchorY').toBeCloseTo(cy / H, 5);
    expect(framing.scale, id + ' scale').toBeCloseTo(SCALE, 6);
    // manifest anchor pixel is on ground pixels
    const ax = Math.round(framing.anchorX * info.w), ay = Math.round(framing.anchorY * info.h);
    expect(info.data[(ay * info.w + ax) * 4 + 3], id + ' anchor on ground').toBe(255);
  }
});

test('pilot review fixes stay fixed', () => {
  const quarry = parsePngInfo('assets/sprites/buildings/bronze/quarry_camp.png');
  for (const teal of [0x1e4452, 0x2a6170, 0x377783, 0x5fa0aa, 0xa6d1cf]) {
    expect(quarry.colorSet.has(teal), 'quarry has no teal ' + teal.toString(16)).toBe(false);
  }
  // no red pixels in the bottom-centre jar area below the jar base
  for (const red of [0x5e2018, 0x7a2b20, 0xab3827, 0xc95439, 0xdc7653]) {
    for (let y = Math.floor(quarry.h * 0.87); y < quarry.h; y++) {
      for (let x = Math.floor(quarry.w * 0.35); x < Math.floor(quarry.w * 0.55); x++) {
        const i = (y * quarry.w + x) * 4;
        const rgb = (quarry.data[i] << 16) | (quarry.data[i + 1] << 8) | quarry.data[i + 2];
        if (quarry.data[i + 3]) expect(rgb, 'stray red at bottom centre').not.toBe(red);
      }
    }
  }
  const factory = parsePngInfo('assets/sprites/buildings/industrial/siege_tank_factory.png');
  for (const red of [0x5e2018, 0x7a2b20, 0xab3827, 0xc95439, 0xdc7653]) {
    expect(factory.colorSet.has(red), 'factory has no bright red ' + red.toString(16)).toBe(false);
  }
  const pyr = parsePngInfo('assets/sprites/buildings/bronze/wonder_pyramids.png');
  const golds = [0x8a601e, 0xb5842e, 0xdda93f, 0xf5d068].filter(c => pyr.colorSet.has(c));
  expect(golds.length, 'faceted gold caps use all four gold tones').toBe(4);
});

test('manifest entries load through paintedSprites for every era they cover', async () => {
  const origFetch = globalThis.fetch, OrigImage = globalThis.Image;
  globalThis.fetch = async () => Response.json(manifest);
  globalThis.Image = class {
    set src(v) { this.complete = existsSync(v); this.naturalWidth = this.naturalHeight = +this.complete; }
  };
  try {
    const mod = await import('../js/renderer/core/paintedSprites.js?artistA=' + Date.now());
    await new Promise((resolve) => mod.onPaintedManifestLoaded(resolve));
    for (const [id, sub, , , first] of MINE) {
      const eras = EARLY_AGES[id] || [first];
      for (const era of eras) {
        const entry = mod.getPaintedBuilding(id, era);
        expect(entry, 'loads ' + id + ' era ' + era).toBeTruthy();
        const dir = era === 1 ? 'early/bronze' : era === 2 ? 'early/iron' : sub;
        expect(entry.src, id + ' era ' + era + ' source').toBe('assets/sprites/buildings/' + dir + '/' + id + '.png');
        expect(entry.scale, id + ' era ' + era + ' scale').toBeCloseTo(era <= 2 ? 1.25 / 1.2 : SCALE, 6);
        expect(entry.anchorX, id + ' era ' + era + ' anchorX').toBe(0.5);
      }
    }
  } finally {
    globalThis.fetch = origFetch;
    globalThis.Image = OrigImage;
  }
});

test('building-points.json covers every Artist-A building and stays inside each sprite', () => {
  const points = JSON.parse(readFileSync('tools/data/building-activity/building-points.json', 'utf8'));
  for (const [id, sub, fw, fh] of MINE) {
    const p = points[id];
    expect(p, 'points ' + id).toBeTruthy();
    expect(p.file).toBe('assets/sprites/buildings/' + sub + '/' + id + '.png');
    expect(p.footprint).toEqual([fw, fh]);
    expect(p.anchor.length).toBe(2);
    expect(p).toHaveProperty('chimney');
    expect(p).toHaveProperty('fire');
    expect(p).toHaveProperty('windows');
    expect(p).toHaveProperty('door');
    expect(p).toHaveProperty('moving');
    expect(p.moving.at.length).toBe(2);
    const W = (fw + fh) * TILE_HALF_ART;
    const check = (pt) => {
      expect(pt[0]).toBeGreaterThanOrEqual(0);
      expect(pt[1]).toBeGreaterThanOrEqual(0);
      expect(pt[0]).toBeLessThanOrEqual(W + 2);
      expect(pt[1]).toBeLessThanOrEqual(200);
    };
    if (p.chimney) check(p.chimney);
    if (p.fire) check(p.fire);
    if (p.door) check(p.door);
    for (const w of p.windows) check(w);
    check(p.moving.at);
  }
});

test('Artist-A building sprites keep ground footprint pixels inside the diamond (<= 20 art px outside plot)', () => {
  // Mirrors the plot check in building-plots.test.js exactly on 1x art pixels.
  // research_hall (24 px) was marked final / do-not-touch before this check was added.
  const FROZEN_OVER = { research_hall: 24 };
  for (const [id, sub, fw, fh] of MINE) {
    const path = 'assets/sprites/buildings/' + sub + '/' + id + '.png';
    const info = parsePngInfo(path);
    const W = info.w / 3, H = info.h / 3;
    // Downsample 3x -> 1x by sampling centre pixel of each 3x3 art block, find art bbox bottom
    let maxArtY = -1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (info.data[((y * 3 + 1) * info.w + (x * 3 + 1)) * 4 + 3] !== 0) {
          if (y > maxArtY) maxArtY = y;
        }
      }
    }
    const tips = new Set([W * fh / (fw + fh), W * fw / (fw + fh), W / 2]);
    let best = Infinity;
    for (const tip of tips) {
      let outside = 0;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          if (info.data[((y * 3 + 1) * info.w + (x * 3 + 1)) * 4 + 3] !== 0) {
            const d = y - (maxArtY - Math.abs(x + 0.5 - tip) / 2);
            if (d > 1.5) outside++;
          }
        }
      }
      if (outside < best) best = outside;
    }
    const limit = FROZEN_OVER[id] ?? 20;
    expect(best, id + ' outside-plot art px').toBeLessThanOrEqual(limit);
  }
});

// Artist A (T11) round 4: ages 6 (modern) and 7 (ai) of the nine work buildings.
const LATE_WORK = [
  ['armory_workshop', 2, 2], ['bronze_smithy', 2, 2], ['storage_depot', 2, 2], ['granary', 2, 2],
  ['storage_pit', 2, 2], ['market', 3, 2], ['animal_pen', 2, 2], ['archery_range', 3, 2], ['lumber_camp', 2, 2],
];

test('Artist-A late work buildings (ages 6-7): 3x art, hard alpha, <=32 colours, manifest framing, activity points', () => {
  const pointsFile = JSON.parse(readFileSync('tools/data/building-activity/building-points-ages.json', 'utf8'));
  for (const [id, fw, fh] of LATE_WORK) {
    const artW = (fw + fh) * TILE_HALF_ART;
    const anchorY = fw === 3 ? 0.666667 : 0.729167;
    for (const [era, sub] of [['6', 'modern'], ['7', 'ai']]) {
      const rel = 'assets/sprites/buildings/' + sub + '/' + id + '.png';
      const entry = manifest.buildings[id];
      expect(entry, id + ' manifest entry').toBeTruthy();
      expect(entry.eras[era], id + ' era ' + era + ' path').toBe(rel);
      const framing = entry.eraFraming[era];
      expect(framing, id + ' eraFraming ' + era).toBeTruthy();
      expect(framing.anchorX, id + ' anchorX').toBe(0.5);
      expect(Math.abs(framing.anchorY - anchorY), id + ' anchorY').toBeLessThan(1e-5);
      expect(framing.scale, id + ' scale').toBe(SCALE);

      expect(existsSync(rel), rel).toBe(true);
      const info = parsePngInfo(rel);
      expect(info.w, id + ' PNG width = 3x art').toBe(artW * 3);
      expect(info.h, id + ' PNG height = 3x art').toBe(96 * 3);
      expect(info.softAlpha, id + ' hard alpha').toBe(0);
      expect(info.colors, id + ' colour count <= 32').toBeLessThanOrEqual(32);
      expect(info.colors, id + ' colour count >= 10').toBeGreaterThanOrEqual(10);
      expect(info.minY, id + ' not clipped at top').toBeGreaterThan(0);
      expect(info.maxY, id + ' not clipped at bottom').toBeLessThan(info.h - 1);

      const e = pointsFile.buildings[id] && pointsFile.buildings[id][era];
      expect(e, id + ' points entry era ' + era).toBeTruthy();
      expect(e.file, id + ' points file').toBe(rel);
      expect(e.canvas, id + ' points canvas').toEqual([artW, 96]);
      expect(Math.abs(e.anchor[1] - anchorY), id + ' points anchorY').toBeLessThan(1e-5);
      expect(e.scale, id + ' points scale').toBe(SCALE);
      const any = [];
      for (const key of ['chimney', 'fire', 'window', 'door', 'moving']) {
        for (const r of (e.points[key] || [])) {
          expect(r.length, id + ' rect length').toBe(4);
          expect(r[0] >= 0 && r[2] < artW && r[0] <= r[2], id + ' ' + key + ' x rect ' + r).toBe(true);
          expect(r[1] >= 0 && r[3] < 96 && r[1] <= r[3], id + ' ' + key + ' y rect ' + r).toBe(true);
          any.push(key);
        }
      }
      expect(any.length, id + ' has activity points').toBeGreaterThan(0);
    }
  }
});

test('Artist-A ages 6-7 work buildings have no isolated opaque pixel (every opaque pixel has an opaque neighbour)', () => {
  for (const [id] of LATE_WORK) {
    for (const sub of ['modern', 'ai']) {
      const rel = 'assets/sprites/buildings/' + sub + '/' + id + '.png';
      const { w, h, data } = decodePng(rel);
      const aw = w / 3, ah = h / 3;
      const opaque = (ax, ay) => data[((ay * 3) * w + ax * 3) * 4 + 3] !== 0;
      const isolated = [];
      for (let ay = 0; ay < ah; ay++) {
        for (let ax = 0; ax < aw; ax++) {
          if (!opaque(ax, ay)) continue;
          let nb = false;
          for (let dy = -1; dy <= 1 && !nb; dy++) {
            for (let dx = -1; dx <= 1 && !nb; dx++) {
              if (!dx && !dy) continue;
              const nx = ax + dx, ny = ay + dy;
              if (nx >= 0 && nx < aw && ny >= 0 && ny < ah && opaque(nx, ny)) nb = true;
            }
          }
          if (!nb) isolated.push([ax, ay]);
        }
      }
      expect(isolated, rel + ' isolated pixels at art coords').toEqual([]);
    }
  }
});
