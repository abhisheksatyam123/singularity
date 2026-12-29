// The pikeman (Era 2 Iron & Classical, upgraded in Era 3 Medieval).
// Tall two-handed sarissa pike (halberd in Medieval), iron mail & bold full team tabard,
// smooth-backed steel helm (kettle helm in Medieval), consistent no-buckler silhouette.
// Team colour: full chest/back tabard panels, waist sash, and thigh hose.
import { art, recolour } from './art.js';
import { WIDE, SQUAT } from './clips.js';
import { defineCharacter } from './character.js';
import { ERA_INK, ironSpearShape, halberdShape } from './eraPalette.js';

const HEADS = {
  S: art(`
    ....iNv...
    ...iNNvI..
    ..iNNvvNI.
    .INNNNNvNI
    INNNvvNNNI
    qIlwllwsIq
    .elwllwes.
    .sllllssb.
    ..slmmss..
    ..bssssb..`),
  SW: art(`
    ...iNv....
    ..iNNvI...
    .iNNvvNI..
    .INNNNNvI.
    INNNvvNNNI
    qIllllwsIq
    .ewlewbs..
    .slwlssb..
    ..smmssb..
    ..bssssb..`),
  W: art(`
    ...iNv....
    ..iNNvI...
    .iNNvvNI..
    INNNNNvNI.
    INNNvvNNIi
    qIllssbIq.
    .ewlssbs..
    wllssbsm..
    .smmssb...
    ..ssssb...`),
  // Smooth rounded steel helmet back — NO pale vertical slit!
  NW: art(`
    ...iNi....
    ..iNNNI...
    .iNNNNNI..
    .IINNNNNI.
    IINNNNNNIi
    qIIINNNIIq
    .qINNNIIq.
    ..IIiIIq..
    ..mmhhq...
    ...bssr...`),
  N: art(`
    ...iNi....
    ..iNNNI...
    .iNNNNNI..
    IINNNNNNIi
    IINNNNNNIi
    qIIINNNIIq
    .qINNNIIq.
    ..IIiIIq..
    ..mmhhq...
    ...bssr...`),
};

const TORSO_S = art(`
  .INTTTTTNI.
  INnTTTTTNnI
  iNvTTTTTvNI
  INnTTTTTNnI
  iNvTTTTTvNI
  INnTTTTTNnI
  .IqqyyqqqI.
  .uTTTTTTTt.`);
const TORSO_SIDE = art(`
  .INTTTTNI.
  INnTTTTNnI
  iNvTTTTvNI
  INnTTTTNnI
  iNvTTTTvNI
  INnTTTTNnI
  .IqqyyqqI.
  .uTTTTTTt.`);
const TORSO_N = art(`
  .INTTTTTNI.
  INnTTTTTNnI
  iNnTTTTTnNI
  INnTTTTTNnI
  iNnTTTTTnNI
  INnTTTTTNnI
  .IqqqqqqqI.
  .uTTTTTTTt.`);

const KILT = {
  S: art(`
    .uTTTTTTTtt.
    .INuTTTTvNI.
    INnI.TTT.NnI
    iNvI.tTt.NvI
    INnI.tTt.NnI
    .I...ttt..I.`),
  SW: art(`
    .uTTTTTTtt.
    .INuTTTvNI.
    INnI.TT.NnI
    iNvI.tT.NvI
    INnI.tt.NnI
    .I...tt..I.`),
  W: art(`
    .uTTTTTtt.
    .INuTTvNI.
    INnITtNnI.
    iNvItTNvI.
    INnIttNnI.
    .I..tt.I..`),
};
KILT.NW = recolour(KILT.S, { u: 'T' });
KILT.N = KILT.NW;

const THRUST = {
  tool: 'pike',
  // Disabled streak so no stray tan wedge appears near the shoulder on foreshortened frame 3!
  smear: false,
  effect: 'spark',
  effectInAir: true,
  feet: WIDE,
  frames: [
    { drop: 2, lean: 1, twist: -10, rh: [3, 10, 21], lh: 'fore', aim: [0.92, -0.08, 0.35] },
    { drop: 3, lean: -1, hip: -1, twist: -22, rh: [-2, 10, 20], lh: 'fore', aim: [0.95, -0.05, 0.25] },
    { drop: 3, lean: -2, hip: -2, twist: -30, rh: [-5, 9, 19.5], lh: 'fore', aim: [0.98, -0.04, 0.18] },
    { drop: 2, lean: 4, hip: 2, twist: 14, rh: [9, 8, 21], lh: 'fore', aim: [0.99, -0.02, 0.12] },
    { drop: 3, lean: 6, hip: 3, twist: 26, rh: [16, 6, 21.5], lh: 'fore', aim: [1.0, 0, 0.08] },
    { drop: 2, lean: 3, hip: 1, twist: 10, rh: [8, 8, 20.5], lh: 'fore', aim: [0.95, -0.04, 0.26] },
  ],
};

defineCharacter({
  kind: 'pikeman',
  size: { width: 128, height: 80 },
  palette: ERA_INK,
  build: {
    half: 6.4, shoulders: 28, idleFeet: 5.5, walkWider: 1, armClear: 3.8, lyingHalf: 6,
    thigh: [2.7, 2.0], shin: [2.1, 1.6], upper: [2.6, 2.0], fore: [2.1, 1.7],
  },
  heads: HEADS,
  headTop: 10.5,
  headNeck: [4.5, 9],
  torso: { S: TORSO_S, SW: TORSO_SIDE, W: TORSO_SIDE, NW: TORSO_N, N: TORSO_N },
  torsoLeft: { S: -5, SW: -5, W: -4, NW: -5, N: -5 },
  torsoTop: 2,
  kilt: KILT,
  kiltLeft: { S: -6, SW: -5, W: -5, NW: -6, N: -6 },
  arms: {
    left: { upper: { from: 0, to: 0.95, tones: 'vNI' }, fore: { from: 0, to: 0.9, tones: 'vNI' } },
    right: { upper: { from: 0, to: 0.95, tones: 'vNI' }, fore: { from: 0, to: 0.9, tones: 'vNI' } },
  },
  legs: { thigh: { from: 0, to: 0.95, tones: 'uTt' }, shin: { from: 0, to: 1.0, tones: 'vNI' } },
  // No back shield so silhouette is consistent across all 5 facings!
  shield: null,
  shieldOnBack: false,
  weapon: 'pike',
  tools: {
    pike: { shape: ironSpearShape(true), head: 25, reach: 33, lyingRaise: 1.5 },
    halberd: { shape: halberdShape, head: 22, reach: 33, lyingRaise: 2 },
  },
  rest: { rh: [4, 9.5, 19], lh: 'fore', aim: [0.32, 0.14, 0.94], sway: 0 },
  dropped: { grip: [-14, 39], angle: -88 },
  clips: {
    idle: { cycle: 'idle', views: { NW: { rh: [2, 5, 21], lh: -5 }, N: { rh: [4, 6.8, 20.5] } } },
    walk: { cycle: 'walk', frames: [0, 1, 2, 3, 4, 5, 6, 7].map(() => ({ aim: [0.46, 0.1, 0.88] })) },
    attack: THRUST,
    hit: {
      tool: 'pike', recoil: true, feet: SQUAT,
      frames: [
        { drop: 2, lean: -5, hip: -2, twist: 15, head: -2, rh: [3, 10, 21], lh: 'fore', aim: [0.4, 0.2, 0.88] },
        { drop: 5, lean: -2, hip: -2, twist: 5, head: 1, rh: [5, 9, 18], lh: 'fore', aim: [0.48, 0.15, 0.86] },
      ],
    },
  },
});
