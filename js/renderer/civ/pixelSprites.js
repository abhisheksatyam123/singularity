/**
 * Looks up the hand-placed pixel art of campaign animals and plants (one module per group), plus a baker that turns
 * other art into pixel sprites.
 * Everything shares one art-pixel size (PIXEL_UNITS world units), hard edges and a small palette. Render-only.
 */

/** World units per art pixel: one 2 px block of the pixel-scaled world canvas at the default campaign zoom. */
import { ART_PIXEL_UNITS } from '../../gpu2d/pixelArt.js';
import { artCodes, artPalette } from '../../gpu2d/spritePainter.js';
import { FLORA_PALETTE, PIXEL_FLORA } from './pixelFlora.js';
import { DEPOSIT_PALETTE, PIXEL_DEPOSITS } from './pixelDeposits.js';
import { TREE_PALETTE, PIXEL_TREES } from './pixelTrees.js';
import { CAT_KINDS, CAT_PALETTE, catRows } from './pixelCats.js';
import PIXEL_OVERRIDES from './pixelOverrides.json' with { type: 'json' };
import { FAUNA_KINDS, FAUNA_PALETTE, faunaRows } from './pixelFauna.js';
import { GARDEN_PALETTES, gardenRows } from './pixelGarden.js';
import { NEW_ANIMAL_KINDS, NEW_ANIMAL_PALETTES, newAnimalRows } from './pixelNewAnimals.js';
import { HOOFED_KINDS, HOOFED_PALETTE, hoofedRows } from './pixelHoofed.js';
import { LAMP, LAMP_COLOUR } from './people/lights.js';
import { PEOPLE_KINDS, PEOPLE_PALETTES, personRows } from './people/people.js';
import { vehiclePalette, vehicleRows } from './pixelBronzeVehicles.js';
import { mountedPalette, mountedRows } from './pixelMounted.js';
import { machinePalette, machineRows } from './pixelMachines.js';
import { swayRows } from './plantSway.js';
export const PIXEL_UNITS = ART_PIXEL_UNITS;

const PALETTE = {
  o: '#2b1d16', // outline
  // deer
  b: '#a5622f', l: '#c98545', d: '#74411f', w: '#f0dfbd', a: '#d8c08c', e: '#1a1210',
  // boar
  B: '#5b4334', L: '#7d5f48', D: '#3b2a22', P: '#b98a78', T: '#f3ead2', C: '#dbb283',
  // plants
  1: '#2f4a20', 2: '#4a6c2a', 3: '#6e9238', 4: '#a3bf58', 5: '#6b6a32', 6: '#9c9148', 7: '#cdbd70',
  r: '#b8443a', R: '#e58a76', y: '#e8c452', c: '#f6ecc8', v: '#b9a0d8', p: '#e39aa0',
  // stone, wood
  s: '#6f6858', S: '#968d78', H: '#c6bca4', k: '#4d3520', K: '#7a5836', J: '#a37c4e',
  // blood patch
  m: '#6b2a20',
  // birds
  g: '#9a8b7e', G: '#fbf6ea', i: '#e0a03c',
};

/* ---- plants: bottom row is the ground line, anchor bottom centre ---- */
const PLANTS = {
  tuft_lush: ['....4....', '.4..3..4.', '.3.43.43.', '..3233.3.', '1.23232.1', '.1212121.'],
  tuft_tall: ['.....4....', '..4..3..4.', '..3..3.43.', '4.3.43.3..', '32.3323.24', '.2322323..', '.1221221.1', '..112121..'],
  tuft_dry: ['...7...7.', '.7.6..76.', '.6.67.6..', '..6566.6.', '.5565565.'],
  fern: ['......4......', '..43..3..34..', '.3.43.3.34.3.', '4.3.33333.3.4', '.33.23332.33.', '3..3322233..3', '..2.12221.2..', '....11211....'],
  shrub_green: ['.....444.....', '...4433443...', '..433343333..', '.43342333323.', '.33233233232.', '1332232322321', '1223212212221', '.12121121211.', '...11k1k11...'],
  shrub_berry: ['.....444.....', '...44r3443...', '..433R43r33..', '.4r342333R23.', '.3R233r33232.', '13322R2322r21', '1223r12212R21', '.12121121211.', '...11k1k11...'],
  flower_cream: ['..c.....c..', '.cyc.y.cyc.', '..c.yiy.c..', '..2..y..2..', '..23.2.32..', '.1.2323.21.'],
  flower_wild: ['..v.....p..', '.vyv.c.pyp.', '..v.cyc.p..', '..2..c..2..', '..23.2.32..', '.1.2323.21.'],
  pebbles: ['...HHS.....', '..HSSSs....', '.sSSSss.HS.', '.ssssss.Sss', '..1ss1..1s1'],
  log_moss: ['..3433........', '.k23JJJJJJJJk.', 'kJJKJJKKJJKCCk', 'kKKKKKKKKKKCJk', '.kkkkkkkkkkkk.', '..1..1....1...'],
  reeds: ['.......k..', '..k....K..', '..K....K..', '..K.4..3..', '..3.3..3.4', '4.3.3..3.3', '3.3.33.323', '3.2.23.22.', '.22.2322..', '.12122121.', '..1111211.'],
  moss_pad: ['...3....5...', '.5..2.3...2.', '...2.5..3...', '.3....2...5.'],
};

/** All fixed sprites by key, for tests and the preview sheet. */
export const PIXEL_PLANT_KINDS = Object.freeze([...Object.keys(PLANTS), ...Object.keys(PIXEL_FLORA)]);

/** How many drawn shapes a tree has (0 = unknown tree). */
export function pixelTreeFrames(id) { return PIXEL_TREES[id]?.length || 0; }

/** Hand-edited frame (tools/pixel-studio) if one exists, else the generated frame. */
export function pixelRows(key) {
  if (PIXEL_OVERRIDES[key]?.rows) return PIXEL_OVERRIDES[key].rows;
  let rows = drawnRows.get(key);
  if (rows === undefined) drawnRows.set(key, rows = generatedRows(key));
  return rows;
}
/** The same rows without keeping them, for units: their pictures are too many and have their own store (pixelPeople.js). */
export function drawRows(key) { return PIXEL_OVERRIDES[key]?.rows || generatedRows(key); }
/** Frames already drawn: a jointed cat takes up to a millisecond, and both the key check and the canvas ask for it. */
const drawnRows = new Map();

/** The generated frame, ignoring hand edits. Used as the baseline for change tracking. */
export function generatedRows(key) {
  const lean = key.indexOf('~');
  if (lean > 0) { // <plant>~<frame>: the plant, hand-edited or not, leaning in the wind
    const upright = pixelRows(key.slice(0, lean));
    return upright && swayRows(upright, Number(key.slice(lean + 1)));
  }
  if (PLANTS[key] || PIXEL_FLORA[key]) return PLANTS[key] || PIXEL_FLORA[key];
  const [kind, pose, antlers] = key.split(':');
  if (kind === 'vehicle') return vehicleRows(key);
  if (kind === 'mounted') return mountedRows(key);
  if (kind === 'machine') return machineRows(key);
  if (kind === 'tree') return PIXEL_TREES[pose]?.[Number(antlers) || 0] || null; // tree:<id>:<frame>
  if (kind === 'deposit') return PIXEL_DEPOSITS[pose]?.[Number(antlers) || 0] || null; // deposit:<type>:<fill 0..2>
  if (CAT_KINDS.includes(kind)) return catRows(kind, pose);
  if (HOOFED_KINDS.includes(kind)) return hoofedRows(kind, pose, antlers === '1');
  if (PEOPLE_KINDS.includes(kind)) return personRows(key); // <kind>:<clip><frame>:<facing>[:<load>], see pixelPeople.js
  if (Object.hasOwn(GARDEN_PALETTES, kind)) return gardenRows(kind, pose);
  if (NEW_ANIMAL_KINDS.includes(kind)) return newAnimalRows(kind, pose);
  return FAUNA_KINDS.includes(kind) ? faunaRows(kind, pose) : null;
}

/** The plant a leaning frame belongs to; other keys are returned as they are. */
function uprightKey(key) { return key.includes('~') ? key.slice(0, key.indexOf('~')) : key; }

/** Palette for a key with hand-added or recoloured entries from the override file. */
export function paletteFor(key) {
  const extra = (PIXEL_OVERRIDES[key] || PIXEL_OVERRIDES[uprightKey(key)])?.palette;
  if (!extra) return basePaletteFor(key);
  if (!mergedPalettes.has(key)) mergedPalettes.set(key, { ...basePaletteFor(key), ...extra });
  return mergedPalettes.get(key);
}
const mergedPalettes = new Map();

/** Each art module names its own colours; all of them come from the shared palette. */
export function basePaletteFor(key) {
  key = uprightKey(key);
  const kind = key.split(':')[0];
  if (kind === 'vehicle') return vehiclePalette;
  if (kind === 'mounted') return mountedPalette;
  if (kind === 'machine') return machinePalette;
  if (kind === 'tree') return TREE_PALETTE;
  if (kind === 'deposit') return DEPOSIT_PALETTE;
  if (PIXEL_FLORA[key]) return FLORA_PALETTE;
  if (CAT_KINDS.includes(kind)) return CAT_PALETTE;
  if (HOOFED_KINDS.includes(kind)) return HOOFED_PALETTE;
  if (PEOPLE_KINDS.includes(kind)) return PEOPLE_PALETTES[kind];
  if (Object.hasOwn(GARDEN_PALETTES, kind)) return GARDEN_PALETTES[kind];
  if (NEW_ANIMAL_KINDS.includes(kind)) return NEW_ANIMAL_PALETTES[kind];
  return FAUNA_KINDS.includes(kind) ? FAUNA_PALETTE : PALETTE;
}

export function paletteColour(ch, key = '') { return paletteFor(key)[ch] || (ch === LAMP ? LAMP_COLOUR : null); }

/** Characters a sprite key may use, for the pixel editor. */
export function paletteChars(key = '') { return Object.keys(paletteFor(key)); }

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

const cache = new Map();
/** One canvas pixel per art pixel. */
export function pixelCanvas(key) {
  if (cache.has(key)) return cache.get(key);
  const rows = pixelRows(key);
  if (!rows) return null;
  const w = Math.max(...rows.map((r) => r.length)), h = rows.length;
  const cv = makeCanvas(w, h), c = cv?.getContext('2d');
  if (!c) return null;
  const pal = paletteFor(key);
  rows.forEach((row, y) => { for (let x = 0; x < row.length; x++) if (pal[row[x]]) { c.fillStyle = pal[row[x]]; c.fillRect(x, y, 1, 1); } });
  const entry = { canvas: cv, w, h };
  cache.set(key, entry);
  return entry;
}

const art = new Map(), artPalettes = new Map();
/** The sprite as art codes and palette for the GPU painter: { codes, palette, w, h }, or null without such art. */
export function pixelArt(key) {
  if (art.has(key)) return art.get(key);
  const rows = pixelRows(key), w = rows ? Math.max(...rows.map((r) => r.length)) : 0;
  const colours = paletteFor(key);
  if (!artPalettes.has(colours)) artPalettes.set(colours, artPalette((ch) => colours[ch]));
  const codes = rows && artCodes(rows, w), palette = artPalettes.get(colours);
  const out = codes && palette ? { codes, palette, w, h: rows.length } : null;
  art.set(key, out);
  return out;
}

/** Draw a pixel sprite with its bottom centre at (sx, sy) through the WebGPU world layer. */
export function drawPixelSprite(gi, key, sx, sy, zoom, { flip = false, shadow = true, alpha = 1, pivotY = 1, fine = false, shear = 0, angle = 0 } = {}) {
  if (!gi) return false;
  const e = pixelArt(key);
  if (!e) return false;
  const k = (fine ? PIXEL_UNITS / 2 : PIXEL_UNITS) * zoom, w = e.w * k, h = e.h * k;
  const slot = cachedGetSlot(gi, 'px:' + key, () => ({ source: e, w: e.w, h: e.h }));
  return !!slot && gi.push(slot, sx, sy, w, h, 0.5, pivotY, { flip, shadow, alpha, fine, shear, angle });
}

/** Ramps that, with PALETTE, form the one palette every converted sprite is reduced to. */
const RAMPS = [
  '#120d0c #241a18 #3a2c26 #54433a #75645a #9a8b7e #c2b5a5 #e6dccb #fbf6ea', // neutral
  '#3a2114 #5c3820 #80532f #a67343 #c89a62 #e2c08a', // wood, skin, thatch
  '#6b4a1c #987026 #c69a38 #e8c65a #f7e6a0', // straw, gold
  '#1c2f1a #2b4522 #3f5f2a #5a7d35 #7d9e47 #a6c062 #cfdc8c', // leaves
  '#4a1a18 #7c2a22 #b03f2e #d8674a #eea07c', // red
  '#1b2744 #28437a #3a6bb4 #64a0dc #a9d3f0', // blue
  '#3a2350 #64408a #9a72c0 #d0b0e4', // purple
  '#17403f #24706a #48a596 #96d6c0', // teal
  '#5a3a4a #a05a76 #d98ca6 #f6c8d2', // blossom
];
const SHARED = [...new Set([...Object.values(PALETTE), ...RAMPS.flatMap((r) => r.split(' '))])]
  .map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
export const SHARED_PALETTE_SIZE = SHARED.length;
/** The shared colours as '#rrggbb', for Pixel Studio's picture import. */
export function sharedColours() { return SHARED.map((c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('')); }
const nearest = new Int16Array(32768).fill(-1);

/** Nearest shared palette colour (perceptually weighted), memoised on 5 bits per channel. */
export function snapColour(r, g, b) {
  const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
  let hit = nearest[key];
  if (hit < 0) {
    let best = Infinity;
    const R = (r & 248) + 4, G = (g & 248) + 4, B = (b & 248) + 4;
    SHARED.forEach((c, i) => {
      const d = 3 * (R - c[0]) ** 2 + 4 * (G - c[1]) ** 2 + 2 * (B - c[2]) ** 2;
      if (d < best) { best = d; hit = i; }
    });
    nearest[key] = hit;
  }
  return SHARED[hit];
}

/** Hard-edge an RGBA buffer in place and reduce it to the shared palette, then outline the shape. */
export function pixelate(data, w, h, { alphaCut = 112, outline = false } = {}) {
  const solid = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    solid[i] = data[o + 3] >= alphaCut ? 1 : 0;
    const c = solid[i] ? snapColour(data[o], data[o + 1], data[o + 2]) : null;
    for (let k = 0; k < 3; k++) data[o + k] = c ? c[k] : 0;
    data[o + 3] = solid[i] ? 255 : 0;
  }
  if (!outline) return data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (solid[i]) continue;
    if ((x > 0 && solid[i - 1]) || (x < w - 1 && solid[i + 1]) || (y > 0 && solid[i - w]) || (y < h - 1 && solid[i + w])) {
      data[i * 4] = 43; data[i * 4 + 1] = 29; data[i * 4 + 2] = 22; data[i * 4 + 3] = 255;
    }
  }
  return data;
}

const SMALL_CODES = []; // art code of each shared colour, then of the outline
for (let c = 33; SMALL_CODES.length <= SHARED.length; c++) if (c !== 46) SMALL_CODES.push(c); // 46 is '.', empty
const smallPalette = artPalette((ch) => {
  const i = SMALL_CODES.indexOf(ch.charCodeAt(0));
  return i < 0 ? null : '#' + (SHARED[i] ?? [43, 29, 22]).map((v) => v.toString(16).padStart(2, '0')).join('');
});
const sharedCode = new Map(SHARED.map((c, i) => [c, SMALL_CODES[i]]));

/**
 * Art codes at half size, as pixelImage(..., { outline: true }) would make it, but without a canvas: reading one back
 * from the graphics card for every picture held up whole battles. w and h are even. Each pixel is the mean of four.
 */
export function halfArt({ codes, palette, w, h }) {
  const hw = w / 2, hh = h / 2, out = new Uint8Array(hw * hh).fill(46), outline = SMALL_CODES[SHARED.length];
  for (let y = 0; y < hh; y++) for (let x = 0; x < hw; x++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (const at of [(y * w + x) * 2, (y * w + x) * 2 + 1, (y * w + x) * 2 + w, (y * w + x) * 2 + w + 1]) {
      const c = palette[codes[at]];
      if (!c) continue;
      r += c & 255; g += c >> 8 & 255; b += c >> 16 & 255; n++;
    }
    if (n >= 2) out[y * hw + x] = sharedCode.get(snapColour(Math.round(r / n), Math.round(g / n), Math.round(b / n)));
  }
  const solid = out.slice();
  for (let y = 0; y < hh; y++) for (let x = 0; x < hw; x++) {
    const i = y * hw + x;
    if (solid[i] !== 46) continue;
    if ((x > 0 && solid[i - 1] !== 46) || (x < hw - 1 && solid[i + 1] !== 46) || (y > 0 && solid[i - hw] !== 46) || (y < hh - 1 && solid[i + hw] !== 46)) out[i] = outline;
  }
  return { codes: out, palette: smallPalette, w: hw, h: hh };
}

/** Existing art reduced to its real game size in art pixels: { source, w, h }, or null without a canvas. */
export function pixelImage(source, unitsW, unitsH, { outline = false, rect = null } = {}) {
  const w = Math.max(1, Math.round(unitsW / PIXEL_UNITS)), h = Math.max(1, Math.round(unitsH / PIXEL_UNITS));
  const cv = makeCanvas(w, h), c = cv?.getContext('2d', { willReadFrequently: true });
  if (!c) return null;
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = 'high';
  const r = rect || { x: 0, y: 0, w: source.width, h: source.height };
  c.drawImage(source, r.x, r.y, r.w, r.h, 0, 0, w, h);
  const img = c.getImageData(0, 0, w, h);
  pixelate(img.data, w, h, { outline });
  c.putImageData(img, 0, 0);
  return { source: cv, w, h };
}

/**
 * Atlas slot lookup without rebuilding its key string and hashing the map every frame. A cached slot is only
 * reused while it belongs to the current atlas generation (page eviction clears its generation).
 */
const slotCaches = new WeakMap();
export function cachedGetSlot(gi, key, make) {
  const atlas = gi?.atlas;
  if (!atlas || typeof atlas.generation !== 'number') return gi?.getSlot ? gi.getSlot(key, make) : null;
  let cache = slotCaches.get(gi);
  if (!cache) slotCaches.set(gi, cache = new Map());
  const hit = cache.get(key);
  if (hit && hit.gen === atlas.generation && hit.slot.gen === atlas.generation) return hit.slot;
  const slot = gi.getSlot(key, make);
  if (!slot) { cache.delete(key); return null; }
  if (cache.size >= 8192) cache.delete(cache.keys().next().value);
  cache.set(key, { slot, gen: atlas.generation });
  return slot;
}

/** Cached pixelImage of an atlas cell. The slot's w/h are art pixels: draw it w * PIXEL_UNITS world units wide. */
export function pixelSlot(gi, key, source, rect, unitsW, unitsH, { outline = false } = {}) {
  const id = ['pxs', key, Math.round(unitsW / PIXEL_UNITS), Math.round(unitsH / PIXEL_UNITS)].join(':');
  return cachedGetSlot(gi, id, () => pixelImage(source, unitsW, unitsH, { outline, rect }));
}

/** Cached pixelImage of code-drawn art: draw(ctx) paints a size x size canvas shown `units` world units wide. */
export function pixelDrawnSlot(gi, key, size, units, draw) {
  return cachedGetSlot(gi, 'pxd:' + key, () => {
    const cv = makeCanvas(size, size), c = cv?.getContext('2d');
    if (!c) return null;
    draw(c);
    return pixelImage(cv, units, units);
  });
}
