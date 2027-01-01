// The hand cannoneer (Era 3 Medieval black-powder gunner).
// Brimmed kettle helm, leather brigandine with BOLD team-colour surcoat/tabard, sleeves & sash,
// dark iron handgonne on wooden tiller stock in SW view.
// Attack: ignite -> SPARK -> FLASH & SMOKE (contact frame 3)!
import { art } from './art.js';
import { WIDE, SQUAT } from './clips.js';
import { defineCharacter } from './character.js';
import { ERA_INK, drawHandgonne } from './eraPalette.js';

const HEADS = {
  SW: art(`
    ..iNNNNNi...
    .iNNvvNNNI..
    iNNNNvvNNNNI
    qIINNNNNNIIq
    .ewlewbs....
    .slwlssb....
    ..smmssb....
    ..bssssb....`),
};

// Dark leather brigandine coat with bold team-colour surcoat front/back & brass cross-bandolier!
const TORSO_SIDE = art(`
  .kYmTTTTmk.
  .mmkYTTTmm.
  .mrTTTTTmm.
  .mmTTTYmmm.
  .mmTTTTTmm.
  .mrTTTTmrm.
  .uTTTTTTtt.`);

const KILT = {
  SW: art(`
    .uTTTTTtt.
    .mrmTTTrm.
    .mmt.t.tm.
    .hh..t..h.`),
};

const FIRE_GONNE = {
  tool: 'handgonne',
  smear: false,
  feet: WIDE,
  frames: [
    { drop: 2, lean: 2, rh: [5, 8, 20], lh: [13, -2, 20], aim: [0.97, 0, 0.12] },
    { drop: 2, lean: 1, twist: -12, rh: [5, 6, 21.5], lh: [14, -1, 21], aim: [0.98, 0, 0.08] },
    { drop: 2, lean: 1, twist: -15, rh: [5, 7, 21], lh: [14, -1, 21], aim: [0.99, 0, 0.06], gun: 'spark' },
    { drop: 2, lean: -3, hip: -1, twist: -22, rh: [1, 8, 22], lh: [10, -2, 22.5], aim: [0.92, 0, 0.3], gun: 'flash' },
    { drop: 3, lean: -2, hip: -1, twist: -10, rh: [3, 9, 20.5], lh: [10, -2, 20.5], aim: [0.94, 0, 0.2], gun: 'smoke' },
    { drop: 2, lean: 1, twist: 0, rh: [5, 8, 20.5], lh: [11, -4, 20.5], aim: [0.85, 0.04, 0.42], gun: 'wisp' },
  ],
};

// Rear facings carry the handgonne angled UP and OUT beside the right shoulder so the barrel never vanishes!

defineCharacter({
  kind: 'hand_cannoneer',
  size: { width: 112, height: 78 },
  palette: ERA_INK,
  build: {
    half: 6.4, shoulders: 26.5, idleFeet: 5.5, walkWider: 1, armClear: 3.8, lyingHalf: 6.2,
    thigh: [2.7, 1.95], shin: [2.1, 1.55], upper: [2.6, 1.95], fore: [2.1, 1.6],
  },
  heads: HEADS,
  headTop: 10.5,
  headNeck: [5.5, 7],
  torso: { SW: TORSO_SIDE },
  torsoLeft: { SW: -5 },
  torsoTop: 2,
  kilt: KILT,
  kiltLeft: { SW: -5 },
  arms: {
    left: { upper: { from: 0, to: 0.95, tones: 'uTt' }, fore: { from: 0, to: 0.9, tones: 'rmm' } },
    right: { upper: { from: 0, to: 0.95, tones: 'uTt' }, fore: { from: 0, to: 0.9, tones: 'rmm' } },
  },
  legs: { thigh: { from: 0, to: 0.95, tones: 'mhh' }, shin: { from: 0.1, to: 1.0, tones: 'qQm' } },
  shieldOnBack: true,
  weapon: 'handgonne',
  tools: {
    handgonne: { draw: drawHandgonne, head: 16, reach: 24 },
  },
  rest: { rh: [5, 8, 21.5], lh: [11, -3, 21.5], aim: [0.86, 0.06, 0.44], walkLeft: [-6, 20], sway: 0.2 },
  carry: { SW: [0, 0, 0] },
  dropped: { grip: [-12, 39], angle: -86 },
  clips: {
    idle: { cycle: 'idle' },
    walk: { cycle: 'walk' },
    attack: FIRE_GONNE,
    hit: {
      tool: 'handgonne', recoil: true, feet: SQUAT,
      frames: [
        { drop: 2, lean: -4, hip: -2, twist: 12, head: -1, rh: [6, 11, 20], lh: [7, -6, 19.5], aim: [0.88, 0.35, -0.12] },
        { drop: 4, lean: -2, hip: -1, twist: 4, head: 1, rh: [6, 10, 18.5], lh: [7, -5, 18.5], aim: [0.92, 0.22, -0.08] },
      ],
    },
  },
});
