/**
 * Object layer: buildings, trees, station canopies, depots, vehicles.
 * Objects are depth-sorted by diagonal (x+y) in the renderer.
 */
import { houseSprite, industrySprite, industryStyle, industryPiece, railStationCanopy, roadStopSprite, depotSprite } from '../sprites/buildings.js';
import { fieldSprite } from '../sprites/industries.js';
import { drawOgfxField } from '../pack/fields.js';
import { styleById } from '../../config/transport/stationTypes.js';
import { metroEntranceSprite } from '../sprites/metro.js';
import { airportObject, drawAirportAnimOverlay } from '../sprites/airport.js';
import { airportTypeId } from '../../simulation/transport/air/airportTypes.js';
import { hqSprite } from '../sprites/hq.js';
import { waypointSprite, roadWaypointSprite } from '../sprites/waypoint.js';
import { shipDockSprite, buoySprite, shipDepotSprite } from '../sprites/ships.js';
import { vectorDockSprite, vectorShipDepotSprite, vectorBuoySprite } from '../canvasArt/vehicles/shipArt.js';
import { drawPackDock, drawPackShipDepot, drawPackBuoy } from '../pack/ships.js';
import { smoothPose, angleFromBit, poseCovered } from '../net/pose.js';
import { HALF_W, HALF_H } from '../core/iso.js';
import { roadLaneOffset, roadSideSign } from '../../config/transport/roadSide.js';
import { OVERTAKE_TIMEOUT_TICKS } from '../../simulation/transport/road/roadOvertake.js';

/** Ticks to ease the overtaking lane shift in and out (render only). */
const OVERTAKE_EASE_TICKS = 4;
/** Render-only per-map lateral offset smoothing state: WeakMap<map, Map<key, {k, x, y}>>. */
const roadLateralCache = new WeakMap();
/** Exponential smoothing factor per rendered frame (~12-16 frames to glide across a lane). */
const LANE_EASE_ALPHA = 0.18;
/** Snap threshold (tiles) once within sub-pixel distance of target lane offset. */
const LANE_EASE_EPS = 0.002;
/** Distance jump (tiles) treated as teleport/respawn -> snap lateral offset immediately. */
const LANE_TELEPORT_DIST = 1.5;

/**
 * Smoothly ease a road vehicle's base lateral lane offset over ~12-16 frames (render-only).
 * Resets immediately if the vehicle teleports, respawns, or moves to a new map.
 */
function smoothRoadLaneOffset(map, seg, px, py, targetBaseK) {
  const v = seg._info;
  if (!map || !v || v.id === undefined || v.id === null) return { k: targetBaseK, deltaK: 0 };
  let byVeh = roadLateralCache.get(map);
  if (!byVeh) {
    byVeh = new Map();
    roadLateralCache.set(map, byVeh);
  }
  if (byVeh.size > 2000) byVeh.clear();
  const key = (v.id * 16) + ((seg.artic | 0) & 15);
  const prev = byVeh.get(key);
  if (!prev) {
    byVeh.set(key, { k: targetBaseK, x: px, y: py });
    return { k: targetBaseK, deltaK: 0 };
  }
  const moved = Math.hypot(px - prev.x, py - prev.y);
  if (!Number.isFinite(moved) || moved > LANE_TELEPORT_DIST) {
    prev.k = targetBaseK;
    prev.x = px;
    prev.y = py;
    return { k: targetBaseK, deltaK: 0 };
  }
  const diff = targetBaseK - prev.k;
  const nextK = Math.abs(diff) <= LANE_EASE_EPS ? targetBaseK : prev.k + diff * LANE_EASE_ALPHA;
  const deltaK = nextK - prev.k;
  prev.k = nextK;
  prev.x = px;
  prev.y = py;
  return { k: nextK, deltaK };
}

import { blit, tileHash } from '../sprites/canvas.js';
import { packActive } from '../pack/state.js';
import { drawOgfxBuilding } from '../pack/objects.js';
import {
  vectorHouseSprite, vectorLargeHouseSprite, vectorHouseActive,
} from '../canvasArt/buildings/buildingArt.js';
import { arcticState } from '../pack/arctic.js';
import { tropicState } from '../pack/tropic.js';
import { toylandState } from '../pack/toyland.js';
import { getWinterBlend, normalizeWinterBlend, groundArtReady } from '../canvasArt/infrastructure/groundArt.js';
import { vectorIndustryTile } from '../canvasArt/buildings/industryArt.js';
import { vectorToylandIndustryTile } from '../canvasArt/buildings/toylandIndustryArt.js';
import { vectorRailStationSprite, vectorStopSprite, vectorDepotSprite } from '../canvasArt/infrastructure/stationArt.js';
import { drawObjectTile } from '../pack/objects2.js';
import { getLastEmissiveStrength } from '../effects/colorGradePass.js';
import { getLastFxFrame } from '../transport/vehicleFx.js';

/** Array memos for the hottest sprites (avoid string keys per tile per frame). */
const houses = new Array(6 * 16);

/** Roof colour of a non-default station style (null for the default, so its sprites are unchanged). */
function stationTint(b) {
  return b.style ? styleById(b.kind, b.style).tint : null;
}
/** @type {Map<number, any>} industry sprite memo keyed by numeric hash */
const industries = new Map();
const PIECE_IDS = new Map();

/**
 * @param {string} style
 * @param {string} piece
 * @param {number} variant
 */
function industryMemo(style, piece, variant) {
  const key = `${style}:${piece}`;
  let pid = PIECE_IDS.get(key);
  if (pid === undefined) { pid = PIECE_IDS.size; PIECE_IDS.set(key, pid); }
  const k = pid * 4 + (variant & 3);
  let spr = industries.get(k);
  if (!spr) { spr = industrySprite(style, piece, variant & 3); industries.set(k, spr); }
  return spr;
}

/**
 * Draw the static object (if any) standing on a tile.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} tile
 * @param {number} x
 * @param {number} y
 * @param {number} sx
 * @param {number} sy
 * @param {(id:number)=>any} industryById
 * @returns {string|null} industry piece name (for smoke emitters) or null
 */
/**
 * Draw diegetic surface mineral outcrops on unbuilt `tile.deposit` land tiles,
 * scaled by `deposit.richness` (rendered even when the deposit overlay is off).
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} tile
 * @param {number} x
 * @param {number} y
 * @param {number} sx
 * @param {number} sy
 */
/**
 * Paint a tight feathered disturbed-soil & talus scree apron (1.15–1.35x base + 5–7 mineral
 * gravel chips) beneath an outcrop, plus a leeward SE snow-drift tail (#e8f1f8) when snowy.
 */
function drawDepositApronAndDrift(ctx, px, py, rx, ry, hi, isSnowy, chipCol) {
  const apronScale = 1.15 + ((hi >>> 13) & 3) * 0.065; // 1.15 .. 1.345
  const hasEllipse = typeof ctx.ellipse === 'function';
  const hasArc = typeof ctx.arc === 'function';

  // Feathered disturbed-soil apron
  ctx.globalAlpha = isSnowy ? 0.24 : 0.34;
  ctx.fillStyle = isSnowy ? '#5c6674' : '#4a3c2c';
  if (hasEllipse) {
    ctx.beginPath();
    ctx.ellipse(px, py + 0.8, rx * apronScale, ry * apronScale, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (typeof ctx.fillRect === 'function') {
    ctx.fillRect(px - rx * apronScale, py + 0.8 - ry * apronScale, rx * apronScale * 2, ry * apronScale * 2);
  }

  // 5-7 deterministic mineral gravel chips scattered around the talus apron
  const chipCount = 5 + ((hi >>> 15) % 3); // 5, 6, or 7
  ctx.globalAlpha = 0.72;
  ctx.fillStyle = chipCol;
  for (let c = 0; c < chipCount; c++) {
    const hc = (hi + c * 2654435761) >>> 0;
    const ang = ((hc & 63) / 64) * Math.PI * 2;
    const dist = 0.82 + ((hc >>> 6) & 7) * 0.065;
    const cx = px + Math.cos(ang) * rx * dist;
    const cy = py + 0.8 + Math.sin(ang) * ry * dist;
    const cr = 0.65 + ((hc >>> 10) & 3) * 0.22;
    if (hasArc) {
      ctx.beginPath();
      ctx.arc(cx, cy, cr, 0, Math.PI * 2);
      ctx.fill();
    } else if (typeof ctx.fillRect === 'function') {
      ctx.fillRect(cx - cr, cy - cr, cr * 2, cr * 2);
    }
  }

  // Leeward SE snow-drift tail when snowy
  if (isSnowy) {
    ctx.globalAlpha = 0.78;
    ctx.fillStyle = '#e8f1f8';
    if (hasEllipse) {
      ctx.beginPath();
      ctx.ellipse(px + rx * 0.52, py + ry * 0.42 + 0.6, rx * 0.68, ry * 0.38, 0.32, 0, Math.PI * 2);
      ctx.fill();
    } else if (typeof ctx.fillRect === 'function') {
      ctx.fillRect(px + rx * 0.15, py + ry * 0.2, rx * 0.9, ry * 0.5);
    }
  }
}

export function drawDepositOutcrop(ctx, tile, x, y, sx, sy) {
  const dep = tile.deposit;
  if (!dep || !dep.type || dep.type === 'timber') return;

  const richness = Number.isFinite(dep.richness) ? dep.richness : 50;
  const clamped = Math.max(20, Math.min(100, richness));
  const scale = 0.72 + (clamped / 100) * 0.56; // 0.83 .. 1.28
  const count = clamped >= 75 ? 4 : clamped >= 45 ? 3 : 2;
  const h0 = tileHash(x, y) >>> 0;

  ctx.save();

  const wb = arcticState.on ? 0 : normalizeWinterBlend(getWinterBlend());
  const isSnowyOutcrop = wb >= 0.45 || tile.terrain === 'snow';

  if (dep.type === 'oil') {
    // 1-2 organic seepage stains with feathered dark-earth halo, smaller matte bitumen core, muted sheen
    const seepCount = clamped >= 60 ? 2 : 1;
    for (let i = 0; i < seepCount; i++) {
      const hi = (h0 + i * 7919) >>> 0;
      const ox = ((hi & 31) - 15) * 0.65;
      const oy = (((hi >> 5) & 15) - 7) * 0.50;
      const rx = (3.6 + ((hi >> 9) & 3) * 0.75) * scale;
      const ry = rx * 0.50;
      const px = sx + ox;
      const py = sy + oy;
      const rot = (((hi >> 12) & 7) - 3) * 0.08;

      drawDepositApronAndDrift(ctx, px, py, rx, ry, hi, isSnowyOutcrop, '#44403c');
      // Feathered dark-earth outer halo
      ctx.globalAlpha = 0.30;
      ctx.fillStyle = '#362c22';
      ctx.beginPath();
      ctx.ellipse(px, py, rx * 1.48, ry * 1.48, rot, 0, Math.PI * 2);
      ctx.fill();

      // Inner damp earth stain
      ctx.globalAlpha = 0.44;
      ctx.fillStyle = '#26211c';
      ctx.beginPath();
      ctx.ellipse(px, py, rx * 1.14, ry * 1.14, rot, 0, Math.PI * 2);
      ctx.fill();

      // Smaller matte bitumen core
      ctx.globalAlpha = 0.76;
      ctx.fillStyle = '#1b2028';
      ctx.beginPath();
      ctx.ellipse(px, py, rx * 0.72, ry * 0.72, rot, 0, Math.PI * 2);
      ctx.fill();

      // Muted sheen highlight
      ctx.globalAlpha = 0.34;
      ctx.fillStyle = '#5c7280';
      ctx.beginPath();
      ctx.ellipse(px - rx * 0.18, py - ry * 0.18, rx * 0.30, ry * 0.18, rot - 0.15, 0, Math.PI * 2);
      ctx.fill();
    }
    // Survey stake on high-richness (>= 75) oil tiles
    if (clamped >= 75) {
      const stx = sx + 6.5;
      const sty = sy - 1.5;
      ctx.globalAlpha = 0.92;
      ctx.strokeStyle = '#6f5236';
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(stx, sty);
      ctx.lineTo(stx, sty - 7.5);
      ctx.stroke();

      ctx.fillStyle = '#d9532f';
      ctx.beginPath();
      ctx.moveTo(stx, sty - 7.5);
      ctx.lineTo(stx + 4.2, sty - 6.3);
      ctx.lineTo(stx, sty - 5.0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (dep.type === 'clay') {
    for (let i = 0; i < count; i++) {
      const hi = (h0 + i * 6133) >>> 0;
      const ox = ((hi & 31) - 15) * 0.8;
      const oy = (((hi >> 5) & 15) - 7) * 0.6;
      const w = (5.0 + ((hi >> 9) & 3) * 1.1) * scale;
      const h = (2.8 + ((hi >> 11) & 1) * 0.9) * scale;
      const px = sx + ox;
      const py = sy + oy;

      drawDepositApronAndDrift(ctx, px, py, w, h * 0.58, hi, isSnowyOutcrop, '#9a3412');

      ctx.globalAlpha = 0.28;
      ctx.fillStyle = '#000000';
      ctx.beginPath();
      ctx.ellipse(px + 1, py + 1.2, w * 0.95, h * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 0.95;
      ctx.fillStyle = '#c2410c';
      ctx.beginPath();
      ctx.moveTo(px - w, py);
      ctx.lineTo(px - w * 0.45, py - h);
      ctx.lineTo(px + w * 0.45, py - h * 0.9);
      ctx.lineTo(px + w, py + 0.5);
      ctx.lineTo(px, py + h * 0.45);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.moveTo(px - w * 0.45, py - h);
      ctx.lineTo(px + w * 0.45, py - h * 0.9);
      ctx.lineTo(px + w * 0.1, py - h * 0.25);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (dep.type === 'fertile') {
    for (let i = 0; i < count; i++) {
      const hi = (h0 + i * 4999) >>> 0;
      const ox = ((hi & 31) - 15) * 0.85;
      const oy = (((hi >> 5) & 15) - 7) * 0.65;
      const rx = (3.5 + ((hi >> 9) & 3) * 0.6) * scale;
      const px = sx + ox;
      const py = sy + oy;

      drawDepositApronAndDrift(ctx, px, py, rx, rx * 0.5, hi, isSnowyOutcrop, '#854d0e');

      ctx.globalAlpha = 0.45;
      ctx.fillStyle = '#713f12';
      ctx.beginPath();
      ctx.ellipse(px, py, rx, rx * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = '#eab308';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px - 1.5, py);
      ctx.lineTo(px - 2.2, py - 2.8 * scale);
      ctx.moveTo(px + 1.2, py);
      ctx.lineTo(px + 1.8, py - 2.5 * scale);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // Faceted boulder / seam outcrops: coal, iron, copper, stone, uranium, bauxite
  let baseColor = '#78716c';
  let topColor = '#a8a29e';
  let veinColor = '#d6d3d1';
  let outlineColor = '#44403c';

  switch (dep.type) {
    case 'coal':
      baseColor = '#1e293b';
      topColor = '#334155';
      veinColor = '#475569';
      outlineColor = '#0f172a';
      break;
    case 'iron':
      baseColor = '#57534e';
      topColor = '#78716c';
      veinColor = '#b45309';
      outlineColor = '#292524';
      break;
    case 'copper':
      baseColor = '#78350f';
      topColor = '#92400e';
      veinColor = '#14b8a6';
      outlineColor = '#451a03';
      break;
    case 'stone':
      baseColor = '#a8a29e';
      topColor = '#d6d3d1';
      veinColor = '#e7e5e4';
      outlineColor = '#57534e';
      break;
    case 'uranium':
      baseColor = '#1e293b';
      topColor = '#334155';
      veinColor = '#22c55e';
      outlineColor = '#0f172a';
      break;
    case 'bauxite':
      baseColor = '#9a3412';
      topColor = '#c26d4a';
      veinColor = '#fdba74';
      outlineColor = '#431407';
      break;
  }

  for (let i = 0; i < count; i++) {
    const hi = (h0 + i * 7919) >>> 0;
    const ox = ((hi & 31) - 15) * 0.8;
    const oy = (((hi >> 5) & 15) - 7) * 0.6;
    const r = (3.1 + ((hi >> 9) & 3) * 0.75) * scale;
    const h = r * (0.95 + ((hi >> 11) & 1) * 0.25);
    const px = sx + ox;
    const py = sy + oy;

    // Disturbed-soil & talus scree apron + optional SE snow-drift tail
    drawDepositApronAndDrift(ctx, px, py, r * 1.05, r * 0.52, hi, isSnowyOutcrop, topColor);

    // Ground shadow
    ctx.globalAlpha = 0.26;
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.ellipse(px + 1, py + 1.2, r * 1.05, r * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rock body
    ctx.globalAlpha = 0.96;
    ctx.fillStyle = baseColor;
    ctx.beginPath();
    ctx.moveTo(px - r, py);
    ctx.lineTo(px - r * 0.55, py - h);
    ctx.lineTo(px + r * 0.35, py - h * 1.1);
    ctx.lineTo(px + r, py - h * 0.2);
    ctx.lineTo(px + r * 0.5, py + r * 0.38);
    ctx.lineTo(px - r * 0.45, py + r * 0.32);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // Lit top facet
    ctx.fillStyle = topColor;
    ctx.beginPath();
    ctx.moveTo(px - r * 0.55, py - h);
    ctx.lineTo(px + r * 0.35, py - h * 1.1);
    ctx.lineTo(px + r * 0.6, py - h * 0.35);
    ctx.lineTo(px - r * 0.15, py - h * 0.25);
    ctx.closePath();
    ctx.fill();

    // Mineral streak / vein
    ctx.strokeStyle = veinColor;
    ctx.lineWidth = dep.type === 'uranium' ? 1.3 : 1.1;
    ctx.beginPath();
    ctx.moveTo(px - r * 0.45, py - h * 0.45);
    ctx.lineTo(px + r * 0.2, py - h * 0.72);
    ctx.lineTo(px + r * 0.52, py - h * 0.15);
    ctx.stroke();

    // Snow-cap facet on mineral outcrops in winter or on snow terrain
    if (isSnowyOutcrop) {
      ctx.fillStyle = tile.terrain === 'snow'
        ? 'rgba(238, 246, 252, 0.88)'
        : `rgba(238, 246, 252, ${wb >= 0.85 ? 0.82 : 0.64})`;
      ctx.beginPath();
      ctx.moveTo(px - r * 0.55, py - h);
      ctx.lineTo(px + r * 0.35, py - h * 1.1);
      ctx.lineTo(px + r * 0.62, py - h * 0.64);
      ctx.lineTo(px - r * 0.05, py - h * 0.54);
      ctx.closePath();
      ctx.fill();
    }
  }

  ctx.restore();
}

/** Warm sepia SE-offset ground ellipse beneath a farm barn (iso tile base at sx,sy). */
function drawBarnGroundShadow(ctx, sx, sy) {
  ctx.save();
  ctx.fillStyle = 'rgba(36, 26, 16, 0.24)';
  ctx.beginPath();
  ctx.ellipse(sx + 3, sy + 2, HALF_W * 0.78, HALF_H * 0.82, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawObject(ctx, tile, x, y, sx, sy, industryById, waterAt, fieldIsField, mapDeposits = true) {
  const b = tile.building;
  // vector house art (svg/buildingArt.js): ordinary 1x1 town houses
  // houses and multi-tile footprints take precedence over the pack / procedural sprites.
  // Toyland keeps its own art; arctic / tropic tint the shared vector scene builders.
  const climate = toylandState.on ? null : arcticState.on ? 'arctic' : tropicState.on ? 'tropic' : null;
  if (b && b.type === 'house' && !toylandState.on && vectorHouseActive()) {
    const lv = Math.max(1, Math.min(5, b.level | 0));
    const v = Math.abs((b.variant ?? tileHash(x, y)) | 0) % 16;
    const snowy = climate === 'arctic' && tile.height >= arcticState.line - 1;
    if (b.size) {
      // one scene for the whole footprint, drawn once from the front-most part (last in the
      // diagonal depth order); every other part of the house draws nothing
      const [fx, fy] = b.size === '2x2' ? [b.ax + 1, b.ay + 1] : [b.ax + 1, b.ay];
      if (x !== fx || y !== fy) return null;
      const sp = vectorLargeHouseSprite(b.size, v, climate, snowy);
      if (sp) { blit(ctx, sp, sx, sy); return null; }
    } else if (b.lgId === undefined) {
      const sp = vectorHouseSprite(lv, v, climate, snowy);
      if (sp) { blit(ctx, sp, sx, sy); return null; }
    }
  }
  // vector industry art (svg/industryArt.js): covers the temperate, extra-chain and tropic industry
  // types and takes precedence over the pack / procedural sprites; toyland and uncovered types fall
  // through to the existing renderer. The classic piece name is returned for the smoke emitters.
  if (b && b.type === 'industry' && industryById) {
    const ind = industryById(b.industryId);
    if (ind) {
      const dx = x - ind.x, dy = y - ind.y;
      const variant = (b.industryId | 0) + dx + dy;
      const r = (toylandState.on && vectorToylandIndustryTile(ind.typeId, dx, dy, ind.w || 1, variant))
        || vectorIndustryTile(ind.typeId, dx, dy, ind.w || 1, variant);
      if (r) {
        // grounded NW->SE cast shadow under the farm barn (warm sepia, matches T7/T4d tone)
        if (r.piece === 'barn' && dx === 0 && dy === 0) drawBarnGroundShadow(ctx, sx, sy);
        blit(ctx, r.sprite, sx, sy); return r.piece;
      }
    }
  }
  if (b && (b.type === 'house' || b.type === 'industry') && packActive()) {
    const r = drawOgfxBuilding(ctx, tile, x, y, sx, sy, industryById);
    if (r !== false) return r;
  }
  if (!b) {
    if (tile.object) { drawObjectTile(ctx, tile.object, x, y, sx, sy); return null; } // cmdObject.js objects
    if (tile.field !== undefined && !tile.rail && !tile.road) { // T29 farm field (opt-in farmFields)
      if ((groundArtReady() || packActive()) && fieldIsField && drawOgfxField(ctx, x, y, sx, sy, fieldIsField)) return null;
      blit(ctx, fieldSprite(x + y), sx, sy);
      return null;
    }
    if (tile.deposit && mapDeposits && tile.terrain !== 'water' && !tile.rail && !tile.road && !tile.building && tile.deposit.type !== 'timber') {
      drawDepositOutcrop(ctx, tile, x, y, sx, sy);
    }
    // Trees are NOT baked here: interactive painterly groves are drawn in the unified depth-sorted overlay pass
    // (renderer/civ/civWorldLayer.js, civTreeArt.js) so buildings/units/trees sort exactly.
    return null;
  }
  switch (b.type) {
    case 'house':
      const lv = Math.max(1, Math.min(5, b.level | 0));
      const v = Math.abs((b.variant ?? tileHash(x, y)) | 0) % 16;
      const i = lv * 16 + v;
      blit(ctx, houses[i] || (houses[i] = houseSprite(lv, v)), sx, sy);
      return null;
    case 'industry': {
      const ind = industryById(b.industryId);
      const style = industryStyle(ind ? ind.typeId : '');
      let dx = 0, dy = 0, w = 1;
      if (ind) { dx = x - ind.x; dy = y - ind.y; w = ind.w || 1; }
      else if (typeof b.part === 'number') dx = b.part;
      const piece = industryPiece(style, dx, dy, w);
      blit(ctx, industryMemo(style, piece, (b.industryId | 0) + dx + dy), sx, sy);
      return piece;
    }
    case 'station':
      let vsp = null;
      if (b.kind === 'dock') {
        const wside = !waterAt ? 'S' : waterAt(0, 1) ? 'S' : waterAt(1, 0) ? 'E' : waterAt(0, -1) ? 'N' : waterAt(-1, 0) ? 'W' : 'S';
        const vd = vectorDockSprite(wside);
        if (vd) { blit(ctx, vd, sx, sy); return null; }
        if (packActive() && waterAt) { // quay faces the water side (OpenTTD FLAT_X for N/S water, FLAT_Y for E/W)
          const ns = waterAt(0, -1) || waterAt(0, 1);
          if (drawPackDock(ctx, sx, sy, ns ? 'x' : 'y')) return null;
        }
        blit(ctx, shipDockSprite(), sx, sy); return null;
      }
      if (b.kind === 'waypoint') { blit(ctx, b.road ? roadWaypointSprite() : waypointSprite(), sx, sy); return null; }
      if (b.kind === 'buoy') {
        const vb = vectorBuoySprite();
        if (vb) { blit(ctx, vb, sx, sy); return null; }
        if (packActive() && drawPackBuoy(ctx, sx, sy)) return null;
        blit(ctx, buoySprite(), sx, sy); return null;
      }
      if (b.kind === 'airport') {
        if (b.part === 'terminal' || b.part === 'tower' || b.part === 'hangar') {
          const isVerti = airportTypeId(b) === 'vertiport';
          const objPart = isVerti && b.part === 'terminal' ? 'verti_terminal'
            : isVerti && b.part === 'hangar' ? 'verti_hangar'
              : b.part;
          blit(ctx, airportObject(objPart, (x + y) | 0), sx, sy);
        }
        if (b.part === 'tower' || b.part === 'helipad' || b.part === 'vertipad') {
          drawAirportAnimOverlay(ctx, sx, sy, b.part, getLastFxFrame(), getLastEmissiveStrength() ?? 0);
        }
        return null;
      }
      if (b.kind === 'rail' && b.metro && tile.tunnel) {
        blit(ctx, metroEntranceSprite(b.axis === 'y' ? 'y' : 'x', b.color), sx, sy);
      }
      // vector station art (svg/stationArt.js): canopies / station house and stop shelters.
      // Docks and buoys: svg/shipArt.js above. Airports, waypoints and metro entrances stay on their classic sprites.
      else if (b.kind === 'rail' && (vsp = vectorRailStationSprite(tile, b, stationTint(b)))) blit(ctx, vsp, sx, sy);
      else if ((b.kind === 'bus' || b.kind === 'truck' || b.kind === 'tram') && (vsp = vectorStopSprite(b, stationTint(b)))) blit(ctx, vsp, sx, sy);
      else if (b.kind === 'rail' && b.style === 'brick' && packActive()) return null; // OpenGFX station building drawn by transport layer
      else if (b.kind === 'rail') blit(ctx, railStationCanopy(b.axis === 'y' ? 'y' : 'x', stationTint(b), b.style || null), sx, sy);
      else blit(ctx, roadStopSprite(b.kind === 'truck' ? 'truck' : b.kind === 'tram' ? 'tram' : 'bus', b.axis === 'y' ? 'y' : 'x', stationTint(b), b.style || null), sx, sy);
      return null;
    case 'hq': // T31: drawn once from the front tile (dx=dy=1); footprint centre sits half a tile up-screen
      if ((b.dx | 0) === 1 && (b.dy | 0) === 1) blit(ctx, hqSprite(b.level | 0), sx, sy - HALF_H);
      return null;
    case 'depot':
      if (b.kind === 'air') {
        const at = airportTypeId(b);
        if (at !== 'heliport') blit(ctx, airportObject(at === 'vertiport' ? 'verti_hangar' : 'hangar', (x + y) | 0), sx, sy);
        return null;
      }
      if (b.kind === 'ship') {
        const vdp = vectorShipDepotSprite(b.dir || 4);
        if (vdp) { blit(ctx, vdp, sx, sy); return null; }
        if (packActive() && drawPackShipDepot(ctx, b.dir || 4, sx, sy, waterAt)) return null;
        blit(ctx, shipDepotSprite(), sx, sy); return null;
      }
      {
        const dKind = b.kind === 'road' ? 'road' : 'rail';
        const dDir = b.dir || 4;
        const vdp = vectorDepotSprite(dKind, dDir);
        if (vdp) { blit(ctx, vdp, sx, sy); return null; }
        blit(ctx, depotSprite(dKind, dDir), sx, sy);
        return null;
      }
    default:
      return null;
  }
}

/**
 * Draw one vehicle segment.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{part:string,dir:number,cargoId:string,loaded:boolean,fill?:number}} seg
 * @param {number} sx
 * @param {number} sy
 * @param {boolean} [selected]
 */
/**
 * Resolve smooth ribbon pose and directional lane offset for a road vehicle segment (`bus`/`truck`/`trolley`).
 * Populates `_rx`, `_ry` (lane-shifted world coordinates for accurate iso depth sorting), `_dx`, `_dy`,
 * `_pang` (resolved heading), and `_lposed = true` so `drawSegment` skips redundant work.
 */
/**
 * Compute C1-continuous quadratic Bezier turn pose across a non-ribbon 90-degree road junction
 * or corner tile, eliminating 90-degree heading snaps and lateral lane teleports.
 */
function junctionTurnPose(map, seg, lOpt, isTram) {
  const v = seg._info;
  if (!map || !v || v.kind !== 'road' || v.state !== 'running') return null;
  if (seg.artic !== undefined && seg.artic > 0) return null;
  const path = v.path, pi = v.pathIndex;
  if (!path || pi < 0 || pi + 1 >= path.length) return null;
  const prog = v.progress || 0;
  let p0 = null, p1 = null, p2 = null, u = 0;
  if (prog > 0.5 && pi + 2 < path.length) {
    p0 = path[pi]; p1 = path[pi + 1]; p2 = path[pi + 2];
    u = prog - 0.5;
  } else if (prog < 0.5 && v.history && v.history.length > 1) {
    p0 = v.history[1]; p1 = path[pi]; p2 = path[pi + 1];
    u = 0.5 + prog;
  } else {
    return null;
  }
  if (!p0 || !p1 || !p2) return null;
  const ix = p1.x - p0.x, iy = p1.y - p0.y;
  const ox = p2.x - p1.x, oy = p2.y - p1.y;
  if ((Math.abs(ix) + Math.abs(iy)) !== 1 || (Math.abs(ox) + Math.abs(oy)) !== 1) return null;
  if (ix * ox + iy * oy !== 0) return null; // straight or U-turn, not a 90-degree turn
  if (poseCovered(map, 'road', p1.x, p1.y)) return null; // already smoothly posed by net ribbon
  const W = map.width, H = map.height;
  if (p1.x < 0 || p1.y < 0 || p1.x >= W || p1.y >= H) return null;
  const tJ = map.tiles[p1.y * W + p1.x];
  const tIn = (p0.x >= 0 && p0.y >= 0 && p0.x < W && p0.y < H) ? map.tiles[p0.y * W + p0.x] : tJ;
  const tOut = (p2.x >= 0 && p2.y >= 0 && p2.x < W && p2.y < H) ? map.tiles[p2.y * W + p2.x] : tJ;
  const kIn = isTram ? 0 : roadLaneOffset(tIn || tJ, lOpt);
  const kOut = isTram ? 0 : roadLaneOffset(tOut || tJ, lOpt);
  const ax = p1.x - 0.5 * ix - iy * kIn, ay = p1.y - 0.5 * iy + ix * kIn;
  const cx = p1.x + 0.5 * ox - oy * kOut, cy = p1.y + 0.5 * oy + ox * kOut;
  const bx = p1.x - iy * kIn - oy * kOut, by = p1.y + ix * kIn + ox * kOut;
  const om = 1 - u;
  const rx = om * om * ax + 2 * om * u * bx + u * u * cx;
  const ry = om * om * ay + 2 * om * u * by + u * u * cy;
  const tx = 2 * om * (bx - ax) + 2 * u * (cx - bx);
  const ty = 2 * om * (by - ay) + 2 * u * (cy - by);
  const ang = (tx * tx + ty * ty > 1e-9) ? Math.atan2(ty, tx) : angleFromBit(seg.dir);
  return { rx, ry, ang };
}

export function resolveRoadSegmentPose(map, seg) {
  if (seg._lposed) return seg;
  const v = seg._info;
  const isTram = !!(v && v.roadType === 'tram');
  const ctr = v && v.overtakeId !== undefined ? (v.overtakeCtr || 0) : 0;
  const rem = Math.max(0, OVERTAKE_TIMEOUT_TICKS - ctr);
  const otFrac = v && v.overtakeId !== undefined
    ? Math.min(1, ctr / OVERTAKE_EASE_TICKS, rem / OVERTAKE_EASE_TICKS)
    : 0;
  const laneSlot = v && Number.isInteger(v.lane) ? v.lane : 0;
  const baseOpt = { overtakeFrac: 0, sideSign: roadSideSign.value, laneSlot };
  const lOpt = { overtakeFrac: otFrac, sideSign: roadSideSign.value, laneSlot };

  const turn = junctionTurnPose(map, seg, lOpt, isTram);
  if (turn) {
    if (!isTram && map && seg.x !== undefined) {
      const tx = Math.round(turn.rx), ty = Math.round(turn.ry);
      const tile = tx >= 0 && ty >= 0 && tx < map.width && ty < map.height ? map.tiles[ty * map.width + tx] : null;
      smoothRoadLaneOffset(map, seg, seg.x, seg.y, roadLaneOffset(tile, baseOpt));
    }
    seg._rx = turn.rx;
    seg._ry = turn.ry;
    seg._dx = turn.rx - seg.x;
    seg._dy = turn.ry - seg.y;
    seg._pang = turn.ang;
    seg._lposed = true;
    return seg;
  }

  let px = seg.x, py = seg.y;
  const bitAng = angleFromBit(seg.dir);
  let ang = seg.ang !== undefined ? seg.ang : bitAng;
  if (!seg._posed && map && seg.x !== undefined && poseCovered(map, 'road', seg.x, seg.y)) {
    const p = smoothPose(map, 'road', seg.x, seg.y, ang);
    if (p) {
      const w = p.w !== undefined ? p.w : 1;
      px = seg.x + (p.x - seg.x) * w;
      py = seg.y + (p.y - seg.y) * w;
      let da = p.angle - bitAng;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      ang = bitAng + da * w;
    }
  }
  const tx = px !== undefined ? Math.round(px) : -1;
  const ty = py !== undefined ? Math.round(py) : -1;
  const W = map ? map.width : 0, H = map ? map.height : 0;
  const tile = map && tx >= 0 && ty >= 0 && tx < W && ty < H ? map.tiles[ty * W + tx] : null;
  let targetBaseK = isTram ? 0 : roadLaneOffset(tile, baseOpt);
  if (!isTram && tile && map) {
    // Smoothly interpolate lateral offset across differing adjacent road widths (e.g., 4-lane avenue <-> 2-lane junction)
    const cx = Math.cos(ang), sy = Math.sin(ang);
    const sAlong = (px - tx) * cx + (py - ty) * sy;
    if (Math.abs(sAlong) > 0.30) {
      const nx = Math.round(px + (sAlong > 0 ? 0.5 : -0.5) * cx);
      const ny = Math.round(py + (sAlong > 0 ? 0.5 : -0.5) * sy);
      if ((nx !== tx || ny !== ty) && nx >= 0 && ny >= 0 && nx < W && ny < H) {
        const nt = map.tiles[ny * W + nx];
        if (nt && nt.road) {
          const k2 = roadLaneOffset(nt, baseOpt);
          if (Math.abs(k2 - targetBaseK) > 1e-4) targetBaseK += (k2 - targetBaseK) * Math.min(0.5, (Math.abs(sAlong) - 0.30) * 2.5);
        }
      }
    }
  }
  let k = 0;
  if (!isTram) {
    const smoothed = smoothRoadLaneOffset(map, seg, px, py, targetBaseK);
    const smoothBaseK = smoothed.k;
    if (otFrac > 0) {
      const passK = roadLaneOffset(tile, { overtakeFrac: 1, sideSign: roadSideSign.value, laneSlot });
      k = smoothBaseK + (passK - smoothBaseK) * otFrac;
    } else {
      k = smoothBaseK;
    }
    if (v && (v.speed || 0) > 0.005 && Math.abs(smoothed.deltaK) > 0.0015) {
      ang += Math.max(-0.18, Math.min(0.18, smoothed.deltaK * 3.0));
    }
  }
  const ldx = -Math.sin(ang) * k, ldy = Math.cos(ang) * k;
  seg._rx = px + ldx;
  seg._ry = py + ldy;
  seg._dx = (px - seg.x) + ldx;
  seg._dy = (py - seg.y) + ldy;
  seg._pang = ang;
  seg._lposed = true;
  return seg;
}

/**
 * Compute calm deterministic road-vehicle kinetic offsets (render-only, deterministic, no RNG).
 * Zeroed completely when `reduceMotion` is true.
 *   - Subtle ICE idle thrum (±0.16px, skipped for EVs and trams).
 *   - 0.35px forward nose-dip during deceleration.
 *
 * @param {any} v vehicle state
 * @param {any} seg segment record
 * @param {number} frame render frame counter
 * @param {boolean} decelerating
 * @param {boolean} [reduceMotion=false]
 * @returns {{dx:number, dy:number, thrumDy:number, dipDy:number, isEvOrTram:boolean}}
 */
export function computeRoadVehicleMotion(v, seg, frame, decelerating = false, reduceMotion = false) {
  const part = seg && seg.part;
  const modelId = String((v && v.modelId) || '');
  const isEvOrTram = Boolean(
    part === 'tram'
    || part === 'trolley'
    || (v && (v.roadType === 'tram' || v.electric || v.traction === 'electric'))
    || /(ev|elec|e_bus|e_truck|trolley|hyper|autonomous|cyber|drone)|e_bus|e_truck|electric|ev_/i.test(modelId)
  );
  if (reduceMotion) {
    return { dx: 0, dy: 0, thrumDy: 0, dipDy: 0, isEvOrTram };
  }
  const f = Number.isFinite(Number(frame)) ? Number(frame) : 0;
  const vid = Number(v && v.id) || 0;
  const broken = Boolean(v && v.state === 'broken');
  const thrumDy = (isEvOrTram || broken) ? 0 : Math.sin(f * 0.95 + vid * 2.1) * 0.16;
  const dipDy = decelerating ? 0.35 : 0;
  return { dx: 0, dy: thrumDy + dipDy, thrumDy, dipDy, isEvOrTram };
}

