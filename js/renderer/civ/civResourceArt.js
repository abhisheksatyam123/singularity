/**
 * Cartoon resource-node art for the campaign world (render-only).
 *
 * Draws the depletable `state.civResources` nodes ({ id, type, x, y, amount,
 * maxAmount }) as outlined, flat-shaded 2:1 isometric props in the Stone-Age
 * reference style, instead of the simple markers: round/pine trees and a log
 * pile for wood, a berry bush for food (shrinking and losing berries as the
 * node depletes), boulder piles for stone, flecked rocks for gold/iron, and a
 * dark pool for oil. Every prop sits on a ground shadow ellipse, scales with
 * the camera zoom, and varies deterministically from a hash of its tile/id —
 * no Math.random and no state writes. Depth sorting is the caller's job: the
 * civ world layer pushes these into the same depth-sorted draw list as
 * buildings and units.
 */

import { drawEarlyFrame } from './earlyArt.js';
import { drawPixelSprite } from './pixelSprites.js';

const TAU = Math.PI * 2;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/** Deterministic integer seed of a resource node from its tile position and id. */
function seedOf(res) {
  const x = Math.round(Number.isFinite(res.x) ? res.x : 0);
  const y = Math.round(Number.isFinite(res.y) ? res.y : 0);
  const id = Math.round(Number.isFinite(res.id) ? res.id : 0);
  let h = (Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(id | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function ellipse(ctx, x, y, rx, ry, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, TAU);
}

/** Crisp target ring under a hovered / selected resource node. */
export function targetRing(ctx, selected) {
  ellipse(ctx, 0, 2, 20, 10);
  ctx.strokeStyle = selected ? 'rgba(255, 236, 140, 0.95)' : 'rgba(255, 255, 255, 0.6)';
  ctx.lineWidth = selected ? 2 : 1.4;
  ctx.stroke();
}

/** Move a deposit on a shore tile inland. Mask bits: 1=N 2=E 4=S 8=W, 16 NE 32 SE 64 SW 128 NW (tile axes). */
function shoreNudge(wm) {
  const ax = (wm & (8 | 64 | 128) ? 1 : 0) - (wm & (2 | 16 | 32) ? 1 : 0);
  const ay = (wm & (1 | 16 | 128) ? 1 : 0) - (wm & (4 | 32 | 64) ? 1 : 0);
  return { x: (ax - ay) * 5, y: (ax + ay) * 2.5 };
}

/** Same deposit as a hand-drawn pixel sprite on the GPU world layer. false = no picture for this node. */
export function pushCivResourcePixelArt(gi, ctx, sx, sy, zoom, res, opts = null) {
  if (!gi || !res || res.isTreeGrove || !(zoom > 0)) return false;
  const max = Number(res.maxAmount) > 0 ? Number(res.maxAmount) : 100;
  const amount = Number.isFinite(res.amount) ? res.amount : max;
  if (!(amount > 0)) return false;
  const level = Math.max(0, Math.ceil(clamp(amount / max, 0, 1) * 3) - 1);
  const n = shoreNudge((opts && opts.waterMask | 0) || 0);
  const type = typeof res.type === 'string' ? res.type.toLowerCase() : 'stone';
  if (res.hovered || res.selected) {
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(zoom, zoom);
    targetRing(ctx, !!res.selected);
    ctx.restore();
  }
  if (res.kind === 'bundle') return drawPixelSprite(gi, 'deposit:bundle:0', sx, sy, zoom, { shadow: true });
  const flat = type === 'oil';
  return drawPixelSprite(gi, 'deposit:' + type + ':' + level, sx + n.x * zoom, sy + (n.y + 6) * zoom, zoom, { flip: Math.floor(seedOf(res)) % 2 !== 0, shadow: !flat });
}

// Cosmetic variation only. Crop appearance depends on the real stock, not a second growth timer.
const STAPLES = ['grain', 'wheat', 'millet', 'barley', 'vegetables', 'pulses', 'legumes', 'roots', 'maize'];
const IRRIGATED = [...STAPLES, 'paddy', 'vineyard', 'flax', 'garden', 'herbs', 'dates', 'olive', 'apple', 'banana', 'citrus', 'fig', 'nut_tree'];
const DEPOSITS = new Set(['food', 'wood', 'stone', 'iron', 'gold']);

export function cropFrame(res, faction) {
  const fraction = res.amount / Math.max(1, res.maxAmount);
  const seed = seedOf(res);
  if (!(fraction > 0)) return 'tilled';
  if (fraction < 0.35) return seed % 2 ? 'seedlings' : 'sprouts';
  const techs = faction?.unlockedTechs;
  if (fraction < 0.65) return techs?.includes('crop_rotation') ? 'rotation' : 'rows';
  const crops = techs?.includes('irrigation_canals') ? IRRIGATED : STAPLES;
  return crops[seed % crops.length];
}

export function drawGatherable(gi, ctx, item, zoom, faction) {
  const res = item.entity, farm = res.kind === 'farm';
  if (!farm && (res.kind || !DEPOSITS.has(res.type))) return false;
  const n = farm ? { x: 0, y: 0 } : shoreNudge(item.waterMask);
  const sx = item.sx + n.x * zoom, sy = item.sy + n.y * zoom;
  if (res.hovered || res.selected) {
    ctx.save(); ctx.translate(sx, sy); ctx.scale(zoom, zoom); targetRing(ctx, !!res.selected); ctx.restore();
  }
  if (farm) return drawEarlyFrame(gi, cropFrame(res, faction), sx, sy, zoom, 50, 13);
  const fraction = clamp(res.amount / (res.maxAmount || 100), 0, 1);
  const width = Math.round((18 + Math.ceil(fraction * 3) * 6) * (item.waterMask ? 0.78 : 1));
  return drawEarlyFrame(gi, res.type, sx, sy, zoom, width, Math.round(width / 5));
}
