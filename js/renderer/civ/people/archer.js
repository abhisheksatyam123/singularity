// The archer: young, slim, light on his feet. Copper hair blown to one side, a
// leather vest, a short pale kilt, dark leg wraps, the quiver over his right shoulder.
// Team colour: scarf, feathers of his arrows, painted hem of the kilt.
import { art, recolour } from './art.js';
import { SQUAT, STANCE, PICKING_REACH } from './clips.js';
import { WALK_SWING } from './sideview.js';
import { defineCharacter } from './character.js';

// Copper hair in three tones, and berries.
const PALETTE = { A: '#a5622f', B: '#74411f', C: '#4a1a18', P: '#b8443a', p: '#5a3a4a' };

// ---------------------------------------------------------------- Heads

const HEADS = {
  S: art(`
    .....A.BB..
    ..AAAABBBC.
    .AAAABBBBC.
    .AABBBBBBCC
    AABBABBBCCC
    ABBlABlBBCC
    BBllllllsBC
    BBhhllhhsCC
    BBewllewsCC
    .BllllssbC.
    .BslllssbC.
    .B.smmsb.C.
    ...bssb....`),
  SW: art(`
    ......A.BB.
    ...AAABBBBC
    ..AAABBBBBC
    .AAABBBBBCC
    .ABBABBBCCC
    .BlABlBBBCC
    .lllllsBBCC
    .hhlhhsBBCC
    .ewlewbsBCC
    .lllllsbBC.
    .slllssbCC.
    ..smmsb..C.
    ...sssb....`),
  W: art(`
    ......A.BB.
    ...AAABBBBC
    ..AAABBBBBC
    .AAABBBBBCC
    .ABABBBBCCC
    .lABBBBBBCC
    .lllsBBBBCC
    .hhlsBBBCCC
    .ewlsbsBBCC
    wllssbbBBC.
    .lllssbBCC.
    .smmssb..C.
    ..ssssb....`),
  NW: art(`
    ....BB.A...
    ..AABBBBC..
    .AAABBBBCC.
    AAABBBBBBCC
    AABBBBBBBCC
    ABBBBBCBBCC
    ABBABBCBCCC
    BBBABBBBCCC
    sBBABBBBCCC
    lsBBBBCBCCC
    .sBBBBCCCC.
    .B.BBCCC.C.
    ....ssb....`),
  N: art(`
    ....BB.A...
    ..AAABBBC..
    .AAABBBBBC.
    AAABBBBBBCC
    AABBBBBBBCC
    ABBBBCBBBCC
    ABBABCBBCCC
    ABBABBBBCCC
    BBBABBBBCCC
    BBBBBBCBCCC
    .BBBBCCBCC.
    .B.BBCC.CC.
    ....ssb....`),
};

// ---------------------------------------------------------------- Vest

// Open at the neck. The dark strap of the quiver runs from his right shoulder to his left hip.
const VEST = {
  S: art(`
    ....ssbb.....
    ..brsssbrmm..
    .brrhsssrrmm.
    .brrhhsbrrmm.
    .brrrhhrrrmm.
    ..brrrhhrrm..
    ..brrrrhhrm..
    ..brrrrrhhm..
    ..brrrrrrhh..
    ..brrrrrmmh..
    ..rrrrrmmmm..`),
  SW: art(`
    ....ssbb....
    ..brssbrmm..
    .brhsssrrmm.
    .brhhsbrrmm.
    .brrhhrrrmm.
    .brrrhhrrmm.
    .brrrrhhrm..
    .brrrrrhhm..
    ..brrrrrhh..
    ..brrrrmmh..
    ..rrrrmmmm..`),
  W: art(`
    ...ssbb...
    .brssrmm..
    brsssrrmm.
    brhsbrrmm.
    brhhrrrmm.
    brrhhrrmm.
    .brrhhrmm.
    .brrrhhmm.
    .brrrrhhm.
    .brrrrmhh.
    .rrrrmmmm.`),
  NW: art(`
    ....ssbb....
    ..brrrrrmm..
    .brrrrrrrmm.
    .brrrrrrrmm.
    .brrrrrrrmm.
    .brrrrrrmmm.
    ..brrrrrmm..
    ..brrrrrmm..
    ..brrrrrmm..
    ..brrrrmmm..
    ..rrrrmmmm..`),
  N: art(`
    ....sssbb....
    ..brrrrrrmm..
    .brrrrrrrrmm.
    .brrrrrrrrmm.
    .brrrrrrrrmm.
    .brrrrrrrmmm.
    ..brrrrrrmm..
    ..brrrrrrmm..
    ..brrrrrrmm..
    ..brrrrrmmm..
    ..rrrrrmmmm..`),
};

// Scarf: one turn around the neck, an end on his chest, or the knot behind.
const SCARF = {
  S: art(`
    ..uuTTTTt..
    .uTTTTTTtt.
    ..tTTTTtt..
    ....ttuTt..
    ......uTt..
    ......TTt..
    .......t...`),
  SW: art(`
    ..uuTTTt..
    .uTTTTTTtt
    ..tTTTttt.
    ....tuTt..
    .....uTt..
    .....TTt..
    ......t...`),
  W: art(`
    .uuTTTTt.
    uTTTTTTtt
    .tTTTttt.
    ...tuTt..
    ....uTt..
    ....TTt..
    .....t...`),
  NW: art(`
    ..uTTTTt...
    .uTTTTTTtt.
    ..tuTttt...
    ..uTt......
    .uTTt......
    .uTt.......
    .Tt........`),
  N: art(`
    ..uTTTTTt..
    .uTTTTTTtt.
    ..tuTtttt..
    ..uTt......
    .uTTt......
    .uTt.......
    .Tt........`),
};

// ---------------------------------------------------------------- Kilt

const KILT = {
  S: art(`
    ..hmmmmmhhh..
    ..wHHHHGGgg..
    .wHHHgHHGGgg.
    .wHHHgHHGGgg.
    .uTTTTTTTTtt.
    .TTTTTTTTttt.
    .wHgHHHgGGgg.
    ..H..HH..Gg..`),
  SW: art(`
    ..hmmmmmhhh..
    ..wHHHHGGgg..
    .wHHgHHHGGgg.
    .wHHgHHHGGgg.
    .uTTTTTTTTtt.
    .TTTTTTTTttt.
    .wHgHHHgGGgg.
    ..H..HH..Gg..`),
  W: art(`
    ..hmmmmhhh..
    ..wHHHGGgg..
    .wHHgHHGGgg.
    .wHHgHHGGgg.
    .uTTTTTTTtt.
    .TTTTTTTttt.
    .wHgHHgGGgg.
    ..H..HH..g..`),
};
KILT.NW = recolour(KILT.S, {});
KILT.N = KILT.S;

// ---------------------------------------------------------------- Quiver

// Seen from the front only its mouth and the feathers show, over the shoulder.
const QUIVER = {
  S: art(`
    ..l.....
    .Tlt..l.
    .Tlt.Tlt
    .Tlt.Tlt
    ..b..Tlt
    ..b...b.
    .kmmmmhh
    ..wHHGGg`),
  SW: art(`
    ......l..
    ..l..Tlt.
    .Tlt.Tlt.
    .Tlt.Tlt.
    .Tlt..b..
    ..b...b..
    .kmmmhh..
    .wHGGg...`),
  W: art(`
    ......l..
    ..l..Tlt.
    .Tlt.Tlt.
    .Tlt.Tlt.
    .Tlt..b..
    ..b...b..
    .kmmmmhh.
    .wHHGGg..
    .wHHGGg..
    .wHHGGg..
    .kkkkkk..
    .wHGGg...
    .wHGGg...
    .wHGg....
    .wHGg....
    ..Gg.....`),
};
const QUIVER_BEHIND = {
  NW: art(`
    ..........l.
    ......l..Tlt
    .....Tlt.Tlt
    .....Tlt.Tlt
    .....Tlt..b.
    ......b...b.
    ....kmmmmhh.
    ....wHHGGg..
    ...wHHGGg...
    ...wHHGGg...
    ...kkkkk....
    ..wHGGg.....
    .wHHGGg.....
    .wHGGg......
    .wHGg.......
    ..Gg........`),
};
QUIVER_BEHIND.N = QUIVER_BEHIND.NW;

// ---------------------------------------------------------------- Soft boots

const NEAR_FEET = {
  flat: art(`
    ..rmh
    ..rmh
    ..rmh
    .rrmmh
    khhhhh`),
  heel: art(`
    ..rmh
    ..rmh
    r.rmh
    krrmmh
    .hhhhh`),
  toe: art(`
    ...rmh
    ...rmh
    ..rrmh
    .rrmh.
    khhh..`),
  hang: art(`
    ..rmh
    ..rmh
    ..rmh
    ..rmh
    ..rm.
    ..h..`),
};
const FAR_FEET = recolour(NEAR_FEET, { r: 'm', m: 'h' });
const VIEW_FEET = {
  flat: art(`
    ..rmh
    ..rmh
    ..rmh
    .rrmmh
    .khhhh`),
  lift: art(`
    ..rmh
    ..rmh
    ..rmh
    ..rmmh
    ..rmh.
    ..hh..`),
};
const FEET = {
  side: Object.fromEntries(Object.keys(NEAR_FEET).map((boot) => [boot, { near: NEAR_FEET[boot], far: FAR_FEET[boot] }])),
  view: {
    S: VIEW_FEET,
    NW: {
      flat: art(`
        ..rmh
        ..rmh
        ..rmh
        .rrmh
        .hhhh`),
      lift: art(`
        ...rmh
        ...rmh
        ..rrmh
        ..rmh.
        ..hh..`),
    },
    N: {
      flat: art(`
        ..rmh
        ..rmh
        ..rmh
        ..rmh
        ..hhh`),
      lift: art(`
        ..rmh
        ..rmh
        ..rmh
        ..kkh
        ..kkh
        ...h.`),
    },
  },
  lying: art(`
    .rr....
    .rmm...
    krmmmmm
    khmmmhh
    .hhhhhh`),
};

const HOLD = art(`
  .ls.
  llsb
  lrsb
  .bb.`);
const FREE = art(`
  .ls.
  llsb
  .bb.`);

// ---------------------------------------------------------------- Bow and arrow

const HALF = 11.5; // half the length of the strung bow
const BRACE = 5; // from the grip to the string
// Which way on the screen the string faces while he only carries the bow.
const STRING_SIDE = { S: 1, SW: 1, W: -1, NW: -1, N: -1 };

function line([x, y], [X, Y]) {
  const steps = Math.max(1, Math.round(Math.max(Math.abs(X - x), Math.abs(Y - y))));
  return Array.from({ length: steps + 1 }, (_, i) => [Math.round(x + ((X - x) * i) / steps), Math.round(y + ((Y - y) * i) / steps)]);
}

// The string is one dark line, so it is added after the outline, which would make it
// three pixels wide. Where it crosses his body it is painted now, but never on the head;
// a drawn string turns pale there, or it would drown in the contours.
function drawString(canvas, cells, head, colour) {
  canvas.outline();
  const now = canvas.finish();
  const { originX, originY } = BOW_CANVAS;
  const inHead = ([x, y]) => head && y < head[1] - 1 && Math.abs(x - head[0]) < 7;
  const taken = ([x, y]) => !(colour === 'o' ? '.o' : '.').includes(now[y + originY]?.[x + originX] ?? '.');
  canvas.paint('string', cells.filter((cell) => taken(cell) && !inHead(cell)).map(([x, y]) => [x, y, colour]));
  const { outline } = canvas;
  canvas.outline = () => {
    outline();
    for (const [x, y] of cells) if (y <= 41) canvas.burst(x, y, ['o']);
  };
}
const BOW_CANVAS = { originX: 40, originY: 21 };

function drawBow({ canvas, pose, item, dir }) {
  const { sin, cos } = item.at;
  const grip = item.at.grip.map(Math.round);
  const drawn = item.hand === 'left' ? pose.plan.drawn : undefined; // 0..1, with an arrow on the string
  const hand = drawn === undefined ? null : pose.right.wrist.map(Math.round);
  let side = item.string ?? (item.hand === 'ground' ? Math.sign(-sin) || 1 : STRING_SIDE[dir]);
  if (pose.plan?.aiming) side = Math.sign(pose.right.shoulder[0] - grip[0]) || 1;
  const half = HALF - (drawn ?? 0) * 1.5;
  const bend = BRACE + (drawn ?? 0);
  const cells = [];
  for (let y = -16; y <= 16; y++) for (let x = -16; x <= 16; x++) {
    const along = x * sin - y * cos;
    const across = (x * cos + y * sin) * side;
    if (Math.abs(along) > half + 0.4) continue;
    const t = Math.abs(along) / half;
    const off = across - bend * t ** 1.8;
    if (off < -1.1 || off > 0.95) continue;
    cells.push([grip[0] + x, grip[1] + y, t < 0.24 ? 'k' : off < -0.1 ? 'b' : 'm']);
  }
  const tip = (end) => [grip[0] + sin * half * end + cos * side * bend, grip[1] - cos * half * end + sin * side * bend];
  const over = ['torso', 'farArm', 'nearArm', 'leg', 'kilt', 'head'];
  canvas.paint('weapon', cells, { over });
  const string = hand ? [...line(tip(1), hand), ...line(hand, tip(-1))] : line(tip(1), tip(-1));
  drawString(canvas, string, item.hand === 'ground' ? null : pose.skull, hand ? 'w' : 'o');
  if (hand) {
    // Straight from the string hand over the bow hand, always seventeen pixels long.
    const from = [hand[0], hand[1]];
    const way = [grip[0] - from[0], grip[1] - 2 - from[1]];
    const size = Math.max(Math.abs(way[0]), Math.abs(way[1])) || 1;
    const shaft = line(from, [from[0] + (way[0] / size) * 20, from[1] + (way[1] / size) * 20]);
    canvas.paint('arrow', shaft.map(([x, y], i) => [x, y, i < 4 ? 'T' : i > 17 ? 'w' : 'l']), { over: [...over, 'weapon', 'string'] });
    const [hx, hy] = shaft[17];
    canvas.paint('arrow', [[hx, hy - 1, 'H'], [hx, hy, 'H'], [hx, hy + 1, 'G']]);
  }
}

// Berry pouch, open at the top, held in the left hand while he gathers.
const POUCH = art(`
  .PPpPp.
  PPpPPpp
  kgggkkk
  gGGgggk
  gGggkkk
  .gkkkk.`);
function drawPouch({ canvas, item, dir }) {
  const [x, y] = item.at.grip;
  // He holds it by the rim, so his hand does not cover the berries.
  const inward = dir === 'NW' || dir === 'N' ? 1 : -1;
  canvas.paint('weapon', canvas.cellsOf(x - 3 + 3 * inward, y - 2, POUCH), { over: ['torso', 'farArm', 'nearArm', 'leg', 'kilt', 'head'] });
}
function drawBerries({ canvas, item }) {
  const [x, y] = item.at.grip;
  canvas.paint('weapon', canvas.cellsOf(x - 3, y + 1, art(`
    PP
    Pp`)), { over: ['torso', 'leg', 'kilt', 'nearArm', 'farArm', 'weapon'] });
}

// ---------------------------------------------------------------- Clips

const UP = [0, 0, 1];
const BOW_HAND = [1, -9.6, 17];
// From the side the bow is carried ahead of him, so quiver and vest stay in sight.
const BOW_AHEAD = [11, -7, 19.5];
const walkFrame = (swing, i) => {
  const bob = [1, 1, 0, 0][i % 4];
  const carry = ([f, r, z]) => [f - 1.5 * swing, r, z - bob];
  return {
    rh: [1 + 5 * swing, 8, 16.6 - bob + Math.abs(swing)], lh: carry(BOW_HAND),
    views: { W: { lh: carry(BOW_AHEAD) } },
  };
};

const SIDEWAYS = [[-7, 5], [7, -5]];
const BOW_ACTION = { hand: 'left', aiming: true, aim: UP };
// Seen from behind, the drawing hand is in front of his chin and only the elbow stands out.
const ELBOW_OUT = { right: [0.3, 1, 0.3] };
const HALF_FROM_BEHIND = { NW: { rh: [6, 3, 26.5], elbows: ELBOW_OUT }, N: { rh: [4.5, 3, 26.5], elbows: ELBOW_OUT } };
const FULL_FROM_BEHIND = { NW: { rh: [2.5, 3, 26.5], elbows: ELBOW_OUT }, N: { rh: [1, 3, 26.5], elbows: ELBOW_OUT } };
// Slung over the left shoulder, its belly outwards, so the curve shows beside his back.
const SLUNG = { name: 'bow', hand: 'back', at: [-4, -8.5, -3], aim: [0.1, -0.15, 1], string: -1 };
const SLUNG_BEHIND = { ...SLUNG, at: [-4, -9, -8], string: 1 };
const SLUNG_SIDE = { name: 'bow', hand: 'back', at: [-11, 0, -5], aim: [0.4, 0, 0.92], string: -1 };
const gathering = (berries, bow = SLUNG) => [
  bow,
  { name: 'pouch', hand: 'left', aim: UP },
  ...(berries ? [{ name: 'berries', hand: 'right', aim: UP }] : []),
];

const picking = (berries, { views, ...pose }) => {
  const side = { also: gathering(berries, SLUNG_SIDE) };
  const behind = { also: gathering(berries, SLUNG_BEHIND) };
  return { also: gathering(berries), ...pose, views: { ...views, SW: side, W: side, NW: behind, N: behind } };
};

defineCharacter({
  kind: 'stone_age_archer',
  palette: PALETTE,
  bones: { thigh: 8.9, shin: 8.8, upper: 6.8, fore: 6.4 },
  build: {
    half: 5.6, shoulders: 26.6, belt: 21.2, hip: 18.9, idleHip: 19.5, spine: 11, idleFeet: 3.5, hips: 2.6, lyingHalf: 5,
    walkWider: { S: -1, SW: 0, NW: 0, N: -1 },
    thigh: [2.2, 1.55], shin: [1.6, 1.25], upper: [2, 1.45], fore: [1.6, 1.25],
  },
  heads: HEADS,
  headTop: 13.5,
  headNeck: [5, 12],
  headLeft: { S: -5, SW: -6, W: -7, NW: -5, N: -5 },
  torso: VEST,
  torsoLeft: { S: -6, SW: -6, W: -5, NW: -6, N: -6 },
  kilt: KILT,
  kiltLeft: { S: -6, SW: -6, W: -6, NW: -6, N: -6 },
  boots: FEET,
  fists: { hold: HOLD, holdAt: [1.5, 1.5], free: FREE },
  legs: { shin: { from: 0.14, to: 9, tones: 'rmh' } },
  arms: {
    left: { fore: { from: 0.3, to: 0.8, tones: 'rmh' } },
    right: { fore: { from: 0.42, to: 0.8, tones: 'rmh' } },
  },
  layers: [
    { on: 'chest', after: 'start', quiver: true, rows: QUIVER, left: { S: -11, SW: 3, W: 2 }, top: -7 },
    { on: 'chest', after: 'torso', quiver: true, rows: QUIVER_BEHIND, left: { NW: -2, N: -1 }, top: -7, over: ['torso'], contour: 'o' },
    { on: 'chest', after: 'head', rows: SCARF, left: { S: -5, SW: -5, W: -5, NW: -5, N: -5 }, top: 2 },
  ],
  weapon: 'bow',
  tools: {
    bow: { draw: drawBow, head: 10 },
    pouch: { draw: drawPouch, head: 4 },
    berries: { draw: drawBerries, head: 4 },
  },
  rest: { hand: 'left', rh: [1, 8, 16.4], lh: BOW_HAND, aim: UP, sway: 0 },
  dropped: { grip: [15, 40], angle: -88 },
  fallenLift: 1,
  dying: [
    { drop: 1, lean: -4, hip: -2, twist: -15, head: -2, feet: STANCE, rh: [5, 1, 23], lh: [4, -11, 20], aim: [0.2, -0.2, 1] },
    { drop: 6, lean: -1, hip: -2, twist: 5, head: 1, feet: SQUAT, rh: [5, 1, 18], lh: [5, -11, 14], aim: [0.3, -0.5, 0.8] },
    { drop: 9.6, lean: 1, hip: 0, head: 2, feet: [[-6, 5], [-7, -5]], kneel: true, rh: [5, 2, 15], lh: [2, -9, 7], dropped: true },
  ],
  clips: {
    idle: {
      cycle: 'idle', views: { W: { lh: BOW_AHEAD } },
      frames: [{}, {}, { rh: [1.8, 8.6, 15.9] }, {}],
    },
    walk: { cycle: 'walk', frames: WALK_SWING.map(walkFrame) },
    attack: {
      tool: 'bow', smear: false, feet: SIDEWAYS, ms: [170, 130, 260, 90, 150, 170],
      turn: { S: -52, SW: 14, W: 0, NW: -20, N: -52 },
      views: { S: { feet: [[-2, 7.5], [3, -8]] }, N: { feet: [[-2, 7.5], [3, -8]] } },
      frames: [
        { ...BOW_ACTION, drawn: 0, drop: 1, lean: 2, twist: -20, lh: [13.5, -3, 20], aim: [0.3, 0, 0.95], rh: [6, 0, 23.5] }, // nock
        { ...BOW_ACTION, drawn: 0.4, drop: 1, lean: 1, twist: -40, lh: [15, -2, 24.5], rh: [7, 0, 26.5], views: HALF_FROM_BEHIND }, // draw
        { ...BOW_ACTION, drawn: 1, drop: 2, lean: -2, hip: -1, twist: -65, lh: [15, -2, 24.5], rh: [2.5, 0, 26.5], views: FULL_FROM_BEHIND }, // full draw
        { ...BOW_ACTION, drop: 1, lean: 1, twist: -55, lh: [15, -2, 24.5], rh: [-6, 4, 27] }, // release
        { ...BOW_ACTION, drop: 2, lean: 3, hip: 1, twist: -30, lh: [15, -3, 21], aim: [0.45, 0, 0.9], rh: [-5, 7, 19] }, // follow-through
        { ...BOW_ACTION, drop: 0, lean: 0, twist: -20, lh: [12.5, -6, 17], aim: [0.25, 0, 0.97], rh: [-4, 7, 32] }, // next arrow
      ],
    },
    gather: {
      feet: SQUAT, reach: PICKING_REACH,
      views: { S: { feet: [[2, 8.5], [-2, -8.5]] } },
      frames: [
        picking(false, { drop: 10, lean: 6, hip: -1, rh: [13, 5, 8], lh: [8, -5, 13], views: { S: { rh: [12, 6, 11] } } }),
        picking(false, { drop: 11, lean: 7, hip: -1, twist: 15, rh: [16, 4, 5], lh: [8, -5, 12], views: { S: { rh: [13, 5.5, 9] } } }),
        picking(true, { drop: 10, lean: 6, hip: -1, twist: 5, rh: [14, 3, 10], lh: [8, -5, 13], views: { S: { rh: [12, 4.5, 13] } } }),
        picking(true, { drop: 9, lean: 5, hip: -1, twist: 5, rh: [10, 1, 17], lh: [8, -5, 13] }),
        picking(false, { drop: 9, lean: 5, hip: -1, rh: [9, -2, 15], lh: [8, -5, 12] }),
        picking(false, { drop: 10, lean: 6, hip: -1, twist: 5, rh: [11, 6, 13], lh: [8, -5, 13] }),
      ],
    },
    hit: {
      tool: 'bow', recoil: true, feet: STANCE,
      frames: [
        { hand: 'left', drop: 2, lean: -5, hip: -2, twist: -15, head: -2, rh: [3, 10, 24], lh: [3, -11, 19], aim: [0.2, -0.25, 1] },
        { hand: 'left', drop: 5, lean: -2, hip: -2, twist: -5, head: 1, rh: [5, 3, 19], lh: [5, -9, 16], aim: [0.1, -0.1, 1] },
      ],
    },
  },
});
