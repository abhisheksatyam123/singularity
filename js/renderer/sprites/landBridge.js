/**
 * Renderer for player valley & RCT-style curved/elevated/ramped bridges.
 * Supports straight decks, curved 90-degree bridge decks, sloped ramps,
 * overpass decks (overBits), parapets, and support piers down to terrain/water.
 */
import { HALF_W, HALF_H, HEIGHT_STEP } from '../core/iso.js';

/** Corner heights [hN, hE, hS, hW] for a flat or RCT-ramped bridge deck. */
export function deckCorners(tile) {
  if (tile.bridgeRamp) {
    const { dir, fromH, toH } = tile.bridgeRamp;
    // dir 0=N (S->N), 1=E (W->E), 2=S (N->S), 3=W (E->W)
    if (dir === 0) return [toH, toH, fromH, fromH];
    if (dir === 1) return [fromH, toH, toH, fromH];
    if (dir === 2) return [fromH, fromH, toH, toH];
    return [toH, fromH, fromH, toH];
  }
  const h = tile.bridgeDeck;
  return [h, h, h, h];
}

/** Draw translucent cast-shadow diamond projected onto terrain corners tc. */
export function drawDeckGroundShadow(ctx, sx, baseSy, tc) {
  if (!ctx || !tc) return;
  const gN = [sx,          baseSy - HALF_H - tc[0] * HEIGHT_STEP];
  const gE = [sx + HALF_W, baseSy          - tc[1] * HEIGHT_STEP];
  const gS = [sx,          baseSy + HALF_H - tc[2] * HEIGHT_STEP];
  const gW = [sx - HALF_W, baseSy          - tc[3] * HEIGHT_STEP];

  ctx.fillStyle = 'rgba(12, 18, 28, 0.22)';
  ctx.beginPath();
  ctx.moveTo(gN[0], gN[1]);
  ctx.lineTo(gE[0], gE[1]);
  ctx.lineTo(gS[0], gS[1]);
  ctx.lineTo(gW[0], gW[1]);
  if (typeof ctx.closePath === 'function') ctx.closePath();
  ctx.fill();
}

/**
 * Draw solid sloped masonry/concrete retaining embankment side-walls along visible front
 * edges (SW & SE) of a bridge ramp down to terrain corners tc, with horizontal stone course
 * ticks and a ground-contact AO shadow line.
 */
export function drawRampAbutment(ctx, sx, baseSy, c, tc, isSteel) {
  if (!ctx || !c || !tc) return;
  const ptE = [sx + HALF_W, baseSy          - c[1] * HEIGHT_STEP];
  const ptS = [sx,          baseSy + HALF_H - c[2] * HEIGHT_STEP];
  const ptW = [sx - HALF_W, baseSy          - c[3] * HEIGHT_STEP];

  const gE = [sx + HALF_W, baseSy          - tc[1] * HEIGHT_STEP];
  const gS = [sx,          baseSy + HALF_H - tc[2] * HEIGHT_STEP];
  const gW = [sx - HALF_W, baseSy          - tc[3] * HEIGHT_STEP];

  const hasSW = c[3] > tc[3] + 0.02 || c[2] > tc[2] + 0.02;
  const hasSE = c[2] > tc[2] + 0.02 || c[1] > tc[1] + 0.02;

  const drawWallFace = (topA, topB, botA, botB, fill) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(topA[0], topA[1]);
    ctx.lineTo(topB[0], topB[1]);
    ctx.lineTo(botB[0], botB[1]);
    ctx.lineTo(botA[0], botA[1]);
    if (typeof ctx.closePath === 'function') ctx.closePath();
    ctx.fill();

    // Horizontal stone course ticks interpolated between deck edge and terrain base
    const maxDrop = Math.max(botA[1] - topA[1], botB[1] - topB[1]);
    if (maxDrop >= 3.5) {
      const steps = Math.max(2, Math.floor(maxDrop / 4.0));
      ctx.strokeStyle = 'rgba(30, 41, 59, 0.38)';
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      for (let i = 1; i < steps; i++) {
        const f = i / steps;
        const x0 = topA[0] + (botA[0] - topA[0]) * f;
        const y0 = topA[1] + (botA[1] - topA[1]) * f;
        const x1 = topB[0] + (botB[0] - topB[0]) * f;
        const y1 = topB[1] + (botB[1] - topB[1]) * f;
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
      }
      ctx.stroke();
    }

    // Ground-contact AO shadow line along base
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.36)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(botA[0], botA[1]);
    ctx.lineTo(botB[0], botB[1]);
    ctx.stroke();
  };

  if (hasSW) drawWallFace(ptW, ptS, gW, gS, isSteel ? '#475569' : '#94a3b8');
  if (hasSE) drawWallFace(ptS, ptE, gS, gE, isSteel ? '#334155' : '#64748b');
}

