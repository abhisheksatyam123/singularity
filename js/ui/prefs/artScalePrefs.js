/**
 * Browser display preference: how large campaign pixel art is shown, 2x or 4x (localStorage 'tt.artScale').
 * Whole doublings only, so every art pixel stays an equal square. Not in the save; the simulation never reads it.
 */
import { ART_SCALES, zoomForArtScale } from '../../gpu2d/pixelArt.js';

const KEY = 'tt.artScale';
const valid = (v) => (ART_SCALES.includes(Number(v)) ? Number(v) : ART_SCALES[0]);
/** @type {number|null} */
let cache = null;

/** @returns {number} 2 or 4 */
export function loadArtScale() {
  if (cache !== null) return cache;
  let raw = null;
  try { raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY); } catch { raw = null; }
  return (cache = valid(raw));
}

/** Save the scale and, in a campaign, show it at once around the middle of the screen. */
export function setArtScale(value, app = null) {
  cache = valid(value);
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, String(cache)); } catch { /* private mode: keep in memory */ }
  const cam = app?.renderer?.camera;
  if (cam && app.game?.state?.settings?.civRtsMode) cam.zoomAt(zoomForArtScale(cache) / cam.zoom);
  return cache;
}
