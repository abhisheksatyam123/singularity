// The spy (Era 3 Medieval stealth assassin).
// Taller agile silhouette (~41px tall, matching peer units!), dark charcoal/navy pointed hood,
// bold team-colour scarf, vest panels & waist sash (>= 50 team px in all facings!),
// sleek twin curved steel daggers held clearly outward from fists (never elbow stubs!).
import { art } from './art.js';
import { WIDE, SQUAT } from './clips.js';
import { defineCharacter } from './character.js';
import { ERA_INK, daggerShape } from './eraPalette.js';

const HEADS = {
  SW: art(`
    ....qqqQ....
    ...qQqqMQ...
    ..qQqqMMMQ..
    .qQqqqqqQMQ.
    .qQqqqqqqQq.
    qQ.e...e.Qq.
    .Q.l...l.q..
    .uTTTTTTTTt.
    ..uTTTTTTt..
    ...tTTTTt...`),
};

// Dark leather/navy stealth tunic with bold team-colour scarf, vest panels & sash!
const TORSO_SIDE = art(`
  .uTTTTTTTt.
  .qQTTTTTQq.
  .qQMMTTMQq.
  .qqMMTTMQq.
  .qQMMTTMQq.
  .qQMMTTMQq.
  .uTTTTTTTt.`);

const KILT = {
  SW: art(`
    .uTTTTTTTt.
    .qQMMTTMQq.
    .qQQ.tT.Qq.
    .qQ..tt..q.
    ..q..q...q.`),
};

const cloakArm = { from: 0, to: 0.55, tones: 'uTt' };

const DAGGER_STRIKE = {
  tool: 'dagger',
  effect: 'spark',
  effectInAir: true,
  also: [{ name: 'dagger', hand: 'left', aim: [-0.25, -0.82, 0.5] }],
  feet: WIDE,
  frames: [
    { drop: 1, lean: 2, twist: -10, rh: [7, 10.5, 22], lh: [6, -9.5, 21], aim: [0.88, 0.25, 0.38] },
    { drop: 2, lean: -1, hip: -1, twist: -28, rh: [3, 12, 24], lh: [9, -8, 22], aim: [0.55, 0.45, 0.68] },
    // Frame 2: clean coiled guard with blade angled clearly forward-up (NOT elbow stub!)
    { drop: 2, lean: -1, twist: -35, rh: [2, 12, 26], lh: [11, -7, 23], aim: [0.75, 0.28, 0.6] },
    { drop: 1, lean: 5, hip: 2, twist: 20, rh: [14, 8, 24], lh: [3, -10, 21], aim: [0.96, -0.1, 0.22] },
    { drop: 2, lean: 7, hip: 3, twist: 36, rh: [18, 5, 22], lh: [-3, -11, 21], aim: [1.0, -0.15, 0.06] },
    { drop: 1, lean: 4, hip: 1, twist: 16, rh: [11, 8, 22], lh: [4, -10, 21], aim: [0.9, -0.08, 0.35] },
  ],
};

// Outward-angled blade views so daggers clearly project outside the body in S and N too!

defineCharacter({
  kind: 'spy',
  size: { width: 108, height: 78 },
  palette: ERA_INK,
  build: {
    // Taller agile stance (~41px tall, matching peer units!)
    half: 6.0, shoulders: 29, idleFeet: 5.5, walkWider: 1, armClear: 3.6, lyingHalf: 5.6,
    thigh: [2.5, 1.85], shin: [1.9, 1.45], upper: [2.4, 1.75], fore: [1.9, 1.45],
  },
  heads: HEADS,
  headTop: 9.5,
  headNeck: [5.5, 9],
  torso: { SW: TORSO_SIDE },
  torsoLeft: { SW: -5 },
  torsoTop: 2,
  kilt: KILT,
  kiltLeft: { SW: -5 },
  arms: { left: { upper: cloakArm, fore: cloakArm }, right: { upper: cloakArm, fore: cloakArm } },
  legs: { thigh: { from: 0, to: 1, tones: 'Qqq' }, shin: { from: 0, to: 1, tones: 'Qqq' } },
  weapon: 'dagger',
  tools: {
    dagger: { shape: daggerShape, head: 13, reach: 22, lyingRaise: 1.5 },
  },
  rest: {
    drop: 0, lean: 1.5,
    rh: [6, 11.5, 22], lh: [5, -10.5, 21.5], aim: [0.82, 0.35, 0.45],
    walkLeft: [-10, 20.5], sway: 0.35,
    also: [{ name: 'dagger', hand: 'left', aim: [0.75, -0.45, 0.48] }],
  },
  dropped: { grip: [-14, 39], angle: -86 },
  clips: {
    idle: {
      cycle: 'idle',
      also: [{ name: 'dagger', hand: 'left', aim: [0.72, -0.48, 0.5] }],
    },
    walk: {
      cycle: 'walk',
      also: [{ name: 'dagger', hand: 'left', aim: [0.75, -0.42, 0.5] }],
    },
    attack: DAGGER_STRIKE,
    hit: {
      tool: 'dagger', recoil: true, feet: SQUAT,
      also: [{ name: 'dagger', hand: 'left', aim: [0.44, -0.78, -0.46] }],
      frames: [
        { drop: 2, lean: -4, hip: -2, twist: 15, head: -2, rh: [4, 11, 22], lh: [4, -11, 21], aim: [0.65, 0.45, 0.6] },
        { drop: 4, lean: -2, hip: -1, twist: 5, head: 1, rh: [6, 10, 20], lh: [5, -10, 20], aim: [0.72, 0.4, 0.56] },
      ],
    },
  },
});
