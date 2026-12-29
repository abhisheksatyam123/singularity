// Era 6 steel warships: battleship and aircraft carrier. 3D-projected solid
// hull (closed bow, stern and flanks so there are never transparent gaps in any
// facing), hand-drawn superstructures, and tiny scale deck crew on the carrier.
// Attack fires the turrets / AA guns and launches a fighter; death lists in an
// unclipped buffer (never cutting off the bow), topples the mast, and burns
// squarely on the deck with rising smoke.
import { rig, spin, stampSpun } from './pixelMachinesCore.js';

const SPIN = [0.025, 0.055, 0.095, 0.135, 0.17, 0.20];

function shipKit(p, L, B, depth, beamAt) {
  const { point, line } = p;
  const vertical = p.view === 0 || p.view === 4;
  const d = vertical ? depth : 1;
  let maxY = -Infinity;
  for (let a = -L; a <= L; a++) {
    maxY = Math.max(maxY, a * d * p.dy + (beamAt ? beamAt(a) : B) * Math.abs(p.dx) / 2);
  }
  const floor = Math.round(maxY) - 1;
  const at = (a, b, z) => point(a * d, b, z + floor);
  const bar = (a, b, z, u, v, h, c, w) => line(...at(a, b, z), ...at(u, v, h), c, w);
  return { vertical, d, floor, at, bar };
}

const hullBeam = (L, B) => a => {
  const t = Math.max(0, (a > 0 ? a - 0.42 * L : -a - 0.70 * L)) / ((a > 0 ? 0.58 : 0.30) * L);
  return t >= 1 ? 0 : B * Math.sqrt(Math.max(0, 1 - Math.pow(t, 2.2)));
};

// Solid steel hull from keel to main deck: fills both flanks, the full deck,
// and closes the bow/stern curved transoms so no background pixel can ever
// show through the hull in S, SW, W, NW or N.
function steelHull(p, kit, L, B, H, { deckC = 'I', deckHi = 'H', band = true } = {}) {
  const { at, bar } = kit;
  const { dot } = p;
  const wOf = hullBeam(L, B);
  // First pass: close the entire solid hull core (prevents vertical bow/stern gaps in EVERY view).
  for (let a = -L; a <= L; a += 1) {
    const w = Math.max(1, Math.round(wOf(a)));
    if (a !== -L && a !== L && wOf(a) < 0.25) continue;
    // Solid fill on every z slice from 0..H across the bow/stern taper, flanks elsewhere
    const endCap = a > L - 22 || a < -L + 22;
    if (endCap) {
      for (let z = 0; z <= H; z++) {
        const c = z < 2 ? 'q' : z < 4 ? 'S' : z > H - 2 ? 'G' : z > H - 5 ? 'I' : 'S';
        const col = (band && z >= H - 7 && z <= H - 5) ? (z === H - 6 ? 'T' : (z > H - 6 ? 'u' : 't')) : c;
        bar(a, -w, z, a, w, z, col, 1);
      }
    }
  }
  // Second pass: continuous deck + shaded flanks with team belt + breach on death
  // Draw back-to-front along a so near faces cleanly overlap far ones.
  const aStart = p.dy < 0 ? L : -L;
  const aEnd = p.dy < 0 ? -L : L;
  const aStep = p.dy < 0 ? -0.5 : 0.5;
  for (let a = aStart; aStep > 0 ? a <= aEnd : a >= aEnd; a += aStep) {
    const w = Math.round(wOf(a));
    if (w < 1) continue;
    // Solid vertical skirt on the near wall so there's zero transparent slit
    for (let z = 0; z <= H; z++) {
      let c = z < 2 ? 'q' : z < 4 ? 'S' : z > H - 2 ? 'G' : z > H - 5 ? 'I' : 'S';
      if (band && z >= H - 7 && z <= H - 5) c = z === H - 6 ? 'T' : (z > H - 6 ? 'u' : 't');
      if (p.death >= 3 && z >= 1 && z <= 4 && a > 6 && a < 30) c = 'q';
      dot(...at(a, -w, z), c);
      dot(...at(a, w, z), c);
    }
    // Close deck surface cleanly
    bar(a, -w, H, a, w, H, deckC, 1);
    bar(a, -w, H + 1, a, w, H + 1, deckHi, 1);
    dot(...at(a, -w, H), 'H');
    dot(...at(a, w, H), 'H');
    // Team bands across bow and stern deck so S, N, NW all show team colour strongly
    if (band && ((a > L - 16 && a < L - 6) || (a < -L + 16 && a > -L + 6))) {
      bar(a, -w, H + 1, a, w, H + 1, Math.abs(a) < L - 11 ? 'T' : 't', 1);
      if (w > 4) bar(a, -w + 2, H + 1, a, w - 2, H + 1, 'u', 1);
    }
  }
  // Third pass: explicit bow & stern vertical walls closing any remaining corner seam
  for (const endA of [-L + 1, -L + 3, L - 3, L - 1]) {
    const w = Math.max(2, Math.round(wOf(endA)));
    for (let z = 0; z <= H; z++) {
      const c = z < 2 ? 'q' : z < 4 ? 'S' : (band && z >= H - 7 && z <= H - 5) ? (z === H - 6 ? 'T' : 't') : 'I';
      bar(endA, -w, z, endA, w, z, c, 1);
    }
  }
  return wOf;
}

// Rotate intact warship into an unclipped padded buffer so the bow NEVER cuts off
// at the bottom, keep 3 px margins inside the canvas, and return the rotated
// canvas position of a deck spot for fire & smoke placement.
function spinShip(p, drawFn, angle, spot) {
  const { w, h } = p;
  const t = rig(w, h, 'death', p.f, p.view);
  t.inShipSpin = true;
  drawFn(t);
  const low = t.lowest();
  const sh = low < 0 ? h : (h - 1) - low;
  t.settle();
  const px = w / 2, py = Math.round(h * 0.65);
  const pad = 64;
  const turned = spin(t, angle, px, py, pad);
  const { minX, maxX, minY, maxY } = turned;
  const ca = Math.cos(angle), sa = Math.sin(angle);
  let sx = -pad; // stay in place; only move to keep the margins
  if (maxX + sx > w - 4) sx = w - 4 - maxX;
  if (minX + sx < 3) sx = 3 - minX;
  let sy = (h - 2) - maxY;
  if (minY + sy < 4) sy += 4 - (minY + sy);
  stampSpun(p, turned, sx, sy);
  // Compute the exact rotated deck spot using the ship's real kit coordinates
  const cx = w / 2 + spot[0], cy = h - 2 + spot[1] + sh;
  const dx0 = cx - px, dy0 = cy - py;
  return [Math.round(px + dx0 * ca - dy0 * sa + sx + pad), Math.round(py + dx0 * sa + dy0 * ca + sy + pad)];
}

// Draw a falling mast (pivots at base (bx, by) and tilts sideways with death frame).
function drawMast(p, bx, by, height, death, side = 1) {
  const { line, oval, dot } = p;
  const ang = death ? [0.12, 0.28, 0.50, 0.78, 1.05, 1.24][death] * side : 0;
  const ux = Math.sin(ang), uy = -Math.cos(ang);
  const mx = bx + ux * height, my = by + uy * height;
  line(bx, by, mx, my, 'S', 2);
  const yx = bx + ux * (height * 0.65), yy = by + uy * (height * 0.65);
  const px = -uy, py = ux;
  line(yx - px * 8, yy - py * 8, yx + px * 8, yy + py * 8, 'S', 1);
  oval(mx, my, 4, 2, 'o'); oval(mx, my, 3, 1, 'n'); dot(mx, my, 'H');
  const fx = bx + ux * (height * 0.85), fy = by + uy * (height * 0.85);
  line(fx, fy, fx + 7, fy + 1, 'T', 2);
}

// Tiny scale deck crewman (~6 px tall) so the carrier looks truly massive.
function tinyCrew(p, x, y, vest = 'T') {
  const { dot } = p;
  dot(x, y - 5, 'y');                      // safety helmet / head
  dot(x, y - 4, 'l');                      // face
  dot(x - 1, y - 3, vest); dot(x, y - 3, vest); dot(x + 1, y - 3, vest); // vest
  dot(x, y - 2, vest);
  dot(x - 1, y - 1, 'd'); dot(x + 1, y - 1, 'd'); // legs
  dot(x - 1, y, 'q'); dot(x + 1, y, 'q');         // boots
}


// ---------------------------------------------------------------- battleship
const BB = { L: 116, B: 21, H: 15 };
function drawBattleship(p) {
  const { line, oval, dot, walk, shot, death, f, view } = p;
  const kit = shipKit(p, BB.L, BB.B, .34, hullBeam(BB.L, BB.B));
  const { at, bar, vertical } = kit;
  const roll = walk ? f : 0;
  const wOf = steelHull(p, kit, BB.L, BB.B, BB.H);
  // Bow wake and waterline foam
  for (let a = 40; a <= BB.L - 2; a += 4) {
    const w = Math.round(wOf(a));
    if (w < 2) continue;
    const k = (a + roll * 3) % 8;
    for (const s of [-1, 1]) {
      dot(...at(a, s * (w + 1), 0), k < 4 ? 'V' : 'H');
      if (k < 2) dot(...at(a - 3, s * (w + 2), 0), 'w');
    }
  }
  if (walk) for (let a = -55; a >= -58; a -= 2) {
    const w = Math.round(wOf(a));
    for (let j = -4; j <= 4; j += 2) dot(...at(a, w * j / 5, 0), (j + roll) % 4 === 0 ? 'V' : 'H');
  }
  // Extra painted double deck band near the bow (team colour reads head-on)
  for (let a = 54; a <= 72; a++) {
    const w = Math.round(wOf(a));
    if ((a >= 56 && a <= 60) || (a >= 65 && a <= 69)) {
      bar(a, -w, BB.H + 1, a, w, BB.H + 1, a % 2 ? 'T' : 't', 1);
      bar(a, -w + 2, BB.H + 1, a, w - 2, BB.H + 1, 'u', 1);
    }
  }
  // Anchor, capstans, boat davits
  for (const s of [-1, 1]) { const [ax, ay] = at(104, s * 3, BB.H + 1); dot(ax, ay, 'q'); dot(ax, ay + 1, 'S'); }
  for (const a of [-30, 26, 44]) {
    const [ox, oy] = at(a, -14, BB.H + 1);
    oval(ox, oy, 4, 2, 'o'); oval(ox, oy, 3, 1, 'w'); dot(ox - 1, oy, 'H');
  }
  // Three main battery turrets (twin 14-inch guns).
  // In N view (view === 0), fire the visible stern turret so flash & smoke are clear!
  const kick = [0, 2, 1, 8, 5, 2][shot];
  const turret = (a, facing, fire, len = 36) => {
    const [tx, ty] = at(a, 0, BB.H + 2);
    oval(tx, ty + 4, 13, 5, 'd');
    oval(tx, ty, 12, 6, 'o'); oval(tx, ty - 1, 11, 5, 'S'); oval(tx - 1, ty - 2, 9, 4, 'G'); oval(tx - 2, ty - 3, 5, 2, 'H');
    line(tx - 8, ty + 5, tx + 8, ty + 5, facing > 0 ? 'T' : 't', 2);
    line(tx - 6, ty - 2, tx + 6, ty - 2, 'T', 2); dot(tx + 2, ty - 2, 'u');
    oval(tx + facing * 3, ty - 3, 3, 2, 'o'); oval(tx + facing * 3, ty - 3, 2, 1, 'H');
    const n = len - (fire ? kick : 0);
    for (const s of [-5, 5]) {
      if (vertical) {
        // Recoil: the foreshortened barrel needs a longer throw to show head-on.
        const aEnd = fire ? facing * (BB.L + 6 - kick * 3) : a + facing * (6 + n * 0.5);
        const zEnd = fire ? 7 : BB.H + 1;
        bar(a, s, BB.H + 3, aEnd, s, zEnd, 'o', 4);
        bar(a, s, BB.H + 3, aEnd, s, zEnd, 'I', 2);
        dot(...at(aEnd, s, zEnd), 'H');
        const [mx, my] = at(aEnd, s, zEnd);
        if (fire && !p.inShipSpin) {
          if (shot === 3) p.flash(mx, my, false, 0.72);
          else if (shot === 4) { oval(mx, my - 3, 4, 3, 'n'); oval(mx - 1, my - 4, 3, 2, 'H'); }
        }
      } else {
        bar(a + facing * 6, s, BB.H + 5, a + facing * (6 + n), s, BB.H + 4.2, 'o', 4);
        bar(a + facing * 6, s, BB.H + 5, a + facing * (6 + n), s, BB.H + 4.2, 'I', 2);
        dot(...at(a + facing * (6 + n), s, BB.H + 5), 'H');
        const [mx, my] = at(a + facing * (6 + n), s, BB.H + 4.5);
        if (fire && !p.inShipSpin) p.flash(mx, my, false, 0.85);
      }
    }
  };
  const fireBow = view !== 0;
  const fireStern = view === 0;
  turret(84, 1, fireBow);
  turret(56, 1, false);
  turret(-80, -1, fireStern, 30);
  // Secondary battery
  for (const [a, s] of [[34, -1], [34, 1], [-8, -1], [-8, 1], [-40, 1]]) {
    const [sx, sy] = at(a, s * 12, BB.H + 2);
    oval(sx, sy, 4, 3, 'o'); oval(sx, sy - 1, 3, 2, 'S'); oval(sx - 1, sy - 2, 2, 1, 'G');
    const dir = view === 0 ? -1 : 1;
    line(...at(a, s * 11, BB.H + 3), ...at(a + dir * 10, s * 11, BB.H + 4), 'I', 2);
    if (!p.inShipSpin && shot === 3) p.flash(...at(a + dir * 11, s * 11, BB.H + 4), false, 0.55);
    if (!p.inShipSpin && shot === 4) { const [ux, uy] = at(a + dir * 12, s * 11, BB.H + 7); oval(ux, uy, 3, 2, 'G'); oval(ux, uy - 1, 2, 1, 'H'); }
  }
  // Funnel + stepped armoured bridge tower
  const [bx, by] = at(8, 0, BB.H);
  const [fx, fy] = at(-22, 0, BB.H);
  oval(fx, fy - 2, 9, 12, 'o'); oval(fx, fy - 3, 8, 11, 'S'); oval(fx - 2, fy - 4, 5, 9, 'G');
  for (let j = -5; j <= 3; j++) line(fx - 7, fy - 2 + j, fx + 7, fy - 2 + j, j % 3 === 0 ? 'd' : 'S', 1);
  line(fx - 7, fy + 4, fx + 7, fy + 4, 'T', 2); line(fx - 5, fy + 2, fx + 5, fy + 2, 't'); line(fx - 3, fy + 4, fx + 3, fy + 4, 'u');
  oval(fx, fy - 14, 8, 3, 'o'); oval(fx, fy - 15, 7, 2, 'q');
  for (const [jx, jw, jt, jh, c1, c2] of [[0, 15, -12, 10, 'S', 'G'], [1, 11, -20, 8, 'I', 'G'], [0, 8, -27, 7, 'S', 'H'], [-1, 11, -3, 5, 'S', 'G']]) {
    oval(bx + jx, by + jt + jh / 2, jw, jh / 2, 'o');
    oval(bx + jx, by + jt + jh / 2 - 1, jw - 1, jh / 2 - 1, c1);
    oval(bx + jx - 2, by + jt + jh / 2 - 2, jw - 5, Math.max(1, jh / 2 - 3), c2);
    for (let k = -jw + 3; k <= jw - 4; k += 3) line(bx + jx + k, by + jt + 2, bx + jx + k + 1, by + jt + 2, 'M', 1);
  }
  line(bx - 6, by - 8, bx - 6, by - 5, 'T', 2);
  oval(bx, by - 34, 4, 3, 'o'); oval(bx, by - 34, 3, 2, 'I');
  // Falling mast on death!
  drawMast(p, bx - 1, by - 28, 20, death, view === 2 || view === 1 ? -1 : 1);
  if (death >= 2) {
    const [hx, hy] = at(18, 0, BB.H + 1);
    oval(hx, hy, 9, 4, 'q'); oval(hx - 1, hy, 6, 2, 'd');
  }
  return at(16, 0, BB.H + 3);
}

export function battleship(p) {
  if (p.pose !== 'death') { drawBattleship(p); return; }
  const ang = (p.view === 2 || p.view === 1 ? -1 : 1) * SPIN[p.f];
  const kit = shipKit(p, BB.L, BB.B, 0.34, hullBeam(BB.L, BB.B));
  const [deckX, deckY] = kit.at(12, 0, BB.H + 4);
  const [fx, fy] = spinShip(p, drawBattleship, ang, [deckX, deckY]);
  p.burn(Math.round(fx - p.w / 2), Math.round(fy - (p.h - 2) - 4));
}

// ---------------------------------------------------------------- aircraft_carrier
const CV = { L: 122, B: 25, H: 16, deck: 17 };
const deckBeam = a => {
  const t = Math.max(0, (a > 0 ? a - 0.50 * CV.L : -a - 0.78 * CV.L)) / ((a > 0 ? 0.50 : 0.22) * CV.L);
  return t >= 1 ? 0 : Math.round(CV.B * Math.sqrt(Math.max(0, 1 - Math.pow(t, 2.2))));
};
const carrierBeam = a => Math.max(hullBeam(CV.L, CV.B)(a), deckBeam(a));

function drawCarrier(p) {
  const { line, oval, dot, walk, shot, death, f, view, dx, dy } = p;
  const kit = shipKit(p, CV.L, CV.B, 0.30, carrierBeam);
  const { at, bar } = kit;
  const hullHalf = hullBeam(CV.L, CV.B);
  const roll = walk ? f : 0;
  steelHull(p, kit, CV.L, CV.B, CV.H, { deckC: 'S', deckHi: 'I' });
  // Waterline wake
  for (let a = 40; a <= CV.L - 4; a += 5) {
    const w = Math.round(hullHalf(a));
    if (w < 2) continue;
    for (const sd of [-1, 1]) {
      const k = (a + roll * 3) % 8;
      dot(...at(a, sd * (w + 1), 0), k < 4 ? 'V' : 'H');
      if (k < 2) dot(...at(a - 3, sd * (w + 2), 0), 'w');
    }
  }
  // Flight deck: solid overhanging slab with markings
  const D = CV.deck;
  const dW = deckBeam;
  for (let a = -CV.L; a <= CV.L; a += 0.5) {
    const w = dW(a);
    if (w < 1) continue;
    bar(a, -w, D, a, w, D, 'S', 2);
    bar(a, -w, D + 1, a, w, D + 1, 'I', 1);
    dot(...at(a, -w, D + 1), 'H'); dot(...at(a, w, D + 1), 'H');
  }
  for (let a = -CV.L; a <= CV.L; a++) {
    const w = dW(a);
    if (w < 4) continue;
    if (a % 10 < 5) bar(a, 0, D + 1, a, 0, D + 1, 'H', 1);
    if (((a + 1000) % 12) === 0) { dot(...at(a, -w + 2, D + 1), 'H'); dot(...at(a, w - 2, D + 1), 'H'); }
  }
  // White launch lines & bold team chevrons at bow AND stern (S & N readability)
  for (let a = 46; a <= 86; a += 2) for (const s of [-1, 1]) bar(a, s * 4, D + 1, a, s * 8, D + 1, 'w', 1);
  for (const bandA of [[68, 74], [78, 84], [-96, -90]]) {
    for (let a = bandA[0]; a <= bandA[1]; a++) {
      const w = dW(a);
      if (w < 3) continue;
      bar(a, -w + 2, D + 1, a, w - 2, D + 1, a % 2 ? 'T' : 't', 2);
      if (w > 5) bar(a, -w + 4, D + 2, a, w - 4, D + 2, 'u', 1);
    }
  }
  // Arrestor wires
  for (let a = -104; a <= -78; a += 6) { const w = dW(a); bar(a, -w + 2, D + 1, a, w - 2, D + 1, 'd', 1); }
  // Parked miniature fighter at stern + helicopter pad circle
  const [px, py] = at(-92, 6, D + 2);
  oval(px, py, 5, 4, 'o'); oval(px, py, 4, 3, 'I'); line(px - 5, py - 1, px - 8, py - 2, 'S');
  line(px + 3, py + 1, px + 6, py + 2, 'T', 2); dot(px - 1, py - 1, 'M');
  for (let k = -3; k <= 3; k += 3) dot(...at(-70 + k, 6 + k, D + 1), 'H');
  // Tiny scale deck crew (~6 px tall!) so the carrier reads as a huge warship
  if (death < 3) {
    for (const [ca, cb, vest] of [[-26, 7, 'T'], [-8, 10, 'y'], [22, -2, 'T'], [54, 9, 'u']]) {
      const [sx, sy] = at(ca, cb, D + 2);
      tinyCrew(p, sx, sy, vest);
    }
  }
  // Starboard island with bridge, funnel and falling mast
  const [ix, iy] = at(16, -15, D + 1);
  oval(ix, iy, 9, 9, 'o'); oval(ix, iy - 1, 8, 8, 'S'); oval(ix - 2, iy - 2, 5, 6, 'G');
  for (let k = -5; k <= 5; k += 3) line(ix + k, iy - 3, ix + k + 1, iy - 3, 'M');
  oval(ix + 2, iy - 11, 6, 5, 'o'); oval(ix + 2, iy - 11, 5, 4, 'I'); oval(ix, iy - 12, 3, 2, 'H');
  line(ix - 4, iy - 3, ix + 4, iy - 3, 'T', 2); line(ix - 2, iy - 5, ix + 2, iy - 5, 'u');
  oval(ix + 9, iy - 8, 4, 7, 'o'); oval(ix + 9, iy - 8, 3, 6, 'S'); line(ix + 6, iy - 6, ix + 12, iy - 6, 'T', 2);
  drawMast(p, ix + 2, iy - 14, 18, death, view === 2 || view === 1 ? -1 : 1);
  // Deck-edge AA mounts: flash and smoke ONLY at the actual drawn gun muzzles!
  const mounts = [[40, 1], [40, -1], [-44, 1], [-44, -1], [-90, -1]];
  for (const [a, s] of mounts) {
    const [sx, sy] = at(a, s * (dW(a) - 3), D + 3);
    oval(sx, sy, 3, 2, 'o'); oval(sx, sy - 1, 2, 1, 'S');
    for (const off of [-2, 2]) {
      const ex = sx + (dx ? dx * 10 : off), ey = sy - 2 + (dx ? dy * 10 : (view === 4 ? -9 : -10));
      line(sx + off * 0.6, sy - 2, ex, ey, 'o', 3);
      line(sx + off * 0.6, sy - 2, ex, ey, 'I', 2);
      dot(ex, ey, 'H');
      if (!p.inShipSpin && shot === 3) p.flash(ex, ey, false, 0.7);
      else if (!p.inShipSpin && shot === 4 && off > 0) {
        oval(ex, ey - 2, 3, 2, 'n'); oval(ex - 1, ey - 3, 2, 1, 'H');
      }
    }
  }
  // Attack: fighter launches off the bow
  if (shot >= 2 && death === 0) {
    const step = (shot - 2) * 5;
    const [fx, fy] = at(CV.L - 22 + step, 0, D + 10 + step * 0.3);
    line(fx - 8, fy + 3, fx + 6, fy - 3, 'S', 3); line(fx - 8, fy + 3, fx + 6, fy - 3, 'G', 1);
    line(fx + 4, fy + 1, fx + 12, fy + 2, 'T', 2); line(fx + 4, fy - 1, fx + 12, fy - 2, 'T', 2);
    oval(fx - 3, fy, 8, 4, 'o'); oval(fx - 3, fy, 7, 3, 'S'); oval(fx - 4, fy - 1, 5, 2, 'H');
    oval(fx + 1, fy - 1, 3, 2, 'M'); dot(fx + 1, fy - 1, 'v');
    line(fx - 10, fy, fx - 14, fy + 1, 'S', 3); line(fx - 14, fy + 1, fx - 20, fy + 1, 'O', 3);
    line(fx - 20, fy + 1, fx - 25, fy + 1, 'y', 2); dot(fx - 26, fy + 1, 'U');
    line(fx - 3, fy - 3, fx - 9, fy - 5, 'S', 2); dot(fx - 9, fy - 5, 'T');
  }
  if (death >= 2) {
    const [hx, hy] = at(-22, 2, D + 2);
    oval(hx, hy, 12, 5, 'q'); oval(hx - 1, hy, 8, 3, 'd');
  }
  return at(-20, 2, D + 3);
}

export function aircraftCarrier(p) {
  if (p.pose !== 'death') { drawCarrier(p); return; }
  const ang = (p.view === 2 || p.view === 1 ? -1 : 1) * SPIN[p.f] * 0.85;
  const kit = shipKit(p, CV.L, CV.B, 0.30, carrierBeam);
  const [deckX, deckY] = kit.at(-18, 2, CV.deck + 4);
  const [fx, fy] = spinShip(p, drawCarrier, ang, [deckX, deckY]);
  p.burn(Math.round(fx - p.w / 2), Math.round(fy - (p.h - 2) - 4));
}
