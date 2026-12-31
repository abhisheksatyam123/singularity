/** Tiny code-made pixel pictures for effects (smoke, flame, foam, shadows), on the shared art-pixel grid. */
import { PIXEL_UNITS, cachedGetSlot } from './pixelSprites.js';

const broken = new Set();
/** Log a sprite that cannot be drawn, once per key: the frame goes on, and the gallery check reports it. */
export function reportBrokenSprite(key, error) {
  if (broken.has(key)) return;
  broken.add(key);
  console.error('broken sprite ' + key + ': ' + (error?.stack || error));
}

const cache = new Map(); // key -> { source, w, h } or null

function canvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  if (typeof document === 'undefined') return null;
  return Object.assign(document.createElement('canvas'), { width: w, height: h });
}

/** Cached picture painted by paint(ctx) on a w x h art-pixel canvas. */
export function fxPicture(key, w, h, paint) {
  let p = cache.get(key);
  if (p !== undefined) return p;
  const cv = canvas(w, h), c = cv?.getContext('2d');
  if (c) paint(c);
  cache.set(key, p = c ? { source: cv, w, h } : null);
  return p;
}

/** Picture from rows of characters; '.' is empty. */
export function fxRows(key, rows, palette) {
  return fxPicture(key, rows[0].length, rows.length, (c) => {
    rows.forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch !== '.') { c.fillStyle = palette[ch]; c.fillRect(x, y, 1, 1); }
    }));
  });
}

/** Draw a picture with (px, py) of it (0..1) at screen point (x, y) through the WebGPU world layer. */
export function drawFx(gi, key, pic, x, y, zoom, { alpha = 1, flip = false, px = 0.5, py = 0.5 } = {}) {
  if (!gi || !pic) return false;
  const k = PIXEL_UNITS * zoom, w = pic.w * k, h = pic.h * k;
  const slot = cachedGetSlot(gi, 'pxfx:' + key, () => pic);
  return Boolean(slot) && gi.push(slot, x, y, w, h, px, py, { alpha, flip, shadow: false });
}
