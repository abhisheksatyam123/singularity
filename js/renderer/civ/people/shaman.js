// The shaman: lean and a little stooped, a stag skull with antlers on his head,
// long tied hair, a chin beard, and a hide robe down to his boots.
// Team colour: headband, the painted stole (a wide panel on his back) and the hem.
import { art } from './art.js';
import { STANCE } from './clips.js';
import { defineCharacter } from './character.js';

// ---------------------------------------------------------------- Heads

// Eight rows of antlers, three of skull, the band, then the face. The neck is column 9.
const HEADS = {
  S: art(`
    .w..w.........w..w.
    wH..wH.......wH..wH
    wH..wH.......wH..wH
    wwH.wH.......wH.wwH
    .wwwwH.......wwwwH.
    ..wwwH.......wwwH..
    ....wwH.....wwH....
    .....wwH...wwH.....
    .....wwwwwwHHG.....
    ....wSSwwwwSSHG....
    ....wwwwSwSHHGG....
    ....uTTTTTTTTtt....
    ...mhllllllllshh...
    ...mhlhhlllhhshh...
    ...mhlewlllewshh...
    ...mhllllwssshhh...
    ...mhslmmmmsbhhh...
    ...mh.slmhsb.hhh...
    ...mh..mmhh..hh....`),
  SW: art(`
    ...w..w......w..w..
    ...wH.wH.....wH.wH.
    ...wH.wH.....wH.wH.
    ...wwHwH....wH.wwH.
    ....wwwH....wwwwH..
    .....wwH....wwwH...
    ......wwH..wwH.....
    .......wwHwwH......
    .....wwwwwwHHG.....
    ....wSSwwSSwHGG....
    ...wwwSwSwwHHGG....
    ....uTTTTTTTTtt....
    .....llllllshhhh...
    .....hhllhhshhhh...
    .....ewllewshhhh...
    .....lwllllsmhhh...
    .....slmmmsbmhhh...
    ......lmmhsbhhhh...
    ......mmhhbhhhh....`),
  W: art(`
    .....w.......w.....
    ..w..wH......wH..w.
    ..wH.wH......wH.wH.
    ..wwwwH......wwwwH.
    ....wwH.....wwwH...
    .....wwH...wwH.....
    ......wwH.wwH......
    .......wwwwH.......
    .....wwwwwHHGG.....
    ...wwwwSSwwHHGG....
    ..wSwwwwwwHHGGG....
    ....uTTTTTTTTtt....
    .....llllshhhhh....
    .....hhlsshhhhh....
    .....ewlsbhhhhh....
    ....wllssbmhhhh....
    .....mmssbmhhhh....
    .....mmmsbhhhhh....
    .....mhh.bhhhh.....`),
  NW: art(`
    ..w..w......w..w...
    ..wH.wH.....wH.wH..
    ..wH.wH.....wH.wH..
    ..wwHwH.....wHwwH..
    ...wwwH.....wwwH...
    ....wwH....wwwH....
    .....wwH..wwH......
    ......wwwwwH.......
    .....wwwwwHHGG.....
    ....wwwwwwHHHGG....
    ....wwHwwwHHGGG....
    ....uTTTTTTTTtt....
    ....mhhmhhThhhh....
    ....shhmhTTThhh....
    ....smhhhTtThhh....
    ....bmhhmThthhh....
    .....mhhmhhhhhh....
    .....mmhhmhhhhh....
    ......mhhhmhhh.....`),
  N: art(`
    .w..w.........w..w.
    wH..wH.......wH..wH
    wH..wH.......wH..wH
    wwH.wH.......wH.wwH
    .wwwwH.......wwwwH.
    ..wwwH.......wwwH..
    ....wwH.....wwH....
    .....wwH...wwH.....
    .....wwwwwHHGG.....
    ....wwwwwwwHHGG....
    ....wwwwHwwHHGG....
    ....TTTTuTTTTtt....
    ....mhhhhTThhhh....
    ....mhmhTuTThhh....
    ....mhhhTTtthhh....
    ....mmhhhThhmhh....
    ....mhhmhhhhhhh....
    .....hhmhhmhhh.....
    .....mhhhhmhhh.....`),
};

// Long hair below the shoulders: locks in front, one thick braid behind.
const LOCKS = {
  S: art(`
    mh.........hh
    mh.........hh
    .h.........h.`),
  SW: art(`
    mhhh
    hmhh
    hhh.
    mhh.
    .hh.
    .h..`),
  W: art(`
    mhhh
    hmhh
    hhh.
    mhh.
    .hh.
    .h..`),
  NW: art(`
    mhh
    hmh
    mhh
    hhm
    mhh
    hmh
    wwG
    mhh
    .h.`),
  N: art(`
    mhh
    hmh
    mhh
    hhm
    mhh
    hmh
    wwG
    mhh
    .h.`),
};

// ---------------------------------------------------------------- Robe

// Fur collar, a necklace of teeth, and the stole: two painted strips in front,
// one wide panel behind.
const ROBE = {
  S: art(`
    ...HHsssbGG....
    ..HHGwsswGGGk..
    .HGHuTwwuTtGGk.
    .brbuTtruTtmmm.
    .brruTtwuTtrmm.
    .brruTtruTtrmm.
    ..bruTtwuTtrm..
    ..bruTtruTtrm..
    ..bruTtruTtrm..
    ..bruTtruTtrm..
    ..bruTtruTtrm..`),
  SW: art(`
    ...HHssbGG....
    ..HGwsswGGGk..
    .HGuTwwuTtGGk.
    .bruTtruTtmmm.
    .bruTtwuTtrmm.
    .bruTtruTtrmm.
    ..buTtwuTtrm..
    ..buTtruTtrm..
    ..buTtruTtrm..
    ..buTtruTtrm..
    ..buTtruTtrm..`),
  W: art(`
    ...HHbGG....
    ..HwsGGGk...
    .HwuTtGGGk..
    .rbuTtrrmm..
    .bruTtrrmm..
    .bruTtrrmm..
    ..buTtrrm...
    ..buTtrrm...
    ..buTtrrm...
    ..buTtrrm...
    ..buTtrrm...`),
  NW: art(`
    ....GGbHH....
    ..HHGGGHGGk..
    .HHGHGHGGGGk.
    .brGuTTTtGmm.
    .brruTTTtrmm.
    .brruTTTtrmm.
    ..bruTTTtrm..
    ..bruTTTtrm..
    ..bruTTTtrm..
    ..bruTTTtrm..
    ..bruTTTtrm..`),
  N: art(`
    .....GbbG......
    ..HHHGGHGGGGk..
    .HHGHHGHGGGGGk.
    .brGuTTTTTtGmm.
    .brruTTTTTtrmm.
    .brruTTTTTtrmm.
    ..bruTTTTTtrm..
    ..bruTTTTTtrm..
    ..bruTTTTTtrm..
    ..bruTTTTTtrm..
    ..bruTTTTTtrm..`),
};
// Where the stole goes on below the belt: columns from the spine.
const STOLE = {
  S: [[-3, 'uTt'], [1, 'uTt']],
  SW: [[-4, 'uTt'], [0, 'uTt']],
  W: [[-3, 'uTt']],
  NW: [[-2, 'uTTTt']],
  N: [[-3, 'uTTTTTt']],
};
const HEM = 36;

const mix = (a, b, t) => a + (b - a) * t;

// One row of brown hide, lit from the left, with two folds that open downwards.
function hideRow(width, t) {
  return Array.from({ length: width }, (_, i) => {
    const place = (i + 0.5) / width;
    const fold = t > 0.45 && (i === Math.round(width * 0.3) || i === Math.round(width * 0.68));
    if (fold) return 'm';
    return place < 0.26 ? 'b' : place < 0.72 ? 'r' : 'm';
  }).join('');
}

// Painted hem, and a fringe of bones below it.
const paintedRow = (width) => 'u' + 'T'.repeat(Math.max(1, Math.round(width * 0.68) - 1)) + 't'.repeat(width - Math.round(width * 0.68));
const fringeRow = (width) => Array.from({ length: width }, (_, i) => (i % 3 === 0 ? 'w' : i % 3 === 1 ? 'G' : 'k')).join('');

// The skirt of the robe hangs from the belt over both legs, so a step stretches it.
function drawSkirt({ canvas, pose, dir }) {
  const { paint, cellsOf } = canvas;
  const [middle, belt] = pose.waist;
  const top = Math.round(belt);
  const hem = Math.max(top + 9, HEM);
  // Where each leg passes the hem, and the knees that push the hide outwards.
  const passing = pose.legs.flatMap(({ knee, ankle }) => {
    const t = Math.max(0, Math.min(1, (hem - knee[1]) / Math.max(1, ankle[1] - knee[1])));
    return [knee[0], mix(knee[0], ankle[0], t)];
  });
  const left = Math.max(middle - 13, Math.min(middle - 6.5, Math.min(...passing) - 2.4));
  const right = Math.min(middle + 13, Math.max(middle + 6.5, Math.max(...passing) + 2.4));
  const cells = [];
  for (let y = top; y <= hem; y++) {
    const t = (y - top) / (hem - top);
    const x = Math.round(mix(middle - 5, left, t ** 0.8));
    const width = Math.max(8, Math.round(mix(middle + 5, right, t ** 0.8)) - x + 1);
    const row = y === hem ? fringeRow(width) : y >= hem - 2 ? paintedRow(width) : hideRow(width, t);
    cells.push(...cellsOf(x, y, [row]));
    // The stole ends above the hem, in a row of teeth.
    const shift = ((left + right) / 2 - middle) * t;
    for (const [column, strip] of STOLE[dir]) {
      if (t > 0.62) continue;
      const last = (y + 1 - top) / (hem - top) > 0.62;
      cells.push(...cellsOf(middle + column + shift, y, [last ? strip.replace(/./g, 'w') : strip]));
    }
  }
  paint('kilt', cells, { over: ['leg'], contour: 'o' });
  // Rope belt with a knot, and a medicine pouch on his right hip.
  paint('kilt', cellsOf(middle - 5, top - 1, ['kkdkkdkkdkd']));
  const pouch = { S: -7, SW: -7, W: -3, NW: 3, N: 4 }[dir];
  paint('kilt', cellsOf(middle + pouch, top, ['.kk.', 'jjJm', 'jJJm', '.mm.']), { over: ['kilt'], contour: 'h' });
}

// Lying, the robe stays over his legs down to the shins.
function layLeg({ canvas }, { root, joint, end }, far) {
  const tones = far ? 'rmm' : 'brm';
  const shin = [mix(joint[0], end[0], 0.45), mix(joint[1], end[1], 0.45)];
  const { bone, join, paint } = canvas;
  paint('kilt', join(bone(root, joint, 4.2, 3.6, tones), bone(joint, shin, 3.6, 3.2, tones, { from: 0.5, to: 1.4, tones: 'TTt' })), { over: ['leg', 'kilt'] });
}
function laySkirt({ canvas, pose: { hip, across }, back, dir }) {
  const rows = Array.from({ length: 9 }, (_, j) => {
    const row = [...hideRow(13, j / 9)];
    if (j < 7) for (const [column, strip] of STOLE[dir]) [...strip].forEach((c, i) => { row[6 + column + i] = c; });
    return row.join('');
  });
  canvas.paint('kilt', canvas.turned(rows, [6, 0], hip, across, back), { over: ['arm', 'leg', 'weapon'] });
  canvas.paint('kilt', canvas.turned(['kkdkkdkkdkd'], [5, 0], hip, across, back));
}

// ---------------------------------------------------------------- Staff

// Crooked wood, a goat skull on top, and two painted ribbons under it.
function staff(across, along, lit) {
  const side = Math.abs(across);
  if (along > 17.5 && along <= 22.4) {
    const horn = 2.2 + (along - 17.5) * 0.42;
    if (Math.abs(side - horn) <= 0.75) return across * lit < 0 ? 'w' : 'H';
  }
  if (along > 11.4 && along <= 20) {
    const width = along < 14 ? 1.5 : along < 18.6 ? 3 : 2.2;
    if (side <= width) {
      if (along > 15.4 && along < 17.5 && side > 0.8 && side < 2.3) return 'S';
      return across * lit < -0.6 ? 'w' : across * lit < 1.4 ? 'H' : 'G';
    }
  }
  if (along > 9.4 && along <= 11.4) return side <= 1.6 ? 'k' : null;
  if (along > 2.8 && along <= 10 && across > 1 && across < 3.2) return along < 4.4 ? 't' : across < 2 ? 'u' : 'T';
  if (along > 4.6 && along <= 10 && across < -1.2 && across > -3.2) return 'T';
  const bend = along > 1 ? 0 : along > -11 ? 0.9 : 0;
  const place = across - bend;
  if (along >= -22 && along <= 10 && place > -1.05 && place < 0.95) return place < -0.2 ? 'b' : 'm';
  return null;
}

// ---------------------------------------------------------------- Healing glow

// x is pale, X is deeper; both exist only here. Placed from the skull of the staff.
const HALO = {
  2: art(`
    .x..x.
    X....X`),
  3: art(`
    ...x.....x...
    .x....x....x.
    ......x......
    X...........X`),
  4: art(`
    .......x.......
    ..x....x....x..
    ...x...x...x...
    ....x.....x....
    xx...........xx
    ...............
    XX...........XX`),
  5: art(`
    .......X.......
    ..x....x....x..
    ...x.......x...
    ...............
    Xx...........xX
    ...............
    .X...........X.`),
  6: art(`
    ...x....x..
    .X........X`),
};
// A ring on the ground, seen from above; he stands in it.
const RING = {
  3: art(`
    .....XXXXXXXXXXXXXXXXXXX.....
    ...XX...................XX...`),
  4: art(`
    .......xxxxxxxxxxxxxxxxxxxxx.......
    ...xxxxXXXXXXXXXXXXXXXXXXXXXxxxx...
    .xxXX.........................XXxx.
    xxX.............................Xxx`),
  5: art(`
    .......XXXXXXXXXXXXXXXXXXXXX.......
    ...XXXX.....................XXXX...
    .XX.............................XX.
    XX...............................XX`),
  6: art(`
    ....XX..XXX....XXX..XX....
    ..X....................X..`),
};
// Sparks that rise on both sides of him: [x, y] per frame.
const SPARKS = {
  3: [[-17, 30], [16, 27]],
  4: [[-20, 22], [18, 19], [21, 30], [-18, 33]],
  5: [[-21, 14], [19, 11], [22, 23], [-19, 26]],
  6: [[-20, 8], [21, 15]],
};
function drawGlow({ canvas, pose }) {
  const { clip, frame, headAt } = pose;
  if (clip !== 'recover' || frame < 2 || frame > 6) return;
  const halo = HALO[frame];
  const wide = Math.max(...halo.map((row) => row.length));
  canvas.burst(headAt[0] - (wide - 1) / 2, headAt[1] - halo.length - 1 + (frame > 2 && frame < 6 ? 4 : 0), halo);
  const ring = RING[frame];
  if (ring) canvas.burst(-(ring[0].length - 1) / 2, 41 - ring.length, ring);
  for (const [x, y] of SPARKS[frame] ?? []) canvas.burst(x, y, ['x', 'X']);
}

// ---------------------------------------------------------------- Clips

// Drawn back behind the head, clear of the antlers.
const OVER_NEAR_SHOULDER = { straight: true, twist: 30, rh: [-2, -7, 25], aim: [-0.85, -0.3, 0.5] };
const STILL = { S: 0, SW: 0, W: 0, NW: 0, N: 0 };
// Hand on the upright staff, with its foot on the ground.
const PLANTED = [8, 12, 22.2];

defineCharacter({
  kind: 'shaman',
  size: { width: 112, height: 80 },
  palette: { x: '#96d6c0', X: '#48a596' },
  effectColours: 'xX',
  build: {
    half: 5.3, shoulders: 28.8, idleFeet: 4.2, walkWider: { S: -1, SW: -1, NW: 0, N: -1 }, stance: 0.85, lyingHalf: 5.5,
    thigh: [2.4, 1.7], shin: [1.8, 1.4], upper: [2.2, 2.2], fore: [1.7, 1.35],
  },
  heads: HEADS,
  headTop: 19.5,
  headNeck: [9, 18],
  headLeft: { S: -9, SW: -10, W: -10, NW: -10, N: -9 },
  torso: ROBE,
  kilt: ROBE,
  draw: { kilt: drawSkirt, effects: drawGlow },
  lay: { kilt: laySkirt, afterLeg: layLeg },
  layers: [
    { on: 'head', after: 'head', name: 'head', rows: { S: LOCKS.S }, left: { S: 3 }, top: 19, lying: false },
    { on: 'head', after: 'kilt', name: 'head', rows: { SW: LOCKS.SW, W: LOCKS.W, NW: LOCKS.NW, N: LOCKS.N }, left: { SW: 12, W: 11, NW: 9, N: 8 }, top: { SW: 18, W: 18, NW: 19, N: 19 } },
  ],
  // Wide hide sleeves, and a bracer on his right arm.
  arms: {
    left: { upper: { from: -9, to: 9, tones: 'brm' }, fore: { from: -9, to: 0.3, tones: 'brm' } },
    right: { upper: { from: -9, to: 9, tones: 'brm' }, fore: { from: -9, to: 0.3, tones: 'brm' } },
  },
  weapon: 'staff',
  tools: { staff: { shape: staff, head: 17, reach: 42 } },
  rest: { rh: PLANTED, aim: [0, 0, 1], sway: 0, lean: 3, hip: -1, head: 1, lh: [3, -7, 16.2], walkLeft: [-7, 16.4], walkSlide: -4 },
  dropped: { grip: [-13, 39.4] },
  clips: {
    // The staff stands on the ground while he breathes.
    idle: { cycle: 'idle', frames: [{ rh: PLANTED }, { rh: PLANTED }, { rh: PLANTED, lh: [4.2, -7.2, 16.8] }, { rh: PLANTED }] },
    walk: { cycle: 'walk' },
    // Two hands bring the skull of the staff down on an enemy.
    attack: {
      tool: 'staff', effect: 'spark', feet: STANCE,
      frames: [
        { drop: 1, lean: 2, rh: [10, 6, 23], aim: [0.35, 0.1, 0.95], lh: -8, slide: -3 }, // ready
        { drop: 2, lean: -1, twist: -20, rh: [4, 8, 29], aim: [-0.3, 0.35, 0.9], lh: -8, slide: -3, views: { SW: OVER_NEAR_SHOULDER, W: OVER_NEAR_SHOULDER } }, // drawn back
        { drop: 0, lean: -1, twist: -10, rh: [4, 6, 36], aim: [-0.6, 0.2, 0.8], lh: -8, slide: -4 }, // peak
        { drop: 2, lean: 4, hip: 1, twist: 15, rh: [14, 4, 29], aim: [0.9, 0, 0.5], lh: -8, slide: -5 }, // strike
        { drop: 4, lean: 6, hip: 2, twist: 20, rh: [14, 3, 21], aim: [1, 0, -0.12], lh: -8, slide: -5 }, // impact
        { drop: 2, lean: 3, hip: 1, twist: 5, rh: [12, 5, 22], aim: [0.8, 0, 0.5], lh: -8, slide: -4 }, // recovery
      ],
    },
    // Healing: he bows, lifts the staff, the glow opens around him and fades.
    recover: {
      tool: 'staff', smear: false, turn: STILL, effectFrames: [2, 3, 4, 5, 6],
      ms: [160, 160, 130, 130, 240, 220, 150, 150],
      frames: [
        { swings: false, lean: 4, hip: -1, head: 1, rh: [8, 12, 22.2], aim: [0, 0, 1], lh: [6, -5, 20] },
        { swings: false, drop: 2, lean: 6, hip: -1, head: 2, rh: [9, 12, 22.2], aim: [0, 0, 1], lh: [11, -2, 21] },
        { swings: false, drop: 1, lean: 3, rh: [8, 12, 28.5], aim: [0, 0, 1], lh: [9, -8, 24] },
        { swings: false, lean: 0, head: -1, rh: [7, 12.2, 33], aim: [0, 0, 1], lh: [5, -13, 29] },
        { swings: false, lean: -1, head: -1, rh: [6, 12.2, 36], aim: [0, 0, 1], lh: [3, -14.5, 34] },
        { swings: false, lean: -1, head: -1, rh: [6, 12.4, 35], aim: [0, 0, 1], lh: [2, -15.5, 31] },
        { swings: false, lean: 1, rh: [7, 12.2, 29.5], aim: [0, 0, 1], lh: [3, -12.5, 23] },
        { swings: false, lean: 3, hip: -1, head: 1, rh: [7.6, 12, 24], aim: [0, 0, 1], lh: [3, -9.5, 17.6] },
      ],
    },
    hit: {
      tool: 'staff', recoil: true, feet: STANCE,
      frames: [
        { drop: 2, lean: -4, hip: -2, twist: 15, head: -2, rh: [5, 12, 24], aim: [0.3, 0.3, 0.9], lh: [3, -10, 25] },
        { drop: 5, lean: 1, hip: -1, twist: 5, head: 1, rh: [8, 10, 20], aim: [0.15, 0.1, 1], lh: [6, -2, 19] },
      ],
    },
  },
});
