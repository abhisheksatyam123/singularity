// The general (Era 2 Classical Commander, upgraded in Era 3 Medieval).
// Commanding taller silhouette: tall transverse team/gold plume crest, gilded cuirass,
// LONG FLOWING team-colour cape visible from ALL FIVE facings, smooth rounded helm back.
// ZERO fixed bright red anywhere!
// Iron Age: NO shield (separates instantly from Iron clubman's big rectangular scutum).
// Medieval: upgraded steel plate + gold-trimmed kite shield (handled in equipment.js).
import { art, recolour } from './art.js';
import { WIDE, SQUAT } from './clips.js';
import { defineCharacter } from './character.js';
import { ERA_INK, gladiusShape, longswordShape } from './eraPalette.js';

const HEADS = {
  S: art(`
    .uTTTTTTTTyy.
    uuTTTTTTTuuuu
    .tTTyYYyTTuu.
    ..zYYYYyyz...
    .INNNvvvNNI..
    INNNvvvNNNIi.
    .zlywllwlyz..
    ..elwllwes...
    ..slwllssb...
    ..mmrrmmmh...
    ...mmhhh.....`),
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
  W: art(`
    .uTTTTTTTTyy.
    uuTTTTTTTuuuu
    .tTTyYYyTTuu.
    ..zYYYYyyz...
    INNNvvvNNI...
    INNNvvvNNIi..
    .zllssblyz...
    ..ewlssbs....
    .wllssbsm....
    ..mrrmmmh....
    ...mmhhh.....`),
  // Smooth rounded steel helmet back with bold team plume — ZERO face/visor bar!
  NW: art(`
    .yyTTTTTTTTu.
    uuuuTTTTTTTuu
    .uuTTyYYyTTt.
    ..zyyYYYYz...
    .IINNNNNNNI..
    IINNNNNNNNIi.
    .qINNNNNNIq..
    ..zIINNIiz...
    ..mmhhhhq....
    ...bssr......`),
  N: art(`
    .yyTTTTTTTTu.
    uuuuTTTTTTTuu
    .uuTTyYYyTTt.
    ..zyyYYYYz...
    .IINNNNNNNI..
    IINNNNNNNNIi.
    .qINNNNNNIq..
    ..zIINNIiz...
    ..mmhhhhq....
    ...bssr......`),
};

const TORSO_S = art(`
  .zYyNNvNNyYz.
  zYNNvvvNNNYz.
  uTNvNyyNvNTt.
  tTNvNyyNvNTt.
  .INvNyyNvNI..
  .zYyyYyyyYz..
  .uTTTTTTTtt..`);
const TORSO_SIDE = art(`
  .zYyNvNNyYz.
  zYNNvvNNNYz.
  uTNvNyNvNTt.
  tTNvNyNvNTt.
  .INvNyNvNI..
  .zYyyYyyYz..
  .uTTTTTTtt..`);
const TORSO_N = art(`
  .uTTTTTTTTt.
  uTTTTyyTTTTt
  TTTTyyyyTTTT
  TTTTTyTTTTTT
  tTTTTTTTTttt
  .zYyyYyyyYz.
  .uTTTTTTTtt.`);

// Long flowing ankle-length team-colour cape with gold hem trim — visible from ALL FIVE facings!
const CAPE = {
  // Front view: cape flares clearly wide down BOTH flanks past the knees!
  S: art(`
    .uuTT.........TTtt.
    .uTTT.........TTTt.
    uTTTT.........TTTTt
    uTTTT.........TTTTt
    uTTTT.........TTTTt
    TTTTT.........TTTTt
    TTTTT.........TTTTt
    tTTTT.........TTTTt
    tTTTT.........TTTTt
    tTTTT.........TTTTt
    tTTTT.........TTTTt
    tTTTT.........TTTTt
    tTTTT.........TTTTt
    tTTTT.........TTTTt
    tTTTT.........TTTTt
    tTTTT.........TTTTt
    yYyyY.........YyyYy`),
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
  // Side W: dramatic long cape streaming straight back behind his shoulders to the ankles!
  W: art(`
    uTTTTTt............
    uTTTTTTTt..........
    .TTTTTTTTtt........
    .TTTTTTTTTTtt......
    ..TTTTTTTTTTTt.....
    ..TTTTTTTTTTTTt....
    ...TTTTTTTTTTTTt...
    ...TTTTTTTTTTTTTt..
    ....TTTTTTTTTTTTTt.
    ....tTTTTTTTTTTTTt.
    ....tTTTTTTTTTTTTTt
    .....tTTTTTTTTTTTTt
    .....tTTTTTTTTTTTTt
    ......tTTTTTTTTTTTt
    ......tTTTTTTTTTTTt
    ......yYyyyYyyyYy..`),
  // Rear NW/N: full wide ankle-length royal cloak with golden command crest & hem!
  NW: art(`
    ..uTTTTTTTTTTTt..
    .uTTTTTTTTTTTTTt.
    uTTTTTTTyTTTTTTTt
    uTTTTTTyyyTTTTTTt
    TTTTTTyyyyyTTTTTt
    TTTTTTTTyTTTTTTTt
    TTTTTTTTTTTTTTTTt
    tTTTTTTTTTTTTTTtt
    tTTTTTTTTTTTTTTtt
    tTTTTTTTTTTTTTTtt
    tTTTTTTTTTTTTTTtt
    tTTTTTTTTTTTTTTtt
    tTTTTTTTTTTTTTTtt
    tTTTTTTTTTTTTTTtt
    tTTTTtTTTTTtTTTtt
    .yYy..yYyyY..yYy.`),
  N: art(`
    ..uTTTTTTTTTTTt..
    .uTTTTTTTTTTTTTt.
    uTTTTTTTyTTTTTTTt
    uTTTTTTyyyTTTTTTt
    TTTTTTyyyyyTTTTTt
    TTTTTTTTyTTTTTTTt
    TTTTTTTTTTTTTTTTt
    tTTTTTTTTTTTTTTtt
    tTTTTTTTTTTTTTTtt
    tTTTTTTTTTTTTTTtt
    tTTTTTTTTTTTTTTtt
    tTTTTTTTTTTTTTTtt
    tTTTTTTTTTTTTTTtt
    tTTTTTTTTTTTTTTtt
    tTTTTtTTTTTtTTTtt
    .yYy..yYyyY..yYy.`),
};

const KILT = {
  S: art(`
    .zYyyTTyyYz.
    .uTTTuuTTTt.
    uTTTtTTtTTTt
    tTTtttTttTTt
    .z..ttt...z.`),
  SW: art(`
    .zYyTTyyYz.
    .uTTuuTTTt.
    uTTtTtTTTt.
    tTTtTtTTt..
    .z..tt..z..`),
  W: art(`
    .zYyTyyYz.
    .uTTuTTTt.
    uTTttTTT..
    tTTttTT...
    .z..t.z...`),
};
KILT.NW = recolour(KILT.S, { z: 'z' });
KILT.N = KILT.NW;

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
  torso: { S: TORSO_S, SW: TORSO_SIDE, W: TORSO_SIDE, NW: TORSO_N, N: TORSO_N },
  torsoLeft: { S: -6, SW: -6, W: -5, NW: -6, N: -6 },
  torsoTop: 2,
  kilt: KILT,
  kiltLeft: { S: -6, SW: -5, W: -5, NW: -6, N: -6 },
  arms: {
    left: { upper: { from: 0, to: 0.95, tones: 'uTt' }, fore: { from: 0.25, to: 0.95, tones: 'yYz' } },
    right: { upper: { from: 0, to: 0.95, tones: 'uTt' }, fore: { from: 0.25, to: 0.95, tones: 'yYz' } },
  },
  legs: { thigh: { from: 0, to: 0.95, tones: 'uTt' }, shin: { from: 0.15, to: 1.0, tones: 'yYz' } },
  layers: [
    // Flowing full-length team cape visible behind shoulders in S/SW/W
    { on: 'chest', after: 'start', name: 'cape', rows: { S: CAPE.S, SW: CAPE.SW, W: CAPE.W }, left: { S: -9, SW: -1, W: 0 }, top: 1 },
    // Full royal cloak draped over the back in NW/N
    { on: 'chest', after: 'torso', name: 'cape', rows: { NW: CAPE.NW, N: CAPE.N }, left: { NW: -8, N: -8 }, top: 1, over: ['torso', 'kilt'] },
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
