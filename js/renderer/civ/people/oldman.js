// The old man: bent back, thin limbs, bald crown in a ring of white hair, a beard
// down to his belt. A long hide cloak over a pale tunic; he leans on a knotted stick.
// Team colour: the shawl over his shoulders and the painted hem of the cloak.
import { art, recolour } from './art.js';
import { WALK_SWING } from './sideview.js';
import { stepsOf } from './rig.js';
import { defineCharacter } from './character.js';

// White hair in three cool tones, so it is not taken for hide.
const PALETTE = { W: '#fbf6ea', X: '#e6dccb', Z: '#9a8b7e' };

// ---------------------------------------------------------------- Heads

const HEADS = {
  S: art(`
    ...llsss...
    ..lwwlssb..
    .llwllsssb.
    .lllllsssb.
    WXlsslssbXZ
    WXWWllWWsXZ
    WXewllewsXZ
    XXllwlssbXZ
    .XlswwssbZ.
    .WWWssXXXZ.
    ..WXJJXXZ..`),
  SW: art(`
    ...llsss...
    ..lwwlssb..
    .lwwllsssb.
    .lllllsssb.
    .lslssssXXZ
    .WWlWWsXWXZ
    .ewlewsXWXZ
    .lwlssbXWXZ
    .wwssssXXZ.
    .WWsXXXXXZ.
    .WJJXXXXZ..`),
  W: art(`
    ....llsss..
    ..lwwlsssb.
    .lwwllsssb.
    .lllllsssb.
    .lslsssXXZ.
    .WWssXWXXZ.
    .ewlsXWWXXZ
    wlllssXWXXZ
    llsssbXXXZ.
    .WWWXXXXXZ.
    .JJWXXXXZ..`),
  NW: art(`
    ...llsss...
    ..lwlsssb..
    .lwllsssbb.
    .llllssssb.
    XlllssssbbX
    WXXsssbbXXZ
    lsWWXXXWXXZ
    sbWWWWXXXZZ
    .XWWWXXXZZ.
    .WWXWXXXZZ.
    .WXWXXXXZZ.`),
  N: art(`
    ...llsss...
    ..lwlsssb..
    .llwlsssbb.
    .llllssssb.
    XllllsssbbX
    WWXsssbbXXZ
    WWWWXXXWXXZ
    WWWWWXXXXZZ
    XWWXWXXXZZ.
    WWXWWXXXZZ.
    .WXWWXXXZZ.`),
};

// The beard lies on his chest and falls to the belt.
const BEARD = {
  S: art(`
    .WWWssXXX.
    WWWJJXXXZZ
    WWWWWWXXXZ
    .WWWWXXXZ.
    .WWXWWXXZ.
    ..WXWWXZ..
    ..WWXWXZ..
    ...WXXZ...
    ...WWXZ...
    ....XZ....`),
  SW: art(`
    .WWsXXXX..
    .WJJWXXXZ.
    .WWWWWXXZ.
    .WWWWWXXZ.
    .WWXWWXZ..
    .WWXWXXZ..
    ..WXWXZ...
    ..WWXXZ...
    ...WXZ....
    ...XZ.....`),
  W: art(`
    .WWWXXX...
    .JJWWXXZ..
    .WWWWWXXZ.
    .WWWWWXXZ.
    .WWXWWXZ..
    .WWXWXXZ..
    ..WXWXZ...
    ..WWXXZ...
    ...WXZ....
    ...XZ.....`),
};

// ---------------------------------------------------------------- Shawl, tunic, cloak

const TORSO = {
  S: art(`
    ....uTTTt....
    ..uuTTTTTtt..
    .uuTTTTTTTtt.
    .uTTTTTTTTtt.
    .TTTTTTTTttt.
    .rtTTTTTtttm.
    .rrttttttmmh.
    .rrmHHGGhmmh.
    .rrmHHGGhmmh.
    .rrmHHGGhmmh.`),
  SW: art(`
    ....uTTTt....
    ..uuTTTTTtt..
    .uuTTTTTTTtt.
    .uTTTTTTTTttt
    .TTTTTTTTTttt
    .rtTTTTTTttmh
    .rHHttttttmmh
    .rHHGhrmmmmhh
    .rHHGhrmmmmh.
    .rHHGhrmmmmh.`),
  W: art(`
    ...uTTTt....
    ..uTTTTTtt..
    .uTTTTTTTtt.
    .TTTTTTTTttt
    .TTTTTTTTttt
    .tTTTTTTttth
    .HtTTTTttmhh
    .HGrttttmmhh
    .HGrrmmmmhh.
    .HGrrmmmmh..`),
  NW: art(`
    ....TTTTt....
    ..uuTTTTTtt..
    .uuTTTTTTTtt.
    .uTTTTTTTTtt.
    .uTTTTTTTTtt.
    .rtTTTTTTttm.
    .rrttTTttmmh.
    .rrrmttmmmmh.
    .rrrrmmmmmh..
    .rrrmmmmmmh..`),
  N: art(`
    ....TTTTt....
    ..uuTTTTTtt..
    .uuTTTTTTTtt.
    .uTTTTTTTTtt.
    .uTTTTTTTTtt.
    .rtTTTTTTttm.
    .rrttTTttmmh.
    .rrrmttmmmmh.
    .rrrrmmmmmmh.
    .rrrmmmmmmmh.`),
};

// Seen from behind, his neck is hidden: long hair falls over a rolled fur collar.
const COLLAR = {
  NW: art(`
    ...GGGggkk...
    .GGGGggggkkk.
    .uGggggkkkkt.
    .uTTTTTTTTtt.`),
  N: art(`
    ...GGGggkk...
    .GGGGggggkkk.
    .uGggggkkkkt.
    .uTTTTTTTTtt.`),
};
const LONG_HAIR = {
  NW: art(`
    .WWWXWXXZZ.
    .WXWWXXWXZ.
    .WWXWXXWXZ.
    .WWX.WXXZ..
    ..WX.WX.XZ.
    ..W...X..Z.`),
  N: art(`
    WWWXWWXXXZZ
    .WXWWXXWXZ.
    .WWXWWXXXZ.
    .WWX.WXX.Z.
    ..WX.WXX.Z.
    ..W...X....`),
};

// Where the cloak is open and shows the tunic, as parts of its width.
const OPENING = { S: [0.33, 0.67], SW: [0.12, 0.42], W: [0, 0.2] };
const CLOAK_ROWS = 13;

// One row of the cloak. depth: 0 at the belt, 1 at the hem. fold: how far folds have moved.
function cloakRow(width, depth, dir, row, map) {
  const [from, to] = OPENING[dir] ?? [2, 2];
  const hem = CLOAK_ROWS - row; // 1 for the last row
  const rowCells = Array.from({ length: width }, (_, i) => {
    const f = (i + 0.5) / width;
    if (f >= from && f <= to) {
      // The tunic is shorter than the cloak; below it the shins show.
      if (hem <= 3) return '.';
      if (hem === 4) return 'g';
      const g = (f - from) / (to - from);
      return g < 0.45 ? 'H' : g < 0.8 ? 'G' : 'g';
    }
    if (hem <= 3 && hem > 1) return f < 0.2 ? 'u' : f < 0.76 ? 'T' : 't';
    if (hem === 1) return f < 0.6 ? 't' : 'h';
    // Edges of the opening, and two folds that begin below the belt.
    if (Math.abs(f - to - 0.5 / width) < 0.6 / width && to < 1) return 'h';
    const fold = (at) => depth > 0.2 && Math.abs(i - Math.round(width * at)) < 0.5;
    if (!OPENING[dir] && (fold(0.36) || fold(0.66))) return 'h';
    if (OPENING[dir] && dir !== 'S' && (fold(0.72) || (depth > 0.4 && fold(0.46)))) return 'h';
    return f < 0.28 ? 'r' : f < 0.8 ? 'm' : 'h';
  });
  return map ? rowCells.map((c) => map[c] ?? c).join('') : rowCells.join('');
}

function cloakLines({ waist, legs, view, lean, hip, swing }, dir, map) {
  const top = Math.round(waist[1]);
  const reach = legs.flatMap(({ knee, ankle }) => [knee[0], (knee[0] + ankle[0]) / 2]);
  const left = Math.max(waist[0] - 11, Math.min(waist[0] - 7.4, Math.min(...reach) - 2.4));
  const right = Math.min(waist[0] + 11, Math.max(waist[0] + 7.4, Math.max(...reach) + 2.4));
  // The heavy hem lags behind his steps and hangs back when he bends forward.
  const lag = -view.forward[0] * (lean - hip) * 0.12 + (dir === 'S' || dir === 'N' ? swing : 0);
  return Array.from({ length: CLOAK_ROWS }, (_, row) => {
    const t = row / (CLOAK_ROWS - 1);
    const a = waist[0] - 5.6 + (left - waist[0] + 5.6) * t + lag * t;
    const b = waist[0] + 5.4 + (right - waist[0] - 5.4) * t + lag * t;
    const x = Math.round(a);
    return [x, top + row, cloakRow(Math.max(9, Math.round(b) - x + 1), t, dir, row, map)];
  }).filter(([, y]) => y < 40);
}
function drawCloak({ canvas, pose, dir, character }) {
  const cells = cloakLines(pose, dir, character.cloakMap).flatMap(([x, y, row]) => canvas.cellsOf(x, y, [row]));
  canvas.paint('kilt', cells, { over: ['leg'], contour: 'o' });
}

// Lying, the cloak covers him down to the shins.
function layCloak({ canvas, pose: { hip, across }, back, dir, character }) {
  const rows = Array.from({ length: CLOAK_ROWS }, (_, row) => {
    const width = row < 3 ? 11 : 13;
    return cloakRow(width, row / CLOAK_ROWS, dir === 'W' ? 'SW' : dir, row, character?.cloakMap).padStart(row < 3 ? 12 : 13, '.');
  });
  canvas.paint('kilt', canvas.turned(rows, [6, 0], hip, across, back), { over: ['arm', 'leg', 'weapon'] });
}
function coverThigh({ canvas, character }, { root, joint }, far) {
  const knee = [root[0] + (joint[0] - root[0]) * 0.9, root[1] + (joint[1] - root[1]) * 0.9];
  const map = character?.cloakMap;
  const tone = map ? [...(far ? 'mhh' : 'rmh')].map((c) => map[c] ?? c).join('') : (far ? 'mhh' : 'rmh');
  canvas.paint('kilt', canvas.bone(root, knee, 3.4, 2.8, tone), { over: ['leg'] });
}

// ---------------------------------------------------------------- Feet and hands

// Thin ankles, a strip of hide wound around the foot.
const NEAR_FEET = {
  flat: art(`
    ..lsb
    ..lsb
    ..HGg
    .HGGg
    kkkkkk`),
  heel: art(`
    ..lsb
    ..lsb
    G.HGg
    kHGGg
    .kkkkk`),
  toe: art(`
    ...lsb
    ...lsb
    ..HGg.
    .HGGg.
    kkkk..`),
  hang: art(`
    ..lsb
    ..lsb
    ..HGg
    ..HGg
    ..HG.
    ..k..`),
};
const FAR_FEET = recolour(NEAR_FEET, { l: 's', s: 'b', b: 'r', H: 'G', G: 'g', g: 'k' });
const FEET = {
  side: Object.fromEntries(Object.keys(NEAR_FEET).map((boot) => [boot, { near: NEAR_FEET[boot], far: FAR_FEET[boot] }])),
  view: {
    S: {
      flat: art(`
        ..lsb
        ..lsb
        ..HGg
        .HGGg
        .kkkkk`),
      lift: art(`
        ..lsb
        ..lsb
        ..HGg
        ..HGg
        ..kk.`),
    },
    NW: {
      flat: art(`
        ..lsb
        ..lsb
        ..HGg
        .HGGg
        .kkkk`),
      lift: art(`
        ...lsb
        ...lsb
        ..HGg.
        ..HGg.
        ..kk..`),
    },
    N: {
      flat: art(`
        ..lsb
        ..lsb
        ..HGg
        ..HGg
        ..kkk`),
      lift: art(`
        ..lsb
        ..lsb
        ..HGg
        ..kkk
        ...k.`),
    },
  },
  lying: art(`
    .HH....
    .HGG...
    kHGGsss
    kGGgbbb
    .kgg...`),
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

// ---------------------------------------------------------------- Stick

// Thirty-two pixels of crooked branch with a burl at the top. along 0: his hand.
const BUTT = -20.4;
const TOP = 11.5;
function stick(across, along, lit) {
  if (along > 7 && along <= TOP) {
    const half = 2.7 * Math.sqrt(Math.max(0, 1 - ((along - 9) / 2.9) ** 2));
    if (Math.abs(across) > half) return null;
    return across * lit < -0.6 ? 'l' : across * lit < 1.2 ? 'b' : 'r';
  }
  // The stump of a twig.
  if (along > -8 && along < -5.4 && across * lit >= 0.95 && across * lit < 2.1) return 'r';
  if (across > -1.05 && across < 0.95 && along >= BUTT && along <= 7) return across < -0.2 ? 'b' : 'r';
  return null;
}

// ---------------------------------------------------------------- Clips

const UP = [0, 0, 1];
const PLANTED = [10, 10, 19.5];
const HOLDS_CLOAK = [5.5, -3.6, 16.6];

// The stick walks with his left foot: five frames on the ground, three through the air.
// far: where the hand is on its way back, in steps from the middle. up: how high the tip is.
const STICK = [[2, 0], [1, 0], [0, 0], [-1, 0], [-2, 0], [-1.4, 1.6], [0.2, 2.6], [1.6, 1.4]];
// Pixels per frame and their size in body space, so that the planted tip never slides.
const PACE = { S: 2.2, SW: 2 / 0.72, W: 3, NW: 2 / 0.72, N: 2.2 };
const walkFrame = (swing, i) => {
  const [far, up] = STICK[i];
  const hand = (dir) => [9 + far * PACE[dir], 10, 19.5 + up];
  const left = [4.5 - 1.2 * swing, -4.4, 16.4 - [1, 1, 0, 0][i % 4]];
  return { aside: 0.8 + 0.7 * swing, lh: left, rh: hand('W'), views: Object.fromEntries(Object.keys(PACE).map((dir) => [dir, { rh: hand(dir) }])) };
};

const NARROW = [[4, 5], [-4, -5]];
const BRACED = [[5, 5.5], [-5, -6]];
const BOTH = { lh: 'haft', slide: -6 };
// From the left front he draws it back over the shoulder nearer to the viewer.
const NEAR_SHOULDER = { straight: true, twist: 25, rh: [-5, -7, 21], aim: [-0.6, -0.3, 0.75] };

defineCharacter({
  kind: 'oldman',
  palette: PALETTE,
  size: { width: 96, height: 64 },
  bones: { thigh: 8, shin: 7.8, upper: 6.4, fore: 6.1 },
  build: {
    half: 5.6, shoulders: 26.8, belt: 19.4, hip: 16.8, idleHip: 17, spine: 9.6, idleFeet: 3.6, hips: 2.4, lyingHalf: 5,
    walkWider: { S: -1, SW: -1, NW: 0, N: -1 },
    thigh: [2, 1.45], shin: [1.45, 1.15], upper: [2, 1.4], fore: [1.45, 1.15],
  },
  steps: stepsOf(3, 2), // short steps
  heads: HEADS,
  headTop: 11,
  headNeck: [5, 10],
  headLeft: { S: -5, SW: -6, W: -7, NW: -5, N: -5 },
  torso: TORSO,
  torsoLeft: { S: -6, SW: -6, W: -5, NW: -6, N: -6 },
  boots: FEET,
  fists: { hold: HOLD, holdAt: [1.5, 1.5], free: FREE },
  // The shawl covers his shoulders and half of the upper arms.
  arms: { left: { upper: { from: -9, to: 0.5, tones: 'uTt' } }, right: { upper: { from: -9, to: 0.5, tones: 'uTt' } } },
  layers: [
    { on: 'chest', after: 'torso', rows: COLLAR, left: { NW: -6, N: -6 }, top: 2, over: ['torso'], contour: 't' },
    { on: 'head', after: 'head', rows: LONG_HAIR, left: { NW: 0, N: 0 }, top: 8, over: ['torso'], contour: 'h', name: 'head' },
    { on: 'head', after: 'head', rows: BEARD, left: { S: 0, SW: 0, W: 0 }, top: 9, over: ['torso'], contour: 'h', name: 'head' },
  ],
  draw: { kilt: drawCloak },
  lay: { kilt: layCloak, afterLeg: coverThigh },
  weapon: 'stick',
  tools: { stick: { shape: stick, head: 9, reach: 32 } },
  carry: { NW: [-6, 3.5, 0], N: [0, 1, 0] },
  rest: { rh: PLANTED, lh: HOLDS_CLOAK, aim: UP, sway: 0, lean: 4, hip: -1, head: 1 },
  dropped: { grip: [-12, 38.5] },
  walkBob: [1, 1, 0, 0],
  dying: [
    { drop: 1, lean: -1, hip: -2, twist: 15, head: -1, feet: NARROW, rh: [6, 10, 18], aim: [0.35, 0.3, 0.9], lh: [5, -1, 20] },
    { drop: 5, lean: 2, hip: -2, twist: 5, head: 2, feet: NARROW, rh: [8, 9, 14], aim: [0.5, 0.35, 0.8], lh: [6, -1, 15] },
    { drop: 7.6, lean: 4, hip: 0, head: 2, feet: [[-6, 4.5], [-7, -4.5]], kneel: true, rh: [6, 7, 7], lh: [6, -2, 12], dropped: true },
  ],
  clips: {
    // Hand and stick stay where they are while he breathes.
    idle: {
      cycle: 'idle',
      frames: [
        { rh: PLANTED, aside: 1.4 }, { rh: PLANTED, aside: 1.4 },
        { rh: PLANTED, aside: 1.4, lh: [5.5, -4.6, 15.8], head: 1.6 }, { rh: PLANTED, aside: 1.4 },
      ],
    },
    walk: { cycle: 'walk', frames: WALK_SWING.map(walkFrame) },
    // He needs both hands, and the blow nearly pulls him off his feet.
    attack: {
      tool: 'stick', effect: 'dust', smear: false, feet: BRACED, ms: [190, 230, 110, 100, 230, 220],
      views: { NW: { feet: [[-5, 5.5], [5, -5.5]] } },
      frames: [
        { ...BOTH, drop: 1, lean: 3, hip: -1, head: 1, rh: [9, 4, 19], aim: [0.45, 0.1, 0.9] }, // lifts it off the ground
        { ...BOTH, drop: 2, lean: 1, hip: -2, head: 1, twist: -30, rh: [0, 8, 22], aim: [-0.6, 0.35, 0.75], views: { SW: NEAR_SHOULDER, W: NEAR_SHOULDER } }, // drawn back
        { ...BOTH, drop: 0, lean: 1, hip: -1, head: 0, twist: -10, rh: [6, 5, 30], aim: [-0.25, 0.1, 0.95], views: { SW: { rh: [11, 4, 28] }, W: { rh: [12, 2, 28], lh: -5 } } }, // as high as he can
        { ...BOTH, drop: 1, lean: 5, hip: 0, head: 1, twist: 15, rh: [13, 3, 24], aim: [0.85, 0, 0.5] }, // strike
        { ...BOTH, drop: 3, lean: 7, hip: 1, head: 2, twist: 20, rh: [14, 2, 15], aim: [1, 0, -0.15] }, // overbalanced
        { ...BOTH, slide: -1, drop: 3, lean: 5, hip: -1, head: 3, rh: [10, 9, 17], aim: [0.12, 0, 1], views: { N: { rh: [9, 7, 17] }, NW: { straight: true, rh: [4, 13, 18], lh: [6, -4, 16] } } }, // props himself up again
      ],
    },
    hit: {
      tool: 'stick', recoil: true, feet: NARROW,
      frames: [
        { drop: 2, lean: -1, hip: -2, head: -1, twist: 15, rh: [7, 10, 19], aim: [0.3, 0.25, 0.95], lh: [4, -9, 20] },
        { drop: 4, lean: 3, hip: -2, head: 2, twist: 5, rh: [9, 11, 17], aim: [0.1, 0.1, 1], lh: [6, -2, 16] },
      ],
    },
  },
});
