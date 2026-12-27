// The clubman. His idle, walk and attack in SW and W come from sideview.js.
import { HEADS, BRAWN, MANTLE, FLAP, KILT, FIST } from './art.js';
import { VIEW_HEADS, VIEW_BRAWN, VIEW_MANTLE, VIEW_KILT, VIEW_FLAP } from './views.js';
import { WIDE } from './clips.js';
import { TOOLS } from './tools.js';
import { defineCharacter } from './character.js';

const armband = { tones: 'TTt' };
const bracer = { from: 0.46, to: 0.78, tones: 'gkk' };
const mantle = { ...VIEW_MANTLE, ...MANTLE };

defineCharacter({
  kind: 'clubman',
  build: {
    half: 7.2, shoulders: 28.5, idleFeet: 6, walkWider: 1, armClear: 4.4, lyingHalf: 7, heavy: true,
    thigh: [3.25, 2.15], shin: [2.2, 1.7], upper: [3.2, 2.3], fore: [2.5, 1.8],
  },
  heads: { ...VIEW_HEADS.clubman, ...HEADS.clubman },
  headTop: 12.5,
  lyingNeck: 1,
  torso: { ...VIEW_BRAWN, SW: BRAWN, W: BRAWN },
  torsoLeft: { S: -8, SW: -9, W: -7, NW: -7, N: -8 },
  torsoTop: 3,
  lyingTorsoAnchor: (rows) => [8, rows.length],
  kilt: { ...VIEW_KILT, SW: KILT, W: KILT },
  arms: { left: { upper: { from: 0.55, to: 0.88, ...armband }, fore: bracer } },
  lyingArms: { left: { upper: { from: 0.5, to: 0.86, ...armband }, fore: bracer } },
  shoulderPiece: { S: VIEW_FLAP, SW: FLAP, W: FLAP, NW: VIEW_FLAP, N: VIEW_FLAP },
  fists: { free: FIST, past: 1.6, contour: undefined },
  layers: [
    // The fur mantle hangs from the shoulders, over the chest.
    { on: 'chest', after: 'torso', name: 'torso', rows: mantle, left: { S: -10, SW: -11, W: -8, NW: -9, N: -10 }, lying: { over: ['arm', 'leg', 'weapon', 'torso'], contour: 'd', column: { SW: 7.5, W: 5.5 } } },
  ],
  weapon: 'club',
  tools: { club: { ...TOOLS.club, lyingRaise: 2.5 } },
  rest: { rh: [6.5, 11, 23], aim: [0.12, 0.25, 1], lh: [1, -10.5, 16.8], walkLeft: [-10.2, 16.8] },
  walkBob: [1, 2, 0, 0],
  clips: {
    idle: { cycle: 'idle' },
    walk: { cycle: 'walk' },
    // One heavy overhead smash to the ground.
    attack: { tool: 'club', effect: 'dust', feet: WIDE, frames: [
      { drop: 2, lean: 1, rh: [9, 9, 25], aim: [0.25, 0.15, 0.95], lh: [2, -11.5, 18] },
      { drop: 3, lean: -2, hip: -1, twist: -25, rh: [2, 12, 34], aim: [-0.35, 0.3, 0.9], lh: [12, -3, 23] },
      { drop: 1, lean: -2, hip: -1, twist: -30, rh: [0, 9, 40], aim: [-0.6, 0.15, 0.75], lh: [0, -18, 26] },
      { drop: 2, lean: 5, hip: 2, twist: 25, rh: [17, 5, 29], aim: [0.95, 0, 0.3], lh: [-7, -13, 23] },
      { drop: 5, lean: 7, hip: 3, twist: 35, rh: [16, 4, 17], aim: [0.75, 0, -0.68], lh: [-8, -12, 22] },
      { drop: 3, lean: 4, hip: 1, twist: 15, rh: [13, 5, 20], aim: [0.98, 0, -0.1], lh: [-3, -12, 19] },
    ] },
    hit: { tool: 'club', recoil: true, feet: WIDE, frames: [
      { drop: 2, lean: -5, hip: -2, twist: 15, head: -2, rh: [5, 13, 23], aim: [0.6, 0.35, 0.65], lh: [3, -13, 26] },
      { drop: 5, lean: -2, hip: -2, twist: 5, head: 1, rh: [8, 10, 19], aim: [0.4, 0.2, 0.85], lh: [6, -2, 20] },
    ] },
  },
  sideClips: ['idle', 'walk', 'attack'],
});
