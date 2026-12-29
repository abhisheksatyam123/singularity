// Death, frames 3-5: the body falls, lands and lies still. 'dead' repeats frame 5.
//
// These frames are laid out on the screen. Tables describe a body whose head
// points right; S and NW mirror them. On his back: S, SW, W. On his face: NW, N.
import { BLOOD } from './views.js';
import { polar } from './geometry.js';
import { createCanvas, awayFrom } from './canvas.js';
import { drawTool } from './tools.js';
import { CHARACTERS } from './character.js';
import { droppedWeapon, toolNamed, VIEWS } from './rig.js';
import { droppedLight } from './lights.js';

const LAYOUT = {
  S: { head: -1, prone: false, tilt: -5 },
  SW: { head: 1, prone: false, tilt: -9 },
  W: { head: 1, prone: false, tilt: 0 },
  NW: { head: -1, prone: true, tilt: 7 },
  N: { head: 1, prone: true, tilt: 4 },
};

// Angles in degrees: 0 down, 90 towards the head, -90 towards the feet, 180 up.
// spine: tilt of the body from upright. near/far: the limbs at his lower and upper edge.
const SUPINE = {
  3: {
    hip: [-3, 26], spine: 52,
    legs: { near: [-58, 12], far: [-78, -8] },
    arms: { near: [-125, -150], far: [165, 125] },
  },
  4: {
    hip: [-2, 27], spine: 88,
    legs: { near: [-112, -62], far: [-122, -98] },
    arms: { near: [-150, 165], far: [135, 150] },
  },
  5: {
    hip: [-2, 28], spine: 90,
    legs: { near: [-116, -24], far: [-90, -94] },
    arms: { near: [-68, 158], far: [135, 100] },
  },
};
const PRONE = {
  3: {
    hip: [-3, 26], spine: 52,
    legs: { near: [-8, -72], far: [-22, -84] },
    arms: { near: [50, 84], far: [95, 112] },
  },
  4: {
    hip: [-2, 27], spine: 86,
    legs: { near: [-72, -112], far: [-92, -128] },
    arms: { near: [62, 100], far: [120, 95] },
  },
  5: {
    hip: [-2, 28], spine: 90,
    legs: { near: [-64, -112], far: [-92, -86] },
    arms: { near: [58, 140], far: [138, 96] },
  },
};

const radians = (degrees) => (degrees * Math.PI) / 180;

export function fallenPose(kind, frame, dir) {
  const character = CHARACTERS.get(kind);
  const { build, bones, fallenLift } = character;
  const { head, prone, tilt } = LAYOUT[dir];
  const table = ((prone ? PRONE : SUPINE)[frame]);
  const custom = (prone ? character.fall?.prone : character.fall?.supine)?.[frame];
  const limbs = custom ? { ...table, ...custom, legs: custom.legs ?? table.legs, arms: custom.arms ?? table.arms } : table;
  const lean = tilt * (frame === 3 ? 0.4 : 1);
  const angle = radians(((custom?.spine ?? table.spine) + lean) * head);
  const up = [Math.sin(angle), -Math.cos(angle)];
  // A lying body shows less of its width.
  const flat = 1 - 0.22 * Math.abs(Math.sin(angle));
  const across = [Math.cos(angle) * flat, Math.sin(angle) * flat];
  const from = (point, u, v) => [point[0] + up[0] * u + across[0] * v, point[1] + up[1] * u + across[1] * v];
  const hip = [table.hip[0] * head, table.hip[1] - fallenLift];
  const chest = from(hip, build.spine, 0);
  const lower = Math.sign(across[1]) || 1;
  const limb = (root, [first, second], a, b) => {
    const joint = polar(root, radians(first * head), a);
    return { root, joint, end: polar(joint, radians(second * head), b) };
  };
  const leg = (side) => limb(from(hip, -2, side * (build.hips + 0.4) * lower), limbs.legs[side < 0 ? 'far' : 'near'], bones.thigh, bones.shin);
  const arm = (side) => limb(from(chest, -1.5, side * build.lyingHalf * lower), limbs.arms[side < 0 ? 'far' : 'near'], bones.upper, bones.fore);
  return {
    kind, frame, dir, head, prone, up, across, hip, chest,
    legs: { far: leg(-1), near: leg(1) },
    arms: { far: arm(-1), near: arm(1) },
  };
}

export function fallenRows(kind, frame, dir, bare = false, character = CHARACTERS.get(kind)) {
  const { build, skin, lyingArms, legs: legWear, fists, boots, lay } = character;
  const pose = fallenPose(kind, frame, dir);
  const { head, prone, up, across, hip, chest, legs, arms } = pose;
  const canvas = createCanvas('o', character.size);
  const { paint, cellsOf, turned, bone, join } = canvas;
  const back = [-up[0], -up[1]];
  const still = frame === 5;
  // The head keeps its full width: it is round.
  const width = Math.hypot(...across);
  const round = across.map((value) => value / width);
  const neck = [chest[0] + up[0] * character.lyingNeck, chest[1] + up[1] * character.lyingNeck];
  const context = { canvas, pose, character, dir, back, lying: true, neck, round };

  function drawLeg(limb, far, isLeft) {
    const { root, joint, end } = limb;
    const tones = far ? skin.shaded : skin.lit;
    const wear = legWear[isLeft ? 'left' : 'right'] ?? legWear;
    const thigh = bone(root, joint, ...build.thigh, tones, wear.thigh);
    const shin = bone(joint, end, ...build.shin, tones, wear.shin);
    // The boot continues the shin; toes point up on his back, down on his face.
    const length = Math.hypot(end[0] - joint[0], end[1] - joint[1]);
    const along = [(joint[0] - end[0]) / length, (joint[1] - end[1]) / length];
    const toes = (prone ? -1 : 1) * head;
    const shoe = turned(boots.lying, boots.lyingAnchor, end, along, [-along[1] * toes, along[0] * toes]);
    paint('leg', join(thigh, shin, shoe), { over: ['leg', 'torso', 'kilt', 'weapon'] });
    lay.afterLeg?.(context, limb, far);
  }

  function drawArm({ root, joint, end }, isLeft) {
    const wear = lyingArms[isLeft ? 'left' : 'right'] ?? {};
    const upper = bone(root, joint, ...build.upper, skin.lit, wear.upper);
    const fore = bone(joint, end, ...build.fore, skin.lit, wear.fore);
    paint('arm', join(fore, upper), { over: ['torso', 'kilt', 'head', 'leg', 'weapon'], keep: awayFrom(root, 3.4) });
    const fist = fists.free;
    paint('fist', cellsOf(end[0] - fist[1].length / 2 + 0.5, end[1] - 1, fist), { over: ['torso', 'kilt', 'head', 'weapon', 'arm'] });
  }

  // Layers follow the part they belong to, turned with it.
  function drawLayers(stage) {
    for (const layer of character.layers) {
      const rows = layer.rows[dir];
      if (layer.after !== stage || !rows || layer.lying === false) continue;
      const left0 = layer.left?.[dir] ?? 0;
      const top = layer.top?.[dir] ?? layer.top ?? 0;
      const y0 = typeof top === 'number' ? top : 0;
      const options = { over: layer.over, contour: layer.contour, ...layer.lying };
      const [column, line] = character.headNeck;
      const middle = layer.lying?.column?.[dir] ?? -0.5 - left0;
      const cells = {
        chest: () => turned(rows, [middle, character.neckline - y0], chest, across, back),
        head: () => turned(rows, [column - left0, line - y0], neck, round, back),
        waist: () => turned(rows, [middle, -y0], hip, across, back),
      }[layer.on]();
      paint(layer.name ?? 'torso', cells, options);
    }
    lay['after' + stage[0].toUpperCase() + stage.slice(1)]?.(context);
  }

  function drawTrunk() {
    const over = ['arm', 'leg', 'weapon'];
    if (lay.torso) lay.torso(context);
    else paint('torso', turned(character.torso[dir], character.lyingTorsoAnchor(character.torso[dir]), hip, across, back), { over });
    drawLayers('torso');
    if (lay.kilt) lay.kilt(context);
    else {
      const rows = character.kilt[dir];
      const wide = Math.max(...rows.map((row) => row.length));
      paint('kilt', turned(rows, [wide / 2 - 0.5, 0], hip, across, back), { over });
    }
    drawLayers('kilt');
  }

  function drawHead() {
    lay.beforeHead?.(context);
    if (lay.head) lay.head(context);
    else paint('head', turned(character.heads[dir], character.headNeck, neck, round, back), { over: ['torso', 'arm'] });
    drawLayers('head');
  }

  // Which limbs are his left: on his back with the head to the right, the lower ones.
  const nearIsLeft = (head > 0) !== prone;
  drawLayers('start');
  drawArm(arms.far, !nearIsLeft);
  drawLeg(legs.far, true, !nearIsLeft);
  drawTrunk();
  drawLeg(legs.near, false, nearIsLeft);
  drawHead();
  drawArm(arms.near, nearIsLeft);
  drawLayers('arms');
  if (still) {
    // A small wound on the chest or back.
    const [x, y] = [hip[0] + up[0] * 6, hip[1] + up[1] * 6];
    paint('torso', cellsOf(x - 1, y - 1, ['RR.', '.RR']));
  }
  // The weapon lies in front of him, where it fell.
  if (!bare && character.weapon) {
    const tool = toolNamed(character, character.weapon);
    const item = { name: character.weapon, hand: 'ground', at: droppedWeapon(character, dir) };
    if (tool.draw) tool.draw({ ...context, item });
    else drawTool(canvas, tool, item.at);
  }
  const out = droppedLight(character, VIEWS[dir].outside);
  if (out) drawTool(canvas, toolNamed(character, out.name), out.at);
  canvas.outline();
  if (still) canvas.burst(chest[0] - 4 - head * 2, 34 - character.fallenLift, BLOOD);
  return canvas.finish();
}
