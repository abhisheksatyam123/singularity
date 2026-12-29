// The crossbowman (Era 3 Medieval ranged unit).
// Steel kettle helm with smooth back, bold team surcoat, hip bolt quiver,
// distinctive T-shaped steel-prod crossbow. Clean rear carry in NW and N so it never tangles behind torso!
// Attack: crank/span, aim, shoot (contact frame 3).
import { art, recolour } from './art.js';
import { STANCE, SQUAT } from './clips.js';
import { defineCharacter } from './character.js';
import { ERA_INK, drawCrossbow } from './eraPalette.js';

const HEADS = {
  S: art(`
    ...iNNNNi...
    ..iNNvvNNI..
    .iNNNvvNNNI.
    iNNNNvvNNNNI
    qIINNNNNNIIq
    .elwllwles..
    .sllllssb...
    ..slmmss....
    ..bssssb....`),
  SW: art(`
    ...iNNNNi...
    ..iNNvvNNI..
    .iNNNvvNNNI.
    iNNNNvvNNNNI
    qIINNNNNNIIq
    .ewlewbs....
    .slwlssb....
    ..smmssb....
    ..bssssb....`),
  W: art(`
    ..iNNNNi...
    .iNNvvNNI..
    iNNNvvNNNI.
    NNNNvvNNNNI
    qIINNNNNIIq
    .ewlssbs...
    wllssbsm...
    .smmssb....
    ..ssssb....`),
  NW: art(`
    ...iNNNNi...
    ..iNNNNNNI..
    .iNNNNNNNNI.
    iNNNNNNNNNNI
    qIIINNNNIIIq
    .qINNNNIIq..
    ..mmhhhq....
    ...bssr.....`),
  N: art(`
    ...iNNNNi...
    ..iNNNNNNI..
    .iNNNNNNNNI.
    iNNNNNNNNNNI
    qIIINNNNIIIq
    .qINNNNIIq..
    ..mmhhhq....
    ...bssr.....`),
};

const TORSO_S = art(`
  .uTTTHHTTTt.
  uTTTTyyTTTt.
  TTTTtyyTTTT.
  tTTTtyyTTTt.
  .kYYyyyyYk..
  .uTTTttTTTt.
  .tTTttttTTt.`);
const TORSO_SIDE = art(`
  .uTTHHTTTt.
  uTTTyyTTTt.
  TTTtyyTTT..
  tTTtyyTTt..
  .kYYyyyYk..
  .uTTttTTt..
  .tTttttTt..`);
const TORSO_N = art(`
  .uTTTTTTTt.
  uTTTTyyTTTt
  TTTTTTTTTTt
  tTTTTTTTTTt
  .kYYyyyyYk.
  .uTTttttTTt
  .tTTttttTTt`);

const KILT = {
  S: art(`
    .uTTTTTTtt.
    .tTTtTTtTt.
    .TTT.tt.TT.
    .tTt.tt.tT.`),
  SW: art(`
    .uTTTTTtt.
    .tTTtTtTt.
    .TTT.t.TT.
    .tTt.t.tT.`),
  W: art(`
    .uTTTTtt.
    .tTTtTt..
    .TTttTT..
    .tTttT...`),
};
KILT.NW = recolour(KILT.S, { u: 'T' });
KILT.N = KILT.NW;

const BOLT_QUIVER = art(`
  .V.V.
  .N.N.
  .kmmh
  .kmhh`);

const CRANK_AND_SHOOT = {
  tool: 'crossbow',
  smear: false,
  feet: STANCE,
  frames: [
    { drop: 4, lean: 4, hip: 1, rh: [10, 6, 17], lh: [11, -3, 18], aim: [0.85, 0, -0.35], loaded: false },
    { drop: 3, lean: 2, twist: -10, rh: [6, 5, 22], lh: [13, -3, 21], aim: [0.95, 0, -0.1], loaded: true },
    { drop: 1, lean: 2, twist: -18, rh: [6, 6, 21.5], lh: [15, -1, 21], aim: [1.0, 0, 0.04], loaded: true },
    { drop: 1, lean: 1, twist: -22, rh: [4, 7, 22], lh: [14, -1, 21.5], aim: [0.98, 0, 0.12], firing: true },
    { drop: 2, lean: -1, twist: -12, rh: [5, 7, 22.5], lh: [12, -3, 21.5], aim: [0.94, 0, 0.2] },
    { drop: 2, lean: 1, twist: 0, rh: [7, 8, 20], lh: [10, -4, 19.5], aim: [0.85, 0.05, 0.45] },
  ],
};

// Rear facings hold the crossbow cleanly upright beside the right shoulder so the prod never clips behind the back!
const REAR_CARRY = {
  NW: { rh: [8, -2, 21], lh: 7, aim: [0.95, 0.12, 0.04], loaded: true },
  N: { rh: [4, 8, 20], lh: 7, aim: [0.95, 0.3, 0.04], loaded: true },
};

defineCharacter({
  kind: 'crossbowman',
  size: { width: 108, height: 76 },
  palette: ERA_INK,
  build: {
    half: 6.2, shoulders: 26.5, idleFeet: 5.5, walkWider: 1, armClear: 3.8, lyingHalf: 6,
    thigh: [2.6, 1.9], shin: [2.0, 1.5], upper: [2.5, 1.9], fore: [2.0, 1.6],
  },
  heads: HEADS,
  headTop: 11,
  headNeck: [5.5, 8],
  torso: { S: TORSO_S, SW: TORSO_SIDE, W: TORSO_SIDE, NW: TORSO_N, N: TORSO_N },
  torsoLeft: { S: -5, SW: -5, W: -4, NW: -5, N: -5 },
  torsoTop: 2,
  kilt: KILT,
  kiltLeft: { S: -5, SW: -5, W: -4, NW: -5, N: -5 },
  arms: {
    left: { upper: { from: 0, to: 0.95, tones: 'uTt' }, fore: { from: 0, to: 0.9, tones: 'uTt' } },
    right: { upper: { from: 0, to: 0.95, tones: 'uTt' }, fore: { from: 0, to: 0.9, tones: 'uTt' } },
  },
  legs: { thigh: { from: 0, to: 0.95, tones: 'Iin' }, shin: { from: 0.15, to: 1.0, tones: 'mhh' } },
  layers: [
    { on: 'waist', after: 'kilt', name: 'quiver', rows: BOLT_QUIVER, left: { S: 4, SW: 3, W: 2, NW: -5, N: -5 }, top: -1 },
  ],
  shieldOnBack: true,
  weapon: 'crossbow',
  tools: {
    crossbow: { draw: drawCrossbow, head: 14, reach: 20 },
  },
  rest: { rh: [6, 8, 21], lh: [11, -3, 19.5], aim: [0.96, 0.04, 0.18], walkLeft: [-6, 20], sway: 0.2 },
  carry: { S: [0, 0, 0], SW: [0, 0, 0], W: [0, 0, 0], NW: [0, 2, 0], N: [0, 2, 0] },
  dropped: { grip: [-12, 39], angle: -86 },
  clips: {
    idle: { cycle: 'idle', views: REAR_CARRY },
    walk: { cycle: 'walk', views: REAR_CARRY },
    attack: CRANK_AND_SHOOT,
    hit: {
      tool: 'crossbow', recoil: true, feet: SQUAT,
      views: {
        NW: { rh: [7, -1, 19], lh: 7, aim: [0.94, 0.12, -0.14] },
        N: { rh: [3, 8, 19], lh: 7, aim: [0.94, 0.3, -0.12] },
      },
      frames: [
        { drop: 2, lean: -4, hip: -2, twist: 12, head: -1, rh: [5, 11, 20], lh: [7, -6, 19.5], aim: [0.92, 0.25, -0.15] },
        { drop: 4, lean: -2, hip: -1, twist: 4, head: 1, rh: [6, 10, 18.5], lh: [7, -5, 18.5], aim: [0.94, 0.18, -0.1] },
      ],
    },
  },
});
