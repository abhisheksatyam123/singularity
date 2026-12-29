// The monk (Era 3 Medieval healer/converter).
// Long hooded brown monastic habit down to the ankles with a WIDE BOLD TEAM-COLOUR SCAPULAR
// draped down BOTH the front AND the back, plus team cowl collar & gold-trimmed sash!
// Gleaming gold cross staff held forward. Casts healing/conversion pulse on attack/recover.
import { art, recolour } from './art.js';
import { STANCE, SQUAT } from './clips.js';
import { defineCharacter } from './character.js';
import { ERA_INK, crossStaffShape } from './eraPalette.js';

const HEADS = {
  S: art(`
    ..llsssb..
    .mllsssbm.
    mrmllllsmm
    mmhlwwlhmm
    mhewllewhm
    mmllllssmm
    .uTTTTTTt.
    .tTTuuTTt.`),
  SW: art(`
    ..llsssb..
    .mllsssbm.
    mrmlllsbm.
    mmhlwwlsm.
    mhewlewbm.
    mmllslssm.
    .uTTTTTTt.
    .tTTuuTTt.`),
  W: art(`
    ..llsssb..
    .mllsssbm.
    mmlllsbm..
    mmhlssbm..
    mhewlssm..
    mwllssbm..
    .uTTTTTt..
    .tTTuuTt..`),
  NW: art(`
    ..llsssb..
    .mllsssbm.
    mrmmmmrmm.
    mmrmmmrmm.
    mrmmmrmmm.
    .uTTTTTTt.
    .tTTTTTTt.`),
  N: art(`
    ..llsssb..
    .mllsssbm.
    mrmmmmrmm.
    mmrmmmrmm.
    mrmmmrmmm.
    .uTTTTTTt.
    .tTTTTTTt.`),
};

// Wide team-colour monastic scapular front & back!
const TORSO_S = art(`
  .mruTTTbrm.
  .mmTTTTTmm.
  mrmTTTTTmrm
  mrmTTTTTmrm
  mmrTTTTTrmm
  .mrTTTTTmm.
  .wHHyyHHHw.`);
const TORSO_SIDE = art(`
  .muTTTbrm.
  .mTTTTTmm.
  mrmTTTTrm.
  mrmTTTTmm.
  mmrTTTTmm.
  .mTTTTTmm.
  .wHHyHHw.`);
const TORSO_N = art(`
  .mruTTTbrm.
  .mmTTTTTmm.
  mrmTTTTTmrm
  mrmTTTTTmrm
  mmrTTTTTrmm
  .mrTTTTTmm.
  .wHHHHHHHw.`);

// Long ankle-length robe skirt with bold central team scapular strip front AND back!
const KILT = {
  S: art(`
    .wHHyyHHHw.
    .mrTTTTTmm.
    mrmTTTTTmrm
    mrmTTTTTmrm
    mrmTTTTTmrm
    mrmTTyTTmrm
    mmrTTTTTrmm
    .mmtTTtmmm.
    .hhh...hhh.`),
  SW: art(`
    .wHHyHHw.
    .mrTTTTm.
    mrmTTTTm.
    mrmTTTTm.
    mrmTTyTm.
    mmrTTTTm.
    .mmtTTmm.
    .hhh..hh.`),
  W: art(`
    .wHHyHHw.
    .uTTTTTt.
    mTTTTTTm.
    mTTTyTTm.
    mTTTTTTm.
    .mtTTTTm.
    .hhh.hh..`),
};
KILT.NW = recolour(KILT.S, { y: 'H' });
KILT.N = KILT.NW;

const BLESS_PULSE = art(`
  ..U..U..
  .UyyyyU.
  UyyUUyyU
  .UyyyyU.
  ..U..U..`);

const CAST = {
  tool: 'cross_staff',
  smear: false,
  effect: BLESS_PULSE,
  effectInAir: true,
  feet: STANCE,
  frames: [
    { drop: 1, lean: 0, rh: [6, 9, 24], aim: [0.15, 0.08, 0.98], lh: [5, -7, 22] },
    { drop: 0, lean: 1, rh: [8, 8, 28], aim: [0.22, 0.05, 0.97], lh: [6, -6, 25] },
    { drop: 0, lean: 2, rh: [9, 7, 32], aim: [0.28, 0.02, 0.96], lh: [8, -5, 27] },
    { drop: 0, lean: 2, rh: [10, 6, 34], aim: [0.32, 0, 0.94], lh: [9, -5, 28] },
    { drop: 1, lean: 2, rh: [11, 7, 31], aim: [0.35, 0, 0.93], lh: [8, -6, 25] },
    { drop: 1, lean: 0, rh: [7, 9, 25], aim: [0.2, 0.05, 0.97], lh: [5, -7, 22] },
  ],
};

defineCharacter({
  kind: 'monk',
  size: { width: 96, height: 76 },
  palette: ERA_INK,
  build: {
    half: 5.8, shoulders: 27, idleFeet: 5, walkWider: 0.5, armClear: 3.5, lyingHalf: 5.6,
    thigh: [2.4, 1.8], shin: [1.8, 1.4], upper: [2.3, 1.8], fore: [1.9, 1.5],
  },
  heads: HEADS,
  headTop: 8.5,
  headNeck: [4.5, 7],
  torso: { S: TORSO_S, SW: TORSO_SIDE, W: TORSO_SIDE, NW: TORSO_N, N: TORSO_N },
  torsoLeft: { S: -5, SW: -4, W: -4, NW: -5, N: -5 },
  torsoTop: 2,
  kilt: KILT,
  kiltLeft: { S: -5, SW: -4, W: -4, NW: -5, N: -5 },
  arms: {
    left: { upper: { from: 0, to: 0.95, tones: 'brm' }, fore: { from: 0, to: 0.88, tones: 'brm' } },
    right: { upper: { from: 0, to: 0.95, tones: 'brm' }, fore: { from: 0, to: 0.88, tones: 'brm' } },
  },
  legs: { thigh: { from: 0, to: 1, tones: 'rmh' }, shin: { from: 0, to: 1, tones: 'mhh' } },
  weapon: 'cross_staff',
  tools: {
    cross_staff: { shape: crossStaffShape, head: 22, reach: 28, lyingRaise: 2 },
  },
  rest: { rh: [6, 9, 22], lh: [4, -7, 19], aim: [0.16, 0.08, 0.98], walkLeft: [-6, 19], sway: 0.1 },
  dropped: { grip: [-13, 39], angle: -88 },
  clips: {
    idle: { cycle: 'idle' },
    walk: { cycle: 'walk' },
    attack: CAST,
    recover: CAST,
    hit: {
      tool: 'cross_staff', recoil: true, feet: SQUAT,
      frames: [
        { drop: 2, lean: -4, hip: -2, twist: 12, head: -2, rh: [4, 10, 22], aim: [0.35, 0.2, 0.9], lh: [3, -8, 21] },
        { drop: 4, lean: -2, hip: -1, twist: 4, head: 1, rh: [6, 9, 19], aim: [0.25, 0.15, 0.94], lh: [4, -7, 19] },
      ],
    },
  },
});
