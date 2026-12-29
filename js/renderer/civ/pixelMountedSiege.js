// Siege engines (polished: battering_ram, mangonel, trebuchet) and Era 2-3 wagons/fire_ship.
// Note: war_chariot (Iron) is handled by pixelMountedPilot.js; remaining riders/carts/fire_ship
// await pilot approval before full redo.
import { gaitState, makeScene, seatOnRow } from './pixelMountedCore.js';

const deathAmt = (pose, f) => (pose === 'death' ? [0.08, 0.26, 0.50, 0.74, 0.92, 1][f] : 0);

// ---------------------------------------------------------------- Helper draft horse / ox
function drawDraftAnimal(sc, kind, xOff, yOff, coat, lit, shade, pose, f, dead) {
  const g = gaitState(kind, pose, f);
  const ox = kind === 'ox';
  const drop = dead * (ox ? 7.5 : 9);
  const bodyZ = (ox ? 15.5 : 18) + g.bob * 0.8 - drop;
  const s = ox ? 0.88 : 0.82;

  const legDefs = [
    [xOff + 8 * s, yOff - 3.6, true, 0],
    [xOff + 8 * s, yOff + 3.6, true, 1],
    [xOff - 8 * s, yOff - 3.6, false, 2],
    [xOff - 8 * s, yOff + 3.6, false, 3],
  ];
  for (const [bx, by, isFront, idx] of legDefs) {
    const leg = g.legs[idx];
    const far = by > yOff;
    const lc = far ? shade : coat;
    const fwd = leg.fwd * 0.7 * (1 - dead) + (isFront ? 4 : -4) * dead;
    const footZ = Math.max(0.5, leg.lift * 0.7 * (1 - dead));
    const kneeX = bx + fwd * 0.5;
    sc.seg([bx, by, bodyZ - 2], [kneeX, by, (bodyZ + footZ) * 0.5], ox ? 1.9 : 1.5, lc, { lit: far ? coat : lit, shade: 'd' });
    sc.seg([kneeX, by, (bodyZ + footZ) * 0.5], [bx + fwd, by, footZ + 0.8], ox ? 1.7 : 1.25, lc, { shade: 'd' });
    sc.ball([bx + fwd + 0.4, by, footZ + 0.8], 1.5, 1.1, 'd', { shade: 'Q' });
  }
  sc.loft([xOff - 9 * s, yOff, bodyZ], [xOff + 9 * s, yOff, bodyZ + (ox ? 1 : 0)], 5.6 * s, 5.8 * s, coat, { lit, shade });
  if (ox) {
    const head = [xOff + 13 * s, yOff, bodyZ + 1 - dead * 6];
    sc.ball([xOff + 7 * s, yOff, bodyZ + 3.8], 4.2, 3.0, coat, { lit, shade, bias: 0.4 });
    sc.loft(head, [head[0] + 6, yOff, head[2] - 2], 3.5, 2.3, coat, { lit, shade, bias: 0.8 });
    sc.seg([head[0] + 1, yOff - 2.6, head[2] + 2.5], [head[0] + 4.5, yOff - 5.5, head[2] + 5.5], 1.0, 'w', { lit: 'V', bias: 1.1 });
    sc.seg([head[0] + 1, yOff + 2.6, head[2] + 2.5], [head[0] + 4.5, yOff + 5.5, head[2] + 5.5], 1.0, 'w', { lit: 'V', bias: 1.1 });
    sc.seg([xOff + 8 * s, yOff - 3, bodyZ + 3], [xOff + 8 * s, yOff + 3, bodyZ + 3], 1.6, 'T', { lit: 'u', bias: 1.2 });
    sc.pt([head[0] + 2.5, yOff - 2.4, head[2] + 0.5], 'e', { bias: 1.5 });
    return { bit: [head[0] + 5, yOff, head[2] - 1.5], neck: [xOff + 8 * s, yOff, bodyZ + 2], bob: g.bob };
  }
  sc.seg([xOff - 12 * s, yOff, bodyZ + 2], [xOff - 16 * s, yOff, Math.max(3, bodyZ - 6)], 1.4, 'd', { bias: -0.5 });
  const neckTop = [xOff + 14 * s, yOff, bodyZ + (13 - dead * 9)];
  sc.loft([xOff + 8 * s, yOff, bodyZ + 2], neckTop, 4.0, 2.7, coat, { lit, shade, bias: 0.4 });
  sc.seg([xOff + 6 * s, yOff, bodyZ + 5], [xOff + 12.5 * s, yOff, neckTop[2] + 2.5], 1.4, 'd', { bias: 0.7 });
  const muzzle = [neckTop[0] + 6.5, yOff, neckTop[2] - 3];
  sc.loft(neckTop, muzzle, 2.8, 1.7, coat, { lit, shade, bias: 0.8 });
  sc.seg([xOff + 7.5 * s, yOff - 2.5, bodyZ + 3], [xOff + 7.5 * s, yOff + 2.5, bodyZ + 3], 1.5, 'T', { lit: 'u', bias: 1.2 });
  sc.pt([neckTop[0] + 2, yOff - 2.1, neckTop[2] + 0.5], 'e', { bias: 1.5 });
  return { bit: [muzzle[0] - 1, yOff, muzzle[2]], neck: [xOff + 8 * s, yOff, bodyZ + 2], bob: g.bob };
}

// ---------------------------------------------------------------- Era 2 Iron-Age Bullock Cart (placeholder until full redo)
function drawIronBullockCart(sc, pose, f) {
  const dead = deathAmt(pose, f);
  const walk = pose === 'walk';
  const bounce = walk ? Math.sin((f / 8) * Math.PI * 2) * 0.8 : 0;
  const wAngle = walk ? (f / 8) * Math.PI * 2 : 0;
  const drop = dead * 5;

  drawDraftAnimal(sc, 'ox', 19, 0, 'H', 'w', 'G', pose, f, dead);
  sc.rod([-6, 4.5, 11 + bounce - drop], [24, 4, 15 - drop], 'm', { w: 2.0 });
  sc.rod([-6, -4.5, 11 + bounce - drop], [24, -4, 15 - drop], 'h', { w: 2.0 });
  sc.rod([24, -4, 15 - drop], [24, 4, 15 - drop], 'r', { w: 1.8 });

  const bedZ = 10 + bounce - drop;
  sc.box(-29, -5, -10.5, 10.5, bedZ, bedZ + 9, {
    top: 'b', front: 'r', back: 'm', left: 'm', right: 'h', edge: 'h',
  });
  for (const x of [-29, -5]) {
    sc.rod([x, 10.8, bedZ], [x, 10.8, bedZ + 9], 'I', { w: 1.5 });
    sc.rod([x, -10.8, bedZ], [x, -10.8, bedZ + 9], 'I', { w: 1.5 });
  }
  sc.ball([-23, -2, bedZ + 13], 6.4, 6.2, 's', { lit: 'l', shade: 'b' });
  sc.ball([-12, 3, bedZ + 13], 6.0, 5.8, 'w', { lit: 'V', shade: 'H' });
  sc.ball([-18, 0, bedZ + 19], 5.0, 4.8, 's', { lit: 'l', shade: 'b' });
  sc.box(-26, -15, 2, 8, bedZ + 9, bedZ + 14.5, { top: 'v', front: 'N', left: 'I', edge: 'Q' });
  sc.face([[-22, 10.9, bedZ + 9], [-11, 10.9, bedZ + 9], [-11, 10.9, bedZ + 1.5], [-22, 10.9, bedZ + 1.5]], 'T', { bias: 0.4, edge: 'y' });
  sc.face([[-22, -10.9, bedZ + 9], [-11, -10.9, bedZ + 9], [-11, -10.9, bedZ + 1.5], [-22, -10.9, bedZ + 1.5]], 'T', { bias: 0.4, edge: 'y' });
  if (dead < 0.7) {
    sc.rod([-27, 9, bedZ + 9], [-27, 9, bedZ + 29], 'm', { w: 1.4 });
    sc.face([[-27, 9, bedZ + 28], [-37, 9, bedZ + 26], [-27, 9, bedZ + 22]], 'T', { bias: 0.5, edge: 'y' });
  }
  for (const side of [-1, 1]) {
    sc.wheel([-17, side * 12, 10 - drop * 0.4], 10, 'I', 'b', 'N', {
      spokes: 8, angle: wAngle, tireC: 'Q', rimW: 2.0,
    });
  }
}

// ---------------------------------------------------------------- Era 3 Battering Ram (POLISHED)
function drawBatteringRam(sc, pose, f) {
  const dead = deathAmt(pose, f);
  const walk = pose === 'walk';
  const bounce = walk ? Math.sin((f / 8) * Math.PI * 2) * 0.9 : 0;
  // Crisp turning wheel angle across all 8 walk frames
  const wAngle = walk ? (f / 8) * Math.PI * 2 : 0;
  const drop = dead * 6;
  const baseZ = 8.5 + bounce - drop;

  // 4 sturdy iron-banded siege wheels (fully inside 120x104 canvas in ALL 5 views!)
  for (const wx of [-16, 14]) {
    for (const side of [-1, 1]) {
      sc.wheel([wx, side * 13.5, 8.5 - drop * 0.3], 8.5, 'N', 'm', 'I', {
        spokes: 6, angle: wAngle, tireC: 'Q', rimW: 2.0, markerC: 'y', spokeAltC: 's',
      });
    }
  }

  // Low heavy chassis frame
  sc.box(-23, 21, -11.5, 11.5, baseZ, baseZ + 4, {
    top: 'm', front: 'h', back: 'h', left: 'r', right: 'h', edge: 'Q',
  });

  // Swinging oak log + iron ram head:
  // Key fix: NO positive bias over the roof! Only the protruding iron snout extends
  // past the front gable x=20.5, so the shaft NEVER renders over the roof in SW attack!
  const swing = pose === 'attack' ? [0, -5, -9, 5, 12, 4][f] : (walk ? Math.sin((f / 8) * Math.PI * 2) * 1.4 : 0);
  const beamZ = baseZ + 11.5;
  const rZ0 = baseZ + 8.5;
  const rZ1 = baseZ + 32 - dead * 7;
  const tilt = dead * 6; // Roof sags/tilts slightly when damaged/collapsed

  // Interior beam (drawn strictly inside gabled cavity with negative depth bias relative to roof)
  const beamFront = Math.min(20.5, 24 + swing);
  sc.loft([-20 + Math.min(0, swing * 0.4), 0, beamZ], [beamFront, 0, beamZ], 3.8, 4.0, 'm', { lit: 'b', shade: 'h', bias: -3 });
  // Suspension chains strictly inside roof
  sc.rod([-9 + swing * 0.25, 0, beamZ + 3.5], [-9, 0, rZ1 - 2], 'S', { w: 1.2, bias: -2.5 });
  sc.rod([8 + swing * 0.25, 0, beamZ + 3.5], [8, 0, rZ1 - 2], 'S', { w: 1.2, bias: -2.5 });

  // Heavy pitched A-frame protective timber & iron-plated roof!
  // Depth-sorted properly using true 3D midpoint depth with NO inverted bias.
  const gableFront = [[20.5, -14.5, rZ0], [20.5, 14.5, rZ0], [19.5, tilt * 0.4, rZ1]];
  const gableBack = [[-22.5, -14.5, rZ0], [-22.5, 14.5, rZ0], [-21.5, tilt * 0.4, rZ1]];
  // Front & back gables (solid dark timber + team chevron shield so N and S show vivid team colour!)
  sc.face(gableFront, 'h', { edge: 'Q' });
  sc.face(gableBack, 'h', { edge: 'Q' });
  sc.face([[21.0, -7, rZ0 + 6], [21.0, 7, rZ0 + 6], [20.4, 0, rZ1 - 5]], 'T', { bias: 0.3, edge: 'y' });
  sc.face([[-23.0, -7, rZ0 + 6], [-23.0, 7, rZ0 + 6], [-22.4, 0, rZ1 - 5]], 'T', { bias: 0.3, edge: 'y' });
  // Small dark ram opening arch at base of front gable
  sc.face([[20.8, -5.2, rZ0], [20.8, 5.2, rZ0], [20.8, 4.2, rZ0 + 6.2], [20.8, -4.2, rZ0 + 6.2]], 'Q', { bias: 0.2 });

  // Sloped roof planes (+ly right-of-direction = lit in W? Wait: draw BOTH properly with team stripes!)
  const slopePos = [[-23, 15, rZ0], [21, 15, rZ0], [19.5, tilt * 0.4, rZ1], [-21.5, tilt * 0.4, rZ1]];
  const slopeNeg = [[-23, -15, rZ0], [21, -15, rZ0], [19.5, tilt * 0.4, rZ1], [-21.5, tilt * 0.4, rZ1]];
  const posNear = sc.ry > 0;
  sc.face(slopePos, posNear ? 'b' : 'm', { edge: 'h', bias: posNear ? 0.5 : -0.5 });
  sc.face(slopeNeg, posNear ? 'm' : 'b', { edge: 'h', bias: posNear ? -0.5 : 0.5 });

  // Iron reinforcing roof straps & team painted stripes on BOTH slopes
  for (const x of [-15, -4, 7, 16]) {
    sc.rod([x, 15, rZ0], [x * 0.9, tilt * 0.4, rZ1], 'I', { w: 1.5, bias: posNear ? 0.8 : -0.2 });
    sc.rod([x, -15, rZ0], [x * 0.9, tilt * 0.4, rZ1], 'I', { w: 1.5, bias: posNear ? -0.2 : 0.8 });
  }
  sc.face([[-12, 13.0, rZ0 + 3], [-2, 13.0, rZ0 + 3], [-2, 3.0 + tilt * 0.3, rZ1 - 4], [-11, 3.0 + tilt * 0.3, rZ1 - 4]], 'T', { bias: posNear ? 0.7 : -0.3, edge: 'y' });
  sc.face([[-12, -13.0, rZ0 + 3], [-2, -13.0, rZ0 + 3], [-2, -3.0 + tilt * 0.3, rZ1 - 4], [-11, -3.0 + tilt * 0.3, rZ1 - 4]], 'T', { bias: posNear ? -0.3 : 0.7, edge: 'y' });
  // Iron ridge beam
  sc.rod([-21.5, tilt * 0.4, rZ1], [19.5, tilt * 0.4, rZ1], 'N', { w: 2.2, bias: 1.0 });

  // Protruding iron ram snout ONLY outside the front gable (x >= 20.5)!
  const snoutTip = 25 + swing;
  if (snoutTip > 20.5) {
    sc.loft([21.2, 0, beamZ], [snoutTip, 0, beamZ], 3.8, 4.0, 'm', { lit: 'b', shade: 'h', bias: 1.2 });
    sc.ball([snoutTip + 1.5, 0, beamZ], 4.8, 4.6, 'N', { lit: 'v', shade: 'I', bias: 1.4 });
    // Bronze ram horns curled back along snout
    sc.rod([snoutTip + 3.2, -3, beamZ + 2.5], [snoutTip - 0.2, -5.2, beamZ + 5.0], 'y', { w: 1.5, bias: 1.6 });
    sc.rod([snoutTip + 3.2,  3, beamZ + 2.5], [snoutTip - 0.2,  5.2, beamZ + 5.0], 'y', { w: 1.5, bias: 1.6 });
  }
  // Rear butt cap visible only when cocked far back (never over roof)
  if (swing < -4) {
    sc.ball([-23 + swing * 0.5, 0, beamZ], 3.4, 3.4, 'h', { lit: 'm', bias: -0.2 });
  }

  // Tall fluttering roof pennant (falls flat onto roof in death frames 4-5, never disappears!)
  if (dead >= 0.75) {
    const px = -14;
    sc.rod([px, tilt * 0.4, rZ1], [px - 10, tilt * 0.4 + 4, rZ1 + 3], 'm', { w: 1.5, bias: 1.2 });
    sc.face([
      [px - 3, tilt * 0.4 + 2, rZ1 + 2],
      [px - 14, tilt * 0.4 + 6, rZ1 + 3],
      [px - 12, tilt * 0.4 + 9, rZ1 + 1],
      [px - 2, tilt * 0.4 + 4, rZ1 + 1],
    ], 'T', { bias: 1.3, edge: 'y' });
  } else {
    const wave = pose === 'walk' ? Math.sin((f / 8) * Math.PI * 2) * 2.2 : (f % 2 ? 1.2 : -1.2);
    const px = -14;
    sc.rod([px, tilt * 0.4, rZ1], [px, tilt * 0.4, rZ1 + 15], 'm', { w: 1.6, bias: 1.2 });
    sc.face([
      [px, tilt * 0.4, rZ1 + 14],
      [px - 13, tilt * 0.4 + wave, rZ1 + 12],
      [px - 9, tilt * 0.4 + wave * 0.5, rZ1 + 9],
      [px - 13, tilt * 0.4 + wave, rZ1 + 6],
      [px, tilt * 0.4, rZ1 + 6],
    ], 'T', { bias: 1.4, edge: 'y' });
    // Tiny cross-bar flag highlight for N/S views
    sc.rod([px, -3.5, rZ1 + 10], [px, 3.5, rZ1 + 10], 'u', { w: 2.0, bias: 1.5 });
  }

  // Impact dust/spark burst on contact frame 4!
  if (pose === 'attack' && f === 4) {
    sc.pt([snoutTip + 8, 0, beamZ + 2], 'U', { glow: true, r: 1.8 });
    sc.pt([snoutTip + 10, 0, beamZ - 2], 'V', { glow: true, r: 1.4 });
    sc.rod([snoutTip + 5, 0, beamZ + 4], [snoutTip + 11, 0, beamZ + 8], 'V', { glow: true });
    sc.rod([snoutTip + 5, 0, beamZ - 3], [snoutTip + 11, 0, beamZ - 6], 'O', { glow: true });
  }
}

// ---------------------------------------------------------------- Era 3 Mangonel (POLISHED)
function drawMangonel(sc, pose, f) {
  const dead = deathAmt(pose, f);
  const walk = pose === 'walk';
  const bounce = walk ? Math.sin((f / 8) * Math.PI * 2) * 0.8 : 0;
  const wAngle = walk ? (f / 8) * Math.PI * 2 : 0;
  const drop = dead * 5.5;
  const z0 = 8 + bounce - drop;

  // 4 solid iron-rimmed wooden wheels with high-contrast turning spokes!
  for (const wx of [-15, 13]) {
    for (const side of [-1, 1]) {
      sc.wheel([wx, side * 12.5, 8 - drop * 0.3], 8, 'I', 'b', 'N', {
        spokes: 6, angle: wAngle, tireC: 'Q', rimW: 2.0, markerC: 'y', spokeAltC: 'l',
      });
    }
  }

  // Heavy wooden chassis rails
  sc.box(-22, 20, -10.5, 10.5, z0, z0 + 5.5, {
    top: 'b', front: 'r', back: 'm', left: 'r', right: 'h', edge: 'h',
  });

  // Unmistakable team-colour banners/shields on ALL 4 sides (N, S, SW, SE, NW, NE, W, E)!
  // Left (+ly) & Right (-ly) side shields
  sc.face([[-12, 11.1, z0 + 0.5], [9, 11.1, z0 + 0.5], [9, 11.1, z0 + 6.5], [-12, 11.1, z0 + 6.5]], 'T', { bias: 0.6, edge: 'y' });
  sc.face([[-12, -11.1, z0 + 0.5], [9, -11.1, z0 + 0.5], [9, -11.1, z0 + 6.5], [-12, -11.1, z0 + 6.5]], 'T', { bias: 0.6, edge: 'y' });
  // Front (+lx) & Back (-lx) draped team aprons (clearly visible in S, N, SW, SE!)
  sc.face([[20.6, -8.5, z0 + 6], [20.6, 8.5, z0 + 6], [20.6, 8.5, z0 - 2], [20.6, -8.5, z0 - 2]], 'T', { bias: 0.8, edge: 'y' });
  sc.face([[-22.6, -8.5, z0 + 6], [-22.6, 8.5, z0 + 6], [-22.6, 8.5, z0 - 2], [-22.6, -8.5, z0 - 2]], 'T', { bias: 0.8, edge: 'y' });

  // Upright A-frame crossbar (collapses downward on death)
  const apexZ = z0 + 27 - dead * 13;
  const tiltY = dead * 6;
  for (const side of [-1, 1]) {
    sc.seg([-10, side * 9, z0 + 4.5], [4, side * 9 + tiltY, apexZ], 2.2, 'm', { lit: 'b', shade: 'h' });
    sc.seg([14, side * 9, z0 + 4.5], [4, side * 9 + tiltY, apexZ], 2.2, 'm', { lit: 'b', shade: 'h' });
  }
  // Padded crossbar beam + torsion rope bundle
  sc.seg([4, -10 + tiltY, apexZ - 2], [4, 10 + tiltY, apexZ - 2], 2.5, 'r', { lit: 's' });
  sc.loft([10, -9, z0 + 6.5], [10, 9, z0 + 6.5], 3.2, 3.2, 'H', { lit: 'w', shade: 'G' });

  // Hanging team banner right across the A-frame crossbar (vivid in N & S!)
  if (dead < 0.7) {
    sc.face([
      [4.5, -6 + tiltY, apexZ - 3],
      [4.5,  6 + tiltY, apexZ - 3],
      [4.5,  5 + tiltY, apexZ - 12],
      [4.5,  0 + tiltY, apexZ - 10],
      [4.5, -5 + tiltY, apexZ - 12],
    ], 'T', { bias: 0.9, edge: 'y' });
  }

  // Throwing spoon arm (winds low back f=1-2, snaps forward overhead releasing boulder f=3!)
  const armAng = pose === 'attack'
    ? [0.65, 0.30, 0.12, 1.85, 2.05, 1.25][f]
    : 0.72 - dead * 0.62;
  const pivot = [10, tiltY * 0.3, z0 + 6.5];
  const armLen = 27;
  const tip = [pivot[0] - Math.cos(armAng) * armLen, tiltY * 0.5, pivot[2] + Math.sin(armAng) * armLen];
  sc.rod(pivot, tip, 'b', { w: 3.0, bias: 1.2 });
  sc.rod(pivot, tip, 'l', { w: 1.2, bias: 1.3 });
  sc.ball(tip, 4.4, 3.5, 'm', { lit: 'b', shade: 'h', bias: 1.4 });
  if (pose !== 'attack' || f < 3) {
    sc.ball([tip[0], tiltY * 0.5, tip[2] + 3.2], 3.5, 3.5, 'G', { lit: 'H', shade: 'i', bias: 1.6 });
  } else if (f === 3) {
    sc.ball([tip[0] + 18, 0, tip[2] + 9], 3.6, 3.6, 'G', { lit: 'H', shade: 'i', bias: 1.8 });
    sc.rod([tip[0] + 3, 0, tip[2] + 4], [tip[0] + 13, 0, tip[2] + 8], 'V', { glow: true });
    sc.pt([tip[0] + 15, 0, tip[2] + 10], 'U', { glow: true });
  }
}

// ---------------------------------------------------------------- Era 3 Trebuchet (POLISHED + REAL COLLAPSE)
function drawTrebuchet(sc, pose, f) {
  const dead = deathAmt(pose, f);
  const walk = pose === 'walk';
  const bounce = walk ? Math.sin((f / 8) * Math.PI * 2) * 1.1 : 0;
  const wAngle = walk ? (f / 8) * Math.PI * 2 : 0;
  const z0 = 5 + bounce * (1 - dead) - dead * 3;

  // Wide heavy timber sled base & bracing runners
  sc.box(-26, 26, -15.5, 15.5, z0, z0 + 5, {
    top: 'b', front: 'r', back: 'm', left: 'r', right: 'h', edge: 'h',
  });
  // Rotating transport rollers under sled base
  for (const wx of [-18, 18]) {
    for (const side of [-1, 1]) {
      sc.wheel([wx, side * 16.5, 5 - dead * 2], 5, 'N', 'm', 'I', {
        spokes: 6, angle: wAngle, tireC: 'Q', rimW: 1.6, markerC: 'y', spokeAltC: 's',
      });
    }
  }

  // Vivid team-colour banners draped along ALL 4 sides of sled base (N, S, SW, SE, NW, NE, W, E)!
  sc.face([[-14, 16.1, z0 + 5.5], [14, 16.1, z0 + 5.5], [14, 16.1, z0 - 0.5], [-14, 16.1, z0 - 0.5]], 'T', { bias: 0.7, edge: 'y' });
  sc.face([[-14, -16.1, z0 + 5.5], [14, -16.1, z0 + 5.5], [14, -16.1, z0 - 0.5], [-14, -16.1, z0 - 0.5]], 'T', { bias: 0.7, edge: 'y' });
  sc.face([[26.6, -11, z0 + 5.5], [26.6, 11, z0 + 5.5], [26.6, 11, z0 - 0.5], [26.6, -11, z0 - 0.5]], 'T', { bias: 0.8, edge: 'y' });
  sc.face([[-26.6, -11, z0 + 5.5], [-26.6, 11, z0 + 5.5], [-26.6, 11, z0 - 0.5], [-26.6, -11, z0 - 0.5]], 'T', { bias: 0.8, edge: 'y' });

  // DEATH: real structural collapse sequence (frames 0..5)!
  if (pose === 'death') {
    const lean = [4, 13, 27, 42, 54, 58][f];          // Dramatic sideways & forward crash
    const topZ = [49, 41, 28, 16, 8, 7][f];           // Tower crashes ALL the way to the deck!
    const split = [0, 2, 7, 13, 18, 20][f];           // Trestle legs snap & splay outward!

    // Rear trestle collapsing sideways
    sc.seg([-21, -12, z0 + 4], [2 + lean * 0.3, -8.5 + lean * 0.45, topZ], 2.5, 'm', { lit: 'b', shade: 'h' });
    sc.seg([22, -12 - split * 0.2, z0 + 4], [2 + lean * 0.4, -8.5 + lean * 0.5, topZ + 1], 2.5, 'm', { lit: 'b', shade: 'h' });
    sc.seg([2, -12, z0 + 4], [2 + lean * 0.35, -8.5 + lean * 0.45, topZ], 2.2, 'r', { lit: 'b', shade: 'h' });

    // Front trestle buckling and snapping at mid-joint
    if (f < 3) {
      sc.seg([-21, 12, z0 + 4], [2 + lean * 0.2, 8.5 + lean * 0.4, topZ], 2.5, 'm', { lit: 'b', shade: 'h' });
      sc.seg([22, 12, z0 + 4], [2 + lean * 0.3, 8.5 + lean * 0.4, topZ], 2.5, 'm', { lit: 'b', shade: 'h' });
    } else {
      // Snapped timber halves sprawled outward on the ground!
      sc.seg([-22, 12, z0 + 4], [-6, 17 + split * 0.3, z0 + 2], 2.4, 'm', { lit: 'b', shade: 'h' });
      sc.seg([22, 12, z0 + 4], [10, 16 + split * 0.4, z0 + 3], 2.4, 'm', { lit: 'b', shade: 'h' });
      sc.seg([-4, 15, z0 + 5], [14, 7 + split * 0.2, z0 + 10 - (f - 3) * 3], 2.2, 'b', { lit: 'l', shade: 'h' });
    }

    // Broken throwing arm slamming down flat across wreckage
    const armTipX = [-30, -28, -26, -30, -34, -35][f];
    const armTipZ = [62, 48, 28, 12, 4, 3][f];
    const armCwX = [14, 16, 18, 22, 24, 24][f];
    const armCwZ = [44, 36, 22, 12, 7, 6][f];
    sc.rod([armCwX, lean * 0.25, armCwZ], [armTipX, lean * 0.3, armTipZ], 'b', { w: 3.4, bias: 1.5 });
    sc.rod([armCwX, lean * 0.25, armCwZ], [armTipX, lean * 0.3, armTipZ], 's', { w: 1.2, bias: 1.6 });

    // Heavy counterweight box slams straight onto deck & tips over!
    const cwZ = Math.max(z0 + 1, [26, 16, 8, 4, 3, 3][f]);
    sc.box(armCwX - 6, armCwX + 6, -5 + lean * 0.25, 7 + lean * 0.25, cwZ, cwZ + 11, {
      top: 'b', front: 'r', back: 'm', left: 'r', right: 'h', edge: 'I', bias: 1.8,
    });
    // Spilled stone rubble blocks + splintered plank + dust puff on frames 3-4!
    if (f >= 2) {
      sc.ball([armCwX + 8, 8, 3], 3.4, 3.0, 'G', { lit: 'H', shade: 'i', bias: 1.9 });
      sc.ball([-10, 14, 3], 3.0, 2.6, 'G', { lit: 'H', shade: 'i', bias: 1.9 });
      sc.rod([-18, -14, 2], [4, -18, 5], 'm', { w: 2.0, bias: 0.4 });
    }
    if (f === 3 || f === 4) {
      sc.pt([-8, 0, 10], 'H', { glow: true, r: 2.4 });
      sc.pt([12, 6, 8], 'w', { glow: true, r: 2.0 });
      sc.pt([-22, -4, 6], 'G', { glow: true, r: 1.8 });
    }
    // Tattered team banner draped over the fallen wreckage
    if (f >= 4) {
      sc.face([[-12, 2, 7], [6, 8, 9], [10, 12, 4], [-8, 10, 3]], 'T', { bias: 2.1, edge: 'y' });
    }
    return;
  }

  // Alive states (idle, walk, attack)
  const topZ = 52 + bounce;
  for (const side of [-1, 1]) {
    const sy = side * 12;
    const ty = side * 8.5;
    sc.seg([-21, sy, z0 + 4], [2, ty, topZ], 2.5, 'm', { lit: 'b', shade: 'h' });
    sc.seg([22, sy, z0 + 4], [2, ty, topZ], 2.5, 'm', { lit: 'b', shade: 'h' });
    sc.seg([2, sy, z0 + 4], [2, ty, topZ], 2.4, 'r', { lit: 'b', shade: 'h' });
    sc.seg([-11, sy, z0 + 20], [13, sy, z0 + 20], 1.7, 'b');
  }
  // Heavy iron axle pivot at summit
  sc.loft([2, -10, topZ], [2, 10, topZ], 2.4, 2.4, 'N', { lit: 'v', shade: 'I', bias: 1.0 });

  // Vertical team standard waving from side of trestle (clearly visible in ALL 8 dirs!)
  const wave = walk ? Math.sin((f / 8) * Math.PI * 2) * 2.2 : (f % 2 ? 1.2 : -1.2);
  sc.rod([14, 11, z0 + 18], [14, 11, z0 + 42], 'm', { w: 1.4, bias: 1.1 });
  sc.face([
    [14, 11, z0 + 41],
    [14 - 11, 11 + wave, z0 + 39],
    [14 - 7, 11 + wave * 0.5, z0 + 36],
    [14 - 11, 11 + wave, z0 + 33],
    [14, 11, z0 + 33],
  ], 'T', { bias: 1.3, edge: 'y' });
  sc.rod([14, 7, z0 + 37], [14, 15, z0 + 37], 'u', { w: 1.8, bias: 1.4 });

  // Pivoting trebuchet arm (cocked low behind f=0..2 -> whips vertical releasing sling f=3!)
  const ang = pose === 'attack'
    ? [0.42, 0.25, 0.14, 1.42, 1.85, 0.92][f]
    : 0.48;
  const pivot = [2, 0, topZ];
  const shortLen = 14;
  const longLen = 32;
  const cwEnd = [pivot[0] + Math.cos(ang) * shortLen, 0, pivot[2] - Math.sin(ang) * shortLen];
  const tip = [pivot[0] - Math.cos(ang) * longLen, 0, pivot[2] + Math.sin(ang) * longLen];

  sc.rod(cwEnd, tip, 'b', { w: 3.4, bias: 1.4 });
  sc.rod(cwEnd, tip, 's', { w: 1.2, bias: 1.5 });

  // Heavy swinging iron-strapped counterweight box hanging straight down from cwEnd!
  const cwZ = Math.max(z0 + 8, cwEnd[2] - 18);
  sc.rod(cwEnd, [cwEnd[0], 0, cwZ + 12], 'S', { w: 1.8, bias: 1.3 });
  sc.box(cwEnd[0] - 6, cwEnd[0] + 6, -6, 6, cwZ, cwZ + 13, {
    top: 'b', front: 'r', back: 'm', left: 'r', right: 'h', edge: 'I', bias: 1.5,
  });
  sc.box(cwEnd[0] - 5, cwEnd[0] + 5, -5, 5, cwZ + 13, cwZ + 15, {
    top: 'H', front: 'G', left: 'G', edge: 'I', bias: 1.6,
  });

  // Rope sling + boulder (loaded on deck/ground before f=3, released skyward at f=3!)
  if (pose !== 'attack' || f < 3) {
    const sway = walk ? Math.sin((f / 8) * Math.PI * 2) * 3.0 : 0;
    const stonePos = f === 2 && pose === 'attack'
      ? [tip[0] + 4, 0, z0 + 11]
      : [tip[0] - 3 + sway, 0, Math.max(z0 + 9, tip[2] - 16 + Math.abs(sway) * 0.4)];
    sc.rod(tip, stonePos, 'w', { w: 1, bias: 1.7 });
    sc.ball(stonePos, 4.2, 4.2, 'G', { lit: 'H', shade: 'i', bias: 1.8 });
  } else if (f === 3) {
    const bPos = [tip[0] + 18, 0, Math.min(84, tip[2] + 4)];
    sc.rod(tip, [tip[0] + 9, 0, Math.min(83, tip[2] + 1)], 'w', { w: 1, bias: 1.7 });
    sc.ball(bPos, 4.4, 4.4, 'G', { lit: 'H', shade: 'i', bias: 2.0 });
    sc.rod([tip[0] + 7, 0, Math.min(82, tip[2] + 1)], [bPos[0] - 4, 0, bPos[2] - 2], 'U', { w: 1.5, glow: true });
    sc.pt([bPos[0] - 3, 0, bPos[2] + 3], 'V', { glow: true });
  } else if (f === 4) {
    sc.rod(tip, [tip[0] + 8, 0, tip[2] - 9], 'w', { w: 1, bias: 1.7 });
  }
}

// ---------------------------------------------------------------- Era 3 Trade Cart (placeholder until full redo)
function drawTradeCart(sc, pose, f) {
  const dead = deathAmt(pose, f);
  const walk = pose === 'walk';
  const bounce = walk ? Math.sin((f / 8) * Math.PI * 2) * 0.9 : 0;
  const wAngle = walk ? (f / 8) * Math.PI * 2 : 0;
  const drop = dead * 5;

  drawDraftAnimal(sc, 'horse', 19, 0, 'b', 's', 'r', pose, f, dead);
  sc.rod([-6, 4.5, 12 + bounce - drop], [23, 4, 16 - drop], 'm', { w: 2.0 });
  sc.rod([-6, -4.5, 12 + bounce - drop], [23, -4, 16 - drop], 'h', { w: 2.0 });

  const bedZ = 10 + bounce - drop;
  sc.box(-29, -4, -10.5, 10.5, bedZ, bedZ + 9, {
    top: 'b', front: 'r', back: 'm', left: 'b', right: 'm', edge: 'h',
  });
  sc.face([[-28, 10.8, bedZ + 2], [-5, 10.8, bedZ + 2], [-5, 10.8, bedZ + 7.5], [-28, 10.8, bedZ + 7.5]], 'T', { bias: 0.4, edge: 'y' });
  sc.face([[-28, -10.8, bedZ + 2], [-5, -10.8, bedZ + 2], [-5, -10.8, bedZ + 7.5], [-28, -10.8, bedZ + 7.5]], 'T', { bias: 0.4, edge: 'y' });
  sc.loft([-28, 0, bedZ + 15.5], [-5, 0, bedZ + 15.5], 11.2, 11.2, 'w', { lit: 'V', shade: 'H', bias: 0.5 });
  sc.ball([-30, 2, bedZ + 11], 4.2, 4.2, 'Y', { lit: 'y', shade: 'z', bias: 0.3 });
  if (dead < 0.7) {
    sc.ball([-4, 0, bedZ + 15], 3.4, 3.8, 'T', { lit: 'u', bias: 0.9 });
    sc.ball([-4, 0, bedZ + 20.5], 2.7, 2.7, 's', { lit: 'l', bias: 1.0 });
    sc.rod([-6, 9, bedZ + 21], [-6, 9, bedZ + 33], 'm', { w: 1.3, bias: 1.1 });
    sc.face([[-6, 9, bedZ + 32], [-15, 9, bedZ + 30], [-6, 9, bedZ + 26]], 'y', { bias: 1.2, edge: 'Y' });
  }
  for (const side of [-1, 1]) {
    sc.wheel([-17, side * 12, 10 - drop * 0.4], 10, 'y', 'b', 'Y', {
      spokes: 8, angle: wAngle, tireC: 'm', rimW: 2.0,
    });
  }
}

// ---------------------------------------------------------------- Era 3 Supply Wagon (placeholder until full redo)
function drawSupplyWagon(sc, pose, f) {
  const dead = deathAmt(pose, f);
  const walk = pose === 'walk';
  const bounce = walk ? Math.sin((f / 8) * Math.PI * 2) * 0.75 : 0;
  const wAngle = walk ? (f / 8) * Math.PI * 2 : 0;
  const drop = dead * 5;

  drawDraftAnimal(sc, 'ox', 19, 0, 'r', 'b', 'm', pose, f, dead);
  sc.rod([-5, 4.5, 11 + bounce - drop], [24, 4, 15 - drop], 'm', { w: 2.0 });
  sc.rod([-5, -4.5, 11 + bounce - drop], [24, -4, 15 - drop], 'h', { w: 2.0 });

  const bedZ = 10 + bounce - drop;
  sc.box(-30, -4, -11.5, 11.5, bedZ, bedZ + 10, {
    top: 'b', front: 'r', back: 'm', left: 'm', right: 'h', edge: 'I',
  });
  sc.face([[-21, 12.0, bedZ + 2], [-12, 12.0, bedZ + 2], [-12, 12.0, bedZ + 8.5], [-21, 12.0, bedZ + 8.5]], 'T', { bias: 0.5, edge: 'N' });
  sc.face([[-21, -12.0, bedZ + 2], [-12, -12.0, bedZ + 2], [-12, -12.0, bedZ + 8.5], [-21, -12.0, bedZ + 8.5]], 'T', { bias: 0.5, edge: 'N' });
  sc.box(-28, -19, -7, 1, bedZ + 10, bedZ + 18, { top: 'b', front: 'r', left: 'm', edge: 'I', bias: 0.5 });
  sc.loft([-27, 4, bedZ + 13], [-16, 4, bedZ + 13], 4.4, 4.4, 'E', { lit: 'K', shade: 'h', bias: 0.5 });
  sc.ball([-12, -2, bedZ + 13], 5.2, 4.8, 'w', { lit: 'V', shade: 'H', bias: 0.5 });
  sc.ball([-10, 5, bedZ + 12], 4.6, 4.2, 'H', { lit: 'w', shade: 'G', bias: 0.5 });
  if (dead < 0.7) {
    const wave = walk ? Math.sin((f / 8) * Math.PI * 2) * 2 : (f % 2 ? 1 : -1);
    sc.rod([-28, 9, bedZ + 10], [-28, 9, bedZ + 33], 'm', { w: 1.5, bias: 0.9 });
    sc.face([[-28, 9, bedZ + 32], [-40, 9 + wave, bedZ + 30], [-36, 9 + wave * 0.5, bedZ + 27], [-40, 9 + wave, bedZ + 24], [-28, 9, bedZ + 24]], 'T', { bias: 1.1, edge: 'N' });
  }
  for (const side of [-1, 1]) {
    sc.wheel([-17, side * 13, 10 - drop * 0.4], 10, 'N', 'm', 'I', {
      spokes: 8, angle: wAngle, tireC: 'Q', rimW: 2.1,
    });
  }
}

// ---------------------------------------------------------------- Era 3 Fire Ship (placeholder until full redo)
function drawFireShip(sc, pose, f) {
  const dead = deathAmt(pose, f);
  const rowing = pose === 'walk';
  const wave = (rowing ? [0, 1.2, 2, 1.2, 0, -1.2, -2, -1.2] : [0, 0.8, 0, -0.8, 0, 0.8])[f];
  const sink = dead * 11;
  const hullZ = 12 + wave - sink;

  const hullSegs = 12;
  for (let i = 0; i < hullSegs; i++) {
    const t0 = i / hullSegs - 0.5;
    const t1 = (i + 1) / hullSegs - 0.5;
    const x0 = t0 * 66, x1 = t1 * 66;
    const w0 = Math.max(2, 11 * (1 - (t0 * 1.95) ** 2));
    const w1 = Math.max(2, 11 * (1 - (t1 * 1.95) ** 2));
    const zTop0 = hullZ + 8 + Math.max(0, Math.abs(t0) * 14 - 4);
    const zTop1 = hullZ + 8 + Math.max(0, Math.abs(t1) * 14 - 4);
    sc.face([[x0, w0, hullZ - 4], [x1, w1, hullZ - 4], [x1, w1, zTop1], [x0, w0, zTop0]], i % 2 ? 'm' : 'r', { edge: 'h' });
    sc.face([[x0, -w0, hullZ - 4], [x1, -w1, hullZ - 4], [x1, -w1, zTop1], [x0, -w0, zTop0]], 'h');
    sc.rod([x0, w0 + 0.3, hullZ + 4], [x1, w1 + 0.3, hullZ + 4], 'T', { w: 2.0, bias: 0.3 });
    sc.rod([x0, -w0 - 0.3, hullZ + 4], [x1, -w1 - 0.3, hullZ + 4], 'T', { w: 2.0, bias: 0.3 });
    sc.face([[x0, -w0, zTop0 - 1], [x1, -w1, zTop1 - 1], [x1, w1, zTop1 - 1], [x0, w0, zTop0 - 1]], 'b');
  }
  sc.box(-30, -18, -8, 8, hullZ + 8, hullZ + 18, { top: 'b', front: 'r', back: 'm', left: 'r', right: 'h', edge: 'I' });
  sc.box(16, 26, -7, 7, hullZ + 8, hullZ + 16, { top: 'b', front: 'I', back: 'r', left: 'r', right: 'h', edge: 'Q' });
  if (dead < 0.85) {
    sc.rod([-1, 0, hullZ + 6], [-1, 0, hullZ + 52], 'm', { w: 2.8, bias: 0.5 });
    sc.rod([-1, 0, hullZ + 52], [-18, 0, hullZ + 46 + wave], 'T', { w: 2.6, bias: 0.7 });
    const billow = 4 + wave * 0.7;
    sc.face([[-16, -2, hullZ + 42], [18, -2, hullZ + 42], [15 + billow, 2, hullZ + 20], [-14 + billow, 2, hullZ + 20]], 'w', { bias: 0.6, edge: 'H' });
    sc.face([[-4, -2.5, hullZ + 42], [5, -2.5, hullZ + 42], [5 + billow, 2.5, hullZ + 20], [-3 + billow, 2.5, hullZ + 20]], 'T', { bias: 1.0, edge: 't' });
    sc.rod([-17, -2, hullZ + 43], [19, -2, hullZ + 43], 'h', { w: 2.2, bias: 1.1 });
  }
  sc.loft([25, 0, hullZ + 14], [35, 0, hullZ + 17], 3.2, 2.5, 'Y', { lit: 'y', shade: 'z', bias: 1.2 });
  sc.ball([36, 0, hullZ + 17.5], 3.4, 3.0, 'y', { lit: 'U', shade: 'Y', bias: 1.3 });
  const flicker = f % 2;
  sc.ball([19, 0, hullZ + 18], 3.0, 2.6, 'S', { lit: 'i', bias: 1.1 });
  sc.pt([19, 0, hullZ + 21], flicker ? 'U' : 'O', { glow: true, r: 2.0 });
  sc.pt([19, 0, hullZ + 23 + flicker], 'F', { glow: true, r: 1.3 });
  if (pose === 'attack') {
    const len = [6, 15, 22, 34, 24, 10][f];
    if (len > 4) {
      sc.rod([38, 0, hullZ + 17], [38 + len, 0, hullZ + 16 - f * 0.4], 'f', { w: 5.5, glow: true });
      sc.rod([38, 0, hullZ + 17], [38 + len * 0.85, 0, hullZ + 16.5 - f * 0.4], 'F', { w: 4.0, glow: true });
      sc.rod([38, 0, hullZ + 17], [38 + len * 0.65, 0, hullZ + 17 - f * 0.4], 'O', { w: 2.6, glow: true });
      sc.rod([38, 0, hullZ + 17], [38 + len * 0.45, 0, hullZ + 17 - f * 0.4], 'U', { w: 1.6, glow: true });
    }
  }
  for (let i = 0; i < 6; i++) {
    const ox = -16 + i * 6.5;
    const sweep = rowing ? Math.sin((f / 8) * Math.PI * 2 + i * 0.35) * 6 : 0;
    const dip = rowing ? Math.cos((f / 8) * Math.PI * 2 + i * 0.35) * 3 : 0;
    sc.rod([ox, 10, hullZ + 2], [ox + 4 + sweep, 17, Math.max(1, hullZ - 8 + dip)], 'l', { w: 1.5 });
    sc.rod([ox, -10, hullZ + 2], [ox + 4 + sweep, -17, Math.max(1, hullZ - 8 + dip)], 'm', { w: 1.5 });
  }
}

// ---------------------------------------------------------------- Public dispatcher
export function drawSiegeOrWagon(typeId, pose, f, view) {
  if (typeId === 'trebuchet') {
    const sc = makeScene(132, 116, view, { cx: 66, groundY: 96, isoY: 0.42 });
    drawTrebuchet(sc, pose, f);
    return seatOnRow(sc.finish(), 104);
  }
  if (typeId === 'battering_ram' || typeId === 'mangonel') {
    // Generous canvas & groundY=88 guarantee zero wheel clipping in SW/SE across ALL poses!
    const sc = makeScene(120, 104, view, { cx: 60, groundY: 88, isoY: 0.42 });
    if (typeId === 'battering_ram') drawBatteringRam(sc, pose, f);
    else drawMangonel(sc, pose, f);
    return seatOnRow(sc.finish(), 95);
  }
  const sc = makeScene(120, 100, view, { cx: 60, groundY: 86, isoY: 0.42 });
  if (typeId === 'bullock_cart') drawIronBullockCart(sc, pose, f);
  else if (typeId === 'trade_cart') drawTradeCart(sc, pose, f);
  else if (typeId === 'supply_wagon') drawSupplyWagon(sc, pose, f);
  else if (typeId === 'fire_ship') drawFireShip(sc, pose, f);
  return sc.finish();
}
