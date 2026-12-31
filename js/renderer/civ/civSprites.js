/**
 * Pure-code Canvas2D isometric procedural sprite renderer for civilization
 * units, buildings, resource nodes, and projectiles.
 *
 * Requires no raster image assets. Imports kinematic poses from `./civAnim.js`.
 */

import { drawResourceNodeModel, drawBattleProjectileModel } from '../models/civEnvironmentModels.js';
import { drawSpriteResourceNode } from '../core/staticSprites.js';

/* -------------------------------------------------------------------------- */
/* Color & Geometry Helpers                                                   */
/* -------------------------------------------------------------------------- */

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/* -------------------------------------------------------------------------- */
/* Unit Renderers                                                             */
/* -------------------------------------------------------------------------- */


/* -------------------------------------------------------------------------- */
/* Building Renderers                                                         */
/* -------------------------------------------------------------------------- */

/* -------------------------------------------------------------------------- */
/* Resource Node Renderer                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Draw an isometric resource node (`wood`, `food`, `stone`, `gold`, `iron`, `oil`)
 * that scales visually as `amount / maxAmount` depletes.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sx - Screen X coordinate
 * @param {number} sy - Screen Y coordinate
 * @param {number} zoom - Camera zoom scale
 * @param {object} res - Resource node `{ type, amount, maxAmount }`
 * @param {number} [tick=0] - Global animation tick
 */
export function drawCivResourceNode(ctx, sx, sy, zoom, res, tick = 0) {
  if (!ctx || !res || !(zoom > 0)) return;

  const maxAmt = Number.isFinite(res.maxAmount) && res.maxAmount > 0 ? res.maxAmount : 100;
  const amt = Number.isFinite(res.amount) ? Math.max(0, res.amount) : maxAmt;
  const amountPct = clamp(amt / maxAmt, 0, 1);
  const timeSec = (Number.isFinite(tick) ? tick : 0) / 60;
  const nightAlpha = Number.isFinite(res.nightAlpha) ? clamp(res.nightAlpha, 0, 1) : 0;

  // A4a: SPRITE deposit ('props/<type>_deposit') when a static entry is ready; procedural node otherwise.
  if (drawSpriteResourceNode(ctx, res, sx, sy, zoom)) return;

  drawResourceNodeModel(ctx, res, {
    x: sx,
    y: sy,
    scale: zoom,
    nightAlpha,
    timeSec,
    amountPct,
  });
}

/* -------------------------------------------------------------------------- */
/* Projectile Renderer                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Draw an in-flight projectile between screen points `(sx, sy)` and `(tx, ty)`.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sx - Start screen X
 * @param {number} sy - Start screen Y
 * @param {number} tx - Target screen X
 * @param {number} ty - Target screen Y
 * @param {number} progress - Normalized flight progress in [0, 1]
 * @param {object} [proj] - Projectile descriptor `{ kind, type, color, arcHeight }`
 * @param {number} [zoom=1] - Camera zoom scale
 */
export function drawCivProjectile(ctx, sx, sy, tx, ty, progress, proj = {}, zoom = 1) {
  if (!ctx || !(zoom > 0)) return;
  const p = clamp(Number.isFinite(progress) ? progress : 0, 0, 1);
  const rawKind = (proj?.kind || proj?.type || 'arrow').toString().toLowerCase();

  const dx = (Number.isFinite(tx) ? tx : 0) - (Number.isFinite(sx) ? sx : 0);
  const dy = (Number.isFinite(ty) ? ty : 0) - (Number.isFinite(sy) ? sy : 0);
  const dist = Math.hypot(dx, dy);

  const isFlat = (
    rawKind === 'laser' || rawKind === 'beam' || rawKind === 'plasma' || rawKind === 'rail_beam' ||
    rawKind === 'bullet' || rawKind === 'musket' || rawKind === 'tracer' || rawKind === 'tank_shell' ||
    rawKind === 'sniper_trace' || rawKind === 'sniper' || rawKind === 'rocket' || rawKind === 'missile' ||
    rawKind === 'flame_jet' || rawKind === 'flame'
  );

  let x;
  let y;
  let angle;

  if (isFlat) {
    x = (Number.isFinite(sx) ? sx : 0) + dx * p;
    y = (Number.isFinite(sy) ? sy : 0) + dy * p;
    angle = Math.atan2(dy, dx);
  } else {
    const isHeavyArc = rawKind === 'cannonball' || rawKind === 'shell' || rawKind === 'artillery' || rawKind === 'boulder' || rawKind === 'rock' || rawKind === 'trebuchet';
    const defaultArc = isHeavyArc
      ? Math.min(70 * zoom, dist * 0.34 + 14 * zoom)
      : Math.min(42 * zoom, dist * 0.22 + 8 * zoom);
    const arcH = Number.isFinite(proj?.arcHeight) ? proj.arcHeight * zoom : defaultArc;
    const arcY = -4 * arcH * p * (1 - p);
    x = (Number.isFinite(sx) ? sx : 0) + dx * p;
    y = (Number.isFinite(sy) ? sy : 0) + dy * p + arcY;
    const dArcDy = -4 * arcH * (1 - 2 * p);
    angle = Math.atan2(dy + dArcDy, dx);
  }

  const timeSec = Number.isFinite(proj?.timeSec) ? proj.timeSec : p * 2.0;
  const nightAlpha = Number.isFinite(proj?.nightAlpha) ? clamp(proj.nightAlpha, 0, 1) : 0;

  drawBattleProjectileModel(ctx, proj || { kind: rawKind }, {
    x,
    y,
    angle,
    scale: zoom,
    nightAlpha,
    timeSec,
  });
}
