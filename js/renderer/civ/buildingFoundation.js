/**
 * The first look of a building site: cleared ground, stakes, first material and the lowest courses of the building's
 * own picture. Painted into the model canvas of pixelBuildingStates.js (model units, origin = ground centre).
 */
import { drawPaintedBuilding } from '../core/paintedSprites.js';

const TILE_HALF_W = 32;

function poly(c, points, fill) {
  c.beginPath();
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  if (fill) { c.fillStyle = fill; c.fill(); }
}

/** Material waiting on the site: timber early, dressed stone later, bricks and steel from the gunpowder age. */
function pile(c, x, y, era) {
  const rect = (dx, dy, w, h, fill) => { c.fillStyle = '#2b1d16'; c.fillRect(x + dx - 1, y + dy - 1, w + 2, h + 2); c.fillStyle = fill; c.fillRect(x + dx, y + dy, w, h); };
  if (era <= 1) for (const [dx, dy] of [[-7, 0], [-1, -4], [3, 1]]) rect(dx, dy, 11, 3, '#a67343');
  else if (era <= 3) for (const [dx, dy] of [[-8, 0], [0, 0], [-4, -6]]) rect(dx, dy, 7, 5, '#9a8b7e');
  else { for (const [dx, dy] of [[-8, 0], [0, 0], [-4, -5]]) rect(dx, dy, 7, 4, '#b03f2e'); rect(-9, 6, 18, 2, '#75645a'); }
}

/**
 * @param {CanvasRenderingContext2D} c
 * @param {{entry: object, fw: number, fh: number, era: number, teamColor: string, step: number, x: number, y: number,
 *   scale: number, visualScale: number}} o step 0 = just staked out, 1 = first courses laid
 */
export function drawFoundation(c, { entry, fw, fh, era, teamColor, step, x, y, scale, visualScale }) {
  const rx = Math.max(1, (fw + fh) / 2) * TILE_HALF_W / visualScale * 0.9, ry = rx / 2;
  const stub = step ? 13 : 5;
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  const paved = era >= 4;
  poly(c, [[-rx, 0], [0, -ry], [rx, 0], [0, ry]], paved ? '#75645a' : '#80532f');
  poly(c, [[-rx * 0.82, 0], [0, -ry * 0.82], [rx * 0.82, 0], [0, ry * 0.82]], paved ? '#9a8b7e' : '#a67343');
  for (let i = 0; i < 26; i++) { // clods and pebbles, the same every time
    const a = (i * 37 % 100) / 100 - 0.5, b = (i * 61 % 100) / 100 - 0.5;
    c.fillStyle = i % 3 ? '#5c3820' : '#c2b5a5';
    c.fillRect((a - b) * rx * 0.85, (a + b) * ry * 0.85, 2, 1.5);
  }
  c.save();
  poly(c, [[-rx, -stub], [0, -ry - stub], [rx, -stub], [rx, 0], [0, ry], [-rx, 0]]);
  c.clip();
  drawPaintedBuilding(c, entry, { x: 0, y: 0, scale: 1 });
  c.restore();
  const corners = [[0, -ry], [-rx, 0], [rx, 0], [0, ry]];
  c.strokeStyle = '#e2c08a';
  c.lineWidth = 1;
  poly(c, [corners[0], corners[2], corners[3], corners[1]].map(([cx, cy]) => [cx, cy - 6]));
  c.stroke();
  corners.forEach(([cx, cy], i) => {
    c.fillStyle = '#2b1d16'; c.fillRect(cx - 2, cy - 10, 4, 11);
    c.fillStyle = '#c89a62'; c.fillRect(cx - 1, cy - 9, 2, 9);
    if (i === 1) { c.fillStyle = teamColor; c.fillRect(cx + 1, cy - 10, 7, 4); }
  });
  pile(c, rx * 0.5, ry * 0.55, era);
  c.restore();
}
