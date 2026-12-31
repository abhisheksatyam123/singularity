// Era 2-5 mounted riders built with the approved pilot method:
// real upper bodies from js/renderer/civ/people/ at full foot-unit scale,
// hand-shaded mounts, bent riding legs, fixed bottom ground row across ALL clips,
// persistent weapons in death, zero fixed bright red, team colour in all 8 dirs.
//
// Units: camel_rider, camel_archer, war_elephant (Era 2);
//        cavalry, hussar, paladin (Era 3);
//        dragoon (Era 4); mounted_rifleman (Era 5).
import { crewArmed, crewDress, RIG_CREW } from './mountedCrew.js';
import { gaitState, seatOnRow } from './pixelMountedCore.js';
import {
  makeGrid, drawMountedPilotUnit, drawHorseLeg, drawRidingLegs, drawArcherBlanket,
  drawKiteShield, extractPeopleUpper, VIEW_NAMES, DEATH_T, PILOT_GROUND_ROW,
} from './pixelMountedPilot.js';

const GROUND = PILOT_GROUND_ROW;
const ELEPHANT_GROUND = 114;

// Shared leg/boot shading ramps (strictly from mountedPalette / ERA_INK)
const LEG_MAIL = { lit: 'N', mid: 'i', shade: 'I', bootLit: 'r', bootMid: 'm', bootShade: 'h' };
const LEG_PLATE = { lit: 'v', mid: 'N', shade: 'I', bootLit: 'N', bootMid: 'I', bootShade: 'i' };
const LEG_DESERT = { lit: 'w', mid: 'H', shade: 'G', bootLit: 'r', bootMid: 'm', bootShade: 'h' };
const LEG_COAT = { lit: 'u', mid: 'T', shade: 't', bootLit: 'k', bootMid: 'd', bootShade: 'Q' };
const CAMEL_SAND = { lit: 'l', mid: 's', shade: 'b', deep: 'r' };

// Helper: guarantee at least one supporting hoof hits groundY during walk/idle
function groundClampedGait(kind, pose, f) {
  const g = gaitState(kind, pose, f);
  if (pose === 'walk') {
    const minLift = Math.min(...g.legs.map((l) => l.lift));
    g.legs = g.legs.map((l) => ({ fwd: l.fwd, lift: l.lift - minLift }));
  }
  return g;
}

// Helper: stamp real people upper body with optional palette remap (e.g. tunic swaps)
function stampUpper(pic, ox, oy, upper, remap = null) {
  pic.stampRowsClip(ox, oy, upper.rows, upper.maxRow, remap);
}

// Draw a curved desert spear (kept visible across attack & death!)
function drawSpear(pic, hx, hy, view, pose, f, { gold = false, long = false } = {}) {
  const { line, poly, addFx } = pic;
  const lenF = long ? 30 : 25;
  const lenB = long ? 18 : 14;
  const thrust = pose === 'attack' ? [0, 4, 7, -5, -13, -4][f] : 0;
  const tilt = pose === 'attack' ? [-4, -1, 2, 1, 0, -3][f] : (pose === 'walk' ? -5 : -10);
  let bx = hx + lenB, by = hy - tilt * 0.35;
  let tx = hx - lenF + thrust, ty = hy + tilt;
  if (view === 4) {
    // S: spear held upright, tip above the rider; on the thrust it drives down at the enemy in front
    bx = hx; by = hy + 10;
    tx = hx; ty = pose === 'attack' ? hy - 20 + [0, -4, -6, 2, 16, -2][f] : hy - 24;
  } else if (view === 0) {
    bx = hx; by = hy + 9;
    tx = hx; ty = hy - 22 + thrust * 0.3;
  } else if (view === 1) {
    tx = hx - (lenF - 5) + thrust; ty = hy + tilt - 6;
  } else if (view === 3) {
    tx = hx - (lenF - 3) + thrust; ty = hy + tilt + 6;
  }
  line(bx, by, tx, ty, 'm', 2);
  line(bx, by - 1, tx, ty - 1, 'b', 1);
  const dx = tx - bx, dy = ty - by;
  const d = Math.hypot(dx, dy) || 1;
  const px = tx + (dx / d) * 6, py = ty + (dy / d) * 6;
  line(tx, ty, px, py, 'V', 2);
  if (gold && view !== 0 && view !== 4) {
    const fx = bx + dx * 0.78, fy = by + dy * 0.78;
    poly([[fx, fy], [fx + 8, fy + 2], [fx + 6, fy + 4], [fx + 9, fy + 6], [fx + 1, fy + 4]], 'T', 'y');
  } else if (gold) {
    // N/S: team pennant hanging from the shaft just below the head
    const fx = tx + (view === 0 ? 2 : -2), fy = ty + 4;
    poly([[fx, fy], [fx + 9, fy + 1], [fx + 7, fy + 4], [fx + 10, fy + 7], [fx, fy + 8]], 'T', 'u');
    line(fx + 1, fy + 2, fx + 7, fy + 2, 't', 1);
  }
  if (pose === 'attack' && f === 4) {
    addFx((fx) => {
      fx.line(px, py, px + (dx / d) * 5, py + (dy / d) * 5, 'V');
      fx.put(px + (dx / d) * 3, py + (dy / d) * 2 - 1, 'U');
      fx.put(px + (dx / d) * 3, py + (dy / d) * 2 + 1, 'U');
    });
  }
}

// Draw a curved cavalry sabre (hussar) or heavy broadsword (paladin)
function drawBlade(pic, hx, hy, view, pose, f, { broad = false } = {}) {
  const { line, disc, addFx } = pic;
  const swing = pose === 'attack'
    ? [
      { dx: -9, dy: -16 },
      { dx: 8, dy: -22 },
      { dx: 12, dy: -24 },
      { dx: -16, dy: -12 },
      { dx: -22, dy: 6 },
      { dx: -13, dy: -6 },
    ][f]
    : { dx: -8, dy: -16 };
  let tx = hx + swing.dx, ty = hy + swing.dy;
  if (view === 4) {
    tx = hx - (pose === 'attack' && f === 4 ? 10 : 4);
    ty = hy + (pose === 'attack' && f === 4 ? 12 : -18);
  } else if (view === 0) {
    tx = hx + 5;
    ty = hy - (pose === 'attack' && f === 4 ? 8 : 19);
  }
  const mx = (hx + tx) / 2 - (broad ? 0 : 2);
  const my = (hy + ty) / 2 - (broad ? 0 : 2);
  disc(hx, hy, 2.2, 2.2, 'y', 'U', 'z');
  if (broad) {
    line(hx - 2, hy - 1, hx + 2, hy + 1, 'y', 2);
    line(hx, hy, tx, ty, 'N', 3);
    line(hx, hy, tx, ty, 'V', 1);
  } else {
    line(hx, hy, mx, my, 'N', 2);
    line(mx, my, tx, ty, 'V', 2);
  }
  if (pose === 'attack' && (f === 3 || f === 4) && view !== 0) {
    addFx((fx) => {
      const cx0 = view === 4 ? hx - 2 : hx - 12;
      fx.line(cx0 + 6, hy - 20, tx - 3, ty + 2, 'V');
      fx.line(cx0 + 4, hy - 16, tx - 2, ty + 4, 'U');
    });
  }
}

// Draw hussar sweeping white feathered wings mounted cleanly behind the saddle!
function drawHussarWings(pic, cx, seatY, view, pose, f, fall = 0) {
  const { poly, line, bone } = pic;
  const bob = pose === 'walk' ? Math.round(Math.sin((f / 8) * Math.PI * 2)) : 0;
  const baseY = seatY - 3;
  if (fall > 0.2) {
    // Wings fold and rest on the fallen rider / ground — NEVER vanish!
    const x0 = cx + 6 + Math.round(fall * 14);
    const y0 = Math.min(GROUND - 8, baseY + Math.round(fall * 20));
    bone(x0, y0, x0 + 16, y0 - 8, 2.2, 1.5, 'm', 'r', 'h');
    poly([
      [x0 + 2, y0 - 2], [x0 + 10, y0 - 14], [x0 + 17, y0 - 12],
      [x0 + 23, y0 - 4], [x0 + 18, y0 + 1], [x0 + 4, y0 + 2],
    ], (x, y) => ((x + y) % 4 === 0 ? 'H' : 'W'), 'G');
    for (let k = 0; k < 4; k++) line(x0 + 6 + k * 3, y0 - 2 - k * 2, x0 + 12 + k * 3, y0 - 8 - k, 'G', 1);
    return;
  }
  const sides = view === 0 || view === 4 ? [-1, 1] : [1];
  for (const s of sides) {
    const xOff = view === 0 || view === 4 ? s * 6 : 6;
    const bx = cx + xOff;
    const spread = view === 0 || view === 4 ? s * 5 : 10;
    const topX = bx + spread;
    const topY = baseY - 34 + bob;
    // Wooden curved wing frame
    bone(bx, baseY, topX, topY, 2.0, 1.2, 'r', 'm', 'h');
    // Feather fan (crisp white ivory + slate quill ribs!)
    const pts = [
      [bx + (s > 0 ? 1 : -1), baseY - 1],
      [bx + spread * 0.45, baseY - 16 + bob],
      [topX + (s > 0 ? 2 : -2), topY],
      [topX + (s > 0 ? 7 : -7), topY + 6],
      [bx + spread * 0.8 + (s > 0 ? 5 : -5), baseY - 14 + bob],
      [bx + (s > 0 ? 6 : -6), baseY - 2],
    ];
    poly(pts, (x, y) => ((x + y) % 4 === 0 ? 'N' : 'W'), 'G');
    // Team pennant rib near wing top
    line(bx + spread * 0.55, baseY - 18 + bob, topX + (s > 0 ? 3 : -3), topY + 5, 'T', 1);
  }
}

// Draw turban wrap over rider's head (camel units)
function drawTurban(pic, hx, hy, view) {
  const { disc, line } = pic;
  disc(hx, hy - 2, 5.2, 3.6, 'T', 'u', 't');
  disc(hx, hy - 4, 3.6, 2.2, 'w', 'W', 'H');
  line(hx - 4, hy - 2, hx + 4, hy - 2, 'y', 1);
  if (view !== 4) {
    line(hx + 3, hy - 1, hx + 8, hy + 4, 'T', 2);
    line(hx + 4, hy, hx + 8, hy + 5, 'u', 1);
  }
}

// Draw a muzzle-loaded carbine (dragoon) or long rifle with bayonet (mounted_rifleman)
// plus muzzle-anchored flash, smoke and recoil. Contact frame = 3.
function drawMountedGun(pic, hx, hy, view, pose, f, { rifle = false } = {}) {
  const { line, disc, addFx } = pic;
  const barrelLen = rifle ? 27 : 18;
  const fire = pose === 'attack';
  const recoil = fire && f === 3 ? 3 : fire && f === 4 ? 2 : fire && f === 5 ? 1 : 0;
  const aimUp = fire ? [5, 2, 0, -2, 1, 4][f] : 2;
  const gx = hx - 2, gy = hy; // grip
  let bx = hx + 8, by = hy + 5;
  let mx = hx - barrelLen, my = hy - aimUp;
  if (view === 4) {
    bx = hx + 1; by = hy + 3;
    mx = hx + 1; my = hy + (fire ? 15 : 12);
  } else if (view === 0) {
    // Rear view: gun held up over the right shoulder, angled forward toward the centre
    bx = hx + 6; by = hy + 7;
    mx = hx + 1; my = hy - (rifle ? 20 : 16) + aimUp;
  } else if (view === 1) {
    bx = hx + 8; by = hy + 6;
    mx = hx - barrelLen + 4; my = hy - aimUp - 6;
  } else if (view === 3) {
    bx = hx + 8; by = hy + 4;
    mx = hx - barrelLen + 3; my = hy - aimUp + 5;
  }
  // recoil pulls the muzzle back toward the grip
  mx += Math.sign(gx - mx) * recoil;
  my += Math.sign(gy - my) * recoil * 0.8;

  // Wooden stock + butt plate
  line(bx, by, gx, gy, 'm', 3);
  line(bx, by - 1, gx, gy - 1, 'r', 1);
  line(bx - (view === 4 || view === 0 ? 0 : 1), by - 1, bx - (view === 4 || view === 0 ? 0 : 1), by + 2, 'Q', 2);
  // Steel barrel + brass band
  line(gx, gy, mx, my, 'i', 2);
  line(gx, gy - 1, mx, my - 1, 'N', 1);
  const dx = mx - gx, dy = my - gy;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  disc(gx + dx * 0.35, gy + dy * 0.35 - 0.5, 1.6, 1.6, 'y', 'Y', 'z');
  // Bayonet for the long rifle: a thin bright spike past the muzzle
  if (rifle) {
    line(mx, my, mx + ux * 7, my + uy * 7, 'N', 1);
    line(mx, my - 1, mx + ux * 6, my + uy * 6 - 1, 'V', 1);
    line(mx, my + 1, mx + ux * 6, my + uy * 6 + 1, 'n', 1);
  }
  // Muzzle flash (contact frame 3), anchored exactly at the muzzle; smoke 4-5
  if (fire && f === 3) {
    addFx((fx) => {
      const px = mx + ux * 2, py = my + uy * 2;
      // hot core at the muzzle
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
        if (i * i + j * j <= 5) fx.put(px + i, py + j, i * i + j * j < 2 ? 'V' : 'U');
      }
      // forward flame burst
      fx.line(px, py, px + ux * 9, py + uy * 9, 'O', 2);
      fx.line(px, py, px + ux * 7, py + uy * 7, 'U', 1);
      fx.put(Math.round(px + ux * 10), Math.round(py + uy * 10), 'f');
      fx.line(Math.round(px + ux * 3), Math.round(py + uy * 3), Math.round(px + ux * 3 - uy * 4), Math.round(py + uy * 3 + ux * 4), 'y');
      fx.line(Math.round(px + ux * 3), Math.round(py + uy * 3), Math.round(px + ux * 3 + uy * 4), Math.round(py + uy * 3 - ux * 4), 'O');
    });
  } else if (fire && (f === 4 || f === 5)) {
    const rad = f === 4 ? 4 : 3;
    const sx = mx + ux * (f === 4 ? 5 : 8);
    const sy = my + uy * (f === 4 ? 5 : 8) - (f === 4 ? 2 : 5);
    addFx((fx) => {
      for (let j = -rad; j <= rad; j++) {
        for (let i = -rad; i <= rad; i++) {
          if (i * i + j * j <= rad * rad) {
            fx.put(sx + i, sy + j, j < -(rad - 2) ? 'V' : (i + j) % 2 === 0 ? 'n' : 'N');
          }
        }
      }
      // lingering wisp still touching the muzzle
      fx.put(mx + ux * 2, my + uy * 2, 'n');
      fx.put(mx + ux * 3 + 1, my + uy * 3 - 1, 'N');
    });
  }
}

// ---------------------------------------------------------------- Camel & Elephant Rig
function drawDesertMount(typeId, pose, f, view, outfit) {
  const armed = crewArmed(outfit);
  const { kind: rKind } = RIG_CREW[typeId];
  const rOutfit = crewDress(typeId, outfit);
  const elephant = typeId === 'war_elephant';
  const archer = typeId === 'camel_archer';
  const W = elephant ? 168 : 156;
  const H = elephant ? 124 : 96;
  const cx = Math.floor(W / 2);
  const groundY = elephant ? ELEPHANT_GROUND : GROUND;
  const pic = makeGrid(W, H);
  const { line, disc, bone, put, poly, stampRot, addFx } = pic;
  const dir = VIEW_NAMES[view];
  const fall = pose === 'death' ? DEATH_T[f] : 0;
  const g = groundClampedGait(elephant ? 'elephant' : 'camel', pose, f);
  const scale = [0, 0.75, 1.0, 0.80, 0][view];
  const w = Math.round((elephant ? 22 : 16) * scale);
  const bodyY = Math.round(groundY - (elephant ? 36 : 30) + g.bob * (1 - fall) + fall * (elephant ? 20 : 17));
  const seatY = bodyY - (elephant ? 18 : 13);
  const col = elephant ? ['N', 'n', 'I'] : ['l', 's', 'b'];
  const reach = pose === 'attack' ? [0, -2, -4, 1, 8, 3][f] : 0;

  // Tail
  if (view !== 4 || fall > 0.2) {
    const rumpX = cx + (scale ? w : 0);
    const tailX = rumpX + (scale ? (elephant ? 9 : 7) : 0) + Math.round(g.roll * 2.5);
    const tailY = Math.min(groundY - 4, bodyY + (elephant ? 16 : 12));
    bone(rumpX, bodyY, tailX, tailY, elephant ? 1.8 : 1.9, 1.2, ...col);
    disc(tailX, tailY + 1, elephant ? 2.0 : 2.2, 2.5, 'm', 'r', 'h');
  }

  // Draw FAR legs behind barrel first
  const drawLeg = (i, far) => {
    const front = i < 2;
    const leg = g.legs[i];
    const hipX = cx + (scale ? (front ? -1 : 1) * (w - (elephant ? 4 : 3)) : (far ? -1 : 1) * (elephant ? 10 : 6));
    const footX = hipX + Math.round(leg.fwd * (1 - fall) * (scale || 0.28) + (front ? -8 : 8) * fall);
    const footY = groundY - (fall > 0.5 ? 0 : Math.round(leg.lift * (1 - fall)));
    if (elephant) {
      const kneeX = hipX + (footX - hipX) * 0.35;
      const tone = far ? ['n', 'I', 'S'] : col;
      bone(hipX, bodyY + 4, kneeX, bodyY + 16 - fall * 6, 7.2, 5.2, ...tone);
      bone(kneeX, bodyY + 16 - fall * 6, footX, footY - 4, 5.4, 4.4, ...tone);
      disc(footX, footY - 3, 5.2, 3.0, tone[1], tone[0], tone[2]);
      for (let a = -3; a <= 3; a += 2) line(footX + a, footY - 2, footX + a, footY, 'H');
    } else {
      // Wide padded camel foot on groundY!
      drawHorseLeg(pic, hipX, bodyY + 3, footX, footY, front, far, CAMEL_SAND);
    }
  };
  for (let i = 0; i < 4; i++) if (i % 2 === 0) drawLeg(i, true);

  // Barrel & camel hump!
  disc(cx, bodyY, w + (elephant ? 9 : 6), elephant ? 16 : 9, col[1], col[0], col[2]);
  if (!elephant) {
    disc(cx + (scale ? 3 : 0), bodyY - 7, scale ? 9 : 7, 8, 's', 'l', 'b');
    disc(cx + (scale ? 3 : 0), bodyY - 12, scale ? 5 : 4, 3, 'r', 'b', 'm'); // fuzzy hump crest
  }

  // Head + trunk/tusks (elephant) or S-curved camel neck & muzzle
  const drawHead = () => {
    const hx = cx - Math.round((elephant ? 29 : 29) * scale) - Math.round(fall * 8);
    const hy = bodyY - (elephant ? 4 : 20) + Math.round(fall * (elephant ? 6 : 20) + g.pitch * 2);
    if (elephant) {
      disc(hx, hy, 13, 14, 'n', 'N', 'I');
      // Broad flapping ears
      const flap = pose === 'walk' ? Math.round(Math.sin((f / 8) * Math.PI * 2) * 2) : 0;
      for (const s of scale ? [1] : [-1, 1]) {
        const ear = hx + (11 + flap) * s;
        disc(ear, hy + 1, 9, 13, 'I', 'n', 'S');
        disc(ear - s, hy, 7, 10, 'n', 'N', 'I');
        line(ear - 4, hy - 4, ear + 2, hy - 6, 'I');
      }
      // Bronze/team forehead plate with gold boss
      disc(hx - Math.round(scale * 4), hy - 7, 6, 5, 'T', 'u', 't');
      disc(hx - Math.round(scale * 4), hy - 6, 2.2, 2.2, 'y', 'U', 'z');
      // Curling trunk (whips up on attack!)
      const tx = hx - Math.round(scale * 9);
      const whip = pose === 'attack' ? [0, -5, -11, -7, 3, -1][f] : 0;
      const ty = Math.min(groundY - 5, hy + 25 + whip);
      const curl = tx - 7 - reach + Math.round(g.roll * 3);
      bone(tx, hy, tx - 2, ty - 4, 5.2, 3.2, ...col);
      bone(tx - 2, ty - 4, curl, ty, 3.2, 2.2, ...col);
      bone(curl, ty, curl - 3, ty - 5 - reach * 0.5, 2.4, 1.8, ...col);
      for (let j = 7; j < Math.max(8, ty - hy - 4); j += 4) line(tx - 3, hy + j, tx, hy + j + 1, 'I');
      // Twin curved ivory tusks with gold bands
      for (const s of scale ? [-1, 0.3] : [-1, 1]) {
        const root = hx + Math.round(s * 5);
        const tip = root + Math.round((scale ? -1 : s) * (13 + reach));
        bone(root, hy + 6, tip, hy + 11, 3.0, 1.6, 'V', 'w', 'H');
        line(tip, hy + 11, tip + (scale ? -6 : s * 6), hy + 5, 'w', 2);
        if (armed) disc(root + Math.round((tip - root) * 0.45), hy + 8, 1.6, 2.0, 'y', 'U', 'z');
      }
      put(hx - Math.round(scale * 4), hy - 1, 'e');
      if (!scale) put(hx + 4, hy - 1, 'e');
    } else {
      // Distinctive S-curved camel neck
      bone(cx - w, bodyY, hx + 4, bodyY - 5, 6.0, 4.2, ...col);
      bone(hx + 4, bodyY - 5, hx, hy, 4.2, 3.2, ...col);
      disc(hx, hy, 5.2, 4.8, 's', 'l', 'b');
      line(hx + 3, hy - 2, hx + 4, hy - 6, 'b', 2); // ear
      const lip = hx - Math.round(scale * 6);
      disc(lip, hy + 2, 5.0, 3.0, 's', 'l', 'r');
      line(lip - 3, hy + 3, lip + 1, hy + 3, 'm');
      put(hx - 2, hy - 1, 'e');
      if (!scale) put(hx + 2, hy - 1, 'e');
      // Rein line connecting camel nose halter to saddle
      line(lip + 1, hy + 3, cx - 2, seatY + 1, 'h', 1);
    }
  };
  if (view !== 4 || fall > 0.1) drawHead();

  // Draw NEAR legs in front of belly
  for (let i = 0; i < 4; i++) if (i % 2 === 1) drawLeg(i, false);

  // Rich patterned team-colour blanket over hump / elephant flanks!
  const a = elephant ? (scale ? 17 : 12) : (scale ? 11 : 8);
  const blankDrop = fall > 0 ? Math.round(fall * (elephant ? 6 : 11)) : 0;
  drawArcherBlanket(pic, cx - a, seatY + 3 + blankDrop, cx + a, bodyY + (elephant ? 10 : 5), view, { border: 'y', stripe: 'u' });
  for (let i = -a + 2; i < a; i += 5) line(cx + i, bodyY + (elephant ? 12 : 7), cx + i, bodyY + (elephant ? 15 : 9), 'Y', 2);

  // ---------------- WAR ELEPHANT howdah + real spearman + mahout + banner!
  if (elephant) {
    if (pose === 'death') {
      // Howdah tilts sideways & banner topples flat — NOTHING vanishes!
      const hY = seatY + Math.round(fall * 10);
      poly([
        [cx - 16, hY - 5], [cx + 16, hY - 2 + Math.round(fall * 4)],
        [cx + 14, hY + 6 + Math.round(fall * 4)], [cx - 14, hY + 5],
      ], 'r', 'm');
      for (let i = -12; i <= 12; i += 6) line(cx + i, hY - 4, cx + i, hY + 4, 'y', 2);
      // Falling banner pole
      const bx = cx + 10 + Math.round(fall * 14);
      const by = hY - 4;
      line(bx, by, bx + Math.round(14 + fall * 16), by - Math.round(28 - fall * 24), 'm', 2);
      poly([
        [bx + Math.round(10 + fall * 12), by - Math.round(26 - fall * 22)],
        [bx + Math.round(22 + fall * 16), by - Math.round(22 - fall * 18)],
        [bx + Math.round(14 + fall * 16), by - Math.round(16 - fall * 16)],
      ], 'T', 'y');
      // Crewman tumbles off onto ground beside elephant
      const upper = extractPeopleUpper(rKind, 'hit', 0, dir, rOutfit, 10, true);
      const rx = cx + Math.round(fall * 28);
      const ry = Math.min(groundY - 9, hY + Math.round(fall * 28));
      if (upper) {
        const slice = upper.rows.slice(Math.max(0, upper.beltRow - 28), upper.maxRow);
        stampRot(rx, ry, slice, upper.waistScreenX, slice.length - 10, fall * 1.48);
      }
      // Dropped spear lies flat on ground
      const sx0 = f < 3 ? rx - 14 : cx - 8;
      const sx1 = f < 3 ? rx + 26 : cx + 38;
      const sy0 = f < 3 ? ry - 4 + f * 5 : groundY - 2;
      if (armed) {
        line(sx0, sy0, sx1, sy0 + (f < 3 ? 4 : 0), 'm', 2);
        line(sx1, sy0 + (f < 3 ? 4 : 0), sx1 + 7, sy0 + (f < 3 ? 4 : 0), 'V', 2);
      }
      if (f >= 4) disc(cx + 2, groundY - 1, 14, 1, 'R', 'R', 'R');
      return seatOnRow(pic.finish(), groundY);
    }

    // Wooden carved turret howdah
    poly([
      [cx - 15, seatY - 7], [cx + 15, seatY - 7],
      [cx + 13, seatY + 4], [cx - 13, seatY + 4],
    ], (x, y) => (y === seatY - 7 ? 'l' : (x - cx) % 6 === 0 ? 'y' : 'r'), 'm');
    // Waving team war banner mounted on rear corner
    const wave = pose === 'walk' ? Math.round(Math.sin((f / 8) * Math.PI * 2) * 2) : (f % 2 ? 1 : -1);
    const poleX = cx + (scale ? 13 : 9);
    line(poleX, seatY - 6, poleX, seatY - 36, 'm', 2);
    poly([
      [poleX, seatY - 35], [poleX + 14, seatY - 33 + wave],
      [poleX + 10, seatY - 29 + wave], [poleX + 14, seatY - 25 + wave], [poleX, seatY - 25],
    ], 'T', 'y');
    line(poleX - 3, seatY - 30, poleX + 4, seatY - 30, 'u', 2); // visible in N/S too!
    // Real approved spearman crew inside howdah!
    const crew = extractPeopleUpper(rKind, pose === 'attack' ? 'attack' : 'idle', pose === 'attack' ? f : f % 4, dir, rOutfit, 1, true);
    if (crew) {
      const ox = Math.round(cx - crew.waistScreenX);
      const oy = Math.round(seatY - 5 - crew.beltRow);
      stampUpper(pic, ox, oy, crew);
      const hx = ox + crew.originX + crew.pose.right.wrist[0];
      const hy = oy + crew.ch.size.originY + crew.pose.right.wrist[1];
      if (armed) drawSpear(pic, hx, hy, view, pose, f, { gold: true, long: true });
    }
    // Small mahout driver seated forward behind elephant's ears
    if (view !== 0) {
      const mx = cx - Math.round(scale * 16), my = seatY + 2;
      disc(mx, my - 3, 4, 5, 'T', 'u', 't');
      disc(mx, my - 9, 3.2, 3.2, 's', 'l', 'b');
      disc(mx, my - 11, 3.8, 2.2, 'w', 'W', 'H');
    }
    if (view === 4) drawHead();
    return seatOnRow(pic.finish(), groundY);
  }

  // ---------------- CAMEL RIDER & CAMEL ARCHER (real people upper bodies!)
  const rBare = !archer;
  if (pose === 'death') {
    const upper = extractPeopleUpper(rKind, 'hit', 0, dir, rOutfit, 12, rBare);
    const rx = cx + Math.round(fall * 22);
    const ry = Math.min(groundY - 8, seatY + Math.round(fall * 24));
    if (upper) {
      const slice = upper.rows.slice(Math.max(0, upper.beltRow - 28), upper.maxRow);
      stampRot(rx, ry, slice, upper.waistScreenX, slice.length - 10, fall * 1.48);
    }
    // Weapon NEVER vanishes!
    if (!armed) {
      // nothing to drop
    } else if (archer) {
      const bx = f < 3 ? rx - 10 + f * 3 : cx + 16;
      const by = f < 3 ? ry - 4 + f * 5 : groundY - 3;
      line(bx - 6, by + 1, bx, by - 4, 'm', 2);
      line(bx, by - 4, bx + 7, by + 1, 'm', 2);
      line(bx - 6, by + 1, bx + 7, by + 1, 'w', 1);
    } else {
      const sx0 = f < 3 ? rx - 12 : cx;
      const sx1 = f < 3 ? rx + 24 : cx + 40;
      const sy0 = f < 3 ? ry - 4 + f * 5 : groundY - 2;
      line(sx0, sy0, sx1, sy0, 'm', 2);
      line(sx1, sy0, sx1 + 6, sy0, 'V', 2);
    }
    if (f >= 4) disc(cx + 3, groundY - 1, 9, 1, 'R', 'R', 'R');
    return seatOnRow(pic.finish(), groundY);
  }

  const pClip = pose === 'walk' ? 'idle' : pose;
  const pFrame = pose === 'walk' ? (f % 4) : f;
  const upper = extractPeopleUpper(rKind, pClip, pFrame, dir, rOutfit, 1, rBare);
  if (upper) {
    const ox = Math.round(cx - upper.waistScreenX);
    const oy = Math.round(seatY + 1 - upper.beltRow);
    if (view === 0 || view === 4) drawRidingLegs(pic, cx, seatY, view, false, LEG_DESERT);
    stampUpper(pic, ox, oy, upper);
    // Team turban atop rider's head for unmistakable desert silhouette
    const headX = ox + upper.originX + upper.pose.skull[0];
    const headY = oy + upper.ch.size.originY + upper.pose.skull[1] - 3;
    drawTurban(pic, headX, headY, view);
    drawRidingLegs(pic, cx, seatY, view, true, LEG_DESERT);
    if (archer) {
      if (armed && pose === 'attack' && f === 3) {
        const ax0 = view === 4 ? cx : ox + upper.originX - 16;
        const ay0 = oy + upper.beltRow - 14;
        const ax1 = view === 0 || view === 4 ? ax0 : ax0 - 18;
        const ay1 = view === 4 ? ay0 + 8 : view === 0 ? ay0 - 8 : ay0;
        addFx((fx) => {
          fx.line(ax0, ay0, ax1, ay1, 'U');
          fx.line(ax0, ay0 + 1, ax1, ay1 + 1, 'y');
          fx.put(ax1, ay1, 'V');
        });
      }
    } else if (armed) {
      const shX = ox + upper.originX + upper.pose.left.wrist[0] + (view === 2 ? 3 : 0);
      const shY = oy + upper.ch.size.originY + upper.pose.left.wrist[1] + 2;
      if (view !== 0) {
        disc(shX, shY, 5.2, 5.2, 'T', 'u', 't');
        disc(shX, shY, 1.8, 1.8, 'y', 'U', 'z');
      }
      const hx = ox + upper.originX + upper.pose.right.wrist[0];
      const hy = oy + upper.ch.size.originY + upper.pose.right.wrist[1] + 2;
      drawSpear(pic, hx, hy, view, pose, f, { gold: true });
    }
  }
  if (view === 4) drawHead();
  return seatOnRow(pic.finish(), groundY);
}

// ---------------------------------------------------------------- Horse-mounted riders via drawMountedPilotUnit!
function makeHorseRider(typeId, pose, f, view) {
  const dir = VIEW_NAMES[view];
  const fall = pose === 'death' ? DEATH_T[f] : 0;

  if (typeId === 'cavalry') {
    return (pic, cx, seatY, frontHead, bitX, bitY) => {
      const upper = extractPeopleUpper('spearman', pose === 'death' ? 'hit' : pose === 'walk' ? 'idle' : pose, pose === 'walk' ? f % 4 : pose === 'death' ? 0 : f, dir, '', pose === 'death' ? 12 : 1, true);
      if (pose === 'death') {
        const rx = cx + Math.round((view === 0 || view === 4 ? 15 : 23) + fall * 13);
        const ry = Math.min(GROUND - 8, seatY + Math.round(fall * 26));
        if (upper) {
          const slice = upper.rows.slice(Math.max(0, upper.beltRow - 28), upper.maxRow);
          pic.stampRot(rx, ry, slice, upper.waistScreenX, slice.length - 12, fall * 1.48);
        }
        const sx0 = f < 3 ? rx - 12 : rx - 4, sx1 = f < 3 ? rx + 26 : rx + 20;
        const sy0 = f < 3 ? ry - 4 + f * 5 : GROUND - 2;
        pic.line(sx0, sy0, sx1, sy0, 'm', 2); pic.line(sx1, sy0, sx1 + 6, sy0, 'V', 2);
        if (f >= 4) pic.disc(cx + 4, GROUND - 1, 9, 1, 'R', 'R', 'R');
        return seatOnRow(pic.finish(), GROUND);
      }
      if (upper) {
        const ox = Math.round(cx - upper.waistScreenX);
        const oy = Math.round(seatY + 1 - upper.beltRow);
        if (view === 0 || view === 4) drawRidingLegs(pic, cx, seatY, view, false, LEG_MAIL);
        if (view !== 0) pic.line(bitX, bitY, ox + upper.originX + upper.pose.left.wrist[0], oy + upper.ch.size.originY + upper.pose.left.wrist[1], 'h', 1);
        stampUpper(pic, ox, oy, upper, { b: 'i', s: 'N', r: 'I', l: 'v' }); // steel hauberk look!
        // Conical iron helm + nasal guard + team brow band
        const hx = ox + upper.originX + upper.pose.skull[0];
        const hy = oy + upper.ch.size.originY + upper.pose.skull[1] - 2;
        pic.disc(hx, hy - 1, 4.6, 3.6, 'N', 'v', 'I');
        pic.bone(hx, hy - 3, hx, hy - 7, 2.2, 0.8, 'v', 'N', 'I');
        pic.line(hx - 4, hy, hx + 4, hy, 'T', 1);
        frontHead?.();
        if (view !== 0) drawKiteShield(pic, ox + upper.originX + upper.pose.left.wrist[0] + (view === 2 ? 3 : 0), oy + upper.ch.size.originY + upper.pose.left.wrist[1] + 2, view);
        drawRidingLegs(pic, cx, seatY, view, true, LEG_MAIL);
        const whx = ox + upper.originX + upper.pose.right.wrist[0];
        const why = Math.max(seatY - 8, oy + upper.ch.size.originY + upper.pose.right.wrist[1] + 2);
        drawSpear(pic, whx, why, view, pose, f, { gold: false, long: true });
      }
      return seatOnRow(pic.finish(), GROUND);
    };
  }

  if (typeId === 'hussar') {
    // Winged Hussar: dark steed, team-coloured tunic (NO fixed red!), tall white feathered wings, curved sabre!
    return (pic, cx, seatY, frontHead, bitX, bitY) => {
      const upper = extractPeopleUpper('general', pose === 'death' ? 'hit' : pose === 'walk' ? 'idle' : pose, pose === 'walk' ? f % 4 : pose === 'death' ? 0 : f, dir, '', pose === 'death' ? 12 : 1, true);
      if (pose === 'death') {
        const rx = cx + Math.round((view === 0 || view === 4 ? 15 : 23) + fall * 13);
        const ry = Math.min(GROUND - 8, seatY + Math.round(fall * 26));
        if (upper) {
          const slice = upper.rows.slice(Math.max(0, upper.beltRow - 28), upper.maxRow);
          pic.stampRot(rx, ry, slice, upper.waistScreenX, slice.length - 12, fall * 1.48);
        }
        // Feathered wings stay on the fallen rider, drawn on top so they never vanish
        drawHussarWings(pic, rx - 8 - fall * 18, ry + 2, view, pose, f, fall);
        // Fallen curved sabre always visible beside the rider!
        const sx0 = f < 3 ? rx - 8 : rx - 2, sy0 = f < 3 ? ry - 4 + f * 5 : GROUND - 2;
        pic.line(sx0, sy0, sx0 + 18, sy0 - (f < 3 ? 2 : 0), 'V', 2);
        pic.line(sx0 + 18, sy0, sx0 + 24, sy0 - (f < 3 ? 3 : 1), 'N', 2);
        if (f >= 4) pic.disc(cx + 4, GROUND - 1, 9, 1, 'R', 'R', 'R');
        return seatOnRow(pic.finish(), GROUND);
      }
      // Draw sweeping white wings behind torso!
      drawHussarWings(pic, cx, seatY, view, pose, f, 0);
      if (upper) {
        const ox = Math.round(cx - upper.waistScreenX);
        const oy = Math.round(seatY + 1 - upper.beltRow);
        if (view === 0 || view === 4) drawRidingLegs(pic, cx, seatY, view, false, LEG_COAT);
        if (view !== 0) pic.line(bitX, bitY, ox + upper.originX + upper.pose.left.wrist[0], oy + upper.ch.size.originY + upper.pose.left.wrist[1], 'h', 1);
        stampUpper(pic, ox, oy, upper, { Y: 'v', y: 'W' }); // silver-laced team hussar dolman!
        frontHead?.();
        drawRidingLegs(pic, cx, seatY, view, true, LEG_COAT);
        const whx = ox + upper.originX + upper.pose.right.wrist[0];
        const why = oy + upper.ch.size.originY + upper.pose.right.wrist[1] + 2;
        drawBlade(pic, whx, why, view, pose, f, { broad: false });
      }
      return seatOnRow(pic.finish(), GROUND);
    };
  }

  if (typeId === 'paladin') {
    // Paladin: white destrier + gold/silver barding, royal crowned champion, gold-cross shield, broadsword cleave!
    return (pic, cx, seatY, frontHead, bitX, bitY) => {
      const upper = extractPeopleUpper('champion', pose === 'death' ? 'hit' : pose === 'walk' ? 'idle' : pose, pose === 'walk' ? f % 4 : pose === 'death' ? 0 : f, dir, '', pose === 'death' ? 12 : 1, true);
      if (pose === 'death') {
        const rx = cx + Math.round((view === 0 || view === 4 ? 15 : 23) + fall * 13);
        const ry = Math.min(GROUND - 8, seatY + Math.round(fall * 26));
        if (upper) {
          const slice = upper.rows.slice(Math.max(0, upper.beltRow - 28), upper.maxRow);
          pic.stampRot(rx, ry, slice, upper.waistScreenX, slice.length - 12, fall * 1.48);
        }
        // Fallen gleaming broadsword + gold-cross shield beside the rider!
        const sx0 = f < 3 ? rx - 6 : rx - 2, sy0 = f < 3 ? ry - 2 + f * 5 : GROUND - 2;
        pic.line(sx0, sy0, sx0 + 22, sy0, 'V', 3);
        pic.line(sx0 - 1, sy0 - 3, sx0 - 1, sy0 + 2, 'y', 2);
        drawKiteShield(pic, rx - 8, Math.min(GROUND - 9, ry + 3), view, { goldTrim: true });
        if (f >= 4) pic.disc(cx + 4, GROUND - 1, 9, 1, 'R', 'R', 'R');
        return seatOnRow(pic.finish(), GROUND);
      }
      if (upper) {
        const ox = Math.round(cx - upper.waistScreenX);
        const oy = Math.round(seatY + 1 - upper.beltRow);
        if (view === 0 || view === 4) drawRidingLegs(pic, cx, seatY, view, false, LEG_PLATE);
        if (view !== 0) pic.line(bitX, bitY, ox + upper.originX + upper.pose.left.wrist[0], oy + upper.ch.size.originY + upper.pose.left.wrist[1], 'h', 1);
        stampUpper(pic, ox, oy, upper);
        // Golden royal crown band + white/gold flowing plume!
        const hx = ox + upper.originX + upper.pose.skull[0];
        const hy = oy + upper.ch.size.originY + upper.pose.skull[1] - 4;
        const pWave = pose === 'walk' ? Math.round(Math.sin((f / 8) * Math.PI * 2)) : 0;
        pic.line(hx - 4, hy + 1, hx + 4, hy + 1, 'y', 2);
        pic.bone(hx, hy, hx + 4, hy - 6 + pWave, 2.5, 2.0, 'V', 'w', 'H');
        pic.bone(hx + 4, hy - 6 + pWave, hx + 11, hy - 3 + pWave, 2.0, 1.3, 'y', 'U', 'Y');
        frontHead?.();
        if (view !== 0) {
          const atkDrop = pose === 'attack' ? 5 : 0;
          drawKiteShield(pic, ox + upper.originX + upper.pose.left.wrist[0] + (view === 2 ? 4 : 0) - 2, Math.max(seatY - 4, oy + upper.ch.size.originY + upper.pose.left.wrist[1] + atkDrop), view, { goldTrim: true });
        }
        drawRidingLegs(pic, cx, seatY, view, true, LEG_PLATE);
        const whx = ox + upper.originX + upper.pose.right.wrist[0];
        const why = Math.max(seatY - 8, oy + upper.ch.size.originY + upper.pose.right.wrist[1] + 2);
        drawBlade(pic, whx, why, view, pose, f, { broad: true });
      }
      return seatOnRow(pic.finish(), GROUND);
    };
  }

  // Era 4 dragoon & Era 5 mounted_rifleman (real musketeer rig + gun flash/smoke/recoil!)
  const isRifle = typeId === 'mounted_rifleman';
  const legs = isRifle ? { lit: 'G', mid: 'E', shade: 'K', bootLit: 'r', bootMid: 'm', bootShade: 'Q' } : LEG_COAT;
  // Dragoon: blue coat with team facings. Mounted rifleman: green coat, team cross-belts.
  const remap = isRifle ? { T: 'E', t: 'K', u: 'G', w: 'T', v: 'u' } : null;
  return (pic, cx, seatY, frontHead, bitX, bitY) => {
    const upper = extractPeopleUpper('musketeer', pose === 'death' ? 'hit' : pose === 'walk' ? 'idle' : pose, pose === 'walk' ? f % 4 : pose === 'death' ? 0 : f, dir, '', pose === 'death' ? 12 : 1, true);
    if (pose === 'death') {
      const rx = cx + Math.round((view === 0 || view === 4 ? 15 : 23) + fall * 13);
      const ry = Math.min(GROUND - 8, seatY + Math.round(fall * 26));
      if (upper) {
        const slice = upper.rows.slice(Math.max(0, upper.beltRow - 28), upper.maxRow);
        pic.stampRot(rx, ry, slice, upper.waistScreenX, slice.length - 12, fall * 1.48, remap);
      }
      // Fallen carbine / long rifle lies on the ground beside the rider!
      const gl = isRifle ? 26 : 18;
      const gx0 = f < 3 ? rx - 8 : rx - 2;
      const gy0 = f < 3 ? ry - 2 + f * 4 : GROUND - 2;
      pic.line(gx0, gy0, gx0 + Math.round(gl * 0.55), gy0, 'm', 3);
      pic.line(gx0 + Math.round(gl * 0.5), gy0, gx0 + gl, gy0, 'i', 2);
      pic.line(gx0 + Math.round(gl * 0.5), gy0 - 1, gx0 + gl, gy0 - 1, 'N', 1);
      if (isRifle) pic.line(gx0 + gl, gy0, gx0 + gl + 6, gy0, 'V', 1);
      if (f >= 4) pic.disc(cx + 4, GROUND - 1, 9, 1, 'R', 'R', 'R');
      return seatOnRow(pic.finish(), GROUND);
    }
    if (upper) {
      const ox = Math.round(cx - upper.waistScreenX);
      const oy = Math.round(seatY + 1 - upper.beltRow);
      if (view === 0 || view === 4) drawRidingLegs(pic, cx, seatY, view, false, legs);
      if (view !== 0) pic.line(bitX, bitY, ox + upper.originX + upper.pose.left.wrist[0], oy + upper.ch.size.originY + upper.pose.left.wrist[1], 'h', 1);
      stampUpper(pic, ox, oy, upper, remap);
      // Wide-brimmed campaign slouch hat with team band and tall feather (Era 5 rifleman)
      if (isRifle) {
        const hx = ox + upper.originX + upper.pose.skull[0];
        const hy = oy + upper.ch.size.originY + upper.pose.skull[1] - 3;
        pic.line(hx - 9, hy + 2, hx + 9, hy + 2, 'K', 3);
        pic.line(hx - 8, hy + 1, hx + 8, hy + 1, 'E', 1);
        pic.disc(hx, hy - 2, 5.2, 3.4, 'E', 'G', 'K');
        pic.line(hx - 5, hy + 1, hx + 5, hy + 1, 'T', 2);
        // Feather plume on the left side
        pic.line(hx - 7, hy, hx - 12, hy - 7, 'V', 2);
        pic.line(hx - 8, hy - 1, hx - 12, hy - 6, 'T', 1);
        pic.put(hx - 12, hy - 8, 'u');
      }
      frontHead?.();
      drawRidingLegs(pic, cx, seatY, view, true, legs);
      const whx = ox + upper.originX + upper.pose.right.wrist[0];
      const why = Math.max(seatY - 8, oy + upper.ch.size.originY + upper.pose.right.wrist[1] + 2);
      drawMountedGun(pic, whx, why, view, pose, f, { rifle: isRifle });
    }
    return seatOnRow(pic.finish(), GROUND);
  };
}

// ---------------------------------------------------------------- Public Dispatcher
export const RIDER_TYPES = Object.freeze([
  'camel_rider', 'camel_archer', 'war_elephant',
  'cavalry', 'hussar', 'paladin', 'dragoon', 'mounted_rifleman',
]);
export const isRiderType = (typeId) => RIDER_TYPES.includes(typeId);

export function drawMountedUnit(typeId, pose, f, view, outfit = '') {
  if (typeId === 'camel_rider' || typeId === 'camel_archer' || typeId === 'war_elephant') {
    return drawDesertMount(typeId, pose, f, view, outfit);
  }
  return drawMountedPilotUnit(typeId, pose, f, view, makeHorseRider(typeId, pose, f, view));
}
