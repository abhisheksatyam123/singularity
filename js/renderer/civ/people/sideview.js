// The approved SW and W frames of idle, walk, chop and attack.
// check.js compares them with locked.json, so change nothing here lightly.
//
// Both views face left, so "forward" is -x. "far" is the weapon side
// (screen left), "near" is the side towards the viewer.
import {
  HEADS, TUNIC, TUNIC_BACK, BRAWN, MANTLE, FLAP, KILT, FIST, SMALL_FIST, BOOTS, ANKLES, CHIPS, DUST,
} from './art.js';
import { GROUND, THIGH, SHIN, UPPER_ARM, FOREARM, HAND_GAP, bend, polar } from './geometry.js';
import { createCanvas, awayFrom } from './canvas.js';
import { drawTool } from './tools.js';

// ---------------------------------------------------------------- Motion tables

// Sole offset along the walking direction for the eight phases of one leg.
// Phases 0-4 are planted and step evenly; 5-7 swing the leg forward.
const STRIDE = {
  W: { x: [-8, -4, 0, 4, 8, 11, 8, -6], y: [0, 0, 0, 0, 0, 0, 0, 0] },
  SW: { x: [-4, -2, 0, 2, 4, 5, 2, -1], y: [0, 0, 0, 0, -1, -1, -1, 0] },
};
export const LIFT = [0, 0, 0, 0, 0, 2, 2, 3];
const BOOT_PHASE = ['heel', 'flat', 'flat', 'flat', 'toe', 'toe', 'hang', 'heel'];
export const WALK_SWING = [1, 0.7, 0, -0.7, -1, -0.7, 0, 0.7];
export const WALK_BOB = { villager: [1, 1, 0, 0], clubman: [1, 2, 0, 0] };
export const IDLE_BOB = [0, -1, 0, 1];
const IDLE_SWAY = [0, 3, -2, -4];

// Strike poses. lean: shoulders, hip: pelvis, drop: crouch.
// far/near: shoulder x. grip and angle: weapon hand and haft, 0 = upright,
// negative = forward. hands 'high' draws the weapon arm behind the head,
// 'back' draws it across the chest.
const STRIKES = {
  villager: [
    { lean: 0, hip: 0, drop: 1, far: -6, near: 2, grip: [-10, 15], angle: -22 }, // ready
    { lean: 3, hip: 1, drop: 2, far: -2, near: 8, grip: [11, 14], angle: 42, hands: 'back' }, // wind-up
    { lean: 1, hip: 0, drop: 0, far: -4, near: 0, grip: [-10, 3], angle: 22 }, // peak
    { lean: -3, hip: -2, drop: 1, far: -8, near: 1, grip: [-17, 11], angle: -62 }, // strike
    { lean: -4, hip: -3, drop: 3, far: -9, near: 0, grip: [-18, 16], angle: -88 }, // impact
    { lean: -1, hip: -1, drop: 1, far: -7, near: 2, grip: [-13, 18], angle: -56 }, // recovery
  ],
  // arm: upper arm and forearm angle of the free arm, 0 = down, positive = back.
  clubman: [
    { lean: 1, hip: 0, drop: 2, far: -6, near: 7, grip: [-16, 17], angle: -12, arm: [0.65, 0.1] }, // ready
    { lean: 2, hip: 1, drop: 3, far: -8, near: 3, grip: [-13, 4], angle: 20, arm: [-1.2, -1.35], hands: 'high' }, // wind-up
    { lean: 3, hip: 1, drop: 1, far: -7, near: 8, grip: [-10, 1], angle: 48, arm: [0.95, 1.3], hands: 'high' }, // peak
    { lean: -5, hip: -3, drop: 2, far: -11, near: 2, grip: [-21, 12], angle: -76, arm: [1.1, 0.8] }, // strike
    { lean: -7, hip: -5, drop: 4, far: -13, near: 0, grip: [-21, 23], angle: -135, arm: [1.25, 0.6] }, // impact
    { lean: -3, hip: -2, drop: 2, far: -9, near: 4, grip: [-17, 20], angle: -92, arm: [0.8, 0.3] }, // recovery
  ],
};

// ---------------------------------------------------------------- Pose

// Turns a frame into joint positions. No drawing happens here.
export function sidePose(key) {
  const [, kind, clip, number, dir] = key.match(/^(\w+):(\D+)(\d+):(SW|W)$/);
  const frame = Number(number);
  const big = kind === 'clubman';
  const side = dir === 'W';
  const walk = clip === 'walk';
  const strike = !walk && clip !== 'idle';
  const plan = strike ? STRIKES[kind][frame] : null;
  const swing = walk ? WALK_SWING[frame] : 0;
  const bob = walk ? WALK_BOB[kind][frame % 4] : strike ? plan.drop : IDLE_BOB[frame];
  const lean = strike ? plan.lean : walk ? -1 : 0;
  const hip = strike ? plan.hip : 0;
  const pose = { kind, clip, frame, dir, big, side, walk, strike, bob, lean, hip, hands: plan?.hands ?? 'front' };

  // Legs.
  pose.legs = ['far', 'near'].map((name) => {
    const far = name === 'far';
    const sign = far ? -1 : 1;
    const phase = (frame + (far ? 4 : 0)) % 8;
    // The far foot stands further up the picture, and its hip with it.
    // In a W walk both soles share one ground line.
    const depth = !far || (walk && side) ? 0 : side || walk ? 1 : 3;
    let boot = 'flat';
    let foot;
    if (walk && side) {
      boot = BOOT_PHASE[phase];
      foot = [sign + STRIDE.W.x[phase], GROUND - depth - LIFT[phase]];
    } else if (walk) {
      boot = phase === 0 ? 'flat' : BOOT_PHASE[phase];
      const base = (far ? -1 : 1) * (big ? 8 : 7);
      // A swinging far foot keeps clear of the leg that carries the weight.
      const clear = far && phase > 4 ? 2 : 0;
      foot = [base + STRIDE.SW.x[phase] - clear, GROUND - depth + STRIDE.SW.y[phase] - LIFT[phase]];
    } else {
      const spread = strike ? (big ? 9 : 8) : side ? 4 : big ? 6 : 5;
      foot = [far ? -spread : spread + 1, GROUND - depth];
    }
    // The pelvis turns a little with the stride.
    const turn = walk && side ? Math.sign(STRIDE.W.x[phase]) * (Math.abs(STRIDE.W.x[phase]) > 6 ? 1 : 0) : 0;
    const root = [sign * (side ? (walk ? 1 : 2) : 3) + hip + turn, (walk || strike ? 22.3 + bob : 21.8) - depth];
    // In a long lunge the rear foot rolls onto its toes.
    if (strike && Math.hypot(foot[0] - root[0], foot[1] - 2 - root[1]) > THIGH + SHIN) boot = 'toe';
    const ankle = [foot[0] + ANKLES[boot][0], foot[1] + ANKLES[boot][1]];
    const outward = !far && !side && !walk;
    const { joint, end } = bend(root, ankle, THIGH, SHIN, outward ? -1 : 1);
    return { far, phase, boot, foot, root, knee: joint, ankle: end };
  });

  // Weapon: grip point and haft direction.
  if (strike) {
    pose.grip = plan.grip;
    pose.angle = plan.angle;
  } else if (walk) {
    // The heavy club dips one frame after the body; the axe rides with it.
    const settle = big ? [0, 1, 1, 0][frame % 4] : 0;
    const clear = big ? 1 : 0;
    pose.grip = [-15 - clear - Math.round(1.6 * swing), 16 + bob + settle];
    pose.angle = -15 - 3 * clear - 5 * swing;
  } else {
    pose.grip = [-15, 17 + bob];
    pose.angle = -15 + IDLE_SWAY[frame];
  }
  const radians = (pose.angle * Math.PI) / 180;
  pose.sin = Math.sin(radians);
  pose.cos = Math.cos(radians);
  pose.haft = (distance) => [pose.grip[0] + distance * pose.sin, pose.grip[1] - distance * pose.cos];

  // Weapon arm.
  const farShoulder = [strike ? plan.far : -6 + lean - Math.round(swing), 12 + bob];
  const farBend = pose.hands === 'back' ? 1 : -1;
  const farArm = bend(farShoulder, pose.grip, UPPER_ARM, FOREARM, farBend);
  pose.farArm = { shoulder: farShoulder, elbow: farArm.joint, wrist: farArm.end };

  // Near arm: on the axe haft during a chop, otherwise free.
  const rest = side ? 4 : big ? 7 : 6;
  const nearX = strike ? plan.near - (side && big ? 1 : 0) : rest + lean + Math.min(0, Math.round(swing));
  const nearShoulder = [nearX, 13 + bob];
  if (strike && !big) {
    const hold = bend(nearShoulder, pose.haft(HAND_GAP), UPPER_ARM, FOREARM, -1);
    pose.nearArm = { shoulder: nearShoulder, elbow: hold.joint, wrist: hold.end };
  } else {
    const [upper, fore] = strike ? plan.arm : walk ? [0.3 + 0.22 * swing, -0.2 + 0.42 * swing] : [0.44, -0.16];
    const elbow = polar(nearShoulder, upper, UPPER_ARM);
    pose.nearArm = { shoulder: nearShoulder, elbow, wrist: polar(elbow, fore, FOREARM) };
  }
  return pose;
}

// ---------------------------------------------------------------- Drawing

export function sideRows(key) {
  const pose = sidePose(key);
  const { kind, dir, big, side, strike, bob, lean, hip, frame } = pose;
  const canvas = createCanvas(strike ? 'o' : 'm');
  const { paint, cellsOf, bone, join } = canvas;

  function drawLeg({ far, boot, foot, root, knee, ankle }) {
    const tones = far ? 'sbr' : 'lsb';
    const thigh = bone(root, knee, big ? 3.25 : 2.65, big ? 2.15 : 1.8, tones);
    const shin = bone(knee, ankle, big ? 2.2 : 1.9, big ? 1.7 : 1.5, tones);
    const boots = BOOTS[boot][far ? 'far' : 'near'];
    const shoe = cellsOf(foot[0] - 4, foot[1] + 1 - boots.length, boots);
    paint('leg', join(thigh, shin, shoe), { over: ['leg'], contour: 'o' });
  }

  function drawFarArm() {
    const { shoulder, elbow, wrist } = pose.farArm;
    const upper = bone(shoulder, elbow, big ? 3.2 : 2.4, big ? 2.3 : 1.8, 'lsb');
    const fore = bone(elbow, wrist, big ? 2.5 : 1.95, big ? 1.8 : 1.5, 'lsb');
    paint('farArm', join(upper, fore), { over: ['torso', 'head'], keep: awayFrom(shoulder, 3.6) });
  }

  function drawNearArm() {
    const { shoulder, elbow, wrist } = pose.nearArm;
    const armband = big ? { from: 0.55, to: 0.88, tones: 'TTt' } : null;
    const bracer = { from: 0.46, to: 0.78, tones: 'gkk' };
    const upper = bone(shoulder, elbow, big ? 3.3 : 2.5, big ? 2.3 : 1.8, 'lsb', armband);
    const fore = bone(elbow, wrist, big ? 2.5 : 1.95, big ? 1.8 : 1.5, 'lsb', bracer);
    paint('nearArm', join(fore, upper), {
      over: ['torso', 'kilt', 'farArm', 'head', 'leg'],
      keep: awayFrom(shoulder, big ? 4.4 : 3.6),
    });
    if (big) paint('torso', cellsOf(shoulder[0] - 4, shoulder[1] - 4, FLAP));
  }

  // Closed fist centred on a point, with a dark edge against whatever it holds.
  function drawFist([x, y]) {
    paint('fist', cellsOf(x - 2, y - 1.5, FIST), { over: ['weapon', 'torso', 'kilt', 'fist', 'leg'] });
  }

  // The free hand closes just past the wrist, in line with the forearm.
  function drawFreeFist() {
    const { elbow, wrist } = pose.nearArm;
    const point = polar(wrist, Math.atan2(wrist[0] - elbow[0], wrist[1] - elbow[1]), big ? 1.6 : 1.2);
    if (big) drawFist(point);
    else paint('fist', cellsOf(point[0] - 1.5, point[1] - 1, SMALL_FIST), { over: ['torso', 'kilt', 'leg'], contour: 'o' });
  }

  function drawTorso() {
    const slide = (row) => Math.round(lean + ((hip - lean) * row) / 10);
    if (big) {
      const x = side ? -8 : -9;
      paint('torso', cellsOf(x, 12 + bob, BRAWN, (row) => slide(row + 3)), {
        over: ['farArm'],
        contour: strike ? 'o' : 'r',
        keep: awayFrom(pose.farArm.shoulder, 3.6),
      });
      paint('torso', cellsOf((side ? -9 : -11) + lean, 9 + bob, MANTLE[dir]));
    } else {
      const tunic = strike ? TUNIC_BACK : TUNIC;
      paint('torso', cellsOf(side ? -6 : -7, 9 + bob, tunic[dir], slide), {
        over: ['farArm'],
        contour: strike ? 'o' : 'r',
        keep: awayFrom(pose.farArm.shoulder, 3.6),
      });
    }
  }

  function drawHead() {
    paint('head', cellsOf((side ? -8 : -6) + lean, (big ? 0 : 1) + bob, HEADS[kind][dir]));
  }

  const drawWeapon = () => drawTool(canvas, big ? 'club' : 'axe', pose);

  // Back to front.
  pose.legs.forEach(drawLeg);
  if (pose.hands === 'high') {
    drawFarArm();
    drawWeapon();
    drawFist(pose.farArm.wrist);
    drawTorso();
    drawHead();
    paint('kilt', cellsOf(-7 + hip, 19 + bob, KILT));
    drawNearArm();
    drawFreeFist();
  } else {
    if (pose.hands === 'front') drawFarArm();
    drawTorso();
    drawHead();
    paint('kilt', cellsOf(-7 + hip, 19 + bob, KILT));
    if (pose.hands === 'back') drawFarArm();
    drawNearArm();
    drawWeapon();
    drawFist(pose.farArm.wrist);
    if (strike && !big) drawFist(pose.nearArm.wrist);
    else drawFreeFist();
  }

  canvas.outline();
  // Strike: a short crescent. Impact: wood chips for the axe, ground dust for the club.
  if (strike && frame === 3) canvas.smear(pose.farArm.shoulder, pose.haft(big ? 12 : 11), big);
  if (strike && frame === 4) {
    if (big) canvas.burst(-39, 38, DUST);
    else canvas.burst(-39, 18, CHIPS);
  }
  return canvas.finish();
}
