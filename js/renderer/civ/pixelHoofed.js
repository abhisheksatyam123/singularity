/**
 * Pixel art of the campaign's hoofed animals: deer (stag and doe), fawn, gazelle, boar, piglet.
 * Each animal is built from hand-drawn parts (body, neck with head, antlers, tail) and jointed legs whose
 * joints are placed by hand for every frame. Faces right. Tools and coordinates: hoofedRig.js.
 */
import { HOOFED_PALETTE, cropClip, drawLeg, newGrid, outline, put, stamp } from './hoofedRig.js';
import { DEAD_KINDS, WILDLIFE_CLIPS } from './wildlifeClips.js';

export { HOOFED_PALETTE };

export const HOOFED_KINDS = Object.freeze(['deer', 'fawn', 'gazelle', 'boar', 'piglet']);

/*
 * Walk: each leg goes through 8 steps. 0-4 the hoof is down and travels back at an even speed, 5-7 it swings
 * forward. Numbers are the sideways offset of each leg row, from the hip down; a shorter list is a lifted hoof.
 */
const LONG_WALK = {
  hind: [
    [0, 0, -1, -1, 0, 1, 2, 3], [0, 0, -1, -1, 0, 0, 1, 2], [0, 0, -1, -2, -1, -1, 0, 0], [0, -1, -1, -2, -2, -2, -1, -1],
    [0, -1, -2, -3, -3, -4, -4, -3], [0, 0, -1, -2, -3, -3], [0, 1, 0, -1, 0, 1], [0, 1, 0, 0, 1, 2, 3],
  ],
  fore: [
    [0, 0, 1, 1, 2, 2, 3, 3], [0, 0, 0, 1, 1, 1, 2, 2], [0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, -1, -1, -1, -1],
    [0, 0, -1, -1, -2, -2, -3, -3], [0, 0, 1, 1, 0, 0], [0, 1, 2, 2, 2, 1], [0, 1, 1, 2, 3, 3, 3],
  ],
};
const FAWN_WALK = {
  hind: [
    [0, 0, -1, -1, 0, 1, 2], [0, 0, -1, -1, 0, 0, 1], [0, 0, -1, -1, -1, 0, 0], [0, -1, -1, -2, -1, -1, -1],
    [0, -1, -2, -2, -2, -3, -2], [0, 0, -1, -2, -2], [0, 1, 0, 0, 1], [0, 1, 0, 0, 1, 2],
  ],
  fore: [
    [0, 0, 1, 1, 1, 2, 2], [0, 0, 0, 0, 1, 1, 1], [0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, -1, -1, -1],
    [0, 0, 0, -1, -1, -2, -2], [0, 0, 1, 1, 0], [0, 1, 2, 2, 1], [0, 1, 1, 2, 2, 2],
  ],
};
const BOAR_WALK = {
  hind: [
    [0, 0, 0, 1, 2, 3], [0, 0, 0, 0, 1, 2], [0, 0, -1, -1, 0, 0], [0, -1, -1, -2, -2, -1],
    [0, -1, -2, -2, -3, -3], [0, 0, -1, -2, -3], [0, 1, 0, 0], [0, 1, 1, 2, 3],
  ],
  fore: [
    [0, 0, 1, 1, 2, 3], [0, 0, 0, 1, 1, 2], [0, 0, 0, 0, 0, 0], [0, 0, 0, -1, -1, -1],
    [0, 0, -1, -2, -2, -3], [0, 0, 1, 0, -1], [0, 1, 2, 2], [0, 1, 2, 2, 3],
  ],
};
const PIGLET_WALK = {
  hind: [[0, 0, 1, 2], [0, 0, 0, 1], [0, -1, 0, 0], [0, -1, -1, -1], [0, -1, -2, -2], [0, -1, -2], [0, 0, 0], [0, 1, 1]],
  fore: [[0, 0, 1, 2], [0, 0, 1, 1], [0, 0, 0, 0], [0, 0, 0, -1], [0, 0, -1, -2], [0, 0, -1], [0, 1, 1], [0, 1, 2]],
};

/** Legs of walk step n: near hind lands first, then near fore, far hind, far fore, a quarter cycle apart. */
function walkLegs(table, n) {
  return { nh: table.hind[n], nf: table.fore[(n + 6) % 8], fh: table.hind[(n + 4) % 8], ff: table.fore[(n + 2) % 8] };
}
function walkClip(table, more) { return more.map((m, n) => ({ ...walkLegs(table, n), ...m })); }

/* ---------------------------------------------------------------- deer */

const DEER = {
  legTop: -7,
  hips: { nh: -6, fh: -4, nf: 4, ff: 6 },
  neck: [4, -11],
  near: { up: 'b', lo: 'b', hoof: 'n', edge: 'd', wide: 3 },
  far: { up: 'd', lo: 'd', hoof: 'n', edge: 'r', wide: 2 },
  bodies: {
    level: { x: -9, y: -12, rows: [
      '..hllllllllhll...',
      '.wlllwllllwllllb.',
      'wwbbbbbbwbbbbbbbb',
      '.wbwbbbbbbbbwbbbb',
      '..bbbbbbbbbbbbbb.',
      '..ddbdwwwwwwdbbb.',
    ] },
    long: { x: -10, y: -12, rows: [
      '...hlllllllllllhl..',
      '.wllllwlllllwllllb.',
      'wwbbbbbbbwbbbbbbbbb',
      '.wbbwbbbbbbbbbwbbbb',
      '..bbbbbbbbbbbbbbbb.',
      '..ddbbwwwwwwwwbbb..',
    ] },
    tucked: { x: -8, y: -13, rump: [0, 2], rows: [
      '....lhhhll.....',
      '..llwllllwllb..',
      '.wlbbbbwbbbbbb.',
      'wwbwbbbbbbbwbbb',
      '.wbbbbbbbbbbbbb',
      '..dbbbbbbbbbbb.',
      '...bbdwwwdbbb..',
    ] },
    reared: { x: -9, y: -18, rump: [0, 8], rows: [
      '..........lbb..',
      '........llbbbb.',
      '......lllbbbbbb',
      '.....llwbbbbbbb',
      '....llbbbbbbbbw',
      '...llwbbbbbbbw.',
      '..llbbbwbbbbw..',
      '.wlbbbbbbbbw...',
      'wwbbbwbbbbw....',
      'wwbbbbbbbw.....',
      '.wbbbbbbd......',
      '..bbbbbd.......',
      '...bbbb........',
    ] },
    side: { x: -10, y: -8, rows: [
      '...hllllllll........',
      '..lllwllllwlllb.....',
      '.wbbbbbbbbbbbbbb....',
      'wwbwbbbbbbbbwbbbb...',
      'wwbbbbbbbbbbbbbbb...',
      '.wbbwwwwwwwwbbbb....',
    ] },
  },
  /** x, y: from the neck point; ant: antler shape and its place inside the part. */
  heads: {
    up: { x: -2, y: -8, ant: ['up', 1, -4], mane: [5, 6, ['wd', 'bd']], ear: [-1, 0, ['ll..', '.hb.']], rows: [
      '..d.......',
      'lbd.......',
      '.lbbbbb...',
      '..lbbebbb.',
      '..bbbbbbbe',
      '..lbbwww..',
      '..lbbw....',
      '.llbbb....',
      'llbbbb....',
    ] },
    ear: { x: -2, y: -8, ant: ['up', 1, -4], mane: [5, 6, ['wd', 'bd']], ear: [-1, 2, ['.hbb', 'll..']], rows: [
      '..........',
      '..d.......',
      'bblbbbb...',
      'l.lbbebbb.',
      '..bbbbbbbe',
      '..lbbwww..',
      '..lbbw....',
      '.llbbb....',
      'llbbbb....',
    ] },
    blink: { x: -2, y: -7, ant: ['up', 1, -4], mane: [5, 5, ['wd', 'bd']], ear: [-1, 0, ['ll..', '.hb.']], rows: [
      '..d.......',
      'lbd.......',
      '.lbbbbb...',
      '..lbbbbbb.',
      '..bbbbbbbe',
      '..lbbwww..',
      '.llbbw....',
      'llbbbb....',
    ] },
    alert: { x: -2, y: -10, ant: ['up', 1, -4], mane: [5, 6, ['wd', 'bd']], ear: [0, -1, ['.l.d', '.h.d', '.hbd']], rows: [
      '.l.d......',
      '.lbd......',
      '.lbbbbb...',
      '..lbbebbb.',
      '..bbbbbbbe',
      '..lbbwww..',
      '..lbbw....',
      '..lbbw....',
      '..lbbw....',
      '.llbbb....',
      'llbbbb....',
    ] },
    run: { x: -1, y: -7, ant: ['back', -3, -3], ear: [-1, 0, ['ll..', '.hhb']], rows: [
      '...d.......',
      'llbdbbb....',
      '..lbbebbb..',
      '..bbbbbbbbe',
      '.lbbbbwww..',
      '.lbbbw.....',
      'lbbbb......',
      'bbbb.......',
    ] },
    graze: { x: -1, y: -1, ant: ['down', 7, 2], rows: [
      'lll.........',
      'bblll.......',
      'bbbbll......',
      '.bbbll......',
      '.bbbbll.....',
      '..wbbbll....',
      '...wbbbl.ll.',
      '....bbbbbb..',
      '....bbbbbd..',
      '.....bbebb..',
      '......bbbb..',
      '......wwbbe.',
    ] },
    chew: { x: -1, y: -1, ant: ['down', 7, 1], rows: [
      'lll.........',
      'bblll.......',
      'bbbbll......',
      '.bbbll......',
      '.bbbbll..l..',
      '..wbbbllb...',
      '...bbbbbb...',
      '....bbbbbd..',
      '.....bbebb..',
      '......bbbbb.',
      '......wwbbe.',
    ] },
    hook: { x: 0, y: -5, ant: ['hook', 5, -4], rows: [
      'l..lbbbb....',
      '.lldbbebbb..',
      '..bbbbbbbbe.',
      '.lbbbbwww...',
      'lbbbbw......',
      'bbbbb.......',
      'bbbb........',
    ] },
    ram: { x: 0, y: -1, ant: ['ahead', 11, -1], rows: [
      'll..........',
      'bblll.......',
      'bbbblll..l..',
      'bbbbbblllb..',
      '.wbbbbbbbbb.',
      '..wwbbbbebb.',
      '.....wbbbb..',
      '.......bbb..',
      '.......wwe..',
    ] },
    droop: { x: -1, y: -2, ant: ['back', 2, -4], rows: [
      '..l........',
      'llld.......',
      'bbllbbb....',
      'bbbbbbdbb..',
      '.bbbbbbbbb.',
      '..wbbwwwbe.',
    ] },
    flat: { x: 0, y: 0, ant: ['rest', 2, -4], rows: [
      '....ld......',
      'llllbbbb....',
      'bbbbbbdbbb..',
      '.wbbbbbbbbe.',
      '......www...',
    ] },
  },
  antlers: {
    up: [
      'a..a...a',
      'a.aa..a.',
      '.a.a.aa.',
      '.aa..a..',
      '..J.J...',
    ],
    back: [
      '.a..a..',
      'a..a...',
      '.aaa.a.',
      '...JJJ.',
      '.....J.',
    ],
    down: [
      '.a..a.',
      '.aa.a.',
      'a.aa..',
      '.JJ...',
      '.J....',
    ],
    ahead: [
      '..a..a.',
      '..aaa..',
      '.JJ...a',
      'JJaaaa.',
      '...a...',
    ],
    hook: [
      '..a..a.',
      'a.a.a..',
      '.aaaa.a',
      '.JJaaa.',
      'J......',
    ],
    rest: [
      'a..a..',
      '.aa.a.',
      '..aa..',
      '..J...',
    ],
  },
  /** Tail shapes, placed from the rump. */
  tails: [
    { x: -1, y: 0, rows: ['.b', 'bW', 'W.'] },
    { x: -2, y: 0, rows: ['.bb', 'WW.'] },
    { x: -2, y: -2, rows: ['W..', 'WWb', '.Ww'] },
    { x: -1, y: -4, rows: ['W..', 'WW.', 'WW.', '.Wb'] },
  ],
};

const HIND = [0, -1, -1, -2, -1, -1, -1, -1];
const FORE = [0, 0, 0, 0, 0, 0, 0, 0];
const STAND = { nh: HIND, fh: HIND, nf: FORE, ff: FORE };
/** Forelegs apart while the head is down. */
const SPREAD = { ...STAND, nf: [0, 0, -1, -1, -1, -2, -2, -2], ff: [0, 0, 0, 0, 0, 0, 0, 0] };

const DEER_CLIPS = {
  idle: [
    { ...STAND, head: 'up', tail: 0 },
    { ...STAND, head: 'ear', tail: 0 },
    { ...STAND, y: 1, head: 'blink', h: [0, -1], tail: 0 },
    { ...STAND, nh: [0, 0, -1, -1, 0, 0, 0, 0], head: 'up', h: [1, 0], tail: 1 },
  ],
  graze: [
    { ...SPREAD, head: 'graze', tail: 0 },
    { ...SPREAD, head: 'chew', h: [0, 1], tail: 1 },
    { ...SPREAD, head: 'chew', h: [1, 0], tail: 0 },
    { ...SPREAD, head: 'graze', h: [1, 1], tail: 0 },
  ],
  alert: [
    { ...STAND, head: 'alert', tail: 3 },
    { ...STAND, nf: [[4, -7], [8, -6], [8, -3]], head: 'alert', h: [0, -1], tail: 3 },
  ],
  walk: walkClip(LONG_WALK, [
    { head: 'up', tail: 0 }, { head: 'up', h: [1, 0], tail: 0 }, { head: 'up', h: [1, 1], tail: 0 }, { head: 'up', h: [0, 1], tail: 1 },
    { head: 'up', tail: 1 }, { head: 'up', h: [1, 0], tail: 0 }, { head: 'up', h: [1, 1], tail: 0 }, { head: 'up', h: [0, 1], tail: 0 },
  ]),
  run: [
    // hind hooves land under the belly
    { body: 'tucked', lean: 0, head: 'run', h: [-1, 0], tail: 2,
      nh: [[-5, -7], [-6, -4], [-3, 0]], fh: [[-3, -7], [-3, -4], [0, 0]], nf: [[4, -7], [7, -6], [7, -3]], ff: [[6, -7], [9, -7], [10, -4]] },
    // drive
    { body: 'level', lean: -1, head: 'run', h: [0, 0], tail: 3,
      nh: [[-6, -7], [-9, -4], [-7, 0]], fh: [[-4, -7], [-6, -4], [-4, 0]], nf: [[4, -8], [8, -7], [9, -4]], ff: [[6, -8], [10, -8], [12, -6]] },
    // push-off
    { body: 'long', y: -1, lean: -2, head: 'run', h: [1, 0], tail: 3,
      nh: [[-7, -7], [-9, -4], [-10, 0]], fh: [[-5, -7], [-7, -4], [-7, 0]], nf: [[5, -8], [9, -8], [11, -5]], ff: [[6, -9], [11, -9], [13, -7]] },
    // stretched leap
    { body: 'long', y: -4, lean: 0, head: 'run', h: [1, 0], tail: 3,
      nh: [[-7, -11], [-11, -9], [-15, -8]], fh: [[-5, -10], [-9, -7], [-12, -4]], nf: [[5, -10], [8, -7], [12, -5]], ff: [[6, -11], [11, -12], [15, -11]] },
    // coming down, forelegs reach
    { body: 'long', y: -3, lean: 1, head: 'run', h: [1, 0], tail: 3,
      nh: [[-7, -10], [-11, -8], [-14, -8]], fh: [[-5, -9], [-9, -7], [-11, -5]], nf: [[5, -7], [8, -5], [9, -2]], ff: [[6, -7], [10, -6], [12, -4]] },
    // fore hooves land
    { body: 'level', y: -1, lean: 1, head: 'run', h: [1, 0], tail: 2,
      nh: [[-6, -8], [-9, -6], [-9, -3]], fh: [[-4, -8], [-6, -5], [-6, -3]], nf: [[4, -6], [5, -3], [5, 0]], ff: [[6, -6], [8, -3], [9, 0]] },
    // body passes over the forelegs, hind legs swing in
    { body: 'tucked', lean: 1, head: 'run', h: [0, 0], tail: 2,
      nh: [[-5, -7], [-8, -5], [-8, -2]], fh: [[-3, -7], [-5, -4], [-4, -2]], nf: [[4, -6], [2, -3], [-1, 0]], ff: [[6, -6], [5, -3], [2, 0]] },
    // gathered in the air
    { body: 'tucked', y: -1, lean: 0, head: 'run', h: [-1, 0], tail: 2,
      nh: [[-5, -8], [-6, -5], [-3, -2]], fh: [[-3, -8], [-3, -5], [0, -2]], nf: [[4, -7], [6, -5], [4, -3]], ff: [[6, -7], [9, -6], [8, -3]] },
  ],
  /** Stag: lowers the antlers and drives them forward, then hooks up. */
  attackStag: [
    { body: 'tucked', y: 1, lean: -1, head: 'up', h: [-2, 1], tail: 1,
      nh: [[-6, -6], [-8, -3], [-5, 0]], fh: [[-4, -6], [-5, -3], [-2, 0]], nf: [[4, -6], [7, -4], [7, 0]], ff: [[6, -6], [9, -4], [10, 0]] },
    { body: 'tucked', y: 1, lean: 1, head: 'ram', h: [0, -1], tail: 2,
      nh: [[-6, -6], [-7, -3], [-5, 0]], fh: [[-3, -6], [-4, -3], [-2, 0]], nf: [[3, -5], [5, -3], [4, 0]], ff: [[5, -5], [8, -4], [7, -1]] },
    { body: 'long', y: 1, lean: 1, head: 'ram', h: [1, -1], tail: 3,
      nh: [[-7, -6], [-10, -4], [-13, 0]], fh: [[-5, -6], [-8, -3], [-10, 0]], nf: [[5, -5], [6, -3], [4, 0]], ff: [[7, -5], [9, -3], [8, 0]] },
    { body: 'long', y: 0, lean: 0, head: 'hook', h: [1, 2], tail: 3,
      nh: [[-7, -6], [-9, -3], [-11, 0]], fh: [[-5, -6], [-7, -3], [-8, 0]], nf: [[5, -7], [7, -4], [7, 0]], ff: [[7, -7], [10, -4], [11, 0]] },
    { body: 'level', y: -1, lean: -3, head: 'hook', h: [0, 0], tail: 2,
      nh: [[-6, -7], [-8, -4], [-8, 0]], fh: [[-4, -7], [-5, -4], [-5, 0]], nf: [[4, -8], [7, -6], [6, -2]], ff: [[6, -9], [10, -8], [10, -5]] },
    { ...STAND, head: 'up', h: [1, 0], tail: 1, nf: [0, 0, 0, 1, 1, 1, 1, 1] },
  ],
  /** Doe: rears up and strikes with the forehooves. */
  attackDoe: [
    { body: 'tucked', y: 1, lean: -1, head: 'up', h: [-2, 1], tail: 1,
      nh: [[-6, -6], [-7, -3], [-4, 0]], fh: [[-4, -6], [-4, -3], [-1, 0]], nf: [[4, -6], [6, -4], [5, 0]], ff: [[6, -6], [8, -4], [8, 0]] },
    { body: 'level', y: -1, lean: -5, head: 'up', h: [-1, 0], tail: 2,
      nh: [[-6, -6], [-8, -3], [-6, 0]], fh: [[-4, -6], [-5, -3], [-3, 0]], nf: [[4, -9], [7, -8], [5, -5]], ff: [[6, -10], [9, -10], [8, -7]] },
    { body: 'reared', head: 'up', h: [-1, -5], tail: 2,
      nh: [[-5, -7], [-7, -4], [-5, 0]], fh: [[-3, -7], [-4, -4], [-2, 0]], nf: [[3, -13], [7, -13], [6, -9]], ff: [[4, -14], [9, -15], [9, -11]] },
    { body: 'reared', head: 'run', h: [-1, -5], tail: 3,
      nh: [[-5, -7], [-7, -4], [-5, 0]], fh: [[-3, -7], [-4, -4], [-2, 0]], nf: [[3, -12], [7, -9], [11, -6]], ff: [[4, -14], [9, -15], [14, -13]] },
    { body: 'level', y: -1, lean: -3, head: 'run', h: [0, 0], tail: 2,
      nh: [[-6, -6], [-8, -3], [-7, 0]], fh: [[-4, -6], [-5, -3], [-4, 0]], nf: [[4, -8], [8, -6], [9, -2]], ff: [[6, -9], [10, -8], [12, -5]] },
    { ...STAND, lean: 1, head: 'up', h: [1, 0], tail: 1, nf: [[4, -6], [5, -3], [5, 0]], ff: [[6, -6], [7, -3], [8, 0]] },
  ],
  death: [
    { lean: 3, head: 'droop', h: [0, 0], tail: 1, nh: HIND, fh: HIND, nf: [[4, -5], [7, -3], [3, 0]], ff: [[6, -5], [9, -2], [7, 0]] },
    { y: 1, lean: 3, head: 'droop', h: [0, 1], tail: 0,
      nh: [[-6, -7], [-8, -4], [-7, 0]], fh: [[-4, -7], [-5, -4], [-4, 0]], nf: [[4, -3], [6, 0], [2, 0]], ff: [[6, -3], [9, 0], [6, 0]] },
    { y: 5, lean: 1, head: 'droop', h: [0, 0], tail: 0,
      blood: [[-1, 0], [0, 0], [1, 0]],
      nh: [[-6, -3], [-2, -1], [-7, 0]], fh: [[-4, -2], [0, 0], [-3, 0]], nf: [[4, -2], [8, -1], [5, 0]], ff: [[6, -2], [10, 0], [8, 0]] },
    { body: 'side', y: 0, head: 'flat', h: [1, 5], tail: 0,
      blood: [[-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0], [3, 0], [0, -1], [1, -1]],
      nh: [[-6, -3], [-5, -1], [-9, 0]], fh: [[-4, -3], [-1, -2], [-2, 0]], nf: [[4, -3], [6, -1], [3, 0]], ff: [[5, -3], [8, -1], [9, 0]] },
  ],
  dead: [
    { body: 'side', y: 0, head: 'flat', h: [1, 6], tail: 0,
      blood: [[-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0], [3, 0], [0, -1], [1, -1]],
      nh: [[-6, -3], [-5, -1], [-10, 0]], fh: [[-4, -3], [-1, -1], [-4, 0]], nf: [[4, -3], [5, -1], [1, 0]], ff: [[5, -3], [8, -1], [5, 0]] },
  ],
};

/* ---------------------------------------------------------------- gazelle */

const GAZELLE = {
  horned: true,
  legTop: -7,
  hips: { nh: -5, fh: -3, nf: 3, ff: 5 },
  neck: [3, -11],
  near: { up: 'J', lo: 'j', hoof: 'n', edge: 'K', wide: 3 },
  far: { up: 'K', lo: 'K', hoof: 'n', edge: 'k', wide: 2 },
  bodies: {
    level: { x: -8, y: -12, rows: [
      '..CCCCCCCCCCjj..',
      '.WCjjjjjjjjjjjj.',
      'WWJJJJJJJJJJJJJJ',
      '.WkkkkkkkkkkJJJJ',
      '..JWWWWWWWWkkJJ.',
      '..JJWWWWWWWWJJ..',
    ] },
    long: { x: -9, y: -12, rows: [
      '...CCCCCCCCCCCCj..',
      '.WCjjjjjjjjjjjjjj.',
      'WWJJJJJJJJJJJJJJJJ',
      '.WkkkkkkkkkkkJJJJJ',
      '..JJWWWWWWWWWkJJ..',
    ] },
    tucked: { x: -7, y: -13, rump: [0, 2], rows: [
      '...jCCCCjj....',
      '..CjjjjjjjjC..',
      '.WJjjjjjjjjjj.',
      'WWJJJJJJJJJJJJ',
      '.WJkkkkkkkkJJJ',
      '..JJWWWWWWkJJ.',
      '..JJJWWWWJJJ..',
    ] },
    side: { x: -8, y: -8, rows: [
      '..CCCCCCCCCCjj..',
      '.WCjjjjjjjjjjjj.',
      'WWJJJJJJJJJJJJJJ',
      '.WkkkkkkkkkkJJJJ',
      '..JJWWWWWWWWkJJ.',
      '..JJWWWWWWWWJJ..',
    ] },
  },
  heads: {
    up: { x: -2, y: -7, ant: ['up', 1, -4], rows: [
      'CC.......',
      '.KCJJJ...',
      '..JJJeJJ.',
      '..jJWKKWe',
      '..CJJWW..',
      '..CJW....',
      '.CjJW....',
      'CjJJJ....',
    ] },
    ear: { x: -2, y: -7, ant: ['up', 1, -4], rows: [
      '.........',
      '..CJJJ...',
      'CCKJJeJJ.',
      '..jJWKKWe',
      '..CJJWW..',
      '..CJW....',
      '.CjJW....',
      'CjJJJ....',
    ] },
    blink: { x: -2, y: -6, ant: ['up', 1, -4], rows: [
      'CC.......',
      '.KCJJJ...',
      '..JJJJJJ.',
      '..jJWKKWe',
      '..CJJWW..',
      '.CjJW....',
      'CjJJJ....',
    ] },
    alert: { x: -2, y: -9, ant: ['up', 1, -4], rows: [
      '.CC......',
      '.KCJJJ...',
      '..JJJeJJ.',
      '..jJWKKWe',
      '..CJJWW..',
      '..CJW....',
      '..CJW....',
      '..CJW....',
      '.CjJW....',
      'CjJJJ....',
    ] },
    run: { x: -1, y: -5, ant: ['back', 0, -3], rows: [
      '...CJJJ...',
      'CCKJJJeJJ.',
      '...jJWKKWe',
      '..CjJJWW..',
      '.CjJJW....',
      'CjJJ......',
      'jJJJ......',
    ] },
    graze: { x: -1, y: -1, ant: ['down', 7, 2], rows: [
      'Cjj........',
      'jJCj.......',
      'JJJCj......',
      '.JJJCj.....',
      '.WJJCj.....',
      '..WJJCj....',
      '...WJJCj...',
      '....JJJJjC.',
      '....JJJJJ..',
      '.....JJeJ..',
      '.....WKKJ..',
      '......WWJe.',
    ] },
    chew: { x: -1, y: -1, ant: ['down', 7, 1], rows: [
      'Cjj........',
      'jJCj.......',
      'JJJCj......',
      '.JJJCj.....',
      '.WJJCj..C..',
      '..WJJCjj...',
      '...WJJJJ...',
      '....JJJJJ..',
      '.....JJeJ..',
      '.....WKKJ..',
      '......WWJe.',
    ] },
    droop: { x: -1, y: -2, ant: ['back', 2, -4], rows: [
      '..C........',
      'CCCj.......',
      'jJCCJJJ....',
      'JJJJJKJJJ..',
      '.jJWWKKWJe.',
      '..JWWWWJ...',
    ] },
    flat: { x: 0, y: 0, ant: ['rest', 2, -3], rows: [
      '...Cj......',
      'CCjJJJJ....',
      'JJJJJKJJJ..',
      '.jJWWKKWJe.',
      '....WWW....',
    ] },
  },
  antlers: {
    up: [
      'S...H',
      '.S..H',
      '.A.H.',
      '..SH.',
      '..S..',
    ],
    back: [
      'S...H.',
      '.S..H.',
      '..AH..',
      '...S..',
    ],
    down: [
      '..S.H',
      '.S.H.',
      '.S.H.',
      '.SH..',
      '.S...',
    ],
    rest: [
      'S..H..',
      '.SAH..',
      '..SS..',
      '...S..',
    ],
  },
  tails: [
    { x: -2, y: 0, rows: ['.nk', 'n..', 'n..'] },
    { x: -2, y: 0, rows: ['.nk', '.n.', 'n..'] },
    { x: -3, y: 0, rows: ['nnnk'] },
    { x: -2, y: -2, rows: ['n..', 'n..', '.nk'] },
    { x: -1, y: -3, rows: ['n.', 'n.', 'n.', '.k'] },
  ],
};

const GAZELLE_CLIPS = {
  idle: [
    { ...STAND, head: 'up', tail: 0 },
    { ...STAND, head: 'ear', tail: 1 },
    { ...STAND, y: 1, head: 'blink', h: [0, -1], tail: 0 },
    { ...STAND, nh: [0, 0, -1, -1, 0, 0, 0, 0], head: 'up', h: [1, 0], tail: 2 },
  ],
  graze: [
    { ...SPREAD, head: 'graze', tail: 0 },
    { ...SPREAD, head: 'chew', h: [0, 1], tail: 2 },
    { ...SPREAD, head: 'chew', h: [1, 0], tail: 2 },
    { ...SPREAD, head: 'graze', h: [1, 1], tail: 1 },
  ],
  alert: [
    { ...STAND, head: 'alert', tail: 3 },
    { ...STAND, nf: [[4, -7], [8, -6], [8, -3]], head: 'alert', h: [0, -1], tail: 4 },
  ],
  walk: walkClip(LONG_WALK, [
    { head: 'up', tail: 0 }, { head: 'up', h: [1, 0], tail: 1 }, { head: 'up', h: [1, 1], tail: 2 }, { head: 'up', h: [0, 1], tail: 1 },
    { head: 'up', tail: 0 }, { head: 'up', h: [1, 0], tail: 1 }, { head: 'up', h: [1, 1], tail: 3 }, { head: 'up', h: [0, 1], tail: 1 },
  ]),
  // A flat gallop with two flights: stretched out (3) and gathered (7).
  run: [
    { body: 'tucked', lean: 0, head: 'run', h: [1, 0], tail: 2,
      nh: [[-4, -7], [-5, -4], [-2, 0]], fh: [[-2, -7], [-2, -4], [1, 0]], nf: [[3, -7], [7, -6], [7, -3]], ff: [[5, -7], [9, -7], [10, -4]] },
    { body: 'level', lean: -1, head: 'run', h: [2, 0], tail: 2,
      nh: [[-5, -7], [-7, -4], [-5, 0]], fh: [[-3, -7], [-4, -4], [-1, 0]], nf: [[4, -8], [8, -7], [8, -4]], ff: [[5, -8], [10, -8], [11, -5]] },
    { body: 'long', y: -1, lean: -1, head: 'run', h: [3, 0], tail: 3,
      nh: [[-6, -8], [-9, -5], [-11, 0]], fh: [[-4, -8], [-7, -5], [-8, 0]], nf: [[5, -8], [9, -8], [12, -6]], ff: [[6, -9], [11, -9], [15, -8]] },
    { body: 'long', y: -3, lean: 0, head: 'run', h: [3, 0], tail: 3,
      nh: [[-7, -10], [-11, -8], [-16, -7]], fh: [[-5, -9], [-9, -6], [-13, -3]], nf: [[5, -9], [8, -6], [12, -4]], ff: [[6, -10], [11, -11], [16, -10]] },
    { body: 'long', y: -2, lean: 1, head: 'run', h: [3, 0], tail: 2,
      nh: [[-7, -9], [-11, -7], [-15, -7]], fh: [[-5, -8], [-9, -6], [-11, -4]], nf: [[5, -7], [8, -5], [10, -2]], ff: [[6, -7], [10, -6], [13, -4]] },
    { body: 'level', y: 0, lean: 1, head: 'run', h: [3, 0], tail: 2,
      nh: [[-5, -8], [-8, -6], [-9, -3]], fh: [[-3, -7], [-6, -5], [-6, -2]], nf: [[4, -6], [5, -3], [5, 0]], ff: [[6, -6], [8, -3], [10, 0]] },
    { body: 'tucked', lean: 1, head: 'run', h: [2, 0], tail: 2,
      nh: [[-4, -7], [-7, -5], [-8, -2]], fh: [[-2, -7], [-4, -4], [-4, -2]], nf: [[3, -6], [1, -3], [-1, 0]], ff: [[5, -6], [4, -3], [2, 0]] },
    { body: 'tucked', y: -1, lean: 0, head: 'run', h: [1, 0], tail: 3,
      nh: [[-4, -8], [-6, -5], [-2, -2]], fh: [[-2, -8], [-2, -5], [1, -2]], nf: [[3, -7], [6, -5], [4, -3]], ff: [[5, -7], [9, -6], [8, -3]] },
  ],
  // Graceful front-knee buckle into a stretched side collapse.
  death: [
    { lean: 3, head: 'droop', h: [1, -1], tail: 0, nh: HIND.slice(0, 7), fh: HIND.slice(0, 7), nf: [[3, -5], [6, -3], [2, 0]], ff: [[5, -5], [8, -2], [6, 0]] },
    { y: 2, lean: 3, head: 'droop', h: [1, 1], tail: 2,
      nh: [[-5, -6], [-7, -3], [-6, 0]], fh: [[-3, -6], [-4, -3], [-3, 0]], nf: [[3, -3], [5, 0], [1, 0]], ff: [[5, -3], [8, 0], [5, 0]] },
    { y: 4, lean: 1, head: 'droop', h: [1, 1], tail: 2,
      blood: [[-1, 0], [0, 0], [1, 0]],
      nh: [[-5, -3], [-2, -1], [-8, 0]], fh: [[-3, -3], [0, -1], [-4, 0]], nf: [[3, -2], [7, -1], [4, 0]], ff: [[5, -2], [9, 0], [8, 0]] },
    { body: 'side', y: 0, head: 'flat', h: [1, 4], tail: 0,
      blood: [[-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0], [-1, -1], [0, -1]],
      nh: [[-5, -3], [-5, -1], [-10, 0]], fh: [[-3, -3], [-1, -1], [-4, 0]], nf: [[3, -3], [6, -1], [4, 0]], ff: [[5, -3], [8, -1], [9, 0]] },
  ],
  dead: [
    { body: 'side', y: 0, head: 'flat', h: [1, 6], tail: 0,
      blood: [[-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0], [-1, -1], [0, -1]],
      nh: [[-5, -3], [-5, -1], [-9, 0]], fh: [[-3, -3], [-1, -1], [-3, 0]], nf: [[3, -3], [5, -1], [2, 0]], ff: [[5, -3], [8, -1], [6, 0]] },
  ],
};

/* ---------------------------------------------------------------- fawn */

const FAWN = {
  legTop: -6,
  hips: { nh: -4, fh: -2, nf: 2, ff: 4 },
  neck: [2, -9],
  near: { up: 'b', lo: 'b', hoof: 'n', edge: 'd', wide: 2 },
  far: { up: 'd', lo: 'd', hoof: 'n', edge: 'r', wide: 1 },
  bodies: {
    level: { x: -6, y: -10, rows: [
      '..lllllllb.',
      '.lWllWlllbb',
      'WbbbbbbWbbb',
      '.wbWbbWbbbb',
      '..dbwwwwbb.',
    ] },
    long: { x: -7, y: -10, rows: [
      '...llllllllb.',
      '.llWllWllWlbb',
      'Wbbbbbbbbbbbb',
      '.wbWbbWbbbbb.',
      '..dbwwwwwbb..',
    ] },
    tucked: { x: -5, y: -11, rump: [0, 2], rows: [
      '...llll...',
      '..lWllWlb.',
      '.lbbbbbbbb',
      'WbbWbbWbbb',
      '.wbbbbbbb.',
      '..dbwwbbb.',
    ] },
    side: { x: -7, y: -7, rows: [
      '..llllllb...',
      '.lWllWllbbb.',
      'WbbWbbWbbbbb',
      'wbbbbbbbbbb.',
      '.wwwwwwwbb..',
    ] },
  },
  heads: {
    up: { x: -2, y: -6, rows: [
      'll..d...',
      '.lhdb...',
      '..lbbbb.',
      '..bbbebb',
      '..lbbwwe',
      '.lbbw...',
      'lbbb....',
    ] },
    ear: { x: -2, y: -6, rows: [
      '....d...',
      '...db...',
      'llhbbbb.',
      '..bbbebb',
      '..lbbwwe',
      '.lbbw...',
      'lbbb....',
    ] },
    blink: { x: -2, y: -5, rows: [
      'll..d...',
      '.lhdb...',
      '..lbbbb.',
      '..bbbbbb',
      '..lbbwwe',
      '.lbbw...',
    ] },
    alert: { x: -2, y: -8, rows: [
      '.l..d...',
      '.lhdb...',
      '..lbbbb.',
      '..bbbebb',
      '..lbbwwe',
      '..lbw...',
      '..lbw...',
      '.lbbw...',
      'lbbb....',
    ] },
    run: { x: -1, y: -5, rows: [
      '....d...',
      'llhdbbb.',
      '..lbbebb',
      '..bbbwwe',
      '.lbbw...',
      'lbbb....',
    ] },
    graze: { x: -1, y: 0, rows: [
      'll.......',
      '.bll.....',
      '..bbl..l.',
      '..wbblhl.',
      '...wbbbb.',
      '...bbebb.',
      '....bbbb.',
      '....wwbe.',
    ] },
    chew: { x: -1, y: 0, rows: [
      'll.......',
      '.bll.....',
      '..bblhll.',
      '..wbbbb..',
      '...bbebb.',
      '....bbbb.',
      '....wwbe.',
    ] },
    droop: { x: 1, y: -3, rows: [
      'll.d......',
      'llhbb.....',
      '.bbbdbb...',
      '.lbbbwwe..',
      '.llbbww...',
      'llbbw.....',
    ] },
    flat: { x: 0, y: 0, rows: [
      '.ll.d....',
      'llhbbb...',
      'bbbbdbb..',
      '.bbbbwwe.',
    ] },
  },
  tails: [
    { x: -1, y: 0, rows: ['.b', 'Wb', 'W.'] },
    { x: -2, y: 0, rows: ['.bb', 'WW.'] },
    { x: -2, y: -2, rows: ['W..', 'WWb', '.W.'] },
    { x: -1, y: -3, rows: ['W.', 'WW', 'Wb'] },
  ],
};

const FAWN_HIND = [0, 0, -1, -1, 0, 0, 0];
const FAWN_FORE = [0, 0, 0, 0, 0, 0, 0];
const FAWN_STAND = { nh: FAWN_HIND, fh: FAWN_HIND, nf: FAWN_FORE, ff: FAWN_FORE };
/** Legs are long for the neck: a grazing fawn straddles its forelegs. */
const FAWN_SPREAD = { ...FAWN_STAND, nf: [0, 0, -1, -1, -2, -2, -2], ff: [0, 0, 0, -1, -1, -1, -1] };

const FAWN_CLIPS = {
  idle: [
    { ...FAWN_STAND, head: 'up', tail: 0 },
    { ...FAWN_STAND, head: 'ear', tail: 0 },
    { ...FAWN_STAND, y: 1, head: 'blink', h: [0, -1], tail: 0 },
    { ...FAWN_STAND, nh: [0, 0, -1, 0, 1, 1, 1], head: 'up', h: [1, 0], tail: 1 },
  ],
  graze: [
    { ...FAWN_SPREAD, head: 'graze', h: [0, 1], tail: 0 },
    { ...FAWN_SPREAD, head: 'chew', h: [0, 2], tail: 0 },
    { ...FAWN_SPREAD, head: 'chew', h: [1, 1], tail: 1 },
    { ...FAWN_SPREAD, head: 'graze', h: [1, 1], tail: 0 },
  ],
  alert: [
    { ...FAWN_STAND, head: 'alert', tail: 2 },
    { ...FAWN_STAND, nf: [[2, -6], [6, -5], [6, -2]], head: 'alert', h: [0, -1], tail: 3 },
  ],
  walk: walkClip(FAWN_WALK, [
    { head: 'up', tail: 0 }, { head: 'up', h: [1, 0], tail: 0 }, { head: 'up', h: [1, 1], tail: 1 }, { head: 'up', h: [0, 1], tail: 1 },
    { head: 'up', tail: 0 }, { head: 'up', h: [1, 0], tail: 0 }, { head: 'up', h: [1, 1], tail: 1 }, { head: 'up', h: [0, 1], tail: 1 },
  ]),
  run: [
    { body: 'tucked', lean: 0, head: 'run', h: [0, 0], tail: 2,
      nh: [[-3, -6], [-4, -3], [-2, 0]], fh: [[-1, -6], [-1, -3], [1, 0]], nf: [[3, -6], [6, -5], [6, -2]], ff: [[4, -6], [8, -6], [9, -3]] },
    { body: 'level', lean: -1, head: 'run', h: [0, 0], tail: 3,
      nh: [[-4, -6], [-7, -3], [-5, 0]], fh: [[-2, -6], [-4, -3], [-2, 0]], nf: [[3, -7], [6, -6], [7, -3]], ff: [[4, -8], [8, -7], [10, -5]] },
    { body: 'level', y: -2, lean: -2, head: 'run', h: [0, 0], tail: 3,
      nh: [[-4, -7], [-7, -4], [-8, 0]], fh: [[-2, -7], [-4, -4], [-5, 0]], nf: [[3, -9], [6, -8], [8, -6]], ff: [[4, -10], [8, -10], [10, -8]] },
    { body: 'long', y: -4, lean: 0, head: 'run', h: [1, 0], tail: 3,
      nh: [[-5, -9], [-8, -8], [-11, -7]], fh: [[-3, -9], [-6, -6], [-8, -3]], nf: [[3, -9], [5, -6], [8, -4]], ff: [[4, -10], [8, -11], [11, -10]] },
    { body: 'level', y: -3, lean: 1, head: 'run', h: [1, 0], tail: 3,
      nh: [[-4, -9], [-7, -7], [-10, -6]], fh: [[-2, -8], [-5, -6], [-6, -4]], nf: [[3, -7], [5, -5], [6, -2]], ff: [[4, -7], [7, -6], [9, -4]] },
    { body: 'level', y: -1, lean: 1, head: 'run', h: [0, 0], tail: 2,
      nh: [[-4, -7], [-6, -5], [-6, -2]], fh: [[-2, -7], [-3, -4], [-3, -2]], nf: [[3, -5], [4, -3], [4, 0]], ff: [[4, -5], [6, -3], [7, 0]] },
    { body: 'tucked', lean: 1, head: 'run', h: [0, 0], tail: 2,
      nh: [[-3, -6], [-6, -4], [-6, -2]], fh: [[-1, -6], [-3, -4], [-3, -2]], nf: [[3, -5], [1, -3], [-1, 0]], ff: [[4, -5], [4, -3], [2, 0]] },
    { body: 'tucked', y: -1, lean: 0, head: 'run', h: [0, 0], tail: 2,
      nh: [[-3, -7], [-5, -4], [-3, -2]], fh: [[-1, -7], [-1, -4], [0, -2]], nf: [[3, -7], [5, -5], [4, -2]], ff: [[4, -7], [8, -6], [7, -3]] },
  ],
  // Gentle fold onto belly and roll onto the existing dead pose.
  death: [
    { lean: 2, head: 'droop', h: [1, -1], tail: 0, nh: FAWN_HIND, fh: FAWN_HIND, nf: [[2, -5], [4, -3], [1, 0]], ff: [[4, -5], [6, -2], [4, 0]] },
    { y: 1, lean: 2, head: 'droop', h: [1, 0], tail: 0,
      nh: [[-4, -6], [-6, -3], [-5, 0]], fh: [[-2, -6], [-3, -3], [-2, 0]], nf: [[2, -3], [4, -1], [0, 0]], ff: [[4, -3], [6, 0], [3, 0]] },
    { y: 3, lean: 1, head: 'droop', h: [1, 0], tail: 0,
      blood: [[-1, 0], [0, 0]],
      nh: [[-4, -4], [-2, -2], [-6, 0]], fh: [[-2, -3], [0, -1], [-3, 0]], nf: [[2, -2], [5, -1], [3, 0]], ff: [[4, -2], [7, 0], [5, 0]] },
    { body: 'side', head: 'flat', h: [2, 1], tail: 0,
      blood: [[-2, 0], [-1, 0], [0, 0], [1, 0], [-1, -1]],
      nh: [[-4, -3], [-6, -1], [-10, 0]], fh: [[-3, -3], [-2, -1], [-6, 0]], nf: [[3, -3], [5, -1], [8, 0]], ff: [[2, -3], [2, -1], [4, 0]] },
  ],
  dead: [
    { body: 'side', head: 'flat', h: [2, 2], tail: 0,
      blood: [[-2, 0], [-1, 0], [0, 0], [1, 0], [-1, -1]],
      nh: [[-4, -3], [-6, -1], [-9, 0]], fh: [[-3, -3], [-2, -1], [-5, 0]], nf: [[3, -3], [4, -1], [7, 0]], ff: [[2, -3], [1, -1], [3, 0]] },
  ],
};

/* ---------------------------------------------------------------- boar */

const BOAR = {
  legTop: -5,
  hips: { nh: -5, fh: -3, nf: 3, ff: 5 },
  neck: [4, -9],
  near: { up: 'B', lo: 'L', hoof: 'n', edge: 'L', wide: 2, thick: true },
  far: { up: 'D', lo: 'H', hoof: 'n', edge: 'N', wide: 2 },
  crest: { x: -3, y: -1, rows: ['S.S.S.S.S', 'D.D.D.D.D'] },
  bodies: {
    level: { x: -9, y: -13, rump: [0, 3], rows: [
      '.......DD.DD.D....',
      '.....DDBBDBBDBDD..',
      '...DDLLLLLLBBBBBD.',
      '..DLLLLLLLLLLBBBBB',
      '.DLLLLLLLLLLLLBBBB',
      '.BLLLLLBBBLLLBBBBB',
      '.BBBBBBBBBBBBBBBBB',
      '.DBBBBBDBBBBBBBBB.',
      '..DBBBDDDDDDBBBBD.',
    ] },
    long: { x: -10, y: -13, rump: [0, 3], rows: [
      '.......DD.DD.DD.....',
      '....DDDBBDBBDBBDD...',
      '..DDLLLLLLLLBBBBBD..',
      '.DLLLLLLLLLLLLLBBBB.',
      '.BLLLLLLBBBLLLBBBBBB',
      '.BBBBBBBBBBBBBBBBBBB',
      '.DBBBBBBBBBBBBBBBBB.',
      '..DBBBDDDDDDDBBBBD..',
    ] },
    tucked: { x: -8, y: -14, rump: [0, 4], rows: [
      '.....DD.DD.D....',
      '...DDBBDBBDBD...',
      '..DLLLLLLBBBBD..',
      '.DLLLLLLLLLLBBB.',
      '.BLLLLLBLLLLBBBB',
      'BBBBBBBBBBBBBBBB',
      'BBBBBBBBBBBBBBBB',
      '.DBBBBBBBBBBBBB.',
      '..DBBBDDDDBBBBD.',
    ] },
    side: { x: -9, y: -9, rump: [0, 3], rows: [
      '......DD.DD.D.....',
      '....DDBBDBBDBDD...',
      '..DDLLLLLLLBBBBD..',
      '.DLLLLLLLLLLBBBBB.',
      '.BLLLLLBBBLLLBBBB.',
      '.BBBBBBBBBBBBBBBB.',
      '.DBBBBBBBBBBBBBB..',
      '..DBBBDDDDDDBBBD..',
    ] },
  },
  heads: {
    up: { x: -1, y: -3, rows: [
      '..SD......',
      '.SLD......',
      'LLLBBB....',
      'DLLLeLBB..',
      'DBBBBBBBPp',
      'BBBBBBBTPP',
      '.DBBBBDT..',
      '..DDDD....',
    ] },
    ear: { x: -1, y: -3, rows: [
      '..........',
      'SL.D......',
      '.LLBBB....',
      'DLLLeLBB..',
      'DBBBBBBBPp',
      'BBBBBBBTPP',
      '.DBBBBDT..',
      '..DDDD....',
    ] },
    blink: { x: -1, y: -2, rows: [
      '..SD......',
      '.SLD......',
      'LLLBBB....',
      'DLLLDLBB..',
      'DBBBBBBBPp',
      'BBBBBBBTPP',
      '.DBBBBDT..',
      '..DDDD....',
    ] },
    root: { x: -1, y: 1, rows: [
      '..SD......',
      '.LLBBB....',
      'LLLBBBB...',
      'DLLLLeLB..',
      'DBBBBBBBB.',
      '.DBBBBBBBp',
      '..DBBBDTPP',
      '...DDDTPP.',
    ] },
    charge: { x: -1, y: -2, rows: [
      'SLD.......',
      '.LLBBB....',
      'DLLLeLBB..',
      'DBBBBBBBPp',
      'BBBBBBBTPP',
      '.DBBBBDT..',
      '..DDDD....',
    ] },
    toss: { x: -1, y: -4, rows: [
      '.......pP.',
      'SL..BBBBPP',
      '.LLBBBBTD.',
      'DLLLeLBT..',
      'DBBBBBD...',
      'BBBBBB....',
      '.DBBB.....',
      '..DD......',
    ] },
    droop: { x: -1, y: 0, rows: [
      '..SD......',
      '.SLD......',
      'LLLBBB....',
      'DLLLDLBB..',
      'DBBBBBBBPp',
      '.BBBBBBTPP',
      '..DBBBDT..',
      '...DDD....',
    ] },
    flat: { x: 0, y: 0, rows: [
      '.SL.D.....',
      'LLLBBBB...',
      'DLLLDLLBP.',
      'DBBBBBBBPp',
      '.DBBBBDTT.',
      '..DDDD..T.',
    ] },
  },
  tails: [
    { x: -2, y: 0, rows: ['..D', '.D.', '.D.', 'N..'] },
    { x: -3, y: 0, rows: ['...D', '.DD.', 'N...'] },
    { x: -3, y: -1, rows: ['N...', '.DDD'] },
    { x: -2, y: -3, rows: ['N..', 'D..', 'D..', '.DD'] },
  ],
};

const BOAR_HIND = [0, 0, -1, -1, 0, 0];
const BOAR_FORE = [0, 0, 0, 0, 0, 0];
const BOAR_STAND = { nh: BOAR_HIND, fh: BOAR_HIND, nf: BOAR_FORE, ff: BOAR_FORE };

const BOAR_CLIPS = {
  idle: [
    { ...BOAR_STAND, head: 'up', tail: 0 },
    { ...BOAR_STAND, head: 'ear', tail: 1 },
    { ...BOAR_STAND, y: 1, head: 'blink', h: [0, 0], tail: 2 },
    { ...BOAR_STAND, nf: [0, 0, 1, 1, 1, 1], head: 'up', h: [1, 0], tail: 1 },
  ],
  graze: [
    { ...BOAR_STAND, lean: 1, head: 'root', h: [0, 0], tail: 0 },
    { ...BOAR_STAND, lean: 1, head: 'root', h: [1, 0], tail: 1 },
    { ...BOAR_STAND, lean: 1, head: 'root', h: [2, -1], tail: 2 },
    { ...BOAR_STAND, lean: 1, nf: [0, 0, -1, -1, -1, -1], head: 'root', h: [1, -1], tail: 1 },
  ],
  walk: walkClip(BOAR_WALK, [
    { y: 1, head: 'up', tail: 0 }, { head: 'up', tail: 1 }, { head: 'up', h: [1, 0], tail: 1 }, { head: 'up', h: [1, 1], tail: 1 },
    { y: 1, head: 'up', tail: 0 }, { head: 'up', tail: 1 }, { head: 'up', h: [1, 0], tail: 1 }, { head: 'up', h: [1, 1], tail: 1 },
  ]),
  run: [
    { body: 'tucked', crest: 1, lean: -1, head: 'charge', h: [0, 1], tail: 2,
      nh: [[-5, -5], [-6, -3], [-3, 0]], fh: [[-3, -5], [-2, -3], [0, 0]], nf: [[4, -5], [6, -4], [6, -2]], ff: [[6, -5], [10, -5], [10, -3]] },
    { body: 'level', crest: 1, lean: -1, head: 'charge', h: [1, 1], tail: 3,
      nh: [[-5, -5], [-7, -3], [-5, 0]], fh: [[-3, -5], [-4, -3], [-2, 0]], nf: [[4, -6], [7, -5], [7, -2]], ff: [[6, -6], [10, -5], [10, -3]] },
    { body: 'long', y: -1, crest: 1, lean: -1, head: 'charge', h: [2, 1], tail: 3,
      nh: [[-6, -6], [-9, -3], [-11, 0]], fh: [[-4, -6], [-7, -3], [-8, 0]], nf: [[5, -6], [8, -5], [10, -2]], ff: [[7, -7], [11, -6], [13, -4]] },
    { body: 'long', y: -2, crest: 1, lean: 0, head: 'charge', h: [2, 1], tail: 3,
      nh: [[-6, -7], [-10, -5], [-13, -4]], fh: [[-4, -7], [-8, -4], [-10, -2]], nf: [[5, -7], [8, -5], [11, -3]], ff: [[7, -7], [11, -6], [14, -4]] },
    { body: 'long', y: -1, crest: 1, lean: 1, head: 'charge', h: [2, 0], tail: 3,
      nh: [[-6, -7], [-9, -5], [-12, -4]], fh: [[-4, -6], [-7, -4], [-9, -2]], nf: [[5, -5], [7, -4], [8, -2]], ff: [[7, -5], [10, -4], [12, -3]] },
    { body: 'level', crest: 1, lean: 1, head: 'charge', h: [1, 0], tail: 2,
      nh: [[-5, -6], [-8, -4], [-9, -2]], fh: [[-3, -6], [-5, -4], [-6, -1]], nf: [[4, -4], [6, -3], [6, 0]], ff: [[6, -4], [9, -3], [10, 0]] },
    { body: 'tucked', crest: 1, lean: 1, head: 'charge', h: [0, 0], tail: 2,
      nh: [[-5, -5], [-7, -3], [-7, -1]], fh: [[-3, -5], [-4, -3], [-4, -1]], nf: [[4, -4], [2, -2], [0, 0]], ff: [[6, -4], [5, -2], [3, 0]] },
    { body: 'tucked', y: -1, crest: 1, lean: 0, head: 'charge', h: [0, 1], tail: 2,
      nh: [[-5, -6], [-7, -4], [-4, -2]], fh: [[-3, -6], [-2, -4], [0, -2]], nf: [[4, -6], [5, -4], [4, -2]], ff: [[6, -6], [9, -4], [8, -2]] },
  ],
  attack: [
    { crest: 1, head: 'up', h: [-1, 1], tail: 2, nh: [0, -1, -1, -1, 0, 0], fh: [0, 0, -1, -1, 0, 0], nf: [0, 0, 1, 1, 1, 1], ff: [0, 1, 1, 2, 1] },
    { body: 'tucked', crest: 1, y: 1, lean: 1, head: 'charge', h: [0, 1], tail: 3,
      nh: [[-5, -4], [-7, -2], [-5, 0]], fh: [[-3, -4], [-4, -2], [-2, 0]], nf: [[4, -3], [5, -2], [4, 0]], ff: [[6, -3], [7, -2], [6, 0]] },
    { body: 'long', crest: 1, y: 1, lean: 1, head: 'charge', h: [3, 1], tail: 3,
      nh: [[-6, -4], [-9, -2], [-11, 0]], fh: [[-4, -4], [-7, -2], [-8, 0]], nf: [[5, -4], [6, -2], [6, 0]], ff: [[7, -4], [9, -2], [10, 0]] },
    { body: 'long', crest: 1, lean: -1, head: 'toss', h: [3, 2], tail: 3,
      nh: [[-6, -5], [-8, -3], [-10, 0]], fh: [[-4, -5], [-6, -3], [-7, 0]], nf: [[5, -6], [7, -3], [6, 0]], ff: [[7, -6], [10, -4], [10, -1]] },
    { body: 'level', crest: 1, lean: -1, head: 'toss', h: [1, 0], tail: 2,
      nh: [[-5, -5], [-7, -3], [-7, 0]], fh: [[-3, -5], [-4, -3], [-4, 0]], nf: [[4, -6], [5, -3], [5, 0]], ff: [[6, -6], [8, -3], [8, 0]] },
    { ...BOAR_STAND, crest: 1, head: 'ear', h: [1, 0], tail: 1, nf: [0, 0, 1, 1, 1, 1] },
  ],
  // Heavy stagger: bristles stay raised, front crashes down, barrel flops onto its side.
  death: [
    { crest: 1, lean: 2, head: 'droop', h: [0, 0], tail: 0, nh: BOAR_HIND, fh: BOAR_HIND, nf: [[3, -4], [5, -2], [2, 0]], ff: [[5, -4], [7, -2], [5, 0]] },
    { crest: 1, y: 1, lean: 2, head: 'droop', h: [0, 1], tail: 2,
      nh: [[-5, -4], [-7, -2], [-6, 0]], fh: [[-3, -4], [-4, -2], [-3, 0]], nf: [[3, -2], [5, 0], [2, 0]], ff: [[5, -2], [8, 0], [6, 0]] },
    { y: 3, lean: 1, head: 'droop', h: [1, -1], tail: 2,
      blood: [[-1, 0], [0, 0], [1, 0]],
      nh: [[-5, -3], [-3, -1], [-8, 0]], fh: [[-3, -3], [-1, -1], [-4, 0]], nf: [[3, -2], [7, -1], [4, 0]], ff: [[5, -2], [9, 0], [7, 0]] },
    { body: 'side', y: 0, head: 'flat', h: [0, 2], tail: 0,
      blood: [[-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0], [3, 0], [-1, -1], [0, -1]],
      nh: [[-5, -2], [-6, -1], [-10, 0]], fh: [[-3, -2], [-2, -1], [-5, 0]], nf: [[3, -2], [5, -1], [8, 0]], ff: [[5, -2], [8, -1], [10, 0]] },
  ],
  dead: [
    { body: 'side', y: 0, head: 'flat', h: [0, 3], tail: 0,
      blood: [[-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0], [3, 0], [-1, -1], [0, -1]],
      nh: [[-5, -2], [-6, -1], [-9, 0]], fh: [[-3, -2], [-2, -1], [-4, 0]], nf: [[3, -2], [5, -1], [6, 0]], ff: [[5, -2], [7, -1], [8, 0]] },
  ],
};

/* ---------------------------------------------------------------- piglet */

const PIGLET = {
  legTop: -3,
  hips: { nh: -5, fh: -3, nf: 0, ff: 2 },
  neck: [2, -6],
  near: { up: 'L', lo: 'u', hoof: 'n', edge: 'L', wide: 1 },
  far: { up: 'B', lo: 'B', hoof: 'n', edge: 'B', wide: 0 },
  bodies: {
    level: { x: -7, y: -7, rows: [
      '..uuuuuu..',
      '.uCCCCCuu.',
      'uCLLLLLCuu',
      'LLCCCCLLuu',
      '.LLLLLLLL.',
    ] },
    long: { x: -8, y: -7, rows: [
      '...uuuuuuu..',
      '.uuCCCCCCuu.',
      'uuCLLLLLLCuu',
      'LLLCCCCCLLu.',
      '..LLLLLLLL..',
    ] },
    tucked: { x: -6, y: -8, rump: [0, 2], rows: [
      '...uuu...',
      '..uCCCuu.',
      '.CCLLLCCu',
      'uLLLLLLLu',
      'LCCCCCCLu',
      '.LLLLLLL.',
    ] },
    side: { x: -7, y: -6, rump: [0, 2], rows: [
      '..uuuuuu..',
      '.uCCCCCuu.',
      'uCLLLLLCuu',
      'LLCCCCLLu.',
      '.LLLLLLL..',
    ] },
  },
  heads: {
    up: { x: -1, y: -4, rows: [
      '.L.B...',
      '.LpB...',
      '.uuuu..',
      'Luuueu.',
      'LuuuuPp',
      '.LuuPP.',
      '..LL...',
    ] },
    ear: { x: -1, y: -4, rows: [
      '...B...',
      'LLpB...',
      '.uuuu..',
      'Luuueu.',
      'LuuuuPp',
      '.LuuPP.',
      '..LL...',
    ] },
    blink: { x: -1, y: -3, rows: [
      '.L.B...',
      '.LpB...',
      '.uuuu..',
      'LuuuLu.',
      'LuuuuPp',
      '.LuuPP.',
      '..LL...',
    ] },
    root: { x: -1, y: -1, rows: [
      '.LL.B..',
      '.uLpB..',
      'Luuuuu.',
      'Luuueu.',
      '.LuuuuP',
      '..LuuPp',
    ] },
    droop: { x: -1, y: -1, rows: [
      '.L.B...',
      'LLpB...',
      'LuuLL..',
      'LuuuuPp',
      '.LuuPP.',
    ] },
    flat: { x: 0, y: 0, rows: [
      'LLpB...',
      'uuuLLu.',
      'LuuuuPp',
      '.LuuPP.',
    ] },
  },
  tails: [
    { x: -2, y: 0, rows: ['.L', 'L.', '.L'] },
    { x: -2, y: 0, rows: ['.LL', 'L..'] },
    { x: -2, y: -1, rows: ['L..', '.LL'] },
    { x: -2, y: -2, rows: ['.L.', 'L..', '.Lu'] },
  ],
};

const PIGLET_STAND = { nh: [0, 0, 0, 0], fh: [0, 0, 0, 0], nf: [0, 0, 0, 0], ff: [0, 0, 0, 0] };

// The striped body is too small to tilt cleanly: the head lifts at push-off and dips at landing instead.
const PIGLET_CLIPS = {
  idle: [
    { ...PIGLET_STAND, head: 'up', tail: 0 },
    { ...PIGLET_STAND, head: 'ear', tail: 3 },
    { ...PIGLET_STAND, y: 1, head: 'blink', h: [0, -1], tail: 1 },
    { ...PIGLET_STAND, nh: [0, 0, 1, 1], head: 'up', h: [1, 0], tail: 1 },
  ],
  graze: [
    { ...PIGLET_STAND, nf: [0, -1, -1, -1], head: 'root', h: [0, 2], tail: 0 },
    { ...PIGLET_STAND, nf: [0, -1, -1, -1], head: 'root', h: [1, 2], tail: 2 },
    { ...PIGLET_STAND, nf: [0, -1, -1, -1], head: 'root', h: [1, 1], tail: 3 },
    { ...PIGLET_STAND, nf: [0, -1, -1, -1], head: 'root', h: [0, 1], tail: 1 },
  ],
  walk: walkClip(PIGLET_WALK, [
    { y: 1, head: 'up', tail: 0 }, { head: 'up', tail: 1 }, { head: 'up', h: [1, 0], tail: 2 }, { head: 'up', h: [1, 1], tail: 1 },
    { y: 1, head: 'up', tail: 0 }, { head: 'up', tail: 1 }, { head: 'up', h: [1, 0], tail: 3 }, { head: 'up', h: [1, 1], tail: 1 },
  ]),
  run: [
    { body: 'tucked', head: 'ear', h: [-1, -1], tail: 2,
      nh: [[-4, -3], [-5, -2], [-3, 0]], fh: [[-2, -3], [-2, -1], [-1, 0]], nf: [[2, -3], [4, -2], [4, -1]], ff: [[3, -4], [6, -3], [6, -2]] },
    { body: 'level', head: 'ear', h: [-1, -1], tail: 3,
      nh: [[-5, -3], [-5, -2], [-5, 0]], fh: [[-3, -3], [-3, 0]], nf: [[2, -4], [4, -2]], ff: [[3, -4], [6, -3]] },
    { body: 'long', y: -1, head: 'ear', h: [0, -1], tail: 3,
      nh: [[-5, -4], [-7, -2], [-8, 0]], fh: [[-4, -4], [-5, 0]], nf: [[3, -5], [6, -3]], ff: [[3, -5], [8, -5]] },
    { body: 'long', y: -3, head: 'ear', h: [0, 0], tail: 3,
      nh: [[-5, -6], [-8, -5], [-10, -4]], fh: [[-4, -5], [-7, -3]], nf: [[3, -6], [6, -3]], ff: [[3, -6], [8, -5]] },
    { body: 'long', y: -2, head: 'ear', h: [0, 1], tail: 2,
      nh: [[-5, -5], [-9, -4]], fh: [[-4, -5], [-6, -2]], nf: [[3, -4], [4, -1]], ff: [[3, -4], [7, -2]] },
    { body: 'level', head: 'ear', h: [-1, 1], tail: 2,
      nh: [[-5, -3], [-7, -2]], fh: [[-3, -3], [-5, -1]], nf: [[1, -3], [3, 0]], ff: [[2, -3], [6, 0]] },
    { body: 'tucked', head: 'ear', h: [-1, 1], tail: 1,
      nh: [[-4, -3], [-5, -1]], fh: [[-2, -3], [-3, -1]], nf: [[2, -2], [0, 0]], ff: [[3, -2], [3, 0]] },
    { body: 'tucked', y: -2, head: 'ear', h: [-1, 0], tail: 2,
      nh: [[-4, -4], [-5, -2]], fh: [[-2, -4], [-2, -2]], nf: [[2, -5], [4, -3]], ff: [[3, -5], [6, -4]] },
  ],
  // Quick round stumble and plop onto its side.
  death: [
    { head: 'droop', h: [0, -1], tail: 0, nh: [0, 0, 0, 0], fh: [0, 0, 0, 0], nf: [[0, -3], [2, -1], [0, 0]], ff: [[2, -3], [4, -1], [2, 0]] },
    { y: 1, head: 'droop', h: [0, 0], tail: 1, nh: [[-5, -3], [-6, -1], [-5, 0]], fh: [[-3, -3], [-4, -1], [-3, 0]], nf: [[0, -2], [2, 0], [-1, 0]], ff: [[2, -2], [4, 0], [1, 0]] },
    { y: 2, head: 'droop', h: [1, -1], tail: 1,
      blood: [[-2, 0], [-1, 0]],
      nh: [[-5, -2], [-7, -1], [-9, 0]], fh: [[-3, -2], [-4, -1], [-6, 0]], nf: [[0, -1], [3, -1], [4, 0]], ff: [[2, -1], [5, 0], [6, 0]] },
    { body: 'side', y: 0, head: 'flat', h: [0, 1], tail: 1,
      blood: [[-3, 0], [-2, 0], [-1, 0], [0, 0]],
      nh: [[-5, -2], [-6, -1], [-10, 0]], fh: [[-3, -2], [-3, -1], [-7, 0]], nf: [[0, -2], [2, -1], [5, 0]], ff: [[2, -2], [4, -1], [7, 0]] },
  ],
  dead: [
    { body: 'side', y: 0, head: 'flat', h: [0, 2], tail: 1,
      blood: [[-3, 0], [-2, 0], [-1, 0], [0, 0]],
      nh: [[-5, -2], [-6, -1], [-8, 0]], fh: [[-3, -2], [-3, -1], [-5, 0]], nf: [[0, -2], [2, -1], [3, 0]], ff: [[2, -2], [4, -1], [5, 0]] },
  ],
};

const RIGS = { deer: DEER, fawn: FAWN, gazelle: GAZELLE, boar: BOAR, piglet: PIGLET };
const CLIPS = { deer: DEER_CLIPS, fawn: FAWN_CLIPS, gazelle: GAZELLE_CLIPS, boar: BOAR_CLIPS, piglet: PIGLET_CLIPS };

/** Draw one frame description on a fresh grid. */
function drawFrame(rig, f, antlers) {
  const g = newGrid();
  const body = rig.bodies[f.body || 'level'];
  const down = f.y || 0;
  const slope = (f.lean || 0) / 8;
  const lean = (x) => Math.round(x * slope);
  const leg = (name, look) => drawLeg(g, rig.hips[name], rig.legTop, f[name], look);
  leg('fh', rig.far);
  leg('ff', rig.far);
  const tail = rig.tails[f.tail || 0];
  const [rx, ry] = body.rump || [0, 1];
  stamp(g, tail.rows, body.x + rx + tail.x, body.y + ry + down + tail.y + lean(body.x));
  if (f.crest) stamp(g, rig.crest.rows, rig.crest.x, body.y + down + rig.crest.y, { lean });
  stamp(g, body.rows, body.x, body.y + down, { lean });
  leg('nh', rig.near);
  leg('nf', rig.near);
  const head = rig.heads[f.head];
  const [hx, hy] = f.h || [0, 0];
  const nx = rig.neck[0] + head.x + hx;
  const ny = rig.neck[1] + head.y + hy + down + lean(rig.neck[0]);
  if ((antlers || rig.horned) && head.ant) stamp(g, rig.antlers[head.ant[0]], nx + head.ant[1], ny + head.ant[2]);
  if (antlers && head.mane) stamp(g, head.mane[2], nx + head.mane[0], ny + head.mane[1]);
  if (!antlers && head.ear) stamp(g, head.ear[2], nx + head.ear[0], ny + head.ear[1]);
  stamp(g, head.rows, nx, ny);
  if (f.blood) for (const [bx, by] of f.blood) put(g, bx, by, 'm');
  return outline(g);
}

const cache = new Map();
function clipRows(kind, clip, antlers) {
  const key = kind + clip + antlers;
  if (!cache.has(key)) {
    const rig = RIGS[kind];
    const sets = kind === 'deer' && clip === 'attack' ? [CLIPS.deer.attackDoe, CLIPS.deer.attackStag] : [CLIPS[kind][clip]];
    // Stag and doe share one canvas, so both are drawn and cut together.
    const all = kind === 'deer' ? [false, true].flatMap((a) => sets[a ? sets.length - 1 : 0].map((f) => drawFrame(rig, f, a))) : sets[0].map((f) => drawFrame(rig, f, false));
    const rows = cropClip(all);
    const n = sets[0].length;
    if (kind === 'deer') { cache.set(kind + clip + false, rows.slice(0, n)); cache.set(kind + clip + true, rows.slice(n)); }
    else cache.set(key, rows);
  }
  return cache.get(key);
}

/** Rows of one frame, or null when the animal or pose is unknown. 'idle' and 'graze' mean their first frame. */
export function hoofedRows(kind, pose, antlers = false) {
  if (!HOOFED_KINDS.includes(kind)) return null;
  const m = /^([a-z]+)(\d*)$/.exec(pose || '');
  if (!m) return null;
  const [, clip, num] = m;
  if (clip === 'dead') return !num && DEAD_KINDS.includes(kind) ? clipRows(kind, 'dead', Boolean(antlers) && kind === 'deer')[0] : null;
  if (!num && clip !== 'idle' && clip !== 'graze') return null;
  const n = Number(num || 0);
  if (!Object.hasOwn(WILDLIFE_CLIPS[kind], clip) || n >= WILDLIFE_CLIPS[kind][clip]) return null;
  return clipRows(kind, clip, Boolean(antlers) && kind === 'deer')[n];
}
