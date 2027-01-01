// The skirmisher (Era 2 Iron & Classical, upgraded in Era 3 Medieval).
// Agile javelin thrower: ZERO fixed bright red! Olive/leather tunic with bold team sash,
// sleeves & kilt, round iron-rimmed pelte shield (heater + kettle helm in Medieval),
// spare javelins strapped across back. Attack: wind up & hurl javelin (contact frame 3).
import { art } from './art.js';
import { WIDE, SQUAT } from './clips.js';
import { defineCharacter } from './character.js';
import { ERA_INK, javelinShape } from './eraPalette.js';

const HEADS = {
  SW: art(`
    ..tTTuuT..
    .iNNNNi...
    .INNNvvNI.
    INNNvvNNIi
    qIllllwsIq
    .ewlewbs..
    .slwlssb..
    ..smmssb..
    ..bssssb..`),
};

// Olive/tan leather tunic with bold team shoulder straps & sash — zero fixed red!
const TORSO_SIDE = art(`
  .kTKTTKKk.
  .KKkTTTKk.
  .KKkTTTKK.
  .KKkETEKK.
  .EEkTTTKE.
  .KKkTTTKK.
  .kkYyyykk.`);

const KILT = {
  SW: art(`
    .uTTTTTtt.
    .KKuTTuKK.
    .KKK.T.KK.
    .EEE.t.EE.
    ..E..t..E.`),
};

const SPARE_JAVS = {
  SW: art(`
    ..V.V.
    ..N.N.
    ..s.s.
    ..r.r.`),
};

const THROW = {
  tool: 'javelin',
  smear: 'streak',
  streak: { near: 2, far: 9, apart: 2.2 },
  smearAt: 3,
  feet: WIDE,
  frames: [
    { drop: 1, lean: 2, twist: -10, rh: [5, 10, 26], lh: [8, -7, 21], aim: [0.85, 0.05, 0.45] },
    { drop: 2, lean: -2, hip: -1, twist: -35, rh: [-3, 12, 31], lh: [10, -5, 22], aim: [0.88, 0.1, 0.42] },
    { drop: 2, lean: -3, hip: -1, twist: -48, rh: [-6, 12, 33], lh: [11, -4, 21], aim: [0.92, 0.06, 0.36] },
    { drop: 1, lean: 4, hip: 2, twist: 22, rh: [13, 7, 29], lh: [4, -9, 20], aim: [0.96, -0.02, 0.25] },
    { drop: 3, lean: 5, hip: 2, twist: 35, rh: [16, 4, 24], lh: [-3, -10, 20], tool: false },
    { drop: 1, lean: 1, twist: -12, rh: [-2, 10, 30], lh: [6, -8, 20], aim: [0.6, 0.1, 0.78] },
  ],
};

defineCharacter({
  kind: 'skirmisher',
  size: { width: 104, height: 72 },
  palette: ERA_INK,
  build: {
    half: 6.0, shoulders: 27.5, idleFeet: 5.5, walkWider: 1, armClear: 3.6, lyingHalf: 5.8,
    thigh: [2.5, 1.8], shin: [1.9, 1.5], upper: [2.4, 1.8], fore: [1.9, 1.5],
  },
  heads: HEADS,
  headTop: 9.5,
  headNeck: [4.5, 8],
  torso: { SW: TORSO_SIDE },
  torsoLeft: { SW: -5 },
  torsoTop: 2,
  kilt: KILT,
  kiltLeft: { SW: -5 },
  arms: {
    left: { upper: { from: 0, to: 0.85, tones: 'uTt' }, fore: { from: 0.45, to: 0.9, tones: 'rrm' } },
    right: { upper: { from: 0, to: 0.85, tones: 'uTt' }, fore: { from: 0.45, to: 0.9, tones: 'rrm' } },
  },
  legs: { thigh: { from: 0, to: 0.85, tones: 'KEb' }, shin: { from: 0.35, to: 1, tones: 'rrm' } },
  layers: [
    { on: 'chest', after: 'start', quiver: true, rows: SPARE_JAVS, left: { SW: 2 }, top: -7 },
  ],
  shield: 'round_iron',
  shieldOnBack: false,
  weapon: 'javelin',
  tools: {
    javelin: { shape: javelinShape(false), head: 18, reach: 26, lyingRaise: 1.5 },
    javelin_pennant: { shape: javelinShape(true), head: 18, reach: 26, lyingRaise: 1.5 },
  },
  rest: { rh: [5, 10, 26], lh: [6, -8, 19], aim: [0.7, 0.15, 0.68], walkLeft: [-7, 19], sway: 0.4 },
  dropped: { grip: [-14, 39], angle: -86 },
  clips: {
    idle: { cycle: 'idle' },
    walk: { cycle: 'walk' },
    attack: THROW,
    hit: {
      tool: 'javelin', recoil: true, feet: SQUAT,
      frames: [
        { drop: 2, lean: -5, hip: -2, twist: 15, head: -2, rh: [4, 12, 24], lh: [5, -9, 22], aim: [0.5, 0.25, 0.8] },
        { drop: 5, lean: -2, hip: -2, twist: 5, head: 1, rh: [6, 10, 20], lh: [6, -7, 18], aim: [0.6, 0.2, 0.75] },
      ],
    },
  },
});
