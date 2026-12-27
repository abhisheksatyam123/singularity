/**
 * Shared pixel-art rendering toggle for the WebGPU 2D renderer.
 * Default: enabled at pixel scale 2 (every world pixel renders as a crisp 2x2 CSS block while
 * DOM HUD/labels stay native resolution). Disable with `?pixelArt=0` or `window.__setPixelArt(1)`.
 */
export function resolvePixelArtScale() {
  try {
    if (typeof window !== 'undefined' && typeof window.location?.search === 'string') {
      const p = new URLSearchParams(window.location.search).get('pixelArt');
      if (p === '0' || p === 'false' || p === 'off') return 1;
      const n = Number(p);
      if (Number.isFinite(n) && n >= 1 && n <= 4) return Math.round(n);
    }
    if (typeof window !== 'undefined' && Number.isFinite(window.__pixelScale)) {
      return Math.max(1, Math.min(4, Math.round(window.__pixelScale)));
    }
  } catch { /* ignore */ }
  return 2;
}

/** World units per art pixel, and the campaign zooms where one art pixel is 1, 2 or 4 CSS px (0.5 = far overview). */
export const ART_PIXEL_UNITS = 1.25;
export const PIXEL_ZOOMS = Object.freeze([0.5, 0.8, 1.6, 3.2]);
/** Art scales the player can choose. Doublings only: 3x or fractions would break the pixel look. */
export const ART_SCALES = Object.freeze([2, 4]);
export const zoomForArtScale = (scale) => scale / ART_PIXEL_UNITS;

/** CSS px per art pixel at a campaign zoom. */
export function campaignPixelScale(zoom) {
  return Math.max(1, Math.min(4, Math.round(zoom * ART_PIXEL_UNITS)));
}

/** Next allowed campaign zoom in a direction (+1 in, -1 out). */
export function stepPixelZoom(zoom, dir) {
  const list = dir > 0 ? PIXEL_ZOOMS : [...PIXEL_ZOOMS].reverse();
  return list.find((z) => (dir > 0 ? z > zoom + 0.01 : z < zoom - 0.01)) ?? list[list.length - 1];
}

export function isPixelArtEnabled() {
  return resolvePixelArtScale() > 1;
}

/**
 * Camera the GPU world is drawn with. With snap it is moved to whole art pixels, so a still sprite keeps the
 * same pixel pattern while panning. The canvas is slightly larger than the viewport and is moved by the remainder
 * (left/top, CSS px), which keeps the motion smooth and lined up with the unsnapped overlay, labels and picking.
 * ditherX/ditherY (0..3) anchor the 4x4 terrain dither to the world instead of the screen.
 * offX/offY convert viewport px (camera.worldToScreen) to px on the snapped canvas.
 * @param {{x:number,y:number,zoom:number,viewW:number,viewH:number}} cam
 * @param {number} pxScale CSS px per art pixel
 * @param {number} [deviceRatio] real devicePixelRatio; the shift is rounded to whole device pixels
 * @param {boolean} [snap] false = exact camera and size (pixel art off, fixed-view exports)
 */
export function pixelSnappedView(cam, pxScale, deviceRatio = 1, snap = true) {
  const { x, y, zoom, viewW, viewH } = cam;
  if (!snap) return { x, y, zoom, viewW, viewH, offX: 0, offY: 0, left: 0, top: 0, ditherX: 0, ditherY: 0 };
  const w = (Math.ceil(viewW / pxScale) + 2) * pxScale;
  const h = (Math.ceil(viewH / pxScale) + 2) * pxScale;
  const step = pxScale / zoom;
  const sx = Math.round(x / step) * step, sy = Math.round(y / step) * step;
  const offX = (x - sx) * zoom + (w - viewW) / 2;
  const offY = (y - sy) * zoom + (h - viewH) / 2;
  const phase = (c, size) => (((Math.round(c / step) - Math.floor(size / pxScale / 2)) % 4) + 4) % 4;
  const r = deviceRatio > 0 ? deviceRatio : 1;
  return {
    x: sx, y: sy, zoom, viewW: w, viewH: h, offX, offY,
    left: -Math.round(offX * r) / r, top: -Math.round(offY * r) / r, ditherX: phase(x, w), ditherY: phase(y, h),
  };
}
