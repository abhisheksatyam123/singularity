/** Native art pixels for farms, deposits and construction. Atlas cells are shared by both world renderers. */
import frames from '../../../assets/sprites/buildings/early/fields.json' with { type: 'json' };
import { PIXEL_UNITS } from './pixelSprites.js';

const sheet = typeof Image === 'function' ? new Image() : null;
if (sheet) sheet.src = 'assets/sprites/buildings/early/fields.png';

/** Draw at the requested width in logical pixels, with the projected ground tip below the centre. */
export function drawEarlyFrame(gi, ctx, name, sx, sy, zoom, width, drop) {
  const frame = frames[name];
  if (!frame || !sheet?.complete || !sheet.naturalWidth) return false;
  const { x, y, w, h } = frame;
  const k = PIXEL_UNITS * zoom, height = Math.round(h * width / w), ay = 1 - drop / height;
  const slot = gi?.getSheetFrame?.('early:fields', sheet, frame);
  if (slot && gi.push(slot, sx, sy, width * k, height * k, 0.5, ay)) return true;
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sheet, x, y, w, h, Math.round(sx - width * k / 2), Math.round(sy - (height - drop) * k), width * k, height * k);
  ctx.imageSmoothingEnabled = smooth;
  return true;
}

const AGES = ['stone', 'bronze', 'iron'];
/** A common foundation, then a frame; keep the building-specific scaffold for the final stretch. */
export function siteFrame(typeId, era, pct) {
  if (!AGES[era] || pct >= 0.67 || typeId.endsWith('_wall') || typeId.endsWith('_gate')) return null;
  if (pct < 0.34) return AGES[era] + '_foundation';
  if (typeId.startsWith('wonder_')) return 'wonder_frame';
  if (typeId === 'mud_hut' && era === 0) return 'hut_frame';
  return AGES[era] + '_frame';
}

export function drawEarlySite(gi, ctx, item, zoom) {
  const name = siteFrame(item.entity.typeId, item.eraIndex, item.constructionPct);
  const width = (item.bw + item.bh) * 21;
  return !!name && drawEarlyFrame(gi, ctx, name, item.sx, item.sy, zoom, width, Math.round(width / 4));
}
