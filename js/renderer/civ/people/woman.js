// Hand-placed art of the woman villager, all five views, and her dress.
// Same tribe as the man: headband and sash in team colour, pale hide over the
// left shoulder, shell pendant, leather boots. Her skirt is built row by row,
// because it has to follow both knees.
import { art, SMALL_FIST } from './art.js';
import { defineCharacter } from './character.js';
import { VILLAGER_WORK } from './villager.js';

// ---------------------------------------------------------------- Heads

// Parted hair, soft jaw, two clear eyes; locks beside the face, the rest tied back.
const WOMAN_HEADS = {
  S: art(`
    ..mmmhhh..
    .mrmhhmhh.
    mrmhhhmhhh
    uuTTTTTTtt
    mhllllllhh
    mlhhllhhsh
    mlewllewsh
    mjllslljsh
    hhllJJlshh
    hmhlllshhh
    mh..sb..hh
    mh......hh
    .h......h.`),
  SW: art(`
    ..mmmhhh..
    .mrmhhhhh.
    mmmhhhhhhh
    uuTTTTTTtt
    .hllllshhh
    .hhlhhshhh
    .ewlewlshh
    .lllllljhh
    .slJJlsmhh
    ..lllsshh.
    ...lsb.h..`),
  W: art(`
    ..mmmhhh..
    .mrmhhhhh.
    mmmhhhhhhh
    uTTTTTTTtt
    .lllshhhhh
    .hhlshmhhh
    .lewlhlshh
    .wlljsbhhh
    ..lJlshhh.
    ..llsbhh..
    ....lsb...`),
  NW: art(`
    ..mmmhhh..
    .mrmhhhhh.
    mrmhhhhhhh
    uTTTTTTTtt
    mhhmhTthhh
    hlshmhhThh
    hbshhmhhhh
    .hhmhhhhhh
    .hhhmhhhh.
    ..hhhhhh..
    ...bsbr...`),
  N: art(`
    ..mmmhhh..
    .mrmhhmhh.
    mrmhhhmhhh
    TTTTuTTTtt
    mhhhTthhhh
    mhmTtTthhh
    mhmhhhmhhh
    hhhmhhhhhh
    .hhhmmhhh.
    ..hhhhhh..
    ...bhhr...`),
};

// The tied hair, placed from the top left of the head. It swings behind her.
const WOMAN_TAIL = {
  SW: { at: [9, 5], rows: art(`
    hh.....
    kkk....
    .mhh...
    ..mhh..
    ...mhh.
    ....mhh
    ....hmh
    ....hhh
    .....mh
    .....hh
    .....h.`) },
  W: { at: [9, 6], rows: art(`
    hh.....
    kkk....
    .mhh...
    ..mhh..
    ...mhh.
    ....mhh
    ....hmh
    ....hhh
    .....mh
    .....hh
    .....h.`) },
  NW: { at: [4, 8], rows: art(`
    hhhh
    kggk
    mhhh
    mmhh
    mhhh
    mhmh
    hmhh
    hhhh
    .hhh
    .mh.
    .hh.
    ..h.`) },
  N: { at: [3, 8], rows: art(`
    hhhh
    kggk
    mhhh
    mmhh
    mhhh
    mhmh
    hmhh
    hhhh
    .hhh
    .mh.
    .hh.
    ..h.`) },
};

// ---------------------------------------------------------------- Dress

// Bodice: right shoulder bare, hide over the left one, narrow waist.
const WOMAN_BODICE = {
  S: art(`
    ....ssbbkHH..
    ..llssbbkHHG.
    .lllswwskHwHG
    .llllsskHwwHG
    .sllsskHwwHGg
    .bskkkHwwwHGg
    ..kHwwwGHwGg.
    ..HwwwwHHGGg.
    ...HwwHHGGg..
    ...HwwHHGGg..
    ..HHwHHHGGgg.`),
  SW: art(`
    ...ssbbkHH..
    .llssbbkHHG.
    lllwwsskHwHG
    llllsskHwwHG
    sllsskHwwHGg
    bskkkHwwwHGg
    .kHwwwGHwGg.
    .HwwwwHHGGg.
    ..HwwHHGGg..
    ..HwwHHGGg..
    .HHwHHHGGgg.`),
  W: art(`
    ..ssbbkH..
    .lssbbkHG.
    llwwskHwHG
    lllsskHwHG
    sllskHwwHG
    bkkkHwwHGg
    kHwwwwHHGg
    HwwwwHHGg.
    .HwwHHGg..
    .HwwHHGg..
    HHwHHHGGg.`),
  NW: art(`
    ..HHkssb....
    .HwwHkssbb..
    .HwwwHkssbb.
    GHwwwHHkssb.
    GHwwwwHHkkb.
    GHHwwwwHHHk.
    .GHHwwwHGGg.
    .GGHHwwHGGg.
    ..GHHwHGGg..
    ..GHHwHGGg..
    .GGHHHHGGgg.`),
  N: art(`
    ..HHkssbb....
    .HwwHkssbbb..
    .HwwwHkssbbb.
    GHwwwHHkssbb.
    GHwwwwHHkksb.
    GHHwwwwHHHkk.
    .GHHwwwHHGGg.
    .GGHHwwHHGGg.
    ..GHHwHHGGg..
    ..GHHwHHGGg..
    .GGHHHHHGGgg.`),
};

// Sash: knotted over her left hip in front, in the middle behind.
const WOMAN_SASH = {
  S: art(`
    .TTTuuTTTt.
    .tTTTTTTtt.
    .......Tt..
    .......TTt.
    ........Tt.`),
  SW: art(`
    .TTuuTTTTt.
    .tTTTTTTtt.
    ......Tt...
    ......TTt..
    .......Tt..`),
  W: art(`
    .TuuTTTTt..
    .tTTTTTtt..
    .....Tt....
    .....TTt...
    ......Tt...`),
  NW: art(`
    .TTTTTTTtt.
    .tTTTuTttt.
    ....tTTt...
    ....Tt.T...`),
  N: art(`
    .TTTTTTTtt.
    .tTTuTTttt.
    ...tTTt....
    ...T..Tt...`),
};

// One row of hide, lit from the left, with folds that open towards the hem.
// depth: 0 at the waist, 1 at the hem.
function hideRow(width, depth) {
  const row = [];
  for (let i = 0; i < width; i++) {
    const f = (i + 0.5) / width;
    let colour = f < 0.1 ? 'H' : f < 0.4 ? 'w' : f < 0.6 ? 'H' : f < 0.84 ? 'G' : 'g';
    if (depth > 0.35 && Math.abs(i - Math.round(width * 0.42)) < 0.5) colour = 'G';
    if (depth > 0.5 && Math.abs(i - Math.round(width * 0.72)) < 0.5) colour = 'g';
    row.push(colour);
  }
  return row.join('');
}

// Skirt from the waist to just below the knees, as [x, y, row] lines.
// It spans both knees, so a stride or a crouch stretches it.
function skirtLines(waist, knees, flare = 0, length = 0) {
  const top = Math.round(waist[1]) + 1;
  const low = knees.reduce((sum, knee) => sum + knee[1], 0) / knees.length;
  const reach = knees.map((knee) => knee[0]);
  const left = Math.max(waist[0] - 11 - flare, Math.min(waist[0] - 5.5, Math.min(...reach) - 2.2) - flare);
  const right = Math.min(waist[0] + 11 + flare, Math.max(waist[0] + 5.5, Math.max(...reach) + 2.2) + flare);
  // A wide step pulls the hem up, so the calves stay in sight.
  const pulled = Math.max(0, Math.min(3, (right - left - 12) * 0.4));
  const base = Math.round(low + 1 - pulled);
  const hem = length === 0 ? Math.max(top + 6, Math.min(top + 12, base)) : Math.max(top + 5, Math.min(top + 14, base + length));
  const lines = [];
  for (let y = top; y <= hem; y++) {
    const t = (y - top) / (hem - top);
    // Out over the hips first, then down to the hem.
    const hips = Math.min(1, t / 0.3);
    const flare = Math.max(0, (t - 0.3) / 0.7);
    const a = waist[0] - 4.4 - 1.5 * hips + (left - waist[0] + 5.9) * flare;
    const b = waist[0] + 4.4 + 1.5 * hips + (right - waist[0] - 5.9) * flare;
    const x = Math.round(a);
    const width = Math.max(6, Math.round(b) - x + 1);
    const row = y === hem ? 'g'.repeat(width - 1) + 'k' : hideRow(width, t);
    lines.push([x, y, row]);
  }
  // Uneven lower edge of a cut hide.
  const [x, y, last] = lines[lines.length - 1];
  lines.push([x, y + 1, [...last].map((_, i) => (i % 5 === 1 || i % 5 === 2 ? 'k' : '.')).join('')]);
  return lines;
}

// ---------------------------------------------------------------- Hands

const WOMAN_FIST = art(`
  .ls.
  llsb
  lrsb
  .bb.`);

// ---------------------------------------------------------------- Drawing

// Her dress covers both hips and falls to the knees; the sash goes over it.
function drawSkirt({ canvas, pose, dir, character }) {
  const { paint, cellsOf } = canvas;
  const flare = character.skirtFlare ?? 0;
  const length = character.skirtLength ?? 0;
  const map = character.skirtMap;
  const paintRow = (row) => (map ? [...row].map((c) => map[c] ?? c).join('') : row);
  const cells = skirtLines(pose.waist, pose.legs.map((leg) => leg.knee), flare, length).flatMap(([x, y, row]) => cellsOf(x, y, [paintRow(row)]));
  paint('kilt', cells, { over: ['leg'], contour: 'o' });
  paint('kilt', cellsOf(pose.waist[0] - 5, pose.waist[1] - 1, WOMAN_SASH[dir]));
}

// Tied hair, trailing behind the movement.
function drawTail({ canvas, pose, dir, headLeft, headTop }) {
  const tail = WOMAN_TAIL[dir];
  if (!tail) return;
  const { view, lean, hip, swing } = pose;
  const trail = -view.forward[0] * (lean - hip) * 0.3 + (dir === 'N' || dir === 'NW' ? swing * 1.4 : -Math.abs(swing) * 0.6);
  const cells = canvas.cellsOf(headLeft + tail.at[0], headTop + tail.at[1], tail.rows, (row) => Math.round((trail * row) / tail.rows.length));
  canvas.paint('head', cells);
}

// Lying, the dress stays over her thighs, and the long hair spreads beside the neck.
function coverThigh({ canvas }, { root, joint }, far) {
  const knee = [root[0] + (joint[0] - root[0]) * 0.86, root[1] + (joint[1] - root[1]) * 0.86];
  canvas.paint('kilt', canvas.bone(root, knee, 3.7, 3.1, far ? 'HGg' : 'wHG'), { over: ['leg'] });
}
function layHair({ canvas, pose: { chest, up } }) {
  const root = [chest[0] + up[0] * 6, chest[1] + up[1] * 6 + 3];
  const end = [chest[0] + up[0] * 2, Math.min(chest[1] + 6.5, 35)];
  canvas.paint('head', canvas.bone(root, end, 2.2, 1.1, 'mhh'), { over: ['torso', 'arm'] });
}
function laySkirt({ canvas, pose: { hip, across }, back, dir, character }) {
  const map = character.skirtMap;
  const paintRow = (row) => (map ? [...row].map((c) => map[c] ?? c).join('') : row);
  const skirt = Array.from({ length: 8 }, (_, row) => paintRow(hideRow(row < 2 ? 11 : 13, row / 8)).padStart(row < 2 ? 12 : 13, '.'));
  canvas.paint('kilt', canvas.turned(skirt, [6, 0], hip, across, back), { over: ['arm', 'leg', 'weapon'] });
  canvas.paint('kilt', canvas.turned(WOMAN_SASH[dir], [5, 0.5], hip, across, back));
}

// She works like the man, with a narrower stance.
defineCharacter({
  kind: 'villager_f',
  build: {
    half: 5.2, shoulders: 27.4, stance: 0.78, idleFeet: 5.7, walkWider: { S: -1, SW: -1, NW: 0, N: -1 }, lyingHalf: 5,
    thigh: [2.3, 1.6], shin: [1.6, 1.25], upper: [1.95, 1.45], fore: [1.55, 1.2],
  },
  heads: WOMAN_HEADS,
  torso: WOMAN_BODICE,
  torsoLeft: { S: -6, SW: -6, W: -5, NW: -6, N: -6 },
  lyingTorsoAnchor: (rows) => [rows[0].length / 2 - 0.5, rows.length - 0.5],
  arms: { left: { fore: { from: 0.46, to: 0.78, tones: 'gkk' } } },
  fists: { hold: WOMAN_FIST, free: SMALL_FIST },
  draw: { kilt: drawSkirt, afterKilt: drawTail },
  lay: { kilt: laySkirt, afterLeg: coverThigh, beforeHead: layHair },
  weapon: 'axe',
  rest: { rh: [7, 8, 22.5], aim: [0.15, 0.2, 1], lh: [1.5, -7.2, 15.6], walkLeft: [-6.8, 15.6] },
  clips: {
    idle: { cycle: 'idle' },
    walk: { cycle: 'walk' },
    haul: { cycle: 'haul' },
    ...VILLAGER_WORK,
  },
});
