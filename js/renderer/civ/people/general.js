// The general (Era 2 Classical Commander, upgraded in Era 3 Medieval).
// Commanding taller silhouette: tall transverse team/gold plume crest, gilded cuirass,
// Long flowing team-colour cape in SW view.
// ZERO fixed bright red anywhere!
// Iron Age: NO shield (separates instantly from Iron clubman's big rectangular scutum).
// Medieval: upgraded steel plate + gold-trimmed kite shield (handled in equipment.js).
import { art } from './art.js';
import { WIDE, SQUAT } from './clips.js';
import { defineCharacter } from './character.js';
import { ERA_INK, gladiusShape, longswordShape } from './eraPalette.js';

const HEADS = {
  SW: art(`
    .uTTTTTTTTyy.
    uuTTTTTTTuuuu
    .tTTyYYyTTuu.
    ..zYYYYyyz...
    .INNNvvvNNI..
    INNNvvvNNNIi.
    .zllllwslyz..
    ..ewlewbs....
    ..slwlssb....
    ..mrrmmmh....
    ...mmhhh.....`),
};

const TORSO_SIDE = art(`
  .zYyNvNNyYz.
  zYNNvvNNNYz.
  uTNvNyNvNTt.
  tTNvNyNvNTt.
  .INvNyNvNI..
  .zYyyYyyYz..
  .uTTTTTTtt..`);

// Long flowing ankle-length team-colour cape with gold hem trim.
const CAPE = {
  // Three-quarter SW: broad sweeping cape billowing FAR behind him (screen right = positive x)!
  SW: art(`
    uTTTTTt...........
    uTTTTTTTt.........
    .TTTTTTTTtt.......
    .TTTTTTTTTTt......
    ..TTTTTTTTTTt.....
    ..TTTTTTTTTTTt....
    ...TTTTTTTTTTTt...
    ...TTTTTTTTTTTTt..
    ....TTTTTTTTTTTTt.
    ....tTTTTTTTTTTTt.
    ....tTTTTTTTTTTTTt
    .....tTTTTTTTTTTTt
    .....tTTTTTTTTTTTt
    ......tTTTTTTTTTTt
    ......tTTTTTTTTTTt
    ......yYyyyYyyyYy.`),
};

const KILT = {
  SW: art(`
    .zYyTTyyYz.
    .uTTuuTTTt.
    uTTtTtTTTt.
    tTTtTtTTt..
    .z..tt..z..`),
};

const COMMAND_SLASH = {
  tool: 'sword',
  effect: 'spark',
  effectInAir: true,
  feet: WIDE,
  frames: [
    { drop: 1, rh: [8, 10, 26], aim: [0.45, 0.05, 0.85], lh: [6, -9, 21] },
    { drop: 2, twist: -32, rh: [2, 12, 32], aim: [-0.45, 0.15, 0.85], lh: [9, -6, 23] },
    { drop: 1, lean: -2, twist: -45, rh: [-2, 11, 37], aim: [-0.8, 0.35, 0.5], lh: [9, -6, 24] },
    { drop: 1, lean: 4, twist: 14, rh: [14, 7, 33], aim: [0.75, 0.35, 0.5], lh: [3, -9, 21] },
    { drop: 3, lean: 6, hip: 3, twist: 36, rh: [18, 2, 25], aim: [1.0, -0.25, -0.1], lh: [-4, -10, 21] },
    { drop: 2, lean: 3, hip: 1, twist: 22, rh: [12, 4, 23], aim: [0.85, -0.2, -0.4], lh: [2, -10, 22] },
  ],
};

defineCharacter({
  kind: 'general',
  size: { width: 124, height: 88 },
  palette: ERA_INK,
  build: {
    half: 7.2, shoulders: 31, idleFeet: 6, walkWider: 1, armClear: 4.2, lyingHalf: 6.8, heavy: true,
    thigh: [3.2, 2.2], shin: [2.3, 1.75], upper: [3.0, 2.2], fore: [2.3, 1.8],
  },
  heads: HEADS,
  headTop: 12.0,
  headNeck: [6.0, 10],
  torso: { SW: TORSO_SIDE },
  torsoLeft: { SW: -6 },
  torsoTop: 2,
  kilt: KILT,
  kiltLeft: { SW: -5 },
  arms: {
    left: { upper: { from: 0, to: 0.95, tones: 'uTt' }, fore: { from: 0.25, to: 0.95, tones: 'yYz' } },
    right: { upper: { from: 0, to: 0.95, tones: 'uTt' }, fore: { from: 0.25, to: 0.95, tones: 'yYz' } },
  },
  legs: { thigh: { from: 0, to: 0.95, tones: 'uTt' }, shin: { from: 0.15, to: 1.0, tones: 'yYz' } },
  layers: [
    // Flowing full-length team cape visible behind shoulders in S/SW/W
    { on: 'chest', after: 'start', name: 'cape', rows: { SW: CAPE.SW }, left: { SW: -1 }, top: 1 },
  ],
  // No shield in Iron Age (instantly separates from Iron clubman's rectangular scutum)!
  shield: null,
  shieldOnBack: false,
  weapon: 'sword',
  tools: {
    sword: { shape: gladiusShape, head: 17, reach: 26, lyingRaise: 3 },
    longsword: { shape: longswordShape, head: 20, reach: 28, lyingRaise: 3 },
  },
  rest: { rh: [6.5, 10.5, 27], lh: [5, -9, 20.5], aim: [0.22, 0.15, 0.96], walkLeft: [-8, 20], sway: 0.3 },
  dropped: { grip: [-16, 39], angle: -88 },
  clips: {
    idle: { cycle: 'idle' },
    walk: { cycle: 'walk' },
    attack: COMMAND_SLASH,
    hit: {
      tool: 'sword', recoil: true, feet: SQUAT,
      frames: [
        { drop: 2, lean: -5, hip: -2, twist: 15, head: -2, rh: [5, 12, 25], aim: [0.55, 0.3, 0.72], lh: [4, -10, 23] },
        { drop: 5, lean: -2, hip: -2, twist: 5, head: 1, rh: [7, 10, 21], aim: [0.4, 0.2, 0.85], lh: [6, -8, 20] },
      ],
    },
  },
});
