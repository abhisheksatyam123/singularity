// Era 3-7 ships built directly from the approved Bronze galley hull curve
// (pixelBronzeVehicles.js plank banding, raised stern/prow, striped team sail, oars).
// Alive: sails, masts, flags, oars and ram are drawn on the hull. Death: the whole
// ship is a rigid body that burns, lists and sinks at the water line — the hull never
// squashes, masts fall with the hull and stay visible, oars stay attached to the hull.
//
// Units: fire_ship (Era 3), frigate (Era 4), cannon_galleon (Era 4),
//        galley (Eras 4-7), transport_ship (Eras 4-7).
import { seatOnRow } from './pixelMountedCore.js';
import { makeGrid, DEATH_T } from './pixelMountedPilot.js';

export const SHIP_GROUND_ROW = 120;
const SHIP_W = 200, SHIP_H = 132, SHIP_CX = 100;
const HULL_BAND = 'hsyTuTthbbrmrrmhh';


// Curved billowing square sail with vertical team stripe (matching approved Bronze galley).
function drawSail(pic, cx, topY, w, h, billow, wave, { striped = true, teamC = 'T' } = {}) {
  const { put, line } = pic;
  line(cx - Math.floor(w / 2) - 2, topY - 1, cx + Math.floor(w / 2) + 2, topY - 1, 'h', 2);
  line(cx - Math.floor(w / 2) - 2, topY - 2, cx + Math.floor(w / 2) + 2, topY - 2, 's', 1);
  for (let j = 0; j <= h; j++) {
    const t = j / h;
    const shift = Math.round((billow + wave * 0.4) * Math.sin(t * Math.PI));
    const hw = Math.floor(w / 2);
    for (let i = -hw; i <= hw; i++) {
      const edge = i <= -hw + 1 || i >= hw - 1 || j === h;
      const stripe = striped && Math.abs(i) < Math.max(3, Math.floor(w * 0.16));
      let col = stripe ? (t < 0.68 ? teamC : 't') : (i % 10 === 0 || t > 0.82 ? 'H' : 'w');
      if (edge) col = 's';
      const curveY = Math.round((i * i) / Math.max(40, w * 4));
      put(cx + i - shift, topY + j - curveY, col);
    }
  }
}

// Mast + waving top team pennant.
function drawMastFlag(pic, mx, botY, topY, wave, teamC = 'T') {
  const { line, poly } = pic;
  line(mx, botY, mx, topY, 'm', 3);
  line(mx - 1, botY, mx - 1, topY, 's', 1);
  poly([
    [mx + 1, topY + 1], [mx + 15, topY + 2 + wave],
    [mx + 11, topY + 5 + wave], [mx + 15, topY + 7 + wave], [mx + 1, topY + 7],
  ], (x, y) => (y === topY + 1 ? 'u' : teamC), 't');
}

// Animated foaming water line exactly on groundY.
function drawWaterLine(pic, cx, groundY, halfW, f, active, sink) {
  const { line, put } = pic;
  const shift = (f * 3) % 8;
  for (let x = cx - halfW; x <= cx + halfW; x += 2) {
    const wave = ((x + shift) % 8) < 4 ? 0 : -1;
    put(x, groundY + wave, (x + f) % 6 === 0 ? 'V' : 'u');
  }
  // Guarantee at least two foam pixels ON groundY so seating never drifts.
  put(cx - 2, groundY, 'V'); put(cx + 2, groundY, 'V'); put(cx, groundY, 'u');
  if (active || sink > 0.1) {
    line(cx - halfW + 4, groundY - 1, cx - halfW + 14, groundY - 1, 'w', 1);
    line(cx + halfW - 14, groundY - 1, cx + halfW - 4, groundY - 1, 'w', 1);
    if (sink > 0.25) {
      // Churning water row joined to the foam line (no loose specks)
      for (let x = cx - halfW + 4; x <= cx + halfW - 4; x += 4) {
        put(x, groundY - 1, 'V'); put(x + 1, groundY - 1, 'w');
      }
      // Connected splash crowns rising from the water line at both hull sides
      const r = Math.min(9, Math.round(sink * 9));
      for (let s = -1; s <= 1; s += 2) {
        const bx = cx + s * (halfW - 3);
        for (let j = 0; j < r; j++) {
          const ox = Math.round(j * 0.45) * s;
          put(bx + ox, groundY - j, j % 2 ? 'V' : 'w');
          put(bx + ox + s, groundY - j, 'V');
        }
      }
    }
  }
}

// Draw the ship hull, masts, sails, oars, ram and deck cargo as ONE rigid body.
// Returns metrics used to place attack FX and death fire.
function drawShipBody(pic, typeId, view, wave, f, walk, layer = 'all') {
  const isFire = typeId === 'fire_ship';
  const isFrig = typeId === 'frigate';
  const isGall = typeId === 'cannon_galleon';
  const isTrans = typeId === 'transport_ship';
  const isGalley = typeId === 'galley';

  const cx = SHIP_CX, groundY = SHIP_GROUND_ROW;
  const { line, disc, poly, put, addFx } = pic;
  const hullW = isGall ? 40 : isFrig ? 42 : 36;
  const viewScale = view === 0 || view === 4 ? 0.42 : (view === 1 || view === 3 ? 0.85 : 1.0);
  const halfLen = Math.round(hullW * viewScale);
  const deckY = groundY - (isGall ? 20 : isFrig ? 16 : 13) + wave;
  const withMast = layer !== 'hull';
  const withHull = layer !== 'mast';

  if (view === 0 || view === 4) {
    const front = view === 4;
    const w = isGall ? 15 : isFrig ? 14 : 12;
    const topY = deckY - (isGall ? 10 : isFrig ? 7 : 4);
    const waterY = groundY; // hull reaches down into the water strip
    const mastTop = Math.max(8, deckY - (isGall ? 58 : isFrig ? 52 : 44));
    if (withMast) {
      drawMastFlag(pic, cx, deckY, mastTop, wave);
      if (isGall || isFrig) {
        drawSail(pic, cx, mastTop + 6, w * 2 + 10, 16, front ? 3 : 2, wave);
        drawSail(pic, cx, mastTop + 25, w * 2 + 14, 15, front ? 4 : 3, wave);
      } else {
        drawSail(pic, cx, mastTop + 10, w * 2 + 8, 22, front ? 3 : 2, wave);
      }
    }
    if (withHull) {
    poly([[cx - w, topY], [cx + w, topY], [cx + w - 2, waterY], [cx - w + 2, waterY]], (x, y) => {
      const idx = Math.max(0, Math.min(HULL_BAND.length - 1, y - topY));
      if (isFire && front && Math.abs(x - cx) <= 4 && y >= topY + 2 && y <= topY + 8) return 'Y';
      if (Math.abs(x - cx) <= 5 && y >= topY + 2 && y <= topY + 6) return 'T';
      return HULL_BAND[idx] || 'm';
    }, 'h');
    if (isTrans) disc(cx, topY - 2, 7, 4, 'r', 's', 'm');
    if (isFrig) {
      poly([[cx - 3, topY - 14], [cx + 3, topY - 14], [cx + 3, topY], [cx - 3, topY]], 'Q', 'I');
      disc(cx, topY - 17, 4, 3, 'H', 'V', 'G');
    }
    }
    // Oar tips poking out both sides, attached at hull gunwale
    if (withHull && (isFire || isGalley || isTrans)) {
      for (const s of [-1, 1]) {
        const oy = walk ? wave : 0;
        line(cx + s * w, waterY - 5, cx + s * (w + 8), Math.min(groundY - 2, waterY + 2 + oy), 'l', 2);
        line(cx + s * w, waterY - 6, cx + s * (w + 8), Math.min(groundY - 2, waterY + 1 + oy), 'm', 1);
      }
    }
    return { halfLen, deckY, topY, waterY, mastTop, w, front, prowX: cx - w, mastX: cx };
  }

  // Profile / 3/4 views (W, SW, NW): prow aims LEFT (-x)
  const mastMain = cx - Math.round(4 * viewScale);
  const mastTop = Math.max(6, deckY - (isGall ? 58 : isFrig ? 52 : 44));
  if (withMast) {
  if (isGall) {
    drawMastFlag(pic, mastMain - Math.round(20 * viewScale), deckY, mastTop + 12, wave);
    drawMastFlag(pic, mastMain, deckY, mastTop, wave);
    drawMastFlag(pic, mastMain + Math.round(22 * viewScale), deckY - 6, mastTop + 16, wave);
    drawSail(pic, mastMain - Math.round(20 * viewScale), mastTop + 18, Math.round(24 * viewScale), 16, 4, wave);
    drawSail(pic, mastMain, mastTop + 6, Math.round(34 * viewScale), 16, 4, wave);
    drawSail(pic, mastMain, mastTop + 25, Math.round(38 * viewScale), 16, 5, wave);
    drawSail(pic, mastMain + Math.round(22 * viewScale), mastTop + 22, Math.round(20 * viewScale), 14, 3, wave);
  } else if (isFrig) {
    drawMastFlag(pic, mastMain - Math.round(14 * viewScale), deckY, mastTop + 6, wave);
    drawMastFlag(pic, mastMain + Math.round(14 * viewScale), deckY, mastTop + 2, wave);
    drawSail(pic, mastMain - Math.round(14 * viewScale), mastTop + 12, Math.round(28 * viewScale), 16, 4, wave);
    drawSail(pic, mastMain + Math.round(14 * viewScale), mastTop + 8, Math.round(30 * viewScale), 18, 4, wave);
    const fx0 = mastMain, fy0 = deckY - 10;
    poly([[fx0 - 4, fy0 - 15], [fx0 + 4, fy0 - 15], [fx0 + 4, deckY + 2], [fx0 - 4, deckY + 2]], (x, y) => (y === fy0 - 12 ? 'y' : x < fx0 ? 'i' : 'Q'), 'I');
    const smX = fx0 + 4 + (f % 4) * 3, smY = fy0 - 19 - (f % 3) * 2;
    addFx((fx) => {
      for (let j = -3; j <= 3; j++) for (let i = -4; i <= 4; i++) {
        if (i * i + j * j <= 10) fx.put(smX + i, smY + j, j < 0 ? 'V' : 'H');
      }
    });
  } else {
    drawMastFlag(pic, mastMain, deckY, mastTop, wave);
    drawSail(pic, mastMain, mastTop + 10, Math.round(42 * viewScale), 22, 4, wave, { striped: true });
  }
  }

  const waterY = Math.min(groundY - 2, deckY + (isGall ? 17 : isFrig ? 15 : 13));
  const prowX = cx - halfLen;
  if (withHull) {
  for (let x = cx - halfLen; x <= cx + halfLen; x++) {
    const side = Math.abs(x - cx) / Math.max(1, halfLen);
    const sheer = Math.round((isGall ? 16 : 12) * Math.pow(side, 4));
    const top = deckY - sheer;
    const base = Math.min(groundY - 2, waterY - Math.round(14 * Math.pow(side, 5)));
    for (let y = top; y <= base; y++) {
      const idx = y - top;
      let col = HULL_BAND[idx] || 'h';
      if (isFire && x < cx - halfLen + 10 && idx >= 2 && idx <= 5) col = 'I';
      if (isFrig && idx >= 3 && idx <= 5 && x % 8 === 0) col = 'Q';
      if (isGall && (idx === 4 || idx === 8) && (x - cx) % 7 === 0) col = 'y';
      put(x, y, col);
    }
  }

  if (isGall || isFrig) {
    line(prowX, deckY - 9, prowX - 18, deckY - 19, 'm', 2);
    line(prowX, deckY - 10, prowX - 18, deckY - 20, 's', 1);
  } else if (isGalley) {
    line(prowX, deckY + 6, prowX - 9, deckY + 6, 'y', 3);
    line(prowX - 1, deckY + 5, prowX - 10, deckY + 5, 'N', 1);
  } else if (isFire) {
    poly([[prowX - 1, deckY - 6], [prowX - 11, deckY - 10], [prowX - 12, deckY - 5], [prowX - 1, deckY - 1]], 'Y', 'z');
    disc(prowX - 12, deckY - 8, 3.2, 2.8, 'y', 'U', 'z');
    disc(prowX + 7, deckY - 5, 3.2, 2.6, 'S', 'i', 'Q');
    addFx((fx) => {
      fx.put(prowX + 7, deckY - 8, f % 2 ? 'U' : 'O');
      fx.put(prowX + 7, deckY - 9, 'f');
      fx.put(prowX + 6, deckY - 8, 'y');
    });
  }

  if (isGall) {
    poly([
      [cx + halfLen - 16, deckY - 22], [cx + halfLen + 2, deckY - 22],
      [cx + halfLen, deckY + 1], [cx + halfLen - 17, deckY + 1],
    ], (x, y) => (y === deckY - 16 || y === deckY - 10 ? 'y' : Math.abs(x - (cx + halfLen - 7)) < 4 ? 'T' : 'r'), 'h');
    disc(cx + halfLen + 2, deckY - 24, 2.5, 2.5, 'U', 'V', 'Y');
  } else if (isFire) {
    poly([
      [cx + halfLen - 11, deckY - 12], [cx + halfLen, deckY - 12],
      [cx + halfLen - 1, deckY], [cx + halfLen - 12, deckY],
    ], 'r', 'I');
  } else if (isTrans) {
    for (const dx of [-16, -2, 12]) {
      const bx = cx + Math.round(dx * viewScale);
      disc(bx, deckY - 4, 7.5, 4.8, 'r', 's', 'm');
      line(bx, deckY - 8, bx, deckY, 'k', 2);
    }
  }

  // Animated oars attached to the hull gunwale (fire_ship, galley, transport_ship)
  if (isFire || isGalley || isTrans) {
    // Approved Bronze galley oars: oarlock, 3 px shaft, sweep and foam at the blade
    const nOars = isTrans ? 4 : 6;
    const stepX = isTrans ? 11 : 8;
    const startX = cx - Math.floor(((nOars - 1) * stepX) / 2);
    for (let i = 0; i < nOars; i++) {
      const ox = startX + i * stepX;
      const sweep = walk ? Math.round(9 * Math.sin((f * Math.PI) / 4)) : 0;
      const dip = walk ? Math.round(3 * Math.cos((f * Math.PI) / 4)) : 0;
      const ex = ox + 6 + sweep;
      const ey = Math.min(groundY - 2, waterY + 3 - dip);
      disc(ox, deckY + 5, 2.0, 2.0, 'h', 'r', 'm');
      line(ox, deckY + 5, ex, ey, 'm', 3);
      line(ox, deckY + 5, ex, ey, 'l', 1);
      if (walk && f >= 3 && f <= 5) line(ex - 2, ey + 1, ex + 3, ey + 1, 'w', 1);
    }
  }
  }

  return { halfLen, deckY, waterY, mastTop, prowX, viewScale, mastX: mastMain };
}

// Attack FX layer, drawn after recoil shift. Contact frame = 3.
function drawShipAttackFx(put, line, disc, typeId, view, f, m) {
  const cx = SHIP_CX, groundY = SHIP_GROUND_ROW;
  const isFire = typeId === 'fire_ship';
  const isFrig = typeId === 'frigate';
  const isGall = typeId === 'cannon_galleon';
  const isGalley = typeId === 'galley';
  if (view === 2 || view === 1 || view === 3) {
    const { deckY, prowX, viewScale } = m;
    if (isFire) {
      const len = [6, 15, 22, 34, 24, 10][f];
      line(prowX - 14, deckY - 8, prowX - 14 - len, deckY - 7, 'f');
      line(prowX - 14, deckY - 7, prowX - 14 - len, deckY - 6, 'F');
      line(prowX - 14, deckY - 9, prowX - 14 - Math.round(len * 0.8), deckY - 8, 'O');
      line(prowX - 14, deckY - 8, prowX - 14 - Math.round(len * 0.55), deckY - 8, 'U');
      if (f === 3) {
        put(prowX - 14 - len, deckY - 8, 'V');
        put(prowX - 13 - len, deckY - 9, 'O');
      }
    } else if (isFrig || isGall) {
      const ports = isGall ? [-16, -4, 8, 20] : [-12, 0, 12];
      for (const pOff of ports) {
        const px = cx + Math.round(pOff * viewScale);
        const py = deckY + 5;
        if (f === 3) {
          for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) {
            const d = i * i + j * j;
            if (d <= 14) put(px + i, py + j, d < 5 ? 'V' : d < 10 ? 'U' : 'O');
          }
          // spikes outward from port
          line(px - 6, py, px - 11, py - 1, 'U');
          line(px - 6, py + 1, px - 10, py + 2, 'O');
        } else if (f === 4 || f === 5) {
          const r = f === 4 ? 6 : 4;
          for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
            if (i * i + j * j <= r * r) put(px + i, py - 3 - (f - 4) * 5 + j, j < 0 ? 'V' : 'n');
          }
        }
      }
    } else if (isGalley) {
      if (f === 3) {
        line(prowX - 10, deckY + 2, prowX - 28, deckY + 2, 'U');
        put(prowX - 29, deckY + 2, 'V');
        line(prowX - 12, deckY + 1, prowX - 18, deckY, 'O');
      } else if (f === 4 || f === 5) {
        const r = 3;
        for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
          if (i * i + j * j <= r * r) put(prowX - 16 + i, deckY - 1 - (f - 4) * 4 + j, j < 0 ? 'V' : 'n');
        }
      }
    }
  } else {
    // Front (S) and rear (N): symmetric, readable flashes at 1x with smoke and recoil.
    const { topY, waterY, w, mastTop } = m;
    const midY = Math.round((topY + waterY) / 2) - 2;
    if (isFire) {
      if (view === 4) {
        // Front: Greek-fire siphon flash right at the bow
        if (f === 3) {
          for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) {
            const d = i * i + j * j;
            if (d <= 22) put(cx + i, midY + j, d < 7 ? 'V' : d < 14 ? 'U' : 'O');
          }
          line(cx - 8, midY, cx - 17, midY, 'f');
          line(cx + 8, midY, cx + 17, midY, 'f');
          line(cx - 8, midY - 1, cx - 15, midY - 2, 'O');
          line(cx + 8, midY - 1, cx + 15, midY - 2, 'O');
        } else if (f === 4 || f === 5) {
          const r = f === 4 ? 6 : 4;
          for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
            if (i * i + j * j <= r * r) put(cx + i, midY - 6 - (f - 4) * 5 + j, j < 0 ? 'V' : 'n');
          }
        }
      } else {
        // Rear: flame plume climbs above the sail so the attack reads from behind
        const len = [4, 10, 15, 24, 16, 7][f];
        for (let j = 0; j < len; j++) {
          put(cx + Math.round(Math.sin(j * 0.5) * 2), mastTop - 3 - j, j < 3 ? 'V' : j < 8 ? 'U' : j < 15 ? 'O' : 'f');
          put(cx + 1 + Math.round(Math.sin(j * 0.5) * 2), mastTop - 2 - j, j < 6 ? 'U' : 'O');
          put(cx - 1 + Math.round(Math.sin(j * 0.5) * 2), mastTop - 2 - j, 'f');
        }
        if (f === 4 || f === 5) {
          const r = f === 4 ? 5 : 3;
          for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
            if (i * i + j * j <= r * r) put(cx - 10 + i, mastTop + j - 2, j < 0 ? 'V' : 'n');
          }
        }
      }
    } else if (isFrig || isGall) {
      for (const s of [-1, 1]) {
        const px = cx + s * (w + 4);
        const py = midY;
        if (f === 3) {
          for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) {
            const d = i * i + j * j;
            if (d <= 22) put(px + i, py + j, d < 7 ? 'V' : d < 14 ? 'U' : 'O');
          }
          line(px, py, px + s * 11, py - 2, 'U');
          line(px, py + 1, px + s * 10, py + 3, 'O');
        } else if (f === 4 || f === 5) {
          const r = f === 4 ? 6 : 4;
          for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
            if (i * i + j * j <= r * r) put(px + s * 2 + i, py - 4 - (f - 4) * 5 + j, j < 0 ? 'V' : 'n');
          }
        }
      }
    } else if (isGalley) {
      if (view === 4) {
        // Front: swivel bolt fires at the viewer from the bow
        if (f === 3) {
          for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) {
            const d = i * i + j * j;
            if (d <= 22) put(cx + i, midY + j, d < 7 ? 'V' : d < 14 ? 'U' : 'O');
          }
          line(cx - 2, midY + 6, cx - 2, groundY - 4, 'U');
          line(cx + 2, midY + 6, cx + 2, groundY - 4, 'U');
          line(cx, midY + 6, cx, groundY - 3, 'V');
        } else if (f === 4 || f === 5) {
          const r = f === 4 ? 5 : 3;
          for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
            if (i * i + j * j <= r * r) put(cx + i, midY - 6 - (f - 4) * 5 + j, j < 0 ? 'V' : 'n');
          }
        }
      } else {
        // Rear: bolt streak rises above the sail
        const len = [6, 11, 16, 26, 18, 9][f];
        line(cx, mastTop - 2, cx, mastTop - 2 - len, 'U', 3);
        line(cx, mastTop - 4, cx, mastTop - 2 - Math.round(len * 0.8), 'y', 1);
        if (f === 3) {
          for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) {
            if (i * i + j * j <= 9) put(cx + i, mastTop - 1 + j, i * i + j * j < 4 ? 'V' : 'U');
          }
          put(cx, mastTop - 3 - len, 'V'); put(cx, mastTop - 4 - len, 'O');
        }
        if (f === 4 || f === 5) {
          const r = f === 4 ? 5 : 3;
          for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
            if (i * i + j * j <= r * r) put(cx - 9 + i, mastTop + j - 3, j < 0 ? 'V' : 'n');
          }
        }
      }
    }
  }
}

function shiftRows(rows, dx, dy) {
  if (!dx && !dy) return rows;
  const h = rows.length, w = rows[0].length;
  const out = Array.from({ length: h }, () => Array(w).fill('.'));
  for (let y = 0; y < h; y++) {
    const ny = y + dy;
    if (ny < 0 || ny >= h) continue;
    const r = rows[y];
    for (let x = 0; x < w; x++) {
      const nx = x + dx;
      if (nx < 0 || nx >= w) continue;
      if (r[x] !== '.') out[ny][nx] = r[x];
    }
  }
  return out.map((r) => r.join(''));
}

function overlayRows(base, extra) {
  const h = base.length, w = base[0].length;
  const out = new Array(h);
  for (let y = 0; y < h; y++) {
    const e = extra[y];
    if (!e || !/[^.]/.test(e)) { out[y] = base[y]; continue; }
    const arr = base[y].split('');
    for (let x = 0; x < w; x++) if (e[x] !== '.') arr[x] = e[x];
    out[y] = arr.join('');
  }
  return out;
}

function drawShip(typeId, pose, f, view) {
  const isFrig = typeId === 'frigate';
  const isGall = typeId === 'cannon_galleon';
  const walk = pose === 'walk';
  const fire = pose === 'attack';
  const death = pose === 'death';
  const wave = death ? 0 : (walk ? [0, 1, 2, 1, 0, -1, -2, -1] : [0, 1, 0, -1, 0, 1])[f % 6];

  if (death) {
    const t = DEATH_T[f];
    // 1. Hull is a rigid body: modest list + sink at the water line (never squashed).
    const hullPic = makeGrid(SHIP_W, SHIP_H);
    const m = drawShipBody(hullPic, typeId, view, 0, f, false, 'hull');
    const hullSrc = hullPic.finish();
    const hullAngle = t * 0.24;
    const cosH = Math.cos(hullAngle), sinH = Math.sin(hullAngle);
    const sink = t * (isGall || isFrig ? 11 : 10);
    const pivX = SHIP_CX, pivY = SHIP_GROUND_ROW - 6;
    const out = Array.from({ length: SHIP_H }, () => Array(SHIP_W).fill('.'));
    for (let y = 1; y < SHIP_GROUND_ROW; y++) {
      for (let x = 1; x < SHIP_W - 1; x++) {
        const ddx = x - pivX, ddy = (y - sink) - pivY;
        const sx = Math.round(pivX + ddx * cosH + ddy * sinH);
        const sy = Math.round(pivY - ddx * sinH + ddy * cosH);
        if (sx < 0 || sx >= SHIP_W || sy < 0 || sy >= SHIP_H) continue;
        const ch = hullSrc[sy][sx];
        if (ch && ch !== '.') out[y][x] = ch;
      }
    }
    // 2. Masts, sails and flags topple over, still attached at their base on the hull.
    const mastPic = makeGrid(SHIP_W, SHIP_H);
    drawShipBody(mastPic, typeId, view, 0, f, false, 'mast');
    const mastSrc = mastPic.finish();
    const mx = m.mastX, my = m.deckY;
    const baseX = pivX + (mx - pivX) * cosH - (my - pivY) * sinH;
    const baseY = pivY + (mx - pivX) * sinH + (my - pivY) * cosH + sink;
    const mastAngle = t * 1.08;
    const cosM = Math.cos(mastAngle), sinM = Math.sin(mastAngle);
    for (let y = 1; y < SHIP_GROUND_ROW; y++) {
      for (let x = 1; x < SHIP_W - 1; x++) {
        if (out[y][x] !== '.') continue;
        const ddx = x - baseX, ddy = y - baseY;
        const sx = Math.round(mx + ddx * cosM + ddy * sinM);
        const sy = Math.round(my - ddx * sinM + ddy * cosM);
        if (sx < 0 || sx >= SHIP_W || sy < 0 || sy >= SHIP_H) continue;
        const ch = mastSrc[sy][sx];
        if (ch && ch !== '.') out[y][x] = ch;
      }
    }
    const rows = out.map((r) => r.join(''));
    // 3. Burning wreck FX in screen space: flames on the listing deck, then smoke.
    const deckSrcX = SHIP_CX + (view === 2 || view === 1 || view === 3 ? -6 : 0);
    const deckSrcY = m.deckY;
    const burnX = Math.round(pivX + (deckSrcX - pivX) * cosH - (deckSrcY - pivY) * sinH);
    const burnY = Math.round(pivY + (deckSrcX - pivX) * sinH + (deckSrcY - pivY) * cosH + sink);
    const fxPic = makeGrid(SHIP_W, SHIP_H);
    fxPic.addFx((fx) => {
      const fy = Math.min(SHIP_GROUND_ROW - 4, burnY);
      if (f <= 3) {
        const h = [0, 5, 9, 11, 7, 3][f];
        for (let j = 0; j < h; j++) {
          const w = Math.max(0, Math.round((h - j) / 3));
          for (let i = -w; i <= w; i++) {
            fx.put(burnX + i + Math.round(Math.sin(j * 0.7) * 1.5), fy - 2 - j,
              j < 2 ? 'V' : j < 5 ? 'U' : j < 8 ? 'O' : 'f');
          }
        }
        fx.put(burnX, fy - 3 - h, 'V');
        for (let j = 0; j < Math.ceil(h * 0.6); j++) {
          fx.put(burnX + 6, fy - 1 - j, j < 2 ? 'U' : j < 4 ? 'O' : 'f');
        }
      } else {
        const r = f === 4 ? 7 : 5;
        const sy = Math.max(4, fy - 10 - (f - 4) * 5);
        for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
          if (i * i + j * j <= r * r) fx.put(burnX + i, sy + j, j < -1 ? 'V' : (i + j) % 3 === 0 ? 'H' : 'n');
        }
        for (let j = 0; j < 4; j++) fx.put(burnX - 4 + j, fy - 2, j % 2 ? 'O' : 'f');
      }
    });
    let merged = overlayRows(rows, fxPic.finish());
    // 4. Waterline foam + splash crown fixed on SHIP_GROUND_ROW
    const wl = makeGrid(SHIP_W, SHIP_H);
    const foamHalf = Math.max(m.halfLen + 4, 9 + Math.round(t * 30));
    drawWaterLine(wl, SHIP_CX, SHIP_GROUND_ROW, foamHalf, f, false, Math.max(0.4, t));
    merged = overlayRows(merged, wl.finish());
    return seatOnRow(merged, SHIP_GROUND_ROW);
  }

  // Alive: idle / walk / attack
  const pic = makeGrid(SHIP_W, SHIP_H);
  const m = drawShipBody(pic, typeId, view, wave, f, walk);
  let rows = pic.finish();

  // Recoil shift on firing frames
  let dx = 0, dy = 0;
  if (fire) {
    if (view === 0 || view === 1 || view === 2 || view === 3) {
      dx = f === 3 ? 4 : f === 4 ? 2 : f === 5 ? 1 : 0;
    } else {
      dy = f === 3 ? -2 : f === 4 ? -1 : 0;
    }
    if (view === 0) dy = f === 3 ? 2 : f === 4 ? 1 : 0;
  }
  rows = shiftRows(rows, dx, dy);

  if (fire) {
    const fxPic = makeGrid(SHIP_W, SHIP_H);
    fxPic.addFx((fx) => drawShipAttackFx(fx.put, fx.line, null, typeId, view, f, m));
    rows = overlayRows(rows, fxPic.finish());
  }
  // Water line foam always exactly on SHIP_GROUND_ROW
  const wl = makeGrid(SHIP_W, SHIP_H);
  drawWaterLine(wl, SHIP_CX, SHIP_GROUND_ROW, m.halfLen + 4, f, walk, 0);
  rows = overlayRows(rows, wl.finish());
  return seatOnRow(rows, SHIP_GROUND_ROW);
}

// ---------------------------------------------------------------- Public Dispatcher
export const SHIP_TYPES = Object.freeze([
  'fire_ship', 'frigate', 'cannon_galleon', 'galley', 'transport_ship',
]);
export const isShipType = (typeId) => SHIP_TYPES.includes(typeId);

export function drawShipUnit(typeId, pose, f, view) {
  return drawShip(typeId, pose, f, view);
}
