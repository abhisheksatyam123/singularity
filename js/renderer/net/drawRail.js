/**
 * Continuous rail ribbon (Locomotion/OpenTTD-like): ballast bed, dark sleepers spaced along the arc,
 * two steel rails. Geometry is screen space; sleeper phase uses the edge arc length so sleepers
 * run unbroken across tiles. Layering follows OpenLoco's PaintTrack order (ballast, sleepers, rails);
 * MIT-licensed reference, no OpenLoco graphics used.
 */


/**
 * Draw an isometric 3D rail buffer stop at `(x, y)` facing away from `(tx, ty)` (outward dead-end direction):
 * crushed-ballast end mound, angled steel A-frame struts, red/white hazard-striped crossbeam,
 * and twin circular buffer heads.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} tx outward direction x
 * @param {number} ty outward direction y
 * @param {boolean} [ogfx]
 */
export function drawBufferStop(ctx, x, y, tx, ty, ogfx = false) {
  const ln = Math.hypot(tx, ty) || 1;
  const dx = tx / ln;
  const dy = ty / ln;
  const nx = -dy;
  const ny = dx;
  const halfG = 4.2;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Crushed-ballast end mound
  ctx.fillStyle = ogfx ? '#635b4f' : '#6c6252';
  ctx.beginPath();
  ctx.ellipse(x + dx * 2.2, y + dy * 2.2 + 0.5, 5.2, 2.8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = ogfx ? '#7d7466' : '#8a7f6c';
  ctx.beginPath();
  ctx.ellipse(x + dx * 1.8, y + dy * 1.8, 3.8, 1.9, 0, 0, Math.PI * 2);
  ctx.fill();

  // 2. Angled steel A-frame struts on both rails
  const beamY = y - 5.4;
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (const s of [-1, 1]) {
    const rx = x + nx * s * halfG;
    const ry = y + ny * s * halfG;
    const topX = rx;
    const topY = ry - 5.4;
    // Front strut
    ctx.moveTo(rx - dx * 1.6, ry - dy * 1.6);
    ctx.lineTo(topX, topY);
    // Rear diagonal brace
    ctx.moveTo(rx + dx * 4.2, ry + dy * 4.2);
    ctx.lineTo(topX, topY);
  }
  ctx.stroke();

  // 3. Red/white hazard-striped crossbeam
  const b0x = x - nx * (halfG + 1.4);
  const b0y = beamY - ny * (halfG + 1.4);
  const b1x = x + nx * (halfG + 1.4);
  const b1y = beamY + ny * (halfG + 1.4);
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(b0x, b0y);
  ctx.lineTo(b1x, b1y);
  ctx.stroke();

  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(b0x, b0y);
  ctx.lineTo(b1x, b1y);
  ctx.stroke();

  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  for (const f of [-0.65, 0.0, 0.65]) {
    const sx = x + nx * f * halfG;
    const sy = beamY + ny * f * halfG;
    ctx.moveTo(sx - nx * 0.9, sy - ny * 0.9);
    ctx.lineTo(sx + nx * 0.9, sy + ny * 0.9);
  }
  ctx.stroke();

  // 4. Twin circular buffer heads
  for (const s of [-0.72, 0.72]) {
    const hx = x + nx * s * halfG - dx * 0.6;
    const hy = beamY + ny * s * halfG - dy * 0.6;
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(hx, hy, 1.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.arc(hx, hy, 0.85, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

