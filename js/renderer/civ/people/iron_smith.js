// The iron smith (Era 2 & Era 3 craftsman).
// Broad muscular build, heavy leather apron with BOLD team-colour bib & waist sash,
// team sleeves/bandana, soot-darkened iron boots, heavy forging hammer in right hand,
// prominent bright-steel iron tongs clearly visible in ALL FIVE facings.
import { art, recolour } from './art.js';
import { WIDE, SQUAT } from './clips.js';
import { defineCharacter } from './character.js';
import { ERA_INK, smithHammerShape, tongsShape } from './eraPalette.js';

const HEADS = {
  S: art(`
    ..mmmmhh..
    .mrrmmmhh.
    uTTTTTTTtt
    tTTuuTTTtt
    hllwlllssh
    hlmmllmmsh
    hlewllewsh
    hllllsssbh
    .mmrrmmmh.
    ..mmhhh...`),
  SW: art(`
    ..mmmmhh..
    .mrrmmmhh.
    uTTTTTTTtt
    tTTuuTTTtt
    .llwllssh.
    .mlsmmhsh.
    .ewlewbs..
    .slwllsb..
    .mmrrmmh..
    ..mmhhh...`),
  W: art(`
    ..mmmmhh..
    .mrrmmmhh.
    uTTTTTTTtt
    tTTuuTTTtt
    .llslshhh.
    .mmmbhsh..
    .ewlssbs..
    wllssbsm..
    .mrrmmh...
    ..mmhh....`),
  NW: art(`
    ..mmmmmh..
    .mrrmmmhh.
    uTTTTTTTtt
    tTTTTTTTtt
    mmmmmmhhhh
    mlsmmmhhhh
    .mmmmmhhh.
    ..mmmhhh..
    ...bssr...`),
  N: art(`
    ..mmmmhh..
    .mrrmmmhh.
    TTTTuTTTtt
    tTTTTTTTtt
    mmmmmmhhhh
    mrmmmmhhhh
    .mmmmmhhh.
    ..mmmhhh..
    ...bssr...`),
};

// Broad leather apron with bold team-colour bib, wide waist sash & straps front/back.
const TORSO_S = art(`
  .bbsllwllssbbr.
  .bmuTTTTTTTmbr.
  ..mTTTTTTTTmm..
  ..mkkTTTTkkmm..
  ..mkkrbrbkkmm..
  ..mkkrrrrkkmm..
  ..uTTTTTTTTtt..
  ...mkkkkkkmh...`);
const TORSO_SIDE = art(`
  .bsllwlssbbr.
  .buTTTTTTmbr.
  ..mTTTTTTmm..
  ..mkTTTkkmm..
  ..mkrrbrkmm..
  ..mkrrrrkmm..
  ..uTTTTTTtt..
  ...mkkkkmh...`);
const TORSO_N = art(`
  .bbssllsssbbr.
  .bmuTTTTTTTmbr
  ..mTTTTTTTTmm.
  ..mTTTTTTTTmm.
  ..mkrrrrkkmm..
  ..mkrbrrkkmm..
  ..uTTTTTTTTtt.
  ...mkkkkkmh...`);

const KILT = {
  S: art(`
    ..uTTTTTTTtt..
    ..mkTTTTTTkm..
    .mkrbrbkrbrkm.
    .mkrbrbkrbrkm.
    ..mk..kk..km..`),
  SW: art(`
    ..uTTTTTTtt..
    ..mkTTTTTkm..
    .mkrbrkrrkm..
    .mkrbrkrkkm..
    ..mk..k..km..`),
  W: art(`
    ..uTTTTTtt..
    ..mkTTTTkm..
    .mkrbrkrkm..
    .mkrrrkkkm..
    ..mk..k.km..`),
};
KILT.NW = recolour(KILT.S, { u: 'T' });
KILT.N = KILT.NW;

const HAMMER_STRIKE = {
  tool: 'hammer',
  effect: 'spark',
  feet: WIDE,
  frames: [
    { drop: 2, lean: 1, rh: [8, 10, 24], aim: [0.3, 0.15, 0.94], lh: [7, -11, 20] },
    { drop: 3, lean: -2, hip: -1, twist: -22, rh: [2, 12, 33], aim: [-0.35, 0.25, 0.9], lh: [8, -10, 21] },
    { drop: 1, lean: -2, hip: -1, twist: -28, rh: [0, 10, 38], aim: [-0.55, 0.15, 0.8], lh: [7, -10, 22] },
    { drop: 2, lean: 5, hip: 2, twist: 24, rh: [16, 6, 28], aim: [0.95, 0, 0.28], lh: [5, -11, 20] },
    { drop: 5, lean: 7, hip: 3, twist: 34, rh: [16, 5, 18], aim: [0.78, 0, -0.62], lh: [4, -11, 19] },
    { drop: 3, lean: 4, hip: 1, twist: 14, rh: [12, 6, 21], aim: [0.92, 0, 0.08], lh: [6, -11, 20] },
  ],
};

// Wider outward angle so bright-steel tongs clearly project outside torso in ALL 5 facings!
const TONGS_ITEM = [{ name: 'tongs', hand: 'left', aim: [0.45, -0.15, -0.88] }];

defineCharacter({
  kind: 'iron_smith',
  size: { width: 100, height: 70 },
  palette: ERA_INK,
  build: {
    half: 7.2, shoulders: 28, idleFeet: 6, walkWider: 1, armClear: 4.2, lyingHalf: 7, heavy: true,
    thigh: [3.1, 2.1], shin: [2.2, 1.7], upper: [3.1, 2.3], fore: [2.5, 1.9],
  },
  heads: HEADS,
  headTop: 10.0,
  headNeck: [4.5, 8.5],
  torso: { S: TORSO_S, SW: TORSO_SIDE, W: TORSO_SIDE, NW: TORSO_N, N: TORSO_N },
  torsoLeft: { S: -7, SW: -6, W: -5, NW: -7, N: -7 },
  torsoTop: 2,
  kilt: KILT,
  kiltLeft: { S: -7, SW: -6, W: -5, NW: -7, N: -7 },
  arms: {
    left: { upper: { from: 0, to: 0.45, tones: 'uTt' }, fore: { from: 0.35, to: 0.9, tones: 'gkk' } },
    right: { upper: { from: 0, to: 0.45, tones: 'uTt' }, fore: { from: 0.35, to: 0.9, tones: 'gkk' } },
  },
  legs: { thigh: { from: 0, to: 0.95, tones: 'kmm' }, shin: { from: 0.2, to: 1.0, tones: 'mhh' } },
  weapon: 'hammer',
  tools: {
    hammer: { shape: smithHammerShape, head: 12, reach: 24, lyingRaise: 2.5 },
    tongs: { shape: tongsShape, head: 10, reach: 22 },
  },
  rest: {
    rh: [6, 11, 22], lh: [6, -11.5, 20.5], aim: [0.22, 0.2, 0.95],
    walkLeft: [-11.5, 19.5],
    also: TONGS_ITEM,
  },
  dropped: { grip: [-15, 39], angle: -88 },
  clips: {
    idle: {
      cycle: 'idle',
      also: TONGS_ITEM,
      views: {
        NW: { lh: [2, -12, 22] },
        N: { lh: [2, -12, 22] },
        S: { lh: [5, -12, 20.5], also: [{ name: 'tongs', hand: 'left', aim: [0.62, -0.5, -0.6] }] },
        W: { lh: [10, -11, 21] },
      },
    },
    walk: { cycle: 'walk', also: TONGS_ITEM },
    attack: HAMMER_STRIKE,
    build: HAMMER_STRIKE,
    hit: {
      tool: 'hammer', recoil: true, feet: SQUAT,
      frames: [
        { drop: 2, lean: -5, hip: -2, twist: 15, head: -2, rh: [5, 12, 23], aim: [0.55, 0.3, 0.7], lh: [4, -11, 21] },
        { drop: 5, lean: -2, hip: -2, twist: 5, head: 1, rh: [7, 10, 19], aim: [0.4, 0.2, 0.85], lh: [5, -10, 19] },
      ],
    },
  },
});
