// Era 6-7 aircraft in flight pose: fighter jet, stealth flying-wing bomber and
// the autonomous drone. No shadow: the world draws them raised at their flight
// height and casts the shadow itself. Every frame's lowest pixel rests on the
// canvas bottom row so the lead's bottom anchor holds.
//
// Death: the aircraft banks gently (steepest side-on, much calmer in S and N)
// and keeps its full shape on the bottom row; in the last two frames the broken
// wreck lies there with fire, a rising smoke plume joined to the engine, and
// small angled wreckage parts tucked beside it. Nothing shrinks, spins wildly,
// or leaves the canvas.
import { rig, spin, stampSpun } from './pixelMachinesCore.js';

// `fall` stays 0: a flying frame already rests on the bottom row, so lifting a
// death frame above it would make the aircraft jump up before it drops. The
// descent from flight height is the world's job (MACHINE_FLY_HEIGHT).
const JET_DEATH = { ang: [0.10, 0.19, 0.29, 0.39, 0.48, 0.52], fall: [0, 0, 0, 0, 0, 0] };
const BOMB_DEATH = { ang: [0.09, 0.17, 0.26, 0.34, 0.42, 0.46], fall: [0, 0, 0, 0, 0, 0] };
const DRONE_DEATH = { ang: [0.05, 0.10, 0.16, 0.22, 0.27, 0.30], fall: [0, 0, 0, 0, 0, 0] };

// Rotate the intact aircraft about its middle in an unclipped buffer, keep it
// inside the canvas with 4 px side and top margins, and sit its lowest pixel on
// the bottom row. Returns the canvas position of a spot in local 3D coords.
function crashInto(p, drawFn, angle, fall, spot) {
  const { w, h } = p;
  const t = rig(w, h, 'idle', 0, p.view);
  t.noWash = true;
  drawFn(t);
  const low = t.lowest();
  const sh = low < 0 ? h : (h - 1) - low;
  t.settle();
  const px = w / 2, py = h - 26;
  const turned = spin(t, angle, px, py, 0, 2);
  const { minX, maxX, minY, maxY } = turned;
  let sx = 0; // stay at the flying position; only move to keep the margins
  if (maxX + sx > w - 5) sx = w - 5 - maxX;
  if (minX + sx < 4) sx = 4 - minX;
  let sy = (h - 2 - fall) - maxY; // leave 1 px for outer 'o' outline on row h - 1
  if (minY + sy < 4) sy += 4 - (minY + sy);
  stampSpun(p, turned, sx, sy);
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const [lx, ly] = t.point(...spot);
  const cx = w / 2 + Math.round(lx), cy = h - 2 + Math.round(ly) + sh;
  const ddx = cx - px, ddy = cy - py;
  return [Math.round(px + ddx * ca - ddy * sa + sx), Math.round(py + ddx * sa + ddy * ca + sy)];
}

// Flame at (ex, ey) with a joined, overlapping smoke plume drifting along (tx, ty).
function fireAndSmoke(p, ex, ey, k, tx, ty, size = 1, nBase = 3) {
  const L = (x, y) => [Math.round(x - p.w / 2), Math.round(y - (p.h - 2))];
  // Clamp origin slightly inward so fire & smoke stay cleanly inside canvas borders
  const cx = Math.max(10, Math.min(p.w - 11, ex));
  const cy = Math.max(14, Math.min(p.h - 8, ey));
  p.oval(...L(cx + tx * 2, cy + ty * 2), Math.round(4 * size), Math.round(2 * size), 'q');
  p.oval(...L(cx, cy), Math.round((3 + Math.min(2, k)) * size), Math.round((2 + Math.min(1, k >> 1)) * size), 'O');
  p.oval(...L(cx - 1, cy - 1), Math.round(2 * size), Math.round(1.5 * size), 'y');
  p.oval(...L(cx - 1, cy - 1), Math.max(1, Math.round(1 * size)), Math.max(1, Math.round(1 * size)), 'V');
  const n = Math.min(nBase + 3, nBase + k);
  for (let i = 1; i <= n; i++) {
    const d = 1 + i * 1.7, rise = i * 1.0 + i * i * 0.25, wob = (i % 2 ? 1.8 : -1.5);
    let x = cx + tx * d + wob, y = cy + ty * d - rise;
    const r = Math.min(7, (2.6 + i * 0.55) * (i % 2 ? 1.08 : 0.96)) * size;
    x = Math.max(6 + r, Math.min(p.w - 7 - r, x));
    y = Math.max(6 + r, Math.min(p.h - 3 - r, y));
    const baseC = i <= 1 ? 'S' : i > n - 2 && i > 2 ? 'G' : 'n';
    p.oval(...L(x, y), Math.round(r), Math.round(r * 0.88), baseC);
    p.oval(...L(x - 1, y - 1), Math.max(1, Math.round(r - 1.8)), Math.max(1, Math.round(r * 0.88 - 1.4)), i <= 1 ? 'n' : 'H');
  }
}

// Smoke ALWAYS rises upward in screen space (negative ty), even in N view.
const trailOf = p => [p.dx ? -Math.sign(p.dx) * 0.8 : (p.view === 0 ? 0.2 : -0.2), p.dx ? -0.7 : -1.0];

// Small irregular dust tufts tucked right around the impact point (not a row of flat bars).
function wreckDust(p, side, spread) {
  const L = (x, y) => [Math.round(x - p.w / 2), Math.round(y - (p.h - 2))];
  const cx = p.w / 2;
  const pts = [
    [cx + side * spread * 0.55, p.h - 5, 4, 2, 'n'],
    [cx - side * spread * 0.35, p.h - 4, 3, 2, 'n'],
  ];
  for (const [x0, y0, rw, rh, col] of pts) {
    const x = Math.max(8 + rw, Math.min(p.w - 9 - rw, x0));
    p.oval(...L(x, y0), rw, rh, col);
    p.oval(...L(x - 1, y0 - 1), Math.max(1, rw - 2), 1, 'H');
  }
}

// Draw a filled polygon in local rig coordinates (for clean angled debris shards).
function shard(p, pts, fill, edge = 'S') {
  let minY = Infinity, maxY = -Infinity;
  for (const [, y] of pts) { if (y < minY) minY = y; if (y > maxY) maxY = y; }
  for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
    const xs = [];
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) p.line(xs[k], y, xs[k + 1], y, fill);
  }
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    p.line(x1, y1, x2, y2, edge);
  }
}

// ---------------------------------------------------------------- fighter_jet
function drawJet(p) {
  const { point, line, oval, dot, walk, shot, f, view } = p;
  const vertical = view === 0 || view === 4;
  const at = (a, b, z) => point(a, b, z + 46);
  // Smooth fuselage taper (slightly gentler slope toward the nose & tail so NW isn't hunched)
  const fusW = a => a > 12 ? 6 * Math.max(0, 1 - (a - 12) / 34) : (a < -22 ? 6 * Math.max(0, 1 - (-22 - a) / 23) : 6);
  const fusZ = a => a > 12 ? 7 - Math.max(0, (a - 24) * 0.08) : (a < -22 ? 7 - Math.max(0, (-22 - a) * 0.04) : 7);
  const wingW = a => 6 + Math.max(0, Math.min((15 - a) / 1.45, (a + 30) / 0.35));
  // Delta wings
  for (let a = -31; a <= 15; a += 0.5) {
    const w = Math.round(wingW(a));
    line(...at(a, -w, 2), ...at(a, w, 2), 'G', 2);
    if (w > 24) { line(...at(a, -w, 2), ...at(a, -24, 2), 'T', 2); line(...at(a, 24, 2), ...at(a, w, 2), 'T', 2); }
  }
  for (let a = -30; a <= 14; a++) { // leading edge highlight + aileron shade
    const w = Math.round(wingW(a));
    dot(...at(a + 1, -w, 3), 'H'); dot(...at(a + 1, w, 3), 'S');
    if (a < -18) line(...at(a, -w + 2, 2), ...at(a, -8, 2), 'I');
  }
  // Wingtip rails
  for (const s of [-1, 1]) line(...at(-25, s * 30, 3), ...at(-20, s * 30, 3), 'H', 2);
  // Tailplanes
  for (let a = -42; a <= -30; a += 0.5) {
    const w = Math.round(6 + (-30 - a) * 0.8);
    line(...at(a, -w, 3), ...at(a, w, 3), 'G', 2);
    dot(...at(a, -w, 4), 'H'); dot(...at(a, w, 4), 'S');
  }
  // Fuselage (dense sampling so diagonal NW/SW have zero jagged steps)
  for (let a = -44; a <= 46; a += 0.5) {
    const w = Math.round(fusW(a));
    const zc = fusZ(a);
    if (w < 1) { dot(...at(a, 0, zc - 1), a > 40 ? 'H' : 'G'); continue; }
    line(...at(a, -w, zc + 1), ...at(a, w, zc + 1), 'S', 1);
    line(...at(a, -w, zc), ...at(a, w, zc), 'G', 6);
    line(...at(a, -w + 1, zc + 1), ...at(a, 0, zc + 1), 'H', 2);
    if (a > 36) { line(...at(a, -w, zc - 1), ...at(a, w, zc - 1), 'H', 3); }
  }
  // Nose spine highlight & team band around the nose
  for (let a = 32; a <= 36; a += 0.5) {
    const w = Math.round(fusW(a));
    const zc = fusZ(a);
    line(...at(a, -w, zc), ...at(a, w, zc), a < 34.5 ? 'T' : 't', 5);
    dot(...at(a, -w + 1, zc + 1), 'u');
  }
  // Twin engine nacelles + afterburners
  for (const b of [-3, 3]) {
    const [nx, ny] = at(-44, b, 5);
    oval(nx, ny, 3, 3, 'q'); oval(nx - 1, ny, 2, 2, 'd'); dot(nx, ny, 'S');
    const flame = walk ? 3 + ((f + (b > 0 ? 2 : 0)) % 5) : (shot ? 5 + (shot % 2) : 2);
    for (let i = 1; i <= flame; i++) {
      const [fx, fy] = at(-45 - i, b, 5);
      oval(fx, fy, i < 2 ? 2 : 1, 2, i < 2 ? 'O' : 'y'); dot(fx, fy, i > flame - 2 ? 'U' : 'V');
    }
  }
  // Bubble canopy (sits smoothly along the mid-forward spine)
  for (let a = 14; a <= 30; a += 0.5) {
    const wc = Math.round(3.4 * Math.sqrt(Math.max(0, 1 - Math.pow((a - 22) / 8.5, 2))));
    if (!wc) continue;
    line(...at(a, -wc, 11), ...at(a, wc, 11), 'M', 3);
    dot(...at(a - 0.5, -wc + 1, 12), 'v'); dot(...at(a, wc, 11), 'q');
  }
  line(...at(22, -3, 12), ...at(22, 3, 12), 'S');
  // Twin canted vertical tail fins (wider & canted outward so S/N read as fins, not poles)
  for (const s of [-1, 1]) {
    for (let z = 5; z <= 17; z++) {
      const t = (z - 5) / 12;
      const bOff = s * (8 + t * (vertical ? 6.5 : 3.5)); // cant outward clearly head-on
      const aLead = -26 - t * 11;
      const aTrail = -43 + t * 5;
      line(...at(aTrail, bOff, z), ...at(aLead, bOff, z), t < 0.15 ? 'I' : 'S', 2);
      if (z >= 10 && z <= 14) line(...at(aTrail + 1, bOff, z), ...at(aLead - 1, bOff, z), z < 12 ? 'T' : 't', 2);
      // Shaded side thickness in head-on view
      if (vertical) dot(...at((aLead + aTrail) / 2, bOff - s, z), 'G');
    }
    // Highlight right on the fin tip (aLead at z=17 is -37, NOT floating at -43!)
    const tipB = s * (8 + (vertical ? 6.5 : 3.5));
    dot(...at(-37, tipB, 17), 'H');
    dot(...at(-38, tipB, 17), 'G');
  }
  // Nose cannon flash (frame 3) and muzzle smoke touching the nose (frame 4)
  const [gx, gy] = at(47, 0, 6);
  if (shot === 3) p.flash(gx, gy, false, 0.9);
  else if (shot === 4) {
    // Muzzle smoke sitting on the nose cannon; a darker rim makes it read against the pale nose in S too.
    const sx = gx + (p.dx ? p.dx * 1 : 0), sy = gy + (view === 4 ? 2 : -1);
    oval(sx, sy, 5, 3, 'S');
    oval(sx + (p.dx ? p.dx : 0), sy - 1, 4, 2, 'n');
    oval(sx + (p.dx ? p.dx : 1), sy - 1, 2, 1, 'H');
  } else if (shot === 5) {
    oval(gx + p.dx * 3, gy - 4, 3, 2, 'G');
    oval(gx + p.dx * 2, gy - 3, 2, 2, 'H');
  } else if (shot === 2) dot(gx, gy, 'V');
}

export function fighterJet(p) {
  if (p.pose !== 'death') { drawJet(p); p.settle(); return; }
  const k = p.death;
  const vertical = p.view === 0 || p.view === 4;
  const sign = p.dx < 0 ? -1 : 1;
  const ang = sign * JET_DEATH.ang[k] * (vertical ? 0.36 : 1);
  const [ex, ey] = crashInto(p, drawJet, ang, JET_DEATH.fall[k], [-40, 0, 51]);
  const [tx, ty] = trailOf(p);
  fireAndSmoke(p, ex, ey, k, tx, ty, 1, vertical ? 4 : 3);
  if (k >= 4) {
    const side = p.dx < 0 ? 1 : -1;
    // Small crumpled angled wingtip/fin shard lying beside the wreck (not a bar row)
    const wx = side * 38;
    shard(p, [[wx - 6, -1], [wx + 5, -1], [wx + 9, -5], [wx + 2, -8], [wx - 4, -5]], 'G', 'S');
    p.line(wx - 2, -5, wx + 6, -5, 'T', 2);
    p.dot(wx + 2, -7, 'H');
    // Second tiny broken flap fragment tucked close on the other side
    const bx = -side * 24;
    shard(p, [[bx - 4, -1], [bx + 3, -1], [bx + 5, -3], [bx - 1, -4]], 'I', 'S');
    wreckDust(p, side, 32);
  }
}

// ---------------------------------------------------------------- stealth_bomber
function drawBomber(p) {
  const { point, line, oval, dot, walk, shot, f } = p;
  const at = (a, b, z) => point(a, b, z + 36);
  const aLE = b => 30 - Math.abs(b) * 0.72;
  const aTE = b => { const x = Math.abs(b); return x < 11 ? -30 + x * 0.5 : x < 15 ? -25 + (x - 11) * 2.4 : x < 30 ? -15.4 - (x - 15) * 0.55 : x < 36 ? -23.65 + (x - 30) * 1.15 : -16.75 + (x - 36) * 0.13; };
  // Wing planform
  for (let b = -54; b <= 54; b++) {
    const le = aLE(b), te = aTE(b);
    if (le - te < 1) continue;
    line(...at(te, b, 2), ...at(le, b, 2), 'G', 2);
    dot(...at(te + .3, b, 3), 'S'); dot(...at(le - .3, b, 3), 'H');
  }
  // Engine humps and intakes
  for (const s of [-1, 1]) {
    for (let a = -14; a <= 8; a++) {
      const b = s * 13, w = Math.round(4 * Math.sqrt(Math.max(0, 1 - Math.pow((a + 3) / 12, 2))));
      line(...at(a, b - w, 4), ...at(a, b + w, 4), 'I', 2 + (w >> 1));
      dot(...at(a, b - 1, 7), 'H'); dot(...at(a, b + w, 4), 'S');
    }
    const [ix, iy] = at(6, s * 13, 4);
    oval(ix, iy, 3, 3, 'q'); oval(ix, iy - 1, 2, 2, 'd');
    const [nx, ny] = at(-15, s * 13, 4);
    oval(nx, ny, 3, 2, 'q');
    if (walk || shot >= 2) for (let i = 1; i <= 2 + ((f + (s > 0 ? 1 : 0)) % 4); i++) {
      const [fx, fy] = at(-16 - i * 2, s * 13, 4);
      oval(fx, fy, 2, 2, i < 2 ? 'O' : 'y'); dot(fx, fy, 'V');
    }
  }
  // Chevron team band near the trailing edge
  for (let b = -44; b <= 44; b++) {
    const ab2 = Math.abs(b);
    const a = ab2 < 11 ? -25 + ab2 * .5 : ab2 < 15 ? -19.5 + (ab2 - 11) * 2.4 : ab2 < 30 ? -9.9 - (ab2 - 15) * .55 : ab2 < 36 ? -18.2 + (ab2 - 30) * 1.15 : -11.3 + (ab2 - 36) * .13;
    if (a < aLE(b) - 1) { dot(...at(a, b, 3), 'T'); if (ab2 < 26) dot(...at(a + 1.2, b, 3), 'u'); if (ab2 > 30) dot(...at(a - 1, b, 3), 't'); }
  }
  // Cockpit glazing
  for (let a = 16; a <= 29; a++) {
    const w = Math.round(3.2 * Math.sqrt(Math.max(0, 1 - Math.pow((a - 22) / 7, 2))));
    if (w) { line(...at(a, -w, 4), ...at(a, w, 4), 'M', 3); dot(...at(a - 1, -w + 1, 5), 'v'); }
    if (a === 20 || a === 24) line(...at(a, -w, 5), ...at(a, w, 5), 'S', 2);
  }
  // Nose sensor windows
  for (const s of [-1, 1]) { dot(...at(27, s * 2, 3), 'y'); const [wx, wy] = at(26, s * 4, 2); dot(wx, wy, 'M'); }
  // Bomb bay and attack
  const [bx, by] = at(-6, 0, 0);
  if (shot >= 2) {
    line(bx - 6, by + 1, bx + 6, by + 1, 'q', 3);
    line(bx - 5, by + 3, bx + 5, by + 3, 'd', 2);
  }
  if (shot === 3) p.flash(bx, by + 4, false, 1.05);
  if (shot >= 2) {
    // The iron bomb drops clear of the wing (reads under the wing in SW, W and NW)
    const drop = [0, 0, 12, 18, 24, 30][shot];
    const [bombX, bombY] = at(-8, 0, -drop);
    oval(bombX, bombY, 2, 4, 'o'); oval(bombX, bombY - 1, 1, 3, 'S'); dot(bombX, bombY - 2, 'H'); dot(bombX, bombY + 3, 'd');
  }
  if (shot >= 4) {
    const [sx, sy] = at(-8, 0, -[0, 0, 12, 18, 24, 30][shot] + 10);
    oval(sx, sy, 4, 3, 'n'); oval(sx - 1, sy - 1, 3, 2, 'H');
  }
}

export function stealthBomber(p) {
  if (p.pose !== 'death') { drawBomber(p); p.settle(); return; }
  const k = p.death;
  const vertical = p.view === 0 || p.view === 4;
  const sign = p.dx < 0 ? -1 : 1;
  const ang = sign * BOMB_DEATH.ang[k] * (vertical ? 0.36 : 1);
  const [ex, ey] = crashInto(p, drawBomber, ang, BOMB_DEATH.fall[k], [-8, 0, 40]);
  const [tx, ty] = trailOf(p);
  fireAndSmoke(p, ex, ey, k, tx, ty, 1.1, vertical ? 4 : 3);
  if (k >= 4) {
    const side = p.dx < 0 ? 1 : -1;
    // Angled torn sawtooth wing corner with chevron paint tucked next to the wreck
    const wx = side * 46;
    shard(p, [[wx - 9, -1], [wx + 7, -1], [wx + 12, -5], [wx + 1, -9], [wx - 6, -4]], 'G', 'S');
    p.line(wx - 4, -5, wx + 6, -6, 'T', 2);
    p.dot(wx + 1, -8, 'H');
    // Small dark engine cowling piece on the opposite flank
    const cx = -side * 34;
    shard(p, [[cx - 5, -1], [cx + 4, -1], [cx + 3, -5], [cx - 3, -4]], 'I', 'd');
    p.dot(cx - 1, -3, 'q');
    wreckDust(p, side, 40);
  }
}

// ---------------------------------------------------------------- autonomous_drone
function drawDrone(p) {
  const { point, line, oval, dot, walk, shot, death, f, dx, dy } = p;
  const lift = death ? [8, 6, 4, 2, 0, 0][death] : 8 + (walk ? [0, 1, 0, -1][f % 4] : f === 2 ? 1 : 0);
  const at = (a, b, z) => point(a, b, z + lift + 24);
  const gnd = (a, b, z = 0) => point(a, b, z + 24);
  const roll = walk ? f : 0;
  // Ground-effect wash only when alive and not rendered inside crashInto (noWash).
  if (!p.noWash) {
    if (!death) {
      for (const [b, r] of [[-17, 6], [17, 6], [0, 7]]) {
        for (let i = 0; i <= 16; i++) {
          const t = i / 16 * Math.PI * 2;
          const a = Math.cos(t) * r, bb = b + Math.sin(t) * Math.max(2, r * 0.42);
          dot(...gnd(a, bb, 0), (Math.floor(i / 2) + (walk ? f : f * 2)) % 6 < 3 ? 'u' : 'T');
        }
      }
      for (const b of [-17, 17]) for (let z = 0; z <= 7; z++) {
        const [wx, wy] = gnd(0, b, z);
        dot(wx, wy, z < 2 ? 'v' : z < 5 ? 'T' : 't');
        if ((z + f) % 2) dot(wx + 1, wy, 't');
      }
    }
  }
  // Repulsor pods (left and right): octagonal rings
  for (const s of [-1, 1]) {
    const [px, py] = at(0, s * 17, 5);
    oval(px, py, 7, 6, 'o'); oval(px, py - 1, 6, 5, 'S'); oval(px, py - 2, 4, 3, 'I'); oval(px, py - 2, 2, 2, 'G');
    for (let k = 0; k < 4; k++) { const a2 = k * Math.PI / 2 + roll * Math.PI / 4; dot(px + Math.round(5 * Math.cos(a2)), py - 1 + Math.round(4 * Math.sin(a2)), 'H'); }
    dot(px, py - 2, shot === 2 ? 'V' : 'u');
    line(px, py + 5, px, py + 8, 'I', 2);
  }
  // Central hull: lozenge with a spine and team band
  for (let a = -14; a <= 14; a += 0.5) {
    const w = Math.round(9 * Math.sqrt(Math.max(0, 1 - Math.pow(a / 15, 2))));
    if (!w) continue;
    line(...at(a, -w, 10), ...at(a, w, 10), 'S', 1);
    line(...at(a, -w, 9), ...at(a, w, 9), 'G', 6);
    line(...at(a, -w + 1, 10), ...at(a, 0, 10), 'H', 2);
    if (a >= -8 && a <= -3) line(...at(a, -w, 9), ...at(a, w, 9), a < -6 ? 't' : 'T', 6);
  }
  // Sensor eye and chin emitter
  const [ex, ey] = at(9, 0, 9);
  oval(ex, ey, 5, 4, 'o'); oval(ex, ey, 4, 3, 'M'); oval(ex, ey, 2, 2, 'T'); oval(ex, ey, 1, 1, shot >= 2 ? 'V' : 'u');
  dot(ex + 1, ey - 2, 'v');
  const [cx, cy] = at(13, 0, 5);
  oval(cx, cy, 3, 3, 'o'); oval(cx, cy, 2, 2, 'M'); dot(cx, cy, shot >= 2 ? 'V' : 'I');
  // Antenna and tail strobe
  const [ax, ay] = at(-12, 0, 12);
  line(ax, ay, ax - 2, ay - 12, 'S'); dot(ax - 2, ay - 13, 'y');
  const [tx, ty] = at(-13, 0, 9);
  oval(tx, ty, 3, 2, 'o'); oval(tx, ty, 2, 1, 'S');
  // Attack: short thin energy beam from the chin emitter
  if (shot === 3) {
    const d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
    for (let i = 3; i <= 16; i++) {
      dot(cx + ux * i, cy + uy * i - 1, i > 13 ? 'V' : 'u');
      dot(cx + ux * i, cy + uy * i + 1, i > 13 ? 'V' : 'u');
      dot(cx + ux * i, cy + uy * i, 'V');
    }
    dot(cx + ux * 17, cy + uy * 17, 'Y');
    p.flash(cx + ux * 3, cy + uy * 3, true, 0.5);
  } else if (shot === 4) p.flash(cx + dx * 2, cy + dy * 2, true, 0.55);
}

export function autonomousDrone(p) {
  if (p.pose !== 'death') { drawDrone(p); p.settle(); return; }
  const k = p.death;
  const vertical = p.view === 0 || p.view === 4;
  const sign = p.dx < 0 ? -1 : 1;
  const ang = sign * DRONE_DEATH.ang[k] * (vertical ? 0.55 : 1);
  const [ex, ey] = crashInto(p, drawDrone, ang, DRONE_DEATH.fall[k], [0, 0, 41]);
  const [tx, ty] = trailOf(p);
  fireAndSmoke(p, ex, ey, k, tx, ty, 0.72, 1);
  if (k >= 4) {
    // Small real drone debris lying beside the wreck (broken thruster ring + bent antenna vane)
    const side = p.dx < 0 ? 1 : -1;
    const vx = side * 20;
    shard(p, [[vx - 4, -1], [vx + 4, -1], [vx + 3, -5], [vx - 2, -6]], 'S', 'd');
    p.dot(vx, -3, 'u'); p.dot(vx - 1, -4, 'H');
    // Bent antenna strut resting beside the hull
    const ax = -side * 16;
    p.line(ax, -1, ax + side * 6, -4, 'S', 1); p.dot(ax + side * 6, -5, 'y');
  }
}
