/**
 * Busy buildings look busy: smoke, fire, window light, a turning wheel, a worker or the animals of a pen, at points
 * from buildingActivity.data.js. Reads the simulation, changes nothing; all motion follows the tick.
 */
import { getPaintedBuilding } from '../core/paintedSprites.js';
import { drawPersonCanvas, personFrameKey, personSlot } from './pixelPeople.js';
import { PIXEL_UNITS, pixelCanvas } from './pixelSprites.js';
import { BUILDING_ACTIVITY } from './buildingActivity.data.js';
import { drawFx, fxPicture, fxRows, reportBrokenSprite } from './fxSprites.js';
import { estimateBuildingRoofHeight } from './civMarkers.js';
import { facingFor } from './gateFacing.js';

/** Smaller than this the effects are a few screen pixels: not drawn. */
export const ACTIVITY_MIN_ZOOM = 0.7;
const RESEARCH_SITES = new Set(['civic_center', 'research_hall', 'monastery', 'wonder_supercollider']);
/** Kilns and forges never go cold. */
const ALWAYS_BUSY = new Set(['bronze_smithy', 'pottery_kiln', 'blacksmith', 'watermill']);

/** Ids of buildings someone is bringing goods to. One pass over the units per frame. */
export function servedBuildings(units) {
  const out = new Set();
  for (const u of units) if (u && u.action === 'haul' && u.targetBuildingId != null) out.add(u.targetBuildingId);
  return out;
}

export function isBusy(b, faction, served) {
  if (!b || b.completed === false || b.hp <= 0) return false;
  return Boolean(b.trainQueue?.length || b.craftJob || b.breedQueue?.length || ALWAYS_BUSY.has(b.typeId)
    || (faction?.activeResearch && RESEARCH_SITES.has(b.typeId)) || served?.has(b.id));
}

const SMOKE = { l: '#c2b5a5', m: '#9a8b7e', d: '#75645a' };
const PUFFS = [['.ll.', 'lmml', '.mm.'], ['.lll.', 'llmml', 'lmmdm', '.mdm.']];
const FIRE = { y: '#f7e6a0', o: '#e8c65a', r: '#d8674a' };
const FLAMES = [['..r..', '.ror.', '.oyo.', 'royor'], ['.r...', '.or.r', 'royor', 'royor'], ['...r.', 'r.ro.', 'royor', '.oyo.']];
const WOOD = { w: '#a67343', d: '#3a2114' };
const WHEELS = [
  ['..ddd..', '.d.w.d.', 'd..w..d', 'dwwwwwd', 'd..w..d', '.d.w.d.', '..ddd..'],
  ['..ddd..', '.w...d.', 'd.w.w.d', 'd..w..d', 'd.w.w.d', '.d...w.', '..ddd..'],
];
/** One flame with its foot at x, y. */
export function drawFlame(gi, ctx, x, y, zoom, t) {
  const f = Math.floor(t / 4) % FLAMES.length;
  drawFx(gi, ctx, 'flame' + f, fxRows('flame' + f, FLAMES[f], FIRE), x, y, zoom, { py: 1 });
}

/** Animals are drawn smaller than in the wild, so they fit inside a pen. */
const ANIMAL_POSE = { dog: ['idle0', 'idle1'], ox: ['graze0', 'graze1'], horse: ['graze0', 'graze1'] };

function fallback(typeId, era) {
  const top = estimateBuildingRoofHeight(typeId, era, 1);
  return [{ fx: 'smoke', at: [6, -top] }, { fx: 'worker', at: [10, 12], dir: 5, pose: 'build' }];
}

/** Points of a table keyed by building picture, as offsets from the ground anchor in world px; null without an entry. */
export function picturePoints(typeId, era, table) {
  const entry = getPaintedBuilding(typeId, era);
  const list = entry && table[entry.src.replace(/^.*assets\/sprites\/buildings\//, '')];
  if (!list) return null;
  const k = entry.scale * 1.2, w = entry.img.naturalWidth, h = entry.img.naturalHeight; // 1.2 = BUILDING_VISUAL_SCALE
  return list.map((p) => ({ ...p, at: [(p.x - w * entry.anchorX) * k, (p.y - h * entry.anchorY) * k], size: [(p.w || 0) * k, (p.h || 0) * k] }));
}

/** Points of a mirrored picture. */
export const mirrored = (points) => points.map((p) => ({ ...p, at: [-p.at[0] - (p.size?.[0] || 0), p.at[1]], dir: p.dir == null ? p.dir : (8 - p.dir) % 8 }));

const placed = new Map();
function pointsFor(typeId, era) {
  const entry = getPaintedBuilding(typeId, era);
  const name = entry && entry.src.replace(/^.*assets\/sprites\/buildings\//, '');
  const list = name && BUILDING_ACTIVITY[name];
  const key = typeId + ':' + era + ':' + (name || '') + (list ? ':set' : '');
  let out = placed.get(key);
  if (out) return out;
  out = picturePoints(typeId, era, BUILDING_ACTIVITY) || fallback(typeId, era);
  placed.set(key, out);
  return out;
}

function drawWorker(gi, ctx, p, x, y, zoom, era, team, tick) {
  const sel = { dir8: p.dir ?? 5, pose: p.pose || 'build', frame: Math.floor(tick / 6) % 6 };
  const key = personFrameKey('villager', sel, null, era), scale = zoom * 0.87;
  if (!key) return;
  try {
    if (!gi) { drawPersonCanvas(ctx, key, team, x, y, scale, sel.dir8); return; }
    const art = personSlot(gi, key, team);
    if (art) gi.push(art.slot, x, y, art.w * scale, art.h * scale, art.px, art.py, { fine: art.fine });
  } catch (e) { reportBrokenSprite(key, e); }
}

function drawAnimals(gi, ctx, b, faction, x, y, zoom, tick) {
  const kinds = [...new Set([...(b.breedQueue || []).map((q) => q.kind), ...Object.keys(ANIMAL_POSE).filter((k) => faction?.livestock?.[k] > 0)])];
  kinds.filter((k) => ANIMAL_POSE[k]).slice(0, 3).forEach((kind, i, all) => {
    const frame = Math.floor((tick + b.id * 11 + i * 17) / 25) % 2;
    const key = kind + ':' + ANIMAL_POSE[kind][frame], art = pixelCanvas(key);
    if (!art) return;
    const k = PIXEL_UNITS * zoom * 0.75, ax = x + (i - (all.length - 1) / 2) * 17 * zoom, ay = y + (i % 2) * 5 * zoom;
    if (gi) {
      const slot = gi.getSlot('pxfx:animal:' + key, () => ({ source: art.canvas, w: art.w, h: art.h }));
      if (slot) gi.push(slot, ax, ay, art.w * k, art.h * k, 0.5, 1, { flip: i === 1, shadow: false });
      return;
    }
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(ax, ay);
    if (i === 1) ctx.scale(-1, 1);
    ctx.drawImage(art.canvas, -art.w * k / 2, -art.h * k, art.w * k, art.h * k);
    ctx.restore();
  });
}

/** Draw the effects of one building right after the building itself. */
export function drawBuildingActivity(gi, ctx, item, zoom, team, faction, served, tick) {
  const b = item.entity;
  if (zoom < ACTIVITY_MIN_ZOOM || !b || b.completed === false || item.constructionPct < 1) return;
  const busy = isBusy(b, faction, served), pen = b.typeId === 'animal_pen';
  if (!busy && !pen) return;
  const era = item.eraIndex, id = Number(b.id) || 0, t = tick + id * 7;
  // A turned town gate shows another picture or the mirrored one: its points go with it.
  const facing = facingFor(b.typeId, era, item.gateAxis);
  const points = facing.mirror ? mirrored(pointsFor(facing.typeId, era)) : pointsFor(facing.typeId, era);
  if (pen) {
    const at = points.find((p) => p.fx === 'animals')?.at || [0, 6];
    drawAnimals(gi, ctx, b, faction, item.sx + at[0] * zoom, item.sy + at[1] * zoom, zoom, tick);
  }
  if (!busy) return;
  for (const p of points) {
    const x = item.sx + p.at[0] * zoom, y = item.sy + p.at[1] * zoom;
    if (p.fx === 'smoke') {
      for (let i = 0; i < 3; i++) {
        const age = ((t / 60 + i / 3) % 1), size = age < 0.4 ? 0 : 1;
        drawFx(gi, ctx, 'puff' + size, fxRows('puff' + size, PUFFS[size], SMOKE), x + age * 9 * zoom, y - age * 24 * zoom, zoom, { alpha: 0.95 - age * 0.7 });
      }
    } else if (p.fx === 'fire') {
      drawFlame(gi, ctx, x, y, zoom, t);
    } else if (p.fx === 'window') {
      const alpha = 0.55 + 0.15 * (Math.floor(t / 5) % 3);
      const w = Math.max(1, Math.round((p.size?.[0] || 3) / PIXEL_UNITS)), h = Math.max(1, Math.round((p.size?.[1] || 3) / PIXEL_UNITS));
      const gw = Math.min(w, 6), gh = Math.min(h, 8), glow = 'glow:' + gw + 'x' + gh;
      drawFx(gi, ctx, glow, fxPicture(glow, gw, gh, (c) => { c.fillStyle = FIRE.o; c.fillRect(0, 0, gw, gh); }), x, y, zoom, { alpha, px: 0, py: 0 });
    } else if (p.fx === 'wheel') {
      const f = Math.floor(t / 6) % WHEELS.length;
      drawFx(gi, ctx, 'wheel' + f, fxRows('wheel' + f, WHEELS[f], WOOD), x, y, zoom);
    } else if (p.fx === 'worker' && !(b.typeId === 'armory_workshop' && b.craftJob)) { // that one has its own artisan
      drawWorker(gi, ctx, p, x, y, zoom, era, team, tick + id);
    }
  }
}
