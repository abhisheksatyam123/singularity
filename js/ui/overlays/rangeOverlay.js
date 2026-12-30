/**
 * Client-only Range Rings Overlay helper (inspired by 0 A.D. RangeOverlayManager.js).
 *
 * Non-serialized, zero simulation writes, DOM-optional:
 *  - `collectRangeRings(state, selection, toggles)` works in headless tests.
 *  - `drawRangeRings(ctx, camera, state, selection, toggles)` renders crisp
 *    isometric ellipses onto any Canvas2D overlay layer.
 */

import { CIV_BUILDING_BY_ID, CIV_UNIT_BY_ID } from '../../config/civ/civUnits.js';

export const RANGE_OVERLAY_DEFAULTS = Object.freeze({
  attack: true,
  sight: false,
  aura: true,
  dropoff: true,
});

const RING_STYLE = Object.freeze({
  attack:  { color: 'rgba(239, 68, 68, 0.72)',  fill: 'rgba(239, 68, 68, 0.06)',  dashed: false },
  sight:   { color: 'rgba(148, 163, 184, 0.55)', fill: 'rgba(148, 163, 184, 0.04)', dashed: true  },
  aura:    { color: 'rgba(56, 189, 248, 0.72)', fill: 'rgba(56, 189, 248, 0.07)', dashed: true  },
  dropoff: { color: 'rgba(250, 204, 21, 0.68)', fill: 'rgba(250, 204, 21, 0.05)', dashed: true  },
});

const togglesState = { ...RANGE_OVERLAY_DEFAULTS };

export function getRangeOverlayToggles() {
  return { ...togglesState };
}

export function setRangeOverlayToggles(patch) {
  if (!patch || typeof patch !== 'object') return getRangeOverlayToggles();
  for (const k of Object.keys(RANGE_OVERLAY_DEFAULTS)) {
    if (k in patch) togglesState[k] = Boolean(patch[k]);
  }
  return getRangeOverlayToggles();
}

function pushEntityRings(out, entity, def, toggles) {
  if (!entity || !def) return;
  const w = Number(entity.w ?? def.footprint?.w) || 0;
  const h = Number(entity.h ?? def.footprint?.h) || 0;
  const cx = (Number(entity.x) || 0) + w * 0.5;
  const cy = (Number(entity.y) || 0) + h * 0.5;

  if (toggles.attack) {
    const atkRange = Number(entity.attackRange ?? entity.range ?? def.attackRange ?? def.range) || 0;
    if (atkRange > 0.75) {
      out.push({ x: cx, y: cy, radius: atkRange, kind: 'attack', ...RING_STYLE.attack });
    }
  }
  if (toggles.sight) {
    const sight = Number(entity.visionRadius ?? entity.sight ?? def.visionRadius ?? def.sight ?? def.vision) || 0;
    if (sight > 0) {
      out.push({ x: cx, y: cy, radius: sight, kind: 'sight', ...RING_STYLE.sight });
    }
  }
  if (toggles.aura) {
    const auraR = Number(entity.auraRadius ?? def.auraRadius ?? def.healRadius ?? (entity.typeId === 'iron_smith' ? 6 : 0)) || 0;
    if (auraR > 0) {
      out.push({ x: cx, y: cy, radius: auraR, kind: 'aura', ...RING_STYLE.aura });
    }
  }
  if (toggles.dropoff && Array.isArray(def.dropoffResources) && def.dropoffResources.length > 0) {
    const dr = Number(entity.territoryRadius ?? def.territoryRadius) || 0;
    if (dr > 0) {
      out.push({ x: cx, y: cy, radius: dr, kind: 'dropoff', ...RING_STYLE.dropoff });
    }
  }
}

/**
 * Collect range ring descriptors for the currently selected building and/or units.
 * Pure & safe to call in Node/Bun tests without a DOM.
 *
 * @param {object} state
 * @param {{ selectedBuildingId?: number|string|null, selectedUnitIds?: Array<number|string> }} selection
 * @param {Partial<typeof RANGE_OVERLAY_DEFAULTS>} [toggles]
 * @returns {Array<{ x: number, y: number, radius: number, kind: string, color: string, fill: string, dashed: boolean }>}
 */
export function collectRangeRings(state, selection, toggles = togglesState) {
  const out = [];
  if (!state || !selection) return out;
  const opts = toggles === togglesState ? togglesState : { ...RANGE_OVERLAY_DEFAULTS, ...toggles };

  if (selection.selectedBuildingId != null && Array.isArray(state.civBuildings)) {
    const blds = state.civBuildings;
    for (let i = 0; i < blds.length; i++) {
      const b = blds[i];
      if (b && b.id === selection.selectedBuildingId && (b.hp === undefined || b.hp > 0)) {
        pushEntityRings(out, b, CIV_BUILDING_BY_ID[b.typeId], opts);
        break;
      }
    }
  }

  const selUnits = selection.selectedUnitIds;
  if (Array.isArray(selUnits) && selUnits.length > 0 && Array.isArray(state.civUnits)) {
    const wanted = new Set(selUnits);
    const units = state.civUnits;
    const MAX_UNIT_RINGS = 16; // keep screen readable & cheap for large selections
    let drawn = 0;
    for (let i = 0; i < units.length && drawn < MAX_UNIT_RINGS; i++) {
      const u = units[i];
      if (!u || !wanted.has(u.id) || u.action === 'dead' || (u.hp !== undefined && u.hp <= 0)) continue;
      pushEntityRings(out, u, CIV_UNIT_BY_ID[u.typeId], opts);
      drawn++;
    }
  }

  return out;
}

/**
 * Draw isometric ground-plane ellipses for all active range rings.
 * Compatible with any Singularity Camera exposing `worldToScreen(wx, wy)` (or `tileToScreen`).
 */
export function drawRangeRings(ctx, camera, state, selection, toggles = togglesState) {
  if (!ctx || !camera) return 0;
  const rings = collectRangeRings(state, selection, toggles);
  if (rings.length === 0) return 0;
  const zoom = Number(camera.zoom) || 1;
  ctx.save();
  for (let i = 0; i < rings.length; i++) {
    const r = rings[i];
    const wx = (r.x - r.y) * 32;
    const wy = (r.x + r.y) * 16;
    const sx = typeof camera.worldToScreen === 'function'
      ? camera.worldToScreen(wx, wy)
      : { x: wx, y: wy };
    const rx = r.radius * 32 * zoom;
    const ry = r.radius * 16 * zoom;
    ctx.beginPath();
    ctx.ellipse(sx.x, sx.y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = r.fill;
    ctx.fill();
    ctx.strokeStyle = r.color;
    ctx.lineWidth = 1.5;
    ctx.setLineDash(r.dashed ? [6, 4] : []);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.restore();
  return rings.length;
}

/**
 * Safely collect and draw range rings for a mixed list/Set of selected entity IDs
 * (or a pre-split `{ selectedBuildingId, selectedUnitIds }` selection object).
 * Returns the total number of rings drawn; never throws on missing ctx/state/empty selection.
 *
 * @param {CanvasRenderingContext2D | null | undefined} ctx
 * @param {any} cam
 * @param {object | null | undefined} state
 * @param {Array<number|string> | Set<number|string> | { selectedBuildingId?: number|string|null, selectedUnitIds?: Array<number|string> } | null | undefined} selectedIds
 * @param {Partial<typeof RANGE_OVERLAY_DEFAULTS>} [opts]
 * @returns {number}
 */
export function drawSelectionRangeRings(ctx, cam, state, selectedIds, opts) {
  if (!ctx || !cam || !state || !selectedIds) return 0;
  const toggles = opts && typeof opts === 'object' ? opts : togglesState;

  // Accept pre-split selection object directly.
  if (!Array.isArray(selectedIds) && !(selectedIds instanceof Set) && typeof selectedIds === 'object') {
    return drawRangeRings(ctx, cam, state, selectedIds, toggles);
  }

  const wanted = selectedIds instanceof Set ? selectedIds : new Set(selectedIds);
  if (wanted.size === 0) return 0;

  const unitIds = [];
  if (Array.isArray(state.civUnits)) {
    for (let i = 0; i < state.civUnits.length; i++) {
      const u = state.civUnits[i];
      if (u && wanted.has(u.id)) unitIds.push(u.id);
    }
  }

  const buildingIds = [];
  if (Array.isArray(state.civBuildings)) {
    for (let i = 0; i < state.civBuildings.length; i++) {
      const b = state.civBuildings[i];
      if (b && wanted.has(b.id)) buildingIds.push(b.id);
    }
  }

  if (unitIds.length === 0 && buildingIds.length === 0) return 0;

  let drawn = 0;
  if (buildingIds.length === 0) {
    return drawRangeRings(ctx, cam, state, { selectedUnitIds: unitIds }, toggles);
  }
  drawn += drawRangeRings(ctx, cam, state, {
    selectedBuildingId: buildingIds[0],
    selectedUnitIds: unitIds,
  }, toggles);
  for (let i = 1; i < buildingIds.length; i++) {
    drawn += drawRangeRings(ctx, cam, state, { selectedBuildingId: buildingIds[i] }, toggles);
  }
  return drawn;
}
