// Jointed figure in body space, projected into any of the five views.
// It draws every frame except the approved ones in sideview.js and the
// falling bodies in fallen.js. What differs between characters comes from
// their own files, through character.js.
import { CHIPS, DUST } from './art.js';
import { LOADS, ROCK_CHIPS, SOIL, SPARK } from './views.js';
import { GROUND, HAND_GAP } from './geometry.js';
import { createCanvas, awayFrom } from './canvas.js';
import { drawTool, TOOLS } from './tools.js';
import { SINKING } from './clips.js';
import { CHARACTERS } from './character.js';
import { LIFT, WALK_SWING, IDLE_BOB } from './sideview.js';
import { carryLight, LAMP } from './lights.js';

// ---------------------------------------------------------------- Views

// Where one pixel forward and one pixel to his right go on the screen.
// near: how much each of them brings a point towards the viewer.
// middle: column of the spine. outside: 1 when his right hand is on the screen left.
export const VIEWS = {
  S: { forward: [0, 0.3], right: [-1, 0], near: [1, 0], middle: 0, outside: 1 },
  SW: { forward: [-0.72, 0.22], right: [-0.86, -0.1], near: [0.7, -0.7], middle: 0, outside: 1 },
  W: { forward: [-1, 0], right: [-0.72, -0.08], near: [0, -1], middle: -1, outside: 1 },
  NW: { forward: [-0.72, -0.22], right: [0.86, -0.1], near: [-0.7, -0.7], middle: 0, outside: -1 },
  N: { forward: [0, -0.3], right: [1, 0], near: [-1, 0], middle: 0, outside: -1 },
};
const SIDE_VIEWS = ['SW', 'W'];

// ---------------------------------------------------------------- Vectors

export const add = (a, b, scale = 1) => a.map((value, i) => value + b[i] * scale);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const size = (a) => Math.hypot(...a);
const unit = (a) => a.map((value) => value / (size(a) || 1));

// Two bones from root towards target. pole is the side the joint bends to.
function reachFor(root, target, first, second, pole) {
  const line = add(target, root, -1);
  const distance = Math.min(Math.max(size(line), 1), first + second - 0.05);
  const along = unit(line);
  const start = (first * first - second * second + distance * distance) / (2 * distance);
  const out = Math.sqrt(Math.max(0, first * first - start * start));
  const sideways = unit(add(pole, along, -dot(pole, along)));
  return { joint: add(add(root, along, start), sideways, out), end: add(root, along, distance) };
}

// Turns a body-space point around the vertical axis, to his right.
function yawed([f, r, z], degrees) {
  const a = (degrees * Math.PI) / 180;
  return [f * Math.cos(a) - r * Math.sin(a), f * Math.sin(a) + r * Math.cos(a), z];
}

// ---------------------------------------------------------------- Walk

// Sole offsets on the screen for the eight phases of one leg.
// Phases 0-4 are planted and step evenly; 5-7 swing the leg forward.
// side: pixels per frame in W, half: in SW and NW. Both must be whole numbers.
export function stepsOf(side = 4, half = 2) {
  const across = [-2 * side, -side, 0, side, 2 * side, 2 * side + 3, 2 * side, -1.5 * side];
  const slanted = [-2 * half, -half, 0, half, 2 * half, 2 * half + 1];
  const still = [0, 0, 0, 0, 0, 0, 0, 0];
  return {
    S: { x: still, y: [1, 1, 0, 0, -1, -1, 0, 1], base: 5, ground: [40, 40] },
    SW: { x: [...slanted, half, -0.5 * half].map(Math.round), y: [0, 0, 0, 0, -1, -1, -1, 0], base: 7, ground: [40, 41] },
    W: { x: across.map(Math.round), y: still, base: 1, ground: [41, 41] },
    NW: { x: [...slanted, 1.5 * half, -0.5 * half].map(Math.round), y: [-1, 0, 0, 0, 0, 0, 0, -1], base: 7, ground: [40, 41] },
    N: { x: still, y: [-1, 0, 0, 0, 1, 1, 0, -1], base: 5, ground: [40, 40] },
    // The same stride in body space, for the bend of the knees.
    forward: [7, 3.5, 0, -3.5, -7, -8, -4, 4].map((value) => (value * side) / 4),
  };
}
const STEPS = stepsOf();

function walkingFoot(character, dir, phase, isRight) {
  const table = character.steps ?? STEPS;
  const steps = table[dir];
  const { right } = VIEWS[dir];
  const across = Math.sign(right[0]) * (isRight ? 1 : -1);
  const wider = character.build.walkWider;
  const wide = dir === 'W' ? 0 : wider[dir] ?? (typeof wider === 'number' ? wider : 0);
  // A swinging far foot keeps clear of the leg that carries the weight.
  const clear = dir === 'SW' && isRight && phase > 4 ? -2 : dir === 'NW' && isRight && phase > 5 ? 2 : 0;
  const high = (character.lift ?? LIFT)[phase] + (dir === 'S' || dir === 'N' ? (phase > 4 ? 2 : 0) : 0);
  let boot = 'flat';
  if (SIDE_VIEWS.includes(dir)) boot = (character.bootPhases ?? ['heel', 'flat', 'flat', 'flat', 'toe', 'toe', 'hang', 'heel'])[phase];
  else if (phase > 4 && phase < 7) boot = 'lift';
  if (dir === 'SW' && phase === 0) boot = 'flat';
  return {
    boot,
    phase,
    at: [(steps.base + wide) * across + steps.x[phase] + clear, steps.ground[isRight ? 0 : 1] + steps.y[phase] - high],
    space: [table.forward[phase], (isRight ? 1 : -1) * (dir === 'W' ? 3 : 5), 2 + high],
  };
}

// ---------------------------------------------------------------- Plans

// Poses that every character has: breathing, walking and hauling.
// rest.walkLeft: how far out and how high the free hand swings.
// rest may also hold a lasting posture (an old man's bent back) and the tool hand.
const postureOf = ({ lean, hip, drop, head, hand, also }) => ({ lean, hip, drop, head, hand, also });
const CYCLES = {
  idle({ rest }, frame) {
    // A long weapon is carried steadily: rest.sway 0 keeps its shaft one clean line.
    const sway = [0, 0.05, -0.03, -0.06][frame] * (rest.sway ?? 1);
    const bob = IDLE_BOB[frame];
    const lh = Array.isArray(rest.lh) ? add(rest.lh, [0, 0, -bob]) : rest.lh;
    return { ...postureOf(rest), bob, rh: add(rest.rh, [0, 0, -bob]), aim: add(rest.aim, [0, sway, 0]), lh, slide: rest.slide, tool: true };
  },
  walk({ rest, walkBob }, frame) {
    const swing = WALK_SWING[frame];
    const bob = walkBob[frame % 4];
    const [out, height] = rest.walkLeft ?? [];
    return {
      ...postureOf(rest), bob, lean: 1 + (rest.lean ?? 0), swing, tool: true, slide: rest.walkSlide ?? rest.slide,
      rh: add(rest.rh, [1.5 * swing, 0, -bob - 0.8 * swing]), aim: add(rest.walkAim ?? rest.aim, [0.08 * swing, 0.03 * swing, 0].map((value) => value * (rest.sway ?? 1))),
      lh: rest.walkLeft ? [1 - 5 * swing, out, height - bob + Math.abs(swing)] : rest.lh,
    };
  },
  // The load rides on the left shoulder; the right arm swings free.
  haul({ walkBob }, frame) {
    const swing = WALK_SWING[frame];
    const bob = walkBob[frame % 4];
    return {
      bob, lean: 2, swing, load: [-2, -8.5, 36.5 - bob],
      lh: [4, -9.5, 34 - bob], rh: [1 + 5 * swing, 8.5, 16.8 - bob + Math.abs(swing)],
    };
  },
};

// What the figure does in one frame: a pose in body space.
function planFor(character, clip, frame, dir) {
  const action = character.clips[clip];
  let plan;
  if (clip === 'death') {
    plan = { action: true, hand: character.rest.hand, tool: !character.dying[frame].dropped, ...character.dying[frame] };
  } else if (action.cycle) {
    plan = { ...CYCLES[action.cycle](character, frame), ...action.frames?.[frame] };
  } else {
    const armed = Boolean(action.tool);
    plan = { feet: action.feet, also: action.also, tool: armed, swings: armed, action: true, ...action.frames[frame] };
  }
  return { ...plan, ...action.views?.[dir], ...plan.views?.[dir] };
}

export const toolNamed = (character, name) => ({ ...TOOLS[name], ...character.tools[name] });

// ---------------------------------------------------------------- Pose

export function rigPose(kind, clip, frame, dir, character = CHARACTERS.get(kind)) {
  const { build, bones } = character;
  const action = character.clips[clip];
  const view = VIEWS[dir];
  let plan = planFor(character, clip, frame, dir);
  if (character.light) plan = carryLight(character, clip, dir, plan, view.outside);
  const { bob = 0, drop = 0, lean = 0, hip = 0, twist = 0, swing = 0, slide = 0 } = plan;
  const low = bob + drop;
  const turns = character.swing[dir];
  const cocked = (action.cocks ?? [1, 2]).includes(frame);
  const swinging = plan.swings && !action.recoil;
  // turn: one direction for the whole clip. Otherwise the views turn the swing.
  const yaw = plan.straight ? 0 : action.turn ? action.turn[dir] : swinging ? turns[cocked ? 'cocked' : 'struck'] : 0;
  const twoHanded = typeof plan.lh === 'string' || typeof plan.lh === 'number';
  const together = twoHanded || Boolean(action.turn);
  // Where the plan puts the right hand, moved clear of the body in this view.
  let reach = yawed(plan.rh, yaw);
  if (swinging && cocked && !action.turn && !plan.straight) reach = add(reach, [0, turns.out, 0]);
  if (action.nudge?.[dir] && !plan.views?.[dir]) reach = add(reach, action.nudge[dir]);
  if (plan.tool && !swinging && plan.hand !== 'left') reach = add(reach, character.carry[dir] ?? turns.carry);
  if (action.reach) reach = add(reach, action.reach[dir]);
  // Seen from the front or behind, a man thrown back also sways to his left.
  const sways = (action.recoil || clip === 'death') && (dir === 'S' || dir === 'N');
  const aside = plan.aside ?? (sways ? lean * 0.8 : 0);
  const project = ([f, r, z]) => [
    view.middle + view.forward[0] * f + view.right[0] * r,
    GROUND - z + view.forward[1] * f + view.right[1] * r,
  ];
  const nearness = ([f, r]) => view.near[0] * f + view.near[1] * r;

  // Shoulders come down as the back bends over a fixed spine.
  const bent = build.spine - Math.sqrt(Math.max(0, build.spine ** 2 - (lean - hip) ** 2));
  const shoulderHeight = build.shoulders - low - bent;
  const turn = ((twist - 14 * swing - yaw * (together ? 0.8 : 0.5)) * Math.PI) / 180;
  const shoulder = (side) => [
    lean + side * build.half * Math.sin(turn),
    aside + side * build.half * Math.cos(turn),
    shoulderHeight,
  ];

  // Arms.
  const arm = (side, target) => {
    const root = shoulder(side);
    const raised = target[2] > root[2] + 3;
    const pole = plan.elbows?.[side > 0 ? 'right' : 'left'] ?? (raised ? [0.4, side, -0.2] : [-0.6, side * 0.7, -0.7]);
    const { joint, end } = reachFor(root, target, bones.upper, bones.fore, pole);
    return {
      side,
      space: [root, joint, end],
      target,
      shoulder: project(root),
      elbow: project(joint),
      wrist: project(end),
      front: (nearness(joint) + nearness(end)) / 2 > -2,
    };
  };
  const aim = unit(yawed(plan.aim ?? [0, 0, 1], clip === 'death' ? SINKING[dir] : yaw));
  let right = arm(1, reach);
  let left;
  if (!twoHanded) {
    let rest = action.turn ? yawed(plan.lh, yaw) : plan.lh;
    if (action.reach) rest = add(rest, action.reach[dir].map((value, i) => (i === 1 ? -value : value)));
    left = arm(-1, rest);
  } else {
    // The left hand slides along the haft, and the tool comes closer, until both hands reach it.
    const hold = { haft: HAND_GAP, fore: 7 }[plan.lh] ?? plan.lh;
    const inward = unit(add(shoulder(-1), right.space[2], -1));
    for (let pull = 0; pull <= 9; pull += 0.5) {
      right = arm(1, add(reach, inward, pull));
      for (const share of [1, 0.85, 0.7, 0.62]) {
        left = arm(-1, add(right.space[2], aim, hold * share));
        if (size(add(left.target, left.space[2], -1)) < 0.6) break;
      }
      if (size(add(left.target, left.space[2], -1)) < 0.6) break;
    }
  }

  // Legs.
  const legs = [1, -1].map((side) => {
    const isRight = side === 1;
    let foot;
    if (action.cycle === 'walk' || action.cycle === 'haul') {
      foot = walkingFoot(character, dir, (frame + (isRight ? 4 : 0)) % 8, isRight);
    } else {
      const [f, wide, up = 0] = plan.feet?.[isRight ? 0 : 1] ?? [0, side * build.idleFeet];
      const r = wide * build.stance;
      const at = project([f, r, up]).map(Math.round);
      at[1] = Math.min(GROUND, at[1]);
      const back = SIDE_VIEWS.includes(dir) ? 'toe' : 'lift';
      foot = { boot: plan.kneel || up > 0 ? back : 'flat', at, space: [f, r, 2 + up] };
    }
    const hipJoint = [hip, side * build.hips, (action.cycle === 'idle' ? build.idleHip : build.hip) - low];
    const { joint, end } = reachFor(hipJoint, foot.space, bones.thigh, bones.shin, [1, side * (plan.kneesOut ?? 0.35), 0]);
    const [dx, dy] = character.boots.ankles[foot.boot];
    return {
      isRight, ...foot, space3: [hipJoint, joint, end],
      root: project(hipJoint), knee: project(joint), ankle: [foot.at[0] + dx, foot.at[1] + dy],
      nearness: nearness([foot.space[0] * 0.3, foot.space[1]]),
    };
  }).sort((a, b) => a.nearness - b.nearness);

  // Tool: its direction on the screen, how much it is foreshortened, and which side cuts.
  const zero = project([0, 0, 0]);
  const place = (at, direction, moved = 0) => {
    const flat = project(direction).map((value, i) => value - zero[i]);
    const shown = Math.hypot(...flat) || 0.01;
    const cutting = unit(add([0.7, 0, -0.7], direction, -dot([0.7, 0, -0.7], direction)));
    const edge = project(cutting).map((value, i) => value - zero[i]);
    const sin = flat[0] / shown;
    const cos = -flat[1] / shown;
    const facing = edge[0] * cos + edge[1] * sin;
    return {
      grip: project(at), sin, cos,
      length: Math.max(0.62, Math.min(1.05, shown)),
      breadth: Math.max(0.75, Math.min(1, Math.hypot(...edge))),
      flip: Math.abs(facing) < 0.3 ? view.outside : facing < 0 ? 1 : -1,
      slide: moved,
    };
  };
  // held: every tool in this frame. hand: 'right', 'left', 'back' or 'ground'.
  const main = action.tool ?? character.weapon;
  const held = [];
  if (main && plan.dropped) held.push({ name: main, hand: 'ground', at: droppedWeapon(character, dir) });
  else if (main && plan.tool) held.push({ name: main, hand: plan.hand ?? 'right', aim: plan.aim ?? [0, 0, 1], slide });
  for (const other of plan.also ?? []) held.push({ ...other, aim: other.aim ?? [0, 0, 1] });
  for (const item of held) {
    if (item.at?.grip) continue;
    const along = item.hand === 'right' && item.name === main ? aim : unit(yawed(item.aim, item.hand === 'back' || item.hand === 'belt' ? 0 : yaw));
    const from = item.hand === 'left' ? left.space[2] : item.hand === 'back' || item.hand === 'belt' ? add(item.at, [lean, 0, shoulderHeight]) : right.space[2];
    item.at = place(from, along, item.slide);
    item.space = { from, along };
  }

  // The working end of the main tool, and the ground below it, for dust and chips.
  const first = held[0];
  const headOf = first && toolNamed(character, first.name).head - (first.at.slide ?? 0);
  const headAt = first && [
    first.at.grip[0] + headOf * first.at.length * first.at.sin,
    first.at.grip[1] - headOf * first.at.length * first.at.cos,
  ];
  const landing = first?.space && project(add(first.space.from, first.space.along, headOf).map((value, i) => (i === 2 ? 0 : value)));
  return {
    kind, clip, frame, dir, view, plan, action, lean, hip, swing, legs, right, left, held, twoHanded, headAt, landing, project,
    chest: project([lean, aside, shoulderHeight]),
    waist: project([hip, 0, build.belt - low]),
    skull: project([lean + (lean - hip) * 0.3 + (plan.head ?? 0), aside * 1.4, shoulderHeight]),
    load: plan.load ? project(dir === 'NW' ? add(plan.load, [0, -6, -1]) : plan.load) : null,
  };
}

// The weapon after it has fallen: flat on the ground, the same in every frame.
export function droppedWeapon(character, dir) {
  const { outside } = VIEWS[dir];
  const { grip, angle, slide = 0 } = character.dropped;
  const turned = (angle * outside * Math.PI) / 180;
  const raise = toolNamed(character, character.weapon).lyingRaise ?? 0;
  return { grip: [grip[0] * outside, grip[1] - raise], sin: Math.sin(turned), cos: Math.cos(turned), flip: -outside, slide };
}

// ---------------------------------------------------------------- Drawing

// Squeezes or stretches art to a number of rows and slides it from top to bottom.
export function fitted(rows, count, slide) {
  return Array.from({ length: count }, (_, j) => {
    const t = count > 1 ? j / (count - 1) : 0;
    return { row: rows[Math.round(t * (rows.length - 1))], slide: Math.round(slide(t)) };
  });
}

// bare: without tools, to judge the figure by its body alone.
export function rigRows(kind, clip, frame, dir, load, bare = false, character = CHARACTERS.get(kind)) {
  const { build, skin, arms, legs: legWear, fists, boots, draw } = character;
  const pose = rigPose(kind, clip, frame, dir, character);
  const { view, plan, right, left, twoHanded } = pose;
  const canvas = createCanvas(plan.action ? 'o' : 'm', character.size);
  const { paint, cellsOf, bone, join } = canvas;
  const side = SIDE_VIEWS.includes(dir);
  const tools = bare ? pose.held.filter((item) => item.light) : pose.held;

  // Where the art of head, chest and waist goes; also what a character's own drawing gets.
  const context = {
    canvas, pose, character, dir, lying: false,
    headLeft: character.headLeft[dir] + pose.skull[0],
    headTop: pose.skull[1] - character.headTop,
    chestTop: pose.chest[1] - character.neckline,
  };

  function drawLeg({ isRight, boot, at, root, knee, ankle }) {
    const shaded = view.near[1] < 0 && isRight;
    const tones = shaded ? skin.shaded : skin.lit;
    const wear = legWear[isRight ? 'right' : 'left'] ?? legWear;
    const thigh = bone(root, knee, ...build.thigh, tones, wear.thigh);
    const shin = bone(knee, ankle, ...build.shin, tones, wear.shin);
    const rows = side ? boots.side[boot][shaded ? 'far' : 'near'] : boots.view[dir][boot];
    const shoe = cellsOf(at[0] + boots.left, at[1] + 1 - rows.length, rows);
    paint('leg', join(thigh, shin, shoe), { over: ['leg'], contour: 'o' });
  }

  function drawArm({ side: hand, shoulder, elbow, wrist }, inFront) {
    const wear = arms[hand > 0 ? 'right' : 'left'] ?? {};
    const upper = bone(shoulder, elbow, ...build.upper, skin.lit, wear.upper);
    const fore = bone(elbow, wrist, ...build.fore, skin.lit, wear.fore);
    paint(hand > 0 ? 'farArm' : 'nearArm', join(fore, upper), {
      over: ['torso', 'kilt', 'farArm', 'nearArm', 'head', 'leg'],
      keep: awayFrom(shoulder, build.armClear),
    });
    const piece = character.shoulderPiece?.[dir];
    const [px, py] = character.shoulderPieceAt ?? [4, 4];
    if (piece && inFront) paint('torso', cellsOf(shoulder[0] - px, shoulder[1] - py, piece));
  }

  function drawFist({ elbow, wrist }, holding) {
    const over = ['weapon', 'torso', 'kilt', 'fist', 'leg', 'head', 'load'];
    if (holding) {
      paint('fist', cellsOf(wrist[0] - fists.holdAt[0], wrist[1] - fists.holdAt[1], fists.hold), { over });
      return;
    }
    // The free hand closes just past the wrist, in line with the forearm.
    const reach = Math.hypot(wrist[0] - elbow[0], wrist[1] - elbow[1]) || 1;
    const x = wrist[0] + ((wrist[0] - elbow[0]) / reach) * fists.past;
    const y = wrist[1] + ((wrist[1] - elbow[1]) / reach) * fists.past;
    const wide = Math.max(...fists.free.map((row) => row.length));
    const at = [x - (wide - 1) / 2, y - (fists.free.length - 1) / 2];
    paint('fist', cellsOf(...at, fists.free), { over, contour: fists.contour });
  }

  // Art rows between the shoulders and the belt, slid along the bent back.
  function drawTorso() {
    if (draw.torso) return draw.torso(context);
    const rows = (plan.action && plan.swings && character.torsoInAction?.[dir]) || character.torso[dir];
    const top = context.chestTop + character.torsoTop;
    const count = Math.max(4, Math.round(pose.waist[1]) - Math.round(top) + 1);
    const [from, to] = [pose.chest[0], pose.waist[0]];
    const cells = fitted(rows, count, (t) => from + (to - from) * t).flatMap(({ row, slide }, j) =>
      cellsOf(character.torsoLeft[dir] + slide, Math.round(top) + j, [row]));
    return paint('torso', cells, {
      over: ['farArm', 'nearArm'],
      contour: plan.action ? 'o' : 'r',
      keep: (x, y) => awayFrom(right.shoulder, 3.6)(x, y) && awayFrom(left.shoulder, 3.6)(x, y),
    });
  }

  function drawHead() {
    if (draw.head) return draw.head(context);
    return paint('head', cellsOf(context.headLeft, context.headTop, character.heads[dir]));
  }

  function drawKilt() {
    if (draw.kilt) return draw.kilt(context);
    return paint('kilt', cellsOf(character.kiltLeft[dir] + pose.waist[0], pose.waist[1], character.kilt[dir]));
  }

  // Extra pieces of costume that belong to one stage of the drawing.
  function drawLayers(stage) {
    for (const layer of character.layers) {
      if (layer.after !== stage || !layer.rows[dir] || layer.standing === false) continue;
      const left0 = layer.left?.[dir] ?? 0;
      const top = layer.top?.[dir] ?? layer.top ?? 0;
      const y0 = typeof top === 'number' ? top : 0;
      const place = {
        chest: () => [left0 + Math.round(pose.chest[0]), Math.round(context.chestTop) + y0],
        head: () => [context.headLeft + left0, context.headTop + y0],
        waist: () => [pose.waist[0] + left0, pose.waist[1] + y0],
      }[layer.on]();
      const slide = layer.trail ? (row) => Math.round(layer.trail(pose, row)) : undefined;
      paint(layer.name ?? 'torso', cellsOf(...place, layer.rows[dir], slide), { over: layer.over, contour: layer.contour });
    }
    draw['after' + stage[0].toUpperCase() + stage.slice(1)]?.(context);
  }

  // A buckler follows the free forearm. Two-handed weapons carry it on the back.
  function drawShield() {
    const [x, y] = onBack ? pose.chest : left.wrist;
    const kind = character.shield, cells = [];
    const oy = onBack ? 4 : 0;
    const narrow = dir === 'W' ? 1.65 : 1.15;
    if (kind === 'scutum') {
      // Curved rectangular Iron legionary shield: team-colour face, brass rim, gold wing bar, steel boss (no fixed red).
      const hw = dir === 'W' ? 4 : 5;
      for (let j = -9; j <= 9; j++) for (let i = -hw; i <= hw; i++) {
        const edge = Math.abs(i) === hw || Math.abs(j) === 9;
        const boss = Math.hypot(i * 1.1, j) < 2.2;
        const rim = i + j < 0;
        const stripe = Math.abs(j) <= 1 && Math.abs(i) >= 2;
        let col = edge ? (rim ? 'y' : 'z') : boss ? (rim ? 'V' : 'Y') : stripe ? (rim ? 'y' : 'Y') : (rim ? 'u' : Math.abs(i) > hw - 2 ? 't' : 'T');
        cells.push([Math.round(x) + i, Math.round(y) + j + oy, col]);
      }
    } else if (kind === 'heater') {
      // Medieval steel-trimmed heater shield (distinct compact shield for skirmisher/general).
      for (let j = -7; j <= 7; j++) {
        const hw = Math.round((j < -1 ? 4.8 : 4.8 * Math.max(0, 1 - (j + 1) / 9)) / (dir === 'W' ? 1.35 : 1));
        for (let i = -hw; i <= hw; i++) {
          const edge = Math.abs(i) === hw || j === -7;
          const rim = i + j < 0;
          const chev = Math.abs(j - Math.abs(i) + 1) <= 0.7;
          const col = edge ? (rim ? 'V' : 'I') : chev ? (rim ? 'y' : 'Y') : (rim ? 'u' : 'T');
          cells.push([Math.round(x) + i, Math.round(y) + j + oy, col]);
        }
      }
    } else if (kind === 'kite') {
      // Medieval heater/kite shield: flat top, tapering point, steel rim, team heraldry.
      for (let j = -8; j <= 9; j++) {
        const hw = Math.round((j < -1 ? 5.5 : 5.5 * Math.max(0, 1 - (j + 1) / 11)) / (dir === 'W' ? 1.35 : 1));
        for (let i = -hw; i <= hw; i++) {
          const edge = Math.abs(i) === hw || j === -8;
          const rim = i + j < 0;
          const cross = Math.abs(i) <= 0 || Math.abs(j + 2) <= 0;
          const col = edge ? (rim ? 'v' : 'I') : cross ? (rim ? 'y' : 'Y') : (rim ? 'T' : 't');
          cells.push([Math.round(x) + i, Math.round(y) + j + oy, col]);
        }
      }
    } else if (kind === 'round_iron' || kind === 'buckler') {
      const rad = kind === 'buckler' ? 5.2 : 7.0;
      for (let j = -Math.ceil(rad); j <= Math.ceil(rad); j++) for (let i = -Math.ceil(rad); i <= Math.ceil(rad); i++) {
        const r = Math.hypot(i * narrow, j);
        if (r > rad) continue;
        const rim = i + j < 0;
        const col = r > rad - 1.1 ? (rim ? 'v' : 'I') : r < 2.1 ? (rim ? 'V' : 'N') : (rim ? 'T' : 't');
        cells.push([Math.round(x) + i, Math.round(y) + j + oy, col]);
      }
    } else {
      const metal = kind === 'scale';
      for (let j = -7; j <= 7; j++) for (let i = -6; i <= 6; i++) {
        const r = Math.hypot(i * (dir === 'W' ? 1.65 : 1.2), j);
        if (r > 7.2) continue;
        const rim = i + j < 0;
        const face = metal ? (rim ? 'T' : 't') : (j % 3 ? 'b' : 'r');
        const colour = r > 6.4 ? 'h' : r > 5 || r < 2.5 ? (rim ? (metal ? 'y' : 'l') : 'J') : face;
        cells.push([Math.round(x) + i, Math.round(y) + j + oy, colour]);
      }
    }
    paint('shield', cells, { over: ['torso', 'kilt', 'leg', 'nearArm', 'farArm'] });
  }

  function drawLoad() {
    const art = LOADS[load ?? 'hide'][dir === 'S' || dir === 'N' ? 'end' : 'side'];
    const wide = Math.max(...art.map((row) => row.length));
    paint('load', cellsOf(pose.load[0] - wide / 2, pose.load[1] - art.length / 2, art), {
      over: ['torso', 'head', 'nearArm'], contour: 'o',
    });
  }

  function drawTools(hand) {
    for (const item of tools) {
      if (item.hand !== hand) continue;
      const tool = toolNamed(character, item.name);
      if (tool.draw) tool.draw({ ...context, item });
      else drawTool(canvas, tool, item.at);
    }
  }
  const holds = (hand) => tools.some((item) => item.hand === hand);
  const rightHolds = holds('right');
  const leftHolds = twoHanded || holds('left');

  // Back to front.
  const behind = view.near[0] >= 0 && view.near[1] <= 0 && dir !== 'NW' && dir !== 'N';
  const shield = !bare && character.shield && clip !== 'death' && clip !== 'gather';
  const onBack = plan.lightPlace === 'left' || (character.shieldOnBack ?? (character.weapon === 'spear' || character.weapon === 'bow' || character.weapon === 'pike' || character.weapon === 'halberd' || character.weapon === 'crossbow' || character.weapon === 'handgonne'));
  if (shield && !onBack && !left.front) drawShield();
  drawLayers('start');
  if (behind) drawTools('back');
  pose.legs.forEach(drawLeg);
  drawLayers('legs');
  if (!right.front) {
    if (twoHanded && !left.front) drawArm(left, false);
    drawArm(right, false);
    drawTools('right');
    drawFist(right, rightHolds);
    if (twoHanded && !left.front) drawFist(left, true);
  }
  if (!left.front && !(twoHanded && !right.front)) {
    drawArm(left, false);
    drawTools('left');
    drawFist(left, leftHolds);
  }
  drawTorso();
  drawLayers('torso');
  drawHead();
  drawLayers('head');
  drawKilt();
  drawLayers('kilt');
  if (shield && onBack && (dir === 'N' || dir === 'NW')) drawShield();
  if (!behind) { drawTools('back'); drawTools('belt'); }
  // From behind on the left the load hides the hand that steadies it.
  const hidden = pose.load && dir === 'NW';
  if (hidden) drawArm(left, true);
  if (pose.load) drawLoad();
  if (left.front && !twoHanded && !hidden) {
    drawArm(left, true);
    drawTools('left');
    drawFist(left, leftHolds);
    if (shield && !onBack) drawShield();
  }
  if (right.front) {
    drawArm(right, true);
    if (twoHanded && left.front) drawArm(left, true);
    drawTools('right');
    drawFist(right, rightHolds);
    if (twoHanded && left.front) drawFist(left, true);
  } else if (twoHanded && left.front) {
    drawArm(left, true);
    drawFist(left, true);
  }
  drawLayers('arms');
  if (behind) drawTools('belt');
  if (plan.lightPlace === 'chest' && dir !== 'N' && dir !== 'NW') {
    const [x, y] = pose.chest;
    paint('lamp', cellsOf(x + (dir === 'W' ? -5 : dir === 'SW' ? -4 : 2), y + 3, ['kkkk', 'k' + LAMP + LAMP + 'k', 'k' + LAMP + LAMP + 'k', 'kkkk']));
  }
  drawTools('ground');

  canvas.outline();
  if (!bare) drawEffects(canvas, pose, character);
  draw.effects?.(context);
  return canvas.finish();
}

const BURSTS = { chips: CHIPS, rock: ROCK_CHIPS, soil: SOIL, spark: SPARK, dust: DUST };

// Strike: a crescent behind the tool head, or a streak behind a thrust.
// Impact: chips, rock, soil, sparks or dust.
function drawEffects(canvas, pose, character) {
  const { kind, clip, frame, dir, headAt, right, action } = pose;
  if (!action.tool || action.recoil || action.cycle) return;
  const smearAt = action.smearAt ?? 3;
  if (frame === smearAt && action.smear !== false) {
    const before = rigPose(kind, clip, frame - 1, dir, character).headAt;
    if (action.smear === 'streak') {
      canvas.streak(headAt, pose.held[0].at, action.streak);
    } else {
      const pivot = right.shoulder;
      const turn = (headAt[0] - pivot[0]) * (before[1] - pivot[1]) - (headAt[1] - pivot[1]) * (before[0] - pivot[0]);
      canvas.smear(pivot, headAt, character.build.heavy, turn > 0 ? 1 : -1);
    }
  }
  if (frame === smearAt + 1 && action.effect) {
    const rows = BURSTS[action.effect] ?? action.effect;
    const wide = Math.max(...rows.map((row) => row.length));
    const edge = character.size.originX - 2;
    // Beyond the tool head, on the side it struck.
    const side = Math.sign(headAt[0] - right.shoulder[0]) || -1;
    const gap = action.effectGap ?? 5;
    const ground = GROUND - rows.length + 1;
    const inAir = action.effect === 'chips' || action.effect === 'spark' || action.effectInAir;
    let x, y;
    if (action.effectTip) {
      const tip = pose.held[0]?.at;
      const dx = tip ? tip.sin : side;
      const dy = tip ? -tip.cos : -1;
      const dist = action.effectGap ?? 3;
      x = Math.round(headAt[0] + dx * dist - wide / 2);
      y = Math.round(headAt[1] + dy * dist - rows.length / 2);
    } else {
      x = headAt[0] + side * (wide / 2 + gap) - wide / 2;
      y = inAir ? headAt[1] : pose.landing[1] - rows.length + 1;
    }
    canvas.burst(Math.max(-edge, Math.min(edge - wide, x)), Math.min(ground, y), rows);
  }
}
