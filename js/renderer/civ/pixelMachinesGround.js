import { rig, spin, stampSpun } from './pixelMachinesCore.js';
// Era 6-7 ground machines: armoured car, artillery, anti-aircraft gun,
// mechanized infantry carrier, merchant truck and hover cavalry.
// All use the shared machine rig (bottom-anchored, five drawn facings) so the
// lead's pixeMachines.js table can mount them beside the tank and the mech.
import { seatSoldier, crewClip, laySoldierCanvas } from './pixelMachinesCrew.js';

// Shared vertical-view ground helper: returns floor offset + at/bar.
function groundKit(p, L, B, depth0 = 0.62, axle = L) {
  const { point, line } = p;
  const vertical = p.view === 0 || p.view === 4;
  const depth = vertical ? depth0 : 1;
  // Draw with generous headroom above the ground plane, then settle() puts the
  // lowest contact on the bottom row, so nothing is ever cut off by the canvas.
  const floor = 40;
  const at = (a, b, z) => point(a * depth, b, z + floor);
  const bar = (a, b, z, u, v, h, c, w) => line(...at(a, b, z), ...at(u, v, h), c, w);
  return { vertical, depth, floor, at, bar };
}

// Reusable muzzle: straight screen-space barrel with recoil, droop on death and a flash at the tip.
function drawBarrel(p, bx, by, len, opts = {}) {
  const { oval, dot, dx, dy, view, shot, death, vertical } = p;
  const { thick = 2, kickBase = [0, 2, 1, 6, 4, 2], muzzle = true, energy = false, headOn = false, reach = 9 } = opts;
  const kick = Math.round(kickBase[shot] * (vertical ? 1.9 : 1));
  const n = Math.max(6, len - kick);
  const sag = death * (opts.sag ?? 1.4);
  const mx = bx + dx * n + (view === 0 ? sag : view === 4 ? -sag * .4 : 0);
  const my = view === 4 ? by + n * .48 + reach + sag : by + dy * n - n * .09 + (view === 0 ? 0 : sag);
  const draw = () => {
    const thick2 = thick + (headOn && vertical ? 1 : 0); // head-on barrels are drawn thicker so the muzzle reads
    for (let i = 0; i <= n; i += .8) {
      const u = bx + (mx - bx) * i / n, v = by + (my - by) * i / n;
      const ring = i > n - 5 || i < 6 || (opts.ring && i % 14 === 0), r = thick2 + (ring ? 1 : 0);
      oval(u, v, r, r, 'o'); oval(u, v - 1, r - 1, r - 1, ring ? 'I' : 'G'); dot(u, v - r + 1, 'H');
      if (opts.team && i > n - 9) dot(u, v + 1, 'T');
    }
    if (headOn && vertical) { oval(mx, my, 4, 4, 'o'); oval(mx, my, 3, 3, 'I'); oval(mx, my, 2, 2, 'q'); dot(mx, my, 'd'); }
    else if (muzzle && dy >= 0) oval(mx, my, dx === -1 ? 1 : 2, 2, 'q');
    p.flash(mx, my, energy, view === 4 ? .82 : 1);
  };
  return { draw, mx, my };
}

// ---------------------------------------------------------------- armored_car
// Four-wheeled scout car: sloped armoured nose, vision slits, small hand-stamped
// turret with an autocannon, team band down both flanks and a spare wheel.
export function armoredCar(p) {
  const { line, oval, dot, walk, death, f, dx, dy } = p;
  const L = 30, B = 13;
  const { at, bar } = groundKit(p, L, B, .62, 18);
  const roll = walk ? f : 0;
  // wheels
  for (const b of [-B, B]) for (const a of [-18, 18]) {
    if (death >= 3 && b > 0 && a > 0) {
      // front near wheel blown off, lying flat on the ground right under/beside the hub
      const [lx, ly] = at(a + 2, b + 3, 3);
      oval(lx, ly + 1, 7, 3, 'o'); oval(lx, ly + 1, 6, 2, 'd'); oval(lx, ly + 1, 3, 1, 'I'); dot(lx, ly + 1, 'G');
      continue;
    }
    const [wx, wy] = at(a, b, 7);
    if (dx) {
      oval(wx, wy, 7, 7, 'o'); oval(wx, wy, 6, 6, 'd'); oval(wx, wy, 4, 4, 'I'); oval(wx, wy, 2, 2, 'G'); dot(wx, wy, 'k');
      const an = roll * Math.PI / 4 + (a > 0 ? 0 : 1);
      dot(wx + Math.round(4 * Math.cos(an)), wy + Math.round(4 * Math.sin(an)), 'w');
    } else {
      oval(wx, wy, 3, 6, 'o'); oval(wx, wy, 2, 5, 'd');
      for (let j = -4; j <= 4; j += 2) dot(wx, wy + ((j + roll) % 9) - 4, 'I');
    }
  }
  for (const a of [-18, 18]) bar(a, -B + 2, 5, a, B - 2, 5, 'q', 4);
  // hull
  const bob = walk ? [0, 1, 1, 0, 0, 1, 0, -1][f] : f === 2 ? 1 : 0;
  const deck = 21 + bob;
  const noseZ = a => deck - Math.min(11, Math.max(0, a - 16) * .72);
  for (let a = -L; a <= L; a++) {
    const z = noseZ(a);
    bar(a, -B, z, a, B, z, 'S', 6);
    bar(a, -B, z, a, B, z, a > 18 ? 'I' : 'G', 2);
    if (a > 18) { // sloped glacis plate shading
      bar(a, -B + 1, z, a, B - 1, z, 'G', 2); bar(a, -B + 2, z + 1, a, -1, z + 1, 'H', 1);
    }
  }
  for (const b of [-B, B]) {
    bar(-L, b, deck - 3, 26, b, deck - 3, 'o', 7);
    bar(-L + 1, b, deck - 3, 25, b, deck - 3, 'S', 5);
    bar(-L + 2, b, deck - 2, 22, b, deck - 2, 'G', 2);
    // painted team band and panel seams
    bar(-L + 1, b, deck - 4, -20, b, deck - 4, 'T', 3);
    bar(-L + 1, b, deck - 5, -20, b, deck - 5, 't', 1);
    bar(-L + 2, b, deck - 4, -25, b, deck - 4, 'u', 1);
    for (const a of [-12, 0, 12]) bar(a, b, deck - 7, a, b, deck - 2, 'S', 1);
    for (let a = -28; a <= 24; a += 4) { dot(...at(a, b, deck - 3), 'H'); dot(...at(a, b, deck - 7), 'S'); }
    // dirt and mud streaks along the lower flank
    for (let a = -27; a <= 23; a += 6) { const [d1, d2] = at(a, b, deck - 8); dot(d1, d2, 'd'); dot(d1 + 1, d2, 'K'); dot(d1 + 2, d2 + 1, 'd'); }
    // stowage: jerry can and a shovel clamped to the flank
    const [j1, j2] = at(-6, b, deck - 5); oval(j1, j2, 3, 3, 'o'); oval(j1, j2, 2, 2, 'K'); dot(j1, j2 - 2, 'H'); dot(j1 - 1, j2 + 1, 'J');
    bar(2, b, deck - 5, 10, b, deck - 5, 'J', 2); bar(2, b, deck - 6, 10, b, deck - 6, 'j');
    const [sh1, sh2] = at(11, b, deck - 5); oval(sh1, sh2, 2, 3, 'o'); oval(sh1, sh2, 1, 2, 'H');
    bar(8, b, deck - 4, 16, b, deck - 4, 'I', 2);
    bar(10, b, deck - 3, 18, b, deck - 3, 'M'); // vision slit
    if (death >= 3 && b < 0) { bar(-L + 1, b, deck - 3, -L + 8, b, deck - 3, 'q', 5); } // scorched hole
  }
  // team bands across the nose and the rear deck, so S and N carry the colour
  for (const [a0, a1] of [[25, 29], [-29, -25]]) for (let a = a0; a <= a1; a++) {
    const z = noseZ(a);
    bar(a, -B + 2, z + 1, a, B - 2, z + 1, a < 0 ? 't' : 'T', 2);
    bar(a, -B + 5, z + 2, a, B - 5, z + 2, 'u', 1);
  }
  // armour plates, bonnet and front
  for (let a = -26; a <= 8; a += 6) bar(a, -B + 2, deck, a + 4, -B + 2, deck, 'H');
  for (let a = -26; a <= 8; a += 6) bar(a, B - 2, deck, a + 4, B - 2, deck, 'S');
  const [hx, hy] = at(29, -9, deck - 8);
  oval(hx, hy, 2, 2, 'o'); dot(hx, hy, 'y');
  const [h2x, h2y] = at(29, 9, deck - 8);
  oval(h2x, h2y, 2, 2, 'o'); dot(h2x, h2y, 'y');
  if (!dx) for (let j = -8; j <= 8; j += 4) bar(29, j, deck - 10, 29, j, deck - 6, 'd');
  else bar(28, -B + 2, deck - 6, 28, B - 2, deck - 6, 'd', 2);
  // turret
  const [tx, ty] = at(2, 0, deck + 4);
  const tilt = death >= 3 ? 1 : 0;
  oval(tx, ty + 3, 12, 5, 'd');
  oval(tx + tilt, ty, 11, 6, 'o'); oval(tx + tilt, ty - 1, 10, 5, 'S'); oval(tx + tilt - 1, ty - 2, 8, 4, 'G');
  oval(tx + tilt - 2, ty - 3, 5, 2, 'H');
  line(tx - 7 + tilt, ty + 1, tx + 7 + tilt, ty + 1, 'T', 2); line(tx - 4 + tilt, ty - 1, tx + 4 + tilt, ty - 1, 'u');
  oval(tx + 3 + tilt, ty - 3, 3, 2, 'o'); oval(tx + 3 + tilt, ty - 3, 2, 1, 'H');
  line(tx - 8, ty - 7, tx - 10 + death, ty - 16 + death, 'd'); // whip aerial
  const gun = drawBarrel(p, tx + tilt, ty - 1, 30, { thick: 2, sag: 1.4, headOn: true, reach: 4 });
  if (dy < 0) gun.draw();
  if (dy >= 0) gun.draw();
  if (death >= 3) {
    // loose wheel lying on the ground behind
    const [lx, ly] = at(-16, 11, 2);
    oval(lx, ly, 6, 2, 'o'); oval(lx, ly, 5, 1, 'd');
  }
  if (walk) { // dust kicked up behind the rear wheels
    const [dx0, dy0] = at(-32, 0, 1);
    oval(dx0 + (f % 3) - 1, dy0 - 7, 4 + (f % 2), 2, 'n'); oval(dx0 - 1, dy0 - 8, 3, 1, 'H');
  }
  p.burn(tx - 12, ty + 3);
  p.settle();
}

// ---------------------------------------------------------------- artillery
// Heavy towed howitzer: long elevated barrel over a pivoting gun shield, two
// spoked wheels, split trails with spades, and a two-man crew from the real
// foot figures. Recoil and muzzle flash on attack; on death the crew falls,
// the barrel keeps its length and sags, and the breech burns.
export function artillery(p) {
  const { line, oval, dot, walk, shot, death, f, view, dx, dy, pose } = p;
  const L = 36, B = 14;
  const { vertical, at, bar } = groundKit(p, L, B, .62, 8);
  const roll = walk ? f : 0;
  const bob = walk ? [0, 1, 1, 0, 0, 1, 0, -1][f] : f === 2 ? 1 : 0;
  // split trails (two legs splayed to the rear, spade plates on the ground)
  for (const b of [-7, 7]) {
    bar(-8, b, 9, -34, b * 1.4, 1, 'o', 5);
    bar(-8, b, 9, -34, b * 1.4, 1, 'S', 3);
    bar(-8, b, 10, -34, b * 1.4, 2, 'G');
    bar(-36, b * 1.4 - 3, 0, -36, b * 1.4 + 3, 0, 'I', 3);
  }
  bar(-12, 0, 7, 2, 0, 7, 'I', 4);
  // wheels (r = 9, spoked)
  for (const b of [-B, B]) {
    const [wx, wy] = at(6, b, 9);
    if (dx) {
      oval(wx, wy, 9, 9, 'o'); oval(wx, wy, 8, 8, 'S'); oval(wx, wy, 6, 6, 'd'); oval(wx, wy, 4, 4, 'I'); oval(wx, wy, 2, 2, 'G');
      dot(wx, wy, 'k');
      const an = roll * Math.PI / 4;
      for (let k = 0; k < 5; k++) {
        const a2 = an + k * (2 * Math.PI / 5);
        line(wx, wy, wx + Math.round(6 * Math.cos(a2)), wy + Math.round(6 * Math.sin(a2)), 'G');
      }
      dot(wx + Math.round(4 * Math.cos(an + .8)), wy + Math.round(4 * Math.sin(an + .8)), 'w');
    } else {
      oval(wx, wy, 4, 9, 'o'); oval(wx, wy, 3, 8, 'S');
      for (let j = -5; j <= 5; j += 2) line(wx - 1, wy + j, wx + 1, wy + j, 'I');
    }
  }
  // crew behind the shield (bare=true so their rifles don't create stray smoke over the shield in NW attack 4)
  const [clip, cf] = crewClip(pose, f, { death: 'hit' });
  if (death < 2) {
    for (const [ca, b] of [[-14, -9], [-19, 7]]) {
      const [sx, sy] = at(ca, b, 19 + (shot >= 2 ? -1 : 0));
      seatSoldier(p, 'commando', clip, cf, view, sx, sy, 2, true);
    }
  }
  // gun shield (tilted back), shield stripe in team colour
  for (let z = 9; z <= 30; z++) {
    const a = 9 - (z - 9) * .32;
    bar(a, -14, z, a, 14, z, z > 27 ? 'H' : z < 11 ? 'S' : 'G', 2);
  }
  bar(4, 0, 25, 7, 0, 11, 'S', 3);
  for (let z = 14; z <= 26; z++) {
    const a = 9 - (z - 9) * .32 - .8;
    bar(a, -12, z, a, -8, z, z < 19 ? 't' : 'T', 1);
    bar(a, 8, z, a, 12, z, z < 19 ? 't' : 'T', 1);
  }
  // elevating gear + cradle
  bar(-2, -4, 14, 4, -4, 24, 'I', 3); bar(-2, 4, 14, 4, 4, 24, 'I', 3);
  oval(...at(1, 0, 22), 5, 4, 'o'); oval(...at(1, 0, 22), 4, 3, 'I');
  // barrel (44 long, elevated), recoil cylinders beneath
  const [px, py] = at(1, 0, 23 + bob);
  const kick = Math.round([0, 2, 1, 8, 5, 2][shot] * (vertical ? 1.8 : 1));
  const n = 44 - kick;
  const sag = death * 1.5;
  let ux, uy;
  if (view === 4) { ux = -2; uy = -(n * .5) + sag; }
  else { ux = dx * n + (view === 0 ? sag : 0); uy = dy * n * .85 - n * .52 + (view === 0 ? 0 : sag); }
  const drawGun = () => {
    for (let i = 0; i <= n; i += .8) {
      const t = i / n, u = px + ux * t, v = py + uy * t;
      const ring = t > .9 || t < .14 || Math.abs(t - .55) < .03, r = ring ? 4 : 3;
      oval(u, v, r, r, 'o'); oval(u, v - 1, r - 1, r - 1, ring ? 'I' : 'G'); dot(u, v - r + 1, 'H');
      if (t < .6) line(u, v + 3, u + ux * .03, v + 3 + uy * .03, 'S', 2);
    }
    const mx = px + ux, my = py + uy;
    if (dy >= 0) oval(mx, my, dx === -1 ? 2 : 3, 3, 'q');
    if (shot === 4) { oval(mx + dx * 2, my - 2, 4, 3, 'n'); oval(mx + dx, my - 3, 3, 2, 'H'); }
    else p.flash(mx, my, false, view === 4 ? .9 : 1);
  };
  if (dy < 0) drawGun();
  if (dy >= 0) drawGun();
  // recoil recuperator above the breech and the crew's ready rounds
  bar(-2, -2, 29, 8, -2, 26, 'I', 2); bar(-2, 2, 29, 8, 2, 26, 'I', 2);
  for (const a of [[-22, 12], [-25, 13]]) {
    const [sx, sy] = at(a[0], -a[1], 3);
    oval(sx, sy, 3, 3, 'o'); oval(sx, sy - 1, 2, 2, 'Y'); dot(sx, sy - 2, 'z');
  }
  p.burn(px - 16, py + 2);
  // Settle the howitzer FIRST so wheels and trails sit firmly on the ground row!
  p.settle();
  // Then draw fallen crew cleanly beside the trails on the same ground row.
  if (death >= 2) {
    laySoldierCanvas(p, 'commando', view, p.w / 2 - 54, p.h - 2, 0);
    laySoldierCanvas(p, 'commando', view, p.w / 2 + 54, p.h - 2, 0);
  }
}

// ---------------------------------------------------------------- aa_gun
// Twin-barrel anti-aircraft gun on a four-wheel carriage: sloped armoured base
// with rivets, hatches, ammo boxes and outrigger jacks; a rotating mount with
// two long barrels built in the shared 3D projection so they keep pointing the
// way the crew face in every view. Carriage draws back-to-front so NW and N
// have a solid shaded deck and rear armour wall (never black belly showing).
// On death the barrels sag, the dish tips, and the two crew lie beside the gun.
export function aaGun(p) {
  const { line, oval, dot, walk, shot, death, f, view, dx, dy, pose } = p;
  const L = 24, B = 14;
  const { at, bar } = groundKit(p, L, B, .62, 12);
  const roll = walk ? f : 0;
  const bob = walk ? [0, 1, 1, 0, 0, 1, 0, -1][f] : f === 2 ? 1 : 0;
  const deck = 16 + bob;
  // ---- running gear: four wheels, mudguards, axles
  for (const b of [-B, B]) for (const a of [-12, 12]) {
    if (death >= 3 && b > 0 && a > 0) {
      const [lx, ly] = at(a + 2, b + 3, 3);
      oval(lx, ly + 1, 6, 2, 'o'); oval(lx, ly + 1, 5, 1, 'd');
      continue;
    }
    const [wx, wy] = at(a, b, 7);
    if (dx) {
      oval(wx, wy, 7, 7, 'o'); oval(wx, wy, 6, 6, 'd'); oval(wx, wy, 4, 4, 'I'); oval(wx, wy, 2, 2, 'G'); dot(wx, wy, 'k');
      const an = roll * Math.PI / 4 + (a > 0 ? 0 : 1);
      dot(wx + Math.round(4 * Math.cos(an)), wy + Math.round(4 * Math.sin(an)), 'w');
      for (let k = -6; k <= 6; k++) dot(wx + k, wy - 6 - Math.round(2 * Math.sqrt(Math.max(0, 1 - (k / 7) ** 2))), k % 3 ? 'S' : 'G');
    } else {
      oval(wx, wy, 3, 6, 'o'); oval(wx, wy, 2, 5, 'd');
      for (let j = -4; j <= 4; j += 2) dot(wx, wy + ((j + roll) % 9) - 4, 'I');
    }
  }
  for (const a of [-12, 12]) bar(a, -B + 2, 6, a, B - 2, 6, 'q', 4);
  // ---- outrigger jacks with spade feet at the four corners
  for (const a of [-16, 16]) for (const b of [-B, B]) {
    if (death >= 4 && b > 0 && a > 0) continue;
    bar(a, b, 12, a * 1.08, b * 1.12, 2, 'I', 3);
    const [fx, fy] = at(a * 1.08, b * 1.12, 1);
    oval(fx, fy + 1, 3, 2, 'o'); dot(fx, fy + 1, 'S'); dot(fx - 1, fy + 1, 'H');
  }
  // ---- carriage base: sorted back-to-front so NW/N never overwrite deck with dark belly!
  const aFrom = dy < 0 ? 22 : -22, aTo = dy < 0 ? -22 : 22, aStep = dy < 0 ? -0.5 : 0.5;
  for (let a = aFrom; aStep > 0 ? a <= aTo : a >= aTo; a += aStep) {
    const zTop = deck - Math.max(0, Math.abs(a) - 14) * .35;
    bar(a, -B + 1, 8, a, B - 1, 8, 'd', 2);       // dark underside only at z=8
    for (let z = 9; z <= Math.floor(zTop - 1); z++) {
      bar(a, -B + 1, z, a, B - 1, z, z > zTop - 3 ? 'I' : 'S', 1);
    }
    bar(a, -B + 1, zTop, a, B - 1, zTop, 'G', 2);
    bar(a, -B + 2, zTop + 1, a, -2, zTop + 1, 'H', 1);
  }
  // Side armour plates with seams, rivets & team band
  for (const b of [-B + 1, B - 1]) {
    for (let a = -22; a <= 22; a += 0.5) {
      const zTop = deck - Math.max(0, Math.abs(a) - 14) * .35;
      for (let z = 10; z <= zTop; z++) dot(...at(a, b, z), z >= zTop - 1 ? 'H' : z >= zTop - 3 ? 'G' : z > 11 ? 'I' : 'S');
    }
    for (const a of [-18, -4, 10]) bar(a, b, 10, a, b, deck - 2, 'S', 1);
    for (let a = -20; a <= 20; a += 4) { dot(...at(a, b, 10), 'H'); dot(...at(a, b, deck - 2), 'S'); }
    for (let a = -13; a <= -3; a++) { bar(a, b, 12, a, b, 12, 'T', 2); bar(a, b, 11, a, b, 11, 't', 1); dot(...at(a, b, 12), a % 3 === 0 ? 'u' : 'T'); }
    if (death >= 3 && b > 0) { const [hx, hy] = at(-8, b, 12); oval(hx, hy, 5, 3, 'q'); oval(hx, hy, 3, 2, 'd'); }
  }
  // Front glacis (S/SW/W) and shaded rear armour plate (NW/N) — both detailed!
  if (!dx) {
    const faceA = view === 0 ? -22 : 22;
    for (let z = 9; z <= deck; z++) {
      bar(faceA, -B + 1, z, faceA, B - 1, z, z >= deck - 1 ? 'H' : z >= deck - 4 ? 'G' : z > 11 ? 'I' : 'S', 1);
    }
    for (let j = -10; j <= 10; j += 5) { dot(...at(faceA, j, 11), 'H'); dot(...at(faceA, j, deck - 2), 'S'); }
    bar(faceA, -8, 12, faceA, 8, 12, 'T', 2); bar(faceA, -6, 11, faceA, 6, 11, 't', 1); bar(faceA, -3, 12, faceA, 3, 12, 'u', 1);
    if (view === 4) {
      const [lx, ly] = at(faceA, -8, 14); oval(lx, ly, 2, 2, 'o'); dot(lx, ly, 'y');
      const [hx2, hy2] = at(faceA, 8, 14); oval(hx2, hy2, 2, 2, 'o'); dot(hx2, hy2, 'y');
    } else {
      // Rear tool box / hatch in N
      bar(faceA, -5, 14, faceA, 5, 14, 'G', 2); dot(...at(faceA, 0, 14), 'H');
    }
  }
  // Hatch, ammo locker and step
  const [hx, hy] = at(-16, 0, deck + 2);
  oval(hx, hy, 5, 3, 'o'); oval(hx, hy, 4, 2, 'I'); oval(hx - 1, hy - 1, 2, 1, 'H'); dot(hx + 2, hy, 'S');
  for (const s of [-1, 1]) {
    const [ax, ay] = at(-2, s * 8, deck + 3);
    oval(ax, ay, 4, 3, 'o'); oval(ax, ay - 1, 3, 2, 'J'); line(ax - 3, ay - 1, ax + 3, ay - 1, 'K'); dot(ax, ay - 2, 'y');
  }
  // ---- rotating mount
  const [px, py] = at(2, 0, deck + 7);
  oval(px, py + 4, 11, 5, 'd'); oval(px, py + 3, 10, 4, 'I'); oval(px, py + 3, 8, 3, 'G');
  for (let j = -8; j <= 8; j += 4) dot(px + j, py + 3, 'S');
  oval(px, py, 9, 5, 'o'); oval(px, py - 1, 8, 4, 'S'); oval(px - 1, py - 2, 6, 3, 'G'); oval(px - 2, py - 3, 3, 1, 'H');
  line(px - 6, py + 1, px + 6, py + 1, 'T', 2); line(px - 4, py + 2, px + 4, py + 2, 't'); dot(px - 5, py + 1, 'u');
  // Radar dish on mast at back
  const [rx, ry] = at(-16, -10, deck + 13);
  if (death) line(rx, ry + 10, rx - 1 + death * 2, ry - 2 + death, 'S', 2);
  else line(rx, ry + 10, rx, ry - 3, 'S', 2);
  const dishX = rx + (death ? death * 2 : 0), dishY = ry + (death ? death : 0);
  oval(dishX, dishY, 7, 5, 'o'); oval(dishX, dishY, 6, 4, 'H'); oval(dishX - 1, dishY - 1, 4, 2, 'v');
  line(dishX - 5, dishY + 1, dishX + 5, dishY + 1, 'G'); dot(dishX, dishY, 'T'); dot(dishX - 2, dishY - 2, 'V');
  line(dishX + (death >= 3 ? 2 : 0), dishY, dishX + 3 + (death >= 3 ? 2 : 0), dishY - (death >= 3 ? 4 : 8), 'I');
  dot(dishX + 3 + (death >= 3 ? 2 : 0), dishY - (death >= 3 ? 4 : 8), 'T');
  // ---- crew: commando bare figures seated cleanly; on death >= 2 they lie on opposite sides CLEAR of the gun!
  const [clip, cf] = crewClip(pose, f, { death: 'hit' });
  if (death < 2) {
    for (const b of [-11, 11]) {
      const [cx, cy] = at(-1, b, deck + 3);
      seatSoldier(p, 'commando', clip, cf, view, cx, cy, 1, true);
    }
  }
  // ---- twin barrels in shared projection
  const kick = Math.round([0, 2, 1, 8, 5, 2][shot] * (view === 0 || view === 4 ? 1.7 : 1));
  const n = 34 - kick;
  const el = .72, fw = Math.sqrt(1 - el * el);
  const droop = death * .11;
  const bz = deck + 9;
  const drawGuns = () => {
    for (const b of [-5, 5]) {
      const a0 = 3, z0 = bz;
      const a1 = a0 + n * fw, z1 = z0 + Math.max(0.2, el - droop) * n;
      for (let i = 0; i <= n; i += .7) {
        const t = i / n, u = a0 + (a1 - a0) * t, z = z0 + (z1 - z0) * t;
        const [gx2, gy2] = at(u, b, z);
        const ring = t < .1 || t > .9 || Math.abs(t - .5) < .04, r = ring ? 3 : 2;
        oval(gx2, gy2, r, r, 'o'); oval(gx2, gy2 - 1, r - 1, r - 1, ring ? 'I' : 'G'); dot(gx2, gy2 - r + 1, 'H');
      }
      const [gx2, gy2] = at(a1, b, z1);
      if (dy >= 0) oval(gx2, gy2, 3, 3, 'q');
      if (shot >= 2) dot(gx2, gy2, 'V');
      p.flash(gx2, gy2, false, view === 4 ? .8 : .9);
      if (shot > 3) { const [sx2, sy2] = at(a1 + 2, b, z1 + 2); oval(sx2, sy2 - (shot - 3) * 3, 4, 3, 'G'); oval(sx2 - 1, sy2 - (shot - 3) * 3 - 1, 3, 2, 'H'); }
    }
  };
  if (dy < 0) drawGuns();
  if (dy >= 0) drawGuns();
  const [fx, fy] = at(-12, 0, deck + 4);
  p.burn(fx - 4, fy);
  // Settle the carriage FIRST so the wheels/jacks rest on the ground row!
  p.settle();
  // Then draw fallen crew cleanly beside the gun on the same ground row.
  if (death >= 2) {
    laySoldierCanvas(p, 'commando', view, p.w / 2 - 52, p.h - 2, 0);
    laySoldierCanvas(p, 'commando', view, p.w / 2 + 52, p.h - 2, 0);
  }
}

// ---------------------------------------------------------------- merchant_truck
// Covered supply lorry: tall cab with an unarmed civilian driver (commando bare
// figure — no rifle!), wooden cargo boards with a loaded rear, solid arched
// canvas tarp drawn back-to-front so NW stays covered, three axles. Unarmed:
// attack equals idle. On death the cab burns, the tarp tears and the full
// blown-off front tyre lies visibly flat beside the axle.
export function merchantTruck(p) {
  const { line, oval, dot, walk, death, f, view, dx, dy, pose } = p;
  const idleLike = pose === 'attack';
  const pose0 = idleLike ? 'idle' : pose;
  const f0 = idleLike ? f % 4 : f;
  const L = 42, B = 14, cabB = B - 1;
  const { at, bar } = groundKit(p, L, B, .6, 28);
  const roll = walk ? f0 : 0;
  const bob = walk ? [0, 1, 1, 0, 0, 1, 0, -1][f0] : 0;

  // Helper to draw a wheel (used after hull/bumper so the bumper never crosses the wheel!)
  const drawWheel = (a, b) => {
    if (death >= 3 && b > 0 && a === 28) {
      // Full blown-off front tyre lying flat clearly beside the axle (not hidden under the cab!)
      const [lx, ly] = at(a + 3, b + 5, 3);
      oval(lx, ly + 1, 8, 3, 'o'); oval(lx, ly + 1, 7, 2, 'd'); oval(lx, ly + 1, 4, 1, 'I'); dot(lx, ly + 1, 'G');
      return;
    }
    const [wx, wy] = at(a, b, 8);
    if (dx) {
      oval(wx, wy, 8, 8, 'o'); oval(wx, wy, 7, 7, 'd'); oval(wx, wy, 5, 5, 'I'); oval(wx, wy, 2, 2, 'G'); dot(wx, wy, 'k');
      const an = roll * Math.PI / 4 + (a > 0 ? 0 : 1);
      dot(wx + Math.round(4 * Math.cos(an)), wy + Math.round(4 * Math.sin(an)), 'w');
      for (let k = 0; k < 3; k++) { const a2 = roll * Math.PI / 4 + k * Math.PI / 3 + (a > 0 ? 0 : .5); line(wx, wy, wx + Math.round(5 * Math.cos(a2)), wy + Math.round(5 * Math.sin(a2)), 'S'); }
    } else {
      oval(wx, wy, 3, 7, 'o'); oval(wx, wy, 2, 6, 'd');
      for (let j = -5; j <= 5; j += 2) dot(wx, wy + ((j + roll) % 11) - 5, 'I');
    }
  };

  // Axles & far wheels first
  for (const a of [-34, -22, 28]) bar(a, -B + 2, 8, a, B - 2, 8, 'q', 3);
  if (!dx) for (const a of [-34, -22, 28]) drawWheel(a, -B);
  const [sx0, sy0] = at(-10, 0, 13);
  oval(sx0, sy0, 12, 3, 'q'); oval(sx0, sy0, 10, 2, 'd');

  const bed = 18 + bob;
  const arch = a => Math.round(5 * Math.sqrt(Math.max(0, 1 - ((a + 17.5) / 23) ** 2)));

  // ---- Draw cargo bed & cab back-to-front along a so NW never hollows out the tarp!
  const drawCargo = () => {
    const aFrom = dy < 0 ? 5 : -40, aTo = dy < 0 ? -40 : 5, aStep = dy < 0 ? -0.5 : 0.5;
    for (let a = aFrom; aStep > 0 ? a <= aTo : a >= aTo; a += aStep) {
      bar(a, -B, 14, a, B, 14, 'q', 3);
      bar(a, -B, 17, a, B, 17, 'S', 2);
      const zt = bed + 9 + arch(a);
      // Solid wooden side walls + solid canvas tarp shell
      for (let z = 18; z <= zt; z++) {
        let c;
        if (z <= 25) {
          c = z === 25 ? 'H' : (z % 2 ? 'J' : 'j');
          if ((Math.floor(a + 40)) % 9 < 1) c = z >= 24 ? 'H' : 'S';
          if (a >= -30 && a <= -16 && z >= 21 && z <= 23) c = z === 21 ? 't' : (z === 23 ? 'u' : 'T');
          if (death >= 2 && a > -30 && a < -16 && (Math.floor(a + 40)) % 9 >= 2) c = z > 21 ? 'q' : 'd';
        } else {
          const fold = z === bed + 4 + Math.round(2 * Math.sin(a * .5));
          const rib = (Math.floor(a + 40)) % 9 === 0;
          c = z >= zt - 1 ? 'H' : z >= zt - 3 ? 'G' : (fold || rib ? 'S' : (z > 28 ? 'n' : 'I'));
          if (a >= -32 && a <= -12 && z >= 29 && z <= 31) c = z === 29 ? 't' : (Math.floor(a) % 5 < 2 ? 'u' : 'T');
        }
        bar(a, -B, z, a, B, z, c, 1);
      }
      bar(a, -B, zt + 1, a, B, zt + 1, 'H', 1);
    }
    // Rear flap / crates + tail lights (and strong team stripe in N/NW!)
    if (view <= 2) {
      const ztRear = bed + 9 + arch(-40);
      for (let z = 18; z <= ztRear; z++) {
        let c = z <= 25 ? 'K' : (z >= ztRear - 2 ? 'H' : 'n');
        if (z >= 29 && z <= 32) c = z === 29 ? 't' : (z === 32 ? 'u' : 'T');
        if (z >= 21 && z <= 23) c = 'T';
        bar(-40, -B + 1, z, -40, B - 1, z, c, 1);
      }
      // Small wooden crate peeking at the lower rear + warm amber tail lights (NOT white headlights!)
      const [cx2, cy2] = at(-40, -5, bed + 2);
      oval(cx2, cy2, 4, 3, 'o'); oval(cx2, cy2, 3, 2, 'J'); line(cx2 - 2, cy2, cx2 + 2, cy2, 'K');
      for (const b2 of [-11, 11]) { const [lx, ly] = at(-40, b2, bed + 1); dot(lx, ly, 'O'); dot(lx, ly + 1, 'R'); }
    }
    // Tie-down studs on roof
    for (const a of [-34, -22, -8]) { const zt = bed + 9 + arch(a); const [tx2, ty2] = at(a, B, zt); dot(tx2, ty2, 'H'); dot(tx2, ty2 - 1, 'S'); }
  };

  const drawCab = () => {
    const cabTop = 41 + bob;
    const aFrom = dy < 0 ? 38 : 8, aTo = dy < 0 ? 8 : 38, aStep = dy < 0 ? -0.5 : 0.5;
    for (let a = aFrom; aStep > 0 ? a <= aTo : a >= aTo; a += aStep) {
      const zt = a > 31 ? Math.round(cabTop - (a - 31) * 1.2) : cabTop;
      for (let z = 17; z <= zt; z++) {
        const c = z >= zt - 1 ? 'H' : z >= zt - 3 ? 'G' : z > 20 ? 'G' : 'S';
        bar(a, -cabB, z, a, cabB, z, c, 1);
      }
    }
    // Team stripe across upper cab brow (reads clearly from S and N!)
    bar(31, -cabB + 1, cabTop - 2, 31, cabB - 1, cabTop - 2, 'T', 3);
    bar(31, -cabB + 2, cabTop - 1, 31, cabB - 2, cabTop - 1, 'u', 1);
    for (const b of dx ? [cabB] : [-cabB, cabB]) {
      bar(9, b, 17, 38, b, 17, 'S', 2);
      bar(30, b, 17, 30, b, cabTop - 6, 'S', 1);
      bar(12, b, 17, 12, b, cabTop - 4, 'S', 1);
      bar(14, b, 23, 19, b, 23, 'T', 4); bar(14, b, 21, 19, b, 21, 't', 2); bar(15, b, 23, 17, b, 23, 'u');
      bar(14, b, 24, 19, b, 24, 'H', 1);
      oval(...at(22, b, 21), 2, 2, 'o'); dot(...at(22, b, 21), 'H');
      // Mudguard arch above front wheel
      const [fx2, fy2] = at(28, b, 14);
      for (let k = -9; k <= 10; k++) dot(fx2 + k, fy2 - 1 - Math.round(3 * Math.sqrt(Math.max(0, 1 - (k / 11) ** 2))), k % 4 ? 'S' : 'G');
    }
    // Window bay + civilian bare commando driver (NO rifle!)
    const [clip, cf] = crewClip(pose0, f0, { death: 'hit' });
    if (dx) {
      for (let a = 19; a <= 32; a++) for (let z = 28; z <= 37; z++) dot(...at(a, cabB, z), z > 35 ? 'q' : 'M');
      const [wx, wy] = at(23, cabB, 18);
      seatSoldier(p, 'commando', clip, cf, view, wx, wy, 0, true);
      for (let a = 19; a <= 32; a++) { dot(...at(a, cabB, 37), 'S'); dot(...at(a, cabB, 28), 'S'); }
      bar(19, cabB, 28, 32, cabB, 28, 'G', 2);
      bar(25, cabB, 28, 25, cabB, 37, 'S');
    } else if (view === 4) {
      // S view: dark windshield first, then driver, then LOWER grille strictly BELOW z=28 (never over the face!)
      for (let z = 29; z <= 37; z++) { const a = 38 - (z - 29) * 0.5; bar(a, -10, z, a, 10, z, z > 35 ? 'q' : 'M', 2); }
      const [wx, wy] = at(35, 0, 17);
      seatSoldier(p, 'commando', clip, cf, view, wx, wy, 0, true);
      for (const z of [29, 37]) { const a = 38 - (z - 29) * 0.5; bar(a, -10, z, a, 10, z, 'S', 2); }
      // Team badge strip below windshield in S
      bar(38.5, -10, 27, 38.5, 10, 27, 'T', 2);
      bar(38.5, -6, 27, 38.5, 6, 27, 'u', 1);
    }
    // Front grille & bumper & steady headlights ONLY when facing forward (NEVER on the back wall in N!)
    if (view !== 0) {
      if (!dx) for (let j = -9; j <= 9; j += 3) bar(38.5, j, 19, 38.5, j, 25, 'd', 2);
      else bar(38, -cabB, 19, 38, cabB, 19, 'I', 2);
      // Short nose bumper clear of the front wheel tyres
      const bW = dx ? cabB - 1 : 9;
      bar(40, -bW, 18, 40, bW, 18, 'I', 2); bar(40, -bW, 19, 40, bW, 19, 'H');
      for (const b of [-9, 9]) {
        const [lx, ly] = at(40, b, 22 + bob);
        oval(lx, ly, 2, 2, 'o'); oval(lx, ly, 1, 1, 'y');
      }
    }
    const [ex, ey] = at(9, -cabB + 1, 34 + bob);
    line(ex, ey, ex - 1, ey - 9, 'I', 3); dot(ex - 1, ey - 10, 'q');
    if (walk) dot(ex - 2, ey - 13 - (f0 % 2), 'n');
  };

  // Correct back-to-front ordering between cargo bed and cab!
  if (dy < 0) { drawCab(); drawCargo(); }
  else { drawCargo(); drawCab(); }

  // Near wheels drawn LAST so the bumper bar NEVER crosses a front wheel!
  for (const a of [-34, -22, 28]) drawWheel(a, B);

  const [fx, fy] = at(26, 0, 24);
  p.burn(fx - 5, fy - 3);
  if (walk) {
    const [dx0, dy0] = at(-42, 0, 1);
    oval(dx0 + (f0 % 3) - 1, dy0 - 8, 5 + (f0 % 2), 3, 'n'); oval(dx0 - 1, dy0 - 9, 4, 2, 'H');
  }
  p.settle();
}

// ---------------------------------------------------------------- mechanized_infantry
// Tracked armoured carrier with an open roof hatch: two commandos stand in it
// and a third mans the pintle gun. All three use the real bare people figure
// (no sideways rifle in S; the vehicle's pintle gun is the weapon). On death
// the carrier burns and breaks, and the three fallen soldiers lie cleanly on
// the ground beside the wreck — never smeared over the tracks.
export function mechanizedInfantry(p) {
  const { line, oval, dot, walk, shot, death, f, view, dx, dy, pose } = p;
  const L = 34, B = 15;
  const { at, bar } = groundKit(p, L, B, .62, 32);
  const roll = walk ? f : 0;
  // Tracks
  for (const b of [-14, 14]) {
    for (let a = -L; a <= L; a++) {
      const rise = Math.max(0, Math.abs(a) - (L - 6));
      bar(a, b - 4, 11, a, b + 4, 11, 'd', 13 - rise);
    }
    for (let a = -L + 3; a <= L - 3; a += 4) { const pos = a + roll % 4; bar(pos, b - 4, 1, pos, b + 4, 1, 'I'); }
    if (dx) for (let a = -24; a <= 24; a += 12) {
      const [x, y] = at(a, b + 3, 6);
      oval(x, y, 4, 4, 'o'); oval(x, y, 3, 3, 'I'); oval(x, y, 2, 2, 'S'); dot(x, y, 'G');
    }
    for (let z = 3; z <= 11; z++) { const a = (view < 2 ? -1 : 1) * Math.min(L, L - 4 + z); bar(a, b - 4, z, a, b + 4, z, 'SIod'[(z + roll) % 4]); }
    if (death >= 3 && b > 0) bar(-6, b - 4, 11, 4, b + 4, 11, 'q', 4);
  }
  // Hull (sorted back-to-front along a)
  const deck = 20 + (walk ? [0, 1, 1, 0, 0, 1, 0, -1][f] : f === 2 ? 1 : 0);
  const aFrom = dy < 0 ? L : -L, aTo = dy < 0 ? -L : L, aStep = dy < 0 ? -1 : 1;
  for (let a = aFrom; aStep > 0 ? a <= aTo : a >= aTo; a += aStep) {
    const z = deck - Math.max(0, a - 18) * .7 - Math.max(0, -a - 28) * .5;
    bar(a, -B, z, a, B, z, 'S', 7);
    bar(a, -B, z, a, B, z, a > 20 ? 'I' : 'G', 2);
  }
  for (const b of [-B, B]) {
    bar(-L, b, deck - 1, 28, b, deck - 1, 'o', 8);
    for (let a = -L + 2; a < 26; a += 9) {
      if (death >= 3 && a === -5) continue;
      bar(a, b, deck - 1, a + 7, b, deck - 1, a === -23 ? 'T' : 'I', 6);
      bar(a, b, deck - 1, a + 7, b, deck - 1, a === -23 ? 'u' : 'H');
      bar(a, b, deck - 5, a + 7, b, deck - 5, a === -23 ? 't' : 'S', 2);
      dot(...at(a + 3, b, deck - 3), 'H'); dot(...at(a + 6, b, deck - 4), 'k');
    }
    bar(-L, b, deck, 24, b, deck, 'H'); bar(24, b, deck, L, b, deck - 5, 'G', 2);
  }
  // Sloped glacis, driver hatch, lights & rear team band
  bar(24, -12, deck - 2, 34, -12, deck - 8, 'I', 2); bar(24, 12, deck - 2, 34, 12, deck - 8, 'I', 2);
  for (let a = 26; a <= 32; a += 3) bar(a, -11, deck - 3 - (a - 26) * .5, a, 11, deck - 3 - (a - 26) * .5, 'S');
  if (view !== 0) {
    const [hx, hy] = at(32, -9, deck - 12); oval(hx, hy, 2, 2, 'o'); dot(hx, hy, 'y');
    const [h2x, h2y] = at(32, 9, deck - 12); oval(h2x, h2y, 2, 2, 'o'); dot(h2x, h2y, 'y');
  } else {
    bar(-L, -10, deck - 3, -L, 10, deck - 3, 'T', 3); bar(-L, -6, deck - 2, -L, 6, deck - 2, 'u', 1);
  }
  // Roof hatch opening
  const [ox, oy] = at(-7, 0, deck + 1);
  oval(ox, oy, 16, 6, 'o'); oval(ox, oy, 14, 5, 'q'); oval(ox - 1, oy, 12, 4, 'd');
  // Pintle ring on forward roof
  const [gx, gy] = at(15, 0, deck + 2);
  oval(gx, gy + 3, 7, 4, 'd'); oval(gx, gy + 2, 6, 3, 'I');

  // Crew: sorted back-to-front by screen Y so no soldier ever overwrites/squashes another in NW or N!
  const [clip, cf] = crewClip(pose, f, { death: 'hit' });
  if (death < 2) {
    const crew = [
      { kind: 'commando', pos: at(-14, -8, deck + 2) },
      { kind: 'commando', pos: at(-4, 9, deck + 2) },
      { kind: 'commando', pos: at(14, 0, deck + 4) },
    ].sort((u, v) => u.pos[1] - v.pos[1]);
    for (const c of crew) seatSoldier(p, c.kind, clip, cf, view, c.pos[0], c.pos[1], 1, true);
  }

  // Pintle machine gun aimed along facing
  const gun = drawBarrel(p, gx + 2, gy - 7, 26, { thick: 2, sag: 1.6, headOn: true, reach: 8 });
  gun.draw();
  if (shot === 4 && dy < 0) { oval(gun.mx, gun.my - 2, 3, 2, 'n'); oval(gun.mx - 1, gun.my - 3, 2, 1, 'H'); }
  // Antenna & stowage on rear deck
  line(ox + (view < 2 ? -6 : 6), oy - 3, ox + (view < 2 ? -8 : 8) + death * 2, oy - 22 + death * 3, 'd');
  for (const a of [-28, -25]) { const [sx, sy] = at(a, 5, deck + 2); oval(sx, sy, 4, 3, 'o'); oval(sx, sy - 1, 3, 2, 'S'); }
  if (death >= 2) {
    for (const [da, db] of [[-12, 14], [12, 14]]) { const [ex, ey] = at(da, db, 2); oval(ex, ey, 4, 2, 'n'); oval(ex - 1, ey - 1, 2, 1, 'H'); }
  }
  const [fx, fy] = at(-24, 0, deck + 2);
  p.burn(fx - 4, fy);
  // Settle the carrier FIRST so its tracks rest firmly on the ground row!
  p.settle();
  // Then draw fallen crew cleanly on the ground BESIDE the carrier (never smeared over tracks or lifting the hull!).
  if (death >= 2) {
    // Three fallen soldiers side by side on the ground beside the carrier, clear of each other.
    const mid = p.w / 2;
    const spots = [mid - 74, mid + 62, mid + 120];
    for (let i = 0; i < 3; i++) laySoldierCanvas(p, 'commando', view, spots[i], p.h - 2, 0);
  }
}

// ---------------------------------------------------------------- hover_cavalry
// Repulsor skiff: pointed armoured hull resting flush on a solid ribbed rubber
// skirt with a glowing ground-effect rim. A real era-7 commando rides the
// saddle (unarmed pose so there is no sideways rifle in S) and aims the nose
// lance straight forward along the facing. On death the hull tilts as one
// piece, the skirt tears into jagged remnants, the rider falls beside it, and
// the engine burns.
function drawHoverHull(p, drop, torn) {
  const { line, oval, dot, walk, shot, death, f, view, dy, pose } = p;
  const L = 26, B = 13;
  const { at } = groundKit(p, L, B, .62, 26);
  const bob = death ? 0 : (walk ? [0, 1, 1, 0, 0, 1, 0, -1][f] : f === 2 ? 1 : 0);
  const lift = 6 - drop + bob;
  const up = (a, b, z) => at(a, b, z + 6 + lift);
  const uline = (a, b, z, u, v, h, c, w) => line(...up(a, b, z), ...up(u, v, h), c, w);
  const halfW = a => Math.round(B * Math.sqrt(Math.max(0, 1 - Math.pow((a - 2) / 28, 2))));
  const glow = shift => torn
    ? (death < 2 ? (shift % 3 === 0 ? 't' : 'd') : 'q')
    : ((Math.floor((f * 2 + shift) / 3)) % 4 < 2 ? 'u' : 'T');

  // ---- solid ribbed skirt extending smoothly from the ground rim up into the hull belly
  // The ground edge does not bob: settle() would otherwise cancel the hull's bob.
  const skirtTop = 3 - bob, skirtBot = 3 + Math.max(2, lift + 2);
  for (let a = -23; a <= 24; a += 0.5) {
    const w = Math.round(halfW(a) * 0.9);
    if (w < 1) continue;
    // Torn skirt has jagged gaps along the bottom on death >= 2
    const rip = torn && death >= 2 ? ((Math.round(a + 30) % 11 < 4) ? 3 : (Math.round(a + 30) % 7 < 2 ? 2 : 0)) : 0;
    const zBot = Math.max(skirtTop, skirtBot - rip);
    for (let z = skirtTop; z <= zBot; z++) {
      const t = (z - skirtTop) / Math.max(1, skirtBot - skirtTop);
      const rib = (Math.floor(a + 26) % 5 < 2);
      let c = z === zBot ? glow(Math.round(a)) : (t > 0.72 ? 'S' : (rib ? 'd' : 'q'));
      if (z === zBot - 1 && !torn && (Math.floor(a + 26) % 4 < 2)) c = glow(Math.round(a) + 1);
      line(...up(a, -w, z), ...up(a, w, z), c, 1);
    }
    for (const b of [-w, w]) dot(...up(a, b, zBot), glow(Math.round(a) + 2));
    // Soft glow wash clinging tightly to the skirt bottom (never detached discs below!)
    if (!torn && (Math.round(a * 2) % 6 === 0)) {
      const [gx, gy] = up(a, (view === 2 ? 0 : (view <= 1 ? -w : w)), zBot + 0.5);
      dot(gx, gy, (f + Math.round(a)) % 3 ? 'n' : 'u');
      dot(gx + (f % 2), gy + 1, 'H');
    }
  }

  // ---- hull: dense sampling (a += 0.5) eliminates any checker pattern in SW / NW!
  const hullZ = a => 14 - (a > 18 ? (a - 18) * .4 : 0);
  // First pass: dark underside & solid side walls
  for (let a = -L; a <= L; a += 0.5) {
    const w = halfW(a);
    if (w < 1) continue;
    const z = hullZ(a);
    for (let zz = Math.floor(z - 5); zz <= Math.floor(z - 1); zz++) {
      const sideC = zz >= z - 2 ? 'G' : zz >= z - 4 ? 'I' : 'S';
      line(...up(a, -w, zz), ...up(a, w, zz), sideC, 1);
    }
  }
  // Second pass: clean top deck + highlights + team bands
  for (let a = -L; a <= L; a += 0.5) {
    const w = halfW(a);
    if (w < 1) continue;
    const z = hullZ(a);
    let deckC = a > 19 ? 'I' : 'G';
    if (a >= 13 && a <= 19) deckC = a < 16 ? 't' : 'T'; // nose team band (reads from S and N)
    if (a >= -20 && a <= -15) deckC = a < -17.5 ? 't' : 'T'; // rear deck team band (reads from N)
    uline(a, -w, z, a, w, z, deckC, 2);
    if (w >= 3) uline(a, -w + 1, z, a, -1, z, (deckC === 'T' || deckC === 't') ? 'u' : 'H', 1);
    // Crisp side trim & flank team panel
    if (a >= -14 && a <= -2) {
      for (const s of [-1, 1]) {
        dot(...up(a, s * w, z - 2), 'T');
        dot(...up(a, s * w, z - 3), 't');
        dot(...up(a, s * w, z - 1), 'u');
      }
    }
  }
  // Panel seam line across mid-hull
  for (const a of [-12, 4]) {
    const w = halfW(a);
    if (w >= 2) uline(a, -w, hullZ(a), a, w, hullZ(a), 'S', 1);
  }
  // Saddle fairing & cushion
  for (let a = -12; a <= 1; a += 0.5) {
    const w = Math.max(4, halfW(a) - 4);
    uline(a, -w, 15, a, w, 15, a < -9 ? 'I' : 'S', 2);
    uline(a, -w + 1, 16, a, w - 1, 16, 'G', 1);
  }
  oval(...up(-11, 0, 18), 6, 4, 'o'); oval(...up(-11, 0, 18), 5, 3, 'S'); oval(...up(-11, 0, 19), 3, 1, 'G');

  // ---- rider: real commando figure with bare=true (no sideways rifle!)
  if (!torn || death <= 1) {
    const [clip, cf] = crewClip(pose, f, { death: 'hit' });
    const [rx, ry] = up(-5, 0, 22);
    seatSoldier(p, 'commando', clip, cf, view, rx, ry, 1, true);
  }

  // ---- nose lance turret pointing along the facing
  const [bx, by] = up(9, 0, 18);
  oval(bx, by + 2, 6, 4, 'd'); oval(bx, by + 1, 5, 3, 'I'); oval(bx - 1, by, 3, 2, 'G');
  oval(bx, by + 3, 5, 2, 'T');
  const vertical = view === 0 || view === 4;
  const kick = Math.round([0, 2, 1, 7, 4, 2][shot] * (vertical ? 1.5 : 1));
  const n = 23 - kick;
  let [mx, my] = at(9 + n, 0, 17 + n * .05 + 6 + lift);
  if (view === 4) {
    const [, ty0] = at(L - 1, 0, 9 + 6 + lift);
    mx = bx; my = ty0 - 2; // stays above the bow & hull rim, beam fires forward
  }
  const drawLance = () => {
    for (let i = 0; i <= n; i += .7) {
      const t = i / n, u = bx + (mx - bx) * t, v = by - 1 + (my - by + 1) * t;
      const ring = t > .86 || t < .16, r = ring ? 3 : 2;
      oval(u, v, r, r, 'o'); oval(u, v - 1, r - 1, r - 1, ring ? 'I' : 'G'); dot(u, v - r + 1, 'H');
    }
    if (dy >= 0) oval(mx, my, 2, 2, 'q');
    if (shot >= 2) dot(mx, my, 'V');
    p.flash(mx, my, true, view === 4 ? .75 : .9);
  };
  if (dy < 0) drawLance();
  if (dy >= 0) drawLance();
  // Short forward energy beam along the lance (never dipping into the ground!)
  if (shot === 3 && !torn) {
    let ux, uy;
    if (view === 4) { ux = 0; uy = 0.25; } // forward toward viewer, level
    else if (view === 0) { ux = 0; uy = -1; }
    else { const ddx = mx - bx, ddy = my - by + 1, d = Math.hypot(ddx, ddy) || 1; ux = ddx / d; uy = ddy / d; }
    const bl = view === 4 ? 5 : 13;
    for (let i = 2; i <= bl; i++) {
      dot(mx + ux * i, my + uy * i - 1, i > bl - 3 ? 'V' : 'u');
      dot(mx + ux * i, my + uy * i, 'V');
      dot(mx + ux * i, my + uy * i + 1, i > bl - 3 ? 'V' : 'u');
    }
    oval(mx + ux * 3, my + uy * 3, 2, 2, 'u'); oval(mx + ux * 3, my + uy * 3, 1, 1, 'V');
  } else if (shot === 4 && !torn) {
    oval(mx + (p.dx ? p.dx * 2 : 0), my - 1, 3, 2, 'n');
    oval(mx + (p.dx ? p.dx * 2 : 1), my - 2, 2, 1, 'H');
  }
  return up(-10, 0, 16);
}

export function hoverCavalry(p) {
  if (p.pose !== 'death') {
    drawHoverHull(p, 0, false);
    p.settle();
    return;
  }
  const { w, h, f, view, dx } = p;
  if (f === 0) {
    // The hit frame: rider and bike stay in their idle place and only start to tilt.
    const hit = rig(w, h, 'idle', 0, view);
    drawHoverHull(hit, 0, false);
    hit.settle();
    stampSpun(p, spin(hit, dx < 0 ? -0.05 : 0.05, w / 2, h - 2, 0, 2), 0, 0);
    p.settle();
    return;
  }
  const drop = [0, 1, 3, 5, 6, 6][f];
  const tilt = [0, 0.07, 0.16, 0.23, 0.27, 0.30][f] * (dx < 0 ? -1 : 1);
  // Draw the hull into a scratch rig and tilt it as one solid piece (no clipping).
  // Death 1 still carries the rider and an (almost) whole skirt, so nothing jumps.
  const t = rig(w, h, 'death', f, view);
  drawHoverHull(t, drop, f >= 2);
  t.settle();
  const px = w / 2, py = Math.round(h * 0.72);
  const pad = 40;
  const turned = spin(t, tilt, px, py, pad);
  const { minX, maxX, minY, maxY } = turned;
  const room = f >= 2 ? 22 : 0;
  let sx = -pad + (dx < 0 ? room : -room);
  if (maxX + sx > w - 6) sx = w - 6 - maxX;
  if (minX + sx < 5) sx = 5 - minX;
  let sy = (h - 2) - maxY;
  if (minY + sy < 4) sy += 4 - (minY + sy);
  stampSpun(p, turned, sx, sy);
  // Shift the hull slightly off-center so the fallen rider lies cleanly beside it.
  const hullMidX = (minX + maxX) / 2 + sx;
  const hullTopY = minY + sy;
  const hullBotY = maxY + sy;
  // Torn skirt rubber flap crumpled on the ground beside the wreck
  if (f >= 2) {
    const side = dx < 0 ? -1 : 1;
    const fx = Math.round(hullMidX - w / 2 + side * 12);
    p.oval(fx, -2, 5, 2, 'd'); p.line(fx - 4, -3, fx + 3, -2, 'q', 2); p.dot(fx + 1, -3, 'S');
  }
  // Fallen rider lies beside the wreck from frame 2 on; frame 1 still carries him on the bike.
  if (f >= 2) {
    const side = dx < 0 ? -1 : 1;
    const offset = dx ? 46 : 36;
    const rx = Math.max(24, Math.min(w - 25, hullMidX + side * offset));
    laySoldierCanvas(p, 'commando', view, rx, h - 2, 0);
  }
  // Fire and smoke sit directly on the tilted hull top (never floating in mid-air!)
  const fx0 = Math.round(hullMidX - w / 2 - (dx ? 6 : 0));
  const fy0 = Math.round(((hullTopY + hullBotY) * 0.5 - 3) - (h - 2));
  p.burn(fx0, fy0);
  p.settle();
}
