// The champion (Era 3 Medieval heavy two-handed foot knight).
// DARK gunmetal steel plate, visored dark great helm with smooth rounded back (NO visor slit behind!),
// MASSIVE TWO-HANDED GREATSWORD held in both hands, NO SHIELD!
// Unmistakable silhouette vs brown-brigandine mace clubman & long-caped gilded general.
import { art } from './art.js';
import { WIDE, SQUAT } from './clips.js';
import { defineCharacter } from './character.js';
import { ERA_INK, greatswordShape } from './eraPalette.js';

const HEADS = {
  SW: art(`
    ..uuTTTTTTt.
    .uuuTTTTTTtt
    ..iIIINNI...
    .IINNvvNNI..
    IINNvNNNNIi.
    IqQqQqQqQIi.
    IINNNNNNIi..
    .zIyNNNyIz..
    ..iIIIIII...`),
};

// Dark gunmetal steel cuirass with bold team surcoat center.
const TORSO_SIDE = art(`
  .iIITTTIi.
  IiiTTTTTiI
  iIITTTTTIi
  qIITTTTTIq
  .IITTTTII.
  qIIiTTiiiq
  .zYyyYyyz.
  .uTTTTTTt.`);

const KILT = {
  SW: art(`
    .uTTTTTTTtt.
    .uTTTTTTTt..
    .iIITTTTII..
    qIIiTTTiIq..
    .II..tt..I..
    ..q..tt..q..`),
};

// Dark gunmetal steel limbs (dramatically darker than bright steel units!)
const darkPlate = { from: 0.08, to: 0.95, tones: 'NIi' };

const TWO_HAND_CLEAVE = {
  tool: 'greatsword',
  smear: true,
  effect: 'spark',
  effectInAir: true,
  feet: WIDE,
  frames: [
    { drop: 1, rh: [6, 10, 23], aim: [0.35, 0.1, 0.92], lh: -4 },
    { drop: 2, twist: -35, rh: [2, 12, 30], aim: [-0.4, 0.15, 0.88], lh: -4 },
    { drop: 1, lean: -2, twist: -48, rh: [-2, 10, 36], aim: [-0.78, 0.3, 0.52], lh: -4 },
    { drop: 1, lean: 4, twist: 14, rh: [13, 7, 30], aim: [0.75, 0.3, 0.52], lh: -4 },
    { drop: 4, lean: 7, hip: 3, twist: 38, rh: [17, 3, 21], aim: [1.0, -0.25, -0.14], lh: -4 },
    { drop: 3, lean: 4, hip: 1, twist: 24, rh: [11, 5, 20], aim: [0.82, -0.18, -0.45], lh: -4 },
  ],
};

defineCharacter({
  kind: 'champion',
  size: { width: 132, height: 92 },
  palette: ERA_INK,
  build: {
    half: 7.6, shoulders: 30, idleFeet: 6.2, walkWider: 1, armClear: 4.4, lyingHalf: 7.4, heavy: true,
    thigh: [3.25, 2.3], shin: [2.35, 1.85], upper: [3.25, 2.4], fore: [2.55, 1.95],
  },
  heads: HEADS,
  headTop: 10.5,
  headNeck: [5.5, 9],
  torso: { SW: TORSO_SIDE },
  torsoLeft: { SW: -5 },
  torsoTop: 2,
  kilt: KILT,
  kiltLeft: { SW: -5 },
  arms: { left: { upper: darkPlate, fore: darkPlate }, right: { upper: darkPlate, fore: darkPlate } },
  legs: { thigh: { from: 0, to: 0.72, tones: 'uTt' }, shin: darkPlate },
  // NO SHIELD — iconic two-handed greatsword champion!
  shield: null,
  shieldOnBack: false,
  weapon: 'greatsword',
  tools: {
    greatsword: { shape: greatswordShape, head: 26, reach: 35, lyingRaise: 3 },
  },
  rest: { rh: [6, 9, 22], lh: -4, aim: [0.35, 0.2, 0.91], sway: 0.2 },
  dropped: { grip: [-18, 39], angle: -88 },
  clips: {
    idle: { cycle: 'idle' },
    walk: { cycle: 'walk' },
    attack: TWO_HAND_CLEAVE,
    hit: {
      tool: 'greatsword', recoil: true, feet: SQUAT,
      frames: [
        { drop: 2, lean: -5, hip: -2, twist: 15, head: -2, rh: [5, 11, 22], aim: [0.5, 0.25, 0.78], lh: -4 },
        { drop: 5, lean: -2, hip: -2, twist: 5, head: 1, rh: [6, 9, 19], aim: [0.4, 0.2, 0.85], lh: -4 },
      ],
    },
  },
});
