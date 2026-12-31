/**
 * Shared spring-front wind sway presets and sampling for pixel-art trees (oak, bush, pine).
 * Integrates one spring per preset along a repeating map front so newly visible groves stay in phase.
 */
import { WindTreeAsset } from './windTreeAsset.js';
import { pixelCanvas, PIXEL_UNITS } from './pixelSprites.js';

export const TREE_PRESETS = {
  oak: { pushPx: 2.1, springPeriod: 2.2, damping: 0.35, leafCutoffRatio: 0.72, minPeakDist: 5, minClumpPx: 18 },
  bush: { pushPx: 1.4, springPeriod: 1, damping: 0.35, leafCutoffRatio: 0.95, minPeakDist: 3, minClumpPx: 10 },
  pine: { pushPx: 3, springPeriod: 2.8, damping: 0.22, leafCutoffRatio: 0.85, minPeakDist: 5, minClumpPx: 16 },
};

// Repeat the moving front across large maps. Integrate one spring per preset
// along its path, not one per tree. A newly visible grove is already in phase.
const PERIOD = 96, SPEED = 58, TAU = Math.PI * 2;
const wrap = n => ((n % PERIOD) + PERIOD) % PERIOD;
function response(preset) {
  const k = TAU / preset.springPeriod;
  const poses = new Uint8Array(PERIOD);
  let lean = 0, velocity = 0;
  for (let i = -PERIOD * 4; i < PERIOD * 4; i++) {
    const time = wrap(i / 4) / 10;
    let gust = 0, breeze = 0;
    for (const [center, length, strength] of [[2, 34, 1], [6.2, 30, 0.87]]) {
      const d = (time - center) * SPEED / length;
      gust += strength * Math.exp(-d * d);
      breeze += strength * Math.exp(-((d / 2.1) ** 2));
    }
    velocity += (k * k * (preset.pushPx * gust - lean) - 2 * preset.damping * k * velocity) / 40;
    lean += velocity / 40;
    if (i < 0 || i % 4) continue;
    const force = lean / preset.pushPx + 0.35 * gust + 0.15 * breeze;
    // Reuse four frames on the return stroke; zero reuses the existing sprite.
    const level = Math.min(4, Math.round(force * 2.8));
    poses[i / 4] = level > 0 ? level : 0;
  }
  return poses;
}
const tables = new Map();
export function windPose(preset, x, y, seconds) {
  if (!tables.has(preset)) tables.set(preset, response(preset));
  return tables.get(preset)[wrap(Math.floor(seconds * 10) - Math.round((x + 0.25 * y) * 10 / SPEED))];
}

const assets = new Map();
let lastBake = -1;
const PAD = 6;
export function drawWindTree(gi, key, t, look, sx, sy, zoom, time) {
  if (zoom < 0.8 || key.includes('dead') || look.tx == null || look.ty == null) return false;
  const preset = t.young ? TREE_PRESETS.bush : key.includes('pine') ? TREE_PRESETS.pine : TREE_PRESETS.oak;
  const pose = windPose(preset, look.tx * 10 + t.x / 8, look.ty * 10 + t.y / 8, time);
  if (!pose) return false;
  const flip = !!(t.swaySeed & 4);
  const e = pixelCanvas(key);
  if (!e) return false;
  const w = e.w + PAD * 2, h = e.h + PAD * 2;
  const slot = gi.getSlot('gust:' + key + ':' + pose + ':' + Number(flip), () => {
    // Cold starts and fast pans: at most one new pose per rendered frame.
    if (lastBake === time) return null;
    lastBake = time;
    let asset = assets.get(key);
    if (!asset) {
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      cv.getContext('2d').drawImage(e.canvas, PAD, PAD);
      asset = new WindTreeAsset(cv, preset);
      assets.set(key, asset);
    }
    const amount = pose / 4;
    const gust = amount * 0.85;
    const source = asset.render(preset.pushPx * amount, gust, amount, pose * TAU / 8, flip);
    return { source, w, h };
  });
  const scale = PIXEL_UNITS * zoom * t.scale * (t.young ? 1 : 0.5);
  return !!slot && gi.push(slot, sx, sy, w * scale, h * scale, 0.5, 1 - PAD / h,
    { flip, shadow: true, fine: !t.young });
}
