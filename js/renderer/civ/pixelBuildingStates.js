/**
 * Building sites and damaged buildings as pixel sprites: the existing art baked in a few build stages and damage
 * levels on the shared art-pixel grid, so a building does not turn smooth when it is hit. Render-only.
 */
import { getPaintedBuilding } from '../core/paintedSprites.js';
import { getStaticSprite } from '../core/staticSprites.js';
import { drawCivBuildingModel, skipLegacyPainted } from './civBuildingModels.js';
import { drawFoundation } from './buildingFoundation.js';
import { facingFor } from './gateFacing.js';
import { PIXEL_UNITS, pixelImage } from './pixelSprites.js';

const BAKE_SCALE = 2; // canvas px per model unit
const SIZE = 512, BASE_X = SIZE / 2, BASE_Y = Math.round(SIZE * 0.8);
const FIRE_FRAMES = 6, FIRE_FPS = 6;
/** Build progress each stage is drawn at: foundation, rising walls, nearly done. */
const BUILD_STAGES = [0.2, 0.4, 0.55, 0.7, 0.85, 0.97];
const trims = new WeakMap(); // slot -> anchor in art px from the trimmed left/top

/** Which baked picture shows this state; null = finished and healthy. */
export function buildingStateLook(constructionPct, hpPct, timeSec) {
  const pct = Number.isFinite(constructionPct) ? constructionPct : 1;
  const hp = Number.isFinite(hpPct) ? hpPct : 1;
  const damage = hp < 0.4 ? 2 : hp < 0.75 ? 1 : 0;
  if (pct >= 1 && !damage) return null;
  const stage = pct >= 1 ? -1 : pct < 0.34 ? 0 : pct < 0.48 ? 1 : pct < 0.67 ? 2 : pct < 0.78 ? 3 : pct < 0.92 ? 4 : 5;
  const burning = damage && stage !== 0; // the foundation stage has nothing to burn
  return {
    pct: stage < 0 ? 1 : BUILD_STAGES[stage], hp: burning ? (damage === 2 ? 0.3 : 0.6) : 1,
    frame: burning ? Math.floor((Number(timeSec) || 0) * FIRE_FPS) % FIRE_FRAMES : 0,
    key: stage + ':' + (burning ? damage : 0),
  };
}

/** Cut a baked { source, w, h } to its opaque part, so mostly empty squares do not fill the atlas. */
function trim(img) {
  const data = img.source.getContext('2d').getImageData(0, 0, img.w, img.h).data;
  let x0 = img.w, y0 = img.h, x1 = -1, y1 = -1;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    if (!data[(y * img.w + x) * 4 + 3]) continue;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const cv = new OffscreenCanvas(w, h);
  cv.getContext('2d').drawImage(img.source, -x0, -y0);
  return { source: cv, w, h, x0, y0 };
}

const FOUNDATION_END = 0.34, SECOND_STEP = 0.17;

/** Picture of a site below a third built, for a building that has a painted picture; else null. */
function foundationLook(item, teamColor, visualScale) {
  const b = item?.entity;
  if (!b || typeof OffscreenCanvas === 'undefined') return null;
  const pct = b.completed === false ? Math.min(0.99, item.constructionPct ?? 0) : item.constructionPct ?? 1;
  if (!(pct < FOUNDATION_END)) return null;
  const era = Math.max(0, Math.min(7, Number.isFinite(item.eraIndex) ? item.eraIndex : 0));
  const { typeId, mirror } = facingFor(b.typeId || b.id || 'mud_hut', era, item.gateAxis);
  const entry = skipLegacyPainted(typeId, era) || getStaticSprite('buildings', typeId, 0, era) ? null : getPaintedBuilding(typeId, era);
  if (!entry) return null;
  const fw = Number(item.bw) || 0, fh = Number(item.bh) || 0, step = pct < SECOND_STEP ? 0 : 1;
  const units = SIZE / BAKE_SCALE * visualScale;
  const key = ['pxd:found', typeId, era, teamColor, fw + 'x' + fh, entry.src, step, mirror ? 'm' : ''].join(':');
  const bake = () => {
    const cv = new OffscreenCanvas(SIZE, SIZE), c = cv.getContext('2d');
    if (!c) return null;
    if (mirror) { c.translate(2 * BASE_X, 0); c.scale(-1, 1); }
    drawFoundation(c, { entry, fw, fh, era, teamColor, step, x: BASE_X, y: BASE_Y, scale: BAKE_SCALE, visualScale });
    const img = pixelImage(cv, units, units);
    return img && trim(img);
  };
  return { key, bake, artPx: Math.round(units / PIXEL_UNITS) };
}

const canvasSites = new Map();
/** The same foundation picture for the Canvas2D renderer; false = not a foundation. */
export function drawFoundationCanvas(ctx, item, teamColor, visualScale) {
  const look = foundationLook(item, teamColor, visualScale);
  if (!look) return false;
  let cut = canvasSites.get(look.key);
  if (!cut) {
    if (canvasSites.size > 64) canvasSites.clear();
    canvasSites.set(look.key, cut = look.bake());
  }
  if (!cut) return false;
  const k = PIXEL_UNITS * item.zoom;
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(cut.source, item.sx - (look.artPx * BASE_X / SIZE - cut.x0) * k, item.sy - (look.artPx * BASE_Y / SIZE - cut.y0) * k, cut.w * k, cut.h * k);
  ctx.imageSmoothingEnabled = smooth;
  return true;
}

function pushSite(gi, item, key, artPx, bake) {
  let cut = null;
  const slot = gi.getSlot(key, () => (cut = bake()));
  if (!slot) return false;
  if (cut) trims.set(slot, { x: artPx * BASE_X / SIZE - cut.x0, y: artPx * BASE_Y / SIZE - cut.y0 });
  const at = trims.get(slot);
  if (!at) return false;
  const k = PIXEL_UNITS * item.zoom;
  return gi.push(slot, item.sx, item.sy, slot.w * k, slot.h * k, at.x / slot.w, at.y / slot.h);
}

/** Draws a building site or damaged building on the GPU; false = the caller keeps its own path. */
export function gpuAddBuildingState(gi, item, teamColor, timeSec, visualScale) {
  const b = item?.entity;
  if (!gi || !b || !(item.zoom > 0) || typeof OffscreenCanvas === 'undefined') return false;
  const site = foundationLook(item, teamColor, visualScale);
  if (site) return pushSite(gi, item, site.key, site.artPx, site.bake);
  const look = buildingStateLook(b.completed === false ? Math.min(0.99, item.constructionPct ?? 0) : item.constructionPct, item.hpPct, timeSec);
  if (!look) return false;
  const era = Math.max(0, Math.min(7, Number.isFinite(item.eraIndex) ? item.eraIndex : 0));
  const { typeId, mirror } = facingFor(b.typeId || b.id || 'mud_hut', era, item.gateAxis);
  const fw = Number(item.bw) || 0, fh = Number(item.bh) || 0;
  const units = SIZE / BAKE_SCALE * visualScale, artPx = Math.round(units / PIXEL_UNITS);
  // art still loading is baked under its own key and replaced once the picture is there
  const art = (getPaintedBuilding(typeId, era)?.src || '') + (getStaticSprite('buildings', typeId, 0, era) ? 's' : '');
  const key = ['pxd:site', typeId, era, teamColor, fw + 'x' + fh, art, look.key, look.frame, mirror ? 'm' : ''].join(':');
  return pushSite(gi, item, key, artPx, () => {
    const cv = new OffscreenCanvas(SIZE, SIZE), c = cv.getContext('2d');
    if (!c) return null;
    if (mirror) { c.translate(2 * BASE_X, 0); c.scale(-1, 1); }
    drawCivBuildingModel(c, { ...b, typeId }, {
      x: BASE_X, y: BASE_Y, scale: BAKE_SCALE, eraIndex: era, nightAlpha: 0, timeSec: look.frame / FIRE_FPS, teamColor,
      constructionPct: look.pct, hpPct: look.hp, footprint: { w: fw, h: fh }, slopeDrop: 0, isTraining: false,
      skipGroundShadow: true, skipProgressBar: true, solidSmoke: true,
    });
    const img = pixelImage(cv, units, units);
    return img && trim(img);
  });
}
