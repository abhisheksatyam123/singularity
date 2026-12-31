/**
 * Civ+RTS World Renderer Layer (screen-space Canvas 2D pass).
 *
 * Draws national territory borders, depletable resource nodes, depth-sorted
 * buildings and animated units, waiting transit commuter badges, in-flight
 * projectiles, rising floating events, building rally flags, and the RTS
 * marquee selection rectangle.
 *
 * Runs inside `BaseOverlayRenderer` so both WebGPU (`Gpu2DRenderer`) and
 * Canvas 2D renderers display the full Civ+RTS world cleanly without modifying
 * core terrain shaders.
 */

import {
  drawCivResourceNode,
  drawCivProjectile,
} from './civSprites.js';
import { drawCivBuildingModel, skipLegacyPainted } from './civBuildingModels.js';
import { drawFoundationCanvas, gpuAddBuildingState } from './pixelBuildingStates.js';
import { drawFlightShadow, drawShipWater, flightLift, isFlyer, isShip, withoutShadow } from './airAndWater.js';
import { drawBuildingActivity, servedBuildings } from './buildingActivity.js';
import { reportBrokenSprite } from './fxSprites.js';
import { isPalisade, wallLinks } from '../../config/civ/palisade.js';
import { drawPalisade, gateItems } from './palisadeSprites.js';
import { facingFor, gateAxisOf } from './gateFacing.js';
import { isFacedGate } from '../../config/civ/palisade.js';
import { drawEarlySite } from './earlyArt.js';
import { BUILDING_VISUAL_SCALE, getPaintedBuilding } from '../core/paintedSprites.js';
import { getStaticSprite, statics as spriteStaticStats } from '../core/staticSprites.js';
import { drawPersonCanvas, personFlip, personFrame, personFrameKey, personHeadHeight, personKindFor, personSlot, UNIT_PIXEL_UNITS } from './pixelPeople.js';
import { heldPose, notePaintTime } from './unitFrameBudget.js';
import { spriteVariantKey, spriteFrameKey, spriteUnitSheetFrame } from '../core/spriteAtlases.js';
import {
  unitSpriteKindForTypeId, unitPoseFor, unitSpriteLayout, normalizeUnitSpriteEra,
  SPRITE_CELL_W, SPRITE_CELL_H, UNIT_SPRITE_SCALE, getUnitDrawSprite, realUnitEra, noteSpriteTypeDraw, framesForUnitPose,
  DEATH_FRAMES, recordDeadUnitCorpse, deleteDeadUnitCorpse, collectDetachedCorpses, resolveUnitDir8, setGpuCorpseFlushActive,
} from './civUnitSprites.js';
import {
  drawBattleVfxEvent,
  drawStrategicMissile,
  drawSonarSweep,
  drawTradeCaravanRoute,
} from './civBattleVfx.js';
import { drawCivUnitLod, CIV_UNIT_LOD_THRESHOLD, civUnitLodStep } from './civSpriteCache.js';
import { unitBodyScale } from './roleSilhouette.js';
import { civMotionFrame, civDisplayState, civDisplayView } from './civMotion.js';
import {
  appendCivWildlife,
  drawCivWildlife,
  drawCivWildlifeBirds,
} from './civWildlife.js';
import {
  drawSelectedUnitGroundEllipse,
  createHpBarBatch, drawUnitHpBar,
  getUnitHpBarLayout,
  drawBuildingFeedback,
  drawSelectedBuildingFootprint,
  estimateBuildingRoofHeight,
  getFloatingResourceInfo,
  drawFloatingResourcePill,
  getFloatingResourcePillMetrics,
} from './civMarkers.js';
import {
  getBuildingFootprintCorners,
  formatBuildingHpLabel,
  isOwnSelectableBuilding,
} from './civSelectionCues.js';
import { drawFelling } from './treeFelling.js';
import { drawGatherable, pushCivResourcePixelArt, targetRing, drawCivResourceArt } from './civResourceArt.js';
import { setCampaignGround, getSeason } from '../canvasArt/infrastructure/groundArt.js';
import { sortIsoRenderItems } from '../core/isoDepthSort.js';
import {
  drawInteractiveTreeGrove, groveLook, treeInstances, groveSprites, treeWindTime,
  shoreOffset,
} from './civTreeArt.js';
import { drawVillageFootpaths } from './civVillageGround.js';
import { forEachVisibleTreeGrove } from '../../simulation/civ/economy/civTrees.js';
import { PIXEL_UNITS, drawPixelSprite, pixelDrawnSlot, pixelImage, pixelSlot, pixelTreeFrames } from './pixelSprites.js';
import { createPixelOverlay, buildAuraCanvas } from './pixelOverlay.js';
import { drawGroundFloraPass } from './civGroundFlora.js';
import { getTerritoryBorderSegments } from '../../simulation/civ/world/civTerritory.js';
import { collectSettlementLight, drawNightFlames } from './settlementLights.js';
import { carriesLight, flushUnitLights, headlights, lightBeside, lightStyleFor, lightUnit, machineLift } from './unitLights.js';
import { isReduceMotion } from '../transport/vehicleFx.js';
import { isUnitStealthedTo } from '../../simulation/civ/combat/civNaval.js';
import { tileToScreen, screenToTileFloat, TILE_W, HALF_W, HALF_H, HEIGHT_STEP } from '../core/iso.js';
import { CIV_UNIT_BY_ID, GENERAL_AURA_RADIUS, SHAMAN_HEALING_PULSE } from '../../config/civ/civUnits.js';
import { viewerFactionId } from './viewerFaction.js';

const HIGH_DENSITY_UNIT_COUNT = 250;
const ULTRA_DENSITY_UNIT_COUNT = 500;

const DEFAULT_FACTION_COLOR = '#3b82f6';

const FACTION_DEFAULT_COLORS = Object.freeze({
  1: '#3b82f6',
  2: '#ef4444',
  3: '#10b981',
  4: '#f59e0b',
  5: '#a855f7',
  6: '#06b6d4',
  player: '#3b82f6',
  blue: '#3b82f6',
  red: '#ef4444',
  green: '#10b981',
  amber: '#f59e0b',
});

function resolveFactionColor(factionId, factionColorById) {
  if (factionColorById && factionColorById.has(factionId)) {
    return factionColorById.get(factionId);
  }
  if (factionId != null && FACTION_DEFAULT_COLORS[factionId]) {
    return FACTION_DEFAULT_COLORS[factionId];
  }
  if (typeof factionId === 'string') {
    const key = factionId.toLowerCase();
    if (FACTION_DEFAULT_COLORS[key]) return FACTION_DEFAULT_COLORS[key];
  }
  return DEFAULT_FACTION_COLOR;
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Sample terrain elevation at float tile coordinates `(tx, ty)`.
 */
function sampleElevation(state, heights, tx, ty) {
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) return 0;
  if (heights && typeof heights.surfaceH === 'function') {
    const h = heights.surfaceH(tx, ty);
    if (Number.isFinite(h)) return h;
  }
  const map = state?.map;
  if (!map || !map.tiles) return 0;
  const W = map.width || 0;
  const H = map.height || 0;
  if (W <= 0 || H <= 0) return 0;
  const ix = clamp(Math.round(tx), 0, W - 1);
  const iy = clamp(Math.round(ty), 0, H - 1);
  if (heights && typeof heights.centerH === 'function') {
    const h = heights.centerH(ix, iy);
    if (Number.isFinite(h)) return h;
  }
  const tile = map.tiles[iy * W + ix];
  return Number.isFinite(tile?.height) ? tile.height : 0;
}

/**
 * Project a tile coordinate `(tx, ty)` to viewport CSS-pixel screen coordinates.
 */
/** 8-bit water-neighbour mask: 1 = ty-1, 2 = tx+1, 4 = ty+1, 8 = tx-1; diagonals 16 = (+1,-1), 32 = (+1,+1), 64 = (-1,+1), 128 = (-1,-1) (null-safe). */
function waterMaskAt(state, tx, ty) {
  const m = state?.map;
  if (!m || !m.tiles) return 0;
  const w = m.width;
  const wet = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= m.height) return false;
    const t = m.tiles[y * w + x];
    return !!t && t.terrain === 'water';
  };
  return (
    (wet(tx, ty - 1) ? 1 : 0) | (wet(tx + 1, ty) ? 2 : 0) | (wet(tx, ty + 1) ? 4 : 0) | (wet(tx - 1, ty) ? 8 : 0) |
    (wet(tx + 1, ty - 1) ? 16 : 0) | (wet(tx + 1, ty + 1) ? 32 : 0) | (wet(tx - 1, ty + 1) ? 64 : 0) | (wet(tx - 1, ty - 1) ? 128 : 0)
  );
}

function projectTile(state, camera, heights, tx, ty, level = null) {
  // `level` = {x, y}: project at that point's ground height (flat pad); default = own terrain height.
  const h = level ? sampleElevation(state, heights, level.x, level.y) : sampleElevation(state, heights, tx, ty);
  const wp = tileToScreen(tx, ty, h);
  return camera.worldToScreen(wp.x, wp.y);
}

// Support-aura ground ellipses (shaman heal / chieftain-general command aura).
// Radii are simulation truth (tile units, Euclidean in tile space): shaman
// SHAMAN_HEALING_PULSE.healRadius, chieftain GENERAL_AURA_RADIUS. tileToScreen
// is the linear map (x-y)*HALF_W, (x+y)*HALF_H, so a tile circle of radius r
// projects to screen rx = sqrt(2)*r*HALF_W*zoom, ry = sqrt(2)*r*HALF_H*zoom
// (boundary point (r/sqrt2,-r/sqrt2) -> x = sqrt(2)*r*HALF_W, y = 0).
// WebGPU: the main 2D ctx is a DOM overlay ABOVE the GPU world canvas, so
// Canvas2D ellipses land OVER sprites. Instead submit two baked outline
// sprites through the existing WorldInstancer (uploaded once via getSlot;
// per-frame cost is one instance each). Pushed before the depth-sorted loop
// => drawn after terrain, before units, and {shadow:false} keeps them out of
// the sheared-shadow layer. WebGPU-only: no Canvas2D aura pass.
function auraSpriteSlot(gi, kind, radius, color) {
  const rx = Math.max(1, Math.round((radius * Math.SQRT2 * HALF_W) / PIXEL_UNITS));
  const ry = Math.max(1, Math.round((radius * Math.SQRT2 * HALF_H) / PIXEL_UNITS));
  const key = 'pxd:aura:' + kind + ':' + rx + 'x' + ry;
  return gi.getSlot(key, () => buildAuraCanvas(rx, ry, color, 4, 3));
}
function gpuAddSupportAuras(gi, state, camera, heights, zoom, tileBounds, viewW, viewH) {
  if (!gi || !camera || !Array.isArray(state?.civUnits)) return false;
  // Selection-only: mirror the selected-unit marker / civGpuBatcher canonical
  // source (state.civSelectedUnitIds, kept in sync with u.selected by
  // rtsSelectTool.syncOverlayAndUnits). Avoid scanning all units when nothing
  // is selected; group selection shows auras only for its shaman/chieftain
  // members, and dead/stealthed/hidden units are filtered below.
  const rawSelectedIds = Array.isArray(state.civSelectedUnitIds) ? state.civSelectedUnitIds : [];
  if (rawSelectedIds.length === 0) return false;
  const selectedIds = new Set(rawSelectedIds);
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const k = PIXEL_UNITS * z;
  const slots = {
    shaman: auraSpriteSlot(gi, 'shaman', SHAMAN_HEALING_PULSE.healRadius, '#2dd4bf'),
    chieftain: auraSpriteSlot(gi, 'chieftain', GENERAL_AURA_RADIUS, '#facc15'),
  };
  if (!slots.shaman || !slots.chieftain) return false;
  let pushed = 0;
  for (let i = 0; i < state.civUnits.length; i++) {
    const u = state.civUnits[i];
    let r = 0, slot = null;
    if (!u || (!u.selected && !selectedIds.has(u.id))) continue;
    if (u.typeId === 'shaman') { r = SHAMAN_HEALING_PULSE.healRadius; slot = slots.shaman; }
    else if (u.typeId === 'chieftain') { r = GENERAL_AURA_RADIUS; slot = slots.chieftain; }
    else continue;
    if (!u || u.action === 'dead' || u.action === 'riding' || u.insideBuildingId != null) continue;
    if (u.factionId !== viewerFactionId() && isUnitStealthedTo(u, viewerFactionId(), state)) continue;
    if (!Number.isFinite(u.x) || !Number.isFinite(u.y) || !Number.isFinite(r)) continue;
    if (isTileOutsideBounds(tileBounds, u.x, u.y)) continue;
    const sp = projectTile(state, camera, heights, u.x, u.y);
    const sw = slot.w * k, sh = slot.h * k;
    if (!Number.isFinite(sp.x) || !Number.isFinite(sp.y)) continue;
    if (sp.x + sw * 0.5 < 0 || sp.x - sw * 0.5 > viewW || sp.y + sh * 0.5 < 0 || sp.y - sh * 0.5 > viewH) continue;
    // Exact 1.25 world units per texel; hard alpha 0/255 dashed ring, no shadow.
    if (gi.push(slot, sp.x, sp.y, sw, sh, 0.5, 0.5, { shadow: false })) pushed++;
  }
  return true;
}

/**
 * Resolve viewport dimensions from explicit `viewport` arg or `camera`.
 */
function resolveViewport(camera, viewport) {
  const w = Number.isFinite(viewport?.width)
    ? viewport.width
    : Number.isFinite(viewport?.w)
      ? viewport.w
      : Number.isFinite(camera?.viewW)
        ? camera.viewW
        : 1280;
  const h = Number.isFinite(viewport?.height)
    ? viewport.height
    : Number.isFinite(viewport?.h)
      ? viewport.h
      : Number.isFinite(camera?.viewH)
        ? camera.viewH
        : 720;
  return { w, h };
}

/**
 * Compute a generous world-tile bounding box covering the visible camera
 * viewport so off-screen entities can be culled before terrain elevation &
 * screen projection math. Returns null if camera world center is unavailable.
 */
function computeVisibleTileBounds(camera, viewW, viewH) {
  if (!Number.isFinite(camera?.x) || !Number.isFinite(camera?.y)) return null;
  const zoom = Number.isFinite(camera.zoom) && camera.zoom > 0 ? camera.zoom : 1;
  const worldMargin = 220;
  const hw = (viewW * 0.5) / zoom + worldMargin;
  const hh = (viewH * 0.5) / zoom + worldMargin;
  const x0 = camera.x - hw;
  const x1 = camera.x + hw;
  const y0 = camera.y - hh;
  const y1 = camera.y + hh + 240;

  const c0 = screenToTileFloat(x0, y0);
  const c1 = screenToTileFloat(x1, y0);
  const c2 = screenToTileFloat(x0, y1);
  const c3 = screenToTileFloat(x1, y1);
  if (
    !Number.isFinite(c0?.x) || !Number.isFinite(c0?.y) ||
    !Number.isFinite(c1?.x) || !Number.isFinite(c1?.y) ||
    !Number.isFinite(c2?.x) || !Number.isFinite(c2?.y) ||
    !Number.isFinite(c3?.x) || !Number.isFinite(c3?.y)
  ) {
    return null;
  }

  return {
    minTx: Math.min(c0.x, c1.x, c2.x, c3.x) - 4,
    maxTx: Math.max(c0.x, c1.x, c2.x, c3.x) + 4,
    minTy: Math.min(c0.y, c1.y, c2.y, c3.y) - 4,
    maxTy: Math.max(c0.y, c1.y, c2.y, c3.y) + 4,
  };
}

function isTileOutsideBounds(bounds, tx, ty) {
  return (
    bounds !== null &&
    (tx < bounds.minTx || tx > bounds.maxTx || ty < bounds.minTy || ty > bounds.maxTy)
  );
}

/** Render cache kept off `state` (the renderer never writes civ state). @type {WeakMap<object, any>} */
const borderCache = new WeakMap();

/**
 * Return cached territory border segments, recomputing when territory or building count changes.
 */
function getCachedBorderSegments(state) {
  const dirty = Boolean(state.civTerritoryDirty);
  const bLen = Array.isArray(state.civBuildings) ? state.civBuildings.length : 0;
  const tRef = state.civTerritory || null;
  const tVer = Number(state._civTerritoryMeta?.version) || 0;
  const cache = borderCache.get(state);

  if (
    cache &&
    !dirty &&
    cache.dirty === false &&
    cache.bLen === bLen &&
    cache.tRef === tRef &&
    cache.tVer === tVer &&
    Array.isArray(cache.segments)
  ) {
    return cache.segments;
  }

  const segments = getTerritoryBorderSegments(state);
  borderCache.set(state, { dirty, bLen, tRef, tVer, segments });
  return segments;
}

/**
 * Draw a rounded pill rectangle path.
 */
function traceRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Draw Pass 1: crisp semi-transparent glowing faction territory border lines.
 */
function drawTerritoryBordersPass(ctx, state, camera, heights, viewW, viewH, tileBounds) {
  const segments = getCachedBorderSegments(state);
  if (!segments.length) return;

  const zoom = camera.zoom || 1;
  const margin = 72 * zoom;
  /** @type {Map<string|number, Array<[number, number, number, number]>>} */
  const byFaction = new Map();

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const tx = seg.x;
    const ty = seg.y;
    if (isTileOutsideBounds(tileBounds, tx, ty)) continue;
    let ax, ay, bx, by;

    // Tile corners sit ±0.5 around integer tile centers (matching iso.js pickTileQuad)
    switch (seg.edge) {
      case 'N':
        ax = tx - 0.5; ay = ty - 0.5;
        bx = tx + 0.5; by = ty - 0.5;
        break;
      case 'E':
        ax = tx + 0.5; ay = ty - 0.5;
        bx = tx + 0.5; by = ty + 0.5;
        break;
      case 'S':
        ax = tx + 0.5; ay = ty + 0.5;
        bx = tx - 0.5; by = ty + 0.5;
        break;
      case 'W':
      default:
        ax = tx - 0.5; ay = ty + 0.5;
        bx = tx - 0.5; by = ty - 0.5;
        break;
    }

    const p0 = projectTile(state, camera, heights, ax, ay);
    const p1 = projectTile(state, camera, heights, bx, by);
    if (
      (p0.x < -margin && p1.x < -margin) ||
      (p0.x > viewW + margin && p1.x > viewW + margin) ||
      (p0.y < -margin && p1.y < -margin) ||
      (p0.y > viewH + margin && p1.y > viewH + margin)
    ) {
      continue;
    }

    let list = byFaction.get(seg.factionId);
    if (!list) {
      list = [];
      byFaction.set(seg.factionId, list);
    }
    list.push([p0.x, p0.y, p1.x, p1.y]);
  }

  return byFaction;
}

/**
 * Draw subtle green supply-tether pulses around active transit stations in Civ+RTS mode.
 */
function drawStationSupplyPulsesPass(ctx, state, camera, heights, viewW, viewH, tick, tileBounds, pxOverlay = null) {
  if (!state?.settings?.civRtsMode) return;
  const stations = state.stations;
  if (!Array.isArray(stations) || stations.length === 0) return;

  const zoom = camera.zoom || 1;
  const margin = 120 * zoom;

  ctx.save();
  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    if (!st || st.deleted || st.active === false) continue;

    const stX = st.signTile
      ? st.signTile.x
      : Number.isFinite(st.x)
        ? st.x
        : st.tiles?.[0]?.x;
    const stY = st.signTile
      ? st.signTile.y
      : Number.isFinite(st.y)
        ? st.y
        : st.tiles?.[0]?.y;
    if (!Number.isFinite(stX) || !Number.isFinite(stY)) continue;
    if (isTileOutsideBounds(tileBounds, stX, stY)) continue;

    const sp = projectTile(state, camera, heights, stX, stY);
    if (sp.x < -margin || sp.x > viewW + margin || sp.y < -margin || sp.y > viewH + margin) {
      continue;
    }

    if (pxOverlay) { pxOverlay.stationPulse(sp.x, sp.y, zoom, tick, i); continue; }
    // Gentle expanding isometric green supply pulse ring
    const phase = ((tick * 0.015 + i * 0.27) % 1 + 1) % 1;
    const rx = (22 + phase * 42) * zoom;
    const ry = rx * 0.5;
    const alpha = (1 - phase) * 0.34;

    ctx.beginPath();
    ctx.ellipse(sp.x, sp.y + 2 * zoom, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(52, 211, 153, ${alpha.toFixed(3)})`;
    ctx.lineWidth = clamp(1.6 * zoom, 1.0, 2.4);
    ctx.stroke();

    // Inner steady tether hub glow
    ctx.beginPath();
    ctx.ellipse(sp.x, sp.y + 2 * zoom, 16 * zoom, 8 * zoom, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.08)';
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draw animated gold dashed trade caravan routes connecting active `trade_cart` hubs.
 */
function drawTradeCaravanRoutesPass(ctx, state, camera, heights, viewW, viewH, tileBounds, timeSec, pxOverlay = null) {
  const units = state.civUnits;
  const buildings = state.civBuildings;
  if (!Array.isArray(units) || !Array.isArray(buildings) || units.length === 0 || buildings.length === 0) {
    return;
  }

  /** @type {Map<string|number, object>} */
  const buildingById = new Map();
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b && b.id != null && (!Number.isFinite(b.hp) || b.hp > 0)) {
      buildingById.set(b.id, b);
    }
  }

  const drawnPairs = new Set();
  const zoom = camera.zoom || 1;
  const margin = 120 * zoom;

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.typeId !== 'trade_cart' || u.action === 'dead') continue;
    const tr = u.tradeRoute;
    if (!tr || tr.fromId == null || tr.toId == null || tr.fromId === tr.toId) continue;

    const aId = tr.fromId < tr.toId ? tr.fromId : tr.toId;
    const bId = tr.fromId < tr.toId ? tr.toId : tr.fromId;
    const pairKey = `${aId}:${bId}`;
    if (drawnPairs.has(pairKey)) continue;
    drawnPairs.add(pairKey);

    const b0 = buildingById.get(tr.fromId);
    const b1 = buildingById.get(tr.toId);
    if (!b0 || !b1 || !Number.isFinite(b0.x) || !Number.isFinite(b0.y) || !Number.isFinite(b1.x) || !Number.isFinite(b1.y)) {
      continue;
    }

    const x0 = b0.x + ((Number.isFinite(b0.w) && b0.w > 0 ? b0.w : 1) - 1) * 0.5;
    const y0 = b0.y + ((Number.isFinite(b0.h) && b0.h > 0 ? b0.h : 1) - 1) * 0.5;
    const x1 = b1.x + ((Number.isFinite(b1.w) && b1.w > 0 ? b1.w : 1) - 1) * 0.5;
    const y1 = b1.y + ((Number.isFinite(b1.h) && b1.h > 0 ? b1.h : 1) - 1) * 0.5;

    if (
      tileBounds !== null &&
      ((x0 < tileBounds.minTx && x1 < tileBounds.minTx) ||
        (x0 > tileBounds.maxTx && x1 > tileBounds.maxTx) ||
        (y0 < tileBounds.minTy && y1 < tileBounds.minTy) ||
        (y0 > tileBounds.maxTy && y1 > tileBounds.maxTy))
    ) {
      continue;
    }

    const p0 = projectTile(state, camera, heights, x0, y0);
    const p1 = projectTile(state, camera, heights, x1, y1);
    if (
      (p0.x < -margin && p1.x < -margin) ||
      (p0.x > viewW + margin && p1.x > viewW + margin) ||
      (p0.y < -margin && p1.y < -margin) ||
      (p0.y > viewH + margin && p1.y > viewH + margin)
    ) {
      continue;
    }

    if (pxOverlay) pxOverlay.tradeRoute(p0.x, p0.y, p1.x, p1.y, timeSec);
    else drawTradeCaravanRoute(ctx, p0.x, p0.y, p1.x, p1.y, timeSec);
  }
}

/**
 * Draw Pass 4: waiting commuter badge above transit stations with waiting citizens.
 */
function drawWaitingCommutersPass(ctx, state, camera, heights, viewW, viewH, tileBounds) {
  const stations = state.stations;
  if (!Array.isArray(stations) || stations.length === 0) return;

  const zoom = camera.zoom || 1;
  const margin = 80;

  ctx.save();
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const waiting = st?.waitingCitizenIds;
    if (!Array.isArray(waiting) || waiting.length === 0) continue;

    const stX = st.signTile
      ? st.signTile.x
      : Number.isFinite(st.x)
        ? st.x
        : st.tiles?.[0]?.x;
    const stY = st.signTile
      ? st.signTile.y
      : Number.isFinite(st.y)
        ? st.y
        : st.tiles?.[0]?.y;
    if (!Number.isFinite(stX) || !Number.isFinite(stY)) continue;
    if (isTileOutsideBounds(tileBounds, stX, stY)) continue;

    const sp = projectTile(state, camera, heights, stX, stY);
    if (sp.x < -margin || sp.x > viewW + margin || sp.y < -margin || sp.y > viewH + margin) {
      continue;
    }

    const count = waiting.length;
    const label = `🚌 ${count}`;
    const textW = typeof ctx.measureText === 'function' ? ctx.measureText(label).width : label.length * 7;
    const dotCount = Math.min(5, count);
    const dotsW = dotCount * 5 + 2;
    const pillW = Math.max(38, Math.ceil(textW) + dotsW + 14);
    const pillH = 19;
    const bx = sp.x - pillW * 0.5;
    const by = sp.y - 26 * clamp(zoom, 0.7, 1.8) - pillH;

    // Pill background
    traceRoundedRect(ctx, bx, by, pillW, pillH, 9.5);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Label text
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(label, bx + 7 + textW * 0.5, by + pillH * 0.5 + 0.5);

    // Commuter indicator dots
    const dotStartX = bx + 10 + textW;
    const dotY = by + pillH * 0.5;
    for (let d = 0; d < dotCount; d++) {
      ctx.beginPath();
      ctx.arc(dotStartX + d * 5, dotY, 1.7, 0, Math.PI * 2);
      ctx.fillStyle = d < 3 ? '#facc15' : '#fb923c';
      ctx.fill();
    }
  }

  ctx.restore();
}

/**
 * Pick a high-contrast color for a Civ+RTS floating event.
 */
function floatingEventColor(evt) {
  if (typeof evt.color === 'string' && evt.color.length > 0) return evt.color;
  const kind = evt.kind || evt.type || '';
  if (kind === 'capture' || kind === 'era' || kind === 'victory') return '#facc15';
  if (kind === 'build' || kind === 'train') return '#38bdf8';
  if (kind === 'gather' || kind === 'deposit' || kind === 'resource') return '#4ade80';
  if (kind === 'combat' || kind === 'damage' || kind === 'destroy') return '#f87171';
  return '#f8fafc';
}

/**
 * Draw a small animated rally flag at screen point `(rx, ry)` with a dashed line
 * from the selected building `(bsx, bsy)`.
 */
function drawRallyFlag(ctx, bsx, bsy, rsx, rsy, factionColor, zoom, tick) {
  const s = clamp(zoom, 0.65, 1.8);
  const col = factionColor || '#34d399';

  ctx.save();
  // Dashed rally path line
  ctx.strokeStyle = col;
  ctx.globalAlpha = 0.72;
  ctx.lineWidth = 1.4;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(bsx, bsy);
  ctx.lineTo(rsx, rsy);
  ctx.stroke();
  ctx.setLineDash([]);

  // Ground target ring
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  ctx.ellipse(rsx, rsy, 7 * s, 3.6 * s, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
  ctx.fill();
  ctx.strokeStyle = col;
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // Flagpole
  const poleH = 18 * s;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(rsx, rsy);
  ctx.lineTo(rsx, rsy - poleH);
  ctx.stroke();

  // Waving pennant
  const wave = Math.sin(tick * 0.2) * 1.8 * s;
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(rsx, rsy - poleH);
  ctx.quadraticCurveTo(rsx + 6 * s, rsy - poleH + 1.5 * s + wave, rsx + 12 * s, rsy - poleH + 3.5 * s - wave * 0.5);
  ctx.lineTo(rsx, rsy - poleH + 7.5 * s);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.65)';
  ctx.lineWidth = 0.8;
  ctx.stroke();

  ctx.restore();
}

/**
 * Draw the complete Civ+RTS world layer in screen space (CSS pixels).
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} state - Game simulation state
 * @param {object} camera - Camera instance (`worldToScreen`, `zoom`, `viewW`, `viewH`)
 * @param {{ width?: number, height?: number, w?: number, h?: number, heights?: object }|null} [viewport]
 * @param {object|null} [overlayState=null] - Renderer overlay state (`rtsMarquee`, `selectedBuildingId`, etc.)
 */

/**
 * Draw a unified Air or Naval craft (`cargo_plane`, `fighter_jet`, `cargo_ship`, `war_galley`).
 */
function drawUnifiedCraft(ctx, craft, sx, sy, groundSx, groundSy, zoom, factionColor, tick) {
  const type = String(craft.craftType || craft.type || 'cargo_plane').toLowerCase();
  const isAir = craft.domain === 'air' || type === 'cargo_plane' || type === 'fighter_jet';
  const scale = clamp(zoom, 0.55, 2.0);
  const angle = Number.isFinite(craft.angle) ? craft.angle : 0;
  // Convert tile-space angle to isometric screen-space heading
  const isoAngle = Math.atan2(
    Math.sin(angle) * 0.5 + Math.cos(angle) * 0.5,
    Math.cos(angle) - Math.sin(angle),
  );

  ctx.save();
  if (isAir) {
    // Ground contact shadow projected at terrain elevation
    ctx.save();
    ctx.translate(groundSx, groundSy);
    ctx.rotate(isoAngle);
    ctx.scale(scale * 0.85, scale * 0.55);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 14, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-1, 0, 4, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Airborne plane silhouette
    ctx.translate(sx, sy);
    ctx.rotate(isoAngle);
    ctx.scale(scale, scale);

    // Subtle contrail behind tail
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.42)';
    ctx.lineWidth = type === 'fighter_jet' ? 1.6 : 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-13, type === 'cargo_plane' ? -4 : 0);
    ctx.lineTo(-28 - (tick % 6) * 0.5, type === 'cargo_plane' ? -4.5 : 0);
    if (type === 'cargo_plane') {
      ctx.moveTo(-13, 4);
      ctx.lineTo(-28 - (tick % 6) * 0.5, 4.5);
    }
    ctx.stroke();

    if (type === 'fighter_jet') {
      // Swept delta wings
      ctx.fillStyle = factionColor;
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(-7, -11);
      ctx.lineTo(-10, -8);
      ctx.lineTo(-5, 0);
      ctx.lineTo(-10, 8);
      ctx.lineTo(-7, 11);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      // Sleek fuselage
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(-11, -2.6);
      ctx.lineTo(-12, 0);
      ctx.lineTo(-11, 2.6);
      ctx.closePath();
      ctx.fill();

      // Canopy + afterburner glow
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.ellipse(4, 0, 3.6, 1.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.arc(-12.5, 0, 1.8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Cargo plane high-aspect wings
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(4, -2);
      ctx.lineTo(-3, -15);
      ctx.lineTo(-7, -14);
      ctx.lineTo(-2, -2);
      ctx.lineTo(-2, 2);
      ctx.lineTo(-7, 14);
      ctx.lineTo(-3, 15);
      ctx.lineTo(4, 2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      // Tailplane
      ctx.fillStyle = factionColor;
      ctx.beginPath();
      ctx.moveTo(-9, 0);
      ctx.lineTo(-14, -6);
      ctx.lineTo(-15, -4);
      ctx.lineTo(-13, 0);
      ctx.lineTo(-15, 4);
      ctx.lineTo(-14, 6);
      ctx.closePath();
      ctx.fill();

      // Fuselage
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.ellipse(0, 0, 13, 3.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      // Team livery stripe & cockpit
      ctx.fillStyle = factionColor;
      ctx.fillRect(-9, -1.1, 16, 2.2);
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(9.5, 0, 1.7, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.fill();
    }
  } else {
    // Naval craft (cargo_ship / war_galley)
    ctx.translate(sx, sy);
    ctx.rotate(isoAngle);
    ctx.scale(scale, scale);

    // Animated V-wake on water
    const wakePulse = (tick % 16) / 16;
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.52)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-11, -2);
    ctx.lineTo(-22 - wakePulse * 3, -7);
    ctx.moveTo(-11, 2);
    ctx.lineTo(-22 - wakePulse * 3, 7);
    ctx.stroke();

    if (type === 'war_galley') {
      // Wooden galley hull
      ctx.fillStyle = '#78350f';
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.quadraticCurveTo(6, -5, -12, -3.5);
      ctx.lineTo(-14, 0);
      ctx.lineTo(-12, 3.5);
      ctx.quadraticCurveTo(6, 5, 14, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = 0.9;
      ctx.stroke();

      // Oars
      ctx.strokeStyle = '#d6d3d1';
      ctx.lineWidth = 0.85;
      const oarSwing = Math.sin(tick * 0.25) * 1.6;
      for (let oi = -6; oi <= 6; oi += 4) {
        ctx.beginPath();
        ctx.moveTo(oi, -3.5);
        ctx.lineTo(oi - 1.5 + oarSwing, -8.5);
        ctx.moveTo(oi, 3.5);
        ctx.lineTo(oi - 1.5 + oarSwing, 8.5);
        ctx.stroke();
      }

      // Billowing square sail in faction color
      ctx.fillStyle = factionColor;
      ctx.beginPath();
      ctx.ellipse(2, 0, 3.8, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 0.9;
      ctx.stroke();
    } else {
      // Cargo ship steel hull
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(15, 0);
      ctx.lineTo(10, -5);
      ctx.lineTo(-13, -4.6);
      ctx.lineTo(-14, 0);
      ctx.lineTo(-13, 4.6);
      ctx.lineTo(10, 5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 0.9;
      ctx.stroke();

      // Cargo containers & faction-colored deck accents
      ctx.fillStyle = factionColor;
      ctx.fillRect(-5, -3.2, 6, 2.8);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(2, -3.2, 5.5, 2.8);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(-5, 0.4, 6, 2.8);
      ctx.fillStyle = factionColor;
      ctx.fillRect(2, 0.4, 5.5, 2.8);

      // White bridge superstructure at stern
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(-11.5, -3.4, 4.5, 6.8);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-8.2, -2.5, 1.2, 5);
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Interactive tree groves + unified isometric depth sort helpers
// ---------------------------------------------------------------------------

/** Tight tile bounds {minX,maxX,minY,maxY} of the visible screen rect, padded for tall canopies and terrain lift. */
function computeTreeBounds(camera, viewW, viewH) {
  if (!Number.isFinite(camera?.x) || !Number.isFinite(camera?.y)) return null;
  const zoom = Number.isFinite(camera.zoom) && camera.zoom > 0 ? camera.zoom : 1;
  const hw = (viewW * 0.5) / zoom + 48; // canopy half-width slack
  const hh = (viewH * 0.5) / zoom;
  const top = camera.y - hh - 24;
  const bot = camera.y + hh + 110; // tall canopies / raised terrain whose base is below the screen edge
  const l = camera.x - hw;
  const r = camera.x + hw;
  const c0 = screenToTileFloat(l, top);
  const c1 = screenToTileFloat(r, top);
  const c2 = screenToTileFloat(l, bot);
  const c3 = screenToTileFloat(r, bot);
  const xs = [c0.x, c1.x, c2.x, c3.x];
  const ys = [c0.y, c1.y, c2.y, c3.y];
  for (let i = 0; i < 4; i++) if (!Number.isFinite(xs[i]) || !Number.isFinite(ys[i])) return null;
  return {
    minX: Math.min(xs[0], xs[1], xs[2], xs[3]) - 1,
    maxX: Math.max(xs[0], xs[1], xs[2], xs[3]) + 1,
    minY: Math.min(ys[0], ys[1], ys[2], ys[3]) - 1,
    maxY: Math.max(ys[0], ys[1], ys[2], ys[3]) + 1,
  };
}

/** True when a hovered/selected tree tile ref ({x,y}|{tx,ty}|[x,y]) matches (tx, ty). Null-safe. */
function treeTileMatches(ref, tx, ty) {
  if (!ref) return false;
  if (Array.isArray(ref)) return ref[0] === tx && ref[1] === ty;
  const rx = ref.x !== undefined ? ref.x : ref.tx;
  const ry = ref.y !== undefined ? ref.y : ref.ty;
  return rx === tx && ry === ty;
}

/** Append every visible (non-materialized) interactive tree grove to `list` as depth-sortable items. */
function collectTreeGroves(list, state, camera, heights, viewW, viewH, zoom, overlayState) {
  const bounds = computeTreeBounds(camera, viewW, viewH);
  if (!bounds || !state?.map) return;
  const hov = overlayState?.hoveredTreeTile || null;
  const sel = overlayState?.selectedTreeTile || null;
  const season = getSeason();
  const mx = 125 * zoom;
  const mapW = state.map.width, mapTiles = state.map.tiles;
  forEachVisibleTreeGrove(state, bounds, (tx, ty, grove) => {
    // Never grow a standard-map tree through a town house / industry / station / depot tile.
    const gt = mapTiles && mapTiles[ty * mapW + tx];
    if (gt && (gt.building || gt.house || gt.industry || gt.station || gt.depot)) return;
    const sp = projectTile(state, camera, heights, tx, ty);
    if (sp.x < -mx || sp.x > viewW + mx || sp.y < -mx * 0.5 || sp.y > viewH + mx * 1.6) return;
    list.push({
      kind: 'tree',
      depth: tx + ty,
      x0: tx, y0: ty, x1: tx, y1: ty, tie: 0,
      sx: sp.x,
      sy: sp.y,
      grove,
      waterMask: waterMaskAt(state, tx, ty),
      hovered: treeTileMatches(hov, tx, ty),
      selected: treeTileMatches(sel, tx, ty),
      season,
    });
  }, { skipMaterialized: true });
}

/** Give every draw item exact iso extents (units/wildlife are points) + a kind tie-break, then sort back-to-front. */
function sortDrawList(list) {
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (it.x0 === undefined) {
      const dx = Number.isFinite(it.depthX) ? it.depthX : it.depth * 0.5;
      const dy = Number.isFinite(it.depthY) ? it.depthY : it.depth * 0.5;
      it.x0 = it.x1 = dx;
      it.y0 = it.y1 = dy;
    }
    if (it.tie === undefined) {
      it.tie = it.kind === 'occluder' ? 0.3 : it.kind === 'resource' ? 0.1 : it.kind === 'building' ? 0.2 : 0.5;
    }
  }
  return sortIsoRenderItems(list);
}

// ---------------------------------------------------------------------------
// W4a — GPU world instancing helpers. Each returns true when the item was handed to the WebGPU WorldInstancer
// (caller then SKIPS its Canvas2D draw); false => caller falls back to the unchanged Canvas2D path.
// ---------------------------------------------------------------------------
const GPU_TREE_RES = 2;
const GPU_TREE_ANCHOR_X = 75, GPU_TREE_ANCHOR_Y = 108, GPU_TREE_SIZE = 150;

function gpuMakeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  if (typeof document !== 'undefined') { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  return null;
}

/** Shared screen-rect scratch for the per-tree path's x-ray occluder (union of the grove's tree quads). */
const gpuTreeUnion = { x: 0, y: 0, w: 0, h: 0 };

/** One SPRITE tree frame at its game size in art pixels. Heights are rounded to 4 px so few sizes are baked. */
function gpuSpriteTreeSlot(gi, s, treeH) {
  const h = Math.max(4, Math.round((treeH / s.pivotY) * s.sh / PIXEL_UNITS / 4) * 4) * PIXEL_UNITS;
  return pixelSlot(gi, 'gt:' + s.key + ':' + s.frame, s.image, { x: s.sx, y: s.sy, w: s.sw, h: s.sh }, h * s.sw / s.sh, h);
}

/**
 * Trees on the GPU. SPRITE-ready groves: the painted ground layer (shadow, stumps, litter) as one baked quad plus one quad
 * per standing tree, each with its own root-anchored wind shear (WorldInstancer opts.shear) and silhouette shadow.
 * Otherwise the painted grove bake (one quad, cached per look) sheared gently about its base. The caller draws the hover/selection ring.
 */
export function gpuAddTree(gi, grove, item, zoom, windT = treeWindTime()) {
  if (!gi || !grove || !(zoom > 0)) return false;
  const season = item.season || 'summer';
  const mask = item.waterMask | 0;
  const look = groveLook(grove, { season, waterMask: mask });
  const insts = look.stage > 0 ? treeInstances(look.species, look.variant, look.stage, look.shore, look.seed, look.tx, look.ty, look.season) : [];
  if (insts.length && insts.every((t) => pixelTreeFrames(t.model) > 0)) return gpuAddPixelTrees(gi, grove, item, zoom, look, insts, windT);
  const spriteS = groveSprites(insts);
  if (spriteS) return gpuAddSpriteTrees(gi, grove, item, zoom, windT, look, insts, spriteS);
  const key = 'tree:' + look.species + ':' + look.variant + ':' + look.stage + ':' + look.season + ':' + look.mask;
  const slot = gi.getSlot(key, () => {
    const S = GPU_TREE_SIZE * GPU_TREE_RES;
    const cv = gpuMakeCanvas(S, S);
    const c = cv && cv.getContext('2d');
    if (!c) return null;
    drawInteractiveTreeGrove(c, GPU_TREE_ANCHOR_X * GPU_TREE_RES, GPU_TREE_ANCHOR_Y * GPU_TREE_RES, GPU_TREE_RES, grove, { season, waterMask: mask, alpha: 1, still: true });
    return pixelImage(cv, GPU_TREE_SIZE, GPU_TREE_SIZE);
  });
  if (!slot) return false;
  const sz = GPU_TREE_SIZE * zoom;
  return gi.push(slot, item.sx, item.sy, sz, sz, GPU_TREE_ANCHOR_X / GPU_TREE_SIZE, GPU_TREE_ANCHOR_Y / GPU_TREE_SIZE, { shadow: look.stage > 0 });
}

// Opt-in while measuring on real devices. No wind assets or timers for normal games.
let drawWindTree = null;
if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('treeWind') === '1'
    && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
  import('./treeWind.js').then(mod => { drawWindTree = mod.drawWindTree; });
}

/** Hand-drawn pixel trees. A grove being chopped also shows its stumps. */
function gpuAddPixelTrees(gi, grove, item, zoom, look, insts, windT) {
  if (look.stage < 3) {
    const ground = groveGroundSlot(gi, grove, look);
    const sz = GPU_TREE_SIZE * zoom;
    if (ground) gi.push(ground, item.sx, item.sy, sz, sz, GPU_TREE_ANCHOR_X / GPU_TREE_SIZE, GPU_TREE_ANCHOR_Y / GPU_TREE_SIZE, { shadow: false });
  }
  const o = look.shore ? shoreOffset(look.mask) : null;
  const ox = item.sx + (o ? o.x : 0) * zoom, oy = item.sy + (o ? o.y : 0) * zoom;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const t of insts) {
    const key = t.young ? (t.kind === 'pine' ? 'sapling_pine' : 'sapling_leaf') : 'tree:' + t.model + ':' + (t.frame % pixelTreeFrames(t.model));
    const sx = ox + t.x * zoom, sy = oy + t.y * zoom;
    if (!(drawWindTree && drawWindTree(gi, key, t, look, sx, sy, zoom, windT)) &&
      !drawPixelSprite(gi, null, key, sx, sy, zoom * t.scale,
      { flip: (t.swaySeed & 4) !== 0, fine: !t.young })) continue;
    const r = gi.lastRect;
    x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h);
  }
  if (x1 > x0) Object.assign(gi.lastRect, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }); // x-ray occluder = the whole grove
  return true;
}

function groveGroundSlot(gi, grove, look) {
  const { season, mask } = look;
  return gi.getSlot('treeg:' + look.species + ':' + look.variant + ':' + look.stage + ':' + season + ':' + mask, () => {
    const S = GPU_TREE_SIZE * GPU_TREE_RES;
    const cv = gpuMakeCanvas(S, S);
    const c = cv && cv.getContext('2d');
    if (!c) return null;
    drawInteractiveTreeGrove(c, GPU_TREE_ANCHOR_X * GPU_TREE_RES, GPU_TREE_ANCHOR_Y * GPU_TREE_RES, GPU_TREE_RES, grove, { season, waterMask: mask, part: 'ground' });
    return pixelImage(cv, GPU_TREE_SIZE, GPU_TREE_SIZE);
  });
}

function gpuAddSpriteTrees(gi, grove, item, zoom, windT, look, insts, spriteS) {
  const mask = look.mask;
  const ground = groveGroundSlot(gi, grove, look);
  if (!ground) return false;
  const slots = new Array(insts.length);
  for (let i = 0; i < insts.length; i++) {
    if (!(insts[i].h > 0) || !(spriteS[i].pivotY > 0)) continue;
    slots[i] = gpuSpriteTreeSlot(gi, spriteS[i], insts[i].h);
    if (!slots[i]) return false; // nothing pushed yet: the Canvas path draws the whole grove instead
  }
  const sz = GPU_TREE_SIZE * zoom;
  if (!gi.push(ground, item.sx, item.sy, sz, sz, GPU_TREE_ANCHOR_X / GPU_TREE_SIZE, GPU_TREE_ANCHOR_Y / GPU_TREE_SIZE, { shadow: false })) return false;
  const o = look.shore ? shoreOffset(mask) : null;
  const ox = item.sx + (o ? o.x : 0) * zoom, oy = item.sy + (o ? o.y : 0) * zoom;
  const U = gpuTreeUnion;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, pushed = 0;
  for (let i = 0; i < insts.length; i++) {
    const t = insts[i], s = spriteS[i];
    if (!(t.h > 0) || !(s.pivotY > 0)) continue;
    const k = PIXEL_UNITS * zoom * t.scale;
    if (!gi.push(slots[i], ox + t.x * zoom, oy + t.y * zoom, slots[i].w * k, slots[i].h * k, s.pivotX / s.sw, s.pivotY / s.sh, null)) continue;
    pushed++;
    const r = gi.lastRect;
    if (r.x < x0) x0 = r.x;
    if (r.y < y0) y0 = r.y;
    if (r.x + r.w > x1) x1 = r.x + r.w;
    if (r.y + r.h > y1) y1 = r.y + r.h;
  }
  spriteStaticStats.trees += pushed; // same counter as Canvas drawSpriteTree: SPRITE trees actually submitted
  spriteStaticStats.treesGpu += pushed;
  if (x1 > x0 && gi.lastRect) {
    U.x = x0; U.y = y0; U.w = x1 - x0; U.h = y1 - y0;
    Object.assign(gi.lastRect, U); // x-ray occluder = the grove's standing trees, not just the last one pushed
  }
  return true;
}

/** The Canvas2D building; a town gate in a wall along y is mirrored like its sprite. */
function drawFacingModel(ctx, item, opts) {
  const facing = facingFor(item.entity.typeId, item.eraIndex, item.gateAxis);
  if (!facing.mirror && facing.typeId === item.entity.typeId) { drawCivBuildingModel(ctx, item.entity, opts); return; }
  ctx.save();
  if (facing.mirror) { ctx.translate(2 * opts.x, 0); ctx.scale(-1, 1); }
  drawCivBuildingModel(ctx, { ...item.entity, typeId: facing.typeId }, opts);
  ctx.restore();
}

function gpuAddBuilding(gi, item) {
  const b = item.entity;
  if (!gi || !b) return false;
  let typeId = b.typeId || b.id || 'mud_hut';
  const pct = Number.isFinite(item.constructionPct) ? item.constructionPct : 1;
  const hp = Number.isFinite(item.hpPct) ? item.hpPct : 1;
  if (pct < 1 || hp < 0.75) return false; // scaffolds and damage: gpuAddBuildingState
  const era = clamp(Number.isFinite(item.eraIndex) ? item.eraIndex : 0, 0, 7);
  if (skipLegacyPainted(typeId, era)) return false;
  // A4a: a ready SPRITE static takes precedence; the procedural bake (gpuAddProceduralBuilding) draws it.
  if (getStaticSprite('buildings', typeId, 0, era)) return false;
  const facing = facingFor(typeId, era, item.gateAxis);
  typeId = facing.typeId;
  const entry = getPaintedBuilding(typeId, era);
  const img = entry && entry.img;
  const w = img ? Number(img.naturalWidth) || 0 : 0;
  const h = img ? Number(img.naturalHeight) || 0 : 0;
  if (!(w > 0 && h > 0) || img.complete === false || w > 2040 || h > 2040) return false;
  const units = (Number.isFinite(entry.scale) && entry.scale > 0 ? entry.scale : 1) * BUILDING_VISUAL_SCALE;
  // Do not quantize or scale a second time. The source key also replaces any cached fallback after decode.
  const slot = entry.native ? gi.getSlot('pxs:pb:' + entry.src, () => ({ source: img, w, h }))
    : pixelSlot(gi, 'pb:' + typeId + ':' + era, img, { x: 0, y: 0, w, h }, w * units, h * units);
  if (!slot) return false;
  const k = PIXEL_UNITS * item.zoom;
  const ax = Number.isFinite(Number(entry.anchorX)) ? Number(entry.anchorX) : 0.5;
  const ay = Number.isFinite(Number(entry.anchorY)) ? Number(entry.anchorY) : 0.85;
  return gi.push(slot, item.sx, item.sy, slot.w * k, slot.h * k, ax, ay, facing.mirror ? { flip: true } : null);
}

// A workshop artisan works the front bench, not another simulated gatherer.
// Use job progress rather than real time so stopping, saving or pausing stops the hammer.
export function workshopPose(b, era) {
  const job = b?.craftJob;
  if (b?.typeId !== 'armory_workshop' || era > 1 || b.completed === false || !(b.hp > 0) ||
      !job?.itemId || !(job.remainingTicks > 0) || !(job.totalTicks >= job.remainingTicks)) return null;
  const frame = Math.floor((job.totalTicks - job.remainingTicks) / 5) % 6;
  const soft = job.itemId.startsWith('clo_') || job.itemId === 'tool_woven_basket';
  return { dir8: 5, pose: soft ? 'forage' : 'build', frame };
}

function pushWorkshopArtisan(gi, ctx, item, zoom, team) {
  const b = item.entity, era = item.eraIndex;
  const pose = workshopPose(b, era);
  if (!pose || item.hpPct < 0.75 || !getPaintedBuilding(b.typeId, era)) return;
  const key = personFrameKey(pose.pose === 'build' ? 'villager' : 'villager_f', pose, null, era);
  const scale = zoom * 0.87, x = item.sx + zoom * 5, y = item.sy + zoom * 12;
  if (!gi) return drawPersonCanvas(ctx, key, team, x, y, scale, pose.dir8);
  const art = personSlot(gi, key, team);
  if (!art) return;
  gi.push(art.slot, x, y, art.w * scale, art.h * scale,
    art.px, art.py, { fine: art.fine, team: art.team, shadow: true });
}

/** W6a: completed procedural/era buildings baked ONCE per (type, era, team colour) at 2x and instanced on the GPU. */
const GPU_PROC_BAKE_SCALE = 2;
function gpuAddProceduralBuilding(gi, item, factionColor) {
  const b = item.entity;
  if (!gi || !b || !(item.zoom > 0)) return false;
  const typeId = b.typeId || b.id || 'mud_hut';
  const pct = Number.isFinite(item.constructionPct) ? item.constructionPct : 1;
  const hp = Number.isFinite(item.hpPct) ? item.hpPct : 1;
  if (pct < 1 || hp < 0.75) return false;
  if (b.completed === false) return false;
  const era = clamp(Number.isFinite(item.eraIndex) ? item.eraIndex : 0, 0, 7);
  const fw = Number(item.bw) || 0, fh = Number(item.bh) || 0;
  const big = Math.max(fw, fh) >= 3;
  const S = big ? 384 : 256;
  const baseY = Math.round(S * (big ? 0.8 : 0.78));
  const baseX = S / 2;
  const spriteTag = getStaticSprite('buildings', typeId, 0, era) ? ':sprite' : '';
  const key = 'proc:' + typeId + ':' + era + ':' + factionColor + ':' + fw + 'x' + fh + spriteTag;
  const units = S / GPU_PROC_BAKE_SCALE * BUILDING_VISUAL_SCALE;
  const slot = pixelDrawnSlot(gi, key, S, units, (c) => {
    drawCivBuildingModel(c, b, { x: baseX, y: baseY, scale: GPU_PROC_BAKE_SCALE, eraIndex: era, nightAlpha: 0, timeSec: 0, teamColor: factionColor, constructionPct: 1, hpPct: 1, footprint: { w: fw, h: fh }, slopeDrop: 0, isTraining: false, skipGroundShadow: true });
  });
  if (!slot) return false;
  const sz = slot.w * PIXEL_UNITS * item.zoom;
  return gi.push(slot, item.sx, item.sy, sz, sz, baseX / S, baseY / S);
}

/** Layout of each cached unit sprite (trimmed canvas offset / full frame), keyed by its atlas slot. */
const slotLayouts = new WeakMap();

/** W14a: fraction of a unit's body box a later-sorted (nearer) tree/building box must cover to ghost the unit. */
const XRAY_MIN_COVER = 0.12;
/** Solid core of a tree/building sprite quad (transparent margins of the bake excluded): [x inset, top inset, bottom inset]. */
const XRAY_OCC_CORE = [0.2, 0.08, 0.02];

/** Record the solid core of the sprite just pushed by `gi` (tree/building) as an occluder for units sorted before it. */
export function recordXrayOccluder(gi, list, seq, spBefore) {
  if (!gi || gi.spCount <= spBefore) return;
  const r = gi.lastRect;
  if (!(r.w > 0)) return;
  const ix = r.w * XRAY_OCC_CORE[0];
  list.push({ seq, x0: r.x + ix, x1: r.x + r.w - ix, y0: r.y + r.h * XRAY_OCC_CORE[1], y1: r.y + r.h * (1 - XRAY_OCC_CORE[2]) });
}

/** Overlap area of a unit body box with one occluder box, as a fraction of the unit box. */
function xrayCover(u, o) {
  const w = Math.min(u.x1, o.x1) - Math.max(u.x0, o.x0);
  const h = Math.min(u.y1, o.y1) - Math.max(u.y0, o.y0);
  return w > 0 && h > 0 ? (w * h) / ((u.x1 - u.x0) * (u.y1 - u.y0)) : 0;
}

/**
 * Player-owned units whose GPU sprite sits behind nearer trees/buildings get an occlusion-only ghost (drawn after all
 * sprites). Units not covered are untouched. CPU-only; no GPU readback. Returns the number of ghosts pushed.
 */
export function pushUnitXrays(gi, units, occluders) {
  let n = 0;
  if (!gi || !units.length || !occluders.length) return 0;
  // Occluders by the screen squares they touch, each list still in drawing order.
  const cells = new Map();
  for (let k = 0; k < occluders.length; k++) {
    const o = occluders[k];
    for (let cx = Math.floor(o.x0 / XRAY_CELL); cx <= Math.floor(o.x1 / XRAY_CELL); cx++) {
      for (let cy = Math.floor(o.y0 / XRAY_CELL); cy <= Math.floor(o.y1 / XRAY_CELL); cy++) {
        const at = cx * 65536 + cy, list = cells.get(at);
        if (list) list.push(k); else cells.set(at, [k]);
      }
    }
  }
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    const cx0 = Math.floor(u.x0 / XRAY_CELL), cx1 = Math.floor(u.x1 / XRAY_CELL), cy0 = Math.floor(u.y0 / XRAY_CELL), cy1 = Math.floor(u.y1 / XRAY_CELL);
    let cover = 0;
    for (let cx = cx0; cx <= cx1 && cover < XRAY_MIN_COVER; cx++) {
      for (let cy = cy0; cy <= cy1 && cover < XRAY_MIN_COVER; cy++) {
        const list = cells.get(cx * 65536 + cy);
        if (!list) continue;
        for (let k = list.length - 1; k >= 0 && occluders[list[k]].seq > u.seq; k--) {
          const o = occluders[list[k]];
          // Counted once, in the first square both touch.
          if (cx !== Math.max(cx0, Math.floor(o.x0 / XRAY_CELL)) || cy !== Math.max(cy0, Math.floor(o.y0 / XRAY_CELL))) continue;
          cover += xrayCover(u, o);
          if (cover >= XRAY_MIN_COVER) break;
        }
      }
    }
    if (cover >= XRAY_MIN_COVER && gi.pushXray(u.slot, u.sx, u.sy, u.sw, u.sh, u.px, u.py, { flip: u.flip, fine: u.fine, team: u.team })) n++;
  }
  return n;
}
const XRAY_CELL = 64;
// Shared push options: worldInstancer.push reads opts synchronously (flip only) and never stores it.
const PUSH_FLIP_OPTS = Object.freeze({ flip: true });
const worldPixelOverlay = createPixelOverlay();
function pushUnitSheetFrame(gi, sheet, sx, sy, zoom, body, opts = null, xrayOut = null) {
  const uw = sheet.width * UNIT_SPRITE_SCALE * body, uh = sheet.height * UNIT_SPRITE_SCALE * body * SPRITE_CELL_H / sheet.cellH;
  const frame = pixelSlot(gi, sheet.key + ':' + sheet.frame.x + ',' + sheet.frame.y, sheet.source, sheet.frame, uw, uh, { outline: true });
  if (!frame) return false;
  const k = PIXEL_UNITS * zoom;
  const flip = Boolean(sheet.flip);
  if (xrayOut) return pushUnitFrame(gi, frame, sx, sy, frame.w * k, frame.h * k, sheet.px, sheet.py, flip, xrayOut);
  const pushOpts = opts ? { ...opts, flip } : (flip ? PUSH_FLIP_OPTS : null);
  return gi.push(frame, sx, sy, frame.w * k, frame.h * k, sheet.px, sheet.py, pushOpts);
}
/** Draw a unit that has native pixel art (pixelPeople.js). False = use its painted sheet. */
/** What pushPerson drew last, for the caller that keeps it (drawKept). */
const lastPerson = { art: null, key: null, opts: null };
function pushPerson(gi, unit, sel, eraIndex, sx, sy, zoom, team, alpha = 1, xrayOut = null) {
  let key = null, art = null;
  try {
    const kind = personKindFor(unit.typeId, unit.id, eraIndex);
    key = kind && personFrameKey(kind, sel, unit, eraIndex);
    const start = performance.now();
    art = key && personSlot(gi, key, team);
    notePaintTime(performance.now() - start);
  } catch (e) {
    reportBrokenSprite(key || unit.typeId + ':' + sel.pose, e);
    return true; // nothing is drawn: a Canvas2D fallback would build the same broken frame again
  }
  if (!art) return false;
  const flip = personFlip(sel.dir8), opts = { flip, fine: art.fine, team: art.team, alpha, shadow: sel.pose !== 'death' };
  lastPerson.art = art; lastPerson.key = key; lastPerson.opts = opts;
  return pushUnitFrame(gi, art.slot, sx, sy, art.w * zoom, art.h * zoom, art.px, art.py, flip, xrayOut, opts);
}
/** Flame and light of a unit just drawn; `drawn` is the pose on the screen. */
function shineUnit(gi, night, unit, drawn, era, sx, sy, zoom, tick) {
  const kind = personKindFor(unit.typeId, unit.id, era), unitPx = UNIT_PIXEL_UNITS * zoom;
  const at = { id: unit.id, x: sx, y: sy, flip: personFlip(drawn.dir8), dir8: drawn.dir8, unitPx, zoom, tick };
  if (kind.startsWith('machine:')) {
    const lamps = headlights(unit.typeId, Math.min(drawn.dir8, 8 - drawn.dir8));
    lightUnit(gi, null, night.lamps, { ...at, style: 'headlight', lamps, lift: machineLift(unit.typeId, unitPx) });
  } else if (drawn.light) lightUnit(gi, null, night.lamps, { ...at, style: drawn.light, lamps: personFrame(personFrameKey(kind, drawn, unit, era))?.lamps });
}
/** A dead unit that has only a painted sheet: its death frame if the sheet has one, else its figure tipped over. */
function pushPaintedCorpse(gi, unit, sel, realEra, sx, sy, zoom, team, alpha, body, extraAngle = 0) {
  const spr = getUnitDrawSprite(unit, sel, team, realEra, zoom * body);
  if (!spr?.direct || !spr.canvas || !(spr.worldW > 0)) return false;
  const key = ['us:corpse', unit.typeId, spr.action, sel.dir8, sel.frame, realEra, team].join(':');
  const slot = pixelSlot(gi, key, spr.canvas, { x: spr.sx, y: spr.sy, w: spr.sw, h: spr.sh }, spr.worldW * body, spr.worldH * body, { outline: true });
  if (!slot) return false;
  const flip = Boolean(spr.flip);
  // Ships and machines only list; people and riders fall.
  const def = CIV_UNIT_BY_ID[unit.typeId], steady = def?.domain !== 'land' || def.role === 'siege' || def.role === 'armor';
  const angle = (spr.action === 'death' ? 0 : (sel.frame / (DEATH_FRAMES - 1)) * (steady ? 0.3 : 1.45) * (flip ? -1 : 1)) + extraAngle;
  return gi.push(slot, sx, sy, spr.worldW * body * zoom, spr.worldH * body * zoom, spr.pivotX / spr.worldW, spr.pivotY / spr.worldH, { flip, alpha, angle, shadow: false });
}
/** Ground effects of a flying or floating unit. Returns the instancer and height to draw its body with. */
function placeAboveGround(gi, ctx, unit, sel, sx, sy, zoom, state, tick) {
  if (isFlyer(unit.typeId)) {
    drawFlightShadow(gi, ctx, unit.typeId, sx, sy, zoom);
    return { gi: gi && withoutShadow(gi), sy: sy - flightLift(unit.typeId, sel.pose === 'death' ? sel.frame : 0) * zoom };
  }
  const map = state?.map, x = Math.round(unit.x), y = Math.round(unit.y);
  if (isShip(unit.typeId) && map?.tiles?.[y * map.width + x]?.terrain === 'water') {
    if (sel.pose !== 'death') drawShipWater(gi, ctx, sx, sy, zoom, sel.dir8, sel.pose === 'walk', tick, Number(unit.id) || 0);
    return { gi: gi && withoutShadow(gi), sy };
  }
  return { gi, sy };
}
/**
 * In a crowd a unit's picture is chosen anew only every few frames (its animation has far fewer steps than the screen
 * has frames); in between the kept one is drawn at the unit's new place. Kept on the unit's motion state.
 */
const CROWD_STEPS = [[500, 1], [1200, 2], [2500, 3], [Infinity, 5]];
let crowdStep = 1, crowdFrame = 0;
/** Thousands on screen: decoration that play does not need is left out (ghosts behind trees, most torch flames, most hit effects). */
const plainDrawing = () => crowdStep >= 5;
const PLAIN_VFX = 60;
/** In a crowd and with a still camera, trees and plants are drawn again as they were for this many frames. */
const KEEP_SCENERY = 6;
const hpBars = createHpBarBatch();
const keptTrees = { key: '', frame: 0, items: [] }, keptFlora = { key: '', frame: 0, pushed: null };
const worldNumbers = new WeakMap();
let worlds = 0;
function stillKey(state, camera, viewW, viewH, gi) {
  if (!worldNumbers.has(state)) worldNumbers.set(state, ++worlds);
  return [worldNumbers.get(state), camera.x, camera.y, camera.zoom, viewW, viewH, gi.fineScale].join();
}
function setCrowd(visible) {
  crowdFrame++;
  crowdStep = CROWD_STEPS.find(([most]) => visible <= most)[1];
}
/** True when the unit may be drawn from what was kept: nothing that decides its picture has visibly changed. */
function keptIsFresh(kept, u, motion, gi, era, team, lit) {
  return kept !== null && kept !== undefined && crowdStep > 1 && (crowdFrame + u.id) % crowdStep !== 0 && u.action === kept.action &&
    motion.dir8 === kept.dir8 && kept.era === era && kept.team === team && kept.lit === lit && kept.fine === gi.fineScale && gi.atlas.touch(kept.art.slot);
}
function drawKept(gi, kept, u, sx, sy, zoom, tick, xrayOut, night, state) {
  const { art, opts } = kept;
  if (kept.lifted) ({ gi, sy } = placeAboveGround(gi, null, u, kept.drawn, sx, sy, zoom, state, tick));
  if (!pushUnitFrame(gi, art.slot, sx, sy, art.w * zoom, art.h * zoom, art.px, art.py, opts.flip, xrayOut, opts)) return false;
  if (plainDrawing() && u.id % 4 !== 0) return true;
  if (kept.machine) { if (kept.drawn.light) shineUnit(gi, night, u, kept.drawn, kept.realEra, sx, sy, zoom, tick); }
  else if (kept.light) {
    const unitPx = UNIT_PIXEL_UNITS * zoom;
    lightUnit(gi, null, night.lamps, { id: u.id, style: kept.light, lamps: kept.lamps, x: sx, y: sy, flip: opts.flip, dir8: kept.drawnDir8, unitPx, zoom, tick });
  }
  return true;
}
function gpuAddUnit(gi, unit, sx, sy, zoom, factionColor, tick, eraIndex, xrayOut = null, now = performance.now(), lodStep = 1, body = 1, state = null, night = null) {
  const before = night?.lamps.length;
  if (!gpuPushUnit(gi, unit, sx, sy, zoom, factionColor, tick, eraIndex, xrayOut, now, lodStep, body, state, night)) return false;
  // A unit ahead of its people's age is drawn from a painted sheet, which holds no torch: it gets one beside it.
  if (night && !plainDrawing() && night.lamps.length === before && unit.action !== 'dead' && !(unit.hp <= 0) && carriesLight(unit.id, night.strength)) {
    const dir8 = resolveUnitDir8(unit), unitPx = UNIT_PIXEL_UNITS * zoom;
    lightBeside(gi, night.lamps, { id: unit.id, style: lightStyleFor(realUnitEra(unit, eraIndex)), x: sx, y: sy - flightLift(unit.typeId) * zoom,
      flip: personFlip(dir8), dir8, unitPx, zoom, tick, lift: flightLift(unit.typeId) * zoom });
  }
  return true;
}
function gpuPushUnit(gi, unit, sx, sy, zoom, factionColor, tick, eraIndex, xrayOut, now, lodStep, body, state, night) {
  // body: a bigger figure is sampled with more art pixels, never drawn with bigger ones.
  if (!gi || !unit || !(zoom > 0)) return false;
  try {
    const kind = unitSpriteKindForTypeId(unit.typeId);
    const realEra = realUnitEra(unit, Number.isFinite(Number(eraIndex)) ? Number(eraIndex) : null);
    const sel = unitPoseFor(unit, tick, now, realEra, kind, { lodStep });
    if (!sel) return false;
    const isDeath = sel.pose === 'death';
    if (night && carriesLight(unit.id, night.strength)) sel.light = lightStyleFor(realEra);
    // The pose really drawn (an earlier one while the new picture waits its turn); death bookkeeping follows `sel`.
    let drawn = sel;
    if (!(isDeath && (sel.deathDone || sel.deathAlpha <= 0.01))) {
      drawn = heldPose(unit, sel, realEra, factionColor);
      ({ gi, sy } = placeAboveGround(gi, null, unit, drawn, sx, sy, zoom, state, tick));
    }
    if (isDeath) {
      if (sel.deathDone) { deleteDeadUnitCorpse(unit.id); return true; }
      const era = normalizeUnitSpriteEra(realEra ?? 0);
      recordDeadUnitCorpse(unit, factionColor, realEra ?? era, sel.firstDeadTime ?? now, state);
      if (sel.deathAlpha <= 0.01) return true;
      if (pushPerson(gi, unit, drawn, realEra, sx, sy, zoom, factionColor, sel.deathAlpha)) return true;
      const sheet = kind && spriteUnitSheetFrame(unit, sel, realEra, DEATH_FRAMES);
      if (sheet) return pushUnitSheetFrame(gi, sheet, sx, sy, zoom, body, { alpha: sel.deathAlpha, shadow: false }, null);
      return pushPaintedCorpse(gi, unit, sel, realEra, sx, sy, zoom, factionColor, sel.deathAlpha, body); // false: picture not ready
    }
    if (pushPerson(gi, unit, drawn, realEra, sx, sy, zoom, factionColor, 1, xrayOut)) {
      const motion = crowdStep > 1 && unit.simUnit && civDisplayState(unit);
      if (motion) keepDrawn(motion, unit.simUnit, drawn, eraIndex, realEra, factionColor, night, gi);
      if (sel.light && !(plainDrawing() && unit.id % 4 !== 0)) shineUnit(gi, night, unit, drawn, realEra, sx, sy, zoom, tick);
      return true;
    }
    const poseFrames = framesForUnitPose(sel.pose);
    const sheet = kind && spriteUnitSheetFrame(unit, sel, realEra, poseFrames);
    if (sheet) {
      return pushUnitSheetFrame(gi, sheet, sx, sy, zoom, body, null, xrayOut);
    }
    const era = normalizeUnitSpriteEra(realEra ?? 0);
    const key = 'u:' + (kind || unit.typeId) + ':' + sel.srcDir + ':' + sel.dir8 + ':' + sel.pose + ':' + sel.frame + ':' + (sel.sub || 0) + ':' + factionColor + ':' + (sel.carry || '') + ':' + era + ':e' + (realEra ?? '-') + ':' + spriteVariantKey(kind, unit.id, unit.typeId, realEra, sel.pose, sel.carry)
      // baked frame of a SPRITE body: bakes may hold more frames than the vector cycle, so the game frame alone is not unique
      + ':' + (spriteFrameKey({ kind, typeId: unit.typeId, variant: unit.id, eraIndex: realEra, pose: sel.pose, carry: sel.carry, frame: sel.frame, gameFrames: poseFrames, phase: sel.phase }) || '');
    const spr0 = getUnitDrawSprite(unit, sel, factionColor, realEra, zoom * body);
    if (!spr0 || !spr0.canvas) return false;
    if (spr0.direct) {
      // Offline PNG atlas sprite (T3b): upload the packed cell once and push its source-rect UV frame.
      const frame = pixelSlot(gi, 'us:' + key, spr0.canvas, { x: spr0.sx, y: spr0.sy, w: spr0.sw, h: spr0.sh }, spr0.worldW * body, spr0.worldH * body, { outline: true });
      if (!frame) return false;
      const w = spr0.worldW * body * zoom, h = spr0.worldH * body * zoom;
      const px = spr0.worldW > 0 ? spr0.pivotX / spr0.worldW : 0.5;
      const py = spr0.worldH > 0 ? spr0.pivotY / spr0.worldH : 1;
      const ok = pushUnitFrame(gi, frame, sx, sy, w, h, px, py, !!spr0.flip, xrayOut);
      if (ok && !kind) noteSpriteTypeDraw('gpu:' + unit.typeId + ':atlas');
      return ok;
    }
    let lay = null;
    const slot = gi.getSlot(key, () => {
      lay = unitSpriteLayout(spr0);
      lay.static = !!spr0.static;
      return pixelImage(spr0.canvas, SPRITE_CELL_W * UNIT_SPRITE_SCALE * body * lay.w / lay.full, SPRITE_CELL_H * UNIT_SPRITE_SCALE * body * lay.h / lay.fullH, { outline: true });
    });
    if (!slot) return false;
    // trimmed sprites: the quad covers only the canvas (figure bbox) at the same scale; pivot/feet stay on the cell pivot
    if (lay) slotLayouts.set(slot, lay); else lay = slotLayouts.get(slot);
    if (!lay) return false;
    const flip = !!sel.mirror && !lay.static; // 8-dir static sprites are never mirrored
    const sz = SPRITE_CELL_W * UNIT_SPRITE_SCALE * body * zoom;
    const sh = sz * (SPRITE_CELL_H / SPRITE_CELL_W);
    const qw = sz * lay.w / lay.full, qh = sh * lay.h / lay.fullH;
    const px = (lay.px - lay.ox) / lay.w, py = (lay.py - lay.oy) / lay.h;
    const ok = pushUnitFrame(gi, slot, sx, sy, qw, qh, px, py, flip, xrayOut);
    if (ok && !kind) noteSpriteTypeDraw('gpu:' + unit.typeId + ':' + (lay.static ? 'static' : 'anim'));
    return ok;
  } catch { return false; }
}
function keepDrawn(motion, u, drawn, era, realEra, team, night, gi) {
  motion.kept = null;
  if (drawn.pose === 'death') return;
  const { art, key, opts } = lastPerson;
  motion.kept = { art, opts, action: u.action, dir8: motion.dir8, era, team, fine: gi.fineScale, lit: night !== null && carriesLight(u.id, night.strength),
    light: drawn.light || null, lamps: drawn.light ? personFrame(key)?.lamps : null, drawnDir8: drawn.dir8, realEra,
    drawn: { pose: drawn.pose, frame: drawn.frame, dir8: drawn.dir8, light: drawn.light }, machine: key.startsWith('machine:'), lifted: isFlyer(u.typeId) || isShip(u.typeId) };
}
function pushUnitFrame(gi, slot, sx, sy, qw, qh, px, py, flip, xrayOut, opts = null) {
  const ok = gi.push(slot, sx, sy, qw, qh, px, py, opts || (flip ? PUSH_FLIP_OPTS : null));
  if (ok && xrayOut) {
    // body box: central 40% width, upper 80% height of the quad
    const r = gi.lastRect;
    xrayOut.push({ slot, sx, sy, sw: qw, sh: qh, px, py, flip, fine: Boolean(opts?.fine), team: opts?.team || 0, seq: xrayOut.seq, x0: r.x + r.w * 0.3, x1: r.x + r.w * 0.7, y0: r.y + r.h * 0.1, y1: r.y + r.h * 0.9 });
  }
  return ok;
}

/** Basket-fill progress bar over a working/carrying villager + wood-chip flecks while chopping. */
export function drawGatherFeedback(ctx, u, sx, sy, zoom, timeSec) {
  if (!ctx || !u || !(zoom >= 0.6)) return false;
  const act = u.action;
  const working = act === 'chop' || act === 'forage' || act === 'mine';
  const amt = Number(u.carryAmt) || 0;
  if (!working && !(act === 'haul' && amt > 0)) return false;
  const cap = Number(u.carryCap) || 10;
  const frac = Math.max(0, Math.min(1, amt / cap));
  ctx.save();
  if (working || amt > 0) {
    const w = 22 * zoom, h = 3.5 * zoom, x = sx - w / 2, y = sy - 29.5 * zoom; // snug above villager head (-23z) and HP bar (top -25z); bar spans -29.5z..-26z
    ctx.fillStyle = 'rgba(20,14,6,0.55)';
    ctx.fillRect(x - zoom, y - zoom, w + 2 * zoom, h + 2 * zoom);
    ctx.fillStyle = frac >= 0.999 ? '#7bd36b' : '#f0b84a';
    ctx.fillRect(x, y, w * frac, h);
  }
  if (act === 'chop') {
    const t = Number.isFinite(timeSec) ? timeSec : 0;
    ctx.fillStyle = '#e9c98d';
    for (let i = 0; i < 4; i++) {
      const ph = (t * 2.2 + i * 0.27) % 1;
      const dir = i % 2 ? 1 : -1;
      ctx.globalAlpha = 1 - ph;
      ctx.fillRect(sx + dir * (6 + ph * 12) * zoom, sy - (12 + Math.sin(ph * Math.PI) * 4) * zoom, 1.8 * zoom, 1.2 * zoom);
    }
  }
  ctx.restore();
  return true;
}

function drawTreeItem(ctx, item, zoom, windT = treeWindTime()) {
  drawInteractiveTreeGrove(ctx, item.sx, item.sy, zoom, item.grove, {
    hovered: item.hovered,
    selected: item.selected,
    season: item.season,
    waterMask: item.waterMask | 0,
    alpha: 1,
    time: windT,
  });
}

/**
 * Standard (non-Civ) maps: forest tiles render as the same interactive painterly groves, depth-sorted and
 * viewport-culled. Honors the OpenTTD "trees" transparency toggle (trees hidden).
 */
export function drawStandardMapTrees(ctx, state, camera, viewport = null, overlayState = null) {
  if (!ctx || !camera || !state?.map) return;
  if (viewport?.transparency?.trees) return;
  const zoom = camera.zoom || 1;
  const { w: viewW, h: viewH } = resolveViewport(camera, viewport);
  const heights = viewport?.heights || overlayState?.heights || null;
  const list = [];
  collectTreeGroves(list, state, camera, heights, viewW, viewH, zoom, overlayState);
  if (!list.length) return;
  const sorted = sortDrawList(list);
  const windT = treeWindTime();
  for (let i = 0; i < sorted.length; i++) drawTreeItem(ctx, sorted[i], zoom, windT);
}

/** Offscreen layer for the depth-sorted pass, so occluder erasing only touches Civ buildings/units. */
let occLayer = null;
function getOccLayer(w, h) {
  if (!occLayer) {
    const canvas = document.createElement('canvas');
    occLayer = { canvas, ctx: canvas.getContext('2d') };
  }
  if (occLayer.canvas.width !== w || occLayer.canvas.height !== h) {
    occLayer.canvas.width = w;
    occLayer.canvas.height = h;
  }
  return occLayer;
}

export function drawCivRtsWorld(ctx, state, camera, viewport = null, overlayState = null) {
  if (!ctx || !state?.settings?.civRtsMode || !camera) return;

  const nightAlpha = viewport?.nightAlpha ?? 0;
  const tick = Number.isFinite(state.tick) ? state.tick : 0;
  const frameNow = performance.now();
  civMotionFrame(state, frameNow);
  const zoom = camera.zoom || 1;
  const gi = viewport && viewport.gpuInstancer && viewport.gpuInstancer.device ? viewport.gpuInstancer : null;
  if (gi) gi.beginFrame();
  const pxScale = gi && viewport?.pixelScale > 1 ? viewport.pixelScale : 1;
  const pxOverlay = gi && pxScale > 1 && viewport?.pixelView && worldPixelOverlay.begin(viewport.pixelView, pxScale, viewport.dpr || 1)
    ? worldPixelOverlay
    : null;
  const deferredLabels = pxOverlay ? [] : null;
  const { w: viewW, h: viewH } = resolveViewport(camera, viewport);
  const heights = viewport?.heights || overlayState?.heights || null;
  const tileBounds = computeVisibleTileBounds(camera, viewW, viewH);

  // Faction color and era lookup maps
  /** @type {Map<string|number, string>} */
  const factionColorById = new Map();
  /** @type {Map<string|number, number>} */
  const factionEraById = new Map();
  const factions = Array.isArray(state.civFactions) ? state.civFactions : [];
  for (let i = 0; i < factions.length; i++) {
    const f = factions[i];
    if (!f) continue;
    factionColorById.set(f.id, f.color || f.colour || resolveFactionColor(f.id, null));
    if (Number.isFinite(f.eraIndex)) {
      factionEraById.set(f.id, f.eraIndex);
    }
  }

  // -------------------------------------------------------------------------
  // Pass 1 — Territory Borders
  // -------------------------------------------------------------------------
  const borderByFaction = drawTerritoryBordersPass(ctx, state, camera, heights, viewW, viewH, tileBounds);
  if (borderByFaction && borderByFaction.size > 0) {
    if (pxOverlay) {
      for (const [factionId, segs] of borderByFaction.entries()) {
        const col = resolveFactionColor(factionId, factionColorById);
        for (let i = 0; i < segs.length; i++) {
          const s = segs[i];
          pxOverlay.line(s[0], s[1], s[2], s[3], col);
        }
      }
    } else {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const [factionId, segs] of borderByFaction.entries()) {
        const col = resolveFactionColor(factionId, factionColorById);

        // Soft translucent outer glow
        ctx.strokeStyle = col;
        ctx.globalAlpha = 0.26;
        ctx.lineWidth = clamp(5.5 * zoom, 3.5, 9);
        ctx.beginPath();
        for (let i = 0; i < segs.length; i++) {
          const s = segs[i];
          ctx.moveTo(s[0], s[1]);
          ctx.lineTo(s[2], s[3]);
        }
        ctx.stroke();

        // Crisp inner border edge
        ctx.globalAlpha = 0.78;
        ctx.lineWidth = clamp(2.0 * zoom, 1.4, 3.5);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // Subtle green supply-tether pulses around active transit stations
  drawStationSupplyPulsesPass(ctx, state, camera, heights, viewW, viewH, tick, tileBounds, pxOverlay);
  drawTradeCaravanRoutesPass(ctx, state, camera, heights, viewW, viewH, tileBounds, tick / 60, pxOverlay);

  // -------------------------------------------------------------------------
  // Pass 2 — Resource Nodes
  // -------------------------------------------------------------------------
  // Campaign (history10k) only: switch the ground to the bright Stone-Age palette
  // (a no-op once switched; cached ground chunks repaint on the switch) and draw
  // resource nodes as cartoon art through civResourceArt.js, depth-sorted with
  // the buildings/units in Pass 3. Other games keep the immediate marker pass.
  const campaign = state.history10k?.enabled === true;
  setCampaignGround(campaign);
  const factionById = new Map(factions.map((f) => [f?.id, f]));
  const campaignResources = [], fields = [];
  const resources = Array.isArray(state.civResources) ? state.civResources : [];
  const resMargin = 64 * zoom;
  for (let i = 0; i < resources.length; i++) {
    const res = resources[i];
    if (!res || (!(res.amount > 0) && res.kind !== 'farm')) continue;
    // Carcasses are drawn as dead deer by appendCivWildlife (campaign wildlife).
    if (campaign && res.kind === 'carcass') continue;
    if (res.isTreeGrove && viewport?.transparency?.trees) continue; // OTTD trees-invisible toggle
    if (!Number.isFinite(res.x) || !Number.isFinite(res.y)) continue;
    if (isTileOutsideBounds(tileBounds, res.x, res.y)) continue;

    const margin = res.isTreeGrove ? 175 * zoom : resMargin;
    // Farm resources use half-offset gathering coordinates. The tile sprite lives on its integer centre.
    const farm = res.kind === 'farm';
    const tx = farm ? res.tileX ?? Math.floor(res.x) : res.x, ty = farm ? res.tileY ?? Math.floor(res.y) : res.y;
    const sp = projectTile(state, camera, heights, tx, ty);
    if (
      sp.x < -margin ||
      sp.x > viewW + margin ||
      sp.y < -margin ||
      sp.y > viewH + margin
    ) {
      continue;
    }
    // Always underneath the farmer, including while depleted. The terrain keeps its furrows during loading.
    if (farm) {
      fields.push({ entity: res, sx: sp.x, sy: sp.y });
      continue;
    }
    campaignResources.push({ res, sx: sp.x, sy: sp.y });
  }

  // -------------------------------------------------------------------------
  // Pass 3 — Depth-Sorted Buildings & Units
  // -------------------------------------------------------------------------
  const fireTick = nightAlpha > 0 && !isReduceMotion() ? tick : null;
  const buildings = Array.isArray(state.civBuildings) ? state.civBuildings : [];
  const units = Array.isArray(state.civUnits) ? state.civUnits : [];

  // Track active occupants per building so occupied huts glow warmly at night
  /** @type {Map<string|number, number>} */
  const insideCountByBuilding = new Map();
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u && u.insideBuildingId != null) {
      insideCountByBuilding.set(
        u.insideBuildingId,
        (insideCountByBuilding.get(u.insideBuildingId) || 0) + 1,
      );
    }
  }

  const selectedBuildingSet = new Set();
  if (overlayState?.selectedBuildingId != null) {
    selectedBuildingSet.add(overlayState.selectedBuildingId);
  }
  if (Array.isArray(overlayState?.selectedBuildingIds)) {
    for (let i = 0; i < overlayState.selectedBuildingIds.length; i++) {
      selectedBuildingSet.add(overlayState.selectedBuildingIds[i]);
    }
  }

  // Worn footpaths sit directly on the ground, under every depth-sorted item.
  // W6a: with the WebGPU instancer the plaza/footpath ground decals go to the GPU decal canvas (under shadows+sprites), not the top overlay.
  const decalCtx = gi && viewport?.groundDecalCtx ? viewport.groundDecalCtx : null;
  const decalView = gi && viewport?.groundDecalView;
  // A view without a fresh context means the GPU already has the current decal.
  if (!decalView || decalCtx) {
    drawVillageFootpaths(decalCtx || ctx, state, (tx, ty, level) => projectTile(state, camera, heights, tx, ty, level), zoom, tileBounds, decalView);
  }
  // Paint nearer crop rows last, independent of the order in which the tiles were cultivated.
  fields.sort((a, b) => a.sy - b.sy);
  for (const field of fields) drawGatherable(gi, ctx, field, zoom, factionById.get(field.entity.factionId));
  // Support auras on the live main ctx (NOT the camera-cached GPU ground decal,
  // which would burn in moving units): redrawn every frame, under all sprites
  // on both backends, at every zoom (no LOD gate).
  gpuAddSupportAuras(gi, state, camera, heights, zoom, tileBounds, viewW, viewH); // WebGPU-only; no Canvas2D aura pass

  let drawList = [];
  // Non-field resource nodes join the same depth sort as buildings/units/trees,
  // so a villager south of a berry bush correctly walks in front of it.
  for (let i = 0; i < campaignResources.length; i++) {
    const cr = campaignResources[i];
    const isTreeRes = cr.res.isTreeGrove === true;
    drawList.push({
      kind: 'resource',
      depth: cr.res.x + cr.res.y,
      x0: cr.res.x, y0: cr.res.y, x1: cr.res.x, y1: cr.res.y,
      isTree: isTreeRes,
      waterMask: isTreeRes
        ? waterMaskAt(state, cr.res.treeTileX, cr.res.treeTileY)
        : (cr.res.type === 'fish' ? 0 : waterMaskAt(state, Math.round(cr.res.x), Math.round(cr.res.y))),
      hovered: isTreeRes && treeTileMatches(overlayState?.hoveredTreeTile, cr.res.treeTileX, cr.res.treeTileY),
      selected: isTreeRes && treeTileMatches(overlayState?.selectedTreeTile, cr.res.treeTileX, cr.res.treeTileY),
      season: isTreeRes ? getSeason() : undefined,
      sx: cr.sx,
      sy: cr.sy,
      entity: cr.res,
    });
  }
  if (!viewport?.transparency?.trees) {
    if (gi && crowdStep > 1) {
      const still = stillKey(state, camera, viewW, viewH, gi) + '|' + JSON.stringify([overlayState?.hoveredTreeTile, overlayState?.selectedTreeTile]);
      if (keptTrees.key !== still || crowdFrame - keptTrees.frame >= KEEP_SCENERY) {
        keptTrees.key = still; keptTrees.frame = crowdFrame; keptTrees.items = [];
        collectTreeGroves(keptTrees.items, state, camera, heights, viewW, viewH, zoom, overlayState);
      }
      for (const it of keptTrees.items) drawList.push(it);
    } else collectTreeGroves(drawList, state, camera, heights, viewW, viewH, zoom, overlayState);
  }
  const selectedBuildingsForRally = [];
  const bMargin = 110 * zoom;
  const links = wallLinks(buildings.filter((b) => b && !(b.hp <= 0)));

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || (Number.isFinite(b.hp) && b.hp <= 0)) continue;
    if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) continue;

    const bw = Number.isFinite(b.w) && b.w > 0 ? b.w : 1;
    const bh = Number.isFinite(b.h) && b.h > 0 ? b.h : 1;
    const cx = b.x + (bw - 1) * 0.5;
    const cy = b.y + (bh - 1) * 0.5;
    const isSelected = Boolean(b.selected) || selectedBuildingSet.has(b.id);

    if (!isSelected && isTileOutsideBounds(tileBounds, cx, cy)) {
      continue;
    }

    const sp = projectTile(state, camera, heights, cx, cy);

    if (isSelected && Number.isFinite(b.rallyX) && Number.isFinite(b.rallyY)) {
      selectedBuildingsForRally.push({ b, sx: sp.x, sy: sp.y });
    }

    if (
      sp.x < -bMargin ||
      sp.x > viewW + bMargin ||
      sp.y < -bMargin ||
      sp.y > viewH + bMargin
    ) {
      continue;
    }

    const insideCount = insideCountByBuilding.get(b.id) || 0;
    const residentCount = Array.isArray(b.residentIds) ? b.residentIds.length : 0;
    const occupants =
      b.occupants != null
        ? b.occupants
        : insideCount > 0
          ? insideCount
          : b.maxResidents > 0
            ? residentCount
            : 1;
    const progress =
      b.progress != null
        ? b.progress
        : Number.isFinite(b.buildProgress) && Number.isFinite(b.buildWork) && b.buildWork > 0
          ? b.buildProgress / b.buildWork
          : b.completed === false
            ? 0.4
            : 1;
    const era = Number.isFinite(b.era)
      ? b.era
      : (factionEraById.get(b.factionId) ?? state.civRts?.eraIndex ?? 0);
    const constructionPct = b.completed === false ? clamp(progress, 0, 0.99) : 1;
    const hpPct =
      Number.isFinite(b.hp) && Number.isFinite(b.maxHp) && b.maxHp > 0
        ? clamp(b.hp / b.maxHp, 0, 1)
        : 1;

    const drawObj =
      b.progress !== undefined && b.era !== undefined && b.occupants !== undefined
        ? b
        : { ...b, progress, era, occupants };

    const hA = sampleElevation(state, heights, b.x, b.y);
    const hB = sampleElevation(state, heights, b.x + bw - 1, b.y);
    const hC = sampleElevation(state, heights, b.x, b.y + bh - 1);
    const hD = sampleElevation(state, heights, b.x + bw - 1, b.y + bh - 1);
    const slopeDrop = Math.max(0, (Math.max(hA, hB, hC, hD) - Math.min(hA, hB, hC, hD)) * HEIGHT_STEP * zoom);

    const item = {
      kind: 'building',
      depth: cx + cy,
      x0: b.x, y0: b.y, x1: b.x + bw - 1, y1: b.y + bh - 1,
      bw, bh, slopeDrop,
      sx: sp.x,
      sy: sp.y,
      entity: drawObj,
      factionId: b.factionId,
      isSelected,
      footprint: isSelected && isOwnSelectableBuilding(b, viewerFactionId())
        ? (getBuildingFootprintCorners(b) || []).map((c) => projectTile(state, camera, heights, c.x, c.y))
        : null,
      eraIndex: era,
      constructionPct,
      hpPct,
    };
    if (b.typeId === 'palisade_wall') item.wallMask = links.get(Math.floor(b.x) + ',' + Math.floor(b.y)) || 0;
    if (isFacedGate(b.typeId) || (b.typeId === 'mudbrick_wall' && era <= 2)) item.gateAxis = gateAxisOf(b, state.civBuildings);
    if (nightAlpha > 0 && gi?.lights) collectSettlementLight(gi.lights, item, zoom, fireTick);
    if (b.typeId === 'palisade_gate') drawList.push(...gateItems(item, units));
    else drawList.push(item);
  }

  const uMargin = 64 * zoom;
  let visibleUnitCount = 0, flyers = 0;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.action === 'riding' || u.insideBuildingId != null) continue;
    if (u.factionId !== viewerFactionId() && isUnitStealthedTo(u, viewerFactionId(), state)) continue;
    if (!Number.isFinite(u.x) || !Number.isFinite(u.y)) continue;
    const motion = civDisplayState(u);
    const ux = motion ? motion.px : u.x, uy = motion ? motion.py : u.y;
    if (isTileOutsideBounds(tileBounds, ux, uy)) continue;
    let ground;
    if (motion) {
      if (motion.hx !== ux || motion.hy !== uy) { motion.hx = ux; motion.hy = uy; motion.hh = sampleElevation(state, heights, ux, uy); }
      ground = motion.hh;
    } else ground = sampleElevation(state, heights, ux, uy);
    const wp = tileToScreen(ux, uy, ground), sp = camera.worldToScreen(wp.x, wp.y);
    if (
      sp.x < -uMargin ||
      sp.x > viewW + uMargin ||
      sp.y < -uMargin ||
      sp.y > viewH + uMargin
    ) {
      continue;
    }

    visibleUnitCount++;
    if (isFlyer(u.typeId)) flyers++;
    const kept = gi && motion && keptIsFresh(motion.kept, u, motion, gi, factionEraById.get(u.factionId), resolveFactionColor(u.factionId, factionColorById),
      nightAlpha > 0.3 && Boolean(gi.lights) && carriesLight(u.id, nightAlpha)) ? motion.kept : null;
    drawList.push({
      kind: 'unit',
      depth: ux + uy,
      depthX: ux,
      depthY: uy,
      sx: sp.x,
      sy: sp.y,
      entity: kept ? u : motion ? civDisplayView(u, motion) : u,
      kept,
      factionId: u.factionId,
      isSelected: Boolean(u.selected),
    });
  }

  setCrowd(visibleUnitCount);
  const unifiedCrafts = Array.isArray(state?.civRts?.unifiedCrafts) ? state.civRts.unifiedCrafts : [];
  const airborneCrafts = [];
  const craftMargin = 72;
  for (let i = 0; i < unifiedCrafts.length; i++) {
    const c = unifiedCrafts[i];
    if (!c || !Number.isFinite(c.x) || !Number.isFinite(c.y)) continue;
    if (isTileOutsideBounds(tileBounds, c.x, c.y)) continue;
    const baseH = sampleElevation(state, heights, c.x, c.y);
    const cz = Number.isFinite(c.z) ? c.z : 0;
    const isAir = c.domain === 'air' || c.craftType === 'cargo_plane' || c.craftType === 'fighter_jet' || cz > 0.5;
    const wpAir = tileToScreen(c.x, c.y, baseH + cz);
    const spAir = camera.worldToScreen(wpAir.x, wpAir.y);
    if (spAir.x < -craftMargin || spAir.x > viewW + craftMargin || spAir.y < -craftMargin || spAir.y > viewH + craftMargin) {
      continue;
    }
    const wpGround = tileToScreen(c.x, c.y, baseH);
    const spGround = camera.worldToScreen(wpGround.x, wpGround.y);
    if (isAir) {
      airborneCrafts.push({ c, sx: spAir.x, sy: spAir.y, groundSx: spGround.x, groundSy: spGround.y });
    } else {
      drawList.push({
        kind: 'naval_craft',
        depth: c.x + c.y,
        sx: spAir.x,
        sy: spAir.y,
        groundSx: spGround.x,
        groundSy: spGround.y,
        entity: c,
        factionId: c.factionId,
      });
    }
  }

  // Ambient wildlife (deer herds, boars, birds) in the campaign world:
  // ground animals join the depth-sorted drawList so trees/units sort with them.
  const wildlifeTimeSec = frameNow / 1000;
  const wildlifeBirds =
    state.history10k?.enabled === true
      ? appendCivWildlife(state, drawList, {
          camera,
          heights,
          tileBounds,
          viewW,
          viewH,
          zoom,
          timeSec: wildlifeTimeSec,
          nightAlpha,
          units,
          buildings,
          project: (tx, ty) => projectTile(state, camera, heights, tx, ty),
        })
      : [];

  // Trees, houses and industries on tiles in front of a unit are drawn again over it (depth-sorted with the units),
  // so villagers walk behind the forest instead of standing on top of the canopy. The world itself is a GPU layer
  // under this overlay, so without this every unit covered everything.
  const occluderAt = typeof viewport?.occluderAt === 'function' ? viewport.occluderAt : null;
  if (occluderAt && !gi && zoom >= CIV_UNIT_LOD_THRESHOLD) {
    const seenOcc = new Set();
    const FRONT = [[1, 0], [0, 1], [1, 1], [2, 0], [0, 2]];
    const n0 = drawList.length;
    for (let i = 0; i < n0; i++) {
      const it = drawList[i];
      if (it.kind !== 'unit' && it.kind !== 'wildlife') continue;
      const rx = Math.round(it.depthX), ry = Math.round(it.depthY);
      for (let k = 0; k < FRONT.length; k++) {
        const tx = rx + FRONT[k][0], ty = ry + FRONT[k][1];
        const key = ty * 65536 + tx;
        if (seenOcc.has(key)) continue;
        seenOcc.add(key);
        const occ = occluderAt(tx, ty);
        if (!occ || !occ.canvas || !(occ.canvas.width > 0) || !occ.rec) continue;
        const p0 = camera.worldToScreen(occ.rec.wx, occ.rec.wy);
        drawList.push({ kind: 'occluder', depth: tx + ty, sx: p0.x, sy: p0.y, w: occ.rec.ww * zoom, h: occ.rec.wh * zoom, canvas: occ.canvas });
      }
    }
  }
  drawList = sortDrawList(drawList);
  // Flyers are drawn over everything that stands on the ground (stable, so their own order stays).
  if (flyers) {
    const flies = (it) => it.kind === 'unit' && isFlyer(it.entity.typeId);
    drawList = [...drawList.filter((it) => !flies(it)), ...drawList.filter(flies)];
  }
  const timeSec = tick / 60;
  const windT = treeWindTime(); // one wind clock per frame for every tree (GPU and Canvas paths agree)

  // Automatic density LOD: raise strategic LOD zoom threshold when >250 units
  // are visible on screen so massive 500v500+ battles remain smooth.
  const denseLodThreshold = visibleUnitCount > ULTRA_DENSITY_UNIT_COUNT
    ? Math.max(CIV_UNIT_LOD_THRESHOLD, 1.35)
    : visibleUnitCount > HIGH_DENSITY_UNIT_COUNT
      ? Math.max(CIV_UNIT_LOD_THRESHOLD, 0.95)
      : CIV_UNIT_LOD_THRESHOLD;

  const markersEnabled = zoom >= CIV_UNIT_LOD_THRESHOLD;
  const mainCtx = ctx;
  const useOccLayer = drawList.some((it) => it.kind === 'occluder') && mainCtx.canvas && typeof document !== 'undefined';
  if (useOccLayer) {
    const off = getOccLayer(mainCtx.canvas.width, mainCtx.canvas.height);
    off.ctx.setTransform(1, 0, 0, 1, 0, 0);
    off.ctx.clearRect(0, 0, off.canvas.width, off.canvas.height);
    off.ctx.setTransform(mainCtx.getTransform());
    ctx = off.ctx;
  }
  // Ambient meadow grass tufts, forest-edge ferns/shrubs/moss, wildflowers, pebbles & shoreline reeds
  // Drawn beneath all depth-sorted entities so both WebGPU and Canvas2D share rich grounded terrain detail.
  if (campaign || state?.map?.tiles) {
    const floraBounds = computeTreeBounds(camera, viewW, viewH);
    if (floraBounds) {
      let floraOcc = null;
      const cbs = state.civBuildings;
      if (Array.isArray(cbs) && cbs.length && state.map) {
        floraOcc = new Set();
        const fw = state.map.width;
        for (let bi = 0; bi < cbs.length; bi++) {
          const b = cbs[bi];
          if (!b || (Number(b.hp) || 0) <= 0) continue;
          const bw = Math.max(1, Math.floor(Number(b.w) || 1));
          const bh = Math.max(1, Math.floor(Number(b.h) || 1));
          for (let dy = -0; dy < bh; dy++) for (let dx = -0; dx < bw; dx++) {
            floraOcc.add((b.y + dy) * fw + (b.x + dx));
          }
        }
      }
      const still = gi && crowdStep > 1 ? stillKey(state, camera, viewW, viewH, gi) : null;
      const reuse = still !== null && keptFlora.key === still && crowdFrame - keptFlora.frame < KEEP_SCENERY && gi.replay(keptFlora.pushed);
      const sp0 = gi ? gi.spCount : 0, sh0 = gi ? gi.shCount : 0;
      if (!reuse) drawGroundFloraPass(gi, ctx, state, floraBounds, (fx, fy) => projectTile(state, camera, heights, fx, fy), zoom, windT, floraOcc, viewW, viewH, drawList);
      if (still !== null && !reuse) { keptFlora.key = still; keptFlora.frame = crowdFrame; keptFlora.pushed = gi.record(sp0, sh0); }
    }
  }
  // Detached corpses (units already removed from state.civUnits) pushed once via gi before live units.
  if (gi) {
    const detached = collectDetachedCorpses(state, frameNow, tick);
    const cMargin = 64 * zoom;
    for (let i = 0; i < detached.length; i++) {
      const entry = detached[i];
      const c = entry.corpse;
      const sp = projectTile(state, camera, heights, c.x, c.y);
      if (!sp || !Number.isFinite(sp.x) || !Number.isFinite(sp.y)) continue;
      if (sp.x < -cMargin || sp.x > viewW + cMargin || sp.y < -cMargin || sp.y > viewH + cMargin) continue;
      const sinkY = (entry.sinkOffset || 0) * zoom;
      const sinkTilt = entry.sinkTiltRad ? entry.sinkTiltRad * (entry.sel?.mirror ? -1 : 1) : 0;
      const air = placeAboveGround(gi, null, c, entry.sel, sp.x, sp.y + sinkY, zoom, state, tick);
      sp.y = air.sy;
      if (carriesLight(c.id, nightAlpha)) entry.sel.light = lightStyleFor(c.realEra); // it lies beside him, out
      if (pushPerson(air.gi, c, entry.sel, c.realEra, sp.x, sp.y, zoom, c.factionColor, entry.alpha)) continue;
      if (!unitSpriteKindForTypeId(c.typeId) && pushPaintedCorpse(air.gi, c, entry.sel, c.realEra ?? null, sp.x, sp.y, zoom, c.factionColor, entry.alpha, unitBodyScale(c.typeId), sinkTilt)) continue;
      const sheet = spriteUnitSheetFrame(c, entry.sel, c.realEra, DEATH_FRAMES);
      if (sheet) {
        const sheetOpts = sinkTilt ? { alpha: entry.alpha, shadow: false, angle: sinkTilt } : { alpha: entry.alpha, shadow: false };
        pushUnitSheetFrame(gi, sheet, sp.x, sp.y, zoom, unitBodyScale(c.typeId), sheetOpts, null);
      } else {
        const spr = getUnitDrawSprite({ id: c.id, typeId: c.typeId }, entry.sel, c.factionColor, c.realEra ?? null, zoom);
        if (spr?.canvas) {
          ctx.save();
          ctx.globalAlpha *= entry.alpha;
          ctx.translate(sp.x, sp.y);
          if (sinkTilt) ctx.rotate(sinkTilt);
          const s = zoom * UNIT_SPRITE_SCALE * unitBodyScale(c.typeId);
          ctx.drawImage(spr.canvas, -spr.pivotX * (spr.direct ? zoom : s), -spr.pivotY * (spr.direct ? zoom : s), (spr.worldW || spr.canvas.width) * (spr.direct ? zoom : s), (spr.worldH || spr.canvas.height) * (spr.direct ? zoom : s));
          ctx.restore();
        }
      }
    }
  }
  const xrayUnits = [], xrayOccs = [];
  const unitNight = nightAlpha > 0.3 && gi?.lights ? { strength: nightAlpha, lamps: [] } : null;
  const served = servedBuildings(state.civUnits || []);
  if (gi) setGpuCorpseFlushActive(true);
  try {
  for (let i = 0; i < drawList.length; i++) {
    const item = drawList[i];
    xrayUnits.seq = i;
    const spBefore = gi ? gi.spCount : 0;
    const factionColor = resolveFactionColor(item.factionId, factionColorById);
    if (item.kind === 'occluder') {
      // erase what is already drawn behind this tile's trees/house: the GPU world under the overlay shows through
      // (with its own lighting); units in front are drawn after and stay visible
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.drawImage(item.canvas, item.sx, item.sy, item.w, item.h);
      ctx.restore();
      continue;
    }
    if (item.kind === 'wildlife') {
      if (overlayState?.selectedAnimalId != null && item.animal?.id === overlayState.selectedAnimalId) {
        if (pxOverlay) pxOverlay.selectionRing(item.sx, item.sy, zoom, wildlifeTimeSec);
        else drawSelectedUnitGroundEllipse(ctx, item.sx, item.sy, zoom, wildlifeTimeSec);
      }
      drawCivWildlife(ctx, item.sx, item.sy, zoom, item.animal, gi);
      continue;
    }
    const cutting = item.kind === 'tree' ? item.grove : item.isTree ? item.entity : null;
    if (cutting?.cut && (gi || ctx)) {
      if (item.hovered || item.selected) {
        if (pxOverlay) pxOverlay.targetRing(item.sx, item.sy, zoom, !!item.selected);
        else { ctx.save(); ctx.translate(item.sx, item.sy); ctx.scale(zoom, zoom); targetRing(ctx, !!item.selected); ctx.restore(); }
      }
      if (drawFelling(gi, ctx, cutting, item, zoom, tick)) continue;
    }
    if (item.kind === 'tree') {
      if (item.pushed && gi.replay(item.pushed)) { recordXrayOccluder(gi, xrayOccs, i, spBefore); continue; }
      const shBefore = gi ? gi.shCount : 0;
      if (!(gi && gpuAddTree(gi, item.grove, item, zoom, windT))) drawTreeItem(ctx, item, zoom, windT);
      else {
        recordXrayOccluder(gi, xrayOccs, i, spBefore);
        if (crowdStep > 1) item.pushed = gi.record(spBefore, shBefore);
      }
    } else if (item.kind === 'resource') {
      if (item.isTree) {
        if (gi && (item.hovered || item.selected)) {
          if (pxOverlay) pxOverlay.targetRing(item.sx, item.sy, zoom, !!item.selected);
          else { ctx.save(); ctx.translate(item.sx, item.sy); ctx.scale(zoom, zoom); targetRing(ctx, !!item.selected); ctx.restore(); }
        }
        if (gi && gpuAddTree(gi, item.entity.grove || item.entity, item, zoom, windT)) recordXrayOccluder(gi, xrayOccs, i, spBefore);
        else drawInteractiveTreeGrove(ctx, item.sx, item.sy, zoom, item.entity.grove || item.entity, {
          hovered: item.hovered, selected: item.selected, season: item.season, alpha: 1,
          waterMask: item.waterMask | 0, time: windT,
        });
      } else if (drawGatherable(gi, ctx, item, zoom)) {
        // Native deposit.
      } else if (campaign) {
        if (!pushCivResourcePixelArt(gi, ctx, item.sx, item.sy, zoom, item.entity, { waterMask: item.waterMask | 0 })) drawCivResourceArt(ctx, item.sx, item.sy, zoom, item.entity, tick, nightAlpha, { waterMask: item.waterMask | 0 });
      } else {
        drawCivResourceNode(ctx, item.sx, item.sy, zoom, item.entity, tick);
      }
    } else if (item.kind === 'building') {
      if (item.footprint) {
        if (pxOverlay) pxOverlay.buildingFootprint(item.footprint, 'fill', timeSec);
        else drawSelectedBuildingFootprint(ctx, item.footprint, zoom, 'fill', timeSec);
      }
      // Ground-plane selection outline sits UNDER the model (and under anything sorted in front).
      if (item.footprint) {
        if (pxOverlay) pxOverlay.buildingFootprint(item.footprint, 'edge', timeSec);
        else drawSelectedBuildingFootprint(ctx, item.footprint, zoom, 'edge', timeSec);
      }
      if (item.entity?.typeId === 'air_defense_turret' && item.entity.completed !== false) {
        if (pxOverlay) pxOverlay.sonarSweep(item.sx, item.sy + 2 * zoom, 46 * zoom, timeSec);
        else drawSonarSweep(ctx, item.sx, item.sy + 2 * zoom, 46 * zoom, timeSec);
      }
      if (isPalisade(item.entity)) drawPalisade(gi, ctx, item, zoom, factionColor);
      else if (item.constructionPct < 1 && drawEarlySite(gi, ctx, item, zoom)) { /* foundation or frame */ }
      else if (!gi && drawFoundationCanvas(ctx, { ...item, zoom }, factionColor, BUILDING_VISUAL_SCALE)) { /* staked out */ }
      else if (!(gi && (gpuAddBuilding(gi, { ...item, zoom }) || gpuAddProceduralBuilding(gi, { ...item, zoom }, factionColor)
        || gpuAddBuildingState(gi, { ...item, zoom }, factionColor, timeSec, BUILDING_VISUAL_SCALE)))) drawFacingModel(ctx, item, {
        x: item.sx,
        y: item.sy,
        scale: zoom * BUILDING_VISUAL_SCALE,
        eraIndex: item.eraIndex,
        nightAlpha,
        timeSec,
        teamColor: factionColor,
        constructionPct: item.constructionPct,
        hpPct: item.hpPct,
        footprint: { w: item.bw, h: item.bh },
        slopeDrop: item.slopeDrop,
        isTraining: Boolean(item.entity?.trainingQueue?.length || item.entity?.trainQueue?.length || item.entity?.training),
      });
      if (gi) recordXrayOccluder(gi, xrayOccs, i, spBefore);
      if (item.entity.craftJob) pushWorkshopArtisan(gi, ctx, item, zoom, factionColor);
      if (!isPalisade(item.entity)) drawBuildingActivity(gi, ctx, item, zoom, factionColor, factionById.get(item.factionId), served, tick);
      if (nightAlpha > 0.3) drawNightFlames(gi, ctx, item, zoom, tick);
      feedback: {
      const b = item.entity;
      if (!markersEnabled || !b || item.silent) break feedback;
      const hpFinite = Number.isFinite(b.hp) && Number.isFinite(b.maxHp) && b.maxHp > 0;
      const damaged = hpFinite && b.hp < b.maxHp;
      const showHp = hpFinite && (damaged || item.isSelected);
      const showConstruction = b.completed === false;
      if (!showHp && !showConstruction) break feedback;

      const roofHeight = estimateBuildingRoofHeight(
        b.typeId || b.id,
        item.eraIndex,
        item.constructionPct ?? 1,
      );
      const hpRatio = hpFinite ? clamp(b.hp / b.maxHp, 0, 1) : 1;
      let constructionPct = clamp(item.constructionPct ?? 0, 0, 1);
      if (
        Number.isFinite(b.buildProgress) &&
        Number.isFinite(b.buildWork) &&
        b.buildWork > 0
      ) {
        constructionPct = clamp(b.buildProgress / b.buildWork, 0, 1);
      }

      const showHpBar = showHp && !showConstruction;
      const showBuildBar = showConstruction && constructionPct > 0.005;
      const bfOpts = {
        roofHeight,
        showHp: showHpBar,
        hpRatio,
        showConstruction: showBuildBar,
        constructionPct,
        hpLabel: item.footprint ? formatBuildingHpLabel(b) : null,
        minTopY: campaign ? 72 : 12,
      };
      if (pxOverlay) {
        let baseTopY = item.sy - (Math.max(0, roofHeight) + 8) * zoom;
        const labelRoom = showHpBar && bfOpts.hpLabel ? Math.max(9, 10 * zoom) + 10 : 0;
        baseTopY = Math.max(baseTopY, bfOpts.minTopY + labelRoom);
        const hpH = Math.max(2.5, 3 * zoom);
        if (showHpBar) pxOverlay.bar(item.sx, baseTopY, Math.max(20, 24 * zoom), hpH, hpRatio);
        if (showBuildBar) {
          const barW = Math.max(14, 16 * clamp(zoom, 0.7, 1.3));
          const barH = Math.max(2, 2.2 * clamp(zoom, 0.8, 1.2));
          pxOverlay.bar(item.sx, baseTopY - barH, barW, barH, constructionPct, '#4ade80');
        }
        if (showHpBar && bfOpts.hpLabel) {
          const bsx = item.sx, bsy = item.sy;
          deferredLabels.push(() => drawBuildingFeedback(mainCtx, bsx, bsy, zoom, { ...bfOpts, skipBars: true }));
        }
      } else {
        drawBuildingFeedback(ctx, item.sx, item.sy, zoom, bfOpts);
      }
      }
    } else if (item.kind === 'naval_craft') {
      drawUnifiedCraft(ctx, item.entity, item.sx, item.sy, item.groundSx, item.groundSy, zoom, factionColor, tick);
    } else {
      if (
        zoom >= CIV_UNIT_LOD_THRESHOLD &&
        (item.isSelected || Boolean(item.entity?.selected))
      ) {
        if (pxOverlay) pxOverlay.selectionRing(item.sx, item.sy, zoom, timeSec);
        else drawSelectedUnitGroundEllipse(ctx, item.sx, item.sy, zoom, timeSec);
      }
      if (item.entity.typeId === 'destroyer' || item.entity.typeId === 'aircraft_carrier') {
        const sonarR = (item.entity.typeId === 'aircraft_carrier' ? 54 : 42) * zoom;
        if (pxOverlay) pxOverlay.sonarSweep(item.sx, item.sy + 2 * zoom, sonarR, timeSec);
        else drawSonarSweep(ctx, item.sx, item.sy + 2 * zoom, sonarR, timeSec);
      }
      const unitThreshold = item.entity.selected || item.entity.typeId === 'general'
        ? CIV_UNIT_LOD_THRESHOLD
        : denseLodThreshold;
      const unitEraIndex = factionEraById.get(item.factionId);
      const body = unitBodyScale(item.entity.typeId), bodyZoom = zoom * body;
      const unitLodStep = civUnitLodStep(bodyZoom, unitThreshold, item.entity);
      const bodyY = item.sy - (item.entity.action === 'dead' ? 0 : flightLift(item.entity.typeId) * zoom); // overlays follow a flyer
      if (!(item.kept && drawKept(gi, item.kept, item.entity, item.sx, item.sy, zoom, tick, item.factionId === viewerFactionId() ? xrayUnits : null, unitNight, state)) && !(gi && gpuAddUnit(gi, item.entity, item.sx, item.sy, zoom, factionColor, tick, unitEraIndex, item.factionId === viewerFactionId() ? xrayUnits : null, frameNow, unitLodStep, body, state, unitNight))) {
        if (!gi && isFlyer(item.entity.typeId)) drawFlightShadow(null, ctx, item.entity.typeId, item.sx, item.sy, zoom);
        drawCivUnitLod(ctx, item.sx, bodyY, bodyZoom, item.entity, factionColor, tick, unitThreshold, unitEraIndex);
      }
      { const _eu = item.entity; const _act = _eu.action;
        if (zoom >= 0.6 && (_act === 'chop' || _act === 'forage' || _act === 'mine' || (_act === 'haul' && (Number(_eu.carryAmt) || 0) > 0))) {
          if (pxOverlay) {
            const amt = Number(_eu.carryAmt) || 0, cap = Number(_eu.carryCap) || 10;
            const frac = Math.max(0, Math.min(1, amt / cap));
            const head = personHeadHeight(_eu.typeId, _eu.id, realUnitEra(_eu, unitEraIndex)); // above the HP bar
            pxOverlay.bar(item.sx, bodyY - (head ? head + 9.5 : 29.5) * zoom, 22 * zoom, 3.5 * zoom, frac, frac >= 0.999 ? '#7bd36b' : '#f0b84a');
            if (_act === 'chop') pxOverlay.chopChips(item.sx, item.sy, zoom, timeSec);
          } else {
            drawGatherFeedback(ctx, _eu, item.sx, bodyY, zoom, timeSec);
          }
        }
      }
      // HP bar belongs to the unit's depth slot: anything sorted in front (trees, buildings) occludes both.
      {
        const hu = item.entity;
        if (hu && hu.action !== 'dead' && Number.isFinite(hu.hp) && Number.isFinite(hu.maxHp) && hu.maxHp > 0) {
          const hurt = hu.hp < hu.maxHp;
          if (hurt || (markersEnabled && (item.isSelected || hu.selected))) {
            if (pxOverlay) {
              const lay = getUnitHpBarLayout(hu.typeId, zoom);
              const head = personHeadHeight(hu.typeId, hu.id, realUnitEra(hu, unitEraIndex));
              pxOverlay.bar(item.sx, bodyY + (head ? -(head + 5) * zoom : lay.topOffset), lay.width, lay.height, clamp(hu.hp / hu.maxHp, 0, 1));
            } else {
              if (gi && crowdStep > 1) hpBars.add(item.sx, bodyY, zoom, hu);
              else drawUnitHpBar(ctx, item.sx, bodyY, zoom, hu);
            }
          }
        }
      }
    }
  }

  } finally { if (gi) setGpuCorpseFlushActive(false); }
  hpBars.flush(ctx);
  if (unitNight) flushUnitLights(gi.lights, unitNight.lamps);
  if (gi && xrayUnits.length && xrayOccs.length && !plainDrawing()) pushUnitXrays(gi, xrayUnits, xrayOccs);
  if (wildlifeBirds.length > 0) {
    drawCivWildlifeBirds(ctx, wildlifeBirds, zoom, gi);
  }

  if (useOccLayer) {
    ctx = mainCtx;
    mainCtx.save();
    mainCtx.setTransform(1, 0, 0, 1, 0, 0);
    mainCtx.drawImage(occLayer.canvas, 0, 0);
    mainCtx.restore();
  }

  // -------------------------------------------------------------------------
  // Pass 3.5 — In-World Feedback Markers (above units & buildings)
  // -------------------------------------------------------------------------
  for (let i = 0; i < drawList.length; i++) {
    const item = drawList[i];
    if (item.kind === 'building') {
      // building feedback (HP bar / construction) is drawn in the depth-sorted pass right after the model
    } else if (item.kind === 'unit') {
      const u = item.entity;
      if (!u || u.action === 'dead') continue;
      // Tree/house occluders erase earlier pixels (destination-out); re-trace the selected ring outline
      // so a selected unit stays locatable behind foliage.
      if (useOccLayer && markersEnabled && (item.isSelected || u.selected)) {
        if (pxOverlay) pxOverlay.selectionRing(item.sx, item.sy, zoom, timeSec, true);
        else drawSelectedUnitGroundEllipse(ctx, item.sx, item.sy, zoom, timeSec, true);
      }
    }
  }

  if (gi) gi.endFrame();

  // -------------------------------------------------------------------------
  // Pass 4 — Waiting Transit Passengers Indicator
  // -------------------------------------------------------------------------
  drawWaitingCommutersPass(ctx, state, camera, heights, viewW, viewH, tileBounds);

  // -------------------------------------------------------------------------
  // Pass 5 — Projectiles & Floating Events
  // -------------------------------------------------------------------------
  const projectiles = Array.isArray(state.civProjectiles) ? state.civProjectiles : [];
  const pMargin = 120 * zoom;
  for (let i = 0; i < projectiles.length; i++) {
    const proj = projectiles[i];
    if (
      !proj ||
      !Number.isFinite(proj.fromX) ||
      !Number.isFinite(proj.fromY) ||
      !Number.isFinite(proj.toX) ||
      !Number.isFinite(proj.toY)
    ) {
      continue;
    }
    if (
      tileBounds !== null &&
      ((proj.fromX < tileBounds.minTx && proj.toX < tileBounds.minTx) ||
        (proj.fromX > tileBounds.maxTx && proj.toX > tileBounds.maxTx) ||
        (proj.fromY < tileBounds.minTy && proj.toY < tileBounds.minTy) ||
        (proj.fromY > tileBounds.maxTy && proj.toY > tileBounds.maxTy))
    ) {
      continue;
    }
    const p0 = projectTile(state, camera, heights, proj.fromX, proj.fromY);
    const p1 = projectTile(state, camera, heights, proj.toX, proj.toY);
    if (
      (p0.x < -pMargin && p1.x < -pMargin) ||
      (p0.x > viewW + pMargin && p1.x > viewW + pMargin) ||
      (p0.y < -pMargin && p1.y < -pMargin) ||
      (p0.y > viewH + pMargin && p1.y > viewH + pMargin)
    ) {
      continue;
    }
    if (pxOverlay) pxOverlay.projectile(p0.x, p0.y, p1.x, p1.y, proj.progress ?? 0, proj, zoom);
    else drawCivProjectile(ctx, p0.x, p0.y, p1.x, p1.y, proj.progress ?? 0, proj, zoom);
  }

  // -------------------------------------------------------------------------
  // Pass 5.5 — Airborne Unified Crafts (planes rendered above ground/naval, below missiles & floating text)
  // -------------------------------------------------------------------------
  for (let i = 0; i < airborneCrafts.length; i++) {
    const item = airborneCrafts[i];
    const fCol = resolveFactionColor(item.c.factionId, factionColorById);
    drawUnifiedCraft(ctx, item.c, item.sx, item.sy, item.groundSx, item.groundSy, zoom, fCol, tick);
  }

  const missiles = Array.isArray(state.civRts?.missiles) ? state.civRts.missiles : [];
  if (missiles.length > 0) {
    for (let i = 0; i < missiles.length; i++) {
      const m = missiles[i];
      if (!m || m.intercepted) continue;
      drawStrategicMissile(ctx, m, camera, TILE_W, state);
    }
  }

  const vfxEvents = Array.isArray(state.civRts?.vfxEvents) ? state.civRts.vfxEvents : [];
  if (vfxEvents.length > 0) {
    const vMargin = 140 * zoom;
    for (let i = plainDrawing() ? Math.max(0, vfxEvents.length - PLAIN_VFX) : 0; i < vfxEvents.length; i++) {
      const evt = vfxEvents[i];
      if (!evt || !Number.isFinite(evt.x) || !Number.isFinite(evt.y)) continue;
      if (Number.isFinite(evt.ttl) && evt.ttl <= 0) continue;
      if (isTileOutsideBounds(tileBounds, evt.x, evt.y)) continue;

      const sp = projectTile(state, camera, heights, evt.x, evt.y);
      if (
        sp.x < -vMargin ||
        sp.x > viewW + vMargin ||
        sp.y < -vMargin ||
        sp.y > viewH + vMargin
      ) {
        continue;
      }

      if (pxOverlay) pxOverlay.vfxEvent(evt, sp.x, sp.y, zoom);
      else drawBattleVfxEvent(ctx, evt, {
        x: sp.x,
        y: sp.y,
        scale: zoom,
        nightAlpha,
        timeSec,
      });
    }
  }

  // Rally flags sit below floating text; flush pixelOverlay once before native-res labels/pills.
  if (pxOverlay) {
    for (let i = 0; i < selectedBuildingsForRally.length; i++) {
      const { b, sx, sy } = selectedBuildingsForRally[i];
      const rp = projectTile(state, camera, heights, b.rallyX, b.rallyY);
      pxOverlay.rallyFlag(sx, sy, rp.x, rp.y, factionColorById.get(b.factionId) || '#34d399', zoom, tick);
    }
    pxOverlay.flush(mainCtx);
    for (let i = 0; i < deferredLabels.length; i++) deferredLabels[i]();
  }

  const events = Array.isArray(state.civFloatingEvents) ? state.civFloatingEvents : [];
  if (events.length > 0) {
    ctx.save();
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.miterLimit = 2;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 1;
    const eMargin = 100;
    // Resource gain pills are grouped per tile: identical gains merge into one "×n" pill,
    // different gains at the same tile stack vertically instead of overlapping.
    const resourceGroups = new Map();

    for (let i = 0; i < events.length; i++) {
      const evt = events[i];
      if (!evt || !evt.text || !Number.isFinite(evt.x) || !Number.isFinite(evt.y)) continue;

      let life;
      let elapsed;
      if (Number.isFinite(evt.ttl)) {
        const maxTtl =
          Number.isFinite(evt.maxTtl) && evt.maxTtl > 0
            ? evt.maxTtl
            : evt.type === 'capture'
              ? 90
              : 60;
        life = clamp(evt.ttl / maxTtl, 0, 1);
        elapsed = 1 - life;
      } else {
        const age = Math.max(0, tick - (Number.isFinite(evt.tick) ? evt.tick : tick));
        elapsed = clamp(age / 60, 0, 1);
        life = 1 - elapsed;
      }
      if (life <= 0.02) continue;
      if (isTileOutsideBounds(tileBounds, evt.x, evt.y)) continue;

      const sp = projectTile(state, camera, heights, evt.x, evt.y);
      if (sp.x < -eMargin || sp.x > viewW + eMargin || sp.y < -eMargin || sp.y > viewH + eMargin) {
        continue;
      }

      const riseT = 1 - (1 - elapsed) * (1 - elapsed);
      const riseY = sp.y - 16 * clamp(zoom, 0.75, 1.6) - riseT * 30;
      const fadeIn = clamp(elapsed / 0.12, 0, 1);
      const fadeOut = clamp(life / 0.5, 0, 1);
      const fade = Math.min(fadeIn, fadeOut);
      const info = getFloatingResourceInfo(evt);
      if (info && zoom >= CIV_UNIT_LOD_THRESHOLD) {
        const gKey = evt.x + "," + evt.y;
        let group = resourceGroups.get(gKey);
        if (!group) {
          group = { sp, ex: evt.x, ey: evt.y, buckets: new Map() };
          resourceGroups.set(gKey, group);
        }
        const bKey = info.label;
        let bucket = group.buckets.get(bKey);
        if (!bucket) {
          bucket = { info, count: 0, life, elapsed };
          group.buckets.set(bKey, bucket);
        }
        bucket.count += 1;
        // Use the freshest member's timing so a merged pill never fades out early.
        if (life > bucket.life) {
          bucket.life = life;
          bucket.elapsed = elapsed;
        }
        continue;
      }
      ctx.globalAlpha = fade * fade * (3 - 2 * fade);
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.92)';
      ctx.strokeText(evt.text, sp.x, riseY);
      ctx.fillStyle = floatingEventColor(evt);
      ctx.fillText(evt.text, sp.x, riseY);
    }
    ctx.restore();

    // Resource gain pills: one stacked column per tile, newest closest to the tile.
    if (resourceGroups.size > 0) {
      const shownPillAnchors = [];
      for (const group of resourceGroups.values()) {
        // Neighbouring tiles would stack pills into a wall: skip groups crowding an already shown one.
        if (shownPillAnchors.some((a) => Math.abs(a.x - group.sp.x) < 64 && Math.abs(a.y - group.sp.y) < 34)) continue;
        shownPillAnchors.push({ x: group.sp.x, y: group.sp.y });
        const { pillH } = getFloatingResourcePillMetrics(zoom);
        // Gains on a building tile float above its roof instead of covering it.
        let roofLift = 0;
        for (let bi = 0; bi < buildings.length; bi++) {
          const gb = buildings[bi];
          if (!gb || !Number.isFinite(gb.x) || !Number.isFinite(gb.y) || gb.completed === false) continue;
          const gw = Number.isFinite(gb.w) && gb.w > 0 ? gb.w : 1;
          const gh = Number.isFinite(gb.h) && gb.h > 0 ? gb.h : 1;
          if (group.ex >= gb.x - 0.5 && group.ex < gb.x + gw - 0.5 && group.ey >= gb.y - 0.5 && group.ey < gb.y + gh - 0.5) {
            roofLift = estimateBuildingRoofHeight(gb.typeId || gb.id, Number.isFinite(gb.era) ? gb.era : (factionEraById.get(gb.factionId) ?? 0), 1) * zoom;
            break;
          }
        }
        const ordered = [...group.buckets.values()].sort((a, b) => b.life - a.life).slice(0, 2);
        for (let k = 0; k < ordered.length; k++) {
          const bucket = ordered[k];
          const riseT = 1 - (1 - bucket.elapsed) * (1 - bucket.elapsed);
          const fadeIn = clamp(bucket.elapsed / 0.12, 0, 1);
          const fadeOut = clamp(bucket.life / 0.5, 0, 1);
          const fade = Math.min(fadeIn, fadeOut);
          const label = bucket.info.label + (bucket.count > 1 ? ' ×' + bucket.count : '');
          const baseY =
            group.sp.y - roofLift - 16 * clamp(zoom, 0.75, 1.6) - riseT * 30 - k * (pillH + 4);
          ctx.save();
          ctx.globalAlpha = fade * fade * (3 - 2 * fade);
          const bounds = drawFloatingResourcePill(ctx, group.sp.x, baseY, label, bucket.info.resource, zoom);
          if (bounds) viewport?.resourceLabels?.push(bounds);
          ctx.restore();
        }
      }
    }
  }

  // Last-seen enemy building silhouettes in fog-of-war shroud (safe no-op when FoW off).
  if (state?.settings?.fogOfWar) {
    drawGhostBuildings(ctx, camera, state, viewerFactionId(), { heights, tileBounds });
  }

  // -------------------------------------------------------------------------
  // Pass 6 — Rally Flags & RTS Marquee Selection Box
  // -------------------------------------------------------------------------
  if (!pxOverlay) {
    for (let i = 0; i < selectedBuildingsForRally.length; i++) {
      const { b, sx, sy } = selectedBuildingsForRally[i];
      const rp = projectTile(state, camera, heights, b.rallyX, b.rallyY);
      const factionColor = factionColorById.get(b.factionId) || '#34d399';
      drawRallyFlag(ctx, sx, sy, rp.x, rp.y, factionColor, zoom, tick);
    }
  }

  // Optional range-ring callback hook (renderer cannot import js/ui/ directly per boundaries).
  const onDrawSelectionRanges = overlayState?.onDrawSelectionRanges || viewport?.onDrawSelectionRanges;
  if (
    typeof onDrawSelectionRanges === 'function'
    && overlayState?.showRangeRings !== false
    && viewport?.showRangeRings !== false
  ) {
    const rangeIds = collectSelectedRangeEntityIds(state, overlayState);
    if (rangeIds.length > 0) {
      onDrawSelectionRanges(ctx, camera, state, rangeIds, {
        showRangeRings: true,
        zoom,
      });
    }
  }

  const marquee = overlayState?.rtsMarquee;
  if (
    marquee &&
    Number.isFinite(marquee.x0) &&
    Number.isFinite(marquee.y0) &&
    Number.isFinite(marquee.x1) &&
    Number.isFinite(marquee.y1)
  ) {
    const rx = Math.min(marquee.x0, marquee.x1);
    const ry = Math.min(marquee.y0, marquee.y1);
    const rw = Math.abs(marquee.x1 - marquee.x0);
    const rh = Math.abs(marquee.y1 - marquee.y0);
    if (rw >= 2 || rh >= 2) {
      ctx.save();
      ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
      ctx.fillRect(rx, ry, rw, rh);

      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);

      // Subtle emerald corner accents
      const corner = Math.min(8, rw * 0.25, rh * 0.25);
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      // Top-left
      ctx.moveTo(rx, ry + corner); ctx.lineTo(rx, ry); ctx.lineTo(rx + corner, ry);
      // Top-right
      ctx.moveTo(rx + rw - corner, ry); ctx.lineTo(rx + rw, ry); ctx.lineTo(rx + rw, ry + corner);
      // Bottom-right
      ctx.moveTo(rx + rw, ry + rh - corner); ctx.lineTo(rx + rw, ry + rh); ctx.lineTo(rx + rw - corner, ry + rh);
      // Bottom-left
      ctx.moveTo(rx + corner, ry + rh); ctx.lineTo(rx, ry + rh); ctx.lineTo(rx, ry + rh - corner);
      ctx.stroke();
      ctx.restore();
    }
  }
}

/**
 * Collect selected unit and building IDs for range-ring overlay hooks.
 * Pure helper; returns an empty array when nothing is selected or disabled.
 * @param {any} state
 * @param {any} [overlayState]
 * @returns {Array<number|string>}
 */
export function collectSelectedRangeEntityIds(state, overlayState = null) {
  if (!state || overlayState?.showRangeRings === false) return [];
  const out = [];
  const seen = new Set();
  const push = (id) => {
    if (id != null && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  };
  if (overlayState?.selectedBuildingId != null) push(overlayState.selectedBuildingId);
  if (Array.isArray(overlayState?.selectedBuildingIds)) {
    for (let i = 0; i < overlayState.selectedBuildingIds.length; i++) {
      push(overlayState.selectedBuildingIds[i]);
    }
  }
  if (Array.isArray(overlayState?.selectedUnitIds)) {
    for (let i = 0; i < overlayState.selectedUnitIds.length; i++) {
      push(overlayState.selectedUnitIds[i]);
    }
  }
  if (Array.isArray(state.civSelectedUnitIds)) {
    for (let i = 0; i < state.civSelectedUnitIds.length; i++) {
      push(state.civSelectedUnitIds[i]);
    }
  } else if (Array.isArray(state.civUnits)) {
    for (let i = 0; i < state.civUnits.length; i++) {
      const u = state.civUnits[i];
      if (u && u.selected) push(u.id);
    }
  }
  return out;
}

/**
 * Extract ghost building snapshots for `viewerId` from `state._civLos?.ghostBuildings`.
 * Defensively handles `Map<factionId, Map|Object|Array>` and plain-object fallbacks.
 * @param {any} raw
 * @param {number|string} viewerId
 * @returns {Array<object>}
 */
function readGhostSnapshots(raw, viewerId) {
  if (!raw || typeof raw !== 'object') return [];
  let bucket = null;
  if (raw instanceof Map) {
    bucket = raw.get(viewerId) ?? raw.get(Number(viewerId)) ?? raw.get(String(viewerId)) ?? null;
  } else if (Array.isArray(raw)) {
    return raw.filter((s) => s && typeof s === 'object');
  } else {
    bucket = raw[viewerId] ?? raw[String(viewerId)] ?? null;
  }
  if (!bucket || typeof bucket !== 'object') return [];
  if (bucket instanceof Map) return Array.from(bucket.values()).filter((s) => s && typeof s === 'object');
  if (Array.isArray(bucket)) return bucket.filter((s) => s && typeof s === 'object');
  return Object.values(bucket).filter((s) => s && typeof s === 'object');
}

function projectGhostPoint(state, camera, heights, tx, ty) {
  if (state?.map && Array.isArray(state.map.tiles)) {
    return projectTile(state, camera, heights, tx, ty);
  }
  const wx = (tx - ty) * 32;
  const wy = (tx + ty) * 16;
  if (typeof camera.worldToScreen === 'function') return camera.worldToScreen(wx, wy);
  return { x: wx, y: wy };
}

/**
 * Render translucent desaturated silhouettes for last-seen enemy buildings in FoW shroud.
 * Safe no-op (returns 0) when FoW is off, context/camera missing, or no ghost snapshots exist.
 *
 * @param {CanvasRenderingContext2D | null | undefined} ctx
 * @param {any} cam
 * @param {any} state
 * @param {number|string} [viewerId=1]
 * @param {{ heights?: any, tileBounds?: any, alpha?: number, showLabels?: boolean }} [opts]
 * @returns {number} number of ghost silhouettes rendered
 */
export function drawGhostBuildings(ctx, cam, state, viewerId = 1, opts = null) {
  if (!ctx || !cam || !state?.settings?.fogOfWar) return 0;
  const rawGhosts = state._civLos?.ghostBuildings;
  if (!rawGhosts) return 0;
  const snaps = readGhostSnapshots(rawGhosts, viewerId);
  if (snaps.length === 0) return 0;

  const zoom = Number(cam.zoom) || 1;
  const alpha = Number.isFinite(opts?.alpha) ? clamp(opts.alpha, 0.05, 0.9) : 0.38;
  const heights = opts?.heights || null;
  const tileBounds = opts?.tileBounds || null;
  const showLabels = zoom >= 0.7 && opts?.showLabels !== false;
  let drawn = 0;

  ctx.save();
  ctx.globalAlpha = alpha;
  for (let i = 0; i < snaps.length; i++) {
    const snap = snaps[i];
    const x = Number(snap.x);
    const y = Number(snap.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const w = Number.isFinite(Number(snap.w)) && Number(snap.w) > 0 ? Number(snap.w) : 1;
    const h = Number.isFinite(Number(snap.h)) && Number(snap.h) > 0 ? Number(snap.h) : 1;
    const cx = x + (w - 1) * 0.5;
    const cy = y + (h - 1) * 0.5;
    if (tileBounds && isTileOutsideBounds(tileBounds, cx, cy)) continue;

    const p0 = projectGhostPoint(state, cam, heights, x, y);
    const p1 = projectGhostPoint(state, cam, heights, x + w, y);
    const p2 = projectGhostPoint(state, cam, heights, x + w, y + h);
    const p3 = projectGhostPoint(state, cam, heights, x, y + h);

    // Desaturated footprint diamond
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.closePath();
    ctx.fillStyle = 'rgba(100, 116, 139, 0.55)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.85)';
    ctx.lineWidth = Math.max(1, zoom);
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([4, 3]);
    ctx.stroke();

    // Subtle desaturated upright silhouette box
    const wallH = (snap.completed === false ? 8 : 18) * zoom;
    ctx.beginPath();
    ctx.moveTo(p3.x, p3.y);
    ctx.lineTo(p3.x, p3.y - wallH);
    ctx.lineTo(p0.x, p0.y - wallH);
    ctx.lineTo(p1.x, p1.y - wallH);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.closePath();
    ctx.fillStyle = 'rgba(71, 85, 105, 0.45)';
    ctx.fill();

    if (showLabels && snap.typeId && typeof ctx.fillText === 'function') {
      const mx = (p0.x + p2.x) * 0.5;
      const my = (p0.y + p2.y) * 0.5 - wallH - 3;
      ctx.fillStyle = 'rgba(203, 213, 225, 0.9)';
      ctx.font = Math.max(9, Math.round(10 * zoom)) + 'px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(snap.typeId), mx, my);
    }
    drawn++;
  }
  if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
  ctx.restore();
  return drawn;
}
