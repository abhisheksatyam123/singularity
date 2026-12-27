/**
 * Hand-placed pixel art of the campaign's fox, bear, rabbit, heron, duck and small flying bird.
 * Data-only, pure and deterministic: no DOM, no random calls. Frame counts: wildlifeClips.js.
 * Bodies, heads, tails and wings are drawn pixel by pixel; legs and necks run through joints given per frame.
 * Every hex in FAUNA_PALETTE already exists in PALETTE or RAMPS of pixelSprites.js.
 * Side view facing RIGHT, bottom-centre anchored, 1 px dark outline ('#2b1d16'); empty rows at the bottom mean the
 * animal is in the air. `bird` has no outline and is drawn centred.
 */
import { DEAD_KINDS, WILDLIFE_CLIPS } from './wildlifeClips.js';
import { buildFaunaDeath } from './pixelFaunaDeath.js';

export const FAUNA_PALETTE = {
  o: "#2b1d16", // outline (PALETTE.o)
  e: "#1a1210", // eye / dark tip (PALETTE.e)
  Z: "#120d0c", // deepest black-brown (RAMPS neutral)
  W: "#fbf6ea", // crisp white (RAMPS neutral)
  X: "#e6dccb", // soft off-white (RAMPS neutral)
  w: "#f0dfbd", // warm cream (PALETTE.w)
  c: "#f6ecc8", // soft cream cheek/belly (PALETTE.c)
  // deer / fawn warm russet
  l: "#c98545", // PALETTE.l
  b: "#a5622f", // PALETTE.b
  d: "#74411f", // PALETTE.d
  a: "#d8c08c", // PALETTE.a
  // gazelle / wood / horn / warm brown
  C: "#dbb283", // PALETTE.C
  J: "#a37c4e", // PALETTE.J
  K: "#7a5836", // PALETTE.K
  k: "#4d3520", // PALETTE.k
  // boar / bear / piglet
  j: "#a67343", // RAMPS wood light-mid (bear sunlit hump)
  h: "#80532f", // RAMPS wood mid (bear warm coat)
  L: "#7d5f48", // PALETTE.L
  B: "#5b4334", // PALETTE.B
  A: "#5c3820", // RAMPS wood dark (bear shadow / duck breast)
  D: "#3b2a22", // PALETTE.D
  n: "#241a18", // RAMPS neutral dark
  P: "#b98a78", // PALETTE.P snout
  x: "#b8443a", // PALETTE.r mouth interior (bear roar)
  // fox fiery red-orange
  F: "#eea07c", // RAMPS red lightest (fox sunlit highlight)
  f: "#d8674a", // RAMPS red highlight
  r: "#b03f2e", // RAMPS red mid
  m: "#7c2a22", // RAMPS red shadow
  // rabbit / grey-taupe / duck wing
  H: "#c6bca4", // PALETTE.H
  S: "#968d78", // PALETTE.S
  s: "#6f6858", // PALETTE.s
  p: "#e39aa0", // PALETTE.p inner ear pink
  // heron slate / neutral greys (all legal PALETTE/RAMPS)
  q: "#c2b5a5", // RAMPS neutral light grey
  t: "#9a8b7e", // RAMPS neutral mid grey
  G: "#75645a", // RAMPS neutral mid-dark
  Q: "#54433a", // RAMPS neutral shadow
  g: "#3a2c26", // RAMPS neutral dark
  v: "#28437a", // RAMPS blue dark (heron slate wing / duck speculum)
  V: "#1b2744", // RAMPS blue darkest (heron crown / plume / primary tips)
  z: "#3a6bb4", // RAMPS blue mid (duck speculum glint)
  // beak / legs amber-gold
  Y: "#f7e6a0", // RAMPS gold lightest
  y: "#e8c452", // PALETTE.y
  i: "#e0a03c", // PALETTE.i
  u: "#987026", // RAMPS gold shadow
  U: "#6b4a1c", // RAMPS gold darkest
  // mallard duck teal head
  M: "#48a596", // RAMPS teal highlight
  T: "#24706a", // RAMPS teal mid
  N: "#17403f", // RAMPS teal shadow
};

/* ---- pure integer grid helpers ---- */

function blankGrid(w, h) {
  return Array.from({ length: h }, () => new Array(w).fill('.'));
}

function put(g, x, y, ch) {
  if (ch !== '.' && y >= 0 && y < g.length && x >= 0 && x < g[0].length) g[y][x] = ch;
}

/** Draw a hand-placed part with its top left at (ox, oy). `lift(x)` moves single columns up or down (sway, pitch). */
function stamp(g, rows, ox = 0, oy = 0, lift = null) {
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) put(g, x + ox, y + oy + (lift ? lift(x) : 0), row[x]);
  });
}

/** All whole pixels from the first joint to the last, each joint once. */
function jointPixels(joints) {
  const out = [joints[0]];
  for (let i = 1; i < joints.length; i++) {
    let [x, y] = joints[i - 1];
    const [x1, y1] = joints[i];
    const dx = Math.abs(x1 - x), dy = Math.abs(y1 - y), sx = Math.sign(x1 - x), sy = Math.sign(y1 - y);
    let err = dx - dy;
    while (x !== x1 || y !== y1) {
      const e2 = err * 2;
      if (e2 > -dy) { err -= dy; x += sx; }
      if (e2 < dx) { err += dx; y += sy; }
      out.push([x, y]);
    }
  }
  return out;
}

/** One pixel wide limb through its joints: `upper` colour, then `lower` for the last `sock` pixels. */
function limb(g, joints, upper, lower = upper, sock = 0) {
  const px = jointPixels(joints);
  px.forEach(([x, y], i) => put(g, x, y, i >= px.length - sock ? lower : upper));
}

/** Add a 1 px dark outline ('o') around every solid pixel (4-connected); the result is 2 px wider and taller. */
function outlined(g) {
  const h = g.length, w = g[0].length;
  const out = blankGrid(w + 2, h + 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (g[y][x] === '.') continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) out[y + 1 + dy][x + 1 + dx] = 'o';
  }
  stamp(out, g, 1, 1);
  return out.map((r) => r.join(''));
}

/** Where a far leg touches the near one, a dark gap keeps them two legs. */
function partLegs(g, far, near) {
  g.forEach((row, y) => row.forEach((c, x) => {
    if (c === far && [row[x - 1], row[x + 1], g[y - 1]?.[x], g[y + 1]?.[x]].some((n) => n && near.includes(n))) row[x] = 'o';
  }));
}
/* ============================================================================
 * RABBIT (17 px wide, run 21; body centred on the canvas): each frame placed by hand.
 * The long ears always stand clear of the back, so the animal never becomes a grey lump.
 * ========================================================================== */
const RABBIT_SIT = [
  '....HHHHsHHHHp...',
  '...HHSSSSsHXX....',
  '..WHSSSSSSSXX....',
  '..WSSSssSSSX.....',
  '...SSsssSSS......',
  '...SSSS..HH......',
];
const RABBIT_EARS = {
  up: ['........S.Hp.....', '........S.Hp.....', '........S.HH.....', '........HHHeH....'],
  turn: ['.......S..Hp.....', '.......SS.Hp.....', '........S.HH.....', '........HHHeH....'],
  back: ['.......S.H.......', '.......SS.Hp.....', '........SSHH.....', '........HHHeH....'],
};
const RABBIT_GRAZE = [
  '.................',
  '......S..........',
  '......SS.Hp......',
  '....HHHSSHp......',
  '...HHHHHHSHH.....',
  '..WHSSSSSSsHHH...',
  '..WSSSSSSSsHHeH..',
  '...SSssSSSXsHHHp.',
  '...SSsssSSX..XX..',
  '...SSSS..HH......',
];
const RABBIT_CHEW = [
  '.................',
  '.................',
  '......S.Hp.......',
  '....HHHSSHp......',
  '...HHHHHHSHH.....',
  '..WHSSSSSSsHH....',
  '..WSSSSSSSsHHHH..',
  '...SSssSSSXsHHeH.',
  '...SSsssSSX.HHHp.',
  '...SSSS..HH..XX..',
];
const RABBIT_LOOK = [ // chewing with the head half raised
  '......S.H........',
  '.......S.Hp......',
  '........SSHH.....',
  '....HHHHHHHHH....',
  '...HHSSSSHHHeH...',
  '..WHSSSSSSHHHHp..',
  '..WSSSSSSSSXX....',
  '...SSssSSSSX.....',
  '...SSsssSSS......',
  '...SSSS..HH......',
];
const RABBIT_ALERT = [
  '.......S.Hp......',
  '.......S.Hp......',
  '.......S.Hp......',
  '.......S.HH......',
  '.......HHHeH.....',
  '.......HHHHHp....',
  '......HHSHXX.....',
  '.....HHSSSXX.....',
  '.....HSSSSXH.....',
  '....HSSSSSHH.....',
  '...HSSssSSXX.....',
  '..WSSsssSSSX.....',
  '..WSSSSS.SSS.....',
];
const RABBIT_HOP = [
  [ // 0 crouched
    '.................',
    '.................',
    '.................',
    '......S.H........',
    '.......S.Hp......',
    '........SSHH.....',
    '....HHHHsHHHeH...',
    '...HHSSSSsHHHHp..',
    '..WHSSSSSSSXX....',
    '..WSSSssSSSX.....',
    '...SSsssSSS......',
    '...SSSS..HH......',
  ],
  [ // 1 leans forward, rump up
    '.................',
    '.................',
    '.................',
    '.......S.H.......',
    '........S.Hp.....',
    '.....HHH.SSHH....',
    '....HHHHHsHHHeH..',
    '...WHSSSSSHHHHp..',
    '...WSSSSSSSXX....',
    '....SSsSSSSX.....',
    '...SSss...SHH....',
    '..SSS.......HH...',
  ],
  null, // 2: RABBIT_LEAP
  null, // 3: RABBIT_LEAP
  null, // 4: RABBIT_LEAP
  [ // 5 forepaws land, hindquarters follow
    '.................',
    '.................',
    '.......S.H.......',
    '....HHHHS.Hp.....',
    '...HHSSSSSSHH....',
    '..WHSSSSSsHHeH...',
    '..WSSSSSSHHHHHp..',
    '...SSSSSSSSXX....',
    '....SSSssSSX.....',
    '....SSs...SH.....',
    '.....SS....SH....',
    '...........HH....',
  ],
  [ // 6 hind feet swing under the body
    '.................',
    '.................',
    '.................',
    '......S.H........',
    '.....HHS.Hp......',
    '....HHSSSSHHH....',
    '...HHSSSSsHHeH...',
    '..WHSSSSSHHHHHp..',
    '..WSSSSSSSSXX....',
    '...SSSssSSSX.....',
    '....SSSs..SH.....',
    '......SSS.HH.....',
  ],
  [ // 7 settles
    '.................',
    '.................',
    '.................',
    '......S.H........',
    '.......S.Hp......',
    '....HHHHSSHH.....',
    '...HHSSSsHHHeH...',
    '..WHSSSSSsHHHHp..',
    '..WSSSSSSSSXX....',
    '...SSsssSSSX.....',
    '...SSssSSSS......',
    '....SSSS..HH.....',
  ],
];
// Moving rabbit: one head, and one body in four lengths, so nothing changes size while it stretches.
const RABBIT_HEAD = [
  'S.H......',
  '.S.Hp....',
  '..SSHH...',
  '...sHHHeH',
  '...sHHHHp',
  '.....XX..',
];
const RABBIT_BODIES = [
  ['...HHHH...', '..HHSSSS..', '.HHSSSSSS.', 'WHSSSSSSS.', 'WSSSSSSSXX', '.SSSssSSX.'],
  ['...HHHHH...', '..HHSSSSS..', '.HHSSSSSSS.', 'WHSSSSSSSS.', 'WSSSSSSSSXX', '.SSSssSSSX.'],
  ['...HHHHHH...', '.HHHSSSSSS..', 'WHSSSSSSSSS.', 'WSSSSSSSSSS.', '.SSSSSSSSSXX', '..SSSssSSSX.'],
  ['...HHHHHHH...', '.HHHSSSSSSS..', 'WHSSSSSSSSSS.', 'WSSSSSSSSSSS.', '.SSSSSSSSSSXX', '..SSSsssSSSX.'],
];
// body length, tail x, back y, head y, hind leg, foreleg
const RABBIT_RUN = [
  [0, 4, 3, 1, [[7, 9], [9, 10], [11, 11]], [[12, 8], [13, 9], [12, 10]]], // gathered in the air
  [1, 4, 4, 2, [[7, 9], [6, 10], [7, 12], [9, 12]], [[13, 9], [15, 10], [16, 10]]], // hind feet land
  [2, 3, 3, 1, [[6, 8], [4, 10], [3, 12], [4, 12]], [[13, 8], [15, 9], [17, 9]]], // pushes off
  [3, 3, 2, 0, [[6, 7], [3, 8], [1, 10]], [[14, 7], [16, 8], [19, 8]]], // full stretch
  [2, 3, 3, 1, [[6, 8], [3, 9], [2, 10]], [[13, 8], [15, 9], [17, 11]]], // comes down
  [1, 4, 4, 2, [[7, 9], [5, 10], [4, 11]], [[13, 9], [14, 11], [15, 12]]], // forepaws land
  [0, 4, 4, 2, [[7, 9], [6, 10], [7, 11]], [[12, 9], [12, 11], [13, 12]]], // hindquarters swing forward
  [0, 4, 4, 2, [[7, 9], [8, 11], [10, 12]], [[12, 9], [13, 10], [12, 11]]], // hind feet pass the forepaws
];
const RABBIT_LEAP = { // the airborne part of the hop, frames 2 to 4 of walk
  2: [0, 2, 4, 1, [[5, 9], [3, 10], [2, 11], [3, 11]], [[10, 9], [12, 9], [13, 9]]],
  3: [0, 2, 2, 0, [[5, 7], [3, 8], [2, 9]], [[10, 7], [12, 8], [13, 8]]],
  4: [0, 2, 3, 1, [[5, 8], [4, 9], [3, 10]], [[10, 8], [12, 10], [13, 10]]],
};

function rabbitMove(w, h, [len, x, y, headY, hind, fore]) {
  const g = blankGrid(w, h);
  for (const [px, py] of jointPixels(hind)) { put(g, px, py, 's'); put(g, px - 1, py, 'S'); }
  for (const [px, py] of jointPixels(fore)) { put(g, px, py, 'H'); if (py < h - 1) put(g, px - 1, py, 'H'); }
  stamp(g, RABBIT_BODIES[len], x, y);
  stamp(g, RABBIT_HEAD, x + len + 5, headY);
  return outlined(g);
}

function buildRabbit(clip, f) {
  if (clip === 'death' || clip === 'dead') return buildFaunaDeath('rabbit', clip, f, { outlined });
  if (clip === 'run') return rabbitMove(21, 13, RABBIT_RUN[f]);
  if (clip === 'walk' && RABBIT_LEAP[f]) return rabbitMove(17, 12, RABBIT_LEAP[f]);
  let rows;
  if (clip === 'idle') {
    rows = [...RABBIT_EARS[['up', 'up', 'turn', 'back'][f]], ...RABBIT_SIT];
    if (f === 1) { rows[4] = '...HHHHHsHHHHp...'; rows[3] = '.....HH.HHHeH....'; } // breath
    if (f === 3) { rows[5] = '..WHHSSSSsHXX....'; rows[7] = '...SSSssSSSX.....'; } // tail flick
  } else if (clip === 'graze') rows = [RABBIT_GRAZE, RABBIT_CHEW, RABBIT_GRAZE.map((r, y) => (y === 1 ? '..........H......' : y === 2 ? '.......S.Hp......' : r)), RABBIT_LOOK][f];
  else if (clip === 'walk') rows = RABBIT_HOP[f];
  else if (f === 0) rows = RABBIT_ALERT;
  else { // alert: sinks a little and turns one ear
    rows = ['.................', ...RABBIT_ALERT.filter((_, y) => y !== 9)];
    rows[1] = '......S..Hp......'; rows[2] = '......SS.Hp......';
  }
  return outlined(rows.map((r) => [...r]));
}
/* ============================================================================
 * FOX: hand-placed body, head and brush; jointed legs. Body centre is the canvas centre.
 * idle/graze/walk/stalk/eat 23x13, run 27x14, attack 25x20 (before the outline)
 * ========================================================================== */
const FOX_BODY = [
  '.Ffffffffff.',
  'fffrrrrrrffW',
  'frrrrrrrrrWW',
  'mrrmmmmrrrW.',
];
const FOX_LOW = [
  '.FfffffffFf.',
  'fffrrrrrrffW',
  'mrrmmmmrrrW.',
];
const FOX_LONG = [ // stretched run: as long as FOX_BODY, deep chest, tucked belly
  '.Ffffffffff.',
  'fffrrrrrrffW',
  'frrrrrrrrrWW',
  'mrrrmmrrrrW.',
  '.mr....rrW..',
];
const FOX_ARCH = [
  '...Fffff....',
  '.Ffffrrrfff.',
  'fffrrrrrrrfW',
  'frrrmmmrrrWW',
  'mrr.....rrW.',
];
const FOX_HEAD = [
  '.D..D...',
  '.fr.fr..',
  '.Ffffr..',
  'ffffefr.',
  'fWWfffrn',
  '.WWWWW..',
];
const FOX_HEAD_LEVEL = [ // stalking and running: ears swept back, muzzle level
  'D..D....',
  '.fr.fr..',
  '.Fffffr.',
  'ffffefrn',
  '.WWWWW..',
];
const FOX_HEAD_DOWN = [
  '.D..D..',
  '.fr.fr.',
  'fFffffr',
  'rffffef',
  '.WWWffr',
  '..WWWfr',
  '....Wn.',
];
const FOX_NECK_DOWN = ['Fff', 'rff', 'Wrr'];
const FOX_TAILS = {
  low: ['....fff', '..ffrrr', '.frrrm.', 'WWrrm..', 'WWWm...', '.WX....'],
  mid: ['...ffff', '.ffrrrr', 'WWrrrm.', 'WWWmm..', '.WX....'],
  high: ['.WW....', 'WWWf...', 'WWffrf.', '.Wfrrrr', '..mmrr.'],
  back: ['.WWffff.', 'WWWfrrrr', '.WXmmmm.'],
  flat: ['..ffffff', 'WWfrrrrr', 'WWWmmmm.', '.XX.....'],
};
// [joint dx, joint dy, foot dx, lift] over one step: five frames on the ground, three in the air
const FOX_HIND = [[1, 2, 2, 0], [0, 2, 1, 0], [-1, 2, 0, 0], [-1, 2, -1, 0], [-1, 2, -2, 0], [-1, 2, -2, 1], [0, 1, -1, 2], [1, 1, 1, 1]];
const FOX_FORE = [[1, 2, 2, 0], [1, 2, 1, 0], [0, 2, 0, 0], [0, 2, -1, 0], [-1, 2, -2, 0], [0, 2, -1, 1], [1, 1, 0, 2], [1, 1, 2, 1]];

function foxLeg(g, far, joints) { limb(g, joints, far ? 'm' : 'r', far ? 'n' : 'D', 2); }

/** Running leg: strong thigh, two pixels wide, and a paw that shows. */
function foxRunLeg(g, far, joints) {
  const [hip, knee, foot] = joints;
  for (const [x, y] of jointPixels([hip, knee])) put(g, x + 1, y, far ? 'm' : 'r');
  foxLeg(g, far, joints);
  put(g, foot[0] + 1, foot[1], far ? 'n' : 'D');
}

function foxStep(g, far, hx, hy, [jx, jy, fx, lift], ground) {
  foxLeg(g, far, [[hx, hy], [hx + jx, hy + jy], [hx + fx, ground - lift]]);
}

/** Standing legs in the 23 px frame. */
function foxStand(g, dy = 0) {
  foxLeg(g, true, [[9, 8 + dy], [9, 12]]);
  foxLeg(g, true, [[16, 8 + dy], [16, 12]]);
  foxLeg(g, false, [[7, 8 + dy], [6, 10], [7, 12]]);
  foxLeg(g, false, [[14, 8 + dy], [14, 12]]);
}

const FOX_RUN = [
  // body, x, y, head x, y, tail, x, y, near hind, far hind, near fore, far fore (joint, foot)
  { b: FOX_ARCH, at: [8, 3], head: [16, 2], tail: ['back', 1, 5], nh: [[10, 8], [9, 10], [12, 12]], fh: [[11, 8], [13, 10], [15, 12]], nf: [[17, 8], [19, 10], [18, 12]], ff: [[18, 8], [21, 9], [22, 11]] },
  { b: FOX_ARCH, at: [8, 3], head: [17, 1], tail: ['flat', 1, 4], nh: [[9, 8], [11, 10], [12, 13]], fh: [[10, 8], [13, 10], [14, 13]], nf: [[17, 8], [19, 9], [20, 11]], ff: [[18, 8], [21, 8], [22, 10]] },
  { b: FOX_LONG, at: [8, 4], head: [17, 1], tail: ['flat', 1, 4], nh: [[9, 8], [7, 10], [7, 13]], fh: [[11, 8], [10, 10], [11, 13]], nf: [[16, 8], [18, 10], [20, 11]], ff: [[17, 8], [20, 9], [22, 9]] },
  { b: FOX_LONG, at: [8, 3], head: [17, 1], tail: ['back', 1, 3], nh: [[9, 7], [6, 9], [4, 11]], fh: [[10, 7], [9, 9], [8, 12]], nf: [[16, 7], [18, 9], [20, 11]], ff: [[17, 7], [20, 8], [23, 9]] },
  { b: FOX_LONG, at: [8, 3], head: [17, 2], tail: ['back', 1, 2], nh: [[9, 7], [6, 8], [4, 10]], fh: [[10, 7], [8, 9], [7, 11]], nf: [[16, 7], [18, 9], [19, 12]], ff: [[17, 7], [20, 9], [22, 11]] },
  { b: FOX_LONG, at: [8, 4], head: [17, 3], tail: ['high', 2, 1], nh: [[9, 8], [7, 10], [5, 11]], fh: [[10, 8], [9, 10], [8, 11]], nf: [[16, 8], [17, 10], [18, 13]], ff: [[17, 8], [19, 10], [21, 12]] },
  { b: FOX_ARCH, at: [8, 4], head: [17, 3], tail: ['high', 2, 3], nh: [[9, 9], [7, 10], [8, 12]], fh: [[10, 9], [9, 11], [10, 12]], nf: [[17, 9], [17, 11], [16, 13]], ff: [[18, 9], [19, 11], [19, 13]] },
  { b: FOX_ARCH, at: [8, 4], head: [16, 3], tail: ['mid', 2, 5], nh: [[9, 9], [9, 11], [11, 12]], fh: [[10, 9], [11, 10], [13, 11]], nf: [[17, 9], [16, 11], [14, 13]], ff: [[18, 9], [18, 11], [17, 13]] },
];

const FOX_POUNCE = [
  { rows: [ // 0 wound up, haunches down
    '.................D..D....',
    '..................fr.fr..',
    '........Fffff.....Fffffr.',
    '.......fffrrrffffffffefrn',
    '.......frrrrrrrrrrrWWWWW.',
    '.fffff.frrrrrrrrrrWWW....',
    'WWrrrrrrrrrmmmmrrWW......',
    'WWWmmmm.rrr....mr........',
    ], y: 10, nh: [[9, 16], [7, 17], [9, 19]], fh: [[10, 17], [11, 19]], nf: [[15, 16], [17, 17], [17, 19]], ff: [[17, 16], [19, 17], [19, 19]] },
  { rows: [ // 1 springs off the hind feet, chest up, back curved
    '...............D..D......',
    '...............fr.fr.....',
    '...............Ffffr.....',
    '..............ffffefr....',
    '..............fWWfffrn...',
    '.............FfWWWWW.....',
    '............FfrrWW.......',
    '............frrrWW.......',
    '...........FfrrrW........',
    '..........FfrrrrW........',
    '........FffrrrrW.........',
    '......FffrrrrrW..........',
    '.....FfrrrrrrW...........',
    '..fffffrrrrrm............',
    '.frrrrfrrrrm.............',
    'WWrrm.mrrr...............',
    'WWWm..mrr................',
    ], y: 1, nh: [[8, 15], [5, 17], [7, 19]], fh: [[9, 15], [9, 17], [10, 19]], nf: [[15, 9], [18, 10], [17, 12]], ff: [[16, 8], [19, 8], [20, 10]] },
  { rows: [ // 2 rising
    '................D..D.....',
    '................fr.fr....',
    '................Ffffr....',
    '...........Ffffffffefr...',
    '.........FffrrrffWWfffrn.',
    '........FfrrrrrrrWWWWW...',
    '.......FfrrrrrrrWWW......',
    '.......frrrrmmrrWW.......',
    '....fffrrrmm..mr.........',
    '..ffrrrmrr...............',
    '.frrrm...................',
    'WWWm.....................',
    'WWW......................',
    ], y: 0, nh: [[8, 9], [6, 12], [4, 14]], fh: [[9, 9], [8, 12], [6, 15]], nf: [[15, 8], [18, 9], [18, 11]], ff: [[16, 8], [20, 8], [21, 10]] },
  { rows: [ // 3 top of the arc, nose turning down
    '..WW.....................',
    '.WWWf.....Fffff..........',
    '.WWffr..FfffrrrffD..D....',
    '..Wfrrrffrrrrrrrffr.fr...',
    '...mrrrrrrrrrrrrfFffffr..',
    '....mm.rrrmmmmrrrffffef..',
    '.......mrr....mrrWWWffr..',
    '...............rW.WWWfr..',
    '....................Wn...',
    ], y: 1, nh: [[8, 7], [6, 9], [3, 10]], fh: [[9, 7], [7, 10], [5, 11]], nf: [[15, 8], [16, 11], [18, 13]], ff: [[17, 8], [18, 10], [20, 12]] },
  { rows: [ // 4 falls onto the forepaws
    '..WW.....................',
    '.WWWf....................',
    '.WWffr...................',
    '..Wfrrr..................',
    '...frrrFfff..............',
    '....mrrffrrff............',
    '......frrrrrrff..........',
    '.......rrrrrrrrff........',
    '.......mrrmrrrrrfD..D....',
    '...........mmrrrrfr.fr...',
    '.............mrrfFffffr..',
    '..............rrrffffef..',
    '...............rWWWWffr..',
    '................WWWWWfr..',
    '....................Wn...',
    ], y: 2, nh: [[8, 11], [6, 12], [4, 14]], fh: [[9, 11], [8, 13], [6, 15]], nf: [[15, 14], [15, 17], [16, 19]], ff: [[17, 15], [18, 17], [19, 19]] },
  { rows: [ // 5 pins the prey between its paws
    '..WW.....................',
    '.WWWf....................',
    '.WWffr...................',
    '..WfrrFfff...............',
    '...mrfffrrfff............',
    '....mfrrrrrrfff..........',
    '......rrrrrrrrrffD..D....',
    '......mrrrmmrrrrffr.fr...',
    '......mrr...mrrrfFffffr..',
    '..............rrrffffef..',
    '...............rWWWWffr..',
    '.................WWWWfr..',
    '....................Wn...',
    ], y: 7, nh: [[7, 15], [6, 17], [7, 19]], fh: [[9, 15], [9, 17], [10, 19]], nf: [[14, 17], [16, 19]], ff: [[17, 18], [18, 19]] },
];

function buildFox(clip, f) {
  if (clip === 'death' || clip === 'dead') return buildFaunaDeath('fox', clip, f, { blankGrid, stamp, put, foxLeg, FOX_BODY, FOX_LOW, FOX_TAILS, outlined });
  if (clip === 'run') {
    const g = blankGrid(27, 14), p = FOX_RUN[f];
    foxRunLeg(g, true, p.fh); foxRunLeg(g, true, p.ff);
    stamp(g, FOX_TAILS[p.tail[0]], p.tail[1], p.tail[2]);
    stamp(g, p.b, ...p.at);
    foxRunLeg(g, false, p.nh); foxRunLeg(g, false, p.nf);
    stamp(g, FOX_HEAD_LEVEL, ...p.head);
    return outlined(g);
  }
  if (clip === 'attack') {
    const g = blankGrid(25, 20), p = FOX_POUNCE[f];
    foxLeg(g, true, p.fh); foxLeg(g, true, p.ff);
    stamp(g, p.rows, 0, p.y);
    foxLeg(g, false, p.nh); foxLeg(g, false, p.nf);
    return outlined(g);
  }
  const g = blankGrid(23, 13);
  if (clip === 'idle') {
    foxStand(g);
    stamp(g, FOX_TAILS[['low', 'low', 'mid', 'mid'][f]], 0, [5, 4, 4, 5][f]);
    stamp(g, FOX_BODY, 6, 4);
    foxLeg(g, false, [[7, 8], [6, 10], [7, 12]]); foxLeg(g, false, [[14, 8], [14, 12]]);
    stamp(g, FOX_HEAD, 15, f === 2 ? 1 : 0);
    if (f === 1) { put(g, 9, 5, 'f'); put(g, 10, 5, 'f'); put(g, 11, 5, 'f'); } // breath
    if (f === 3) { g[0][16] = '.'; put(g, 15, 1, 'D'); } // ear flick
  } else if (clip === 'walk') {
    const dy = [0, 1, 0, 0, 0, 1, 0, 0][f];
    foxStep(g, true, 9, 8 + dy, FOX_HIND[(f + 4) % 8], 12);
    foxStep(g, true, 16, 8 + dy, FOX_FORE[(f + 2) % 8], 12);
    stamp(g, FOX_TAILS[['low', 'low', 'mid', 'mid', 'mid', 'mid', 'low', 'low'][f]], 0, [5, 5, 5, 5, 4, 5, 4, 4][f]);
    stamp(g, FOX_BODY, 6, 4 + dy);
    foxStep(g, false, 7, 8 + dy, FOX_HIND[f], 12);
    foxStep(g, false, 14, 8 + dy, FOX_FORE[(f + 6) % 8], 12);
    stamp(g, FOX_HEAD, 15, [1, 1, 1, 0, 1, 1, 1, 0][f]);
  } else if (clip === 'stalk') {
    const step = [[2, 3, 0], [1, 1, 0], [0, -1, 0], [-1, -2, 0], [-1, -1, 1], [1, 1, 1]]; // joint dx, foot dx, lift
    const leg = (far, hx, p) => { const [j, x, up] = step[p % 6]; foxLeg(g, far, [[hx, 9], [hx + j, 10], [hx + x, 12 - up]]); };
    leg(true, 9, f + 3); leg(true, 16, f + 1);
    stamp(g, FOX_TAILS.flat, -1, [7, 6, 6, 6, 7, 7][f]);
    stamp(g, FOX_LOW, 6, 6);
    stamp(g, ['Fff'], 7, 5); // haunches stand above the sunken back
    if (f > 0 && f < 4) put(g, 12 + f, 5, f === 2 ? 'F' : 'f'); // the shoulder blade rolls over the planted foreleg
    leg(false, 7, f); leg(false, 14, f + 4);
    stamp(g, FOX_HEAD_LEVEL, [15, 15, 15, 14, 14, 15][f], [4, 4, 5, 5, 4, 4][f]);
  } else if (clip === 'graze') { // sniffs along the ground
    foxStand(g);
    stamp(g, FOX_TAILS.mid, 0, [5, 4, 3, 4][f]);
    stamp(g, FOX_BODY, 6, 4);
    foxLeg(g, false, [[7, 8], [6, 10], [7, 12]]); foxLeg(g, false, [[14, 8], [14, 12]]);
    stamp(g, FOX_NECK_DOWN, 15, 4);
    stamp(g, FOX_HEAD_DOWN, 16, [5, 6, 6, 5][f]);
  } else { // eat: bites into its catch, pulls a strip loose, chews with the head up
    const pull = f === 1 || f === 3;
    foxLeg(g, true, [[9, 8], [9, 12]]); foxLeg(g, true, [[16, 9], [18, 12]]);
    stamp(g, FOX_TAILS.low, 0, [5, 4, 5, 4][f]);
    stamp(g, FOX_BODY, 6, 4, pull ? null : (x) => (x > 6 ? 1 : 0));
    foxLeg(g, false, [[7, 8], [6, 10], [7, 12]]); foxLeg(g, false, [[14, 9], [15, 12]]);
    stamp(g, ['.GGt', 'Gxxt'], 19, 11); // the catch lies between the paws
    if (pull) stamp(g, FOX_HEAD_LEVEL, 15, [0, 3, 0, 1][f]);
    else { stamp(g, FOX_NECK_DOWN, 15, 5); stamp(g, FOX_HEAD_DOWN, f === 2 ? 17 : 16, f === 2 ? 6 : 5); }
    if (f === 1) { put(g, 21, 8, 'x'); put(g, 21, 9, 'x'); put(g, 21, 10, 'x'); }
    if (f === 2) put(g, 20, 12, 'x');
    if (f === 3) { put(g, 20, 6, 'x'); put(g, 21, 6, 'x'); }
  }
  return outlined(g);
}
/* ============================================================================
 * HERON: hand-placed body, heads and wings; the neck and the stilt legs are drawn through their joints.
 * idle/walk 16x19, graze 18x19, attack 24x19, fly 28x20 (before the outline); body at the same place in all.
 * ========================================================================== */
const HERON_BODY = [
  '...tqqqq..',
  '.ttqqqqqW.',
  'GGttqqqtWW',
  'VGGGttqqWW',
  'VVvGGttqW.',
  '.VV.GGtt..',
];
const HERON_HEADS = {
  level: ['..VVVv.....', 'VV.WWeiyyyy', '...WWW.....'],
  dip: ['..VVv...', 'VVWWWe..', '...WWii.', '.....yi.', '......yy', '.......y'],
  down: ['.VVv..', 'VWWWe.', 'V.WWi.', '...iy.', '...iy.', '....y.'],
  up: ['......y', '.....y.', '....i..', '.VVei..', 'VWWW...', '..WW...'],
};
const HERON_FLY = [
  '...................VVv......',
  '.........tqqqqqqqVV.WWeiyyy.',
  '.yiiuuGGGtqqqqqqqqqWWWWW....',
  '...uuuGGGGGtttttqqWWXWq.....',
  '..........GtttttttXWWq......',
];
const HERON_WINGS = [ // near wing and its place, far wing place
  [['.VV........', '.VVVv......', '..VVvvG....', '..VvvGGGt..', '...VvvGGtq.', '...vvGGGtqq', '....vGGGtqq', '.....GGttqq', '.....GGttqq', '......GGttq'], 6, 0, 8, 0],
  [['VVv..........', 'VVVvvG.......', '.VVvvGGGt....', '..VvvGGGGtq..', '....vvGGGttqq', '......GGGGtqq', '........GGttq'], 4, 4, 5, 2],
  [['..........ttqq', '......GGGtttqq', '...vvGGGGGttq.', '.vvvvvGGGG....', 'VVVVvvv.......', '.VVVV.........'], 3, 10, 6, 4],
  [['.....GGttq', '....GGttqq', '...GGGttqq', '..vGGGGttq', '.vvvGGGtt.', 'VVvvvGG...', 'VVVvv.....', '.VV.......'], 7, 9, 10, 9],
  [['...GGttq', '..GGttqq', '.GGttqqq', '.GGGttqq', '.vGGGttq', '.vvGGGtt', 'VVvvGGt.', 'VVVvvG..', '.VVVv...', '..VVv...', '..VV....'], 9, 9, 11, 9],
  [['......GGtt...', '....GGGGttq..', '..vvvGGGttqq.', 'VVVvvvGGGttqq', 'VVVV...GGttqq', '.VV......GGtt'], 4, 4, 6, 2],
];
const HERON_FAR_LEVEL = ['.VVV.......', '..VVVQQ....', '...VVQQQQ..', '.....QQQQG.', '.......QQQG'];
const FAR_WING = { V: 'V', v: 'V', G: 'Q', t: 'Q', q: 'G' };

function recolour(rows, map) { return rows.map((r) => [...r].map((c) => map[c] || c).join('')); }

function heronLeg(g, far, hx, hy, [jx, jy, fx, fy]) {
  const c = far ? 'u' : 'i';
  limb(g, [[hx, hy], [hx + jx, jy], [hx + fx, fy]], c);
  put(g, hx + fx + 1, fy === 18 ? 18 : fy + 1, far ? 'u' : 'y'); // toes: flat on the ground, hanging when lifted
}

/** White neck through its joints, shaded on the back edge, two pixels wide. */
function heronNeck(g, joints) {
  const px = jointPixels(joints);
  for (const [x, y] of px) put(g, x, y, 'q');
  for (const [x, y] of px) put(g, x + 1, y, 'W');
}

// [joint dx, joint y, foot dx, foot y]: the ankle bends backwards, five frames on the ground, three in the air
const HERON_STEP = [[2, 14, 3, 18], [1, 15, 2, 18], [0, 15, 0, 18], [-1, 15, -1, 18], [-2, 14, -3, 18], [-2, 14, -4, 17], [-1, 14, -1, 16], [2, 13, 4, 16]];

function buildHeron(clip, f) {
  if (clip === 'death' || clip === 'dead') return buildFaunaDeath('heron', clip, f, { blankGrid, stamp, put, limb, heronNeck, partLegs, HERON_BODY, outlined });
  if (clip === 'fly') {
    const g = blankGrid(28, 20), by = [10, 10, 9, 8, 8, 9][f];
    const [wing, x, y, fx, fy] = HERON_WINGS[f];
    stamp(g, f === 2 ? HERON_FAR_LEVEL : recolour(wing, FAR_WING), fx, fy);
    stamp(g, HERON_FLY, 0, by - 1);
    stamp(g, wing, x, y);
    return outlined(g);
  }
  const wide = { idle: 0, walk: 0, graze: 1, attack: 4 }[clip];
  const g = blankGrid(16 + wide * 2, 19);
  const stand = (nx = 0) => { heronLeg(g, true, 4 + wide, 11, [0, 15, 0, 18]); heronLeg(g, false, 7 + wide, 11, [nx, 15, nx, 18]); };
  if (clip === 'idle') {
    const look = f === 2 ? 1 : 0;
    stand();
    stamp(g, HERON_BODY, 0, 6);
    heronNeck(g, [[8, 9], [10, 7], [9, 5], [7 + look, 4], [7 + look, 2]]);
    stamp(g, HERON_HEADS.level, 4 + look, [0, 0, 1, 0][f]);
    if (f === 1) { put(g, 2, 6, 't'); put(g, 7, 6, 'q'); g[1][4] = '.'; } // breath, plume stirs
    if (f === 3) { g[1][4] = '.'; put(g, 4, 0, 'V'); }
  } else if (clip === 'walk') {
    const dy = [0, 0, 1, 0, 0, 0, 1, 0][f], thrust = [1, 1, 0, 0, 1, 1, 0, 0][f];
    heronLeg(g, true, 4, 11 + dy, HERON_STEP[(f + 4) % 8]);
    heronLeg(g, false, 7, 11 + dy, HERON_STEP[f]);
    partLegs(g, 'u', 'iy');
    stamp(g, HERON_BODY, 0, 6 + dy);
    heronNeck(g, [[8, 9 + dy], [10, 7 + dy], [9, 5 + dy], [7 + thrust, 4 + dy], [7 + thrust, 2 + dy]]);
    stamp(g, HERON_HEADS.level, 4 + thrust, dy);
  } else if (clip === 'graze') {
    stand();
    stamp(g, HERON_BODY, 1, 6);
    if (f === 3) { // lifts the head to swallow
      heronNeck(g, [[9, 9], [10, 7], [11, 6], [11, 5]]);
      stamp(g, HERON_HEADS.dip, 8, 3);
    } else {
      const reach = [0, 1, 1][f], low = [1, 2, 1][f];
      heronNeck(g, [[9, 9], [10, 7], [12, 6], [13 + reach, 8], [13 + reach, 10 + low]]);
      stamp(g, HERON_HEADS.down, 11 + reach, 11 + low);
    }
  } else { // attack: stares, coils, spears, holds the fish up, swallows it
    stand([0, 0, 1, 2, 1, 0][f]);
    const pitch = [0, 1, 1, 2, 0, 0][f];
    if (f === 2 || f === 3) stamp(g, f === 2 ? ['VVv.....', '.VVvG...', '..vvGGt.', '...GGGtq'] : ['VV......', 'VVvv....', '.VVvGG..', '..vvGGt.', '...GGGtq', '....GGtq'], 5, f === 2 ? 4 : 2); // wings flick open for balance
    stamp(g, HERON_BODY, 4, 6, (x) => Math.round((pitch * (x - 3)) / 6));
    if (f === 0) {
      heronNeck(g, [[12, 9], [13, 7], [13, 4], [13, 3]]);
      stamp(g, HERON_HEADS.dip, 10, 1);
    } else if (f === 1) {
      heronNeck(g, [[12, 10], [16, 9], [17, 7], [12, 3]]);
      stamp(g, HERON_HEADS.level, 8, 0);
    } else if (f === 2) {
      heronNeck(g, [[12, 9], [17, 11]]);
      stamp(g, HERON_HEADS.dip, 15, 10);
    } else if (f === 3) {
      heronNeck(g, [[12, 11], [16, 13]]);
      stamp(g, HERON_HEADS.dip, 15, 13);
    } else if (f === 4) {
      heronNeck(g, [[12, 9], [14, 7], [14, 6], [13, 5]]);
      stamp(g, HERON_HEADS.level, 10, 3);
      stamp(g, ['.qz.', 'zqzz', '.qz.'], 19, 5);
    } else {
      heronNeck(g, [[12, 9], [13, 7], [13, 4]]);
      stamp(g, HERON_HEADS.up, 11, 0);
      stamp(g, ['.z', 'zq'], 17, 0);
    }
  }
  return outlined(g);
}
/* ============================================================================
 * DUCK (mallard drake): hand-placed body, head and wings; the feet step in turn.
 * idle/graze/walk 16x11, fly 20x14 (before the outline)
 * ========================================================================== */
const DUCK_BODY = [
  'gXHHHHHbb..',
  '.gHSSSSbbb.',
  '.gHSzvSSbbd',
  '..XSSSSddd.',
];
const DUCK_BODY_ROLLED = [ // weight on the far foot: the near wing rides up and the pale belly shows
  'gXHHHHHbb..',
  '.gHSzvSbbb.',
  '.gHSSSSSbbd',
  '..XXXXXddd.',
];
const DUCK_HEAD = ['.MMT...', 'MTTeyy.', 'NTTTiii', '.WWW...'];
const DUCK_FLY = [
  '..............MMT...',
  '..gHHHHHHHbbWNTTeyy.',
  '.XgHSSSSSSbbWNTTTii.',
  '..XiiSSSSSdd........',
  '......XXXX..........',
];
const DUCK_WINGS = [ // near wing and its place, far wing place
  [['.QQ.....', '.QQs....', '..QsSS..', '..WzzSH.', '...zvSSH', '....WSSH', '.....SSH'], 2, 1, 6, 1],
  [['QQs.......', 'QQQsSS....', '.QWzzSSH..', '...WvvSSHH', '......SSSH'], 1, 4, 4, 2],
  [['.......SSHH', '..sWzzSSSSH', '.QQWvvSSSS.', 'QQQQsSSS...', '.QQQ.......'], 0, 6, 3, 2],
  [['....SSSHH', '..WvSSSSH', '.QWzvSSS.', 'QQWzzS...', 'QQQQ.....', '.QQ......'], 2, 7, 6, 6],
  [['.SSSHH', '.WvSSH', '.WzvSS', '.QWzS.', '.QQQ..', '..QQ..'], 5, 7, 8, 6],
  [['...SSSH..', '.sWzzSSHH', 'QQQWvSSSH', '.QQ......'], 1, 5, 4, 4],
];
const DUCK_FAR_LEVEL = ['.gQ.......', 'gQQQss....', '.gQQvsss..', '...sssssss'];
const DUCK_FAR_WING = { S: 's', H: 's', z: 'v', W: 'S', Q: 'g', s: 'Q' };
// [foot dx, lift] over one waddling step
const DUCK_STEP = [[3, 0], [2, 0], [1, 0], [-1, 0], [-3, 0], [-3, 1], [-2, 1], [2, 1]];
const DUCK_DABBLE = [ // neck arches out from the white collar, bill to the ground
  ['.WTT..', '.WNTM.', '...NT.', '...NTM', '...NTe', '....yy', '....iy'],
  ['.WTTT..', '.WNNTM.', '....NT.', '....NTM', '....NTe', '....yy.', '...ii..'],
  ['.WTT..', '.WNTM.', '...NT.', '...NTM', '...NTe', '....yy', '...i.y'],
  ['.WMMT..', '.WNTeT.', '..NNTyy', '....iii'],
];

function duckFoot(g, far, hx, [dx, lift]) {
  const c = far ? 'u' : 'i', y = 10 - lift, x = hx + dx;
  limb(g, [[hx, 7], [hx + Math.round(dx / 2), 8], [x, y]], c);
  put(g, x + 1, y, c);
  if (!lift) put(g, x + 2, y, far ? 'u' : 'y');
}

function buildDuck(clip, f) {
  if (clip === 'death' || clip === 'dead') return buildFaunaDeath('duck', clip, f, { blankGrid, stamp, put, limb, DUCK_BODY, outlined });
  if (clip === 'fly') {
    const g = blankGrid(20, 14), by = [7, 7, 6, 6, 5, 6][f];
    const [wing, x, y, fx, fy] = DUCK_WINGS[f];
    stamp(g, f === 2 ? DUCK_FAR_LEVEL : recolour(wing, DUCK_FAR_WING), fx, fy);
    stamp(g, DUCK_FLY, 0, by - 1);
    stamp(g, wing, x, y);
    return outlined(g);
  }
  const g = blankGrid(16, 11);
  if (clip === 'walk') { // rocks on every step: breast down and tail up as a foot lands, then back; the head thrusts forward
    const rock = [1, 0, -1, 0][f % 4], nod = [0, 1, 1, 0][f % 4], dip = rock > 0 ? 1 : 0;
    duckFoot(g, true, 5, DUCK_STEP[(f + 4) % 8]);
    stamp(g, f < 4 ? DUCK_BODY : DUCK_BODY_ROLLED, 1, 4, (x) => (x < 4 ? -rock : x > 6 ? dip : 0));
    duckFoot(g, false, 5, DUCK_STEP[f]);
    partLegs(g, 'u', 'iy');
    stamp(g, DUCK_HEAD, 7 + nod, dip);
    return outlined(g);
  }
  duckFoot(g, true, 7, [0, 0]);
  const perk = clip === 'graze' ? f === 1 || f === 2 : f === 3;
  stamp(g, DUCK_BODY, 1, 4, perk ? (x) => (x < 3 ? -1 : 0) : null);
  duckFoot(g, false, 3, [0, 0]);
  if (clip === 'graze') stamp(g, DUCK_DABBLE[f], 9, [4, 4, 4, 3][f]);
  else if (f === 2) stamp(g, ['..TMM.', 'yyeTTM', 'iiiTTN', '...WWW'], 4, 1); // looks back over its shoulder
  else stamp(g, DUCK_HEAD, 7, f === 1 ? 1 : 0);
  return outlined(g);
}
/* ============================================================================
 * BEAR: one hand-placed body whose columns tip and arch, so it keeps its bulk in every gait; thick jointed legs.
 * idle/graze/walk 32x20, run 36x21, attack 36x28 (before the outline)
 * ========================================================================== */
const BEAR_BODY = [
  '................jjjjj.....',
  '.....jjjjjj...jjjhhhhjj...',
  '...jjhhhhhhjjjhhhhhhhhhj..',
  '..jhhhhhhhhhhhhhhhhhhhhhh.',
  '.jhhhLhhhhhLhhhhhLhhhhhhhh',
  'DhhhhhhhhhhhhhhhhhhhLhhhhh',
  'DAhhhhhLhhhhhLhAhhhhhhhhhh',
  '.AAhhhhhhhhhhhAAhhhhhhhhhA',
  '.AAAhhhhAhhhhAAAhhhhhhhhAA',
  '.AAAAAAAAAAhAAAAAhhhhAAAA.',
  '..AAAAAAAAAAAAADAAAAAAAA..',
  '...AAA.DDDDDDDD..AAAAA....',
];
const BEAR_UPRIGHT = [ // reared up, chest to the right
  '......jjhhhhhh....',
  '.....jjhhhhhhhh...',
  '....jjhhhhhhhhhh..',
  '...jjhhhLhhhhhhhA.',
  '...jhhhhhhhhhhLhA.',
  '..jjhhhhhhhhhLLhhA',
  '..jhhhhLhhhhhLLhhA',
  '..jhhhhhhhhhhhLLhA',
  '..jhhhhhhhLhhhLLhA',
  '.jhhhLhhhhhhhhLhhA',
  '.jhhhhhhhhhhhhhhhA',
  '.jhhhhhhLhhhhhhhAA',
  'DAhhhhhhhhhhhhhhA.',
  'DAhhhhhhhhhhhhhAA.',
  '.AAhhhhhhhhhhAAA..',
  '.AAAAAhhhAAAAAA...',
  '..AAAAAAAAAAAA....',
];
const BEAR_HEADS = {
  up: ['.hh..hh...', '.hKjjhK...', '.jjhhhh...', 'jjhhhehh..', 'jhhhhCJJn.', 'hhhhhJJJnn', 'AhhhhJKkk.', 'AAhhhAkk..', '.DAAAA....'],
  down: ['..hh..hh.', '.jhKhjhK.', 'jjhhhhhh.', 'Ahhhhehh.', 'AhhhhhCJJ', 'AhhhhJJJn', '.AAhhKJJn', '..DAAAkk.'],
  roar: ['.hh..hh...', '.hKjjhK...', '.jjhhhh...', 'jjhhhehJnn', 'jhhhhCJJJn', 'hhhhhWxxW.', 'hhhhhxxx..', 'AhhhhJWJ..', 'AAhhAKKK..', '.DAAA.....'],
};
// near legs over one step: [knee dx, foot dx, lift]
const BEAR_STEP = [[2, 3, 0], [1, 2, 0], [0, 0, 0], [-1, -1, 0], [-1, -3, 0], [-1, -3, 1], [0, 0, 2], [2, 2, 1]];

/** Thick limb through its joints, lit on the upper left edge, with a broad clawed paw at the end. */
function bearLimb(g, far, joints, { size = 4, paw = 'flat' } = {}) {
  const px = jointPixels(joints), mask = new Set();
  px.forEach(([x, y], i) => {
    const s = i < px.length * 0.45 ? size : size - 1;
    for (let a = 0; a < s; a++) for (let b = 0; b < s; b++) if (y - b <= joints[joints.length - 1][1] || paw !== 'flat') mask.add((y - b) * 100 + x - 1 + a);
  });
  const main = far ? 'D' : 'h', hi = far ? 'B' : 'j', low = far ? 'n' : 'A';
  for (const k of mask) {
    const x = k % 100, y = (k - x) / 100;
    put(g, x, y, !mask.has(k + 1) || !mask.has(k + 2) ? low : !mask.has(k - 1) ? hi : main);
  }
  const [fx, fy] = joints[joints.length - 1], claw = far ? 'G' : 'q';
  if (paw === 'flat') {
    for (let x = -1; x <= 2; x++) put(g, fx + x, fy, x < 2 ? low : main);
    put(g, fx + 3, fy, claw);
  } else for (const d of [0, -1, -2]) put(g, fx + (d === -1 ? 3 : 2), fy + d, claw);
}

function tilt(pitch, arch = 0) {
  return (x) => { const u = (x - 13) / 13; return Math.round(pitch * u - arch * (1 - u * u)); };
}

const BEAR_RUN = [ // y, pitch, arch, head x, head y; knee and foot of the near hind, far hind, near fore, far fore leg
  [3, 0, 1, 24, 3, [11, 15, 12, 18], [15, 15, 17, 18], [23, 15, 21, 18], [28, 14, 27, 18]],
  [3, -1, 1, 24, 2, [10, 16, 12, 20], [15, 16, 17, 20], [26, 14, 26, 18], [30, 13, 31, 16]],
  [2, -1, 0, 25, 1, [7, 16, 7, 20], [11, 16, 12, 20], [27, 13, 28, 17], [30, 12, 32, 15]],
  [2, 0, 0, 25, 2, [5, 15, 3, 18], [9, 15, 9, 19], [27, 14, 28, 18], [30, 13, 32, 16]],
  [2, 1, 0, 25, 4, [4, 13, 2, 16], [8, 14, 7, 18], [26, 16, 26, 20], [30, 15, 31, 19]],
  [2, 1, 0, 25, 5, [5, 13, 4, 17], [9, 14, 10, 18], [25, 16, 24, 20], [29, 16, 29, 20]],
  [3, 1, 0, 24, 5, [7, 15, 8, 18], [12, 15, 13, 18], [23, 16, 21, 20], [27, 17, 27, 20]],
  [3, 0, 1, 24, 4, [10, 15, 10, 18], [14, 15, 15, 18], [22, 16, 20, 20], [27, 16, 26, 20]],
];

function buildBear(clip, f) {
  if (clip === 'death' || clip === 'dead') return buildFaunaDeath('bear', clip, f, { blankGrid, stamp, put, bearLimb, tilt, BEAR_BODY, outlined });
  if (clip === 'run') {
    const g = blankGrid(36, 21), [y, pitch, arch, hx, hy, h, h2, r, r2] = BEAR_RUN[f];
    bearLimb(g, true, [[11, y + 10], [h2[0], h2[1]], [h2[2], h2[3]]]);
    bearLimb(g, true, [[25, y + 10], [r2[0], r2[1]], [r2[2], r2[3]]]);
    stamp(g, BEAR_BODY, 1, y, tilt(pitch, arch));
    bearLimb(g, false, [[7, y + 9], [h[0], h[1]], [h[2], h[3]]]);
    bearLimb(g, false, [[22, y + 9], [r[0], r[1]], [r[2], r[3]]]);
    stamp(g, BEAR_HEADS.up, hx, hy);
    return outlined(g);
  }
  if (clip === 'attack') {
    const g = blankGrid(36, 28);
    if (f === 0) { // rocks back and growls
      bearLimb(g, true, [[12, 20], [11, 23], [12, 27]]); bearLimb(g, true, [[26, 19], [27, 23], [27, 27]]);
      stamp(g, BEAR_BODY, 2, 9, tilt(-1));
      bearLimb(g, false, [[6, 20], [5, 23], [6, 27]]); bearLimb(g, false, [[21, 19], [21, 23], [21, 27]]);
      stamp(g, BEAR_HEADS.roar, 24, 9);
    } else if (f === 1) { // comes up on the hind legs
      bearLimb(g, true, [[13, 21], [15, 24], [15, 27]]);
      bearLimb(g, true, [[25, 12], [29, 14], [30, 18]], { paw: 'open' });
      stamp(g, BEAR_BODY.map((r) => r.slice(0, 8) + r.slice(11)), 5, 10, (x) => 2 - Math.round(x * 0.4));
      bearLimb(g, false, [[9, 21], [8, 24], [9, 27]]);
      bearLimb(g, false, [[22, 13], [25, 16], [27, 20]], { paw: 'open' });
      stamp(g, BEAR_HEADS.roar, 24, 1);
    } else if (f === 2 || f === 3) { // full height: roars, then lifts the near paw high for the blow
      const up = f === 3;
      bearLimb(g, true, [[19, 22], [20, 24], [20, 27]]);
      bearLimb(g, true, up ? [[23, 14], [27, 17], [29, 20]] : [[23, 12], [28, 13], [30, 16]], { paw: 'open' });
      stamp(g, BEAR_UPRIGHT, 8, 7);
      bearLimb(g, false, [[12, 22], [11, 24], [12, 27]], { size: 5 });
      bearLimb(g, false, up ? [[19, 13], [27, 12], [31, 5]] : [[19, 13], [23, 17], [26, 20]], { paw: 'open' });
      stamp(g, BEAR_HEADS.roar, up ? 16 : 17, 0);
    } else if (f === 4) { // the blow lands
      bearLimb(g, true, [[14, 21], [14, 24], [15, 27]]);
      bearLimb(g, true, [[25, 17], [27, 21], [27, 25]]);
      stamp(g, BEAR_BODY, 2, 9, (x) => 1 - Math.round(x * 0.16));
      bearLimb(g, false, [[8, 21], [7, 24], [8, 27]]);
      stamp(g, BEAR_HEADS.roar, 23, 6);
      bearLimb(g, false, [[21, 15], [27, 18], [31, 22]], { paw: 'open', size: 5 });
    } else { // drops on all fours over the prey
      bearLimb(g, true, [[12, 20], [12, 23], [13, 27]]); bearLimb(g, true, [[26, 20], [29, 23], [31, 27]]);
      stamp(g, BEAR_BODY, 2, 9, tilt(2));
      bearLimb(g, false, [[7, 19], [6, 23], [7, 27]]); bearLimb(g, false, [[22, 20], [24, 23], [25, 27]]);
      stamp(g, BEAR_HEADS.roar, 25, 13);
    }
    return outlined(g);
  }
  const g = blankGrid(32, 20);
  const walk = clip === 'walk', dy = walk ? [0, 0, 1, 0, 0, 0, 1, 0][f] : 0;
  const leg = (far, hx, p) => {
    const [k, x, up] = walk ? BEAR_STEP[p % 8] : [0, 0, 0];
    bearLimb(g, far, [[hx, 12 + dy], [hx + k, 15 + dy], [hx + x, 19 - up]]);
  };
  leg(true, 9, f + 4); leg(true, 24, f + 2);
  stamp(g, BEAR_BODY, 0, 1 + dy, clip === 'idle' && (f === 1 || f === 2) ? tilt(0, 1) : null); // the flank rises with a breath
  leg(false, 3, f); leg(false, 18, f + 6);
  if (clip === 'graze') stamp(g, BEAR_HEADS.down, [22, 22, 23, 22][f], [9, 10, 11, 8][f]);
  else stamp(g, BEAR_HEADS.up, 22, walk ? [4, 5, 6, 5, 4, 5, 6, 5][f] : [4, 4, 5, 5][f]);
  if (clip === 'idle' && f === 3) { put(g, 28, 7, 'A'); put(g, 24, 5, 'j'); } // blinks
  return outlined(g);
}
/* ============================================================================
 * BIRD (11x8, no outline, drawn centred): small gull with a dark hood; fly2 is also the glide.
 * ========================================================================== */
const BIRD_FLY = [
  ['.W.......W.', '.WW.....WW.', '..WWt.tWW..', '...WWtWW...', '...tqqqGG..', '.ttqWWWQQi.', '...........', '...........'],
  ['...........', 'WW.......WW', 'tWWW...WWWt', '..tWWqWWt..', '...tqqqGG..', '.ttqWWWQQi.', '...........', '...........'],
  ['...........', '...........', '.WWW...WWW.', 'WWWWWqWWWWW', 'tt.tqqqGGtt', '.ttqWWWQQi.', '...........', '...........'],
  ['...........', '...........', '...........', '...tqqqGG..', '.ttWWWWQQi.', '.WWWq.qWWW.', 'WW.......WW', '...........'],
  ['...........', '...........', '...........', '...tqqqGG..', '.ttWWWWQQi.', '..WWq.qWW..', '..WWt.tWW..', '..WW...WW..'],
  ['...........', '..WW...WW..', '.WWWWqWWWW.', 'WWttqqqGGWW', 't.tqWWWQQi.', '...........', '...........', '...........'],
];
const BUILDERS = {
  fox: buildFox, bear: buildBear, rabbit: buildRabbit, heron: buildHeron, duck: buildDuck,
  bird: (clip, f) => (clip === 'death' || clip === 'dead' ? buildFaunaDeath('bird', clip, f) : BIRD_FLY[f].slice()),
};
export const FAUNA_KINDS = Object.freeze(Object.keys(BUILDERS));

/**
 * Rows of one frame: equal-length strings facing RIGHT, '.' is clear. `pose` is `<clip><frame>`; `idle` and `graze`
 * alone mean frame 0. Null for an unknown kind or pose.
 */
export function faunaRows(kind, pose) {
  if (typeof pose !== 'string' || !Object.hasOwn(BUILDERS, kind)) return null;
  const [, clip, digits] = /^([a-z]+)(\d*)$/.exec(pose) || [];
  if (!clip) return null;
  if (clip === 'dead') return digits === '' && DEAD_KINDS.includes(kind) ? BUILDERS[kind]('dead', 0) : null;
  const clips = WILDLIFE_CLIPS[kind];
  if (!Object.hasOwn(clips, clip) || (digits === '' && clip !== 'idle' && clip !== 'graze')) return null;
  const f = Number(digits);
  return f < clips[clip] && String(f) === (digits || '0') ? BUILDERS[kind](clip, f) : null;
}
