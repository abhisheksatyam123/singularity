/** Puts the palisade pictures of palisadeArt.js on the map (WebGPU atlas or Canvas2D), on ghosts and on HUD buttons. */
import { gateAxis, gateOpening, isPalisade, wallLinks } from '../../config/civ/palisade.js';
import { GATE_PARTS, STAGES, gatePicture, palisadeHeight, wallPicture } from './palisadeArt.js';
import { PIXEL_UNITS } from './pixelSprites.js';

const canvases = new Map();

function toCanvas(pic) {
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(pic.w, pic.h) : Object.assign(document.createElement('canvas'), { width: pic.w, height: pic.h });
  cv.getContext('2d').putImageData(new ImageData(pic.data, pic.w, pic.h), 0, 0);
  return { source: cv, w: pic.w, h: pic.h, ax: pic.ax, ay: pic.ay };
}

function picture(key, make) {
  let c = canvases.get(key);
  if (!c) {
    if (canvases.size > 400) canvases.clear();
    canvases.set(key, c = toCanvas(make()));
  }
  return c;
}

/** Which growth picture: rising while it is built, and falling apart again when badly damaged. */
function stageOf(constructionPct, hpPct) {
  if (constructionPct < 1) return Math.max(0, Math.min(STAGES - 1, Math.floor(constructionPct * STAGES)));
  return hpPct < 0.35 ? STAGES - 3 : hpPct < 0.7 ? STAGES - 2 : STAGES;
}

/** Key and maker of the picture for a draw item (see palisadeItems). */
function look(item, team) {
  const b = item.entity, stage = stageOf(item.constructionPct ?? 1, item.constructionPct < 1 ? 1 : item.hpPct ?? 1);
  if (b.typeId === 'palisade_wall') {
    const seed = (((b.x * 7 + b.y * 3) % 4) + 4) % 4, mask = item.wallMask | 0;
    return ['pal:w' + mask + ':' + stage + ':' + seed, () => wallPicture(mask, stage, seed)];
  }
  const axis = gateAxis(b), open = !!item.gateOpen;
  return ['pal:g' + axis + item.gatePart + (open ? 1 : 0) + ':' + stage + ':' + (item.gatePart === 'mid' ? team : ''), () => gatePicture(axis, item.gatePart, { open, stage, team })];
}

export function drawPalisade(gi, ctx, item, zoom, team) {
  const [key, make] = look(item, team), k = PIXEL_UNITS * zoom;
  const pic = picture(key, make);
  if (gi) {
    const slot = gi.getSlot(key, () => pic);
    if (slot && gi.push(slot, item.sx, item.sy, pic.w * k, pic.h * k, pic.ax / pic.w, pic.ay / pic.h)) return;
  }
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(pic.source, Math.round(item.sx - pic.ax * k), Math.round(item.sy - pic.ay * k), Math.round(pic.w * k), Math.round(pic.h * k));
  ctx.imageSmoothingEnabled = smooth;
}

/** Is one of its own people at the gate? Then it stands open. */
export function isGateOpen(b, units) {
  if (!b.completed) return false;
  const o = gateOpening(b);
  for (const u of units) {
    if (u && u.factionId === b.factionId && u.action !== 'dead' && u.insideBuildingId == null && Math.abs(u.x - o.x - 0.5) < 1.6 && Math.abs(u.y - o.y - 0.5) < 1.6) return true;
  }
  return false;
}

/** Splits the draw item of a gate into its three depths; people in the opening sort between them. */
export function gateItems(item, units) {
  const b = item.entity, axis = gateAxis(b), o = gateOpening(b), open = isGateOpen(b, units);
  return GATE_PARTS.map((gatePart, i) => {
    const x = o.x + (axis === 'x' ? i - 1 : 0), y = o.y + (axis === 'y' ? i - 1 : 0);
    return { ...item, gatePart, gateOpen: open, depth: x + y, x0: x, y0: y, x1: x, y1: y, silent: gatePart !== 'mid', footprint: gatePart === 'back' ? item.footprint : null, tie: i === 2 ? 0.6 : 0.2 };
  });
}

/** Draws a plan (walls and gates that do not exist yet) over the map. `project(x, y)` gives screen px of a tile centre. */
export function drawPalisadePlan(ctx, plan, existing, project, zoom, team = '#3a6bb4') {
  const links = wallLinks([...existing.filter(isPalisade), ...plan]);
  const items = plan.flatMap((b) => {
    const cx = b.x + ((b.w || 1) - 1) / 2, cy = b.y + ((b.h || 1) - 1) / 2, s = project(cx, cy);
    const item = { entity: b, sx: s.x, sy: s.y, constructionPct: 1, hpPct: 1, depth: b.x + b.y, wallMask: links.get(b.x + ',' + b.y) || 0 };
    return b.typeId === 'palisade_gate' ? gateItems({ ...item }, []) : [item];
  });
  items.sort((a, b) => a.depth - b.depth);
  for (const item of items) drawPalisade(null, ctx, item, zoom, team);
}

const icons = new Map();
/** Picture for a build button, or null for other buildings. */
export function palisadeIcon(typeId) {
  if ((typeId !== 'palisade_wall' && typeId !== 'palisade_gate') || typeof document === 'undefined') return null;
  if (icons.has(typeId)) return icons.get(typeId);
  const gate = typeId === 'palisade_gate', cv = document.createElement('canvas');
  cv.width = gate ? 112 : 84;
  cv.height = gate ? 98 : 62;
  const plan = gate ? [{ typeId, x: 0, y: 0, w: 1, h: 3, orientation: 'y' }] : [0, 1, 2].map((x) => ({ typeId, x: x - 1, y: 0 }));
  const ctx = cv.getContext('2d'), mid = gate ? { x: 54, y: 66 } : { x: 40, y: 38 }, px = 1 / PIXEL_UNITS;
  drawPalisadePlan(ctx, plan, [], (x, y) => (gate ? mid : { x: mid.x + (x - y) * 32 * px, y: mid.y + (x + y) * 16 * px }), px);
  const url = cv.toDataURL();
  icons.set(typeId, url);
  return url;
}

export const palisadeTop = (typeId) => palisadeHeight(typeId, PIXEL_UNITS);
