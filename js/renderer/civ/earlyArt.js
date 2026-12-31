/** Native art pixels for farms, deposits and construction. Atlas cells are shared by both world renderers. */
import frames from '../../../assets/sprites/buildings/early/fields.json' with { type: 'json' };
import { PIXEL_UNITS } from './pixelSprites.js';

const sheet = typeof Image === 'function' ? new Image() : null;
if (sheet) sheet.src = 'assets/sprites/buildings/early/fields.png';

/** Draw at the requested width in logical pixels, with the projected ground tip below the centre, on the GPU. */
export function drawEarlyFrame(gi, name, sx, sy, zoom, width, drop) {
  const frame = frames[name];
  if (!gi || !frame || !sheet?.complete || !sheet.naturalWidth) return false;
  const { w, h } = frame;
  const k = PIXEL_UNITS * zoom, height = Math.round(h * width / w), ay = 1 - drop / height;
  const slot = gi.getSheetFrame?.('early:fields', sheet, frame);
  return !!slot && gi.push(slot, sx, sy, width * k, height * k, 0.5, ay);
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

export function drawEarlySite(gi, item, zoom) {
  const name = siteFrame(item.entity.typeId, item.eraIndex, item.constructionPct);
  const width = (item.bw + item.bh) * 21;
  return !!name && drawEarlyFrame(gi, name, item.sx, item.sy, zoom, width, Math.round(width / 4));
}
